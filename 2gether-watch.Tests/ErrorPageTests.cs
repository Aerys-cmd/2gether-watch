using _2gether_watch.Pages;
using Xunit;

namespace _2gether_watch.Tests;

public class ErrorPageTests
{
    [Theory]
    [InlineData("/tr/blog/yok", "", "tr")]
    [InlineData("/de", "en-US", "de")]
    [InlineData("/nope", "fr-FR,fr;q=0.9,en;q=0.8", "fr")]
    [InlineData("/nope", "pt-BR", "pt")]
    [InlineData("/nope", "ja-JP,ko;q=0.5", "en")]
    [InlineData("", "", "en")]
    public void PicksThePathLanguageThenTheBrowsers(string path, string accept, string expected) =>
        Assert.Equal(expected, ErrorModel.PickLanguage(path, accept).Code);

    [Fact]
    public void EveryLanguageHasItsOwnText()
    {
        var en = ErrorText.For("en");
        foreach (var code in new[] { "tr", "es", "pt", "de", "fr" })
            Assert.NotEqual(en.NotFoundTitle, ErrorText.For(code).NotFoundTitle);
    }
}
