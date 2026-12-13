using _2gether_watch.Blog;
using Xunit;

namespace _2gether_watch.Tests;

public class BlogServiceTests : IDisposable
{
    private readonly string _dir = Directory.CreateTempSubdirectory().FullName;

    private void WritePost(string slug, string title, string description, string keyword,
        string date, bool published, string body)
    {
        File.WriteAllText(Path.Combine(_dir, $"{slug}.md"),
            $"""
             ---
             title: {title}
             description: {description}
             keyword: {keyword}
             date: {date}
             published: {published.ToString().ToLowerInvariant()}
             ---

             {body}
             """);
    }

    private BlogService CreateService() => new(_dir);

    [Fact]
    public void ParsesFrontMatterAndRendersMarkdown()
    {
        WritePost("hello-world", "Hello World", "A test post", "test keyword",
            "2020-01-01", published: true,
            body: "# Heading\n\nSome **bold** text.\n\n| A | B |\n|---|---|\n| 1 | 2 |");

        var post = CreateService().GetBySlug("hello-world");

        Assert.NotNull(post);
        Assert.Equal("hello-world", post!.Slug);
        Assert.Equal("Hello World", post.Title);
        Assert.Equal("A test post", post.Description);
        Assert.Equal("test keyword", post.Keyword);
        Assert.Equal(new DateOnly(2020, 1, 1), post.Date);
        Assert.Contains(">Heading</h1>", post.Body);
        Assert.Contains("<strong>bold</strong>", post.Body);
        Assert.Contains("<table>", post.Body);
    }

    [Fact]
    public void GetBySlug_UnknownSlug_ReturnsNull()
    {
        Assert.Null(CreateService().GetBySlug("does-not-exist"));
    }

    [Fact]
    public void GetAll_ExcludesUnpublished_ButGetBySlugStillResolvesIt()
    {
        WritePost("draft-post", "Draft", "Not ready yet", "kw",
            "2020-01-01", published: false, body: "Draft body.");

        var service = CreateService();

        Assert.DoesNotContain(service.GetAll(), p => p.Slug == "draft-post");
        Assert.NotNull(service.GetBySlug("draft-post"));
    }

    [Fact]
    public void GetAll_ExcludesFutureDatedPost_ButGetBySlugStillResolvesIt()
    {
        var futureDate = DateOnly.FromDateTime(DateTime.UtcNow.AddDays(30)).ToString("yyyy-MM-dd");
        WritePost("future-post", "Future", "Scheduled", "kw",
            futureDate, published: true, body: "Scheduled body.");

        var service = CreateService();

        Assert.DoesNotContain(service.GetAll(), p => p.Slug == "future-post");
        Assert.NotNull(service.GetBySlug("future-post"));
    }

    private void WriteRaw(string relativePath, string content)
    {
        var path = Path.Combine(_dir, relativePath);
        Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        File.WriteAllText(path, content);
    }

    [Fact]
    public void LoadsTurkishPostsFromSubfolder_AndLinksTranslations()
    {
        WriteRaw("movie-night.md", "---\ntitle: Movie night\ndate: 2020-01-01\npublished: true\ntranslation: film-gecesi\n---\nBody.");
        WriteRaw("tr/film-gecesi.md", "---\ntitle: Film gecesi\ndate: 2020-01-02\npublished: true\ntranslation: movie-night\n---\nGövde.");

        var service = CreateService();

        Assert.Equal(["movie-night"], service.GetAll("en").Select(p => p.Slug));
        Assert.Equal(["film-gecesi"], service.GetAll("tr").Select(p => p.Slug));
        Assert.Null(service.GetBySlug("film-gecesi"));
        var tr = service.GetBySlug("film-gecesi", "tr")!;
        Assert.Equal("/tr/blog/film-gecesi", tr.Path);
        Assert.Equal("/blog/movie-night", service.GetTranslation(tr)!.Path);
    }

    [Fact]
    public void GetTranslation_HidesScheduledTranslation()
    {
        var future = DateOnly.FromDateTime(DateTime.UtcNow.AddDays(10)).ToString("yyyy-MM-dd");
        WriteRaw("a.md", "---\ntitle: A\ndate: 2020-01-01\npublished: true\ntranslation: b\n---\nx");
        WriteRaw("tr/b.md", $"---\ntitle: B\ndate: {future}\npublished: true\ntranslation: a\n---\nx");

        var service = CreateService();

        Assert.Null(service.GetTranslation(service.GetBySlug("a")!));
        Assert.False(service.IsLive(service.GetBySlug("b", "tr")!));
    }

    [Fact]
    public void ExtractsHeadingsFaqAndMetadata()
    {
        WriteRaw("q.md", """
            ---
            title: Q
            date: 2020-01-01
            updated: 2020-02-01
            category: compare
            published: true
            ---
            Intro.

            ## How does it work?

            Like this.

            ## FAQ

            ### Is it free?

            Yes. **No** paid plan.

            ### Do I need an account?

            No.
            """);

        var post = CreateService().GetBySlug("q")!;

        Assert.Equal(new DateOnly(2020, 2, 1), post.Updated);
        Assert.Equal("compare", post.Category);
        Assert.Equal([("how-does-it-work", "How does it work?"), ("faq", "FAQ")], post.Headings);
        Assert.Equal([("Is it free?", "Yes. No paid plan."), ("Do I need an account?", "No.")], post.Faq);
        Assert.Contains("id=\"how-does-it-work\"", post.Body);
    }

    [Fact]
    public void GetRelated_PrefersSameCategory()
    {
        WriteRaw("a.md", "---\ntitle: A\ndate: 2020-01-01\ncategory: guide\npublished: true\n---\nx");
        WriteRaw("b.md", "---\ntitle: B\ndate: 2020-01-03\ncategory: compare\npublished: true\n---\nx");
        WriteRaw("c.md", "---\ntitle: C\ndate: 2020-01-02\ncategory: guide\npublished: true\n---\nx");

        var service = CreateService();

        Assert.Equal(["c", "b"], service.GetRelated(service.GetBySlug("a")!).Select(p => p.Slug));
    }

    [Fact]
    public void Sitemap_ListsLivePostsWithHreflang_AndSkipsScheduled()
    {
        var future = DateOnly.FromDateTime(DateTime.UtcNow.AddDays(10)).ToString("yyyy-MM-dd");
        WriteRaw("a.md", "---\ntitle: A\ndate: 2020-01-01\npublished: true\ntranslation: b\n---\nx");
        WriteRaw("tr/b.md", "---\ntitle: B\ndate: 2020-01-02\npublished: true\ntranslation: a\n---\nx");
        WriteRaw("later.md", $"---\ntitle: Later\ndate: {future}\npublished: true\n---\nx");

        var xml = BlogFeeds.Sitemap("https://example.com", CreateService());

        Assert.Contains("<loc>https://example.com/tr/blog/b</loc>", xml);
        Assert.Contains("hreflang=\"tr\" href=\"https://example.com/tr/blog/b\"", xml);
        Assert.Contains("<loc>https://example.com/tr/blog</loc>", xml);
        Assert.DoesNotContain("later", xml);
    }

    [Fact]
    public void Sitemap_ListsEveryHomepageLanguage_WithAlternates()
    {
        var xml = BlogFeeds.Sitemap("https://example.com", CreateService());

        foreach (var path in new[] { "/", "/tr", "/es", "/pt", "/de", "/fr" })
            Assert.Contains($"<loc>https://example.com{path}</loc>", xml);
        Assert.Contains("hreflang=\"pt\" href=\"https://example.com/pt\"", xml);
        Assert.Contains("hreflang=\"x-default\" href=\"https://example.com/\"", xml);
    }

    public void Dispose() => Directory.Delete(_dir, recursive: true);
}
