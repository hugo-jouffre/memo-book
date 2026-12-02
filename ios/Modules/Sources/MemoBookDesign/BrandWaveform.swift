import SwiftUI

/// La forme d'onde de MemoBook, sous ses deux emplois : ce qu'on est en train
/// de dire, et ce qu'on a déjà dit.
///
/// Ce n'est jamais une visualisation du fichier — c'est le **retour du micro**,
/// puis la trace de ce retour. D'où le parti pris de la maquette, des barres
/// pleines et espacées plutôt qu'une courbe : on lit le rythme de la voix d'un
/// coup d'œil, pas sa forme d'onde.
///
/// | Emploi | Ce qu'on passe | Ce qu'on voit |
/// |---|---|---|
/// | **En direct**, pendant qu'on parle | ``init(live:size:capacity:isDimmed:tint:)`` | une frise qui **glisse** : la voix arrive par la droite et pousse le reste |
/// | **Un vocal terminé** | ``init(levels:progress:tint:playedTint:)`` | les niveaux relevés, la partie jouée teintée |
///
/// **Les deux ne se dessinent pas de la même façon, et c'est nécessaire.** Un
/// vocal terminé peut compter des centaines d'échantillons : il passe par un
/// `Canvas`, qui les rééchantillonne et n'a qu'une vue à mesurer. La frise en
/// direct, elle, est une pile de `Capsule` — une par **position** —, parce que
/// c'est cette identité de position qui fait que seule la *hauteur* s'anime et
/// que le tout glisse au lieu de sauter. Un `Canvas` redessinerait tout d'un
/// coup, et la frise sauterait d'un cran à chaque échantillon.
///
/// **Les niveaux d'un vocal terminé ne s'inventent pas.** ``AudioRecorder`` ne
/// publie qu'un niveau instantané : c'est au modèle de l'écran de les
/// accumuler pendant l'enregistrement. Un relevé vide donne une ligne plate, et
/// c'est honnête — une forme d'onde décorative, identique pour tous les vocaux,
/// dirait quelque chose de faux sur ce qui a été dit.
public struct BrandWaveform: View {
    /// Où la frise est posée, ce qui décide de sa taille.
    ///
    /// Deux emplacements, et un seul jeu de mesures pour chacun : la grande
    /// feuille d'enregistrement, où la frise **est** le contenu de l'écran, et
    /// la barre d'envoi du chat, où elle tient dans la place d'un bouton.
    public enum Size {
        /// La feuille d'enregistrement : des barres larges, hautes, et qui
        /// grandissent avec le corps de texte — c'est la seule chose que cet
        /// écran montre, elle doit suivre les réglages d'accessibilité.
        case sheet
        /// Une barre d'outils ou une bulle du fil. Mesures **fixes** : à cette
        /// échelle, une forme d'onde est un dessin et non un mot, et la grossir
        /// avec le corps de texte la transformerait en histogramme — en
        /// poussant au passage le chronomètre et le micro hors de la barre.
        case bar
        /// **La Dynamic Island** (T323). Mesures fixes elles aussi, et plus
        /// serrées : la pastille compacte ne fait que 24 pt de haut, où une
        /// frise de ``bar`` — 24 pt tout juste — toucherait les deux bords.
        ///
        /// Le corps de texte ne la touche pas non plus, et ici ce n'est même
        /// pas un arbitrage : l'îlot est dessiné par le système à une taille
        /// qu'il fixe, et une frise qui grandirait avec les réglages du
        /// téléphone en sortirait.
        case island
    }

    /// Les barres à dessiner, entre 0 et 1.
    private let levels: [Double]

    /// De 0 à 1 : jusqu'où la lecture est arrivée. `nil` pour l'emploi en
    /// direct, où il n'y a rien de « déjà joué ».
    private let progress: Double?

    private let size: Size
    private let tint: Color
    private let playedTint: Color

    /// La forme d'onde d'un vocal terminé.
    ///
    /// - Parameters:
    ///   - levels: les niveaux relevés pendant l'enregistrement, dans l'ordre du
    ///     temps. Vide donne une ligne plate.
    ///   - progress: de 0 à 1, la position de lecture. Les barres avant elle
    ///     prennent ``playedTint``.
    public init(
        levels: [Double],
        progress: Double = 0,
        tint: Color = MemoBookColor.inkMuted,
        playedTint: Color = MemoBookColor.ink
    ) {
        self.levels = levels
        self.live = nil
        self.size = .bar
        self.isDimmed = false
        self.progress = min(max(progress, 0), 1)
        self.tint = tint
        self.playedTint = playedTint
    }

    /// Les niveaux d'une capture en cours. `nil` pour un vocal terminé.
    private let live: [Double]?
    private let isDimmed: Bool

    /// La frise du micro pendant qu'on parle.
    ///
    /// Elle **avance** : tant qu'il y a moins d'échantillons que de barres, elle
    /// se remplit depuis la gauche ; ensuite chaque nouvel échantillon pousse
    /// les autres. C'est le même geste dans la grande feuille d'enregistrement
    /// et dans la barre d'envoi du chat, et c'est ce qui fait qu'on voit sa voix
    /// *arriver* plutôt que clignoter.
    ///
    /// - Parameters:
    ///   - live: tous les niveaux relevés depuis le début, du plus ancien au
    ///     plus récent. Seuls les ``capacity`` derniers sont dessinés.
    ///   - size: où la frise est posée. Voir ``Size``.
    ///   - isDimmed: la capture est en pause. Les barres restent en place — on
    ///     n'efface pas ce qui a été dit — mais s'éteignent, pour qu'on ne les
    ///     lise pas comme du son qui continue d'arriver.
    public init(
        live levels: [Double],
        size: Size = .sheet,
        isDimmed: Bool = false,
        tint: Color = MemoBookColor.action
    ) {
        self.levels = levels
        self.live = levels
        self.size = size
        self.isDimmed = isDimmed
        self.progress = nil
        self.tint = tint
        self.playedTint = tint
    }

    /// Les mesures de la frise de l'îlot. Voir ``Size/island``.
    private enum Island {
        static let width: CGFloat = 2
        static let spacing: CGFloat = 2
        static let minimumHeight: CGFloat = 2
        /// Dix de moins que la pastille, pour que les barres respirent entre
        /// le haut et le bas et ne se lisent pas comme un trait plein.
        static let height: CGFloat = 14
    }

    /// Les mesures d'une frise de barre d'outils ou de bulle. Fixes, à dessein :
    /// voir ``Size/bar``.
    private enum Bar {
        static let width: CGFloat = 3
        static let spacing: CGFloat = 2
        /// Le plancher d'une barre. Sans lui, un silence disparaît complètement
        /// et la forme d'onde a l'air rognée.
        static let minimumHeight: CGFloat = 3
        /// La maquette dessine 22,6 pt ; on prend le cran de l'échelle juste
        /// au-dessus (§2.2 de `docs/archive/ui-development-journal.md`).
        static let height = MemoBookSpacing.m
    }

    @ScaledMetric(relativeTo: .body) private var sheetHeight: CGFloat = 56
    @ScaledMetric(relativeTo: .body) private var sheetBarWidth: CGFloat = 4
    @ScaledMetric(relativeTo: .body) private var sheetSpacing: CGFloat = 5

    private var barWidth: CGFloat {
        switch size {
        case .sheet: sheetBarWidth
        case .bar: Bar.width
        case .island: Island.width
        }
    }

    private var barSpacing: CGFloat {
        switch size {
        case .sheet: sheetSpacing
        case .bar: Bar.spacing
        case .island: Island.spacing
        }
    }

    private var maximumHeight: CGFloat {
        switch size {
        case .sheet: sheetHeight
        case .bar: Bar.height
        case .island: Island.height
        }
    }

    /// La barre d'un silence. Pas zéro : une frise qui disparaît par endroits se
    /// lit comme un trou dans l'enregistrement, alors que se taire une seconde
    /// est normal.
    private var minimumBarHeight: CGFloat {
        switch size {
        case .sheet: sheetBarWidth
        case .bar: Bar.minimumHeight
        case .island: Island.minimumHeight
        }
    }

    @ViewBuilder
    public var body: some View {
        if live != nil {
            frieze
        } else {
            recorded
        }
    }

    /// La frise en direct : une `Capsule` par position, la plus récente à
    /// droite.
    ///
    /// **Elle se mesure avant de se dessiner** (Hugo, 19/09/2026), et les deux
    /// raisons sont des défauts qu'on a vus à l'écran :
    ///
    /// 1. Avec un nombre de barres fixe, la frise s'arrêtait **avant le bord
    ///    droit** de la feuille d'enregistrement : trente-quatre barres de 9 pt
    ///    font 301 pt, et la place en faisait 370. C'est donc la largeur, et
    ///    elle seule, qui dit combien de barres on dessine.
    /// 2. Dans la barre d'envoi du chat, la pile de capsules **proposait** sa
    ///    largeur idéale, qui grandissait à chaque échantillon : la barre
    ///    s'élargissait, et avec elle le fil entier, jusqu'à déborder de
    ///    l'écran.
    ///
    /// Un `GeometryReader` répond aux deux : il prend ce qu'on lui propose et
    /// ne redemande jamais rien, et sa largeur dit combien de barres tiennent.
    private var frieze: some View {
        GeometryReader { proxy in
            let fitting = max(1, Int((proxy.size.width + barSpacing) / (barWidth + barSpacing)))
            let shown = (live ?? []).suffix(fitting)

            HStack(alignment: .center, spacing: barSpacing) {
                ForEach(Array(shown.enumerated()), id: \.offset) { _, level in
                    Capsule()
                        .fill(tint)
                        .frame(width: barWidth, height: barHeight(for: level))
                }
                // La frise pousse depuis la gauche tant qu'elle n'est pas pleine.
                Spacer(minLength: 0)
            }
            .frame(width: proxy.size.width, height: proxy.size.height, alignment: .leading)
        }
        .opacity(isDimmed ? 0.35 : 1)
        .frame(height: maximumHeight)
        // Assez court pour suivre la voix, assez long pour que deux
        // échantillons se rejoignent au lieu de clignoter.
        .animation(.linear(duration: 0.09), value: levels)
        .animation(.easeOut(duration: 0.25), value: isDimmed)
        // La frise ne dit rien de plus que « ça enregistre », déjà annoncé par
        // le bouton et le chronomètre qui l'entourent.
        .accessibilityHidden(true)
    }

    private func barHeight(for level: Double) -> CGFloat {
        let clamped = min(max(level, 0), 1)
        return minimumBarHeight + (maximumHeight - minimumBarHeight) * clamped
    }

    private var recorded: some View {
        // `Canvas` plutôt qu'une pile de `Capsule` : une bulle vocale peut
        // porter une centaine de barres, et autant de vues à mesurer feraient
        // ramer le défilement du fil.
        Canvas { context, size in
            let bars = Self.resample(levels, toFit: size.width)
            // **La tête de lecture, en points — pas en numéro de barre**
            // (Hugo, 03/11/2026). Les barres se teintaient à `index < p ×
            // nombre de barres`, le point se posait ailleurs sur la largeur :
            // une barre ne fonçait qu'une fois le point bien passé dessus, et
            // le retard se voyait. Les deux lisent maintenant la même abscisse.
            let cursor = (self.progress ?? 0) * size.width

            for (index, level) in bars.enumerated() {
                let height = max(Bar.minimumHeight, size.height * level)
                let rect = CGRect(
                    x: CGFloat(index) * (Bar.width + Bar.spacing),
                    y: (size.height - height) / 2,
                    width: Bar.width,
                    height: height
                )
                // Une barre est jouée dès que la tête a passé son **milieu** :
                // sur son bord gauche elle fonce un cheveu trop tôt, sur son
                // bord droit un cheveu trop tard.
                context.fill(
                    Path(roundedRect: rect, cornerRadius: Bar.width / 2),
                    with: .color(self.progress != nil && rect.midX <= cursor ? self.playedTint : self.tint)
                )
            }
        }
        .frame(height: Bar.height)
        // Le dessin ne dit rien de plus que la durée, déjà annoncée par la bulle
        // qui le porte.
        .accessibilityHidden(true)
    }

    /// Ramène un relevé au nombre de barres que la largeur peut tenir.
    ///
    /// C'est **la largeur disponible qui commande**, pas la donnée : un vocal de
    /// trois minutes a des centaines d'échantillons, et les entasser donnerait
    /// un aplat gris. Chaque barre dessinée prend le **maximum** de sa tranche,
    /// et non la moyenne — une moyenne aplatit les pics, c'est-à-dire tout ce
    /// qu'une forme d'onde a à montrer.
    static func resample(_ levels: [Double], toFit width: CGFloat) -> [CGFloat] {
        let capacity = max(1, Int((width + Bar.spacing) / (Bar.width + Bar.spacing)))
        guard !levels.isEmpty else { return [0] }
        guard levels.count > capacity else {
            return levels.map { CGFloat(min(max($0, 0), 1)) }
        }

        return (0..<capacity).map { slot in
            let start = slot * levels.count / capacity
            let end = max(start + 1, (slot + 1) * levels.count / capacity)
            let peak = levels[start..<min(end, levels.count)].max() ?? 0
            return CGFloat(min(max(peak, 0), 1))
        }
    }
}

// MARK: - Aperçus

#Preview("Formes d’onde") {
    VStack(alignment: .leading, spacing: MemoBookSpacing.m) {
        BrandWaveform(levels: BrandWaveform.sampleLevels, progress: 0.35)
        BrandWaveform(levels: [])
        BrandWaveform(live: BrandWaveform.sampleLevels, size: .bar)
        BrandWaveform(live: Array(BrandWaveform.sampleLevels.prefix(6)), size: .bar)
        BrandWaveform(live: BrandWaveform.sampleLevels, size: .bar, isDimmed: true)
    }
    .padding(MemoBookSpacing.screenMargin)
    .frame(maxWidth: .infinity)
    .background(MemoBookColor.background)
    .environment(\.colorScheme, .light)
}

#Preview("Frise de la feuille") {
    VStack(spacing: MemoBookSpacing.l) {
        BrandWaveform(live: BrandWaveform.sampleLevels)
        BrandWaveform(live: BrandWaveform.sampleLevels, isDimmed: true)
        BrandWaveform(live: Array(BrandWaveform.sampleLevels.prefix(8)))
    }
    .padding(MemoBookSpacing.screenMargin)
    .frame(maxWidth: .infinity, maxHeight: .infinity)
    .background(MemoBookColor.listeningBackground)
    .environment(\.colorScheme, .light)
}

/// **La frise de l'îlot, sur son noir** (T323).
///
/// La Dynamic Island n'existe pas dans le simulateur : cet aperçu est le seul
/// endroit où l'on peut regarder ces mesures sans téléphone. La pastille y est
/// dessinée à sa taille — 44 pt pour la frise, 24 pt de haut en tout — pour
/// qu'on voie si les barres respirent.
#Preview("Frise de la Dynamic Island") {
    VStack(spacing: MemoBookSpacing.m) {
        ForEach([false, true], id: \.self) { isDimmed in
            HStack(spacing: MemoBookSpacing.xs) {
                Text("0:12")
                    .font(MemoBookFont.caption)
                    .monospacedDigit()
                    .foregroundStyle(MemoBookColor.onAction)
                BrandWaveform(
                    live: BrandWaveform.sampleLevels,
                    size: .island,
                    isDimmed: isDimmed,
                    tint: MemoBookColor.actionLight
                )
                .frame(width: 44)
            }
            .padding(.horizontal, MemoBookSpacing.snug)
            .frame(height: 24)
            .background(Color.black, in: Capsule())
        }
    }
    .padding(MemoBookSpacing.screenMargin)
    .frame(maxWidth: .infinity)
    .background(MemoBookColor.background)
    .environment(\.colorScheme, .light)
}

extension BrandWaveform {
    /// Un relevé d'exemple pour les aperçus. Une sinusoïde bruitée
    /// **déterministe** : pas de `random`, sinon deux captures d'un même aperçu
    /// ne se superposent plus.
    ///
    /// `nonisolated` parce qu'une `View` est isolée à l'acteur principal, et que
    /// les jeux d'essai qui s'en servent, eux, ne le sont pas. Un tableau de
    /// `Double` constant n'a rien à protéger.
    public nonisolated static let sampleLevels: [Double] = (0..<64).map { index in
        let base = sin(Double(index) / 3.1) * 0.35 + 0.5
        let grain = sin(Double(index) * 1.7) * 0.15
        return min(max(base + grain, 0.08), 1)
    }
}
