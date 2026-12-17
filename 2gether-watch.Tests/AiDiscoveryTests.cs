using _2gether_watch.Blog;
using _2gether_watch.Seo;
using Xunit;

namespace _2gether_watch.Tests;

public class AiDiscoveryTests : IDisposable
{
    private const string Base = "https://example.test";
    private readonly string _dir = Directory.CreateTempSubdirectory().FullName;

    public AiDiscoveryTests()
    {
        Directory.CreateDirectory(Path.Combine(_dir, "tr"));
        Write("vs-other", "Us vs Other", "compare", "2020-01-01", true, "See [the home page](/) and **bold**.");
        Write("how-to", "How To", "guide", "2020-01-02", true, "## Step\n\nDo it.");
        Write("later", "Not Yet", "guide", "2999-01-01", true, "Hidden.");
        Write(Path.Combine("tr", "nasil"), "Nasıl", "guide", "2020-01-03", true, "Türkçe metin.");
    }

    private void Write(string slug, string title, string category, string date, bool published, string body) =>
        File.WriteAllText(Path.Combine(_dir, $"{slug}.md"),
            $"---\ntitle: {title}\ndescription: {title} description\nkeyword: k\ncategory: {category}\ndate: {date}\npublished: {published.ToString().ToLowerInvariant()}\n---\n\n{body}\n");

    private BlogService Blog => new(_dir);

    [Fact]
    public void RobotsWelcomesAiCrawlersWithTheSameRules()
    {
        var robots = AiDiscovery.RobotsTxt(Base);

        Assert.StartsWith("User-agent: *\nAllow: /\nDisallow: /api/\nDisallow: /ws\n", robots);
        foreach (var bot in new[] { "GPTBot", "OAI-SearchBot", "ChatGPT-User", "ClaudeBot", "PerplexityBot", "Google-Extended", "Bingbot" })
            Assert.Contains($"User-agent: {bot}\n", robots);
        // A named group replaces *, so the AI group must carry the rules too.
        Assert.Equal(2, robots.Split("Allow: /\n").Length - 1);
        Assert.DoesNotContain("Disallow: /\n", robots);
        Assert.EndsWith($"Sitemap: {Base}/sitemap.xml\n", robots);
    }

    [Fact]
    public void LlmsTxtHasSummaryFactsAndLiveLinks()
    {
        var text = AiDiscovery.LlmsTxt(Base, Blog);

        Assert.StartsWith("# 2gether Watch\n\n> ", text);
        Assert.Contains("## Key facts", text);
        Assert.Contains("up to 10 people", text);
        Assert.Contains($"- [Us vs Other]({Base}/blog/vs-other): Us vs Other description", text);
        Assert.Contains($"- [How To]({Base}/blog/how-to)", text);
        Assert.Contains($"- [Nasıl]({Base}/tr/blog/nasil)", text);
        Assert.DoesNotContain("Not Yet", text);
        Assert.True(text.IndexOf("## Comparisons") < text.IndexOf("[Us vs Other]"));
        Assert.True(text.IndexOf("## Guides") < text.IndexOf("[How To]"));
        Assert.Contains($"{Base}/llms-full.txt", text);
    }

    [Fact]
    public void LlmsFullTxtHasEveryLivePostAsMarkdownWithAbsoluteLinks()
    {
        var text = AiDiscovery.LlmsFullTxt(Base, Blog);

        Assert.Contains($"# Us vs Other\nURL: {Base}/blog/vs-other\n", text);
        Assert.Contains($"See [the home page]({Base}/) and **bold**.", text);
        Assert.Contains("## Step\n\nDo it.", text);
        Assert.Contains("Türkçe metin.", text);
        Assert.DoesNotContain("Hidden.", text);
        Assert.DoesNotContain("<p>", text);
    }

    public void Dispose() => Directory.Delete(_dir, recursive: true);
}
