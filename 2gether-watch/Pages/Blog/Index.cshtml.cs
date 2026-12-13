using _2gether_watch.Blog;
using Microsoft.AspNetCore.Mvc.RazorPages;

namespace _2gether_watch.Pages.Blog;

public class IndexModel(BlogService blogService) : PageModel
{
    public IReadOnlyList<BlogPost> Posts { get; private set; } = [];
    public IReadOnlyList<string> Categories { get; private set; } = [];
    public string? Category { get; private set; }
    public bool HasOtherLanguage { get; private set; }
    public BlogText T { get; private set; } = BlogText.En;
    public string BaseUrl { get; private set; } = string.Empty;

    public void OnGet(string? c)
    {
        T = BlogText.For(BlogText.LangFromPath(Request.Path));
        var all = blogService.GetAll(T.Lang);
        Categories = all.Select(p => p.Category).Distinct().ToList();
        Category = c is not null && Categories.Contains(c) ? c : null;
        Posts = Category is null ? all : all.Where(p => p.Category == Category).ToList();
        HasOtherLanguage = blogService.GetAll(T.Lang == "en" ? "tr" : "en").Count > 0;
        BaseUrl = Request.PublicBaseUrl();
    }
}
