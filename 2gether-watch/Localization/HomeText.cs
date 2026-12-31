namespace _2gether_watch.Localization;

/// <summary>Homepage strings per language. Values ending in <c>Html</c> are trusted markup.</summary>
public sealed class HomeText
{
    public required string Title { get; init; }
    public required string Description { get; init; }
    public required string Keywords { get; init; }
    public required string OgImageAlt { get; init; }
    public required string Skip { get; init; }
    public required string NavHow { get; init; }
    public required string NavJoin { get; init; }
    public required string Language { get; init; }
    public required string RoomFull { get; init; }
    public required string Dismiss { get; init; }
    public required string RecentTitle { get; init; }
    public required string RecentNote { get; init; }
    public required string RecentRoom { get; init; } // {id}: a room with no names or video to show
    public required string RecentRemove { get; init; } // {room}
    public required string HeroHtml { get; init; }
    public required string Lede { get; init; }
    public required string StartLabel { get; init; }
    public required string StartButton { get; init; }
    public required string PasteButton { get; init; }
    public required string StartWithVideo { get; init; } // the start button once a link is in the field
    public required string PreviewText { get; init; }
    public required string[] Promises { get; init; } // three short "no …" promises under the start button
    public required string DemoLink { get; init; }
    public required string DemoTitle { get; init; }
    public required string DemoText { get; init; }
    public required string DemoAlt { get; init; }
    public required string InstallTitle { get; init; }
    public required string InstallText { get; init; }
    public required string InstallButton { get; init; }
    public required string InstallIos { get; init; } // {share} becomes the Share icon
    public required string ShotDesktopAlt { get; init; }
    public required string ShotPhoneAlt { get; init; }
    public required string ShotCaption { get; init; }
    public required string Film { get; init; }
    public required string HowTitle { get; init; }
    public required string[] Steps { get; init; } // title, text × 3
    public required string FeaturesTitle { get; init; }
    public required string[] Features { get; init; } // title, text × 6
    public required string FaqTitle { get; init; }
    public required string[] Faq { get; init; } // question, answer × 4
    public required string OpenSource { get; init; } // the words in Faq[1] that link to GitHub
    public required string JoinTitle { get; init; }
    public required string JoinText { get; init; }
    public required string JoinPlaceholder { get; init; }
    public required string JoinLabel { get; init; }
    public required string JoinButton { get; init; }
    public required string Privacy { get; init; }
    public required string GitHub { get; init; }
    public required string BadVideo { get; init; }
    public required string BadRoom { get; init; }
    public required string EmptyRoom { get; init; }

    public static HomeText For(SiteLanguage lang) => lang.Code switch
    {
        "tr" => Tr,
        "es" => Es,
        "pt" => Pt,
        "de" => De,
        "fr" => Fr,
        _ => En,
    };

    public static readonly HomeText En = new()
    {
        Title = "2gether Watch — Watch Videos Together in Perfect Sync",
        Description = "Watch videos together in perfect sync from anywhere. Free watch party app with calls, live chat, and screen sharing. No sign-up required.",
        Keywords = "watch together, watch party, video sync, watch videos together, online watch party, video chat, screen sharing, YouTube watch party, free watch party",
        OgImageAlt = "A 2gether Watch room: three friends watching the same video with chat on the side",
        Skip = "Skip to start a room",
        NavHow = "How it works",
        NavJoin = "Join a room",
        Language = "Language",
        RoomFull = "That room is full (10 people). Start your own, or try another link.",
        Dismiss = "Dismiss",
        RecentTitle = "Your rooms",
        RecentNote = "Kept only in this browser.",
        RecentRoom = "Room {id}",
        RecentRemove = "Remove from the list: {room}",
        HeroHtml = "Watch together.<br><em>Same second.</em><br>Any distance.",
        Lede = "Start a room, send one link, press play. Everyone sees the same frame, hears each other and chats on the side.",
        StartLabel = "Paste a YouTube, Vimeo or Twitch link · optional",
        StartButton = "Start a room",
        PasteButton = "Paste",
        StartWithVideo = "Start the room with this video",
        PreviewText = "This video will be waiting in your room.",
        DemoLink = "See a 15-second demo",
        DemoTitle = "One presses play, everyone watches",
        DemoText = "A real room: Ayşe presses play on a laptop and Mert's phone follows in the same second. Chat, pause, keep going together.",
        DemoAlt = "Screen recording: a 2gether Watch room on a laptop and on a phone, playing and pausing at the same moment while two friends chat.",
        InstallTitle = "Keep it on your home screen",
        InstallText = "Next time it opens like an app. No store, no download.",
        InstallButton = "Add to home screen",
        InstallIos = "On iPhone or iPad: tap Share {share}, then “Add to Home Screen”.",
        Promises = ["No sign-up", "No ads", "Nothing to install"],
        ShotDesktopAlt = "A 2gether Watch room on a laptop: the video is paused at 0:58 for three friends, Deniz, Ayşe and Mert, who chat on the side.",
        ShotPhoneAlt = "The same room on Ayşe's phone, at the same second.",
        ShotCaption = "A real room.",
        Film = "Film",
        HowTitle = "Three steps, under a minute",
        Steps =
        [
            "Start a room", "One tap. No account, no download. Paste a video now or later.",
            "Send the link", "WhatsApp, Telegram, anywhere. Your friend opens it and they're in.",
            "Press play", "Pause for snacks, rewind the good part. It happens for everyone.",
        ],
        FeaturesTitle = "Built for the couch you can't share",
        Features =
        [
            "Play, pause, skip: together", "Anyone can control the video and everyone follows. Late arrivals jump to the right spot.",
            "Faces and voices", "Turn on camera or mic when you want. Off by default, nothing asked on arrival.",
            "Chat on the side", "Talk without talking over the film.",
            "Share any screen", "Netflix tab, slides, a game: share it from a computer.",
            "Survives bad Wi-Fi", "Drops reconnect by themselves. Nobody has to reload.",
            "No accounts", "One link. Up to 10 people. Nothing to install.",
        ],
        FaqTitle = "Questions",
        Faq =
        [
            "Is it really free?", "Yes. No sign-up, no ads, no paid plan. The code is open source.",
            "What can we watch?", "YouTube, Vimeo, Twitch, Kick, SoundCloud or a direct video link. For everything else, share your screen from a computer.",
            "Does it work on phones?", "Yes, in the browser. Screen sharing needs a computer.",
            "Who can see our room?", "Only people with the link. Video and voice are encrypted and never pass through our server.",
        ],
        OpenSource = "open source",
        JoinTitle = "Got a room link or code?",
        JoinText = "Paste it here to jump in.",
        JoinPlaceholder = "2gether.watch/room/… or code",
        JoinLabel = "Room link or code",
        JoinButton = "Join",
        Privacy = "Privacy",
        GitHub = "Open source on GitHub",
        BadVideo = "That doesn't look like a video link. Paste a YouTube link, or leave it empty.",
        BadRoom = "That isn't a room link or code. Codes use letters, numbers, - and _.",
        EmptyRoom = "Paste the room link your friend sent, or its code.",
    };

    public static readonly HomeText Tr = new()
    {
        Title = "2gether Watch — Arkadaşlarınla Online Birlikte Video İzle",
        Description = "Nerede olursanız olun videoları aynı saniyede birlikte izleyin. Görüntülü arama, sohbet ve ekran paylaşımlı ücretsiz watch party. Üyelik gerekmez.",
        Keywords = "birlikte izle, birlikte film izleme, online birlikte video izleme, watch party, youtube birlikte izle, senkron video, ücretsiz watch party, arkadaşlarla film izleme",
        OgImageAlt = "Bir 2gether Watch odası: üç arkadaş aynı videoyu izliyor, yanda sohbet",
        Skip = "Oda açmaya geç",
        NavHow = "Nasıl çalışır",
        NavJoin = "Odaya katıl",
        Language = "Dil",
        RoomFull = "O oda dolu (10 kişi). Kendi odanı aç ya da başka bir link dene.",
        Dismiss = "Kapat",
        RecentTitle = "Son odaların",
        RecentNote = "Yalnızca bu tarayıcıda saklanır.",
        RecentRoom = "Oda {id}",
        RecentRemove = "Listeden kaldır: {room}",
        HeroHtml = "Birlikte izleyin.<br><em>Aynı saniyede.</em><br>Her mesafeden.",
        Lede = "Bir oda aç, tek bir link gönder, oynat. Herkes aynı kareyi görür, birbirini duyar ve yanda sohbet eder.",
        StartLabel = "YouTube, Vimeo veya Twitch linki yapıştır · isteğe bağlı",
        StartButton = "Oda aç",
        PasteButton = "Yapıştır",
        StartWithVideo = "Bu videoyla oda aç",
        PreviewText = "Bu video odanda seni bekliyor olacak.",
        DemoLink = "15 saniyelik demoyu izle",
        DemoTitle = "Biri oynatır, herkes izler",
        DemoText = "Gerçek bir oda: Ayşe dizüstünde oynatıyor, Mert'in telefonu aynı saniyede başlıyor. Sohbet edin, durdurun, birlikte devam edin.",
        DemoAlt = "Ekran kaydı: bir 2gether Watch odası dizüstü bilgisayarda ve telefonda aynı anda oynuyor ve duruyor, iki arkadaş sohbet ediyor.",
        InstallTitle = "Ana ekranında dursun",
        InstallText = "Bir dahaki sefere uygulama gibi açılır. Mağaza yok, indirme yok.",
        InstallButton = "Ana ekrana ekle",
        InstallIos = "iPhone veya iPad'de: Paylaş {share} simgesine, sonra “Ana Ekrana Ekle”ye dokun.",
        Promises = ["Üyelik yok", "Reklam yok", "Kurulum yok"],
        ShotDesktopAlt = "Dizüstü bilgisayarda bir 2gether Watch odası: video üç arkadaş, Deniz, Ayşe ve Mert için 0:58'de duraklatılmış, yanda sohbet ediyorlar.",
        ShotPhoneAlt = "Aynı oda Ayşe'nin telefonunda, aynı saniyede.",
        ShotCaption = "Gerçek bir oda.",
        Film = "Film",
        HowTitle = "Üç adım, bir dakikadan kısa",
        Steps =
        [
            "Oda aç", "Tek dokunuş. Hesap yok, indirme yok. Videoyu şimdi ya da sonra yapıştır.",
            "Linki gönder", "WhatsApp, Telegram, nereden istersen. Arkadaşın açar ve içeride.",
            "Oynat", "Atıştırmalık için durdur, güzel sahneyi geri sar. Herkeste aynı anda olur.",
        ],
        FeaturesTitle = "Paylaşamadığınız kanepe için yapıldı",
        Features =
        [
            "Oynat, durdur, atla: birlikte", "Videoyu herkes kontrol edebilir, herkes takip eder. Sonradan gelen doğru yere atlar.",
            "Yüzler ve sesler", "Kamerayı ya da mikrofonu istediğinde aç. Varsayılan olarak kapalı, girişte hiçbir izin istenmez.",
            "Yanda sohbet", "Filmin üstüne konuşmadan konuşun.",
            "Her ekranı paylaş", "Netflix sekmesi, sunum, oyun: bilgisayardan paylaş.",
            "Kötü Wi-Fi'ye dayanıklı", "Kopan bağlantılar kendiliğinden geri gelir. Kimse sayfayı yenilemek zorunda kalmaz.",
            "Hesap yok", "Tek link. 10 kişiye kadar. Kurulacak bir şey yok.",
        ],
        FaqTitle = "Sorular",
        Faq =
        [
            "Gerçekten ücretsiz mi?", "Evet. Üyelik yok, reklam yok, ücretli plan yok. Kodu açık kaynak.",
            "Neler izleyebiliriz?", "YouTube, Vimeo, Twitch, Kick, SoundCloud ya da doğrudan bir video linki. Geri kalan her şey için bilgisayardan ekranını paylaş.",
            "Telefonda çalışıyor mu?", "Evet, tarayıcıda. Ekran paylaşımı için bilgisayar gerekir.",
            "Odamızı kimler görebilir?", "Yalnızca linke sahip olanlar. Görüntü ve ses şifrelidir ve sunucumuzdan hiç geçmez.",
        ],
        OpenSource = "açık kaynak",
        JoinTitle = "Elinde bir oda linki ya da kodu mu var?",
        JoinText = "Hemen katılmak için buraya yapıştır.",
        JoinPlaceholder = "2gether.watch/room/… ya da kod",
        JoinLabel = "Oda linki ya da kodu",
        JoinButton = "Katıl",
        Privacy = "Gizlilik",
        GitHub = "GitHub'da açık kaynak",
        BadVideo = "Bu bir video linkine benzemiyor. Bir YouTube linki yapıştır ya da boş bırak.",
        BadRoom = "Bu bir oda linki ya da kodu değil. Kodlarda harf, rakam, - ve _ olur.",
        EmptyRoom = "Arkadaşının gönderdiği oda linkini ya da kodunu yapıştır.",
    };

    public static readonly HomeText Es = new()
    {
        Title = "2gether Watch — Ver videos juntos y sincronizados",
        Description = "Mira videos con tus amigos, sincronizados, desde cualquier lugar. Watch party gratis con videollamada, chat y pantalla compartida. Sin registro.",
        Keywords = "ver videos juntos, ver películas juntos online, watch party, ver youtube juntos, video sincronizado, watch party gratis, ver series con amigos",
        OgImageAlt = "Una sala de 2gether Watch: tres amigos viendo el mismo video con el chat al lado",
        Skip = "Ir a crear una sala",
        NavHow = "Cómo funciona",
        NavJoin = "Entrar a una sala",
        Language = "Idioma",
        RoomFull = "Esa sala está llena (10 personas). Crea la tuya o prueba otro enlace.",
        Dismiss = "Cerrar",
        RecentTitle = "Tus salas",
        RecentNote = "Solo se guardan en este navegador.",
        RecentRoom = "Sala {id}",
        RecentRemove = "Quitar de la lista: {room}",
        HeroHtml = "Mirar juntos.<br><em>El mismo segundo.</em><br>A cualquier distancia.",
        Lede = "Crea una sala, envía un enlace y dale a reproducir. Todos ven el mismo fotograma, se escuchan y chatean al lado.",
        StartLabel = "Pega un enlace de YouTube, Vimeo o Twitch · opcional",
        StartButton = "Crear una sala",
        PasteButton = "Pegar",
        StartWithVideo = "Crear la sala con este vídeo",
        PreviewText = "Este vídeo te estará esperando en tu sala.",
        DemoLink = "Ver una demo de 15 segundos",
        DemoTitle = "Uno le da a play, todos lo ven",
        DemoText = "Una sala real: Ayşe le da a play en un portátil y el móvil de Mert arranca en el mismo segundo. Chat, pausa, y todos siguen juntos.",
        DemoAlt = "Grabación de pantalla: una sala de 2gether Watch en un portátil y en un móvil, reproduciendo y pausando a la vez mientras dos amigos chatean.",
        InstallTitle = "Tenlo en tu pantalla de inicio",
        InstallText = "La próxima vez se abre como una app. Sin tienda, sin descargas.",
        InstallButton = "Añadir a pantalla de inicio",
        InstallIos = "En iPhone o iPad: toca Compartir {share} y luego “Añadir a pantalla de inicio”.",
        Promises = ["Sin registro", "Sin anuncios", "Nada que instalar"],
        ShotDesktopAlt = "Una sala de 2gether Watch en un portátil: el video está en pausa en 0:58 para tres amigos, Deniz, Ayşe y Mert, que chatean al lado.",
        ShotPhoneAlt = "La misma sala en el teléfono de Ayşe, en el mismo segundo.",
        ShotCaption = "Una sala real.",
        Film = "Película",
        HowTitle = "Tres pasos, menos de un minuto",
        Steps =
        [
            "Crea una sala", "Un toque. Sin cuenta, sin descargas. Pega un video ahora o después.",
            "Envía el enlace", "WhatsApp, Telegram, donde sea. Tu amigo lo abre y ya está dentro.",
            "Dale a reproducir", "Pausa para picar algo, rebobina la mejor parte. Pasa para todos.",
        ],
        FeaturesTitle = "Para ese sofá que no se puede compartir",
        Features =
        [
            "Reproducir, pausar, saltar: juntos", "Cualquiera puede controlar el video y todos lo siguen. Quien llega tarde salta al punto exacto.",
            "Caras y voces", "Enciende la cámara o el micro cuando quieras. Apagados por defecto, no se pide nada al entrar.",
            "Chat al lado", "Habla sin hablar encima de la película.",
            "Comparte cualquier pantalla", "Una pestaña de Netflix, diapositivas, un juego: compártelo desde una computadora.",
            "Aguanta el mal Wi-Fi", "Las caídas se reconectan solas. Nadie tiene que recargar.",
            "Sin cuentas", "Un enlace. Hasta 10 personas. Nada que instalar.",
        ],
        FaqTitle = "Preguntas",
        Faq =
        [
            "¿De verdad es gratis?", "Sí. Sin registro, sin anuncios, sin plan de pago. Es de código abierto.",
            "¿Qué podemos ver?", "YouTube, Vimeo, Twitch, Kick, SoundCloud o un enlace directo a un video. Para todo lo demás, comparte tu pantalla desde una computadora.",
            "¿Funciona en el teléfono?", "Sí, en el navegador. Para compartir pantalla hace falta una computadora.",
            "¿Quién puede ver nuestra sala?", "Solo quien tenga el enlace. El video y la voz van cifrados y nunca pasan por nuestro servidor.",
        ],
        OpenSource = "código abierto",
        JoinTitle = "¿Tienes un enlace o código de sala?",
        JoinText = "Pégalo aquí para entrar.",
        JoinPlaceholder = "2gether.watch/room/… o código",
        JoinLabel = "Enlace o código de la sala",
        JoinButton = "Entrar",
        Privacy = "Privacidad",
        GitHub = "Código abierto en GitHub",
        BadVideo = "Eso no parece un enlace de video. Pega un enlace de YouTube o déjalo vacío.",
        BadRoom = "Eso no es un enlace ni un código de sala. Los códigos usan letras, números, - y _.",
        EmptyRoom = "Pega el enlace de la sala que te envió tu amigo, o su código.",
    };

    public static readonly HomeText Pt = new()
    {
        Title = "2gether Watch — Assista vídeos juntos em sincronia",
        Description = "Assista vídeos juntos, em sincronia, de qualquer lugar. Watch party grátis com chamada de vídeo, chat e compartilhamento de tela. Sem cadastro.",
        Keywords = "assistir junto, assistir vídeos juntos, assistir filmes juntos online, watch party, assistir youtube junto, vídeo sincronizado, watch party grátis",
        OgImageAlt = "Uma sala do 2gether Watch: três amigos assistindo ao mesmo vídeo com o chat ao lado",
        Skip = "Ir para criar uma sala",
        NavHow = "Como funciona",
        NavJoin = "Entrar em uma sala",
        Language = "Idioma",
        RoomFull = "Essa sala está cheia (10 pessoas). Crie a sua ou tente outro link.",
        Dismiss = "Fechar",
        RecentTitle = "Suas salas",
        RecentNote = "Ficam salvas só neste navegador.",
        RecentRoom = "Sala {id}",
        RecentRemove = "Remover da lista: {room}",
        HeroHtml = "Assistam juntos.<br><em>No mesmo segundo.</em><br>A qualquer distância.",
        Lede = "Crie uma sala, mande um link e dê play. Todo mundo vê o mesmo quadro, se ouve e conversa no chat ao lado.",
        StartLabel = "Cole um link do YouTube, Vimeo ou Twitch · opcional",
        StartButton = "Criar uma sala",
        PasteButton = "Colar",
        StartWithVideo = "Criar a sala com este vídeo",
        PreviewText = "Este vídeo vai estar te esperando na sala.",
        DemoLink = "Veja uma demo de 15 segundos",
        DemoTitle = "Um dá play, todo mundo assiste",
        DemoText = "Uma sala de verdade: Ayşe dá play no notebook e o celular do Mert acompanha no mesmo segundo. Conversem, pausem e sigam juntos.",
        DemoAlt = "Gravação de tela: uma sala do 2gether Watch num notebook e num celular, tocando e pausando ao mesmo tempo enquanto dois amigos conversam.",
        InstallTitle = "Deixe na tela inicial",
        InstallText = "Da próxima vez abre como um app. Sem loja, sem download.",
        InstallButton = "Adicionar à tela inicial",
        InstallIos = "No iPhone ou iPad: toque em Compartilhar {share} e depois em “Adicionar à Tela de Início”.",
        Promises = ["Sem cadastro", "Sem anúncios", "Nada para instalar"],
        ShotDesktopAlt = "Uma sala do 2gether Watch em um notebook: o vídeo está pausado em 0:58 para três amigos, Deniz, Ayşe e Mert, que conversam no chat ao lado.",
        ShotPhoneAlt = "A mesma sala no celular da Ayşe, no mesmo segundo.",
        ShotCaption = "Uma sala de verdade.",
        Film = "Filme",
        HowTitle = "Três passos, menos de um minuto",
        Steps =
        [
            "Crie uma sala", "Um toque. Sem conta, sem download. Cole um vídeo agora ou depois.",
            "Mande o link", "WhatsApp, Telegram, onde for. Seu amigo abre e já está dentro.",
            "Dê play", "Pause para pegar a pipoca, volte a melhor parte. Acontece para todo mundo.",
        ],
        FeaturesTitle = "Feito para o sofá que vocês não podem dividir",
        Features =
        [
            "Play, pause, pular: juntos", "Qualquer um controla o vídeo e todo mundo acompanha. Quem chega atrasado pula para o ponto certo.",
            "Rostos e vozes", "Ligue a câmera ou o microfone quando quiser. Desligados por padrão, nada é pedido na entrada.",
            "Chat ao lado", "Converse sem falar por cima do filme.",
            "Compartilhe qualquer tela", "Aba da Netflix, slides, um jogo: compartilhe pelo computador.",
            "Aguenta Wi-Fi ruim", "As quedas se reconectam sozinhas. Ninguém precisa recarregar.",
            "Sem contas", "Um link. Até 10 pessoas. Nada para instalar.",
        ],
        FaqTitle = "Perguntas",
        Faq =
        [
            "É grátis mesmo?", "Sim. Sem cadastro, sem anúncios, sem plano pago. O código é aberto (open source).",
            "O que dá para assistir?", "YouTube, Vimeo, Twitch, Kick, SoundCloud ou um link direto de vídeo. Para todo o resto, compartilhe sua tela pelo computador.",
            "Funciona no celular?", "Sim, no navegador. Para compartilhar a tela é preciso um computador.",
            "Quem pode ver nossa sala?", "Só quem tem o link. Vídeo e voz são criptografados e nunca passam pelo nosso servidor.",
        ],
        OpenSource = "open source",
        JoinTitle = "Tem um link ou código de sala?",
        JoinText = "Cole aqui para entrar.",
        JoinPlaceholder = "2gether.watch/room/… ou código",
        JoinLabel = "Link ou código da sala",
        JoinButton = "Entrar",
        Privacy = "Privacidade",
        GitHub = "Código aberto no GitHub",
        BadVideo = "Isso não parece um link de vídeo. Cole um link do YouTube ou deixe em branco.",
        BadRoom = "Isso não é um link nem um código de sala. Os códigos usam letras, números, - e _.",
        EmptyRoom = "Cole o link da sala que seu amigo mandou, ou o código.",
    };

    public static readonly HomeText De = new()
    {
        Title = "2gether Watch — Videos gemeinsam und synchron schauen",
        Description = "Schaut Videos gemeinsam und perfekt synchron, egal wo ihr seid. Kostenlose Watch Party mit Videoanruf, Chat und Bildschirmfreigabe. Ohne Anmeldung.",
        Keywords = "gemeinsam schauen, videos zusammen schauen, filme zusammen online schauen, watch party, youtube zusammen schauen, synchron video, kostenlose watch party",
        OgImageAlt = "Ein 2gether-Watch-Raum: drei Freunde schauen dasselbe Video, daneben der Chat",
        Skip = "Zum Raum starten springen",
        NavHow = "So funktioniert's",
        NavJoin = "Raum beitreten",
        Language = "Sprache",
        RoomFull = "Dieser Raum ist voll (10 Leute). Starte deinen eigenen oder probier einen anderen Link.",
        Dismiss = "Schließen",
        RecentTitle = "Deine Räume",
        RecentNote = "Nur in diesem Browser gespeichert.",
        RecentRoom = "Raum {id}",
        RecentRemove = "Aus der Liste entfernen: {room}",
        HeroHtml = "Zusammen schauen.<br><em>Dieselbe Sekunde.</em><br>Jede Entfernung.",
        Lede = "Raum starten, einen Link schicken, Play drücken. Alle sehen dasselbe Bild, hören sich und chatten nebenbei.",
        StartLabel = "YouTube-, Vimeo- oder Twitch-Link einfügen · optional",
        StartButton = "Raum starten",
        PasteButton = "Einfügen",
        StartWithVideo = "Raum mit diesem Video starten",
        PreviewText = "Dieses Video wartet schon in deinem Raum.",
        DemoLink = "15-Sekunden-Demo ansehen",
        DemoTitle = "Einer drückt Play, alle schauen",
        DemoText = "Ein echter Raum: Ayşe drückt am Laptop auf Play, Merts Handy zieht in derselben Sekunde mit. Chatten, pausieren, gemeinsam weiterschauen.",
        DemoAlt = "Bildschirmaufnahme: ein 2gether-Watch-Raum auf einem Laptop und einem Handy, die gleichzeitig abspielen und pausieren, während zwei Freunde chatten.",
        InstallTitle = "Auf den Startbildschirm legen",
        InstallText = "Öffnet sich beim nächsten Mal wie eine App. Kein Store, kein Download.",
        InstallButton = "Zum Startbildschirm",
        InstallIos = "Auf iPhone oder iPad: Tippe auf Teilen {share}, dann auf „Zum Home-Bildschirm“.",
        Promises = ["Ohne Anmeldung", "Ohne Werbung", "Nichts zu installieren"],
        ShotDesktopAlt = "Ein 2gether-Watch-Raum auf einem Laptop: das Video ist bei 0:58 pausiert, für drei Freunde, Deniz, Ayşe und Mert, die nebenbei chatten.",
        ShotPhoneAlt = "Derselbe Raum auf Ayşes Handy, in derselben Sekunde.",
        ShotCaption = "Ein echter Raum.",
        Film = "Film",
        HowTitle = "Drei Schritte, unter einer Minute",
        Steps =
        [
            "Raum starten", "Ein Tipp. Kein Konto, kein Download. Video jetzt oder später einfügen.",
            "Link schicken", "WhatsApp, Telegram, egal wo. Deine Freunde öffnen ihn und sind drin.",
            "Play drücken", "Pause für Snacks, die beste Stelle zurückspulen. Es passiert bei allen.",
        ],
        FeaturesTitle = "Für das Sofa, das ihr nicht teilen könnt",
        Features =
        [
            "Abspielen, pausieren, springen: gemeinsam", "Jeder kann das Video steuern und alle folgen. Wer später kommt, springt an die richtige Stelle.",
            "Gesichter und Stimmen", "Kamera oder Mikro an, wann du willst. Standardmäßig aus, beim Betreten wird nichts abgefragt.",
            "Chat nebenbei", "Reden, ohne über den Film zu reden.",
            "Jeden Bildschirm teilen", "Netflix-Tab, Folien, ein Spiel: vom Computer aus teilen.",
            "Hält schlechtes WLAN aus", "Abbrüche verbinden sich von selbst neu. Niemand muss neu laden.",
            "Keine Konten", "Ein Link. Bis zu 10 Leute. Nichts zu installieren.",
        ],
        FaqTitle = "Fragen",
        Faq =
        [
            "Ist das wirklich kostenlos?", "Ja. Keine Anmeldung, keine Werbung, kein Bezahlplan. Der Code ist Open Source.",
            "Was können wir schauen?", "YouTube, Vimeo, Twitch, Kick, SoundCloud oder einen direkten Videolink. Für alles andere: Bildschirm vom Computer aus teilen.",
            "Geht das auf dem Handy?", "Ja, im Browser. Zum Bildschirmteilen braucht es einen Computer.",
            "Wer kann unseren Raum sehen?", "Nur Leute mit dem Link. Bild und Ton sind verschlüsselt und laufen nie über unseren Server.",
        ],
        OpenSource = "Open Source",
        JoinTitle = "Hast du einen Raumlink oder Code?",
        JoinText = "Hier einfügen und direkt rein.",
        JoinPlaceholder = "2gether.watch/room/… oder Code",
        JoinLabel = "Raumlink oder Code",
        JoinButton = "Beitreten",
        Privacy = "Datenschutz",
        GitHub = "Open Source auf GitHub",
        BadVideo = "Das sieht nicht wie ein Videolink aus. Füge einen YouTube-Link ein oder lass das Feld leer.",
        BadRoom = "Das ist kein Raumlink und kein Code. Codes bestehen aus Buchstaben, Zahlen, - und _.",
        EmptyRoom = "Füge den Raumlink ein, den du bekommen hast, oder den Code.",
    };

    public static readonly HomeText Fr = new()
    {
        Title = "2gether Watch — Regarder des vidéos ensemble, parfaitement synchronisées",
        Description = "Regardez des vidéos ensemble, parfaitement synchronisées, où que vous soyez. Watch party gratuite avec appel vidéo, chat et partage d'écran. Sans inscription.",
        Keywords = "regarder ensemble, regarder des vidéos ensemble, regarder un film ensemble à distance, watch party, regarder youtube ensemble, vidéo synchronisée, watch party gratuite",
        OgImageAlt = "Un salon 2gether Watch : trois amis regardent la même vidéo avec le chat à côté",
        Skip = "Aller à la création d'un salon",
        NavHow = "Comment ça marche",
        NavJoin = "Rejoindre un salon",
        Language = "Langue",
        RoomFull = "Ce salon est plein (10 personnes). Crée le tien ou essaie un autre lien.",
        Dismiss = "Fermer",
        RecentTitle = "Tes salons",
        RecentNote = "Gardés uniquement dans ce navigateur.",
        RecentRoom = "Salon {id}",
        RecentRemove = "Retirer de la liste : {room}",
        HeroHtml = "Regardez ensemble.<br><em>À la même seconde.</em><br>À toute distance.",
        Lede = "Crée un salon, envoie un lien, lance la lecture. Tout le monde voit la même image, s'entend et discute à côté.",
        StartLabel = "Colle un lien YouTube, Vimeo ou Twitch · facultatif",
        StartButton = "Créer un salon",
        PasteButton = "Coller",
        StartWithVideo = "Créer le salon avec cette vidéo",
        PreviewText = "Cette vidéo t'attendra dans ton salon.",
        DemoLink = "Voir une démo de 15 secondes",
        DemoTitle = "Un lance la lecture, tout le monde regarde",
        DemoText = "Un vrai salon : Ayşe lance la vidéo sur un portable, le téléphone de Mert suit à la même seconde. On discute, on met en pause, on continue ensemble.",
        DemoAlt = "Enregistrement d'écran : un salon 2gether Watch sur un ordinateur portable et sur un téléphone, qui lisent et se mettent en pause au même moment pendant que deux amis discutent.",
        InstallTitle = "Garde-le sur ton écran d'accueil",
        InstallText = "La prochaine fois, il s'ouvre comme une appli. Pas de store, pas de téléchargement.",
        InstallButton = "Ajouter à l'écran d'accueil",
        InstallIos = "Sur iPhone ou iPad : touche Partager {share}, puis « Sur l'écran d'accueil ».",
        Promises = ["Sans inscription", "Sans pub", "Rien à installer"],
        ShotDesktopAlt = "Un salon 2gether Watch sur un ordinateur portable : la vidéo est en pause à 0:58 pour trois amis, Deniz, Ayşe et Mert, qui discutent à côté.",
        ShotPhoneAlt = "Le même salon sur le téléphone d'Ayşe, à la même seconde.",
        ShotCaption = "Un vrai salon.",
        Film = "Film",
        HowTitle = "Trois étapes, moins d'une minute",
        Steps =
        [
            "Crée un salon", "Un clic. Pas de compte, rien à télécharger. Colle une vidéo maintenant ou plus tard.",
            "Envoie le lien", "WhatsApp, Telegram, n'importe où. Ton ami l'ouvre et il est dedans.",
            "Lance la lecture", "Pause pour le pop-corn, retour sur le meilleur passage. Ça se passe pour tout le monde.",
        ],
        FeaturesTitle = "Pour le canapé que vous ne pouvez pas partager",
        Features =
        [
            "Lecture, pause, avance : ensemble", "Tout le monde peut contrôler la vidéo et tout le monde suit. Les retardataires arrivent au bon moment.",
            "Visages et voix", "Active la caméra ou le micro quand tu veux. Désactivés par défaut, rien n'est demandé à l'arrivée.",
            "Le chat à côté", "Parlez sans parler par-dessus le film.",
            "Partage n'importe quel écran", "Un onglet Netflix, des diapos, un jeu : partage-le depuis un ordinateur.",
            "Résiste au mauvais Wi-Fi", "Les coupures se reconnectent toutes seules. Personne n'a besoin de recharger.",
            "Pas de compte", "Un lien. Jusqu'à 10 personnes. Rien à installer.",
        ],
        FaqTitle = "Questions",
        Faq =
        [
            "C'est vraiment gratuit ?", "Oui. Pas d'inscription, pas de pub, pas d'offre payante. Le code est open source.",
            "Qu'est-ce qu'on peut regarder ?", "YouTube, Vimeo, Twitch, Kick, SoundCloud ou un lien vidéo direct. Pour tout le reste, partage ton écran depuis un ordinateur.",
            "Ça marche sur téléphone ?", "Oui, dans le navigateur. Le partage d'écran demande un ordinateur.",
            "Qui peut voir notre salon ?", "Seulement les personnes qui ont le lien. La vidéo et la voix sont chiffrées et ne passent jamais par notre serveur.",
        ],
        OpenSource = "open source",
        JoinTitle = "Tu as un lien ou un code de salon ?",
        JoinText = "Colle-le ici pour entrer.",
        JoinPlaceholder = "2gether.watch/room/… ou code",
        JoinLabel = "Lien ou code du salon",
        JoinButton = "Rejoindre",
        Privacy = "Confidentialité",
        GitHub = "Open source sur GitHub",
        BadVideo = "Ça ne ressemble pas à un lien vidéo. Colle un lien YouTube ou laisse vide.",
        BadRoom = "Ce n'est pas un lien ni un code de salon. Les codes utilisent des lettres, des chiffres, - et _.",
        EmptyRoom = "Colle le lien du salon que ton ami t'a envoyé, ou son code.",
    };
}
