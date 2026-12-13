using System.Diagnostics;
using _2gether_watch.Localization;
using Microsoft.AspNetCore.Diagnostics;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.RazorPages;

namespace _2gether_watch.Pages;

/// <summary>
/// "Page not found" and "something went wrong", in the visitor's language: the language of the
/// path they asked for (<c>/tr/…</c>), else their browser's, else English.
/// </summary>
[ResponseCache(Duration = 0, Location = ResponseCacheLocation.None, NoStore = true)]
[IgnoreAntiforgeryToken]
public class ErrorModel : PageModel
{
    public string? RequestId { get; private set; }
    public bool ShowRequestId => !NotFoundPage && !string.IsNullOrEmpty(RequestId);
    public bool NotFoundPage { get; private set; }
    public SiteLanguage Lang { get; private set; } = SiteLanguage.En;
    public ErrorText T => ErrorText.For(Lang.Code);

    public void OnGet(int? code) => Load(code);
    public void OnPost(int? code) => Load(code);

    private void Load(int? code)
    {
        RequestId = Activity.Current?.Id ?? HttpContext.TraceIdentifier;
        NotFoundPage = code == 404;
        var original = HttpContext.Features.Get<IStatusCodeReExecuteFeature>()?.OriginalPath
            ?? HttpContext.Features.Get<IExceptionHandlerPathFeature>()?.Path ?? "";
        Lang = PickLanguage(original, Request.Headers.AcceptLanguage.ToString());
        // Show the page, but keep the real status for browsers and crawlers.
        if (code is >= 400 and < 600) Response.StatusCode = code.Value;
    }

    public static SiteLanguage PickLanguage(string path, string acceptLanguage)
    {
        var first = path.Split('/', StringSplitOptions.RemoveEmptyEntries).FirstOrDefault();
        var byPath = SiteLanguage.All.FirstOrDefault(l => string.Equals(l.Code, first, StringComparison.OrdinalIgnoreCase));
        if (byPath is not null) return byPath;
        foreach (var part in acceptLanguage.Split(',', StringSplitOptions.RemoveEmptyEntries))
        {
            var code = part.Split(';')[0].Trim().Split('-', '_')[0];
            var match = SiteLanguage.All.FirstOrDefault(l => string.Equals(l.Code, code, StringComparison.OrdinalIgnoreCase));
            if (match is not null) return match;
        }
        return SiteLanguage.En;
    }
}

public sealed record ErrorText(string NotFoundTitle, string NotFoundBody, string ErrorTitle, string ErrorBody, string Home, string NewRoom)
{
    private static readonly Dictionary<string, ErrorText> ByCode = new()
    {
        ["en"] = new("Page not found", "This link doesn't go anywhere. Maybe it was mistyped, or the page has moved.",
            "Something went wrong", "That's on us. Try again in a moment.", "Back to home", "Start a room"),
        ["tr"] = new("Sayfa bulunamadı", "Bu bağlantı bir yere çıkmıyor. Yanlış yazılmış ya da sayfa taşınmış olabilir.",
            "Bir şeyler ters gitti", "Sorun bizde. Birazdan tekrar dene.", "Ana sayfaya dön", "Oda aç"),
        ["es"] = new("Página no encontrada", "Este enlace no lleva a ninguna parte. Puede que esté mal escrito o que la página se haya movido.",
            "Algo salió mal", "Es culpa nuestra. Inténtalo de nuevo en un momento.", "Volver al inicio", "Crear una sala"),
        ["pt"] = new("Página não encontrada", "Este link não leva a lugar nenhum. Talvez tenha sido digitado errado ou a página mudou de lugar.",
            "Algo deu errado", "A culpa é nossa. Tente de novo daqui a pouco.", "Voltar ao início", "Criar uma sala"),
        ["de"] = new("Seite nicht gefunden", "Dieser Link führt nirgendwohin. Vielleicht ein Tippfehler, oder die Seite ist umgezogen.",
            "Etwas ist schiefgelaufen", "Das liegt an uns. Versuch es gleich noch einmal.", "Zur Startseite", "Raum starten"),
        ["fr"] = new("Page introuvable", "Ce lien ne mène nulle part. Il est peut-être mal saisi, ou la page a été déplacée.",
            "Une erreur s'est produite", "C'est de notre faute. Réessaie dans un instant.", "Retour à l'accueil", "Créer un salon"),
    };

    public static ErrorText For(string code) => ByCode.TryGetValue(code, out var t) ? t : ByCode["en"];
}
