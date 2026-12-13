using _2gether_watch.Blog;
using Xunit;

namespace _2gether_watch.Tests;

/// <summary>Checks the real posts in Content/blog, so a typo in front-matter fails CI, not production.</summary>
public class BlogContentTests
{
    private static readonly string ContentDir = Path.GetFullPath(Path.Combine(
        AppContext.BaseDirectory, "..", "..", "..", "..", "2gether-watch", "Content", "blog"));

    // Far future: every scheduled post counts as live.
    private sealed class FarFuture : TimeProvider
    {
        public override DateTimeOffset GetUtcNow() => new(2100, 1, 1, 0, 0, 0, TimeSpan.Zero);
    }

    private static readonly BlogService Blog = new(ContentDir, new FarFuture());

    [Fact]
    public void EveryPostParses_WithTitleDescriptionAndKnownCategory()
    {
        var all = Blog.GetAllLanguages();
        Assert.NotEmpty(all);
        foreach (var p in all)
        {
            Assert.False(string.IsNullOrWhiteSpace(p.Description), p.Slug);
            Assert.InRange(p.Description.Length, 50, 200);
            Assert.Contains(p.Category, BlogText.En.Categories.Keys);
            Assert.True(p.Updated >= p.Date, p.Slug);
        }
    }

    [Fact]
    public void EveryTranslationPointsBack()
    {
        foreach (var p in Blog.GetAllLanguages().Where(p => p.Translation is not null))
        {
            var other = Blog.GetTranslation(p);
            Assert.True(other is not null, $"{p.Path}: translation '{p.Translation}' not found");
            Assert.Equal(p.Slug, other!.Translation);
        }
    }

    [Fact]
    public void InternalLinksPointToRealPages()
    {
        var paths = Blog.GetAllLanguages().Select(p => p.Path).ToHashSet();
        foreach (var p in Blog.GetAllLanguages())
        {
            foreach (System.Text.RegularExpressions.Match m in System.Text.RegularExpressions.Regex.Matches(p.Body, "href=\"(/(?:tr/)?blog/[^\"#?]+)\""))
                Assert.True(paths.Contains(m.Groups[1].Value), $"{p.Path} links to missing {m.Groups[1].Value}");
        }
    }
}
