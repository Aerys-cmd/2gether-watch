using _2gether_watch.Seo;
using Microsoft.AspNetCore.Http;
using Xunit;

namespace _2gether_watch.Tests;

public class OldHostRedirectTests
{
    private static readonly SiteOptions Site = new()
    {
        PublicUrl = "https://new.example/",
        RedirectHosts = "old.example, www.new.example",
    };

    private static string? Target(string host, string path = "/", string query = "", string method = "GET",
        string? fetchMode = null, SiteOptions? site = null)
    {
        var request = new DefaultHttpContext().Request;
        request.Method = method;
        request.Host = new HostString(host);
        request.Path = path;
        request.QueryString = new QueryString(query);
        if (fetchMode is not null) request.Headers["Sec-Fetch-Mode"] = fetchMode;
        return OldHostRedirect.Target(request, site ?? Site);
    }

    [Theory]
    [InlineData("old.example", "/room/film-gecesi", "?l=tr&v=https%3A%2F%2Fyoutu.be%2Fx", "https://new.example/room/film-gecesi?l=tr&v=https%3A%2F%2Fyoutu.be%2Fx")]
    [InlineData("OLD.example", "/", "", "https://new.example/")]
    [InlineData("www.new.example", "/tr/blog", "", "https://new.example/tr/blog")]
    [InlineData("old.example", "/sitemap.xml", "", "https://new.example/sitemap.xml")]
    [InlineData("old.example", "//evil.example", "", "https://new.example//evil.example")]
    public void AnOldHostGoesToTheSamePage(string host, string path, string query, string expected) =>
        Assert.Equal(expected, Target(host, path, query));

    [Fact]
    public void ABrowserOpeningAPageIsRedirected() =>
        Assert.Equal("https://new.example/room/a", Target("old.example", "/room/a", fetchMode: "navigate"));

    [Theory]
    [InlineData("/ws", "GET", "websocket")]
    [InlineData("/ws", "GET", null)]
    [InlineData("/api/ice-servers", "GET", null)]
    [InlineData("/api/errors", "POST", "cors")]
    [InlineData("/app/assets/chunk.js", "GET", "cors")]
    [InlineData("/sw.js", "GET", "same-origin")]
    public void ATabStillOpenOnTheOldHostKeepsWorking(string path, string method, string? fetchMode) =>
        Assert.Null(Target("old.example", path, method: method, fetchMode: fetchMode));

    [Fact]
    public void OtherHostsAndTheNewOneAreAnsweredHere()
    {
        Assert.Null(Target("new.example"));
        Assert.Null(Target("localhost"));
        Assert.Null(Target("new.example", site: new() { PublicUrl = "https://new.example", RedirectHosts = "new.example" }));
    }

    [Fact]
    public void NothingIsRedirectedWithoutBothSettings()
    {
        Assert.Null(Target("old.example", site: new() { PublicUrl = "https://new.example" }));
        Assert.Null(Target("old.example", site: new() { RedirectHosts = "old.example" }));
    }
}
