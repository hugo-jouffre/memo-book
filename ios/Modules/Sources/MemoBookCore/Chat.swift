import Foundation

// La conversation avec MEMO : ce que le voyageur raconte, et ce que l'assistant
// en fait. Modélisé comme le back-end le rendra, et pour la même raison que
// ``HomeFeed`` et ``TripDetail`` : l'écran ne sait rien du contenu, il ne sait
// que le dessiner. Le jour où la route existe, seule la source change.
//
// **Deux couleurs, deux auteurs, et c'est toute la lecture de l'écran** : le
// bleu à droite est ce que le voyageur a dit, le blanc à gauche est ce que MEMO
// en a compris. Aucune bulle blanche ne s'écrit à la main — chacune est produite
// par l'analyse d'un message du voyageur, voir ``MemoResponder``.

/// Qui parle.
public enum ChatAuthor: String, Codable, Sendable, Hashable {
    /// L'assistant. Bulle blanche, alignée à gauche.
    case memo

    /// Le voyageur. Bulle bleue, alignée à droite.
    case traveller

    /// `true` quand c'est le voyageur : c'est cette seule question que l'écran
    /// pose pour décider du côté, de la couleur et du sens de la queue.
    public var isTraveller: Bool { self == .traveller }
}

/// Un vocal, tel qu'il s'affiche dans une bulle.
public struct VoiceNote: Codable, Sendable, Hashable, Identifiable {
    public let id: String

    public let duration: TimeInterval

    /// Les niveaux relevés pendant l'enregistrement, de 0 à 1, dans l'ordre du
    /// temps. C'est **la** waveform : elle dessine ce qui a vraiment été dit, et
    /// non un motif décoratif qui serait le même pour tous les vocaux.
    ///
    /// ``AudioRecorder`` n'expose qu'un niveau **instantané**, sans historique :
    /// c'est donc au modèle de l'écran d'échantillonner pendant qu'on parle.
    /// Peut être vide — un vocal importé n'a pas de relevé —, et la vue dessine
    /// alors une ligne plate plutôt que rien.
    public let levels: [Double]

    /// Où trouver l'audio côté serveur. `nil` tant que le vocal n'a pas quitté
    /// l'appareil : il est alors lisible depuis ``localUrl``.
    public let remoteUrl: URL?

    /// Le fichier sur l'appareil, le temps que l'envoi se fasse.
    ///
    /// Hors ``Codable`` : un chemin local n'a aucun sens pour le serveur, et en
    /// recevoir un d'une réponse serait un bug qu'on préfère ne pas pouvoir
    /// écrire.
    ///
    /// ⚠️ ``AudioRecorder/stop()`` **efface** son fichier temporaire et ne rend
    /// que des `Data` : c'est au modèle de l'écran de les réécrire quelque part
    /// s'il veut que le vocal soit réécoutable. Sans ça, le triangle de lecture
    /// n'a rien à jouer.
    public var localUrl: URL?

    public init(
        id: String,
        duration: TimeInterval,
        levels: [Double] = [],
        remoteUrl: URL? = nil,
        localUrl: URL? = nil
    ) {
        self.id = id
        self.duration = duration
        self.levels = levels
        self.remoteUrl = remoteUrl
        self.localUrl = localUrl
    }

    /// L'audio à jouer : le fichier local s'il est encore là, sinon le distant.
    /// Le local d'abord, pour qu'un vocal soit réécoutable avant même d'être
    /// parti.
    public var playbackUrl: URL? { localUrl ?? remoteUrl }

    private enum CodingKeys: String, CodingKey {
        case id, duration, levels, remoteUrl
    }
}

/// Ce que MEMO a retenu d'un vocal : le récit, daté et titré.
///
/// C'est la première réponse à un vocal, et elle est d'une autre nature qu'une
/// phrase : on la relit, on la corrige, elle finira dans le carnet. D'où sa
/// forme de fiche plutôt que de bulle de conversation.
public struct TranscriptCard: Sendable, Hashable {
    /// L'intitulé manuscrit de la fiche — « Retranscription du contexte ».
    /// Il vient de la réponse et non de l'interface parce qu'il dit **ce qui** a
    /// été retranscrit, et que ça change d'un tour à l'autre.
    ///
    /// L'écran ne l'écrit plus depuis T352 — il pose ``stepNumber`` —, mais
    /// VoiceOver le dit : c'est lui qui annonce de quoi il s'agit.
    public let title: String

    /// **Le numéro de l'étape sur l'accueil du voyage** (T352), pour la
    /// pastille de l'en-tête. `nil` tant que le texte n'est pas écrit, et
    /// servi par un serveur plus ancien : la pastille manque, et c'est tout.
    public let stepNumber: Int?

    /// Le titre du récit, donné par la rédaction — celui de l'étape dans le
    /// carnet (« Dernier brunch à Paros »). `nil` tant que le texte n'est pas
    /// rédigé (Hugo, 01/10/2026).
    public let heading: String?

    /// **Quand le vocal a été enregistré** — et c'est tout ce que ça dit.
    ///
    /// La fiche l'affichait comme la date de l'étape, et c'était faux : on
    /// raconte le soir, le lendemain, ou trois jours plus tard. C'est
    /// ``livedFrom`` qui porte le jour **vécu**, quand le récit l'a dit (T308).
    /// Gardée parce qu'elle reste vraie, et qu'elle sert à ordonner le fil.
    public let capturedAt: Date

    /// **Le ou les jours que l'étape raconte** (T308), tels que la rédaction
    /// les a compris. `nil` tous les deux le plus souvent — un voyageur qui
    /// raconte sa journée ne la date pas —, et la fiche n'affiche alors aucune
    /// date plutôt qu'une date que personne n'a donnée.
    ///
    /// ``livedTo`` n'est renseigné que pour une **période** : une journée ne
    /// porte que ``livedFrom``, et la fiche en fait une date précise.
    public let livedFrom: Date?
    public let livedTo: Date?

    /// **Le lieu que l'étape a compris**, ou `nil`.
    ///
    /// Ce n'était pas ce lieu-là jusqu'au 26/11/2026 mais `placeLabel`, l'écho
    /// que l'app renvoie avec le vocal du lieu que le carnet lui avait donné :
    /// le jour où l'on change de ville, la fiche portait le nom de la
    /// précédente (T308, dans le sillage de T280).
    public let placeName: String?

    /// La durée du vocal d'origine, pour que la fiche dise de quoi elle est
    /// tirée. `nil` pour une fiche qui ne vient pas d'un vocal.
    public let duration: TimeInterval?

    /// Le récit. **`nil` est un état normal**, pas une erreur : la vraie
    /// transcription est un job asynchrone côté serveur, et la fiche s'affiche
    /// avant lui avec ce qu'on sait déjà — la date, le lieu, la durée. Voir
    /// ``MemoResponder/awaitTranscript(of:)``.
    public let text: String?

    /// Le texte est fabriqué par le moteur local, pas transcrit.
    ///
    /// **Ce drapeau est un garde-fou, pas une information d'affichage.** Un
    /// texte simulé ne doit jamais partir vers le carnet : `agents/agent-
    /// transcription.md` interdit d'inventer un fait, et une fiche qui prétend
    /// restituer un vocal que personne n'a écouté en est un.
    public let isSimulated: Bool

    /// L'entrée créée par ce tour, côté serveur. C'est elle que « à la main »
    /// corrigera. `nil` tant qu'aucune route ne l'a créée.
    public let entryId: String?

    /// La mention « généré par IA », exigée par `docs/reglages-utilisateur.md`
    /// dès qu'un texte vient de la machine.
    public let footnote: String?

    /// Où en est la fiche — `docs/conversation.md` § 5. Trois temps que la
    /// bulle dessine différemment : on écoute, on rédige (le brut est là, en
    /// gris), c'est prêt. Le serveur le calcule depuis le souvenir ; le jeu
    /// d'essai, qui ne le porte pas, décode `ready`.
    public enum Phase: Sendable, Hashable {
        /// La transcription est en cours : la fiche n'a que sa date, son lieu et sa durée.
        case listening
        /// Le brut est arrivé, la rédaction écrit : `text` est la transcription, en gris.
        case writing
        /// Le texte rédigé — ce qui ira dans le carnet.
        case ready
        /// **La rédaction a échoué, pas la transcription** (04/11/2026) :
        /// `text` porte le mot-pour-mot, et c'est lui qui part dans le
        /// carnet. Rien n'est perdu ; il manque la mise en forme.
        case unwritten
        /// **La transcription a échoué** : il n'y a rien à lire.
        case failed
        /// Un temps que le serveur connaît et pas cette version de l'app.
        case unknown(String)
    }

    public let phase: Phase

    /// « Ça me convient » a été dit sur ce souvenir.
    public let isValidated: Bool

    /// Ce qui reste des 200 caractères de correction offerts à cette fiche
    /// (Hugo, 19/10/2026, QA D8) — ``DailyCredit/cost(ofCorrection:replacing:freeLeft:)``.
    /// `nil` : un serveur d'avant, ou une fiche du jeu d'essai.
    public let freeCorrectionCharactersLeft: Int?

    /// **La transcription littérale**, mot pour mot (Hugo, 28/10/2026). La
    /// fiche passe d'elle au texte rédigé : c'est ce qui permet de voir si
    /// l'IA a inventé ou perdu quelque chose.
    ///
    /// `nil` quand il n'y a rien à comparer — un souvenir écrit au clavier,
    /// dont le brut *est* le texte ; une rédaction qui n'a rien rendu — ou
    /// servie par un serveur plus ancien. La fiche ne propose alors aucune
    /// bascule.
    public let rawText: String?

    /// **Le texte rédigé** par l'IA, servi à côté de ``rawText``.
    ///
    /// Distinct de ``text``, qui est ce qui **part au carnet** : celui-là est
    /// tantôt l'un tantôt l'autre, selon ``prefersTranscript``. Les déduire de
    /// lui faisait disparaître la bascule au moment précis où l'on venait de
    /// choisir la littérale.
    public let writtenText: String?

    /// C'est la transcription littérale qui part au carnet, et non le texte
    /// rédigé — voir ``rawText``.
    public let prefersTranscript: Bool

    /// **Les jours affichés ont été fixés à la main** (T288), et non déduits
    /// du récit. C'est ce qui décide si la feuille propose « revenir aux dates
    /// déduites » : ailleurs, le lien ne ferait rien.
    ///
    /// `false` pour un serveur d'avant le 26/11/2026, et c'est le bon repli —
    /// le lien manque, les dates se changent quand même.
    public let livedDaysByHand: Bool

    /// Même chose pour le nom du lieu.
    public let placeByHand: Bool

    /// Y a-t-il deux versions à comparer sur cette fiche ?
    public var hasTwoVersions: Bool { rawText != nil && writtenText != nil }

    public init(
        title: String,
        heading: String? = nil,
        capturedAt: Date,
        livedFrom: Date? = nil,
        livedTo: Date? = nil,
        placeName: String? = nil,
        duration: TimeInterval? = nil,
        text: String? = nil,
        isSimulated: Bool = false,
        entryId: String? = nil,
        footnote: String? = nil,
        phase: Phase = .ready,
        isValidated: Bool = false,
        freeCorrectionCharactersLeft: Int? = nil,
        rawText: String? = nil,
        writtenText: String? = nil,
        prefersTranscript: Bool = false,
        livedDaysByHand: Bool = false,
        placeByHand: Bool = false,
        stepNumber: Int? = nil
    ) {
        self.title = title
        self.stepNumber = stepNumber
        self.heading = heading
        self.capturedAt = capturedAt
        self.livedFrom = livedFrom
        self.livedTo = livedTo
        self.placeName = placeName
        self.duration = duration
        self.text = text
        self.isSimulated = isSimulated
        self.entryId = entryId
        self.footnote = footnote
        self.phase = phase
        self.isValidated = isValidated
        self.freeCorrectionCharactersLeft = freeCorrectionCharactersLeft
        self.rawText = rawText
        self.writtenText = writtenText
        self.prefersTranscript = prefersTranscript
        self.livedDaysByHand = livedDaysByHand
        self.placeByHand = placeByHand
    }

    /// La même fiche, une fois le récit revenu.
    public func filled(with text: String, isSimulated: Bool) -> TranscriptCard {
        TranscriptCard(
            title: title,
            heading: heading,
            capturedAt: capturedAt,
            livedFrom: livedFrom,
            livedTo: livedTo,
            placeName: placeName,
            duration: duration,
            text: text,
            isSimulated: isSimulated,
            entryId: entryId,
            footnote: footnote,
            phase: .ready,
            isValidated: isValidated,
            freeCorrectionCharactersLeft: freeCorrectionCharactersLeft,
            rawText: rawText,
            writtenText: writtenText,
            prefersTranscript: prefersTranscript,
            livedDaysByHand: livedDaysByHand,
            placeByHand: placeByHand,
            stepNumber: stepNumber
        )
    }

    /// **La même fiche, située à la main** (T288) — « changer les dates »,
    /// « changer le nom du lieu ».
    ///
    /// Posée tout de suite, avant que le serveur réponde : la feuille se
    /// referme sur une fiche qui dit déjà la bonne date. Le fil se relit
    /// derrière, parce que la correction remonte sur l'étape et que l'étape
    /// parle pour ses autres fiches.
    public func situated(
        from: Date?,
        to: Date?,
        place: String?,
        livedDaysByHand: Bool? = nil,
        placeByHand: Bool? = nil
    ) -> TranscriptCard {
        TranscriptCard(
            title: title,
            heading: heading,
            capturedAt: capturedAt,
            livedFrom: from,
            livedTo: to,
            placeName: place,
            duration: duration,
            text: text,
            isSimulated: isSimulated,
            entryId: entryId,
            footnote: footnote,
            phase: phase,
            isValidated: isValidated,
            freeCorrectionCharactersLeft: freeCorrectionCharactersLeft,
            rawText: rawText,
            writtenText: writtenText,
            prefersTranscript: prefersTranscript,
            livedDaysByHand: livedDaysByHand ?? self.livedDaysByHand,
            placeByHand: placeByHand ?? self.placeByHand,
            stepNumber: stepNumber
        )
    }

    /// La fiche attend encore quelque chose du serveur : c'est ce qui décide
    /// si l'écran continue de sonder le fil.
    public var isSettling: Bool {
        switch phase {
        case .listening, .writing: true
        case .ready, .unwritten, .failed, .unknown: false
        }
    }

    /// Au-delà, une première rédaction ne cache plus le texte.
    public static let firstDraftPatience: TimeInterval = 120

    /// **MEMO écrit ce souvenir pour la première fois** (T335, Hugo,
    /// 09/12/2026) : l'écran montre une petite bulle « Je rédige… » au lieu
    /// de la fiche, qui répétait en gris ce qu'on venait de dire.
    ///
    /// Seulement la **première** fois. Une fiche déjà validée, ou qui a déjà
    /// un texte rédigé, garde ce qu'elle montre pendant qu'on la réécrit : la
    /// vider sous les yeux de qui la relit serait une perte.
    ///
    /// Et pas plus de ``firstDraftPatience`` : des rédactions sont déjà
    /// restées en plan, et ce qu'on a raconté ne disparaît pas derrière une
    /// attente qui ne finit pas.
    ///
    /// - Parameter postedAt: quand la fiche est arrivée dans le fil.
    public func isFirstDraft(postedAt: Date, now: Date = .now) -> Bool {
        phase == .writing && !isValidated && writtenText == nil
            && now.timeIntervalSince(postedAt) < Self.firstDraftPatience
    }
}

extension TranscriptCard: Codable {
    private enum CodingKeys: String, CodingKey {
        case title, heading, capturedAt, livedFrom, livedTo, placeName, duration, text, isSimulated
        case entryId, footnote
        case phase, isValidated, freeCorrectionCharactersLeft
        case rawText, writtenText, prefersTranscript
        case livedDaysByHand, placeByHand, stepNumber
    }

    public init(from decoder: any Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        self.init(
            title: try container.decode(String.self, forKey: .title),
            heading: try container.decodeIfPresent(String.self, forKey: .heading),
            capturedAt: try container.decode(Date.self, forKey: .capturedAt),
            // Absents d'un serveur d'avant le 26/11/2026, et d'un fil du jeu
            // d'essai : la fiche n'affiche alors pas de date, ce qui est
            // exactement ce qu'on veut dire quand on ne sait pas.
            livedFrom: try container.decodeIfPresent(Date.self, forKey: .livedFrom),
            livedTo: try container.decodeIfPresent(Date.self, forKey: .livedTo),
            placeName: try container.decodeIfPresent(String.self, forKey: .placeName),
            duration: try container.decodeIfPresent(TimeInterval.self, forKey: .duration),
            text: try container.decodeIfPresent(String.self, forKey: .text),
            isSimulated: try container.decodeIfPresent(Bool.self, forKey: .isSimulated) ?? false,
            entryId: try container.decodeIfPresent(String.self, forKey: .entryId),
            footnote: try container.decodeIfPresent(String.self, forKey: .footnote),
            phase: try container.decodeIfPresent(Phase.self, forKey: .phase) ?? .ready,
            isValidated: try container.decodeIfPresent(Bool.self, forKey: .isValidated) ?? false,
            freeCorrectionCharactersLeft: try container.decodeIfPresent(
                Int.self, forKey: .freeCorrectionCharactersLeft),
            rawText: try container.decodeIfPresent(String.self, forKey: .rawText),
            writtenText: try container.decodeIfPresent(String.self, forKey: .writtenText),
            prefersTranscript: try container.decodeIfPresent(Bool.self, forKey: .prefersTranscript) ?? false,
            // Qui a écrit les dates et le lieu (T288). Absents d'un serveur
            // d'avant : la machine, donc — c'est le bon repli, le lien
            // « revenir aux dates déduites » manque et rien d'autre ne change.
            livedDaysByHand: try container.decodeIfPresent(Bool.self, forKey: .livedDaysByHand) ?? false,
            placeByHand: try container.decodeIfPresent(Bool.self, forKey: .placeByHand) ?? false,
            stepNumber: try container.decodeIfPresent(Int.self, forKey: .stepNumber)
        )
    }

    public func encode(to encoder: any Encoder) throws {
        var container = encoder.container(keyedBy: CodingKeys.self)
        try container.encode(title, forKey: .title)
        try container.encodeIfPresent(heading, forKey: .heading)
        try container.encode(capturedAt, forKey: .capturedAt)
        try container.encodeIfPresent(livedFrom, forKey: .livedFrom)
        try container.encodeIfPresent(livedTo, forKey: .livedTo)
        try container.encodeIfPresent(placeName, forKey: .placeName)
        try container.encodeIfPresent(duration, forKey: .duration)
        try container.encodeIfPresent(text, forKey: .text)
        try container.encode(isSimulated, forKey: .isSimulated)
        try container.encodeIfPresent(entryId, forKey: .entryId)
        try container.encodeIfPresent(footnote, forKey: .footnote)
        try container.encode(phase, forKey: .phase)
        try container.encode(isValidated, forKey: .isValidated)
        try container.encodeIfPresent(freeCorrectionCharactersLeft, forKey: .freeCorrectionCharactersLeft)
        try container.encodeIfPresent(rawText, forKey: .rawText)
        try container.encodeIfPresent(writtenText, forKey: .writtenText)
        try container.encode(prefersTranscript, forKey: .prefersTranscript)
        try container.encode(livedDaysByHand, forKey: .livedDaysByHand)
        try container.encode(placeByHand, forKey: .placeByHand)
        try container.encodeIfPresent(stepNumber, forKey: .stepNumber)
    }
}

extension TranscriptCard.Phase: Codable {
    public init(from decoder: any Decoder) throws {
        let raw = try decoder.singleValueContainer().decode(String.self)
        self =
            switch raw {
            case "listening": .listening
            case "writing": .writing
            case "ready": .ready
            case "unwritten": .unwritten
            case "failed": .failed
            default: .unknown(raw)
            }
    }

    public func encode(to encoder: any Encoder) throws {
        var container = encoder.singleValueContainer()
        try container.encode(rawValue)
    }

    public var rawValue: String {
        switch self {
        case .listening: "listening"
        case .writing: "writing"
        case .ready: "ready"
        case .unwritten: "unwritten"
        case .failed: "failed"
        case .unknown(let raw): raw
        }
    }
}

/// Une photo jointe à la conversation.
///
/// Même partage que ``VoiceNote`` entre le local et le distant : le fichier
/// vit dans les caches le temps de l'envoi, et l'URL distante prend la relève.
/// ``localUrl`` est hors ``Codable`` pour la même raison — un chemin d'appareil
/// n'a aucun sens pour le serveur.
public struct PhotoAttachment: Codable, Sendable, Hashable, Identifiable {
    public let id: String
    public let remoteUrl: URL?
    public var localUrl: URL?

    /// **La photo principale de son étape** — l'étoile verte (T270). Elle sert
    /// à la carte de l'étape, aux propositions de couverture et à la mise en
    /// page.
    ///
    /// Modifiable, comme ``localUrl`` : l'étoile se pose sous le doigt pendant
    /// que le serveur enregistre, et une étoile qui arriverait une demi-seconde
    /// plus tard se lirait comme un geste raté.
    public var isStepCover: Bool

    /// **La photo principale du voyage** — l'étoile lime (T270) : l'accueil de
    /// l'app, l'accueil du voyage, le haut du chat, les couvertures, la mise
    /// en page.
    public var isTripCover: Bool

    /// **Le format de la photo**, en pixels (T305) : ce que le serveur a
    /// mesuré à son arrivée (`entries.photoWidthPx`).
    ///
    /// La bulle s'en sert pour ranger ses photos **chacune à son format**, et
    /// il lui faut ces deux nombres **avant** que l'image arrive : une hauteur
    /// de bulle qui se découvre au chargement ferait sauter le fil (T295,
    /// T313). `nil` — un serveur d'avant, une photo que le serveur n'a pas su
    /// lire — vaut un carré, comme avant.
    public let widthPx: Int?
    public let heightPx: Int?

    public init(
        id: String,
        remoteUrl: URL? = nil,
        localUrl: URL? = nil,
        isStepCover: Bool = false,
        isTripCover: Bool = false,
        widthPx: Int? = nil,
        heightPx: Int? = nil
    ) {
        self.id = id
        self.remoteUrl = remoteUrl
        self.localUrl = localUrl
        self.isStepCover = isStepCover
        self.isTripCover = isTripCover
        self.widthPx = widthPx
        self.heightPx = heightPx
    }

    /// Le rapport largeur / hauteur, ou `nil` sans mesure — voir
    /// ``PhotoBubbleGrid``.
    public var aspect: Double? {
        guard let widthPx, let heightPx, widthPx > 0, heightPx > 0 else { return nil }
        return Double(widthPx) / Double(heightPx)
    }

    public var displayUrl: URL? { localUrl ?? remoteUrl }

    private enum CodingKeys: String, CodingKey {
        case id, remoteUrl, isStepCover, isTripCover, widthPx, heightPx
    }

    public init(from decoder: any Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        // Faux d'un serveur qui ne connaît pas encore les étoiles : une photo
        // sans étoile est le cas courant, et c'est le bon repli.
        self.init(
            id: try container.decode(String.self, forKey: .id),
            remoteUrl: try container.decodeIfPresent(URL.self, forKey: .remoteUrl),
            isStepCover: try container.decodeIfPresent(Bool.self, forKey: .isStepCover) ?? false,
            isTripCover: try container.decodeIfPresent(Bool.self, forKey: .isTripCover) ?? false,
            // Le format mesuré par le serveur (T305). Absent d'un serveur
            // d'avant, et d'une photo qu'il n'a pas su lire : la bulle la
            // range alors carrée.
            widthPx: try container.decodeIfPresent(Int.self, forKey: .widthPx),
            heightPx: try container.decodeIfPresent(Int.self, forKey: .heightPx)
        )
    }
}

/// Ce que porte un message. Quatre formes, et quatre dessins de bulle.
public enum ChatMessageBody: Sendable, Hashable {
    case text(String)
    case voice(VoiceNote)
    case transcript(TranscriptCard)

    /// Des photos, une à quatre. Au-delà, `agents/agent-conversation.md`
    /// demande de n'en garder « 2 à 4 par souvenir maximum » : la bulle en
    /// montre donc quatre et compte le reste.
    case photos([PhotoAttachment])
}

extension ChatMessageBody: Codable {
    private enum CodingKeys: String, CodingKey {
        case kind, text, voice, transcript, photos
    }

    private enum Kind: String, Codable {
        case text, voice, transcript, photos
    }

    public init(from decoder: any Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        switch try container.decode(Kind.self, forKey: .kind) {
        case .text:
            self = .text(try container.decode(String.self, forKey: .text))
        case .voice:
            self = .voice(try container.decode(VoiceNote.self, forKey: .voice))
        case .transcript:
            self = .transcript(try container.decode(TranscriptCard.self, forKey: .transcript))
        case .photos:
            self = .photos(try container.decode([PhotoAttachment].self, forKey: .photos))
        }
    }

    public func encode(to encoder: any Encoder) throws {
        var container = encoder.container(keyedBy: CodingKeys.self)
        switch self {
        case .text(let value):
            try container.encode(Kind.text, forKey: .kind)
            try container.encode(value, forKey: .text)
        case .voice(let note):
            try container.encode(Kind.voice, forKey: .kind)
            try container.encode(note, forKey: .voice)
        case .transcript(let card):
            try container.encode(Kind.transcript, forKey: .kind)
            try container.encode(card, forKey: .transcript)
        case .photos(let attachments):
            try container.encode(Kind.photos, forKey: .kind)
            try container.encode(attachments, forKey: .photos)
        }
    }
}

/// Où en est un message qu'on vient d'envoyer.
///
/// Un message du voyageur apparaît **avant** d'être parti : c'est ce qui fait
/// qu'une conversation répond au doigt. Cet état est donc le seul endroit où se
/// lit la différence entre « affiché » et « arrivé ».
public enum ChatDelivery: Sendable, Hashable {
    case sending
    case sent

    /// L'envoi a échoué, avec de quoi le dire à l'utilisateur. Le message reste
    /// dans la conversation et se renvoie d'une tape : le perdre serait perdre
    /// ce qu'il a raconté.
    case failed(String)

    /// Le serveur l'a refusé **faute de crédit du jour** (`429
    /// daily_credit_exhausted`) : ce n'est pas un échec, c'est un rendez-vous.
    /// Le tour attend sur le disque et repart tout seul quand le crédit se
    /// recharge (`until`, le `resetsAt` du serveur — à défaut, le minuit local
    /// suivant). La bulle dit « Partira demain », en gris : un « Non envoyé ·
    /// Réessayer » rouge ferait renvoyer en boucle vers le même refus (Hugo,
    /// 03/10/2026).
    case waitingForCredit(until: Date?)

    /// Le tour coûte **plus qu'une journée entière** de crédit — un vocal de
    /// plus de 2:03, un texte de plus de 1 600 caractères —, ou le serveur l'a
    /// dit (`daily_credit_too_long`). Attendre demain n'y changerait rien : le
    /// pot plein le refuserait encore. Il reste sur le téléphone, la bulle dit
    /// « Trop long pour une journée · Passer en illimité », et il repart dès
    /// que le compte raconte sans limite (03/10/2026).
    case waitingForUnlimited

    public var hasFailed: Bool {
        if case .failed = self { return true }
        return false
    }

    /// Le tour attend le crédit de demain — voir ``waitingForCredit(until:)``.
    public var isWaitingForCredit: Bool {
        if case .waitingForCredit = self { return true }
        return false
    }

    /// Le tour attend l'illimité — voir ``waitingForUnlimited``.
    public var isWaitingForUnlimited: Bool {
        self == .waitingForUnlimited
    }
}

/// **La pastille posée sur une bulle** — T296.
///
/// « MEMO répond par un emoji plutôt que par un message » (Hugo, 28/11/2026).
/// Un tour du voyageur en porte une, et c'est **l'état de ce tour** qu'elle
/// dit : ⬆️ il attend le réseau, 👀 MEMO le lit, 🚂 ✈️ ⛵️ … le déplacement
/// qu'il raconte, ✅ il est pris en compte. Sur une bulle de MEMO, c'est le 👍
/// que le voyageur y a posé.
///
/// **Le libellé vient avec le glyphe, et c'est tout l'intérêt** : un emoji ne
/// se lit pas à voix haute — VoiceOver annoncerait « visage avec des yeux ».
/// Le serveur rend les deux, comme il rend ses messages d'erreur en français,
/// et l'app n'a pas de table d'emojis à tenir d'accord avec lui. La seule
/// pastille que l'app décide est ⬆️ (``ChatCopy/Reaction``) : le serveur n'a
/// jamais vu ce tour-là.
public struct ChatReaction: Codable, Sendable, Hashable {
    /// Le glyphe, tel que la bulle le dessine.
    public let emoji: String

    /// Ce que VoiceOver lit à sa place.
    public let label: String

    public init(emoji: String, label: String) {
        self.emoji = emoji
        self.label = label
    }
}

/// Un message de la conversation.
public struct ChatMessage: Sendable, Hashable, Identifiable {
    public let id: String
    public let author: ChatAuthor
    public var body: ChatMessageBody
    public let sentAt: Date
    public var delivery: ChatDelivery

    /// L'étape du voyage dont ce message parle.
    ///
    /// **Un seul fil par voyage**, et non un fil par étape : une conversation
    /// se lit d'un bout à l'autre, et couper le récit en autant de fils que
    /// d'étapes obligerait à en changer pour relire ce qu'on a dit la veille.
    /// C'est cet identifiant qui permet malgré tout d'ouvrir le fil **sur** une
    /// étape — voir ``ChatThread/lastMessage(about:)``.
    ///
    /// `nil` pour ce qui ne parle d'aucune étape en particulier : l'ouverture de
    /// MEMO, une question sur l'abonnement.
    ///
    /// Modifiable comme ``body`` et ``delivery``, et pour la même raison : le
    /// geste « Déplacer dans une autre étape » (T270) le change sur le
    /// téléphone pendant que le serveur fait de même, pour que la bulle ne
    /// paraisse pas revenir en arrière avant la relecture du fil.
    public var stepId: String?

    /// Le prénom de **l'autre** voyageur qui a dit cette bulle, dans un fil à
    /// plusieurs. Le serveur a déjà décidé : `nil` pour soi-même, pour MEMO, et
    /// quand on est seul sur le voyage — la vue affiche, elle ne raisonne pas.
    public let authorName: String?

    /// Le portrait de celui qui a parlé : ses initiales, et sa photo s'il en a
    /// posé une. Sur **toutes** les bulles du voyageur — les siennes comme
    /// celles des autres —, `nil` pour MEMO. C'est lui que la bulle d'un vocal
    /// montre (Clara, 26/09/2026).
    public let authorInitials: String?
    public let authorAvatarUrl: URL?

    /// Le rang d'**arrivée au serveur**. `nil` pour une bulle posée par l'app
    /// avant sa réponse. Il départage deux bulles posées au même instant —
    /// voir ``postedAt``, qui range le fil.
    public let seq: Int?

    /// **Les puces que cette bulle propose quand on la choisit** (T286, Hugo
    /// — « les propositions s'adaptent à ce message-là »).
    ///
    /// Les puces répondaient au fil **entier** : sa dernière bulle décidait
    /// pour tout le monde. Le serveur rend maintenant, pour chaque bulle,
    /// celles qu'il aurait proposées si le fil s'arrêtait là.
    ///
    /// `nil` d'un sondage — qui ne rend que ce qui a changé, et où l'app
    /// garde ce qu'elle a — et d'un serveur d'avant le 26/11/2026 : choisir
    /// une bulle ne change alors pas les puces du bas.
    public let suggestions: [ChatSuggestion]?

    /// **Le moment où la bulle a été posée**, et c'est lui qui la range dans
    /// le fil (T309).
    ///
    /// Une photo choisie dans le métro part des jours plus tard : rangée à son
    /// arrivée, elle tombait sous tout ce qui avait été dit entre-temps, loin
    /// de l'endroit où on l'avait posée. La bulle optimiste porte donc
    /// l'instant du geste, le serveur le garde (`chat_messages.postedAt`) et
    /// le rend ici : **la place ne change pas à l'envoi**.
    ///
    /// `nil` d'un serveur d'avant le 26/11/2026 : le fil se range alors sur
    /// ``seq``, comme avant.
    ///
    /// ⚠️ Ce n'est pas ``sentAt``, qui est la date du **souvenir** — la prise
    /// de vue d'une photo, le jour raconté d'un vocal.
    public let postedAt: Date?

    /// Le silence avant cette bulle de MEMO, décidé par le serveur et joué par
    /// l'app — la donnée de rythme de ``MemoBeat``. `nil` pour une bulle du
    /// voyageur.
    public let pauseMilliseconds: Int?

    /// Ce que MEMO a fait de ce tour — `docs/conversation.md` § 4. `nil` pour
    /// une bulle de MEMO, ou tant qu'il n'a pas répondu.
    public let disposition: ChatDisposition?

    /// Le bouton posé sous une bulle de MEMO — ``ChatCallToAction`` : « Raconter
    /// sans limite » sous la bulle « reviens demain », « Modifier
    /// l’autorisation » sous celle des photos… `nil` le plus souvent.
    ///
    /// Une **clé optionnelle du message**, et non un nouveau `body.kind` ni une
    /// puce (03/10/2026) : un `kind` inconnu ferait tomber tout le fil sur les
    /// versions déjà installées, et une puce s'envoie comme un message — un
    /// bouton, lui, ouvre un écran. Le serveur le résout pour **celui qui lit** :
    /// un abonné ne reçoit jamais « Raconter sans limite ».
    public let callToAction: ChatCallToAction?

    /// Le souvenir dont parle cette bulle : celui du voyageur, la fiche dont
    /// MEMO attend la validation, le récit dont il demande les photos (Hugo,
    /// 12/10/2026). C'est ce qui fait viser la bonne fiche à « J'aimerais
    /// faire des modifications à la main » quand MEMO revient à une étape
    /// sautée, et ce qui retrouve le récit d'une étape depuis sa carte. `nil`
    /// d'un serveur d'avant, et pour ce qui ne parle d'aucun souvenir.
    public let entryId: String?

    /// **La pastille de cette bulle** (T296) — ``ChatReaction``. `nil` pour
    /// une bulle qui n'en porte pas, et d'un serveur d'avant le 28/11/2026 :
    /// les coches d'acheminement reprennent alors leur place.
    ///
    /// Modifiable, comme ``body`` : le 👍 se pose sur la bulle de MEMO **avant**
    /// l'aller-retour, pour que la réaction ne paraisse pas mettre une seconde
    /// à prendre.
    public var reaction: ChatReaction?

    public init(
        id: String,
        author: ChatAuthor,
        body: ChatMessageBody,
        sentAt: Date,
        stepId: String? = nil,
        delivery: ChatDelivery = .sent,
        authorName: String? = nil,
        authorInitials: String? = nil,
        authorAvatarUrl: URL? = nil,
        seq: Int? = nil,
        postedAt: Date? = nil,
        suggestions: [ChatSuggestion]? = nil,
        pauseMilliseconds: Int? = nil,
        disposition: ChatDisposition? = nil,
        callToAction: ChatCallToAction? = nil,
        entryId: String? = nil,
        reaction: ChatReaction? = nil
    ) {
        self.id = id
        self.author = author
        self.body = body
        self.sentAt = sentAt
        self.stepId = stepId
        self.delivery = delivery
        self.authorName = authorName
        self.authorInitials = authorInitials
        self.authorAvatarUrl = authorAvatarUrl
        self.seq = seq
        self.postedAt = postedAt
        self.suggestions = suggestions
        self.pauseMilliseconds = pauseMilliseconds
        self.disposition = disposition
        self.callToAction = callToAction
        self.entryId = entryId
        self.reaction = reaction
    }

    /// Le texte qu'on peut copier ou faire lire à voix haute. `nil` pour un
    /// vocal — il n'a rien à copier, il a un bouton pour se jouer — et pour une
    /// fiche qui attend encore son récit.
    public var spokenText: String? {
        switch body {
        case .text(let value): value
        case .transcript(let card): card.text
        case .voice, .photos: nil
        }
    }

    /// La même bulle, avec ce que l'app sait et que le serveur ne rend pas : le
    /// fichier local d'un vocal ou d'une photo, le temps qu'il soit parti.
    ///
    /// Une photo se retrouve par son identifiant, **sinon par son rang**. La
    /// bulle posée avant l'envoi numérote ses photos (`<tour>-0`, `<tour>-1`…),
    /// le serveur les rend sous l'identifiant de leur souvenir : rapprochées
    /// par identifiant seulement, elles perdaient leur fichier dès le reçu, et
    /// la bulle allait chercher une adresse distante qui demande la session
    /// (deux `401` le 30/09/2026, une seconde après l'envoi). Le serveur écrit
    /// les souvenirs dans l'ordre des fichiers reçus : le rang est sûr quand
    /// les deux listes ont la même longueur.
    public func keepingLocalFiles(of previous: ChatMessage) -> ChatMessage {
        var merged = self
        switch (body, previous.body) {
        case (.voice(var note), .voice(let known)):
            note.localUrl = known.localUrl ?? note.localUrl
            merged.body = .voice(note)
        case (.photos(let attachments), .photos(let known)):
            let sameCount = attachments.count == known.count
            merged.body = .photos(
                attachments.enumerated().map { rank, attachment in
                    var copy = attachment
                    let byId = known.first { $0.id == attachment.id }?.localUrl
                    let byRank = sameCount ? known[rank].localUrl : nil
                    copy.localUrl = byId ?? byRank ?? copy.localUrl
                    return copy
                }
            )
        default:
            break
        }
        return merged
    }
}

/// Ce que MEMO a fait d'un tour du voyageur — `docs/conversation.md` § 4.
public enum ChatDisposition: Sendable, Hashable {
    /// Un souvenir : une entrée existe pour lui, la rédaction l'écrit.
    case memory
    /// Une précision, rattachée au souvenir en cours.
    case context
    /// Une puce, un refus, une question sur l'app : rien n'entre dans le carnet.
    case command
    case unknown(String)
}

extension ChatDisposition: Codable {
    public init(from decoder: any Decoder) throws {
        let raw = try decoder.singleValueContainer().decode(String.self)
        self =
            switch raw {
            case "memory": .memory
            case "context": .context
            case "command": .command
            default: .unknown(raw)
            }
    }

    public func encode(to encoder: any Encoder) throws {
        var container = encoder.singleValueContainer()
        try container.encode(rawValue)
    }

    public var rawValue: String {
        switch self {
        case .memory: "memory"
        case .context: "context"
        case .command: "command"
        case .unknown(let raw): raw
        }
    }
}

extension ChatMessage: Codable {
    private enum CodingKeys: String, CodingKey {
        case id, author, body, sentAt, stepId
        case authorName, authorInitials, authorAvatarUrl, seq, postedAt, suggestions
        case pauseMilliseconds, disposition
        case callToAction, entryId, reaction
    }

    /// L'acheminement n'est **pas** décodé : un message qui arrive du serveur
    /// est arrivé, par définition. `sending` et `failed` n'existent que le temps
    /// d'un aller-retour, côté app.
    public init(from decoder: any Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        self.init(
            id: try container.decode(String.self, forKey: .id),
            author: try container.decode(ChatAuthor.self, forKey: .author),
            body: try container.decode(ChatMessageBody.self, forKey: .body),
            sentAt: try container.decode(Date.self, forKey: .sentAt),
            stepId: try container.decodeIfPresent(String.self, forKey: .stepId),
            authorName: try container.decodeIfPresent(String.self, forKey: .authorName),
            authorInitials: try container.decodeIfPresent(String.self, forKey: .authorInitials),
            // Une adresse illisible ne doit pas faire tomber la bulle : les
            // initiales prennent la place.
            authorAvatarUrl: try? container.decodeIfPresent(URL.self, forKey: .authorAvatarUrl),
            seq: try container.decodeIfPresent(Int.self, forKey: .seq),
            postedAt: try container.decodeIfPresent(Date.self, forKey: .postedAt),
            // Une puce illisible ne fait pas tomber la bulle : la bande garde
            // celles du fil.
            suggestions: (try? container.decodeIfPresent([ChatSuggestion].self, forKey: .suggestions)) ?? nil,
            pauseMilliseconds: try container.decodeIfPresent(Int.self, forKey: .pauseMilliseconds),
            disposition: try container.decodeIfPresent(ChatDisposition.self, forKey: .disposition),
            // Un bouton illisible ne fait jamais tomber la bulle : son texte
            // se suffit à lui-même, le bouton n'est qu'un raccourci.
            callToAction: (try? container.decodeIfPresent(ChatCallToAction.self, forKey: .callToAction)) ?? nil,
            entryId: try container.decodeIfPresent(String.self, forKey: .entryId),
            // Une pastille illisible ne fait pas tomber la bulle : elle n'est
            // qu'un état, et les coches le disent encore.
            reaction: (try? container.decodeIfPresent(ChatReaction.self, forKey: .reaction)) ?? nil
        )
    }

    public func encode(to encoder: any Encoder) throws {
        var container = encoder.container(keyedBy: CodingKeys.self)
        try container.encode(id, forKey: .id)
        try container.encode(author, forKey: .author)
        try container.encode(body, forKey: .body)
        try container.encode(sentAt, forKey: .sentAt)
        try container.encodeIfPresent(stepId, forKey: .stepId)
        try container.encodeIfPresent(authorName, forKey: .authorName)
        try container.encodeIfPresent(authorInitials, forKey: .authorInitials)
        try container.encodeIfPresent(authorAvatarUrl, forKey: .authorAvatarUrl)
        try container.encodeIfPresent(seq, forKey: .seq)
        try container.encodeIfPresent(postedAt, forKey: .postedAt)
        try container.encodeIfPresent(suggestions, forKey: .suggestions)
        try container.encodeIfPresent(pauseMilliseconds, forKey: .pauseMilliseconds)
        try container.encodeIfPresent(disposition, forKey: .disposition)
        try container.encodeIfPresent(callToAction, forKey: .callToAction)
        try container.encodeIfPresent(entryId, forKey: .entryId)
        try container.encodeIfPresent(reaction, forKey: .reaction)
    }
}

/// Une réponse toute prête, proposée par MEMO sous la conversation.
///
/// Ce n'est pas un raccourci d'interface : c'est **MEMO qui prend la main** en
/// proposant la suite. Les libellés viennent donc du même endroit que ses
/// phrases, et changent à chaque tour.
public struct ChatSuggestion: Codable, Sendable, Hashable, Identifiable {
    /// Ce que la puce déclenche **en plus** d'envoyer son libellé.
    ///
    /// La maquette montre « J'aimerais faire des modifications à la main » posée
    /// en bulle bleue dans le fil : une puce **dit** quelque chose, elle n'est
    /// pas un bouton d'interface déguisé. Ce qui change d'une intention à
    /// l'autre, c'est l'outil qu'elle ouvre derrière.
    public enum Intent: Sendable, Hashable {
        /// Envoyer le libellé, et rien de plus.
        case send

        /// Envoyer le libellé, puis ouvrir le clavier : « à la main ».
        case sendThenWrite

        /// Envoyer le libellé, puis ouvrir le clavier **avec la retranscription
        /// déjà dedans** : « J'aimerais faire des modifications à la main »
        /// sous une fiche remplie. On ne retape pas cinquante mots pour en
        /// changer trois — le texte de MEMO est posé dans le champ, prêt à
        /// être corrigé (Hugo, 17/09/2026).
        case sendThenEditTranscript

        /// Envoyer le libellé, puis armer le micro : « à l'oral ».
        case sendThenSpeak

        /// Ouvrir le sélecteur de photos. La seule qui n'envoie rien : on ne
        /// dit pas « j'importe des photos », on les importe.
        case importPhotos

        /// Ouvrir l'aperçu du carnet. N'envoie rien non plus : « Voir ma
        /// page », une fois les photos d'une étape validées (Hugo, 01/10/2026).
        case openPreview

        /// Une intention que le serveur connaît et pas cette version de l'app.
        /// Elle se comporte alors comme `send` — la puce marche, elle en fait
        /// juste un peu moins. Même parti pris que ``Status/unknown``.
        case unknown(String)

        /// **La puce dit-elle quelque chose ?** (T304)
        ///
        /// Deux intentions n'envoient aucun libellé : importer des photos et
        /// ouvrir l'aperçu. Elles ouvrent un outil, c'est tout — « on ne dit
        /// pas *j'importe des photos*, on les importe ».
        ///
        /// Ce n'est pas qu'une affaire d'envoi : ce qui ne parle pas ne doit
        /// pas **voler** non plus. La bulle bleue qui partait de la puce vers
        /// le fil, puis disparaissait sans rien y laisser, se lisait comme un
        /// message perdu (T304).
        public var speaks: Bool {
            switch self {
            case .importPhotos, .openPreview: false
            case .send, .sendThenWrite, .sendThenEditTranscript, .sendThenSpeak, .unknown: true
            }
        }
    }

    public let id: String

    /// Le libellé, au caractère près : c'est lui qui part comme message.
    public let label: String

    /// L'emoji de tête, quand la maquette en montre un. Séparé du libellé pour
    /// qu'il ne se retrouve pas dans le message envoyé, ni lu par VoiceOver.
    public let symbol: String?

    public let intent: Intent

    public init(id: String, label: String, symbol: String? = nil, intent: Intent = .send) {
        self.id = id
        self.label = label
        self.symbol = symbol
        self.intent = intent
    }
}

extension ChatSuggestion.Intent: Codable {
    public init(from decoder: any Decoder) throws {
        let raw = try decoder.singleValueContainer().decode(String.self)
        self =
            switch raw {
            case "send": .send
            case "send_then_write": .sendThenWrite
            case "send_then_edit_transcript": .sendThenEditTranscript
            case "send_then_speak": .sendThenSpeak
            case "import_photos": .importPhotos
            case "open_preview": .openPreview
            default: .unknown(raw)
            }
    }

    public func encode(to encoder: any Encoder) throws {
        var container = encoder.singleValueContainer()
        try container.encode(rawValue)
    }

    public var rawValue: String {
        switch self {
        case .send: "send"
        case .sendThenWrite: "send_then_write"
        case .sendThenEditTranscript: "send_then_edit_transcript"
        case .sendThenSpeak: "send_then_speak"
        case .importPhotos: "import_photos"
        case .openPreview: "open_preview"
        case .unknown(let raw): raw
        }
    }
}

/// La bannière « Aperçu en direct » en haut de la conversation : ce que la
/// conversation a déjà produit.
///
/// Elle est là pour une seule raison — raconter dans le vide est décourageant.
/// Deux compteurs suffisent à montrer que le carnet monte pendant qu'on parle.
public struct ChatBookPreview: Codable, Sendable, Hashable {
    public let memoryCount: Int
    public let pageCount: Int

    /// Un PDF composé existe. La capsule ne s'en sert plus pour se
    /// désactiver (30/09/2026) : elle mène à l'aperçu dans tous les cas, et
    /// c'est lui qui dit si le carnet se compose encore.
    public let isOpenable: Bool

    /// **La couverture du petit livre** (T297), quand il l'a. `nil` tant que
    /// le carnet n'a pas assez d'étapes illustrées — voir ``stepsBeforeCover``.
    ///
    /// La photo existe bien avant : le voyage en élit une dès la première
    /// reçue. C'est le **serveur** qui la retient, pour que le livre ait
    /// quelque chose à devenir ; l'app ne refait pas ce calcul, elle dessine
    /// ce qu'elle reçoit.
    public let coverUrl: URL?

    /// **Combien d'étapes avec photos séparent encore le livre de sa
    /// couverture** (T297), ou `nil` quand elle est là. C'est le décompte que
    /// l'étiquette sous le livre annonce.
    public let stepsBeforeCover: Int?

    public init(
        memoryCount: Int,
        pageCount: Int,
        isOpenable: Bool = true,
        coverUrl: URL? = nil,
        stepsBeforeCover: Int? = nil
    ) {
        self.memoryCount = memoryCount
        self.pageCount = pageCount
        self.isOpenable = isOpenable
        self.coverUrl = coverUrl
        self.stepsBeforeCover = stepsBeforeCover
    }

    private enum CodingKeys: String, CodingKey {
        case memoryCount, pageCount, isOpenable, coverUrl, stepsBeforeCover
    }

    /// Une adresse illisible ne fait pas tomber l'aperçu : le livre reste nu,
    /// et il mène toujours au carnet.
    public init(from decoder: any Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        self.init(
            memoryCount: try container.decode(Int.self, forKey: .memoryCount),
            pageCount: try container.decode(Int.self, forKey: .pageCount),
            // Exigé, comme avant que ce décodage s'écrive à la main : le
            // serveur le rend toujours, et son jumeau Android le marque
            // `@Required`. Les deux apps doivent refuser la même réponse.
            isOpenable: try container.decode(Bool.self, forKey: .isOpenable),
            coverUrl: (try? container.decodeIfPresent(URL.self, forKey: .coverUrl)) ?? nil,
            stepsBeforeCover: try container.decodeIfPresent(Int.self, forKey: .stepsBeforeCover)
        )
    }
}

/// L'accueil d'une conversation qui n'a rien dedans : le signe de la marque, une
/// phrase qui nomme le voyage, et ce que MEMO propose d'en faire.
///
/// C'est du **contenu** et non de l'interface : « Nouveau voyage à Rome ! »
/// dépend du voyage, et la relance de ce que le serveur sait déjà.
public struct ChatGreeting: Codable, Sendable, Hashable {
    public let title: String
    public let message: String

    public init(title: String, message: String) {
        self.title = title
        self.message = message
    }
}

/// Ce que MEMO sait du voyage quand il répond. C'est **tout** son contexte : il
/// n'a accès à rien d'autre, ce qui rend ses réponses testables une par une.
public struct ChatContext: Codable, Sendable, Hashable {
    public let tripId: String
    public let tripTitle: String?
    public let travellerFirstName: String?

    /// Le portrait de celui qui lit, pour ses bulles qui ne sont pas encore
    /// parties : elles n'ont pas de réponse du serveur où le trouver.
    public let travellerInitials: String?
    public let travellerAvatarUrl: URL?

    /// Le lieu de la dernière étape connue. Il complète l'analyse quand le
    /// message du voyageur n'en nomme aucun.
    public let placeName: String?
    public let stepNumber: Int?

    /// L'étape à laquelle rattacher ce qu'on raconte maintenant.
    ///
    /// C'est l'étape ouverte, ou à défaut la dernière du voyage : dans un carnet
    /// de voyage, ce qu'on dit le soir parle de la journée en cours. C'est elle
    /// qui se retrouve sur ``ChatMessage/stepId``, et qui permet plus tard de
    /// rouvrir le fil sur cette journée-là.
    public let stepId: String?

    /// ``TripDetail/prompt`` — la relance que le voyageur a déjà vue au-dessus
    /// du micro, sur l'accueil du voyage.
    ///
    /// **Le chat n'ouvre plus dessus** (Hugo, 17/09/2026) : la bulle
    /// d'ouverture pose déjà sa question — le contexte du voyage — et la
    /// relance ne doit pas venir par-dessus. Elle reste dans le contexte pour
    /// que le répondeur sache de quelle journée on parle, et pour la
    /// notification qui la portera.
    public let prompt: String?

    /// Combien de personnes sont sur ce voyage, propriétaire compris. Au-delà
    /// de un, le fil est **commun** et les bulles portent un prénom. Un jeu
    /// d'essai qui ne le dit pas décode `1`.
    public let memberCount: Int

    /// **Les étapes du voyage, dans l'ordre** — pour « Déplacer dans une autre
    /// étape », l'appui long sur une bulle de photos (T270).
    ///
    /// Le strict nécessaire pour nommer une ligne de menu et l'envoyer. Vide
    /// d'un serveur qui ne les sert pas encore, et d'un voyage qui n'a pas
    /// encore d'étape : le menu n'offre alors pas de déplacement, ce qui est
    /// juste — il n'y a nulle part où aller.
    public let steps: [ChatContextStep]

    public init(
        tripId: String,
        tripTitle: String? = nil,
        travellerFirstName: String? = nil,
        travellerInitials: String? = nil,
        travellerAvatarUrl: URL? = nil,
        placeName: String? = nil,
        stepNumber: Int? = nil,
        stepId: String? = nil,
        prompt: String? = nil,
        memberCount: Int = 1,
        steps: [ChatContextStep] = []
    ) {
        self.tripId = tripId
        self.tripTitle = tripTitle
        self.travellerFirstName = travellerFirstName
        self.travellerInitials = travellerInitials
        self.travellerAvatarUrl = travellerAvatarUrl
        self.placeName = placeName
        self.stepNumber = stepNumber
        self.stepId = stepId
        self.prompt = prompt
        self.memberCount = memberCount
        self.steps = steps
    }

    private enum CodingKeys: String, CodingKey {
        case tripId, tripTitle, travellerFirstName, travellerInitials, travellerAvatarUrl
        case placeName, stepNumber, stepId, prompt, memberCount, steps
    }

    public init(from decoder: any Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        self.init(
            tripId: try container.decode(String.self, forKey: .tripId),
            tripTitle: try container.decodeIfPresent(String.self, forKey: .tripTitle),
            travellerFirstName: try container.decodeIfPresent(String.self, forKey: .travellerFirstName),
            travellerInitials: try container.decodeIfPresent(String.self, forKey: .travellerInitials),
            travellerAvatarUrl: try? container.decodeIfPresent(URL.self, forKey: .travellerAvatarUrl),
            placeName: try container.decodeIfPresent(String.self, forKey: .placeName),
            stepNumber: try container.decodeIfPresent(Int.self, forKey: .stepNumber),
            stepId: try container.decodeIfPresent(String.self, forKey: .stepId),
            prompt: try container.decodeIfPresent(String.self, forKey: .prompt),
            memberCount: try container.decodeIfPresent(Int.self, forKey: .memberCount) ?? 1,
            steps: try container.decodeIfPresent([ChatContextStep].self, forKey: .steps) ?? []
        )
    }
}

/// Une étape, telle que le menu d'une bulle en a besoin : de quoi nommer sa
/// ligne et l'envoyer. Rien de plus — l'écran du voyage sert les étapes
/// entières (``TripStep``), et le fil n'a pas à les porter deux fois.
public struct ChatContextStep: Codable, Sendable, Hashable, Identifiable {
    public let id: String

    /// Son rang dans le voyage. C'est lui qui la nomme tant qu'elle n'a pas de
    /// lieu — comme sur l'écran du voyage.
    public let number: Int

    /// Le lieu tel qu'on le dirait : « Trastevere ».
    public let placeName: String?

    /// Ce qui la nomme quand le lieu manque : ``TripStep/fallbackTitle``,
    /// servi pareil (T350). `nil` d'un serveur qui ne le sert pas encore.
    public let fallbackTitle: String?

    public init(id: String, number: Int, placeName: String? = nil, fallbackTitle: String? = nil) {
        self.id = id
        self.number = number
        self.placeName = placeName
        self.fallbackTitle = fallbackTitle
    }

    /// « Étape 3 · Trastevere », ou « Étape 3 » quand on ne sait ni son lieu
    /// ni le titre de son récit. Le même ordre que la carte de l'étape, qui dit le numéro d'abord.
    public var label: String {
        let name = [placeName, fallbackTitle].compactMap(\.self).first { !$0.isEmpty }
        guard let name else { return "Étape \(number)" }
        return "Étape \(number) · \(name)"
    }
}

/// Où en est le tour de parole, vu du serveur : un message du voyageur attend
/// encore la réponse de MEMO, ou non. C'est ce que l'app sonde.
public enum ChatTurnStatus: Sendable, Hashable {
    case idle
    case replying(messageId: String)

    public var isReplying: Bool {
        if case .replying = self { return true }
        return false
    }
}

extension ChatTurnStatus: Codable {
    private enum CodingKeys: String, CodingKey {
        case status, messageId
    }

    public init(from decoder: any Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        let status = try container.decode(String.self, forKey: .status)
        if status == "replying", let messageId = try container.decodeIfPresent(String.self, forKey: .messageId) {
            self = .replying(messageId: messageId)
        } else {
            self = .idle
        }
    }

    public func encode(to encoder: any Encoder) throws {
        var container = encoder.container(keyedBy: CodingKeys.self)
        switch self {
        case .idle:
            try container.encode("idle", forKey: .status)
        case .replying(let messageId):
            try container.encode("replying", forKey: .status)
            try container.encode(messageId, forKey: .messageId)
        }
    }
}

/// La suite du fil depuis un instant — ce que `GET /v1/trips/:id/chat?since=`
/// rend, et que le modèle fusionne dans ce qu'il a : on insère ou on remplace
/// par `id`, on trie par `seq`.
public struct ChatThreadUpdate: Codable, Sendable, Hashable {
    public let messages: [ChatMessage]
    public let suggestions: [ChatSuggestion]
    public let preview: ChatBookPreview?
    /// Toujours servi, pas seulement quand il change : la pastille se remplit
    /// à chaque réponse de MEMO.
    public let tripContext: ChatTripContext?
    public let turn: ChatTurnStatus
    /// L'heure du serveur à la lecture : le curseur de la lecture suivante.
    public let now: Date
    /// Le crédit du jour du voyage, à jour de ce qu'un co-voyageur vient de
    /// raconter — voir ``ChatThread/dailyCredit``. `nil` d'un serveur qui ne
    /// le sert pas encore : l'app garde alors celui qu'elle tenait.
    public var dailyCredit: DailyCredit?

    public init(
        messages: [ChatMessage],
        suggestions: [ChatSuggestion] = [],
        preview: ChatBookPreview? = nil,
        tripContext: ChatTripContext? = nil,
        turn: ChatTurnStatus = .idle,
        now: Date,
        dailyCredit: DailyCredit? = nil
    ) {
        self.messages = messages
        self.suggestions = suggestions
        self.preview = preview
        self.tripContext = tripContext
        self.turn = turn
        self.now = now
        self.dailyCredit = dailyCredit
    }

    private enum CodingKeys: String, CodingKey {
        case messages, suggestions, preview, tripContext, turn, now, dailyCredit
    }

    public init(from decoder: any Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        self.init(
            messages: try container.decode([ChatMessage].self, forKey: .messages),
            suggestions: try container.decode([ChatSuggestion].self, forKey: .suggestions),
            preview: try container.decodeIfPresent(ChatBookPreview.self, forKey: .preview),
            tripContext: try container.decodeIfPresent(ChatTripContext.self, forKey: .tripContext),
            turn: try container.decode(ChatTurnStatus.self, forKey: .turn),
            now: try container.decode(Date.self, forKey: .now),
            // Un crédit illisible ne fait pas tomber la suite du fil : la barre
            // garde le dernier connu, le serveur tranche de toute façon.
            dailyCredit: (try? container.decodeIfPresent(DailyCredit.self, forKey: .dailyCredit)) ?? nil
        )
    }
}

/// Ce que `POST /v1/trips/:id/chat` rend : les bulles qu'il vient d'écrire —
/// l'ouverture si elle vient d'être posée, le message du voyageur avec son
/// `seq`, la fiche pour un vocal — et l'état du tour.
///
/// Il porte aussi le crédit du jour **après** décompte de ce tour, et, quand
/// ce tour l'a épuisé, la bulle « reviens demain » de MEMO parmi ses messages.
public struct ChatTurnReceipt: Codable, Sendable, Hashable {
    public let messages: [ChatMessage]
    public let turn: ChatTurnStatus
    public let now: Date
    /// Le crédit du jour du voyage, ce tour compté. `nil` d'un serveur qui ne
    /// le sert pas encore.
    public var dailyCredit: DailyCredit?

    public init(messages: [ChatMessage], turn: ChatTurnStatus, now: Date, dailyCredit: DailyCredit? = nil) {
        self.messages = messages
        self.turn = turn
        self.now = now
        self.dailyCredit = dailyCredit
    }

    private enum CodingKeys: String, CodingKey {
        case messages, turn, now, dailyCredit
    }

    public init(from decoder: any Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        self.init(
            messages: try container.decode([ChatMessage].self, forKey: .messages),
            turn: try container.decode(ChatTurnStatus.self, forKey: .turn),
            now: try container.decode(Date.self, forKey: .now),
            dailyCredit: (try? container.decodeIfPresent(DailyCredit.self, forKey: .dailyCredit)) ?? nil
        )
    }
}

/// Ce que « Ça me convient » rend : le souvenir validé, et rien d'autre
/// (03/10/2026). Un champ de plus servi par un ancien serveur est ignoré.
public struct EntryValidation: Codable, Sendable, Hashable {
    public let entry: Entry

    public init(entry: Entry) {
        self.entry = entry
    }
}

/// Le tour de parole soumis au répondeur : ce qui vient d'être dit, ce qui l'a
/// précédé, et ce qu'on sait du voyage.
public struct ChatTurn: Sendable, Hashable {
    public let message: ChatMessage

    /// Le fil, sans ``message``, et **borné** : voir ``historyLimit``.
    public let history: [ChatMessage]

    public let context: ChatContext

    /// Combien de bulles le répondeur relit pour ne pas se répéter.
    ///
    /// Vingt, et pas tout le fil : c'est la mémoire d'une conversation, pas une
    /// archive, et rescanner quatre cents bulles à chaque tour coûterait de plus
    /// en plus cher pour une information de moins en moins utile. La rédaction
    /// borne déjà son contexte de la même façon, à trois étapes.
    public static let historyLimit = 20

    public init(message: ChatMessage, history: [ChatMessage], context: ChatContext) {
        self.message = message
        self.history = history.suffix(Self.historyLimit)
        self.context = context
    }

    /// Tout ce que MEMO a déjà dit dans ce fil. C'est là — et nulle part
    /// ailleurs — que le répondeur va chercher de quoi ne pas se répéter : il
    /// reste donc une valeur sans état mutable.
    public var thingsMemoAlreadySaid: Set<String> {
        Set(
            history
                .filter { $0.author == .memo }
                .compactMap { message in
                    if case .text(let value) = message.body { return value }
                    return nil
                }
        )
    }
}

/// Une bulle de MEMO, et le silence qu'il prend avant de la poser.
///
/// **Le répondeur ne dort jamais, il décrit.** Le rythme est une donnée et non
/// un effet de bord : c'est ce qui laisse le moteur testable — on vérifie
/// qu'aucune pause n'est nulle — et le modèle maître du minutage.
public struct MemoBeat: Codable, Sendable, Hashable {
    public let message: ChatMessage

    /// En millisecondes, et non en `Duration` : `Duration` s'encode en
    /// `{seconds, attoseconds}`, illisible dans un contrat JSON.
    public let pauseMilliseconds: Int

    public init(message: ChatMessage, pauseMilliseconds: Int) {
        self.message = message
        self.pauseMilliseconds = pauseMilliseconds
    }

    public var pause: Duration { .milliseconds(pauseMilliseconds) }
}

/// Ce que MEMO répond à un tour de parole.
///
/// Un tour peut valoir **plusieurs** bulles — une fiche de retranscription puis
/// une relance —, et il remplace toujours les suggestions : celles du tour
/// précédent ne veulent plus rien dire.
public struct MemoReply: Codable, Sendable, Hashable {
    public let beats: [MemoBeat]
    public let suggestions: [ChatSuggestion]

    /// Les compteurs de la bannière, quand ce tour les a fait bouger. `nil`
    /// laisse en place ceux qui sont affichés.
    public let preview: ChatBookPreview?

    public init(
        beats: [MemoBeat],
        suggestions: [ChatSuggestion] = [],
        preview: ChatBookPreview? = nil
    ) {
        self.beats = beats
        self.suggestions = suggestions
        self.preview = preview
    }
}

/// Une conversation ouverte : tout ce qu'il faut pour dessiner l'écran de chat.
public struct ChatThread: Codable, Sendable, Hashable, Identifiable {
    public let id: String

    /// Le titre de l'en-tête — le nom du voyage, ou celui de l'étape dont on
    /// parle.
    public let title: String

    /// La vignette ronde posée devant le titre : la couverture du voyage.
    public let avatarUrl: URL?

    /// Le pays, pour le drapeau de l'accueil de conversation.
    public let destination: Destination?

    public let greeting: ChatGreeting?
    public var preview: ChatBookPreview?
    public let context: ChatContext

    public var messages: [ChatMessage]
    public var suggestions: [ChatSuggestion]

    /// Le contexte du voyage — ``ChatTripContext``. `nil` tant que le voyageur
    /// n'a pas commencé à le raconter.
    public var tripContext: ChatTripContext?

    /// Un tour du voyageur attend encore MEMO — le serveur le sait, l'app le
    /// sonde. `idle` pour un jeu d'essai.
    public var turn: ChatTurnStatus

    /// « Supprimer la conversation » est ouvert à ce compte : le propriétaire
    /// du voyage. Un co-voyageur voit le lien pâli.
    public let canClear: Bool

    /// L'heure du serveur à la lecture — le curseur du sondage. `nil` pour un
    /// jeu d'essai.
    public let now: Date?

    /// **Le crédit du jour du voyage** (Hugo, 03/10/2026) — ``DailyCredit`` :
    /// ce que la barre d'enregistrement compte pendant qu'on parle, ce qui
    /// pâlit le micro et l'envoi quand il n'y a plus rien. `nil` pour un fil
    /// local, ou d'un serveur qui ne le sert pas encore : l'app ne prévient
    /// alors de rien, et le serveur tranche seul.
    public var dailyCredit: DailyCredit?

    public init(
        id: String,
        title: String,
        avatarUrl: URL? = nil,
        destination: Destination? = nil,
        greeting: ChatGreeting? = nil,
        preview: ChatBookPreview? = nil,
        context: ChatContext,
        messages: [ChatMessage] = [],
        suggestions: [ChatSuggestion] = [],
        tripContext: ChatTripContext? = nil,
        turn: ChatTurnStatus = .idle,
        canClear: Bool = true,
        now: Date? = nil,
        dailyCredit: DailyCredit? = nil
    ) {
        self.dailyCredit = dailyCredit
        self.tripContext = tripContext
        self.id = id
        self.title = title
        self.avatarUrl = avatarUrl
        self.destination = destination
        self.greeting = greeting
        self.preview = preview
        self.context = context
        self.messages = messages
        self.suggestions = suggestions
        self.turn = turn
        self.canClear = canClear
        self.now = now
    }

    private enum CodingKeys: String, CodingKey {
        case id, title, avatarUrl, destination, greeting, preview, context, messages, suggestions
        case tripContext, turn, canClear, now, dailyCredit
    }

    public init(from decoder: any Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        self.init(
            id: try container.decode(String.self, forKey: .id),
            title: try container.decode(String.self, forKey: .title),
            avatarUrl: try container.decodeIfPresent(URL.self, forKey: .avatarUrl),
            destination: try container.decodeIfPresent(Destination.self, forKey: .destination),
            greeting: try container.decodeIfPresent(ChatGreeting.self, forKey: .greeting),
            preview: try container.decodeIfPresent(ChatBookPreview.self, forKey: .preview),
            context: try container.decode(ChatContext.self, forKey: .context),
            messages: try container.decodeIfPresent([ChatMessage].self, forKey: .messages) ?? [],
            suggestions: try container.decodeIfPresent([ChatSuggestion].self, forKey: .suggestions) ?? [],
            tripContext: try container.decodeIfPresent(ChatTripContext.self, forKey: .tripContext),
            turn: try container.decodeIfPresent(ChatTurnStatus.self, forKey: .turn) ?? .idle,
            canClear: try container.decodeIfPresent(Bool.self, forKey: .canClear) ?? true,
            now: try container.decodeIfPresent(Date.self, forKey: .now),
            // Tolérant : un crédit illisible ne doit pas coûter le fil entier.
            dailyCredit: (try? container.decodeIfPresent(DailyCredit.self, forKey: .dailyCredit)) ?? nil
        )
    }

    /// Rien n'a encore été dit. C'est cet état, et lui seul, qui montre
    /// ``greeting`` à la place de la conversation.
    public var isEmpty: Bool { messages.isEmpty }

    /// Le même fil, **sans un mot** : ce qu'on obtient après « Supprimer la
    /// conversation ». Le voyage, son en-tête et son mot d'accueil restent ;
    /// les messages et les puces s'en vont — les puces d'ouverture reviennent
    /// d'elles-mêmes, elles appartiennent au répondeur.
    public func cleared() -> ChatThread {
        var thread = self
        thread.messages = []
        thread.suggestions = []
        return thread
    }

    /// Le dernier message qui parle de cette étape.
    ///
    /// C'est **la** cible d'une ouverture depuis une carte d'étape : on ne veut
    /// pas le début de ce qu'on a raconté ce jour-là, on veut où on en était.
    /// `nil` quand l'étape n'a encore rien — le fil s'ouvre alors sur sa fin,
    /// comme d'habitude.
    public func lastMessage(about stepId: String) -> ChatMessage? {
        messages.last { $0.stepId == stepId }
    }

    /// **Le récit d'une étape** : la bulle du voyageur qui l'a racontée — son
    /// vocal ou son texte —, que la carte de l'étape ouvre (Hugo, 12/10/2026).
    /// À défaut, sa fiche, puis le premier message qui en parle.
    ///
    /// Le premier et non le dernier : une étape se relit depuis son début, et
    /// sa fiche suit juste dessous.
    public func storyMessage(about stepId: String) -> ChatMessage? {
        let about = messages.filter { $0.stepId == stepId }
        return about.first { message in
            guard message.author.isTraveller else { return false }
            switch message.body {
            case .voice, .text: return message.disposition == .memory || message.disposition == nil
            case .transcript, .photos: return false
            }
        }
            ?? about.first { if case .transcript = $0.body { true } else { false } }
            ?? about.first
    }
}

// MARK: - Ce que l'app envoie

/// Un texte ou une puce, tel que `POST /v1/trips/:id/chat` le reçoit.
///
/// `id` est **fourni par l'app** et devient l'identifiant du message : la bulle
/// optimiste et la bulle servie sont la même, et un renvoi après une panne de
/// transport tombe sur l'existant au lieu de créer un doublon.
public struct ChatTextTurn: Encodable, Sendable, Hashable {
    public let id: String
    public let kind = "text"
    public let text: String
    public let stepId: String?
    /// La puce qui a produit ce message, ou une commande silencieuse
    /// (`transcript_edited`). `nil` pour un texte libre.
    public let suggestionId: String?
    /// Le souvenir visé par « Ça me convient ».
    public let entryId: String?

    /// **La bulle de MEMO qu'on vient de saluer d'un 👍** (T296) : réagir vaut
    /// « Ça me convient », sans écrire. Le tour part donc avec sa puce, mais
    /// le serveur ne le dessinera pas — c'est la pastille sur la bulle visée
    /// qui en reste.
    public let reactionTo: String?

    /// **Le moment où le voyageur a posé ce tour** (T309) : c'est lui qui
    /// range la bulle dans le fil, et non l'instant où l'envoi aboutit.
    public let postedAt: Date

    public init(
        id: String,
        text: String,
        stepId: String? = nil,
        suggestionId: String? = nil,
        entryId: String? = nil,
        reactionTo: String? = nil,
        postedAt: Date = .now
    ) {
        self.id = id
        self.text = text
        self.stepId = stepId
        self.suggestionId = suggestionId
        self.entryId = entryId
        self.reactionTo = reactionTo
        self.postedAt = postedAt
    }

    private enum CodingKeys: String, CodingKey {
        case id, kind, text, stepId, suggestionId, entryId, reactionTo, postedAt
    }
}

/// Un vocal, tel que la route le reçoit en `multipart/form-data`.
public struct ChatVoiceTurn: Sendable, Hashable {
    public let id: String
    public let data: Data
    public let filename: String
    public let mimeType: String
    /// Le jour raconté — `RecordedAudio.recordedAt`.
    public let capturedAt: Date
    /// La durée capturée, pauses déduites, telle que l'app l'a mesurée.
    ///
    /// **Le serveur ne la croit plus** (03/10/2026) : il relit la durée dans le
    /// fichier, et c'est elle qui décompte le crédit du jour et s'affiche dans
    /// la bulle une fois le reçu arrivé. Elle part quand même — inoffensive, et
    /// lue par un serveur d'avant.
    public let durationSeconds: TimeInterval
    /// La forme d'onde relevée pendant l'enregistrement, pour la bulle.
    public let levels: [Double]
    public let placeLabel: String?
    public let stepId: String?

    /// **Le moment où le voyageur a posé ce tour** (T309) : c'est lui qui
    /// range la bulle dans le fil, et non l'instant où l'envoi aboutit.
    public let postedAt: Date

    public init(
        id: String,
        data: Data,
        filename: String,
        mimeType: String,
        capturedAt: Date,
        durationSeconds: TimeInterval,
        levels: [Double] = [],
        placeLabel: String? = nil,
        stepId: String? = nil,
        postedAt: Date = .now
    ) {
        self.id = id
        self.data = data
        self.filename = filename
        self.mimeType = mimeType
        self.capturedAt = capturedAt
        self.durationSeconds = durationSeconds
        self.levels = levels
        self.placeLabel = placeLabel
        self.stepId = stepId
        self.postedAt = postedAt
    }
}

/// Une photo à envoyer, une à quatre par tour.
public struct ChatPhotoUpload: Sendable, Hashable {
    public let data: Data
    public let filename: String
    public let mimeType: String

    /// **Sa date de prise de vue**, quand la photothèque la connaît (T280).
    ///
    /// Un envoi n'avait qu'**une** date pour ses quatre photos : quatre
    /// journées différentes arrivaient le même jour, et le carnet les rangeait
    /// ensemble. `nil` fait retomber le serveur sur la date du tour.
    public let capturedAt: Date?

    /// **Où elle a été prise**, nom lisible — « Kanazawa ».
    ///
    /// Lu sur la photo (`PHAsset.location`) et géocodé **sur l'appareil** :
    /// aucune coordonnée ne part. `nil` pour une photo sans position, et pour
    /// une photo prise à l'instant.
    public let capturedPlaceName: String?

    /// **Ce ne sont que les octets d'un aperçu** (T309) : 1 200 px, montés
    /// tout de suite pour que la bulle arrive. La pleine définition suit en
    /// arrière-plan. Le serveur le note (`media_assets.isLightweight`) et ne
    /// juge pas la netteté d'un aperçu — son barème est calibré sur 2400 px.
    public let isPreview: Bool

    public init(
        data: Data,
        filename: String,
        mimeType: String,
        capturedAt: Date? = nil,
        capturedPlaceName: String? = nil,
        isPreview: Bool = false
    ) {
        self.data = data
        self.filename = filename
        self.mimeType = mimeType
        self.capturedAt = capturedAt
        self.capturedPlaceName = capturedPlaceName
        self.isPreview = isPreview
    }
}

public struct ChatPhotosTurn: Sendable, Hashable {
    public let id: String
    public let photos: [ChatPhotoUpload]
    public let capturedAt: Date
    public let stepId: String?

    /// **Le moment où le voyageur a posé ce tour** (T309) : c'est lui qui
    /// range la bulle dans le fil, et non l'instant où l'envoi aboutit.
    public let postedAt: Date

    public init(
        id: String,
        photos: [ChatPhotoUpload],
        capturedAt: Date,
        stepId: String? = nil,
        postedAt: Date = .now
    ) {
        self.id = id
        self.photos = photos
        self.capturedAt = capturedAt
        self.stepId = stepId
        self.postedAt = postedAt
    }
}
