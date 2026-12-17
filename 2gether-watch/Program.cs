using System.Threading.RateLimiting;
using _2gether_watch.Blog;
using _2gether_watch.Errors;
using _2gether_watch.Rooms;
using _2gether_watch.Subtitles;
using _2gether_watch.Turn;
using Microsoft.AspNetCore.Hosting.StaticWebAssets;
using Microsoft.AspNetCore.HttpOverrides;


var builder = WebApplication.CreateBuilder(args);

// When the app runs from source (for example via dotnet run or test harnesses),
// explicitly enable static web assets so JS/CSS from wwwroot are resolved.
StaticWebAssetsLoader.UseStaticWebAssets(builder.Environment, builder.Configuration);


// Timestamps on every log line, so docker logs can be analysed over time (connection drops, peak hours).
builder.Logging.AddSimpleConsole(o =>
{
    o.TimestampFormat = "yyyy-MM-ddTHH:mm:ssZ ";
    o.UseUtcTimestamp = true;
    o.SingleLine = true;
});

// Errors go to GlitchTip (Sentry-compatible) when Sentry__Dsn is set; nothing is sent otherwise.
var errorReporting = builder.Configuration.GetSection(ErrorReportingOptions.SectionName).Get<ErrorReportingOptions>() ?? new();
if (errorReporting.Enabled)
{
    builder.WebHost.UseSentry(o =>
    {
        o.Dsn = errorReporting.Dsn;
        o.SendDefaultPii = false;
        o.AutoSessionTracking = false; // GlitchTip does not implement sessions
        o.TracesSampleRate = 0;
        o.Release = AppVersion.Value;
        o.Environment = builder.Environment.EnvironmentName;
    });
}
builder.Services.AddOptions<ErrorReportingOptions>()
    .Bind(builder.Configuration.GetSection(ErrorReportingOptions.SectionName));
builder.Services.AddHttpClient<ErrorTunnel>(c => c.Timeout = TimeSpan.FromSeconds(5));
builder.Services.AddRateLimiter(o =>
{
    o.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
    // A broken page can loop on errors; one browser gets a few reports a minute, not a flood.
    o.AddPolicy("errors", context => RateLimitPartition.GetFixedWindowLimiter(
        context.Connection.RemoteIpAddress?.ToString() ?? "unknown",
        _ => new FixedWindowRateLimiterOptions { PermitLimit = 20, Window = TimeSpan.FromMinutes(1), QueueLimit = 0 }));
    // Subtitle links: a person adds a few per film, not dozens a minute.
    o.AddPolicy("subtitles", context => RateLimitPartition.GetFixedWindowLimiter(
        context.Connection.RemoteIpAddress?.ToString() ?? "unknown",
        _ => new FixedWindowRateLimiterOptions { PermitLimit = 10, Window = TimeSpan.FromMinutes(1), QueueLimit = 0 }));
});

// Add services to the container.
builder.Services.AddRazorPages(o =>
{
    // Turkish blog: same pages, language picked from the path.
    o.Conventions.AddPageRoute("/Blog/Index", "tr/blog");
    o.Conventions.AddPageRoute("/Blog/Post", "tr/blog/{slug}");
});
// Write ü, ç, é … as themselves in pages instead of &#xFC; entities (the site speaks six languages).
builder.Services.AddSingleton(System.Text.Encodings.Web.HtmlEncoder.Create(System.Text.Unicode.UnicodeRanges.All));

builder.Services.AddSingleton(sp => new RoomMemory(sp.GetRequiredService<TimeProvider>()));
builder.Services.AddHttpClient(RoomPreview.HttpClientName, c =>
{
    c.Timeout = TimeSpan.FromSeconds(4);
    c.DefaultRequestHeaders.UserAgent.ParseAdd("2getherWatch-preview/1.0");
});
builder.Services.AddSingleton<RoomPreview>();
builder.Services.AddHttpClient<SubtitleFetcher>(SubtitleFetcher.HttpClientName, c =>
{
    c.Timeout = SubtitleFetcher.Timeout;
    c.DefaultRequestHeaders.UserAgent.ParseAdd("2getherWatch-subtitles/1.0");
}).ConfigurePrimaryHttpMessageHandler(SubtitleFetcher.CreateHandler);
builder.Services.AddSingleton(sp => new RoomManager(sp.GetRequiredService<ILogger<RoomManager>>(), sp.GetRequiredService<RoomMemory>(), sp.GetRequiredService<TimeProvider>()));

builder.Services.AddSingleton(sp =>
    new BlogService(Path.Combine(builder.Environment.ContentRootPath, "Content", "blog"), sp.GetRequiredService<TimeProvider>()));

builder.Services.AddOptions<SiteOptions>()
    .Bind(builder.Configuration.GetSection(SiteOptions.SectionName));

builder.Services.AddOptions<SaySiftOptions>()
    .Bind(builder.Configuration.GetSection(SaySiftOptions.SectionName));

builder.Services.AddOptions<AnalyticsOptions>()
    .Bind(builder.Configuration.GetSection(AnalyticsOptions.SectionName));

builder.Services.AddOptions<TurnOptions>()
    .Bind(builder.Configuration.GetSection(TurnOptions.SectionName))
    .PostConfigure(o =>
    {
        // Also accept the plain names Cloudflare's docs use, for hosts that can't set "__" keys.
        o.KeyId ??= Environment.GetEnvironmentVariable("CLOUDFLARE_TURN_KEY_ID");
        o.ApiToken ??= Environment.GetEnvironmentVariable("CLOUDFLARE_TURN_API_TOKEN");
    });
builder.Services.AddSingleton(TimeProvider.System);
builder.Services.AddHttpClient(nameof(IceServerProvider), c => c.Timeout = TimeSpan.FromSeconds(5));
// Singleton so the minted-credential cache lives as long as the app.
builder.Services.AddSingleton(sp => ActivatorUtilities.CreateInstance<IceServerProvider>(sp,
    sp.GetRequiredService<IHttpClientFactory>().CreateClient(nameof(IceServerProvider))));

var app = builder.Build();

// Traffic flows Cloudflare -> Traefik -> app (two+ proxy hops). KnownNetworks/KnownProxies
// are already cleared below (trust the whole chain), so cap ForwardLimit at a fixed hop
// count buys no extra security and just re-breaks if a hop is ever added — leave it
// unlimited. This fixes canonical/og/sitemap URL scheme; it does not force any redirect,
// so if X-Forwarded-Proto ever arrives in an unexpected shape the worst case is URLs
// stay http, same as before this change — never a redirect loop.
var forwardedHeadersOptions = new ForwardedHeadersOptions
{
    ForwardedHeaders = ForwardedHeaders.XForwardedFor | ForwardedHeaders.XForwardedProto,
    ForwardLimit = null,
};
forwardedHeadersOptions.KnownIPNetworks.Clear();
forwardedHeadersOptions.KnownProxies.Clear();
app.UseForwardedHeaders(forwardedHeadersOptions);

// Configure the HTTP request pipeline.
if (!app.Environment.IsDevelopment())
{
    app.UseExceptionHandler("/Error");
    // The default HSTS value is 30 days. You may want to change this for production scenarios, see https://aka.ms/aspnetcore-hsts.
    app.UseHsts();
}

// HTTP->HTTPS redirect is handled at the Cloudflare edge ("Always Use HTTPS"), not here.
// Kestrel only binds http://+:8080 (TLS terminates upstream), so an app-layer
// UseHttpsRedirection() has no real https port to target — and if Request.Scheme ever
// fails to resolve to "https" for a genuinely-https request, redirecting here would
// 307-loop every page load and the /ws WebSocket upgrade. The edge redirect keys off the
// client's actual connection scheme, so it can't loop.

app.Use(async (context, next) =>
{
    var headers = context.Response.Headers;
    headers.XContentTypeOptions = "nosniff";
    headers.XFrameOptions = "DENY";
    headers["Referrer-Policy"] = "strict-origin-when-cross-origin";
    // Rooms use camera/mic/screen-share themselves (same-origin) but must not grant it to embedders.
    headers["Permissions-Policy"] = "camera=(self), microphone=(self), display-capture=(self)";
    await next();
});

// An empty 4xx/5xx on a page gets the "not found"/"something went wrong" page in the visitor's
// language. APIs, the WebSocket, feeds and static files keep their bare status codes.
app.UseWhen(
    ctx => !ctx.Request.Path.StartsWithSegments("/api") && !ctx.Request.Path.StartsWithSegments("/ws")
        && !Path.HasExtension(ctx.Request.Path.Value),
    branch => branch.UseStatusCodePagesWithReExecute("/Error", "?code={0}"));

app.UseWebSockets();

app.UseRouting();

app.UseRateLimiter();

app.UseAuthorization();

app.MapStaticAssets();

app.MapRazorPages()
    .WithStaticAssets();


app.MapGet("/sitemap.xml", (HttpContext context, BlogService blog) =>
    Results.Text(BlogFeeds.Sitemap(context.Request.PublicBaseUrl(), blog), "application/xml"));

app.MapGet("/blog/feed.xml", (HttpContext context, BlogService blog) =>
    Results.Text(BlogFeeds.Rss(context.Request.PublicBaseUrl(), blog, "en"), "application/rss+xml; charset=utf-8"));

app.MapGet("/tr/blog/feed.xml", (HttpContext context, BlogService blog) =>
    Results.Text(BlogFeeds.Rss(context.Request.PublicBaseUrl(), blog, "tr"), "application/rss+xml; charset=utf-8"));

app.MapGet("/robots.txt", (HttpContext context) =>
{
    var baseUrl = context.Request.PublicBaseUrl();
    return Results.Text($"User-agent: *\nAllow: /\n\nSitemap: {baseUrl}/sitemap.xml\n", "text/plain");
});

app.MapGet("/llms.txt", (HttpContext context, BlogService blog) =>
{
    var baseUrl = context.Request.PublicBaseUrl();
    var text = $"""
        # 2gether Watch

        > Free browser-based watch party app. Sync YouTube, Vimeo, Twitch, SoundCloud or direct video URLs across
        > up to 10 peers with no sign-up, plus optional audio/video calls, live chat, and
        > screen sharing, powered by WebRTC.

        - [Home]({baseUrl}/): Create or join a room
        - [Blog]({baseUrl}/blog): Guides and comparisons
        {string.Join('\n', blog.GetAll().Select(p => $"- [{p.Title}]({baseUrl}{p.Path}): {p.Description}"))}
        - [Blog, Türkçe]({baseUrl}/tr/blog): Birlikte izleme rehberleri
        {string.Join('\n', blog.GetAll("tr").Select(p => $"- [{p.Title}]({baseUrl}{p.Path}): {p.Description}"))}
        - [Privacy]({baseUrl}/Privacy): Privacy policy
        """;
    return Results.Text(text, "text/plain");
});

// Links to the old room (/classic/room, removed) and the preview (/next/room) still land in the room.
app.MapGet("/classic/room/{id}", (string id) => Results.Redirect($"/room/{Uri.EscapeDataString(id)}"));
app.MapGet("/next/room/{id}", (string id) => Results.Redirect($"/room/{Uri.EscapeDataString(id)}"));

app.MapGet("/api/ice-servers", async (HttpContext context, IceServerProvider ice, CancellationToken ct) =>
{
    context.Response.Headers.CacheControl = "no-store";
    return Results.Json(new { iceServers = await ice.GetAsync(ct) });
});

// Browser error reports (Sentry envelopes) are relayed here so the DSN never reaches the page.
app.MapPost("/api/errors", async (HttpContext context, ErrorTunnel tunnel, CancellationToken ct) =>
{
    if (context.Request.ContentLength > ErrorTunnel.MaxEnvelopeBytes) return Results.StatusCode(413);
    return await tunnel.ForwardAsync(context.Request.Body, ct) switch
    {
        ErrorTunnel.Result.Forwarded => Results.Ok(),
        ErrorTunnel.Result.Disabled => Results.NotFound(),
        ErrorTunnel.Result.Rejected => Results.BadRequest(),
        _ => Results.StatusCode(502),
    };
}).RequireRateLimiting("errors").DisableAntiforgery();

// A subtitle link the browser can't read itself (no CORS, or http on our https page).
app.MapGet("/api/subtitles", async (string? url, HttpContext context, SubtitleFetcher fetcher, CancellationToken ct) =>
{
    context.Response.Headers.CacheControl = "no-store";
    var result = await fetcher.FetchAsync(url, ct);
    return result.Status switch
    {
        SubtitleFetcher.Status.Ok => Results.Bytes(result.Bytes!, "application/octet-stream"),
        SubtitleFetcher.Status.BadUrl => Results.BadRequest(),
        SubtitleFetcher.Status.TooBig => Results.StatusCode(413),
        SubtitleFetcher.Status.NotSubtitles => Results.StatusCode(415),
        _ => Results.StatusCode(502),
    };
}).RequireRateLimiting("subtitles");

app.Map("/ws", async context =>
{
    if (context.WebSockets.IsWebSocketRequest)
    {
        var roomManager = context.RequestServices.GetRequiredService<RoomManager>();
        using var webSocket = await context.WebSockets.AcceptWebSocketAsync();
        await roomManager.HandleConnectionAsync(webSocket);
    }
    else
    {
        context.Response.StatusCode = 400;
    }
});

app.Run();
