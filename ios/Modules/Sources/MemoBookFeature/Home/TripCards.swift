import MemoBookCore
import MemoBookDesign
import SwiftUI

// Les trois cartes de l'accueil. Elles partagent la même coque — surface
// blanche, rayon 20, filet discret — et ne diffèrent que par ce qu'elles
// mettent dedans : la couverture pleine pour le voyage du moment, une ligne
// pour les autres voyages en cours, une bande pour les carnets terminés.

/// Le voyage du moment : couverture, pays, état, titre, dates et compteurs.
struct FeaturedTripCard: View {
    let trip: Trip
    let onMap: () -> Void
    let onOpen: () -> Void

    @Environment(\.dynamicTypeSize) private var typeSize

    private static let coverRatio: CGFloat = 16 / 9

    /// La petite carte du voyage, dans le coin bas droit de la photo (T343).
    ///
    /// ⚠️ **Posée sur la carte, pas dans son bouton** : un bouton dans un bouton
    /// ne reçoit pas le doigt, et VoiceOver l'aurait fondu dans la carte. Le
    /// gabarit transparent reprend la photo et sa marge, pour tomber au même
    /// endroit quelle que soit la largeur de l'écran ; lui ne prend aucun appui.
    private var mapButton: some View {
        Color.clear
            .aspectRatio(Self.coverRatio, contentMode: .fit)
            .overlay(alignment: .bottomTrailing) {
                Button(action: onMap) {
                    Image(brand: "IconLucideMap")
                        .resizable()
                        .renderingMode(.template)
                        .scaledToFit()
                        .frame(width: 20, height: 20)
                        .foregroundStyle(MemoBookColor.action)
                        // Le rond des visages d'en face, la cible réglementaire.
                        .frame(width: CompanionStack.diameter, height: CompanionStack.diameter)
                        .background(MemoBookColor.surface, in: .circle)
                        .frame(
                            width: MemoBookSpacing.minimumTapTarget,
                            height: MemoBookSpacing.minimumTapTarget
                        )
                        .contentShape(.circle)
                }
                .buttonStyle(CardPressStyle())
                .accessibilityLabel(MapCopy.open)
                // La cible déborde du rond : elle est reprise sur la marge.
                .padding(
                    MemoBookSpacing.xs + 2
                        - (MemoBookSpacing.minimumTapTarget - CompanionStack.diameter) / 2
                )
            }
            .padding(MemoBookSpacing.xs)
    }

    /// Un bout de scotch collé en haut de la carte, comme sur une page de
    /// carnet.
    ///
    /// Trois choses le font lire comme du scotch et pas comme un onglet : il
    /// est **par-dessus** la carte et non derrière, il est **translucide** —
    /// on voit le bord de la carte au travers, c'est ce qui trahit un adhésif —
    /// et il est **de travers**. Ses coins sont à peine adoucis : une bande
    /// coupée aux ciseaux n'a pas de rayon.
    private var tape: some View {
        RoundedRectangle(cornerRadius: 2)
            .fill(MemoBookColor.separator.opacity(0.55))
            .frame(width: 64, height: 22)
            .rotationEffect(.degrees(-5))
            // Il chevauche le bord haut : une moitié sur la carte, une moitié
            // dans le vide.
            .offset(y: -9)
            .padding(.leading, 56)
            .frame(maxWidth: .infinity, alignment: .leading)
            .allowsHitTesting(false)
            .accessibilityHidden(true)
    }

    var body: some View {
        Button(action: onOpen) {
            VStack(alignment: .leading, spacing: MemoBookSpacing.xs) {
                TripCover(trip: trip, aspectRatio: Self.coverRatio)
                    .padding(MemoBookSpacing.xs)

                VStack(alignment: .leading, spacing: MemoBookSpacing.xs) {
                    header
                    titleAndDates
                    Rectangle()
                        .fill(MemoBookColor.hairline)
                        .frame(height: 1)
                    TripStatsRow(stats: trip.stats)

                    if let progress = trip.progress {
                        BrandProgressBar(fraction: progress.fraction, label: progress.summary)
                            .padding(.top, MemoBookSpacing.xs / 2)
                    }
                }
                .padding(.horizontal, MemoBookSpacing.s)
                .padding(.bottom, MemoBookSpacing.s)
            }
            .homeCardHitArea()
        }
        .buttonStyle(CardPressStyle())
        .homeCard()
        // Le contenu est déjà décrit ligne à ligne ; VoiceOver lit une seule
        // fois le voyage, avec son état, plutôt que six éléments séparés.
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(.isButton)
        .overlay(alignment: .top) { mapButton }
        .overlay(alignment: .top) { tape }
    }

    /// Le pays à gauche, l'état à droite — sauf en taille accessible, où la
    /// pastille prend toute la largeur et ne laisserait au nom du pays que de
    /// quoi le couper en deux.
    @ViewBuilder
    private var header: some View {
        if typeSize.isAccessibilitySize {
            VStack(alignment: .leading, spacing: MemoBookSpacing.xs) {
                destinationLabel
                stageBadge
            }
        } else {
            HStack(alignment: .firstTextBaseline, spacing: MemoBookSpacing.xs) {
                destinationLabel
                Spacer(minLength: 0)
                stageBadge
            }
        }
    }

    @ViewBuilder
    private var destinationLabel: some View {
        if let destination = trip.destination {
            DestinationLabel(destination: destination)
        }
    }

    private var stageBadge: some View {
        StageBadge(stage: trip.stage)
    }

    private var titleAndDates: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(trip.title)
                .font(MemoBookFont.heading)
                .foregroundStyle(MemoBookColor.ink)
                .multilineTextAlignment(.leading)
                .fixedSize(horizontal: false, vertical: true)

            if let dates = trip.dateRangeLabel {
                Text(dates)
                    .font(MemoBookFont.label)
                    .foregroundStyle(MemoBookColor.inkMuted)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

/// Un autre voyage en cours : titre et compteurs sur une ligne, sans photo.
struct CompactTripCard: View {
    let trip: Trip
    let onOpen: () -> Void

    var body: some View {
        Button(action: onOpen) {
            VStack(alignment: .leading, spacing: MemoBookSpacing.xs) {
                line

                if let progress = trip.progress {
                    BrandProgressBar(fraction: progress.fraction)
                }
            }
            .padding(MemoBookSpacing.s)
            .homeCardHitArea()
        }
        .buttonStyle(CardPressStyle())
        .homeCard()
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(.isButton)
    }

    private var line: some View {
        HStack(spacing: MemoBookSpacing.s) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(trip.title)
                        .font(MemoBookFont.bodySemibold)
                        .foregroundStyle(MemoBookColor.ink)
                        .multilineTextAlignment(.leading)
                        .fixedSize(horizontal: false, vertical: true)

                    if let dates = trip.dateRangeLabel {
                        Text(dates)
                            .font(MemoBookFont.label)
                            .foregroundStyle(MemoBookColor.inkMuted)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)

                Image(brand: "IconArrowRight")
                    .resizable()
                    .renderingMode(.template)
                    .scaledToFit()
                    .frame(width: MemoBookSpacing.contentIcon, height: MemoBookSpacing.contentIcon)
                    .foregroundStyle(MemoBookColor.ink)
                    // Le rond reste à 44 : le dessin grandit, pas la cible.
                    .padding(MemoBookSpacing.xs - 2)
                    .background(MemoBookColor.background, in: .circle)
            }
    }
}

/// Un voyage à venir (`3125:33113`) : une photo d'attente floutée, le compte à
/// rebours du départ, le titre et les dates — et le scotch qui dépasse en haut.
///
/// **La photo est toujours la même** (Clara, 26/09/2026) : un voyage qui n'a
/// pas commencé n'a pas encore de photo à lui, et une couverture vide se lit
/// comme un manque. C'est celle de la maquette, exportée de Figma
/// (`assets/illustrations/Upcoming Trip Photo.jpg`), et floutée **ici** plutôt
/// qu'à l'export : une retouche du flou ne demande pas un nouvel export.
///
/// Les coins photo (`PhotoCornerMounts`) viennent du même nœud : quatre petits
/// triangles d'encre à 15 %, comme les coins collés d'un album.
struct UpcomingTripCard: View {
    let trip: Trip
    let onOpen: () -> Void
    /// Aujourd'hui, pour le compte à rebours. Un paramètre pour les aperçus et
    /// les tests : le jour qui passe n'a pas à être deviné par la vue.
    var today: Date = .now

    /// Le rapport de la photo dans la maquette : 310 × 193,75.
    private static let photoRatio: CGFloat = 1.6

    var body: some View {
        Button(action: onOpen) {
            VStack(alignment: .leading, spacing: MemoBookSpacing.s) {
                photo
                titleAndDates
            }
            .padding(MemoBookSpacing.s)
            .homeCardHitArea()
        }
        .buttonStyle(CardPressStyle())
        .homeCard()
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(.isButton)
        .overlay(alignment: .top) { tape }
    }

    // MARK: La photo

    /// ⚠️ **La photo est posée en `overlay` d'un cadre vide**, comme celle de
    /// l'écran d'entrée : `scaledToFill` ne se laisse pas contraindre en
    /// largeur, et la carte débordait.
    private var photo: some View {
        let shape = RoundedRectangle(cornerRadius: MemoBookSpacing.cornerRadius)

        return Color.clear
            .aspectRatio(Self.photoRatio, contentMode: .fit)
            .overlay {
                Image(brand: "PhotoUpcomingTrip")
                    .resizable()
                    .scaledToFill()
                    // Un flou large, qui fond la rue en une matière brune comme
                    // sur la maquette — relevé sur son export. `opaque` : sans
                    // lui, le flou fait entrer du transparent par les bords, et
                    // la photo s'éclaircit en liseré.
                    .blur(radius: 16, opaque: true)
            }
            // Le voile qui fait lire le blanc du compte à rebours.
            .overlay { Color.black.opacity(0.18) }
            .overlay { countdown }
            .clipShape(shape)
            .overlay {
                Image(brand: "PhotoCornerMounts")
                    .resizable()
                    .allowsHitTesting(false)
                    .accessibilityHidden(true)
            }
    }

    /// « À VENIR », puis « Départ dans » et le nombre de jours.
    private var countdown: some View {
        VStack(spacing: MemoBookSpacing.xs) {
            Text(UpcomingTripCopy.badge)
                .font(MemoBookFont.microBadge)
                .textCase(.uppercase)
                .padding(.horizontal, MemoBookSpacing.xs)
                .padding(.vertical, 2)
                .overlay {
                    RoundedRectangle(cornerRadius: MemoBookSpacing.xs / 2)
                        .strokeBorder(MemoBookColor.onAction, lineWidth: 1)
                }

            if let days = daysUntilDeparture {
                VStack(spacing: 0) {
                    Text(UpcomingTripCopy.lead)
                        .font(MemoBookFont.headingLight)
                    Text(UpcomingTripCopy.days(days))
                        .font(MemoBookFont.h1)
                        .monospacedDigit()
                }
            }
        }
        .foregroundStyle(MemoBookColor.onAction)
        .multilineTextAlignment(.center)
        .minimumScaleFactor(0.6)
        .lineLimit(1)
        .padding(MemoBookSpacing.s)
    }

    /// Les jours pleins jusqu'au départ, comptés d'un minuit à l'autre : un
    /// départ demain matin est « dans 1 jour », même à 23 h. `nil` sans date
    /// de départ, ou si elle est déjà passée — la pastille parle seule.
    private var daysUntilDeparture: Int? {
        guard let start = trip.startDate else { return nil }
        let calendar = Calendar.current
        let days = calendar.dateComponents(
            [.day],
            from: calendar.startOfDay(for: today),
            to: calendar.startOfDay(for: start)
        ).day
        guard let days, days > 0 else { return nil }
        return days
    }

    // MARK: Le titre

    private var titleAndDates: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(trip.title)
                .font(MemoBookFont.heading)
                .foregroundStyle(MemoBookColor.ink)
                .multilineTextAlignment(.leading)
                .fixedSize(horizontal: false, vertical: true)

            if let dates = trip.dateRangeLabel {
                Text(dates)
                    .font(MemoBookFont.label)
                    .foregroundStyle(MemoBookColor.inkMuted)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    // MARK: Le scotch

    /// Le bout de scotch **centré** qui dépasse du bord haut — celui de la
    /// maquette : droit, translucide, le vert de la marque à 18 % (relevé sur
    /// l'export). Même grammaire que ceux de ``FeaturedTripCard`` et de
    /// ``UpcomingTripInvite`` : par-dessus la carte, à cheval sur son bord.
    private var tape: some View {
        RoundedRectangle(cornerRadius: 2)
            .fill(MemoBookColor.action.opacity(0.18))
            .frame(width: 64, height: 17)
            .offset(y: -7)
            .allowsHitTesting(false)
            .accessibilityHidden(true)
    }
}

/// Les mots de la carte d'un voyage à venir, recopiés de `3125:33113` (R8).
enum UpcomingTripCopy {
    static let badge = "À venir"
    static let lead = "Départ dans"

    static func days(_ count: Int) -> String {
        count == 1 ? "1 jour" : "\(count) jours"
    }
}

/// Un carnet terminé : sa bande de couverture, son titre, et de quoi le faire
/// imprimer quand il est prêt.
struct PastTripCard: View {
    let trip: Trip
    let onOpen: () -> Void
    let onOrderPrint: () -> Void

    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        VStack(alignment: .leading, spacing: MemoBookSpacing.xs) {
            Button(action: onOpen) {
                VStack(alignment: .leading, spacing: MemoBookSpacing.xs) {
                    TripCover(trip: trip, aspectRatio: 5 / 2, showsCompanions: false)
                        .padding(MemoBookSpacing.xs)
                    caption
                        .padding(.horizontal, MemoBookSpacing.s)
                        .padding(.bottom, trip.isPrintable ? 0 : MemoBookSpacing.s)
                }
                .homeCardHitArea()
            }
            .buttonStyle(CardPressStyle())
            .accessibilityElement(children: .combine)
            .accessibilityAddTraits(.isButton)
        }
        .homeCard()
    }

    @ViewBuilder
    private var caption: some View {
        // Le bouton d'impression descend sous le titre dès que le texte a
        // besoin de toute la largeur.
        if typeSize.isAccessibilitySize {
            VStack(alignment: .leading, spacing: MemoBookSpacing.xs) {
                titleAndDates
                printButton
            }
            .padding(.bottom, trip.isPrintable ? MemoBookSpacing.s : 0)
        } else {
            HStack(alignment: .center, spacing: MemoBookSpacing.xs) {
                titleAndDates
                Spacer(minLength: 0)
                printButton
            }
            .padding(.bottom, trip.isPrintable ? MemoBookSpacing.xs : 0)
        }
    }

    private var titleAndDates: some View {
        VStack(alignment: .leading, spacing: 2) {
            HStack(spacing: 6) {
                if let flag = trip.destination?.flag {
                    Text(flag)
                }
                Text(trip.title)
                    .font(MemoBookFont.bodySemibold)
                    .foregroundStyle(MemoBookColor.ink)
                    .multilineTextAlignment(.leading)
                    .fixedSize(horizontal: false, vertical: true)
            }

            if let dates = trip.dateRangeLabel {
                Text(dates)
                    .font(MemoBookFont.label)
                    .foregroundStyle(MemoBookColor.inkMuted)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    @ViewBuilder
    private var printButton: some View {
        if trip.isPrintable {
            // Icône système en attendant l'export Figma de cet écran.
            BrandButton(
                icon: Image(brand: "IconPrinter"),
                style: .soft,
                size: .small,
                action: onOrderPrint
            )
            .accessibilityLabel("Prévisualiser et commander « \(trip.title) »")
        }
    }
}

// MARK: - Pièces communes

/// La pastille d'état d'un voyage.
struct StageBadge: View {
    let stage: TripStage

    var body: some View {
        switch stage {
        case .ongoing, .unknown:
            BrandTagPill("En cours", tone: .outlined, isUppercased: true)
        case .upcoming:
            BrandTagPill("À venir", tone: .info, isUppercased: true)
        case .past:
            EmptyView()
        }
    }
}

/// Le drapeau et le pays, en capitales.
struct DestinationLabel: View {
    let destination: Destination

    var body: some View {
        HStack(spacing: 6) {
            if let flag = destination.flag {
                Text(flag)
                    .font(MemoBookFont.overline)
            }
            Text(destination.name.uppercased())
                .font(MemoBookFont.overline)
                .tracking(MemoBookFont.tracking(12))
                .foregroundStyle(MemoBookColor.ink)
                .fixedSize(horizontal: false, vertical: true)
        }
        .accessibilityElement(children: .combine)
        .accessibilityLabel(destination.name)
    }
}

/// Durée, distance, photos.
///
/// Deux emplois, un seul composant : réparti sur la largeur d'une carte de
/// l'accueil, ou serré à gauche et teinté de blanc sur la photo d'un voyage.
/// Les règles qui comptent — pluriels, unités, empilement en taille accessible
/// — sont les mêmes des deux côtés, et c'est bien pour ça qu'il n'y en a qu'un.
struct TripStatsRow: View {
    let stats: TripStats

    /// Teinte unique de l'icône **et** du texte. `nil` garde le deux-tons de la
    /// carte : icône estompée, texte en encre pleine.
    var tint: Color?

    /// Répartis sur toute la largeur, ou serrés les uns contre les autres.
    var isSpread = true

    @Environment(\.dynamicTypeSize) private var typeSize
    @ScaledMetric(relativeTo: .footnote) private var iconSide: CGFloat = 16

    var body: some View {
        let items = stats.items

        if !items.isEmpty {
            // En taille accessible les trois compteurs ne tiennent plus sur une
            // ligne : ils s'empilent au lieu de se tronquer.
            if typeSize.isAccessibilitySize {
                VStack(alignment: .leading, spacing: MemoBookSpacing.xs / 2) {
                    ForEach(items) { item($0) }
                }
            } else {
                HStack(spacing: isSpread ? MemoBookSpacing.xs : MemoBookSpacing.s) {
                    ForEach(items) { value in
                        item(value)
                        // Un ressort entre chaque compteur, pas après le
                        // dernier : les trois se répartissent sur la largeur
                        // de la carte au lieu de se tasser à gauche.
                        if isSpread, value.id != items.last?.id { Spacer(minLength: 0) }
                    }
                }
            }
        }
    }

    private func item(_ item: TripStatItem) -> some View {
        HStack(spacing: 5) {
            item.kind.icon
                .frame(width: iconSide, height: iconSide)
                .foregroundStyle(tint ?? MemoBookColor.inkMuted)
            Text(item.text)
                .font(MemoBookFont.label)
                .foregroundStyle(tint ?? MemoBookColor.ink)
        }
        .accessibilityElement(children: .combine)
        .accessibilityLabel(item.text)
    }
}

// MARK: - Coque et retour tactile

extension View {
    /// **Toute la carte répond au doigt**, y compris là où elle ne dessine
    /// rien.
    ///
    /// À poser sur le contenu d'un `Button`, *dedans*. Sans ça, le label d'un
    /// bouton n'est touchable qu'aux endroits où il a réellement quelque chose
    /// de dessiné : le vide à droite d'un titre aligné à gauche, la gouttière
    /// entre deux compteurs, la marge sous une barre de progression ne
    /// répondent pas. Une carte de voyage se retrouve alors à moitié morte —
    /// on ouvre le voyage en touchant sa photo, mais pas en touchant son titre,
    /// et on croit que l'app ne marche pas.
    ///
    /// Le `contentShape` de ``homeCard()`` ne suffit pas : il est posé **à
    /// l'extérieur** du bouton, et ne décrit donc que la forme du parent.
    func homeCardHitArea() -> some View {
        frame(maxWidth: .infinity, alignment: .leading)
            .contentShape(.rect(cornerRadius: MemoBookSpacing.largeCornerRadius))
    }

    /// La carte de l'accueil : surface blanche, rayon 20, un filet pour la
    /// décoller du crème du fond.
    func homeCard() -> some View {
        let shape = RoundedRectangle(cornerRadius: MemoBookSpacing.largeCornerRadius)

        return background(MemoBookColor.surface, in: shape)
            .overlay { shape.strokeBorder(MemoBookColor.hairline, lineWidth: 1) }
            .contentShape(shape)
    }
}

/// Une carte s'enfonce légèrement sous le doigt, sans changer d'opacité :
/// c'est du papier, pas un bouton.
struct CardPressStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .scaleEffect(configuration.isPressed ? 0.985 : 1)
            .animation(.smooth(duration: 0.18), value: configuration.isPressed)
    }
}
