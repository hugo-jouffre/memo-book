import MemoBookCore
import MemoBookDesign
import SwiftUI

/// Les carnets de la communauté : à quoi ressemble un MemoBook terminé, avant
/// d'en avoir un à soi.
///
/// **L'écran ne contient aucun contenu.** Titres, phrases de résumé, pays,
/// catégories et jusqu'au pictogramme de chaque pastille viennent de la
/// ``Gallery`` que porte ``GalleryModel``. Ce qui est écrit ici, ce sont les
/// seuls libellés qui appartiennent à l'interface : le titre de l'écran, la
/// pastille « Tout », les deux formulations du bouton et les états vides.
///
/// **Le bouton du bas ne défile pas.** Même construction que l'accueil : un
/// voile qui dissout le contenu, et un appel à l'action posé par-dessus, dont
/// le contenu se réserve la place.
///
/// **Les vignettes s'ouvrent** depuis T236 (23/11/2026) : chacune mène au
/// carnet qu'elle montre, lisible sans compte — c'était la moitié manquante de
/// cet écran, qui était une vitrine dont rien ne s'ouvrait.
public struct GalleryView: View {
    @State private var model: GalleryModel
    private let onIntent: (HomeIntent) -> Void

    /// La feuille « Nouveau carnet », la même que celle de l'accueil. Une
    /// feuille ne navigue pas, elle propose : ce qu'on y choisit redevient une
    /// ``HomeIntent`` que `RootView` route.
    @State private var isCreatingNotebook = false

    @Environment(\.dismiss) private var dismiss
    @Environment(\.dynamicTypeSize) private var typeSize

    public init(
        model: GalleryModel = GalleryModel(),
        onIntent: @escaping (HomeIntent) -> Void = { _ in }
    ) {
        _model = State(initialValue: model)
        self.onIntent = onIntent
    }

    public var body: some View {
        ZStack(alignment: .bottom) {
            scrollingContent
            // Le même voile que sous le CTA de l'accueil, et pour la même
            // raison : deux écrans qui portent le même bouton au même endroit
            // ne peuvent pas se dissoudre différemment — voir ``BrandFooterScrim``.
            callToAction.brandFooterScrim()
        }
        .background(MemoBookColor.background.ignoresSafeArea())
        // L'écran dessine son propre en-tête, comme le profil : la flèche et le
        // titre partagent une ligne, à la marge de la colonne.
        .brandHiddenNavigationBar()
        // Le crème de la marque ne se retourne pas en sombre — voir
        // `MemoBookColor`.
        .environment(\.colorScheme, .light)
        .brandSheet(isPresented: $isCreatingNotebook) {
            // Aucun carnet à reprendre ici : quand il y en a un, c'est le
            // bouton lui-même qui y mène et cette feuille ne s'ouvre pas.
            NewNotebookSheet(resumableTrip: nil, onIntent: onIntent)
        }
        // Le nombre de colonnes est la seule chose que la vue apprenne à son
        // modèle : il dépend de la taille de texte, que seul l'environnement
        // connaît. Une fois à l'ouverture, et à chaque changement du réglage.
        .onChange(of: typeSize.isAccessibilitySize, initial: true) { _, _ in
            model.use(columnCount: GalleryMetrics.columnCount(for: typeSize))
        }
        .task { await model.load() }
        .brandLongWait(
            model.isLoading,
            clearance: MemoBookSpacing.controlHeight + MemoBookSpacing.xl
        )
        .brandRefreshFlash(model.freshness.isUpdated)
        .animation(.smooth(duration: 0.35), value: model.gallery)
    }

    private var scrollingContent: some View {
        // L'en-tête et la barre de filtres restent en haut pendant que la
        // mosaïque défile dessous : c'est la barre qui commande la grille, elle
        // ne doit pas partir avec elle.
        //
        // ⚠️ **Au-dessus du défilement, pas dans son encart** (Hugo,
        // 30/09/2026). Posée en `safeAreaInset` du `ScrollView` vertical, la
        // barre restait dans sa zone de geste : faire glisser les pastilles
        // vers la gauche faisait aussi monter ou descendre la mosaïque, et
        // tirer vers le bas lançait le rafraîchissement. Une pile, et chaque
        // doigt n'a plus qu'un seul défilement sous lui.
        VStack(spacing: 0) {
            VStack(alignment: .leading, spacing: MemoBookSpacing.s) {
                header
                filters
            }
            .padding(.top, MemoBookSpacing.xs)
            .padding(.bottom, MemoBookSpacing.xs)

            ScrollView {
                VStack(alignment: .leading, spacing: MemoBookSpacing.s) {
                    if let message = model.errorMessage {
                        ErrorBanner(message: message) {
                            Task { await model.load() }
                        }
                        .padding(.horizontal, MemoBookSpacing.screenMargin)
                    }

                    grid
                }
                // L'écart de l'ancien encart (16) plus la marge du contenu (8).
                .padding(.top, MemoBookSpacing.s + MemoBookSpacing.xs)
                .padding(.bottom, MemoBookSpacing.m)
            }
            .scrollIndicators(.hidden)
            .scrollBounceBehavior(.basedOnSize)
            // ⚠️ **Sur la grille seule**, pas sur l'écran : `refreshable` passe
            // par l'environnement, et tout `ScrollView` qui le reçoit prend un
            // contrôle de rafraîchissement — la bande **horizontale** des
            // filtres aussi. Elle se mettait alors à rebondir verticalement
            // sous le doigt, jusqu'à relancer le chargement : c'était le
            // défilement vertical parasite (Hugo, 30/09/2026).
            .refreshable { await model.load() }
            // Le voile pend **sous** la barre, et c'est ce qui fait passer les
            // vignettes derrière elle au lieu de les couper net.
            .overlay(alignment: .top) { topScrim }
            // Le bouton est dessiné par la pile, pas ici : cet encart ne sert
            // qu'à lui **réserver sa place**, pour que la dernière vignette
            // puisse défiler jusqu'au-dessus de lui.
            .safeAreaInset(edge: .bottom, spacing: 0) {
                callToAction.hidden()
            }
        }
    }

    // MARK: - En-tête

    private var header: some View {
        HStack(spacing: MemoBookSpacing.xs) {
            Button { dismiss() } label: {
                // La bichrome, en bleu : c'est le seul retour de l'écran, comme
                // sur le profil.
                Image(brand: "IconArrowDuo")
                    .resizable()
                    .scaledToFit()
                    .frame(
                        width: MemoBookSpacing.navigationIcon,
                        height: MemoBookSpacing.navigationIcon
                    )
                    .frame(
                        width: MemoBookSpacing.minimumTapTarget,
                        height: MemoBookSpacing.minimumTapTarget
                    )
                    .contentShape(.rect)
            }
            .buttonStyle(.plain)
            .accessibilityLabel("Retour")

            Text("Exemples de carnets")
                .font(MemoBookFont.h2)
                .foregroundStyle(MemoBookColor.ink)
                .fixedSize(horizontal: false, vertical: true)
                .accessibilityAddTraits(.isHeader)

            Spacer(minLength: 0)
        }
        .padding(.horizontal, MemoBookSpacing.screenMargin)
    }

    // MARK: - Les filtres

    /// La barre de catégories : « Tout », puis une pastille par catégorie de la
    /// base.
    ///
    /// Un seul filtre à la fois. Retoucher la pastille cochée revient à
    /// « Tout » : c'est le geste qu'on fait spontanément pour défaire un
    /// filtre, et l'écran n'a pas de bouton « Tout afficher » — sa première
    /// pastille en tient lieu.
    private var filters: some View {
        ScrollView(.horizontal) {
            HStack(spacing: MemoBookSpacing.xs) {
                // Les trois traits du filtre ne sont plus là : la maquette les
                // dessinait sans action, l'app les rendait décoratifs (T39), et
                // un pictogramme qu'on ne peut pas toucher en tête d'une ligne
                // de pastilles déroutait plus qu'il n'annonçait (Clara,
                // 17/09/2026). La première pastille, « Tout », ouvre la ligne.
                chip("Tout", icon: nil, isActive: model.selectedCategoryId == nil) {
                    model.select(nil)
                }

                ForEach(model.categories) { category in
                    let isActive = model.selectedCategoryId == category.id

                    chip(
                        category.name,
                        icon: LucideIcon.image(category.iconKey),
                        isActive: isActive
                    ) {
                        model.select(isActive ? nil : category.id)
                    }
                }
            }
        }
        .scrollIndicators(.hidden)
        // La bande prend toute la largeur de l'écran et son contenu s'aligne sur
        // la colonne : la dernière pastille peut donc sortir par le bord au lieu
        // de buter sur une marge — et ce qui en sort est **rogné**. Voir le
        // même choix, et la raison, dans `TripStepsSection`.
        .contentMargins(.horizontal, MemoBookSpacing.screenMargin, for: .scrollContent)
        // Et ce qui sort par un bord s'y **efface** au lieu d'être tranché à la
        // verticale — voir ``brandHorizontalFade``.
        .brandHorizontalFade()
    }

    /// Une pastille de la barre.
    ///
    /// Un vrai `Button` et non un `onTapGesture` : c'est lui qui donne le geste
    /// à VoiceOver, au Contrôle de sélection et au clavier externe. `.plain`
    /// pour qu'il ne reteinte pas le libellé — la pastille porte déjà ses
    /// couleurs. `.isSelected` dit **laquelle est cochée**, ce que le vert seul
    /// ne dit qu'à ceux qui le voient.
    private func chip(
        _ title: String,
        icon: Image?,
        isActive: Bool,
        select: @escaping () -> Void
    ) -> some View {
        Button(action: select) {
            BrandFilterChip(title, icon: icon, kind: .toggle, isActive: isActive)
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(isActive ? .isSelected : [])
    }

    // MARK: - La mosaïque

    @ViewBuilder
    private var grid: some View {
        if model.isLoading {
            placeholders
        } else if model.isEmpty {
            emptyState
        } else {
            HStack(alignment: .top, spacing: GalleryMetrics.gutter) {
                ForEach(Array(model.columns.enumerated()), id: \.offset) { _, column in
                    LazyVStack(spacing: GalleryMetrics.gutter) {
                        ForEach(column) { trip in
                            GalleryTripCard(trip: trip) {
                                // La vue ne navigue pas : elle annonce, et
                                // `RootView` traduit en destination. La carte
                                // part avec l'intention — l'écran s'ouvre sur
                                // son titre et sa photo sans attendre le réseau.
                                onIntent(
                                    .openPublicBook(
                                        trip: trip,
                                        resumableTripId: model.resumableTripId
                                    )
                                )
                            }
                        }
                    }
                    .frame(maxWidth: .infinity, alignment: .top)
                }
            }
            .padding(.horizontal, MemoBookSpacing.screenMargin)
        }
    }

    /// La grille d'attente : les mêmes colonnes, les mêmes gouttières, des
    /// vignettes vides.
    private var placeholders: some View {
        let count = GalleryMetrics.columnCount(for: typeSize)

        return HStack(alignment: .top, spacing: GalleryMetrics.gutter) {
            ForEach(0..<count, id: \.self) { column in
                VStack(spacing: GalleryMetrics.gutter) {
                    ForEach(Array(stride(from: column, to: 6, by: count)), id: \.self) { rank in
                        GalleryCardPlaceholder(rank: rank)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .top)
            }
        }
        .padding(.horizontal, MemoBookSpacing.screenMargin)
    }

    /// Deux vides très différents : une galerie qui n'a encore rien, et une
    /// catégorie qui ne range rien. Aucun des deux n'est maquetté — voir la
    /// fiche écran.
    private var emptyState: some View {
        VStack(spacing: MemoBookSpacing.xs) {
            Text(
                model.selectedCategoryId == nil
                    ? "Les premiers carnets arrivent"
                    : "Aucun carnet dans cette catégorie"
            )
            .font(MemoBookFont.bodySemibold)
            .foregroundStyle(MemoBookColor.ink)

            Text(
                model.selectedCategoryId == nil
                    ? "Reviens bientôt : la communauté partage ses carnets terminés ici."
                    : "Choisis « Tout » pour revoir tous les carnets."
            )
            .font(MemoBookFont.label)
            .foregroundStyle(MemoBookColor.inkMuted)
            .multilineTextAlignment(.center)
            .fixedSize(horizontal: false, vertical: true)

            if model.selectedCategoryId != nil {
                BrandButton("Tout afficher", style: .link) { model.select(nil) }
                    .padding(.top, MemoBookSpacing.xs)
            }
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, MemoBookSpacing.xl)
        .padding(.horizontal, MemoBookSpacing.s)
        .padding(.horizontal, MemoBookSpacing.screenMargin)
    }

    // MARK: - Action

    /// Le voile du haut : les vignettes s'y **dissolvent** en passant sous la
    /// barre de filtres, au lieu de disparaître sur un trait net.
    ///
    /// Court — une gouttière et demie. Le voile du bas doit effacer un bloc de
    /// texte entier derrière un bouton ; celui-ci n'a qu'à adoucir un bord, et
    /// plus haut il mangerait la première rangée de la mosaïque.
    private var topScrim: some View {
        LinearGradient(
            colors: [
                MemoBookColor.background,
                MemoBookColor.background.opacity(0),
            ],
            startPoint: .top,
            endPoint: .bottom
        )
        .frame(height: topScrimHeight)
        .allowsHitTesting(false)
        .accessibilityHidden(true)
    }

    private var topScrimHeight: CGFloat { MemoBookSpacing.m }

    /// Ce que le bouton propose dépend de ce qu'il y a à faire.
    ///
    /// Un carnet déjà ouvert — en cours, ou un départ prévu : on y **retourne**,
    /// et la flèche dit qu'on reprend le fil. Aucun : on en **crée** un, et
    /// c'est le plus qui le dit. La même question que sur l'accueil, et c'est
    /// le serveur qui y répond pour les deux écrans — voir
    /// ``Gallery/resumableTripId``.
    private var callToAction: some View {
        BrandButton(
            model.resumableTripId == nil ? "Créer mon voyage" : "Continuer mon voyage",
            icon: Image(brand: model.resumableTripId == nil ? "IconPlus" : "IconArrowRight"),
            style: .primary,
            fillsWidth: true
        ) {
            if let tripId = model.resumableTripId {
                onIntent(.openTrip(id: tripId))
            } else {
                isCreatingNotebook = true
            }
        }
        // Même limite que le CTA de l'accueil : au-delà d'AX1, une barre ancrée
        // en bas prend la moitié de l'écran et cache ce qu'elle sert à enrichir.
        .dynamicTypeSize(...DynamicTypeSize.accessibility1)
        .padding(.horizontal, MemoBookSpacing.screenMargin)
        .padding(.top, MemoBookSpacing.s)
        .padding(.bottom, MemoBookSpacing.xs)
    }
}

// MARK: - Aperçus

#Preview("Exemples de carnets") {
    NavigationStack { GalleryView() }
}

#Preview("Exemples — aucun voyage en cours") {
    NavigationStack { GalleryView(model: GalleryModel { .emptyTravellerFixture }) }
}

#Preview("Exemples — galerie vide") {
    NavigationStack { GalleryView(model: GalleryModel { Gallery() }) }
}

#Preview("Exemples — erreur") {
    NavigationStack {
        GalleryView(model: GalleryModel { throw URLError(.notConnectedToInternet) })
    }
}

#Preview("Exemples — Dynamic Type AX3") {
    NavigationStack { GalleryView() }
        .environment(\.dynamicTypeSize, .accessibility3)
}
