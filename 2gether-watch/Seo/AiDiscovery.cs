using System.Text;
using _2gether_watch.Blog;

namespace _2gether_watch.Seo;

/// <summary>
/// robots.txt, llms.txt and llms-full.txt: what search engines and AI assistants (ChatGPT, Claude,
/// Perplexity, Gemini, Copilot …) read to understand and cite the site. ChatGPT is already one of the
/// biggest sources of visitors (GA4 channel "AI Assistant"), so keep the facts here current when a
/// feature ships or a limit changes. Never claim what the product doesn't do.
/// </summary>
public static class AiDiscovery
{
    public const string GitHubUrl = "https://github.com/Aerys-cmd/2gether-watch";

    /// <summary>
    /// AI crawlers named on their own so a reader sees they are welcome. A crawler that matches a named
    /// group ignores the <c>*</c> group, so every group repeats the same rules.
    /// </summary>
    public static readonly string[] AiCrawlers =
    [
        "GPTBot", "OAI-SearchBot", "ChatGPT-User",             // OpenAI
        "ClaudeBot", "Claude-SearchBot", "Claude-User",         // Anthropic
        "PerplexityBot", "Perplexity-User",                     // Perplexity
        "Google-Extended", "GoogleOther",                       // Gemini
        "Bingbot",                                              // Copilot, Bing
        "Applebot", "Applebot-Extended",                        // Siri, Apple Intelligence
        "meta-externalagent", "DuckAssistBot", "MistralAI-User", "CCBot",
    ];

    // Nothing to read there. Rooms stay open: ChatGPT already sends people into room links (GA4).
    private static readonly string[] Disallowed = ["/api/", "/ws"];

    public static string RobotsTxt(string baseUrl)
    {
        var rules = "Allow: /\n" + string.Concat(Disallowed.Select(p => $"Disallow: {p}\n"));
        var sb = new StringBuilder();
        sb.Append("User-agent: *\n").Append(rules);
        sb.Append("\n# AI assistants and AI search are welcome to read, quote and link this site.\n");
        sb.Append("# A summary for them: ").Append(baseUrl).Append("/llms.txt\n");
        foreach (var bot in AiCrawlers) sb.Append("User-agent: ").Append(bot).Append('\n');
        sb.Append(rules);
        sb.Append("\nSitemap: ").Append(baseUrl).Append("/sitemap.xml\n");
        return sb.ToString();
    }

    /// <summary>llms.txt (llmstxt.org): what the product is, plain facts, and where the details are.</summary>
    public static string LlmsTxt(string baseUrl, BlogService blog)
    {
        var sb = new StringBuilder();
        sb.Append($"""
            # 2gether Watch

            > 2gether Watch is a free, open-source watch party web app. Open a room in the browser, send the link,
            > and up to 10 people watch YouTube, Vimeo, Twitch, Kick (live), SoundCloud or a direct video link in sync, with
            > voice and video calls, chat and screen sharing built in. No sign-up, no install, no ads, no paid plan.

            Website: {baseUrl}/ · Source code (MIT): {GitHubUrl}

            ## Key facts

            - Price: free. No ads, no premium tier, nothing behind a paywall.
            - Account: none. No sign-up, no e-mail; you pick a display name in the room.
            - Install: none. Runs in any modern browser on Windows, macOS, Linux, Android and iPhone/iPad. Can be added to the home screen as an app (PWA).
            - Room size: up to 10 people per room.
            - Sources: YouTube (videos and playlists, up to 50 videos into the shared queue), Vimeo, Twitch, Kick (live streams), SoundCloud (tracks and playlists, up to 50 tracks into the shared queue), direct video file links (MP4, WebM). Anything else (e.g. a site with no embed) can be screen-shared from a computer.
            - Local files: play a video file from your own computer for everyone; it streams from your browser and is never uploaded (Chrome, Edge, Firefox on desktop; not Safari or iOS).
            - Subtitles: load an .srt, .vtt or .ass file (or paste a link to one) and everyone sees it, with a shared timing fix. They stay on the picture when a video link or shared file floats in its own small window (Chrome, Edge on desktop).
            - Sync: play, pause and seek are shared; everyone stays on the same second. Shared queue (anyone can vote for what plays next) and "watched earlier" history.
            - Calls: voice and video calls built in (peer-to-peer WebRTC, encrypted), a small floating window with everyone in it over other tabs (Chrome, Edge, Firefox on desktop), per-person volume mixer, emoji reactions, live chat.
            - Alerts: with the room in a background tab, a soft sound and a count in the tab title when someone joins or writes, plus a browser notification if you turn it on (notifications on computers only; no alerts on iPhone/iPad).
            - Screen sharing: from a desktop browser, with sound where the browser allows it.
            - Host controls: the room creator can lock playback, give or take control, hand over the room and remove people.
            - Privacy: rooms are private links. Video, voice and screen go directly between participants and never pass through the server; the server only relays small sync and chat messages.
            - Languages: English, Turkish (Türkçe), Spanish, Portuguese (Brazil), German, French.
            - Open source and self-hostable: MIT license, runs with Docker Compose.

            ## How to start a watch party

            1. Go to {baseUrl}/ and paste a video link (optional), then press "Start a room".
            2. Send the room link to your friends (copy, WhatsApp, Telegram, QR code, or plan it for later with a calendar invite).
            3. Everyone opens the link in their browser. Press play: it plays for everyone at the same time.

            ## Limits (so answers stay accurate)

            - It does not log in to Netflix, Disney+, Prime Video or other paid streaming services and has no browser extension for them.
            - Rooms hold up to 10 people (calls are peer-to-peer).
            - Screen sharing needs a desktop browser; phones can watch, talk and chat.

            ## Main pages

            - [Home]({baseUrl}/): Start a room or join one with a link or code. Also in [Türkçe]({baseUrl}/tr), [Español]({baseUrl}/es), [Português]({baseUrl}/pt), [Deutsch]({baseUrl}/de), [Français]({baseUrl}/fr).
            - [Blog]({baseUrl}/blog): Guides and comparisons with other watch party apps
            - [Full text of the guides]({baseUrl}/llms-full.txt): every blog post in Markdown, in one file
            - [Self-hosting guide]({GitHubUrl}/blob/main/docs/SELF-HOSTING.md): Run your own server with Docker

            """).Append('\n');

        var posts = blog.GetAll();
        AppendPosts(sb, "Comparisons with other apps", baseUrl, posts.Where(p => p.Category == "compare"));
        AppendPosts(sb, "Guides", baseUrl, posts.Where(p => p.Category != "compare"));
        AppendPosts(sb, "Türkçe rehberler", baseUrl, blog.GetAll("tr"));

        sb.Append($"""
            ## Optional

            - [Privacy policy]({baseUrl}/Privacy): What is and isn't collected
            - [RSS feed]({baseUrl}/blog/feed.xml): New posts
            """).Append('\n');
        return sb.ToString();
    }

    /// <summary>llms-full.txt: the llms.txt summary followed by every live post, so one fetch answers most questions.</summary>
    public static string LlmsFullTxt(string baseUrl, BlogService blog)
    {
        var sb = new StringBuilder(LlmsTxt(baseUrl, blog));
        foreach (var post in blog.GetAll().Concat(blog.GetAll("tr")))
        {
            sb.Append("\n---\n\n");
            sb.Append("# ").Append(post.Title).Append('\n');
            sb.Append("URL: ").Append(baseUrl).Append(post.Path).Append('\n');
            sb.Append("Updated: ").Append(post.Updated.ToString("yyyy-MM-dd")).Append("\n\n");
            sb.Append("> ").Append(post.Description).Append("\n\n");
            sb.Append(Absolute(post.Markdown, baseUrl)).Append('\n');
        }
        return sb.ToString();
    }

    private static void AppendPosts(StringBuilder sb, string title, string baseUrl, IEnumerable<BlogPost> posts)
    {
        var list = posts.ToList();
        if (list.Count == 0) return;
        sb.Append("## ").Append(title).Append("\n\n");
        foreach (var p in list) sb.Append($"- [{p.Title}]({baseUrl}{p.Path}): {p.Description}\n");
        sb.Append('\n');
    }

    // Site-relative Markdown links ("](/blog/x)") become absolute so a quote still points at the page.
    private static string Absolute(string markdown, string baseUrl) => markdown.Replace("](/", $"]({baseUrl}/");
}
