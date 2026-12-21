import Foundation

// Les personnalisations du carnet : ce qui décide de sa mise en page.
//
// Elles vivent **sur le carnet** et non dans une table à part — il y en a
// exactement un jeu par voyage, elles se lisent toujours avec lui, et aucune
// requête ne les interroge seules. C'est déjà le parti pris de la base
// (`memos`, migration M4) ; cette structure n'en est que la lecture.
//
// ⚠️ **Règle de survie** (`docs/reglages-utilisateur.md`) : aucun réglage n'est
// exposé dans l'app avant d'exister dans `MemoBook Generator/templates/travel-journal/LAYOUT_KB.md`.
// Une option que le gabarit ignore ferait croire au voyageur qu'il a réglé
// quelque chose.

/// Les personnalisations d'un carnet, d'un seul tenant.
public struct BookCustomisation: Codable, Sendable, Hashable {
    // MARK: Mise en page

    /// Part de photo dans la page, en pourcentage. 50 = l'équilibre de la
    /// maquette. Pilote le choix des gabarits et la fréquence des pages photo.
    public var photoTextRatio: Int

    /// Nombre de pages visé. Pilote le niveau de détail de la rédaction et le
    /// regroupement des étapes.
    public var targetPageCount: Int

    // MARK: Décors

    public var funFactsEnabled: Bool
    /// Les pointillés d'écriture, sur lesquels le récit se pose.
    public var rulesEnabled: Bool
    /// Le trait dessiné à la main autour de chaque photo. **Allumé par
    /// défaut**, comme tous les carnets l'avaient ; le voyageur le retire dans
    /// « Extras » (21/12/2026).
    public var photoFramesEnabled: Bool
    /// Combien de stickers par étape du carnet, de 0 à 4. Zéro laisse la page
    /// nue : ni sticker ni tracé pointillé.
    public var decorationQuota: Int

    // MARK: Typographies

    /// Les quatre familles du carnet. Ce sont des **noms de police**, pas des
    /// identifiants : c'est le gabarit qui les résout, et l'app ne fait que les
    /// afficher.
    public var fontTitle: String
    public var fontDisplay: String
    public var fontHand: String
    public var fontFacts: String

    // MARK: Extras

    public var quizEnabled: Bool
    public var freeZonesEnabled: Bool
    public var crosswordEnabled: Bool

    // MARK: Couvertures

    /// La première et la quatrième de couverture ont-elles été choisies.
    ///
    /// La ligne du haut mène à leur aperçu quoi qu'il arrive : elle dit
    /// « Aperçu et personnalisation », pas « À configurer ».
    public var hasConfiguredCovers: Bool

    public init(
        photoTextRatio: Int = 50,
        targetPageCount: Int = 60,
        funFactsEnabled: Bool = true,
        rulesEnabled: Bool = true,
        photoFramesEnabled: Bool = true,
        decorationQuota: Int = 2,
        fontTitle: String = "Hansley",
        fontDisplay: String = "Playfair Display",
        fontHand: String = "Gloria Hallelujah",
        fontFacts: String = "Playfair Display",
        quizEnabled: Bool = true,
        freeZonesEnabled: Bool = true,
        crosswordEnabled: Bool = true,
        hasConfiguredCovers: Bool = false
    ) {
        self.photoTextRatio = photoTextRatio
        self.targetPageCount = targetPageCount
        self.funFactsEnabled = funFactsEnabled
        self.rulesEnabled = rulesEnabled
        self.photoFramesEnabled = photoFramesEnabled
        self.decorationQuota = decorationQuota
        self.fontTitle = fontTitle
        self.fontDisplay = fontDisplay
        self.fontHand = fontHand
        self.fontFacts = fontFacts
        self.quizEnabled = quizEnabled
        self.freeZonesEnabled = freeZonesEnabled
        self.crosswordEnabled = crosswordEnabled
        self.hasConfiguredCovers = hasConfiguredCovers
    }

    /// « 50/50 » — la part de photo face à celle du texte.
    public var photoTextLabel: String { "\(photoTextRatio)/\(100 - photoTextRatio)" }

    /// « 60 pages ». Accordé : un carnet d'une page arrive au premier souvenir.
    public var targetPageLabel: String {
        targetPageCount <= 1 ? "\(targetPageCount) page" : "\(targetPageCount) pages"
    }

    /// « 2 / étape », ou « Aucune » quand le quota est nul.
    public var decorationLabel: String {
        decorationQuota == 0 ? "Aucune" : "\(decorationQuota) / étape"
    }
}

extension BookCustomisation {
    /// Toutes les colonnes sont exigées, comme le décodage d'avant — **sauf
    /// celles venues après coup**, lues éteintes quand le serveur ne les sert
    /// pas encore : une API en retard sur l'app ferait sinon tomber tout
    /// l'écran des réglages pour un interrupteur.
    public init(from decoder: any Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        try self.init(
            photoTextRatio: container.decode(Int.self, forKey: .photoTextRatio),
            targetPageCount: container.decode(Int.self, forKey: .targetPageCount),
            funFactsEnabled: container.decode(Bool.self, forKey: .funFactsEnabled),
            rulesEnabled: container.decode(Bool.self, forKey: .rulesEnabled),
            // Les contours des photos (21/12/2026) : allumés quand un serveur plus
            // ancien ne les sert pas, comme le gabarit les dessinait.
            photoFramesEnabled: container.decodeIfPresent(Bool.self, forKey: .photoFramesEnabled) ?? true,
            decorationQuota: container.decode(Int.self, forKey: .decorationQuota),
            fontTitle: container.decode(String.self, forKey: .fontTitle),
            fontDisplay: container.decode(String.self, forKey: .fontDisplay),
            fontHand: container.decode(String.self, forKey: .fontHand),
            fontFacts: container.decode(String.self, forKey: .fontFacts),
            quizEnabled: container.decode(Bool.self, forKey: .quizEnabled),
            freeZonesEnabled: container.decode(Bool.self, forKey: .freeZonesEnabled),
            crosswordEnabled: container.decode(Bool.self, forKey: .crosswordEnabled),
            hasConfiguredCovers: container.decode(Bool.self, forKey: .hasConfiguredCovers)
        )
    }
}

/// Ce qu'une personnalisation modifiée envoie au serveur.
///
/// Un réglage à la fois, comme ``TripSettingsEdit`` et pour la même raison :
/// l'écran ne renvoie que ce qu'on a touché, ce qui évite d'écraser ce qu'un
/// co-voyageur aurait changé entre-temps. Seul ``fontCombo(_:rulesEnabled:)``
/// porte plusieurs colonnes — les quatre polices et les pointillés.
public enum BookCustomisationEdit: Sendable, Hashable {
    case photoTextRatio(Int)
    case targetPageCount(Int)
    case funFacts(Bool)
    case rules(Bool)
    /// Les contours des photos, l'interrupteur d'« Extras ».
    case photoFrames(Bool)
    case decorationQuota(Int)
    /// La typographie des **titres** du carnet, qui vit dans `fontDisplay` :
    /// c'est le token `--mb-font-display` du gabarit. Voir la table de
    /// `MemoBook Generator/templates/travel-journal/LAYOUT_KB.md`, et ``BookFontRole`` pour le
    /// croisement des noms.
    case fontDisplay(String)
    /// Celle des **sous-titres** — `fontTitle`, token `--mb-font-title`.
    case fontTitle(String)
    /// Celle des **textes** — `fontHand`, la manuscrite du récit.
    case fontHand(String)
    /// Celle des **fun facts** — `fontFacts`.
    case fontFacts(String)
    /// **Les quatre d'un coup**, parce qu'on ne les choisit plus séparément.
    ///
    /// Un seul aller-retour et non quatre : un assortiment est une décision, et
    /// quatre `PATCH` successifs laisseraient le carnet dans trois états
    /// intermédiaires qui n'ont jamais été choisis — dont un, si le réseau
    /// coupe au milieu, resterait. Les quatre colonnes voyagent déjà ensemble
    /// dans le corps de la requête, il n'y avait qu'à les y mettre.
    ///
    /// **Et les pointillés avec** (02/10/2026) : un assortiment décide aussi
    /// d'eux — voir ``BookRulesLock``. Les envoyer à part laisserait le serveur,
    /// le temps d'un aller-retour ou pour de bon si le second échoue, avec un
    /// *Manuscrit* aux pointillés allumés que l'écran ne montre pas.
    case fontCombo(BookFontCombo, rulesEnabled: Bool)
    case quiz(Bool)
    case freeZones(Bool)
    case crossword(Bool)
}

// MARK: - Les typographies proposées

/// Une police proposée par une feuille de typographie.
///
/// Un **nom de famille**, celui que `memos.font*` porte et que le gabarit
/// d'impression résout (`MemoBook Generator/templates/travel-journal/`) ; un **libellé**, celui
/// que la maquette écrit — « Playfair » pour Playfair Display — ; et une
/// phrase. L'app ne fait que montrer le libellé et renvoyer le nom.
public struct BookFontOption: Sendable, Hashable, Identifiable {
    public let name: String
    public let label: String
    public let detail: String
    /// Le nom de la police **dessiné dans sa police**, quand Clara l'a fourni
    /// en vectoriel (`assets/logos/<Nom>.svg` → `Wordmark<Nom>`). `nil` :
    /// l'écran écrit le libellé en General Sans.
    public let wordmark: String?

    public var id: String { name }

    public init(name: String, label: String? = nil, detail: String, wordmark: String? = nil) {
        self.name = name
        self.label = label ?? name
        self.detail = detail
        self.wordmark = wordmark
    }

    /// Cette option est-elle celle qu'un carnet porte ? Le nom entier d'abord ;
    /// le libellé aussi, parce que la base a longtemps reçu « Playfair » là où
    /// le gabarit dit « Playfair Display ».
    public func matches(_ stored: String) -> Bool {
        stored == name || stored == label
    }

    /// Deux noms désignent-ils la même famille ? Le nom entier, ou le libellé :
    /// la base a longtemps reçu « Playfair » là où le gabarit dit « Playfair
    /// Display », et les deux doivent se reconnaître.
    public static func matching(_ one: String, _ other: String) -> Bool {
        guard one != other else { return true }
        guard let known = catalogue.first(where: { $0.matches(one) }) else { return false }
        return known.matches(other)
    }

    // Les cinq familles que le carnet sait porter.
    //
    // **Quatre d'entre elles se dessinent dans leur propre police**, par un
    // vectoriel du nom (Hugo, 17/09/2026, T118) : on n'embarque pas une
    // famille pour un bout de ligne. Alegreya a reçu le sien le 22/09/2026 ;
    // Montserrat s'écrit encore en General Sans, mais aucun assortiment ne la
    // propose plus.
    public static let playfair = BookFontOption(
        name: "Playfair Display",
        label: "Playfair",
        detail: "L’élégante, celle des titres",
        wordmark: "WordmarkPlayfair"
    )
    public static let alegreya = BookFontOption(
        name: "Alegreya", detail: "La serif chaleureuse du récit", wordmark: "WordmarkAlegreya"
    )
    public static let montserrat = BookFontOption(name: "Montserrat", detail: "La géométrique, nette et moderne")
    public static let hansley = BookFontOption(
        name: "Hansley", detail: "La manuscrite des titres", wordmark: "WordmarkHansley"
    )
    public static let gloria = BookFontOption(
        name: "Gloria Hallelujah",
        label: "Hallelujah",
        detail: "L’écriture à la main du récit",
        wordmark: "WordmarkGloriaHallelujah"
    )

    /// Le catalogue entier, pour résoudre un nom stocké en libellé.
    public static let catalogue: [BookFontOption] = [playfair, alegreya, montserrat, hansley, gloria]
}

/// Les quatre typographies du carnet, dans l'ordre de l'écran.
///
/// **On n'en choisit plus une par une** (Hugo, 16/09/2026) : l'écran ne propose
/// que des ``BookFontCombo``, trois assortiments dont on sait qu'ils tiennent
/// ensemble. Ce type reste, parce qu'il porte ce qu'un combo ne dit pas —
/// quelle colonne chaque rôle écrit, quelle édition il envoie, et sous quel nom
/// il se lit. C'est lui qui traduit un combo en quatre valeurs.
///
/// ⚠️ **Le croisement des noms est volontaire.** « Typographie des titres »
/// écrit `fontDisplay` — le token `--mb-font-display` du gabarit —, et « des
/// sous-titres » écrit `fontTitle` (`--mb-font-title`). Voir la table de
/// `MemoBook Generator/templates/travel-journal/LAYOUT_KB.md`.
public enum BookFontRole: String, Sendable, Hashable, CaseIterable, Identifiable {
    case titles
    case subtitles
    case texts
    case funFacts

    public var id: String { rawValue }

    /// La colonne du carnet que ce rôle lit et écrit.
    public var keyPath: WritableKeyPath<BookCustomisation, String> {
        switch self {
        case .titles: \.fontDisplay
        case .subtitles: \.fontTitle
        case .texts: \.fontHand
        case .funFacts: \.fontFacts
        }
    }

    /// L'édition qui porte ce nom au serveur.
    public func edit(_ name: String) -> BookCustomisationEdit {
        switch self {
        case .titles: .fontDisplay(name)
        case .subtitles: .fontTitle(name)
        case .texts: .fontHand(name)
        case .funFacts: .fontFacts(name)
        }
    }

    /// Ce que ce rôle habille, tel que la feuille des combos l'écrit en face du
    /// nom de la police. C'est **la** chose qu'un assortiment doit rendre
    /// évidente : on choisit une ligne, et on doit voir ce qu'elle décide.
    public var label: String {
        switch self {
        case .titles: "Titres"
        case .subtitles: "Sous-titres"
        case .texts: "Textes"
        case .funFacts: "Fun facts & autres"
        }
    }

    /// Le nom de la police que ce rôle porte dans ce carnet, écrit comme la
    /// marque l'écrit — « Playfair » là où le gabarit dit « Playfair Display ».
    /// Une famille inconnue s'affiche telle quelle : une valeur posée par un
    /// autre client ne doit pas disparaître de l'écran.
    public func fontLabel(in customisation: BookCustomisation) -> String {
        BookFontOption.catalogue
            .first { $0.matches(customisation[keyPath: keyPath]) }?
            .label ?? customisation[keyPath: keyPath]
    }
}

// MARK: - Les trois assortiments

/// Un assortiment de quatre typographies qui vont ensemble.
///
/// **On ne choisit plus police par police** (Hugo, 16/09/2026). L'écran posait
/// quatre lignes — titres, sous-titres, textes, fun facts — et laissait
/// composer librement : trois familles au choix sur chacune, soit des dizaines
/// de combinaisons dont la plupart sont laides. Un carnet imprimé ne se
/// rattrape pas, et personne ne veut découvrir à la livraison qu'il a marié une
/// géométrique et une manuscrite.
///
/// Quatre assortiments, donc, chacun cohérent de bout en bout, et l'écran dit
/// **ce que chaque police habille** : c'est la seule façon de choisir en
/// connaissance de cause sans avoir à connaître la typographie.
///
/// ⚠️ **Deux des cinq familles ne sont pas encore dans le gabarit.** `fonts.css`
/// n'inline que Playfair Display et Gloria Hallelujah ; Hansley est versionné
/// sans être inliné, Alegreya et Montserrat ne sont pas là du tout — voir
/// `MemoBook Generator/templates/travel-journal/LAYOUT_KB.md` § Polices. Rien n'échoue : la page
/// retombe sur une police système. C'était déjà vrai des quatre lignes que ces
/// combos remplacent ; ce n'est donc pas une régression, c'est une dette
/// nommée.
public struct BookFontCombo: Sendable, Hashable, Identifiable {
    public let id: String
    /// Le nom de l'assortiment — ce qu'on retient. « Carnet de voyage ».
    public let name: String
    /// Ce qu'il donne au carnet, en une phrase.
    public let detail: String

    /// Les quatre familles, **par rôle**. Une table et non quatre champs : c'est
    /// elle qui se parcourt pour écrire les quatre colonnes comme pour dessiner
    /// les quatre lignes de la feuille, sans que personne ait à réénumérer les
    /// rôles.
    public let fonts: [BookFontRole: String]

    public init(id: String, name: String, detail: String, fonts: [BookFontRole: String]) {
        self.id = id
        self.name = name
        self.detail = detail
        self.fonts = fonts
    }

    /// La police de ce rôle dans cet assortiment, sous son nom de famille — ce
    /// que la base stocke et que le gabarit résout.
    public func font(_ role: BookFontRole) -> String {
        fonts[role] ?? BookFontCombo.travelJournal.fonts[role] ?? "Playfair Display"
    }

    /// Le même, sous le nom qu'on écrit : « Playfair » et non « Playfair Display ».
    public func fontLabel(_ role: BookFontRole) -> String {
        let name = font(role)
        return BookFontOption.catalogue.first { $0.matches(name) }?.label ?? name
    }

    /// Le vectoriel du nom de la police de ce rôle, s'il existe.
    public func fontWordmark(_ role: BookFontRole) -> String? {
        BookFontOption.catalogue.first { $0.matches(font(role)) }?.wordmark
    }

    /// Ce carnet porte-t-il cet assortiment ? **Les quatre rôles, ou aucun** :
    /// un carnet composé à la main avant cette feuille peut très bien avoir
    /// trois polices sur quatre en commun avec un combo, et le cocher serait
    /// mentir sur ce qui s'imprimera.
    public func matches(_ customisation: BookCustomisation) -> Bool {
        BookFontRole.allCases.allSatisfy { role in
            BookFontOption.matching(font(role), customisation[keyPath: role.keyPath])
        }
    }

    /// L'assortiment se choisit-il aujourd'hui ?
    ///
    /// **La V1 n'imprime que « Carnet de voyage »** (Hugo, 09/10/2026) : les
    /// deux autres restent sur la feuille, pâlis et marqués « À venir », et ne
    /// se touchent pas. Le modèle sait toujours les poser — un carnet déjà
    /// réglé dessus garde ses polices, et le jour où le gabarit les imprime,
    /// il suffit de rouvrir ici.
    public var isAvailable: Bool { id == BookFontCombo.travelJournal.id }

    // MARK: Les trois

    /// Le défaut, et celui que portent déjà les carnets existants : Playfair,
    /// Hansley, Gloria Hallelujah, Playfair. C'est **exactement** le jeu que la
    /// base pose par défaut (voir `BookCustomisation.init`), ce qui fait qu'un
    /// carnet d'avant cette feuille s'y reconnaît sans rien changer.
    public static let travelJournal = BookFontCombo(
        id: "travel-journal",
        name: "Carnet de voyage",
        // La phrase de la V3 (`3595:24014`), sa coquille corrigée : « La
        // recommandations » y est au pluriel (Hugo, 06/10/2026, T199).
        detail: "La recommandation de nos équipes",
        fonts: [
            .titles: "Playfair Display",
            .subtitles: "Hansley",
            .texts: "Gloria Hallelujah",
            .funFacts: "Playfair Display",
        ]
    )

    /// **Playfair seule**, sur les quatre rôles : un vrai livre, celui qu'on
    /// range dans une bibliothèque. C'est ce que la V3 propose (`3595:24024`),
    /// et c'est tranché le 01/10/2026 — l'app y mariait Alegreya au récit.
    ///
    /// Un carnet réglé sur l'ancien assortiment garde ses polices et se lit
    /// « Personnalisé », comme ceux de « Moderne ».
    public static let editorial = BookFontCombo(
        id: "editorial",
        name: "Éditorial",
        detail: "La plus classique",
        fonts: [
            .titles: "Playfair Display",
            .subtitles: "Playfair Display",
            .texts: "Playfair Display",
            .funFacts: "Playfair Display",
        ]
    )

    /// Tout à la main : le carnet qu'on aurait écrit soi-même.
    public static let handwritten = BookFontCombo(
        id: "handwritten",
        name: "Manuscrit",
        detail: "Pour des livres plus fun",
        fonts: [
            .titles: "Hansley",
            .subtitles: "Hansley",
            .texts: "Gloria Hallelujah",
            .funFacts: "Gloria Hallelujah",
        ]
    )

    /// Les trois, dans l'ordre de la feuille — le défaut en tête.
    ///
    /// Il y en avait quatre : « Moderne » (titres Montserrat, récit Alegreya)
    /// est retiré le 18/09/2026 (Hugo). Un carnet réglé dessus reste tel quel —
    /// ses quatre polices sont en base, le gabarit les résout — et la feuille
    /// l'écrit « Personnalisé », comme tout carnet composé hors de ces trois.
    /// Dans l'ordre de la V3 : le défaut, le manuscrit, le classique.
    public static let all: [BookFontCombo] = [travelJournal, handwritten, editorial]

    /// L'assortiment d'un carnet, ou `nil` s'il n'en porte aucun.
    ///
    /// `nil` est un état réel et non un défaut manquant : un carnet composé
    /// police par police avant cette feuille, ou par un autre client, peut
    /// n'entrer dans aucune des trois cases. L'écran l'écrit alors
    /// « Personnalisé » plutôt que de cocher de force.
    public static func matching(_ customisation: BookCustomisation) -> BookFontCombo? {
        all.first { $0.matches(customisation) }
    }
}

// MARK: - Le nombre de pages

/// Le niveau de détail du carnet, tel que la feuille « Nombre de page » le
/// propose.
///
/// **Les nombres ne sont pas écrits dans l'app.** La maquette annonce 30 / 60 /
/// 90 en précisant « Estimations pour un voyage de 2 mois » : ce sont des
/// projections, pas des valeurs. Elles se recalculent donc sur la durée du
/// voyage qu'on regarde — c'est la note « Logique » du nœud (`3443:10070`).
public enum BookPageTarget: String, Sendable, Hashable, CaseIterable, Identifiable {
    case compact
    case standard
    case detailed
    /// Le voyageur pose lui-même son nombre de pages.
    case custom

    public var id: String { rawValue }

    /// Le nom du palier, sans son nombre — celui-ci dépend du voyage.
    public var title: String {
        switch self {
        case .compact: "Compact"
        case .standard: "Par défaut"
        case .detailed: "Détaillé"
        case .custom: "Personnalisé"
        }
    }

    public var detail: String {
        switch self {
        case .compact: "Très condensé, peut impliquer des pertes de détails"
        case .standard: "Parfait pour une aventure comme la tienne"
        case .detailed: "Les moindres détails de tes récits seront conservés"
        // Au tutoiement (R9) : la maquette vouvoie ici, seule de la feuille.
        case .custom: "Définis un nombre de pages cible"
        }
    }

    /// « Compact (≈ 30 pages) » — le titre, et sa projection pour ce voyage-ci.
    public func label(forTripDays days: Int?, ratio: Int = 50, maxPages: Int = PrintPricing.closedGridMaxPages) -> String {
        guard let pages = pageCount(forTripDays: days, ratio: ratio, maxPages: maxPages) else { return title }
        return "\(title) (≈ \(pages) pages)"
    }

    /// Combien de pages ce palier vise pour un voyage de `days` jours, au
    /// ratio photo / texte `ratio`.
    ///
    /// Une page par jour au palier « Par défaut » à 50 %, **pondérée par le
    /// ratio** (Hugo, 18/10/2026 — ``ratioFactor(_:)``), arrondie à la
    /// dizaine. Les deux autres paliers en sont les **deux tiers et les
    /// quatre tiers** (Hugo, 15/10/2026). Sans date de fin, 40 / 60 / 80 à
    /// 50 %. `nil` pour ``BookPageTarget/custom``, qui ne projette rien —
    /// c'est le voyageur qui pose le nombre.
    ///
    /// ⚠️ **Le plafond est celui de la grille tarifaire** (Hugo, 16/11/2026),
    /// servi par ``PrintPricing/maxPages``. Il était figé à 180, au nom de la
    /// reliure — c'était faux : l'imprimeur n'a pas de limite de pages, et la
    /// grille va jusqu'à 300. La contrainte n'est pas physique, elle est
    /// commerciale : **on ne propose pas une cible dont on ne sait pas
    /// annoncer le prix.**
    ///
    /// Les **trois** paliers sont bornés, et pas le seul « Par défaut » : un
    /// « Détaillé » à 4/3 d'un palier déjà haut dépassait la grille, et
    /// l'écran affichait une cible sans prix.
    ///
    /// Le serveur fait le même calcul (`backend/src/services/pageTarget.ts`) :
    /// c'est lui qui lit la densité du récit dans la cible.
    public func pageCount(forTripDays days: Int?, ratio: Int = 50, maxPages: Int = PrintPricing.closedGridMaxPages) -> Int? {
        guard self != .custom else { return nil }
        let standard = Self.standardPageCount(forTripDays: days, ratio: ratio, maxPages: maxPages)
        let borne = { min($0, maxPages) }
        return switch self {
        case .compact: borne(Self.roundedToTen(Double(standard) * 2 / 3))
        case .standard: standard
        case .detailed: borne(Self.roundedToTen(Double(standard) * 4 / 3))
        case .custom: nil
        }
    }

    /// Le palier auquel un nombre de pages correspond, ou ``custom`` s'il ne
    /// tombe sur aucun.
    public static func matching(
        pageCount: Int,
        tripDays: Int?,
        ratio: Int = 50,
        maxPages: Int = PrintPricing.closedGridMaxPages
    ) -> BookPageTarget {
        [.compact, .standard, .detailed]
            .first { $0.pageCount(forTripDays: tripDays, ratio: ratio, maxPages: maxPages) == pageCount } ?? .custom
    }

    /// **Les paliers suivent aussi le ratio** (Hugo, 18/10/2026) : un carnet
    /// plus écrit vise moins de pages, un carnet plus photographique
    /// davantage — c'est ce qu'il peut réellement atteindre. Recopie de
    /// `RATIO_PAGE_FACTOR` (`backend/src/services/pageTarget.ts`).
    public static func ratioFactor(_ ratio: Int) -> Double {
        switch ratio {
        case ..<13: 0.7
        case ..<38: 0.85
        case ..<63: 1
        case ..<88: 1.15
        default: 1.3
        }
    }

    /// Un carnet de moins de 30 pages ne vaut pas une reliure ; le plafond,
    /// lui, est celui de la grille tarifaire (``pageCount(forTripDays:ratio:maxPages:)``).
    /// Sans durée connue, 60 pages à 50 %.
    private static func standardPageCount(forTripDays days: Int?, ratio: Int, maxPages: Int) -> Int {
        let factor = ratioFactor(ratio)
        guard let days, days > 0 else { return min(roundedToTen(60 * factor), maxPages) }
        return min(max(roundedToTen(Double(days) * factor), 30), maxPages)
    }

    private static func roundedToTen(_ value: Double) -> Int {
        Int((value / 10).rounded()) * 10
    }
}

// MARK: - Changer le nombre de pages cible

/// Combien de fois le nombre de pages cible peut encore changer — le bloc
/// `pageTarget` de `GET /v1/trips/:id/settings`.
///
/// **Deux changements par voyage** (Hugo, 15/10/2026) : chacun peut faire
/// réécrire tout le carnet par l'IA, ce qui coûte. Un changement ne compte
/// qu'une fois une étape écrite (``changesCount``) : avant, il n'y a rien à
/// homogénéiser, et régler sa cible le premier soir n'en est pas un.
///
/// Décodage tolérant, et défaut **libre** : une API déployée avant cette règle
/// ne la sert pas, et l'app ne doit alors ni compter ni bloquer — c'est le
/// serveur qui décide, et il ne décide encore rien.
public struct PageTargetAllowance: Codable, Sendable, Hashable {
    /// Ce qui reste, de 0 à ``changeLimit``.
    public var changesLeft: Int
    /// Combien de changements un voyage a en tout — 2.
    public var changeLimit: Int
    /// Une étape au moins est écrite : un changement compte, et l'app
    /// demande confirmation avant de le faire.
    public var changesCount: Bool
    /// Le dernier changement ouvre encore le droit de réécrire les étapes
    /// déjà écrites à la nouvelle cible — `POST /v1/trips/:id/page-target/rewrite`.
    public var rewriteAvailable: Bool
    /// **Ce que le carnet peut atteindre**, pour chacun des cinq ratios
    /// (Hugo, 18/10/2026) — `reachableByRatio`. Vide d'un serveur plus
    /// ancien : l'app ne juge alors aucune cible.
    public var reachableByRatio: [Int: PageRange]

    public init(
        changesLeft: Int = 2,
        changeLimit: Int = 2,
        changesCount: Bool = false,
        rewriteAvailable: Bool = false,
        reachableByRatio: [Int: PageRange] = [:]
    ) {
        self.changesLeft = changesLeft
        self.changeLimit = changeLimit
        self.changesCount = changesCount
        self.rewriteAvailable = rewriteAvailable
        self.reachableByRatio = reachableByRatio
    }

    /// Ce qu'on lit quand le serveur ne dit rien : rien n'est compté.
    public static let unrestricted = PageTargetAllowance()

    public init(from decoder: any Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        changesLeft = try container.decodeIfPresent(Int.self, forKey: .changesLeft) ?? 2
        changeLimit = try container.decodeIfPresent(Int.self, forKey: .changeLimit) ?? 2
        changesCount = try container.decodeIfPresent(Bool.self, forKey: .changesCount) ?? false
        rewriteAvailable = try container.decodeIfPresent(Bool.self, forKey: .rewriteAvailable) ?? false
        // Un objet JSON a des clés textuelles : « 0 » à « 100 ».
        let byKey = (try? container.decodeIfPresent([String: PageRange].self, forKey: .reachableByRatio)) ?? nil
        reachableByRatio = Dictionary(
            uniqueKeysWithValues: (byKey ?? [:]).compactMap { key, range in Int(key).map { ($0, range) } }
        )
    }

    private enum CodingKeys: String, CodingKey {
        case changesLeft, changeLimit, changesCount, rewriteAvailable, reachableByRatio
    }

    public func encode(to encoder: any Encoder) throws {
        var container = encoder.container(keyedBy: CodingKeys.self)
        try container.encode(changesLeft, forKey: .changesLeft)
        try container.encode(changeLimit, forKey: .changeLimit)
        try container.encode(changesCount, forKey: .changesCount)
        try container.encode(rewriteAvailable, forKey: .rewriteAvailable)
        try container.encode(
            Dictionary(uniqueKeysWithValues: reachableByRatio.map { (String($0.key), $0.value) }),
            forKey: .reachableByRatio
        )
    }

    /// **La cible est-elle atteignable ?** `nil` quand oui — ou quand le
    /// serveur ne dit pas ce que le carnet peut atteindre. Sinon, ce que la
    /// feuille ``PageTargetReach`` dit : la fourchette d'aujourd'hui, la cible
    /// atteignable la plus proche, et le ratio qui ouvrirait la cible voulue.
    /// Le carnet final tient à ± 5 pages de sa cible
    /// (`PAGE_TARGET_TOLERANCE`) : une cible à 5 pages de la fourchette passe.
    public func reach(of target: Int, ratio: Int, maxPages: Int = PrintPricing.closedGridMaxPages) -> PageTargetReach? {
        guard let range = reachableByRatio[ratio] else { return nil }
        let tolerance = 5
        guard target < range.min - tolerance || target > range.max + tolerance else { return nil }
        let isTooLong = target > range.max
        // La cible atteignable la plus proche, dans les bornes de la feuille.
        // Le plafond est celui de la grille, comme les paliers : un 180 figé
        // proposait de « revenir » à 180 un carnet qu'on sait relier plus
        // épais (Hugo, 16/11/2026).
        let rounded = Int((Double(isTooLong ? range.max : range.min) / 10).rounded()) * 10
        let closest = min(max(rounded, 30), maxPages)
        let opening = isTooLong
            ? reachableByRatio.keys.sorted().first { $0 > ratio && (reachableByRatio[$0]?.max ?? 0) + tolerance >= target }
            : nil
        return PageTargetReach(target: target, ratio: ratio, range: range, closestTarget: closest, ratioThatReaches: opening)
    }

    /// Les deux changements sont faits, et ils comptaient : la cible ne
    /// bouge plus. Les paliers pâlissent, et l'appui dit pourquoi.
    public var isExhausted: Bool { changesCount && changesLeft <= 0 }
}

/// Une fourchette de pages : ce que le carnet peut atteindre.
public struct PageRange: Codable, Sendable, Hashable {
    public var min: Int
    public var max: Int

    public init(min: Int, max: Int) {
        self.min = min
        self.max = max
    }
}

/// **Une cible personnalisée hors d'atteinte** (Hugo, 18/10/2026) : ce que la
/// feuille dit au voyageur — ce que le carnet peut faire avec ses réglages, et
/// comment aller chercher la cible qu'il veut.
public struct PageTargetReach: Sendable, Hashable, Identifiable {
    public var target: Int
    public var ratio: Int
    public var range: PageRange
    /// La cible atteignable la plus proche, à la dizaine.
    public var closestTarget: Int
    /// Le plus petit ratio au-dessus de l'actuel qui ouvrirait la cible ;
    /// `nil` quand aucun ne suffit, ou quand la cible est trop courte.
    public var ratioThatReaches: Int?

    public var id: String { "\(target)-\(ratio)" }
    /// Trop longue — sinon trop courte : le récit seul dépasse déjà la cible.
    public var isTooLong: Bool { target > range.max }
}

/// Où en est le voyage quand la cible change — c'est ce qui décide de
/// proposer, ou non, de réécrire les étapes déjà écrites.
///
/// Au début ou au milieu, la suite du carnet pèse plus que ce qui est écrit :
/// on change la cible des prochaines étapes et on ne touche à rien. Vers la
/// fin, presque tout est déjà écrit à l'ancienne densité — le carnet serait
/// coupé en deux —, et l'app propose d'étoffer ou de condenser ce qui l'est.
public enum PageTargetTripStage: Sendable, Hashable {
    case beginningOrMiddle
    case end

    /// La part du voyage écoulée à partir de laquelle on est « vers la fin » :
    /// les deux tiers. Au-delà, il reste trop peu d'étapes à venir pour que
    /// le carnet devienne homogène tout seul.
    public static let endThreshold = 2.0 / 3.0

    /// Le stade d'après les dates, ou `nil` quand il faut le demander — sans
    /// date de fin, on ne sait pas quelle part du voyage est passée.
    ///
    /// Le voyage dure ses jours bornes comprises, comme ailleurs dans l'app ;
    /// sont écoulés les jours **entiers** avant aujourd'hui — celui qu'on vit
    /// n'est pas encore raconté. Un voyage terminé est à la fin.
    public static func from(
        startDate: Date?,
        endDate: Date?,
        today: Date = .now,
        calendar: Calendar = .current
    ) -> PageTargetTripStage? {
        guard let endDate else { return nil }
        let todayStart = calendar.startOfDay(for: today)
        let end = calendar.startOfDay(for: endDate)
        if todayStart > end { return .end }
        guard let startDate else { return nil }
        let start = calendar.startOfDay(for: startDate)
        if todayStart < start { return .beginningOrMiddle }
        let total = (calendar.dateComponents([.day], from: start, to: end).day ?? 0) + 1
        let elapsed = calendar.dateComponents([.day], from: start, to: todayStart).day ?? 0
        return Double(elapsed) / Double(max(total, 1)) >= endThreshold ? .end : .beginningOrMiddle
    }
}
