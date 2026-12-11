using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.Extensions.Options;

namespace _2gether_watch.Errors;

/// <summary>
/// Error reporting to a Sentry-compatible server (GlitchTip). Bound from the "Sentry" section,
/// so the single secret is the env var <c>Sentry__Dsn</c>. The Sentry SDK reads the same
/// section for backend errors; nothing is reported when it is unset.
/// </summary>
public sealed class ErrorReportingOptions
{
    public const string SectionName = "Sentry";
    public string? Dsn { get; set; }
    public bool Enabled => SentryDsn.TryParse(Dsn, out _);
}

public static class AppVersion
{
    /// <summary>The release this build came from (e.g. "1.2.0"), without the "+commit" suffix.</summary>
    public static readonly string Value =
        (typeof(AppVersion).Assembly
            .GetCustomAttributes(typeof(System.Reflection.AssemblyInformationalVersionAttribute), false)
            .OfType<System.Reflection.AssemblyInformationalVersionAttribute>().FirstOrDefault()?.InformationalVersion
         ?? "0.0.0").Split('+')[0];
}

/// <summary>The parts of a DSN (<c>https://key@host[/prefix]/projectId</c>) a forwarder needs.</summary>
public sealed record SentryDsn(string Key, Uri EnvelopeUrl, string Raw)
{
    public static bool TryParse(string? dsn, out SentryDsn parsed)
    {
        parsed = null!;
        if (string.IsNullOrWhiteSpace(dsn) || !Uri.TryCreate(dsn.Trim(), UriKind.Absolute, out var uri)) return false;
        if (uri.Scheme is not ("https" or "http") || string.IsNullOrEmpty(uri.UserInfo)) return false;
        var key = uri.UserInfo.Split(':')[0];
        var path = uri.AbsolutePath.TrimEnd('/');
        var slash = path.LastIndexOf('/');
        if (key.Length == 0 || slash < 0) return false;
        var project = path[(slash + 1)..];
        if (project.Length == 0 || !project.All(char.IsAsciiLetterOrDigit)) return false;
        var prefix = path[..slash];
        var port = uri.IsDefaultPort ? "" : $":{uri.Port}";
        var envelope = new Uri($"{uri.Scheme}://{uri.Host}{port}{prefix}/api/{project}/envelope/?sentry_key={Uri.EscapeDataString(key)}");
        parsed = new SentryDsn(key, envelope, dsn.Trim());
        return true;
    }
}

/// <summary>
/// Receives Sentry envelopes from the browser at <c>/api/errors</c> and forwards them to the
/// configured DSN. The browser never sees the DSN: its SDK is configured with a placeholder
/// and this tunnel swaps in the real one. Also keeps reports clear of ad blockers.
/// </summary>
public sealed class ErrorTunnel(HttpClient http, IOptions<ErrorReportingOptions> options, ILogger<ErrorTunnel> logger)
{
    public const int MaxEnvelopeBytes = 200 * 1024;

    public enum Result { Forwarded, Disabled, Rejected, Failed }

    public async Task<Result> ForwardAsync(Stream body, CancellationToken ct)
    {
        if (!SentryDsn.TryParse(options.Value.Dsn, out var dsn)) return Result.Disabled;

        var buffer = new MemoryStream();
        var chunk = new byte[16 * 1024];
        int read;
        while ((read = await body.ReadAsync(chunk, ct)) > 0)
        {
            if (buffer.Length + read > MaxEnvelopeBytes) return Result.Rejected;
            buffer.Write(chunk, 0, read);
        }
        var bytes = buffer.ToArray();

        var newline = Array.IndexOf(bytes, (byte)'\n');
        if (newline <= 0) return Result.Rejected;
        JsonObject? header;
        try { header = JsonNode.Parse(Encoding.UTF8.GetString(bytes, 0, newline)) as JsonObject; }
        catch (JsonException) { return Result.Rejected; }
        if (header is null) return Result.Rejected;

        // The browser only knows a placeholder: put the real DSN in the envelope header.
        header["dsn"] = dsn.Raw;
        var rewritten = Encoding.UTF8.GetBytes(header.ToJsonString());
        var payload = new byte[rewritten.Length + bytes.Length - newline];
        rewritten.CopyTo(payload, 0);
        Array.Copy(bytes, newline, payload, rewritten.Length, bytes.Length - newline);

        try
        {
            using var request = new HttpRequestMessage(HttpMethod.Post, dsn.EnvelopeUrl)
            {
                Content = new ByteArrayContent(payload),
            };
            request.Content.Headers.ContentType = new("application/x-sentry-envelope");
            using var response = await http.SendAsync(request, ct);
            if (response.IsSuccessStatusCode) return Result.Forwarded;
            logger.LogWarning("Error tunnel: upstream answered {Status}", (int)response.StatusCode);
            return Result.Failed;
        }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException)
        {
            logger.LogWarning("Error tunnel: upstream unreachable ({Error})", ex.Message);
            return Result.Failed;
        }
    }
}
