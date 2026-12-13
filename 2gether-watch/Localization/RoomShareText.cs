namespace _2gether_watch.Localization;

/// <summary>
/// Words of a room link's preview card (og:title / og:description), in the inviter's language:
/// the invite link carries it as <c>?l=tr</c>. {0} is the video's title.
/// </summary>
public sealed record RoomShareText(string TitleWithVideo, string Title, string Description, string ImageAlt, string Scheduled)
{
    private static readonly Dictionary<string, RoomShareText> ByCode = new()
    {
        ["en"] = new("Watch “{0}” with me",
            "Come watch with me",
            "Open the link and you're in: synced video, chat and cameras. No sign-up, no app, no ads.",
            "A 2gether Watch room: a shared video with friends' cameras beside it",
            "Watch with me, {0}"),
        ["tr"] = new("“{0}” videosunu benimle izle",
            "Gel, birlikte izleyelim",
            "Linke dokun, odadasın: senkron video, sohbet ve kamera. Üyelik yok, uygulama yok, reklam yok.",
            "Bir 2gether Watch odası: ortak video ve yanında arkadaşların kameraları",
            "{0} birlikte izleyelim"),
        ["es"] = new("Mira “{0}” conmigo",
            "Ven a ver vídeos conmigo",
            "Abre el enlace y ya estás dentro: vídeo sincronizado, chat y cámaras. Sin registro, sin app, sin anuncios.",
            "Una sala de 2gether Watch: un vídeo compartido con las cámaras de los amigos al lado",
            "Veamos juntos, {0}"),
        ["pt"] = new("Assista “{0}” comigo",
            "Vem assistir comigo",
            "Abra o link e pronto: vídeo sincronizado, chat e câmeras. Sem cadastro, sem app, sem anúncios.",
            "Uma sala do 2gether Watch: um vídeo compartilhado com as câmeras dos amigos ao lado",
            "Vamos assistir juntos, {0}"),
        ["de"] = new("Schau „{0}“ mit mir",
            "Komm, wir schauen zusammen",
            "Link öffnen und du bist drin: synchrones Video, Chat und Kameras. Ohne Anmeldung, ohne App, ohne Werbung.",
            "Ein 2gether-Watch-Raum: ein gemeinsames Video, daneben die Kameras der Freunde",
            "Lass uns zusammen schauen, {0}"),
        ["fr"] = new("Regarde « {0} » avec moi",
            "Viens regarder avec moi",
            "Ouvre le lien et c'est parti : vidéo synchronisée, chat et caméras. Sans inscription, sans appli, sans pub.",
            "Un salon 2gether Watch : une vidéo partagée avec les caméras des amis à côté",
            "Regardons ensemble, {0}"),
    };

    public static RoomShareText For(SiteLanguage lang) => ByCode.GetValueOrDefault(lang.Code) ?? ByCode["en"];

    public static IEnumerable<string> Codes => ByCode.Keys;

    public string TitleFor(string? videoTitle) =>
        string.IsNullOrWhiteSpace(videoTitle) ? Title : string.Format(TitleWithVideo, videoTitle);

    /// <summary>A planned watch party: the time leads, the video (if any) follows.</summary>
    public string TitleFor(string? videoTitle, string when) =>
        string.Format(Scheduled, when) + (string.IsNullOrWhiteSpace(videoTitle) ? "" : $" · “{videoTitle}”");
}
