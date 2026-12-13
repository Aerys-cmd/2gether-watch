using System.Text.Encodings.Web;
using System.Text.Json;
using _2gether_watch.Blog;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.RazorPages;

namespace _2gether_watch.Pages.Blog;

public class PostModel(BlogService blogService) : PageModel
{
    private static readonly JsonSerializerOptions JsonOptions = new()
    {
        // Keep "<" escaped so a post can never close the script tag; leave non-ASCII (ç, ş) readable.
        Encoder = JavaScriptEncoder.Create(System.Text.Unicode.UnicodeRanges.All),
    };

    public BlogPost Post { get; private set; } = null!;
    public BlogPost? Translation { get; private set; }
    public IReadOnlyList<BlogPost> Related { get; private set; } = [];
    public bool IsLive { get; private set; }
    public BlogText T { get; private set; } = BlogText.En;
    public string BaseUrl { get; set; } = string.Empty;
    public string ImageUrl { get; private set; } = string.Empty;
    public string JsonLd { get; private set; } = string.Empty;

    public IActionResult OnGet(string slug)
    {
        T = BlogText.For(BlogText.LangFromPath(Request.Path));
        var post = blogService.GetBySlug(slug, T.Lang);
        if (post is null)
            return NotFound();

        Post = post;
        IsLive = blogService.IsLive(post);
        Translation = blogService.GetTranslation(post);
        Related = blogService.GetRelated(post);
        BaseUrl = Request.PublicBaseUrl();
        ImageUrl = BaseUrl + (post.Image ?? "/img/home/og-room.jpg");
        var url = BaseUrl + post.Path;
        var blogUrl = BaseUrl + T.BlogPath;

        var graph = new List<object>
        {
            new Dictionary<string, object>
            {
                ["@type"] = "BlogPosting",
                ["@id"] = url + "#post",
                ["headline"] = post.Title,
                ["description"] = post.Description,
                ["inLanguage"] = T.Locale,
                ["datePublished"] = post.Date.ToString("yyyy-MM-dd"),
                ["dateModified"] = post.Updated.ToString("yyyy-MM-dd"),
                ["mainEntityOfPage"] = url,
                ["image"] = ImageUrl,
                ["articleSection"] = T.Category(post.Category),
                ["author"] = new Dictionary<string, object> { ["@type"] = "Organization", ["name"] = "2gether Watch", ["url"] = BaseUrl + "/" },
                ["publisher"] = new Dictionary<string, object>
                {
                    ["@type"] = "Organization",
                    ["name"] = "2gether Watch",
                    ["logo"] = new Dictionary<string, object> { ["@type"] = "ImageObject", ["url"] = BaseUrl + "/logo.svg" },
                },
            },
            new Dictionary<string, object>
            {
                ["@type"] = "BreadcrumbList",
                ["itemListElement"] = new object[]
                {
                    Crumb(1, "2gether Watch", BaseUrl + "/"),
                    Crumb(2, "Blog", blogUrl),
                    Crumb(3, post.Title, url),
                },
            },
        };
        if (post.Faq.Count > 0)
        {
            graph.Add(new Dictionary<string, object>
            {
                ["@type"] = "FAQPage",
                ["mainEntity"] = post.Faq.Select(f => new Dictionary<string, object>
                {
                    ["@type"] = "Question",
                    ["name"] = f.Question,
                    ["acceptedAnswer"] = new Dictionary<string, object> { ["@type"] = "Answer", ["text"] = f.Answer },
                }).ToList(),
            });
        }

        JsonLd = JsonSerializer.Serialize(new Dictionary<string, object>
        {
            ["@context"] = "https://schema.org",
            ["@graph"] = graph,
        }, JsonOptions);
        return Page();
    }

    private static Dictionary<string, object> Crumb(int position, string name, string item) => new()
    {
        ["@type"] = "ListItem", ["position"] = position, ["name"] = name, ["item"] = item,
    };
}
