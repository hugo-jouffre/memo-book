import SwiftUI

/// Le bouton de l'app, repris du composant versionné du design system Figma
/// (frame « Button », node `1296:10750`).
///
/// Les quatre axes du composant Figma se retrouvent tels quels :
///
/// | Figma           | Ici                                      |
/// |-----------------|------------------------------------------|
/// | `Style`         | ``BrandButton/Style``                    |
/// | `Small`         | ``BrandButton/Size``                     |
/// | `Alternate`     | `alternate` — posé sur un fond sombre    |
/// | `Icon position` | `icon` + `iconPlacement`, ou titre `nil` |
///
/// ```swift
/// BrandButton("Découvre MemoBook", icon: Image(brand: "IconArrowRight"), fillsWidth: true) {
///     // …
/// }
/// ```
public struct BrandButton: View {
    /// Les quatre styles du design system, du plus au moins appuyé.
    public enum Style {
        /// Aplat vert. Une seule action primaire par écran.
        case primary
        /// Contour vert sur fond blanc.
        case secondary
        /// Ni fond ni contour, mais garde les marges d'un bouton.
        case tertiary
        /// Aplat crème sans contour : les actions posées **dans** une carte
        /// blanche, où un contour vert ferait concurrence au CTA de l'écran.
        case soft
        /// Pavé blanc sans contour, qui tient par son ombre.
        ///
        /// C'est le bouton de la barre d'envoi du chat qui n'appelle à rien —
        /// « passer au clavier », posé entre l'appareil photo et le micro, qui
        /// portent eux le contour vert de ``secondary``. Sans contour parce
        /// qu'il ne réclame pas l'attention, et blanc pour se détacher du crème
        /// sans se cercler : c'est l'ombre (``MemoBookShadow/raised``) qui le
        /// pose au-dessus de la page.
        case raised
        /// Aplat lime cerclé de vert. **La seule exception** à la règle qui
        /// réserve l'accent aux petites surfaces : c'est le bouton de
        /// l'abonnement, et il n'y en a qu'un par écran. Le lime dit « ce n'est
        /// pas l'action ordinaire de l'écran, c'est celle qui débloque » — le
        /// vert plein, lui, reste au CTA du parcours normal.
        case accent
        /// Aplat bleu de la marque, libellé à l'encre. L'action qui fait
        /// simplement **avancer** — « Continuer », d'un écran de paywall au
        /// suivant : elle ne vend rien, elle tourne la page.
        case blue
        /// Texte rouge, sans fond ni contour, mais aux marges d'un bouton :
        /// l'action qui défait quelque chose — « Résilier mon abonnement »,
        /// « Confirmer ma résiliation ». Ce n'est pas un ``link`` : elle occupe
        /// toute la largeur et se pose sous le bouton qu'elle contredit.
        case destructive
        /// Texte seul, sans marges : à poser dans une phrase ou une barre.
        case link
    }

    public enum Size {
        case regular
        /// Le libellé de 16 de la maquette (``MemoBookFont/buttonSmall``), et
        /// **48 pt de haut** — les deux boutons de la carte de solde de la
        /// cagnotte (T70). Ni le pavé de 50 d'un CTA, ni les 44 d'un bouton de
        /// coin.
        case medium
        case small
    }

    public enum IconPlacement {
        case leading
        case trailing
    }

    private let title: String?
    private let icon: Image?
    private let iconPlacement: IconPlacement
    private let style: Style
    private let size: Size
    private let isRound: Bool
    private let roundSide: CGFloat?
    private let alternate: Bool
    private let isLoading: Bool
    private let waitingTitle: String?
    private let isSubdued: Bool
    private let tint: Color?
    private let fillsWidth: Bool
    private let action: () -> Void

    /// - Parameters:
    ///   - title: `nil` donne la variante « Icon only » du design system.
    ///   - icon: teintée par la couleur du bouton, quelles que soient les
    ///     couleurs du fichier source.
    ///   - isRound: la variante ronde, pour un bouton sans libellé. Le rayon
    ///     devient un demi-cercle et les marges s'égalisent.
    ///   - roundSide: le **diamètre** imposé à un bouton rond, quand l'écran a
    ///     une autre hauteur à suivre que la sienne — le micro de la barre du
    ///     chat, qui doit faire exactement la hauteur du champ d'à côté
    ///     (Hugo, 03/11/2026). `nil` le laisse se dimensionner tout seul.
    ///   - alternate: à activer quand le bouton est posé sur un fond sombre.
    ///   - isLoading: la roue prend la place de l'icône, et le bouton ne répond
    ///     plus. **Au bout de quatre secondes, le libellé dit qu'on attend**
    ///     (``LongWait``, T331) : aucun bouton n'a à s'en occuper.
    ///   - waitingTitle: ce libellé-là, quand l'écran sait ce qu'on attend —
    ///     « On attend l'App Store… ». `nil` donne « Encore un instant… ».
    ///   - isSubdued: pour un lien qui n'appelle à rien — « Besoin d'aide ? »
    ///     en bas d'un écran. Il prend alors la taille et le gris du texte
    ///     secondaire au lieu de la typographie des boutons. N'a de sens qu'avec
    ///     ``Style/link`` : partout ailleurs, un bouton qui n'attire pas l'œil
    ///     est un bouton raté.
    ///   - tint: la teinte d'un ``Style/link``, libellé et icône ensemble,
    ///     quand le lien n'est pas posé dans une phrase mais **dans une
    ///     carte** qui a sa propre couleur d'action — « Être informé par
    ///     whatsapp », au vert de la carte de livraison. Ignorée par les
    ///     autres styles : ailleurs, c'est le style qui décide de la couleur,
    ///     et un bouton teinté à la main serait un style de plus.
    ///   - fillsWidth: pour les appels à l'action pleine largeur en bas d'écran.
    public init(
        _ title: String? = nil,
        icon: Image? = nil,
        iconPlacement: IconPlacement = .leading,
        style: Style = .primary,
        size: Size = .regular,
        isRound: Bool = false,
        roundSide: CGFloat? = nil,
        alternate: Bool = false,
        isLoading: Bool = false,
        waitingTitle: String? = nil,
        isSubdued: Bool = false,
        tint: Color? = nil,
        fillsWidth: Bool = false,
        action: @escaping () -> Void
    ) {
        self.title = title
        self.icon = icon
        self.iconPlacement = iconPlacement
        self.style = style
        self.size = size
        self.isRound = isRound
        self.roundSide = roundSide
        self.alternate = alternate
        self.isLoading = isLoading
        self.waitingTitle = waitingTitle
        self.isSubdued = isSubdued
        self.tint = tint
        self.fillsWidth = fillsWidth
        self.action = action
    }

    /// Hauteur de la ligne de texte : 1,5 × 16 pt dans le design system. Elle
    /// suit le Dynamic Type pour que le libellé ne soit jamais rogné.
    @ScaledMetric(relativeTo: .body) private var lineBox: CGFloat = 24

    /// La hauteur d'appel à l'action de l'app. Le libellé et ses marges ne
    /// donnent que 48 pt ; ce plancher porte le bouton à la hauteur commune à
    /// tous les CTA, y compris ceux des fournisseurs tiers, qui ne passent pas
    /// par ce composant. Il grandit avec le Dynamic Type comme le reste.
    @ScaledMetric(relativeTo: .body) private var controlHeight = MemoBookSpacing.controlHeight
    @ScaledMetric(relativeTo: .body) private var mediumControlHeight = MemoBookSpacing.mediumControlHeight

    /// La **boîte** de l'icône dans la mise en page : la hauteur de ligne du
    /// design system, pour que le bouton garde la sienne.
    @ScaledMetric(relativeTo: .body) private var iconSide: CGFloat = 24

    /// Ce que l'icône **dessine** : plus grand que sa boîte, et qui en déborde.
    ///
    /// Les glyphes du jeu de marque n'occupent qu'une part de leur carré de
    /// 24 — voir ``MemoBookSpacing/contentIcon``. À 24 pt le micro du CTA
    /// faisait 17 pt d'encre, la flèche 14. Agrandir la boîte aurait fait
    /// grandir tous les boutons de 4 pt ; on agrandit donc le dessin, et la
    /// boîte reste ce qu'elle est.
    @ScaledMetric(relativeTo: .body) private var iconGlyphSide: CGFloat = 28

    /// Un bouton désactivé garde sa place et sa forme, mais passe au gris :
    /// c'est l'état « Continuer » tant que le formulaire est incomplet.
    @Environment(\.isEnabled) private var isEnabled

    /// Ce que dit le bouton quand l'attente dure, à la place de son libellé.
    @State private var waitingMessage: String?

    public var body: some View {
        Button(action: action) {
            content
                .frame(minHeight: lineBox)
                .padding(.horizontal, horizontalPadding)
                .padding(.vertical, verticalPadding)
                .frame(minHeight: minimumHeight)
                // **Un bouton rond est un carré, sinon c'est un ovale**
                // (Hugo, 03/11/2026). Le diamètre imposé par l'écran, ou le
                // plus grand des deux côtés : le micro de la barre du chat
                // mesurait 48 de large pour 50 de haut, la hauteur des CTA
                // (``minimumHeight``) l'étirant de deux points.
                .frame(width: roundFrame, height: roundFrame)
                .frame(maxWidth: fillsWidth ? .infinity : nil)
                .background(background)
                .overlay(border)
                .contentShape(.rect(cornerRadius: cornerRadius))
        }
        .buttonStyle(PressStyle())
        .disabled(isLoading)
        // Un bouton « small » ou « link » descend sous les 44 pt réglementaires.
        // On agrandit alors la zone tactile sans toucher au dessin.
        .frame(minWidth: MemoBookSpacing.minimumTapTarget, minHeight: MemoBookSpacing.minimumTapTarget)
        .accessibilityLabel(shownTitle ?? "")
        .longWaitMessage($waitingMessage, isWaiting: isLoading, message: waitingTitle)
    }

    /// Un bouton sans libellé n'en gagne pas un : il n'a pas la place de le
    /// montrer. VoiceOver, lui, entend l'attente dans tous les cas.
    private var shownTitle: String? {
        guard isLoading, title != nil else { return title }
        return waitingMessage ?? title
    }

    @ViewBuilder
    private var content: some View {
        HStack(spacing: gap) {
            if iconPlacement == .leading { leadingAccessory }
            if let shownTitle {
                Text(shownTitle)
                    .font(titleFont)
                    // Un appel à l'action pleine largeur a le droit de passer à
                    // la ligne — « Continuer à découvrir mon carnet » y tient
                    // sur deux lignes en taille accessible. Un bouton
                    // **d'appoint**, non : il tient sur une ligne ou il se
                    // rétrécit, mais il ne se coupe pas en deux au milieu d'un
                    // mot. Le mot de l'attente, plus long que le libellé, a
                    // toujours ce droit.
                    .lineLimit(fillsWidth && size == .regular || shownTitle != title ? nil : 1)
                    // Plutôt rétrécir d'un cheveu que rogner : sur un iPhone SE,
                    // deux boutons d'appoint côte à côte gagnent les deux ou
                    // trois points qui leur manquaient.
                    .minimumScaleFactor(size == .regular ? 1 : 0.85)
                    // Un libellé qui passe à la ligne se **centre**, comme le
                    // bouton entier : aligné à gauche, « Continuer à découvrir
                    // mon carnet » sur deux lignes se lisait comme un
                    // paragraphe collé au bord (Hugo, 14/09/2026, mot des
                    // fondateurs).
                    .multilineTextAlignment(.center)
            }
            if iconPlacement == .trailing { leadingAccessory }
        }
        .foregroundStyle(foreground)
    }

    @ViewBuilder
    private var leadingAccessory: some View {
        if isLoading {
            ProgressView()
                .controlSize(.small)
                .tint(foreground)
                .frame(width: iconSide, height: iconSide)
        } else if let icon {
            icon
                .resizable()
                // Les icônes du design system sont dessinées dans une couleur
                // figée ; c'est le bouton qui décide de leur teinte.
                .renderingMode(.template)
                .scaledToFit()
                .frame(width: iconGlyphSide, height: iconGlyphSide)
                // La boîte de mise en page, plus petite que le dessin : c'est
                // elle que la rangée mesure. Le dessin déborde dessus sans la
                // pousser.
                .frame(width: iconSide, height: iconSide)
        }
    }

    // MARK: - Métriques

    /// Le corps du libellé.
    ///
    /// Trois cas, et chacun a sa raison : un lien effacé prend la taille du
    /// texte secondaire (``MemoBookFont/label``), un bouton d'appoint celle du
    /// design system (``MemoBookFont/buttonSmall``, 16), et un appel à l'action
    /// pleine taille le 18 imposé par le bouton d'Apple (``MemoBookFont/button``).
    private var titleFont: Font {
        if isSubdued { return MemoBookFont.label }
        return size == .regular ? MemoBookFont.button : MemoBookFont.buttonSmall
    }

    private var isIconOnly: Bool { title == nil }

    /// Les styles qui posent un aplat plein. Désactivés, ils gardent leur pavé
    /// et passent au gris ; les autres n'ont qu'un texte à éteindre.
    private var isFilled: Bool { style == .primary || style == .accent }

    /// `RoundedRectangle` ramène tout seul un rayon trop grand à la moitié du
    /// plus petit côté : un carré devient un rond, sans changer de forme. Un
    /// grand nombre fini, pas `.infinity`, qui donnerait des NaN au tracé.
    private var cornerRadius: CGFloat {
        if isRound { return 9999 }
        return style == .link ? 0 : MemoBookSpacing.controlCornerRadius
    }

    private var gap: CGFloat { style == .link ? 8 : 12 }

    private var horizontalPadding: CGFloat {
        // Un bouton rond n'a qu'une marge, la même partout : c'est elle qui
        // fait le cercle plutôt qu'un ovale.
        if isRound { return verticalPadding }

        // Un bouton d'appoint qui **remplit** sa colonne n'a pas besoin de la
        // marge qui le fait respirer autour de son texte : la colonne s'en
        // charge. Ces 20 pt de chaque côté lui coûtaient 40 pt de libellé, et
        // deux boutons d'appoint côte à côte — « Ajouter » et « Partager » de
        // la cagnotte — y perdaient une syllabe chacun.
        if fillsWidth, size != .regular { return MemoBookSpacing.snug }

        return switch (style, size, isIconOnly) {
        case (.link, _, _): 0
        case (_, .regular, true): 12
        case (_, .regular, false): 24
        case (_, .small, true), (_, .medium, true): 8
        case (_, .small, false), (_, .medium, false): 20
        }
    }

    /// Seuls les boutons pleine taille portent la hauteur des CTA. Un `small`
    /// est un bouton d'appoint, et un `link` n'est qu'un mot dans une phrase :
    /// leur imposer 56 pt les transformerait en blocs.
    private var minimumHeight: CGFloat? {
        // Une capsule pleine largeur garde la hauteur des CTA ; un **cercle**
        // ne la prend pas, elle le rendrait ovale — voir ``roundFrame``.
        if isCircle { return nil }
        // `return switch` et non un `switch` nu : depuis la ligne au-dessus,
        // le corps n'est plus une seule expression, et chaque cas doit dire
        // ce qu'il rend. C'est la forme qu'emploie déjà ``horizontalPadding``.
        return switch (style, size) {
        case (.link, _), (_, .small): nil
        case (_, .medium): mediumControlHeight
        case (_, .regular): controlHeight
        }
    }

    /// Un bouton rond qui ne remplit pas sa colonne : un cercle. Rond **et**
    /// pleine largeur, c'est une capsule — la rangée du bas du chat —, et elle
    /// garde la hauteur des CTA.
    private var isCircle: Bool { isRound && !fillsWidth }

    /// Le côté du carré d'un cercle, `nil` pour tout le reste. Le diamètre
    /// imposé par l'écran s'il y en a un, sinon la boîte du contenu et ses
    /// marges — la cible tactile de 44 pt reste assurée par le cadre extérieur.
    private var roundFrame: CGFloat? {
        guard isCircle else { return nil }
        return roundSide ?? (lineBox + verticalPadding * 2)
    }

    private var verticalPadding: CGFloat {
        switch (style, size) {
        case (.link, _): 0
        case (_, .regular): 12
        case (_, .small), (_, .medium): 8
        }
    }

    // MARK: - Couleurs
    //
    // Le design system nomme un blanc pur pour le texte des boutons pleins.
    // On lui préfère le blanc de la marque (`#FFFCF8`) : c'est celui de tous
    // les autres écrans, et l'écart est invisible à l'œil sur un aplat vert.

    private var foreground: Color {
        if isSubdued, isEnabled { return MemoBookColor.inkMuted }
        if case .link = style, let tint, isEnabled { return tint }

        guard isEnabled else {
            return isFilled ? MemoBookColor.surface : MemoBookColor.disabled
        }
        return switch (style, alternate) {
        case (.primary, false): MemoBookColor.onAction
        case (.primary, true): MemoBookColor.ink
        case (.secondary, false): MemoBookColor.action
        case (.secondary, true): MemoBookColor.onAction
        case (.tertiary, false), (.link, false), (.soft, false), (.raised, false):
            MemoBookColor.ink
        case (.tertiary, true), (.link, true), (.soft, true), (.raised, true):
            MemoBookColor.onAction
        // Le lime est une couleur claire : c'est l'encre qui se pose dessus,
        // dans les deux cas — un libellé blanc y tomberait à 1,1:1. Et le vert
        // du contour plutôt que l'encre : sur un aplat lime, le noir chaud se
        // lit comme un texte posé là, le vert comme le bouton lui-même.
        case (.accent, _): MemoBookColor.action
        case (.blue, _): MemoBookColor.ink
        // Le rouge ne s'inverse pas sur fond sombre : c'est un signal, pas une
        // couleur de marque.
        case (.destructive, _): MemoBookColor.error
        }
    }

    @ViewBuilder
    private var background: some View {
        if !isEnabled {
            shape.fill(isFilled ? MemoBookColor.disabled : Color.clear)
        } else {
            switch (style, alternate) {
            case (.primary, false):
                shape.fill(MemoBookColor.action)
            case (.primary, true):
                shape.fill(MemoBookColor.onAction)
            // Le contour secondaire est posé sur un aplat blanc sur fond clair,
            // et reste transparent en `alternate` pour laisser voir le fond.
            case (.secondary, false):
                shape.fill(MemoBookColor.surface)
            case (.soft, false):
                shape.fill(MemoBookColor.background)
            case (.soft, true), (.raised, true):
                shape.fill(MemoBookColor.onAction.opacity(0.15))
            case (.raised, false):
                shape.fill(MemoBookColor.surface)
            case (.accent, _):
                shape.fill(MemoBookColor.accent)
            case (.blue, _):
                shape.fill(MemoBookColor.outline)
            case (.secondary, true), (.tertiary, _), (.link, _), (.destructive, _):
                Color.clear
            }
        }
    }

    @ViewBuilder
    private var border: some View {
        if !isEnabled {
            EmptyView()
        } else {
            switch (style, alternate) {
            case (.primary, false), (.secondary, false), (.accent, _):
                shape.strokeBorder(MemoBookColor.action, lineWidth: 1)
            case (.primary, true), (.secondary, true):
                shape.strokeBorder(MemoBookColor.onAction, lineWidth: 1)
            case (.tertiary, _), (.link, _), (.soft, _), (.raised, _), (.destructive, _),
                (.blue, _):
                EmptyView()
            }
        }
    }

    private var shape: RoundedRectangle {
        .rect(cornerRadius: cornerRadius)
    }

    /// Retour tactile discret : le bouton s'éteint légèrement sous le doigt.
    private struct PressStyle: ButtonStyle {
        func makeBody(configuration: Configuration) -> some View {
            configuration.label
                .opacity(configuration.isPressed ? 0.7 : 1)
                .animation(.easeOut(duration: 0.12), value: configuration.isPressed)
        }
    }
}

#Preview("Boutons") {
    let arrow = Image(brand: "IconArrowRight")

    return ScrollView {
        VStack(alignment: .leading, spacing: MemoBookSpacing.s) {
            BrandButton("Découvre MemoBook", icon: arrow, fillsWidth: true) {}
            HStack {
                BrandButton("Primary", icon: arrow) {}
                BrandButton("Secondary", style: .secondary) {}
            }
            HStack {
                BrandButton("Tertiary", style: .tertiary) {}
                BrandButton("Link", icon: arrow, iconPlacement: .trailing, style: .link) {}
            }
            HStack {
                BrandButton("Small", size: .small) {}
                BrandButton(icon: arrow, size: .small) {}
                BrandButton(icon: arrow) {}
                BrandButton("Chargement", isLoading: true) {}
            }
            BrandButton(
                "Découvrir l’abonnement",
                icon: arrow,
                iconPlacement: .trailing,
                style: .accent,
                fillsWidth: true
            ) {}
            BrandButton("S’inscrire à nouveau", style: .accent, fillsWidth: true) {}
            BrandButton("Continuer", style: .blue, fillsWidth: true) {}
            BrandButton("Résilier mon abonnement", style: .destructive, fillsWidth: true) {}

            HStack {
                BrandButton("Soft", style: .soft) {}
                BrandButton(icon: arrow, style: .soft, isRound: true) {}
                BrandButton(icon: arrow, style: .soft, size: .small, isRound: true) {}
                BrandButton(icon: arrow, style: .secondary, isRound: true) {}
            }
            .padding(MemoBookSpacing.s)
            .background(MemoBookColor.surface, in: .rect(cornerRadius: MemoBookSpacing.largeCornerRadius))
        }
        .padding(MemoBookSpacing.screenMargin)
    }
    .background(MemoBookColor.background)
}

#Preview("Boutons — fond sombre") {
    let arrow = Image(brand: "IconArrowRight")

    return VStack(alignment: .leading, spacing: MemoBookSpacing.s) {
        BrandButton("Primary", icon: arrow, alternate: true) {}
        BrandButton("Secondary", style: .secondary, alternate: true) {}
        BrandButton("Tertiary", style: .tertiary, alternate: true) {}
        BrandButton("Link", style: .link, alternate: true) {}
    }
    .padding(MemoBookSpacing.screenMargin)
    .frame(maxWidth: .infinity, maxHeight: .infinity)
    .background(MemoBookColor.ink)
}
