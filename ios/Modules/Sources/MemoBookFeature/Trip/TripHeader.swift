import MemoBookCore
import MemoBookDesign
import SwiftUI

/// La couverture d'un voyage : sa photo pleine largeur, ce qu'on y a fait, et
/// qui y est.
///
/// **Le texte est blanc sur une photo qu'on ne choisit pas.** C'est le seul
/// endroit de l'app où le contraste ne peut pas se calculer d'avance : une
/// couverture claire rendrait le titre illisible. Deux voiles dégradés le
/// garantissent — un en haut pour les commandes, un en bas pour le titre — et
/// ils sont donc du dessin, pas de la décoration.
struct TripHeader: View {
    let detail: TripDetail

    let onBack: () -> Void
    let onPrint: () -> Void
    let onSettings: () -> Void
    let onCompanions: () -> Void

    /// Le serveur n'a pas encore reçu ce voyage : les réglages, l'aperçu et
    /// l'invitation pâlissent — voir ``TripAwaitingServer``.
    var isAwaitingServer = false

    /// **Ce que cette couche dessine** (T290, 30/11/2026).
    ///
    /// La couverture ne défile plus avec la page : elle reste posée derrière,
    /// et c'est le panneau crème qui vient la recouvrir. Le même en-tête sert
    /// donc trois fois, à trois profondeurs différentes.
    enum Layer {
        /// La photo, son voile et sa légende. **Fixe**, derrière le récit.
        case hero
        /// La même boîte, rien de dessiné : elle réserve dans le défilement
        /// la place exacte de la couverture.
        ///
        /// ⚠️ **Et c'est elle qui reçoit le doigt** (T341). Le défilement est
        /// posé sur la photo : il avalait les touches du « + », qui n'ouvrait
        /// plus rien depuis T290. Un calque transparent, posé ici sur les
        /// visages, les lui rend ; VoiceOver, lui, garde les vrais boutons.
        ///
        /// ⚠️ **Une copie mesurée plutôt qu'une hauteur calculée.** La
        /// couverture grandit avec sa légende aux tailles de texte
        /// accessibles (voir ``minimumHeight``) ; un nombre écrit en dur
        /// laisserait le récit démarrer trop haut ou trop bas selon les
        /// réglages du téléphone. Et elle ne porte pas ``artwork``, pour ne
        /// pas télécharger la photo deux fois.
        case ghost
        /// Les trois commandes, **épinglées** par-dessus tout.
        case controls
    }

    var layer: Layer = .hero

    /// La place que les commandes occupent en haut de la couverture. Elles
    /// n'y vivent plus (T290), mais la légende se cale toujours dessous.
    static var controlsHeight: CGFloat {
        DeviceScreen.topSafeInset + MemoBookSpacing.xs + MemoBookSpacing.minimumTapTarget
    }

    /// Le rapport de la maquette : la photo occupe un peu plus d'un carré. Un
    /// rapport plutôt qu'une hauteur en points, pour que la couverture garde
    /// ses proportions du SE au Pro Max.
    private static let aspectRatio: CGFloat = 390 / 440

    private var trip: Trip { detail.trip }

    /// La hauteur de la maquette — un **plancher**, pas une hauteur figée.
    ///
    /// C'est toute la différence : figée, elle rognait tout en taille de texte
    /// accessible. Les compteurs, qui s'empilent alors les uns sous les autres,
    /// débordaient par le haut et venaient se poser sur la flèche de retour.
    /// En plancher, la photo grandit avec ce qu'elle porte.
    private var minimumHeight: CGFloat { DeviceScreen.width / Self.aspectRatio }

    var body: some View {
        switch layer {
        case .hero, .ghost: cover
        case .controls: controls
        }
    }

    /// La couverture : la boîte qui porte la légende, sur la photo.
    ///
    /// Une **pile**, et non des calques posés sur un cadre fixe : c'est le
    /// contenu qui décide de la hauteur, et rien ne peut donc en sortir.
    private var cover: some View {
        VStack(alignment: .leading, spacing: MemoBookSpacing.m) {
            // La place des commandes, qui vivent désormais au-dessus du
            // défilement (T290). Gardée ici pour que la légende reste là où
            // la maquette la pose.
            Color.clear.frame(height: Self.controlsHeight)
            // ⚠️ **Une hauteur fixe, et surtout pas un `Spacer`** (corrigé le
            // 30/11/2026, à la seconde vérification de Hugo). Un `Spacer`
            // prend toute la hauteur qu'on lui propose. Derrière le récit, la
            // pile propose l'écran entier : la couverture mesurait deux cents
            // points de plus que le fantôme qui lui réserve sa place dans le
            // défilement, et comme c'est le fantôme qui décide où démarre le
            // panneau crème, celui-ci recouvrait la fin de la légende. Le
            // titre se coupait en deux, visible dès que la légende grandit en
            // taille de texte accessible. Le jumeau Android empile deux
            // hauteurs fixes depuis le premier jour ; c'est iOS qui
            // divergeait.
            Color.clear.frame(height: MemoBookSpacing.xl)
            caption
        }
        // `.bottom`, et non `.top` : l'air en trop passe **au-dessus** de la
        // légende, qui reste calée au bas de la couverture comme la maquette
        // la pose. C'est l'`Arrangement.SpaceBetween` du jumeau Android.
        .frame(maxWidth: .infinity, minHeight: minimumHeight, alignment: .bottom)
        .background {
            // Le fantôme ne télécharge pas la photo : il ne sert qu'à mesurer.
            if layer != .ghost {
                artwork
                scrim
            }
        }
        .clipped()
    }

    @ViewBuilder
    private var artwork: some View {
        AsyncImage(url: trip.coverPhotoUrl) { phase in
            if let image = phase.image {
                image.resizable().scaledToFill()
            } else {
                TripCoverPlaceholder(seed: trip.id)
            }
        }
        .accessibilityHidden(true)
    }

    /// Le voile. Deux dégradés dans le même calque : le haut porte les
    /// commandes, le bas porte le titre, et le milieu de la photo reste net.
    private var scrim: some View {
        LinearGradient(
            stops: [
                .init(color: .black.opacity(0.45), location: 0),
                .init(color: .black.opacity(0.05), location: 0.32),
                .init(color: .black.opacity(0.10), location: 0.55),
                .init(color: .black.opacity(0.65), location: 1),
            ],
            startPoint: .top,
            endPoint: .bottom
        )
        .allowsHitTesting(false)
        .accessibilityHidden(true)
    }

    // MARK: - Commandes

    private var controls: some View {
        // Les commandes gardent leur place quelle que soit la taille du texte :
        // ce sont trois ronds de 44, pas des libellés.
        HStack(spacing: MemoBookSpacing.xs + 2) {
            TripHeaderButton(
                icon: "IconArrow",
                iconSide: MemoBookSpacing.navigationIcon,
                label: "Retour",
                action: onBack
            )
            Spacer(minLength: 0)
            // Les réglages **avant** l'imprimante : c'est l'ordre de l'en-tête
            // de la conversation, et les deux écrans du voyage doivent poser
            // la roue au même endroit (Hugo, 15/09/2026).
            TripHeaderButton(icon: "IconSettings", label: "Paramètres du voyage", action: onSettings)
                .dimmedWhileAwaitingServer(isAwaitingServer)
            TripHeaderButton(
                icon: "IconPrinter",
                label: "Prévisualiser et commander ce carnet",
                action: onPrint
            )
            .dimmedWhileAwaitingServer(isAwaitingServer)
        }
        .padding(.horizontal, MemoBookSpacing.screenMargin)
        // La photo passe sous la barre d'état ; les commandes, elles, se posent
        // dessous. `DeviceScreen` porte la mesure parce qu'elle change d'un
        // iPhone à l'autre — 20 pt sur un SE, 59 sur un modèle à Dynamic Island.
        .padding(.top, DeviceScreen.topSafeInset + MemoBookSpacing.xs)
    }

    // MARK: - Ce qu'on lit sur la photo

    private var caption: some View {
        VStack(alignment: .leading, spacing: MemoBookSpacing.s) {
            TripStatsRow(stats: trip.stats, tint: MemoBookColor.onAction, isSpread: false)
                .ghosted(layer == .ghost)

            Text(trip.title)
                .font(MemoBookFont.h1)
                .foregroundStyle(MemoBookColor.onAction)
                .fixedSize(horizontal: false, vertical: true)
                .ghosted(layer == .ghost)

            people
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, MemoBookSpacing.screenMargin)
        // La légende s'arrête **au-dessus du panneau crème**, pas au bord de la
        // photo : celui-ci mord sur elle de la hauteur de son arrondi — voir
        // `TripHomeView.canopy` — et une ligne calée sur le bord se retrouvait
        // collée au crème, la file de collaborateurs à demi dessous. La marge
        // se lit donc « ce que le panneau recouvre, plus de quoi respirer ».
        .padding(.bottom, MemoBookSpacing.overlayCornerRadius + MemoBookSpacing.m)
    }

    /// Les **collaborateurs** : ceux qui peuvent ajouter des étapes au voyage.
    ///
    /// La maquette montre un second groupe à côté — les visages croisés en
    /// chemin. Il attend la v2, et n'est donc dessiné nulle part : un groupe
    /// qu'on ne peut ni remplir ni comprendre vaut moins que son absence.
    private var people: some View {
        HStack(spacing: 0) {
            marker("IconUser")
                .padding(.trailing, MemoBookSpacing.xs)
                .ghosted(layer == .ghost)

            // Le « + » est **dans** la pile, pas à côté : c'est elle qui tient
            // le recouvrement des visages, et il doit être le même pour lui.
            CompanionStack(
                companions: trip.companions,
                visibleLimit: 2,
                onAdd: onCompanions,
                onFaces: onCompanions,
                isAddDimmed: isAwaitingServer,
                facesLabel: collaboratorsLabel
            )
            .ghosted(layer == .ghost)
            .overlay {
                if layer == .ghost {
                    Button(action: onCompanions) { Color.clear.contentShape(.rect) }
                        .buttonStyle(.plain)
                        .accessibilityHidden(true)
                }
            }

            Spacer(minLength: 0)
        }
    }

    private func marker(_ name: String) -> some View {
        Image(brand: name)
            .resizable()
            .renderingMode(.template)
            .scaledToFit()
            .frame(width: MemoBookSpacing.m, height: MemoBookSpacing.m)
            .foregroundStyle(MemoBookColor.onAction)
            .accessibilityHidden(true)
    }

    private var collaboratorsLabel: String {
        guard !trip.companions.isEmpty else { return "Tu racontes ce voyage seul" }
        let names = trip.companions.map(\.name).formatted(.list(type: .and))
        return "Racontent aussi ce voyage : \(names)"
    }
}

/// Un rond translucide posé sur la photo.
///
/// Le fond sombre n'est pas un choix de marque mais une garantie de lisibilité :
/// une icône blanche sur une couverture claire disparaîtrait sans lui.
private struct TripHeaderButton: View {
    let icon: String
    /// La boîte du dessin. Les trois ronds font la même taille ; ce qui est
    /// dessiné dedans, non : la flèche de retour garde
    /// ``MemoBookSpacing/navigationIcon``, validée telle quelle, et les deux
    /// commandes prennent ``MemoBookSpacing/contentIcon`` — leurs glyphes
    /// (l'imprimante, la roue des réglages) n'occupent qu'une part de leur
    /// boîte et se lisaient à peine à 28. La roue, elle, restait plus petite
    /// que l'imprimante dans la même boîte (42 % contre 68 %) : c'est son
    /// fichier qui a été recadré (`Settings.svg`, `viewBox` resserrée), pas le
    /// code. Recadrée à 15 unités elle paraissait cette fois **plus grosse** —
    /// un rond plein de la largeur d'une imprimante à traits fins pèse plus
    /// qu'elle —, 17 unités la posent à sa hauteur (Hugo, 16/09/2026).
    var iconSide: CGFloat = MemoBookSpacing.contentIcon
    let label: String
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            Image(brand: icon)
                .resizable()
                .renderingMode(.template)
                .scaledToFit()
                .frame(width: iconSide, height: iconSide)
                .foregroundStyle(MemoBookColor.onAction)
                .frame(
                    width: MemoBookSpacing.minimumTapTarget,
                    height: MemoBookSpacing.minimumTapTarget
                )
                .background(.black.opacity(0.35), in: .circle)
                .overlay { Circle().strokeBorder(.white.opacity(0.25), lineWidth: 1) }
        }
        .contentShape(.circle)
        .accessibilityLabel(label)
    }
}

/// La place de l'en-tête, le temps que le voyage arrive.
///
/// **Même hauteur, même flèche, même dégradé sombre** que le vrai : c'est ce
/// qui fait que l'écran ne bouge pas quand la photo se pose. Seuls les
/// compteurs, le titre et les co-voyageurs sont remplacés par des barres
/// d'attente — voir ``BrandSkeleton``.
///
/// La flèche de retour, elle, n'est pas une barre : c'est la seule sortie de
/// l'écran, et la faire attendre le réseau serait la pire chose à faire d'un
/// chargement lent.
struct TripHeaderPlaceholder: View {
    let onBack: () -> Void

    /// Les mêmes trois couches que le vrai en-tête (T290) : l'écran garde sa
    /// structure que le voyage soit chargé ou non.
    var layer: TripHeader.Layer = .hero

    private static let aspectRatio: CGFloat = 390 / 440
    private var minimumHeight: CGFloat { DeviceScreen.width / Self.aspectRatio }

    var body: some View {
        switch layer {
        case .hero: cover
        case .ghost: cover.hidden()
        case .controls: controls
        }
    }

    private var controls: some View {
        HStack {
            TripHeaderButton(icon: "IconArrow", iconSide: MemoBookSpacing.navigationIcon, label: "Retour", action: onBack)
            Spacer(minLength: 0)
        }
        .padding(.horizontal, MemoBookSpacing.screenMargin)
        .padding(.top, DeviceScreen.topSafeInset + MemoBookSpacing.xs)
    }

    private var cover: some View {
        VStack(alignment: .leading, spacing: MemoBookSpacing.m) {
            // La place des commandes, épinglées au-dessus du défilement.
            Color.clear.frame(height: TripHeader.controlsHeight)

            // La même hauteur fixe que le vrai en-tête, et pour la même
            // raison — voir ``TripHeader``.
            Color.clear.frame(height: MemoBookSpacing.xl)

            VStack(alignment: .leading, spacing: MemoBookSpacing.s) {
                BrandSkeleton(width: 150, onDark: true)
                BrandSkeleton(width: 220, onDark: true)
                    .frame(height: MemoBookSpacing.m)
                BrandSkeleton(width: 110, onDark: true)
            }
            .padding(.horizontal, MemoBookSpacing.screenMargin)
            // La même marge que la vraie légende, pour la même raison : rien ne
            // doit se glisser sous le panneau crème.
            .padding(.bottom, MemoBookSpacing.overlayCornerRadius + MemoBookSpacing.m)
        }
        .frame(maxWidth: .infinity, minHeight: minimumHeight, alignment: .bottom)
        .background {
            // Le gris de la couverture manquante, dans le même dégradé sombre
            // que le voile du vrai en-tête : les barres claires s'y lisent, et
            // la photo ne fera que remplacer un fond par un autre.
            LinearGradient(
                colors: [MemoBookColor.ink.opacity(0.55), MemoBookColor.ink.opacity(0.75)],
                startPoint: .top,
                endPoint: .bottom
            )
        }
        .clipped()
    }
}

/// La place des étapes, le temps qu'elles arrivent : les deux filtres, éteints,
/// et trois cartes vides.
///
/// Trois et pas une : c'est le nombre courant, et une seule carte laisserait
/// croire à un voyage d'une étape avant de se démultiplier sous les yeux.
struct TripStepsPlaceholder: View {
    var body: some View {
        VStack(alignment: .leading, spacing: MemoBookSpacing.s) {
            // Les **mêmes icônes** que les vrais filtres, et pas un chevron :
            // `BrandFilterChip` en dessine déjà un à droite, et la pastille se
            // retrouvait avec deux chevrons et un libellé coupé.
            HStack(spacing: MemoBookSpacing.xs) {
                chip("Pays", "flag")
                chip("Transports", "arrow.triangle.turn.up.right.diagonal")
            }
            .padding(.horizontal, MemoBookSpacing.screenMargin)
            .allowsHitTesting(false)

            VStack(spacing: MemoBookSpacing.s) {
                ForEach(0..<3, id: \.self) { _ in
                    stepCard
                }
            }
            .padding(.horizontal, MemoBookSpacing.screenMargin)
        }
    }

    private func chip(_ title: String, _ symbol: String) -> some View {
        BrandFilterChip(title, icon: Image(systemName: symbol), isActive: false)
            .opacity(0.5)
    }

    /// La coque exacte d'une ``TripStepCard`` : vignette carrée à gauche, trois
    /// lignes à droite.
    private var stepCard: some View {
        HStack(spacing: MemoBookSpacing.s) {
            RoundedRectangle(cornerRadius: MemoBookSpacing.cornerRadius)
                .fill(MemoBookColor.ink.opacity(0.07))
                .frame(width: 76, height: 76)

            VStack(alignment: .leading, spacing: MemoBookSpacing.xs) {
                BrandSkeleton(width: 110)
                BrandSkeleton(width: 150)
                BrandSkeleton(width: 90)
            }

            Spacer(minLength: 0)
        }
        .padding(MemoBookSpacing.xs + 2)
        .frame(maxWidth: .infinity, alignment: .leading)
        .homeCard()
        .accessibilityHidden(true)
    }
}

extension View {
    /// Garde la place, ne dessine rien, ne répond à rien — `hidden()`, posé
    /// seulement sur le fantôme de la couverture.
    @ViewBuilder
    fileprivate func ghosted(_ isGhost: Bool) -> some View {
        if isGhost { hidden() } else { self }
    }
}
