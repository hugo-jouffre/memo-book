import MemoBookCore
import MemoBookDesign
import SwiftUI

/// Les étapes du voyage, et les deux filtres qui les trient.
///
/// Chaque filtre est un `Menu` portant un `Picker` : la liste déroulante, les
/// coches, le retour tactile et l'annonce VoiceOver viennent du système. La
/// pastille n'en est que l'étiquette — voir ``BrandFilterChip``.
///
/// **Deux filtres, pas trois.** Il y a eu un filtre « Étapes », lu comme le
/// filtre littéral qu'il annonçait : ne garder qu'une étape de la liste.
/// Retiré par Hugo, 14/09/2026 (T30) — « pour le moment » : filtrer une liste
/// sur un seul de ses éléments n'a pas trouvé son sens.
struct TripStepsSection: View {
    @Bindable var model: TripHomeModel
    let onOpenStep: (TripStep) -> Void
    let onValidateStep: (TripStep) -> Void
    /// La croix du tiroir : l'écran demande confirmation (T235).
    var onDeleteStep: (TripStep) -> Void = { _ in }

    /// **Où le haut de chaque carte se trouve à l'écran** (T294), pour le
    /// rail des jours. Muet par défaut : les aperçus n'ont pas de rail.
    var onStepTop: (String, CGFloat) -> Void = { _, _ in }

    private var detail: TripDetail? { model.detail }

    /// Le voyage a au moins une étape. **Sans étape, pas de filtres** : deux
    /// pastilles présentes mais inertes disaient « appuie ici » à quelqu'un qui
    /// n'avait rien à trier — logique, et désagréable (Hugo, 14/09/2026). Elles
    /// arrivent avec la première étape.
    private var hasSteps: Bool { !(detail?.steps ?? []).isEmpty }

    var body: some View {
        VStack(alignment: .leading, spacing: MemoBookSpacing.s) {
            if hasSteps {
                filters
            }
            steps
        }
    }

    // MARK: - Filtres

    /// Une bande qui défile : sur un petit écran, deux pastilles, leurs
    /// chevrons et « Tout afficher » ne tiennent pas toujours sur une ligne, et
    /// les serrer les rendrait illisibles.
    private var filters: some View {
        ScrollView(.horizontal) {
            HStack(spacing: MemoBookSpacing.xs) {
                countryFilter
                transportFilter

                if model.hasActiveFilter {
                    BrandButton("Tout afficher", style: .link, action: model.clearFilters)
                        .font(MemoBookFont.label)
                }
            }
        }
        .scrollIndicators(.hidden)
        // La bande prend toute la largeur de l'écran et ses pastilles s'alignent
        // sur la colonne : la dernière peut donc sortir par le bord au lieu de
        // buter sur une marge.
        //
        // ⚠️ **Une marge de contenu, pas un `padding` sous un
        // `scrollClipDisabled`.** C'est ce que faisait cette bande, et une
        // pastille qui sortait par la gauche continuait d'être dessinée
        // **au-delà du bord** : le vert d'un filtre posé bavait jusqu'à
        // l'extrême bord de la dalle et par-dessus tout ce qui traînait là.
        // `contentMargins` place le contenu au même endroit, mais ce qui sort
        // de la bande est **rogné**.
        .contentMargins(.horizontal, MemoBookSpacing.screenMargin, for: .scrollContent)
        // Et ce qui sort par un bord s'y **efface** au lieu d'être tranché à la
        // verticale — voir ``brandHorizontalFade``.
        .brandHorizontalFade()
    }

    @ViewBuilder
    private var countryFilter: some View {
        let countries = detail?.countries ?? []

        Menu {
            Picker("Pays", selection: $model.country) {
                Text("Tous les pays").tag(String?.none)
                ForEach(countries, id: \.name) { destination in
                    Text(destination.flag.map { "\($0)  \(destination.name)" } ?? destination.name)
                        .tag(String?.some(destination.name))
                }
            }
        } label: {
            BrandFilterChip(
                model.country ?? "Pays",
                icon: Image(systemName: "flag"),
                isActive: model.country != nil
            )
        }
        .disabled(countries.isEmpty)
    }

    @ViewBuilder
    private var transportFilter: some View {
        let transports = detail?.transports ?? []

        Menu {
            Picker("Transports", selection: $model.transport) {
                Text("Tous les transports").tag(TripTransport?.none)
                ForEach(transports, id: \.self) { transport in
                    Text(transport.displayName).tag(TripTransport?.some(transport))
                }
            }
        } label: {
            BrandFilterChip(
                model.transport?.displayName ?? "Transports",
                // Un train, et non le symbole système « bifurcation » qui
                // tenait la place : celui-ci ne se dessinait tout simplement
                // pas, et la pastille gardait un trou à gauche de son libellé.
                // Aucune icône de transport dans le jeu de marque — voir
                // ``LucideIcon``.
                icon: LucideIcon.image("train-front"),
                isActive: model.transport != nil
            )
        }
        .disabled(transports.isEmpty)
    }

    // MARK: - La liste

    @ViewBuilder
    private var steps: some View {
        let visible = model.visibleSteps

        if visible.isEmpty {
            // Deux vides très différents : un voyage qui n'a rien à raconter, et
            // un filtre qui ne laisse rien passer. Aucun des deux n'est
            // maquetté — voir la fiche écran.
            if model.hasActiveFilter {
                TripStepsEmptyState(
                    title: "Aucune étape ne correspond",
                    message: "Enlève un filtre pour revoir tout le voyage.",
                    action: ("Tout afficher", model.clearFilters)
                )
            } else {
                TripStepsEmptyState(
                    title: "Le voyage commence ici",
                    message: "Raconte ta première journée : MemoBook en fera une étape.",
                    action: nil
                )
            }
        } else {
            LazyVStack(spacing: MemoBookSpacing.s) {
                ForEach(visible) { step in
                    TripStepCard(
                        step: step,
                        onOpen: { onOpenStep(step) },
                        onValidate: { onValidateStep(step) },
                        onDelete: model.canDeleteMemories(of: step) ? { onDeleteStep(step) } : nil,
                        // « Séparer ces récits » : seulement sur une étape que
                        // la rédaction a réunie (28/10/2026).
                        onSeparate: model.canSeparateStories(of: step)
                            ? { model.separateStories(of: step) }
                            : nil,
                        onTop: { top in onStepTop(step.id, top) }
                    )
                }
            }
            .padding(.horizontal, MemoBookSpacing.screenMargin)
        }
    }
}

/// **« Séparer ces récits »** — le geste du tiroir d'une étape que la
/// rédaction a réunie (Hugo, 28/10/2026).
///
/// ⚠️ **Aucune maquette ne le dessine** : il reprend le tiroir existant et son
/// vocabulaire, et reste à valider dans Figma.
enum SeparateStepCopy {
    /// Le libellé du geste, lu par VoiceOver et affiché dans le tiroir.
    static let action = "Séparer ces récits"
}

/// Une étape : sa vignette, son rang, ses dates, et qui y était.
///
/// **Son tiroir** — le glissé vers la gauche, le même que les cartes de
/// l'accueil (`BrandSwipeDrawer`) — porte deux gestes :
///
/// - **la croix**, en premier sous le doigt comme sur l'accueil : elle efface
///   les souvenirs de l'étape, après confirmation (T235, Hugo, 06/10/2026) ;
/// - **« Valider cette étape »**, tant qu'elle ne l'est pas. Une fois validée,
///   une coche discrète le dit à la place — même parti pris que « Ça me
///   convient » sur un souvenir (`ChatBubbles`).
/// - **« Séparer ces récits »** (Hugo, 28/10/2026), seulement sur une étape
///   qui en réunit plusieurs : la rédaction les a jugés inséparables, et c'est
///   le voyageur qui tranche en dernier.
struct TripStepCard: View {
    let step: TripStep
    let onOpen: () -> Void
    let onValidate: () -> Void
    /// `nil` : rien à effacer qu'on sache désigner — pas de croix.
    var onDelete: (() -> Void)? = nil

    /// `nil` : l'étape ne réunit qu'un récit, il n'y a rien à séparer.
    var onSeparate: (() -> Void)? = nil

    /// **Où le haut de cette carte se trouve à l'écran** (T294), pour le rail
    /// des jours. Sans objet partout ailleurs, d'où le défaut muet.
    var onTop: (CGFloat) -> Void = { _ in }

    @Environment(\.dynamicTypeSize) private var typeSize
    @ScaledMetric(relativeTo: .body) private var thumbnailSide: CGFloat = 76

    /// **Un `GeometryReader` en fond plutôt qu'une `PreferenceKey`** : la
    /// lecture reste sur l'acteur principal, là où `onPreferenceChange`
    /// demanderait une closure `Sendable` pour toucher à un `@State` — c'est
    /// le choix déjà fait dans `BrandSheet`.
    private var positionReader: some View {
        GeometryReader { proxy in
            let top = proxy.frame(in: .named(TripScreenSpace.name)).minY
            Color.clear
                .onAppear { onTop(top) }
                .onChange(of: top) { _, nouveau in onTop(nouveau) }
        }
    }

    private var swipeActions: [BrandSwipeAction] {
        var actions: [BrandSwipeAction] = []
        if let onDelete {
            actions.append(
                BrandSwipeAction(
                    icon: "IconCross",
                    tint: MemoBookColor.error,
                    label: DeleteStepCopy.action(step: step.title),
                    action: onDelete
                )
            )
        }
        if step.validatedAt == nil {
            actions.append(
                BrandSwipeAction(
                    icon: "IconLucideCheck",
                    tint: MemoBookColor.valid,
                    label: "Valider cette étape",
                    action: onValidate
                )
            )
        }
        if let onSeparate {
            actions.append(
                BrandSwipeAction(
                    // ⚠️ `IconLayers` faute de ciseaux dans le jeu de marque :
                    // des calques qu'on écarte disent à peu près la même
                    // chose. À reprendre quand Figma dessinera le geste.
                    icon: "IconLayers",
                    tint: MemoBookColor.action,
                    label: SeparateStepCopy.action,
                    action: onSeparate
                )
            )
        }
        return actions
    }

    var body: some View {
        BrandSwipeDrawer(actions: swipeActions) {
            card
        }
        .background(positionReader)
    }

    private var card: some View {
        Button(action: onOpen) {
            content
                .padding(MemoBookSpacing.xs + 2)
                // ⚠️ **Toute la carte se touche, pas seulement ce qui est
                // dessiné** (Hugo, 03/11/2026 : « seul le bouton flèche vers
                // la droite fonctionne à 100 % »). Le `contentShape` de
                // ``homeCard()`` est posé *autour* du bouton : il ne dit rien
                // de la zone sensible de son libellé, qui ne suivait donc que
                // les glyphes du texte et le rond plein de la flèche — entre
                // les deux, le doigt tombait dans le vide. C'est exactement ce
                // que ``homeCardHitArea()`` règle, et que les cartes de
                // l'accueil appellent toutes.
                .homeCardHitArea()
        }
        .buttonStyle(CardPressStyle())
        .homeCard()
        .accessibilityElement(children: .combine)
        // Dite, et non seulement montrée : la carte ne dessine plus les
        // co-voyageurs (ils se répétaient d'une étape à l'autre), mais les
        // retirer de l'écran ne doit pas les retirer de l'oreille.
        .accessibilityLabel(step.spokenLabel)
        .accessibilityAddTraits(.isButton)
    }

    @ViewBuilder
    private var content: some View {
        // En taille accessible, la vignette passe au-dessus : lui garder sa
        // colonne ne laisserait au texte que deux mots de large.
        if typeSize.isAccessibilitySize {
            VStack(alignment: .leading, spacing: MemoBookSpacing.xs) {
                thumbnail
                text
                openMark
            }
        } else {
            HStack(spacing: MemoBookSpacing.s) {
                thumbnail
                text
                Spacer(minLength: MemoBookSpacing.xs)
                openMark
            }
        }
    }

    /// La vignette de l'étape : sa photo publiée, sinon sa première photo
    /// racontée — servie sans session (`routes/tripPhotos.ts`), comme la
    /// couverture du voyage.
    ///
    /// ``RemoteImage`` et non `AsyncImage` (Hugo, 03/11/2026) : c'est la même
    /// classe de photo publique que la couverture, et `AsyncImage` repart de
    /// zéro à chaque reconstruction — la liste des étapes repassait par son
    /// motif à chaque défilement. Voir ``RemoteImage``.
    private var thumbnail: some View {
        RemoteImage(url: step.photoUrl) {
            TripCoverPlaceholder(seed: step.id)
        }
        .frame(width: thumbnailSide, height: thumbnailSide)
        .clipShape(.rect(cornerRadius: MemoBookSpacing.cornerRadius))
        .overlay(alignment: .topLeading) { flag }
        .accessibilityHidden(true)
    }

    /// Le drapeau du pays, posé dans le coin de la vignette. Il se déduit du
    /// code pays — aucun serveur n'a d'emoji à stocker.
    @ViewBuilder
    private var flag: some View {
        if let flag = step.destination?.flag {
            Text(flag)
                .font(MemoBookFont.caption)
                .padding(3)
                .background(MemoBookColor.surface.opacity(0.9), in: .circle)
                .padding(5)
        }
    }

    /// `nil` quand l'étape n'a ni temps relevé ni température : la ligne ne
    /// réserve alors aucune place (voir ``WeatherIcon``).
    private var weather: WeatherIcon? {
        WeatherIcon(weatherKey: step.weatherKey, temperatureC: step.temperatureC)
    }

    /// **Quand on y était, et ce que ça faisait** (T263, Hugo — « chaque
    /// étape devrait porter sa date et sa température, avec une petite icône
    /// météo »). Les deux vont ensemble : ils disent la même chose du séjour.
    ///
    /// ⚠️ **Empilés aux tailles accessibles**, comme tout ce que l'app pose
    /// côte à côte (`ios/CLAUDE.md`). À AX3 la plage de dates se casse déjà
    /// sur trois lignes, et la météo gardée à côté se retrouvait au milieu du
    /// pavé, derrière un point qui ne séparait plus rien. Vu au simulateur,
    /// pas déduit.
    ///
    /// Le point ne paraît donc qu'en ligne, et seulement entre deux choses à
    /// séparer : une étape sans dates ne doit pas commencer par lui.
    @ViewBuilder
    private var dateAndWeather: some View {
        let dates = step.dateRangeLabel

        if dates != nil || weather != nil {
            if typeSize.isAccessibilitySize {
                VStack(alignment: .leading, spacing: 2) {
                    if let dates { dateText(dates) }
                    weather
                }
            } else {
                HStack(spacing: MemoBookSpacing.xs / 2) {
                    if let dates { dateText(dates) }
                    if weather != nil, dates != nil {
                        dateText("·").accessibilityHidden(true)
                    }
                    weather
                }
            }
        }
    }

    private func dateText(_ value: String) -> some View {
        Text(value)
            .font(MemoBookFont.label)
            .foregroundStyle(MemoBookColor.inkMuted)
    }

    private var text: some View {
        VStack(alignment: .leading, spacing: 2) {
            // Deux écarts, et pas un seul : la pastille a besoin d'air
            // (`xs`), la coche doit rester collée au titre qu'elle valide
            // (`xs / 2`). Un écart unique donnait « ①Trastevere » collés aux
            // tailles accessibles, où la pastille grandit avec le texte.
            HStack(spacing: MemoBookSpacing.xs) {
                // Le numéro quitte le titre pour sa pastille : la ligne dit
                // alors **où on était**, et non « Etape n°3 » trois fois de
                // suite (Hugo, 25/10/2026). Sans nom, il reste dans le
                // titre — la pastille ne doublerait rien d'autre que lui.
                if step.name != nil {
                    BrandTagPill("\(step.number)", tone: .info, shrinksToFit: true)
                }

                HStack(spacing: MemoBookSpacing.xs / 2) {
                Text(step.title)
                    .font(MemoBookFont.bodySemibold)
                    .foregroundStyle(MemoBookColor.ink)

                if step.validatedAt != nil {
                    Image(brand: "IconLucideCheck")
                        .resizable()
                        .renderingMode(.template)
                        .scaledToFit()
                        .frame(width: MemoBookSpacing.s, height: MemoBookSpacing.s)
                        .foregroundStyle(MemoBookColor.valid)
                        .accessibilityHidden(true)
                }
                }
            }

            dateAndWeather

            // ⚠️ **Plus de ligne « avec Fanny »** (Hugo, 25/10/2026 — « la
            // ville à la place du co-voyageur répété »). Les co-voyageurs d'un
            // voyage sont presque toujours les mêmes d'une étape à l'autre :
            // la ligne disait le même nom sur chaque carte, et poussait la
            // seule information qui change — le lieu — hors de la ligne de
            // titre. Ils restent lus par VoiceOver (``accessibilityLabel``) et
            // visibles dans l'étape, où ils peuvent différer — voir
            // ``TripStep/spokenLabel``.
        }
        .multilineTextAlignment(.leading)
        .fixedSize(horizontal: false, vertical: true)
    }

    /// Le rond fléché de la carte de découverte, repris tel quel : c'est déjà
    /// le signe « ça s'ouvre » de l'app.
    private var openMark: some View {
        Image(brand: "IconArrowRight")
            .resizable()
            .renderingMode(.template)
            .scaledToFit()
            .frame(width: MemoBookSpacing.m, height: MemoBookSpacing.m)
            .foregroundStyle(MemoBookColor.ink)
            .padding(MemoBookSpacing.xs + 2)
            .background(MemoBookColor.background, in: .circle)
            .accessibilityHidden(true)
    }
}

/// Ce qu'on montre quand la liste est vide. Non maquetté : une phrase qui dit
/// quoi faire vaut mieux qu'un trou.
private struct TripStepsEmptyState: View {
    let title: String
    let message: String
    let action: (title: String, perform: () -> Void)?

    var body: some View {
        VStack(spacing: MemoBookSpacing.xs) {
            Text(title)
                .font(MemoBookFont.bodySemibold)
                .foregroundStyle(MemoBookColor.ink)

            Text(message)
                .font(MemoBookFont.label)
                .foregroundStyle(MemoBookColor.inkMuted)
                .multilineTextAlignment(.center)
                .fixedSize(horizontal: false, vertical: true)

            if let action {
                BrandButton(action.title, style: .link, action: action.perform)
                    .padding(.top, MemoBookSpacing.xs)
            }
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, MemoBookSpacing.l)
        .padding(.horizontal, MemoBookSpacing.s)
        .homeCard()
        .padding(.horizontal, MemoBookSpacing.screenMargin)
    }
}

// MARK: - Mise en forme

extension TripStep {
    /// **Le lieu**, sinon le titre de son récit ou son pays (T351,
    /// ``TripStep/fallbackTitle``). `nil` quand on ne sait rien de tout ça.
    var name: String? { placeName ?? fallbackTitle }

    /// **Son nom**, et « Etape n°1 » seulement quand l'étape n'en a pas
    /// (Hugo, 25/10/2026 : « la ville à la place du co-voyageur répété »).
    ///
    /// Le numéro part alors dans sa pastille, à gauche du titre : une liste
    /// d'étapes doit se lire comme un itinéraire — Paros, Naxos, Santorin —,
    /// pas comme une numérotation.
    ///
    /// ⚠️ Sans accent sur le E dans le repli : c'est la copie de la maquette,
    /// recopiée telle quelle (R8). Signalée dans la fiche écran.
    var title: String { name ?? "Etape n°\(number)" }

    /// Les dates de l'étape, avec l'année écrite une seule fois. Même règle que
    /// celles d'un voyage.
    var dateRangeLabel: String? {
        switch (startDate, endDate) {
        case let (start?, end?) where start < end:
            (start..<end).formatted(.interval.day().month(.abbreviated).year())
        case let (start?, _):
            start.formatted(.dateTime.day().month(.abbreviated).year())
        case (nil, let end?):
            end.formatted(.dateTime.day().month(.abbreviated).year())
        case (nil, nil):
            nil
        }
    }

    /// « avec Mila », « avec Léa et Tom ». La liste est assemblée par le
    /// système : c'est lui qui sait mettre « et » en français et « and »
    /// ailleurs.
    /// Ce que VoiceOver lit d'une carte d'étape : le numéro, le nom, les
    /// dates, et **les co-voyageurs que la carte ne dessine plus**.
    ///
    /// Une carte dit moins qu'avant à l'œil, pour qu'on la parcoure ; elle ne
    /// doit pas dire moins à l'oreille, où rien ne se parcourt.
    var spokenLabel: String {
        var dit = ["Étape \(number)", name].compactMap(\.self)
        if let dateRangeLabel { dit.append(dateRangeLabel) }
        if let companionsLabel { dit.append(companionsLabel) }
        if validatedAt != nil { dit.append("validée") }
        return dit.joined(separator: ", ")
    }

    var companionsLabel: String? {
        guard !companions.isEmpty else { return nil }
        let names = companions.map { $0.name.firstNameOnly }.formatted(.list(type: .and))
        return "avec \(names)"
    }
}

extension String {
    /// Le prénom seul : sur une carte d'étape, « avec Mila Fontaine et Tom
    /// Marchand » prend deux lignes pour ne rien dire de plus.
    fileprivate var firstNameOnly: String {
        split(separator: " ").first.map(String.init) ?? self
    }
}
