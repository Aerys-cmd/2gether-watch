using System.Globalization;
using System.Text.RegularExpressions;
using Markdig;
using Markdig.Renderers.Html;
using Markdig.Syntax;
using Markdig.Syntax.Inlines;

namespace _2gether_watch.Blog;

/// <summary>
/// Loads blog posts from flat Markdown files with front-matter: English posts in the content
/// directory, other languages in a subdirectory named after the language (e.g. <c>tr/</c>).
/// Posts are read once, on first access, and cached for the process lifetime — no
/// file-watcher, restart to pick up new files.
///
/// Scheduling: a post whose <c>date</c> is in the future stays out of the index, sitemap, feed
/// and related links until that day (UTC), with no redeploy. Its own URL still renders (for
/// review) but is marked noindex until then.
/// </summary>
public sealed partial class BlogService
{
    public static readonly string[] Languages = ["en", "tr"];

    private static readonly MarkdownPipeline MarkdownPipeline =
        new MarkdownPipelineBuilder().UseAdvancedExtensions().Build();

    private static readonly HashSet<string> FaqHeadings = new(StringComparer.OrdinalIgnoreCase)
    {
        "FAQ", "Frequently asked questions", "SSS", "Sık sorulan sorular", "Sıkça sorulan sorular",
    };

    private readonly Lazy<List<BlogPost>> _posts;
    private readonly TimeProvider _time;

    public BlogService(string contentDirectory, TimeProvider? time = null)
    {
        _time = time ?? TimeProvider.System;
        _posts = new Lazy<List<BlogPost>>(() => LoadAll(contentDirectory));
    }

    private DateOnly Today => DateOnly.FromDateTime(_time.GetUtcNow().UtcDateTime);

    /// <summary>Live posts (published, date arrived) in a language, newest first. Powers the index page and feed.</summary>
    public IReadOnlyList<BlogPost> GetAll(string lang = "en") =>
        _posts.Value.Where(p => p.Lang == lang && p.IsLive(Today)).ToList();

    /// <summary>Live posts in every language, newest first. Powers the sitemap.</summary>
    public IReadOnlyList<BlogPost> GetAllLanguages() => _posts.Value.Where(p => p.IsLive(Today)).ToList();

    public bool IsLive(BlogPost post) => post.IsLive(Today);

    /// <summary>Looks up a post by slug regardless of published/date — lets scheduled posts be reviewed at their direct URL.</summary>
    public BlogPost? GetBySlug(string slug, string lang = "en") =>
        _posts.Value.FirstOrDefault(p => p.Lang == lang && string.Equals(p.Slug, slug, StringComparison.OrdinalIgnoreCase));

    /// <summary>The live translation of a post, if it names one.</summary>
    public BlogPost? GetTranslation(BlogPost post)
    {
        if (post.Translation is null) return null;
        var other = _posts.Value.FirstOrDefault(p => p.Lang != post.Lang &&
            string.Equals(p.Slug, post.Translation, StringComparison.OrdinalIgnoreCase));
        return other is not null && other.IsLive(Today) ? other : null;
    }

    /// <summary>Up to <paramref name="count"/> other live posts, same category first, then newest.</summary>
    public IReadOnlyList<BlogPost> GetRelated(BlogPost post, int count = 3) =>
        GetAll(post.Lang)
            .Where(p => p.Slug != post.Slug)
            .OrderByDescending(p => p.Category == post.Category)
            .ThenByDescending(p => p.Date)
            .Take(count)
            .ToList();

    private static List<BlogPost> LoadAll(string contentDirectory)
    {
        if (!Directory.Exists(contentDirectory))
            return [];

        var posts = new List<BlogPost>();
        foreach (var lang in Languages)
        {
            var dir = lang == "en" ? contentDirectory : Path.Combine(contentDirectory, lang);
            if (!Directory.Exists(dir)) continue;
            posts.AddRange(Directory.EnumerateFiles(dir, "*.md").Select(f => ParsePost(f, lang)));
        }
        return posts.OrderByDescending(p => p.Date).ThenBy(p => p.Slug, StringComparer.Ordinal).ToList();
    }

    private static BlogPost ParsePost(string path, string lang)
    {
        var slug = Path.GetFileNameWithoutExtension(path);
        var lines = File.ReadAllLines(path);

        if (lines.Length == 0 || lines[0].Trim() != "---")
            throw new InvalidOperationException($"Blog post '{slug}' is missing front-matter.");

        var fields = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        var i = 1;
        for (; i < lines.Length && lines[i].Trim() != "---"; i++)
        {
            var sep = lines[i].IndexOf(':');
            if (sep < 0) continue;
            var value = lines[i][(sep + 1)..].Trim();
            if (value.Length >= 2 && value[0] is '"' or '\'' && value[^1] == value[0])
                value = value[1..^1];
            fields[lines[i][..sep].Trim()] = value;
        }

        var bodyMarkdown = string.Join('\n', lines.Skip(i + 1)).Trim();
        var document = Markdown.Parse(bodyMarkdown, MarkdownPipeline);
        var date = ParseDate(fields.GetValueOrDefault("date", "1970-01-01"));

        return new BlogPost(
            Slug: slug,
            Title: fields.GetValueOrDefault("title", slug),
            Description: fields.GetValueOrDefault("description", ""),
            Keyword: fields.GetValueOrDefault("keyword", ""),
            Date: date,
            Published: bool.Parse(fields.GetValueOrDefault("published", "false")),
            Body: document.ToHtml(MarkdownPipeline))
        {
            Lang = lang,
            Markdown = bodyMarkdown,
            Updated = fields.TryGetValue("updated", out var u) ? ParseDate(u) : date,
            Category = fields.GetValueOrDefault("category", "guide"),
            Image = fields.GetValueOrDefault("image") is { Length: > 0 } img ? img : null,
            Translation = fields.GetValueOrDefault("translation") is { Length: > 0 } t ? t : null,
            ReadingMinutes = Math.Max(1, (int)Math.Round(WordRegex().Matches(bodyMarkdown).Count / 220.0)),
            Headings = document.Descendants<HeadingBlock>()
                .Where(h => h.Level == 2)
                .Select(h => (h.GetAttributes().Id ?? "", InlineText(h.Inline)))
                .Where(h => h.Item1.Length > 0)
                .ToList(),
            Faq = ExtractFaq(document, bodyMarkdown),
        };
    }

    private static DateOnly ParseDate(string s) =>
        DateOnly.ParseExact(s, "yyyy-MM-dd", CultureInfo.InvariantCulture);

    /// <summary>H3 questions under a "## FAQ" (or "## SSS") heading; the answer is the plain text up to the next heading.</summary>
    private static List<(string, string)> ExtractFaq(MarkdownDocument document, string source)
    {
        var faq = new List<(string, string)>();
        var inFaq = false;
        for (var b = 0; b < document.Count; b++)
        {
            if (document[b] is not HeadingBlock heading) continue;
            if (heading.Level <= 2) { inFaq = heading.Level == 2 && FaqHeadings.Contains(InlineText(heading.Inline)); continue; }
            if (!inFaq || heading.Level != 3) continue;

            var start = heading.Span.End + 1;
            var next = document.Skip(b + 1).FirstOrDefault(x => x is HeadingBlock);
            var end = next?.Span.Start ?? source.Length;
            var answer = Markdown.ToPlainText(source[start..end], MarkdownPipeline).Trim();
            answer = WhitespaceRegex().Replace(answer, " ");
            if (answer.Length > 0) faq.Add((InlineText(heading.Inline), answer));
        }
        return faq;
    }

    private static string InlineText(ContainerInline? inline) =>
        inline is null ? "" : string.Concat(inline.Descendants<LiteralInline>().Select(l => l.Content.ToString())).Trim();

    [GeneratedRegex(@"\S+")]
    private static partial Regex WordRegex();

    [GeneratedRegex(@"\s+")]
    private static partial Regex WhitespaceRegex();
}
