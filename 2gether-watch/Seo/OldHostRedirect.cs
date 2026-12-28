using Microsoft.Extensions.Options;

namespace _2gether_watch.Seo;

/// <summary>
/// Sends visits on an old host name (<c>Site__RedirectHosts</c>) to the same path and query on
/// <c>Site__PublicUrl</c>, so old room links, shared posts and search results keep working after a move.
/// A tab that was already open on the old host keeps working: its /ws, /api and lazily loaded files
/// are still answered there, because a browser can't follow those to another origin.
/// </summary>
public static class OldHostRedirect
{
    /// <summary>The new address for this request, or null when it should be answered here.</summary>
    public static string? Target(HttpRequest request, SiteOptions site)
    {
        if (string.IsNullOrWhiteSpace(site.RedirectHosts) ||
            !Uri.TryCreate(site.PublicUrl, UriKind.Absolute, out var target)) return null;

        var host = request.Host.Host;
        // Never redirect the public host to itself, even if it is listed by mistake.
        if (host.Equals(target.Host, StringComparison.OrdinalIgnoreCase)) return null;
        var hosts = site.RedirectHosts.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
        if (!hosts.Contains(host, StringComparer.OrdinalIgnoreCase)) return null;

        if (!HttpMethods.IsGet(request.Method) && !HttpMethods.IsHead(request.Method)) return null;
        if (request.Path.StartsWithSegments("/ws") || request.Path.StartsWithSegments("/api")) return null;
        // Browsers say what a request is for; crawlers and link previews don't send this header and are redirected.
        var mode = request.Headers["Sec-Fetch-Mode"].ToString();
        if (mode.Length > 0 && mode != "navigate") return null;

        return site.PublicUrl!.TrimEnd('/') + request.PathBase.ToUriComponent() + request.Path.ToUriComponent() + request.QueryString.ToUriComponent();
    }

    public static IApplicationBuilder UseOldHostRedirect(this IApplicationBuilder app)
    {
        var site = app.ApplicationServices.GetRequiredService<IOptions<SiteOptions>>().Value;
        return app.Use((context, next) =>
        {
            if (Target(context.Request, site) is not { } url) return next(context);
            // Browsers keep a 301 for good unless told otherwise; an hour leaves room to undo a mistake.
            context.Response.Headers.CacheControl = "public, max-age=3600";
            context.Response.Headers.Vary = "Sec-Fetch-Mode";
            context.Response.Redirect(url, permanent: true);
            return Task.CompletedTask;
        });
    }
}
