import MemoBookCore
import MemoBookDesign
import SwiftUI

/// Les paramètres d'un voyage : tout ce qui se règle sur le carnet sans quitter
/// le voyage.
///
/// On y arrive par la roue crantée, posée au même endroit sur les deux écrans
/// du voyage — son accueil et la conversation. C'est voulu : les réglages
/// appartiennent au **voyage**, pas à l'écran depuis lequel on les ouvre.
///
/// **L'écran ne contient aucun contenu.** Nom, dates, rythme, co-voyageurs,
/// solde : tout vient du ``TripSettings`` que porte ``TripSettingsModel``. Ce
/// qui est écrit ici, ce sont les intitulés — et ils viennent tous de
/// ``BookCopy/Settings``.
///
/// **Il ne navigue pas.** Les lignes ouvrent des feuilles ou remontent une
/// intention à ``RootView``, qui seul tient la pile.
public struct TripSettingsView: View {
    private let onIntent: (TripSettingsIntent) -> Void

    @State private var model: TripSettingsModel

    /// La feuille ouverte, s'il y en a une. Six lignes de l'écran en ouvrent
    /// une désormais ; les autres remontent toujours une intention à
    /// ``RootView``, qui seul tient la pile.
    @State private var sheet: TripSettingsSheet?

    /// Le paywall, en plein écran par-dessus les réglages — ouvert par
    /// « Passer en illimité » dans la feuille du crédit du jour, **après**
    /// l'avoir refermée : une feuille ne s'empile pas sur une autre.
    ///
    /// Présenté ici plutôt que remonté à ``RootView`` : c'est le motif de
    /// l'accueil du voyage et du profil, et une intention qui remonte pour
    /// redescendre aussitôt n'apprendrait rien à personne.
    @State private var showsPaywall = false

    /// L'abonnement tel que la session le connaît : la version du paywall à
    /// montrer, et le geste d'achat qui rend la ligne « Illimité » tout de
    /// suite. `nil` dans un aperçu isolé.
    @Environment(\.subscriptionSession) private var subscriptionSession

    /// La feuille qui confirme la suppression du voyage — une feuille de
    /// l'app, comme celle du compte, et non une alerte : le paragraphe qui dit
    /// ce qui part mérite sa place.
    @State private var isConfirmingDeletion = false

    /// La confirmation avant d'effacer la conversation. Une seconde feuille
    /// et non un second temps de la première : les deux gestes ne se suivent
    /// jamais, et chacun a sa porte.
    @State private var isConfirmingConversationClearing = false

    @Environment(\.dismiss) private var dismiss

    /// - Parameter opening: la feuille à ouvrir dès l'arrivée — celle des
    ///   co-voyageurs quand on vient du « + » de l'accueil du voyage. `nil`
    ///   depuis la roue crantée.
    public init(
        model: TripSettingsModel,
        opening: TripSettingsSheet? = nil,
        onIntent: @escaping (TripSettingsIntent) -> Void
    ) {
        _model = State(initialValue: model)
        _sheet = State(initialValue: opening)
        self.onIntent = onIntent
    }

    public var body: some View {
        ScrollView {
            // **L'écran se dessine tout de suite, entier.** Il n'attend rien de
            // tout ça : ses intitulés, ses groupes et ses lignes appartiennent à
            // l'app. Seules les valeurs viennent du réseau, et elles seules
            // portent une barre d'attente — voir ``BrandSkeleton``.
            VStack(alignment: .leading, spacing: MemoBookSpacing.m) {
                BrandScreenHeader(title: BookCopy.Settings.title)

                adventureSection
                quickAccessSection

                if let message = model.errorMessage {
                    // Le constat, le conseil, et les deux gestes : réessayer,
                    // ou nous écrire. Un 500 nu disait « Erreur interne du
                    // serveur » et rien d'autre (Hugo, 15/09/2026).
                    ErrorBanner(
                        message: message,
                        advice: model.errorAdvice,
                        retry: { Task { await model.load() } },
                        help: { onIntent(.openHelp) }
                    )
                }

                helpLink

                // **Les deux suppressions vont ensemble** (Hugo, 19/09/2026) :
                // à 24 pt, elles se lisaient comme deux blocs sans rapport, au
                // milieu de rien. Douze les rapprochent en un groupe, et les
                // deux gardent leur cible de 44 pt — il en faut assez pour ne
                // pas supprimer un voyage en visant la conversation.
                VStack(spacing: MemoBookSpacing.snug) {
                    clearConversationLink
                    // **Pas même montrée à un co-voyageur** (T233, Hugo,
                    // 06/10/2026) — contrairement à la conversation, qui
                    // pâlit et s'explique : il n'y a rien à lui expliquer,
                    // supprimer le récit de tout le monde n'est pas à lui.
                    if canDelete {
                        deleteLink
                    }
                }

                #if DEBUG
                    TripSettingsDebugPanel(model: model)
                #endif
            }
            // Les valeurs se posent en douceur quand elles arrivent, au lieu de
            // remplacer les barres d'attente d'un coup sec.
            .animation(.snappy(duration: 0.25), value: model.settings == nil)
            // **Et quand elles changent, ça se voit.** L'écran s'ouvre sur ce
            // qu'on avait en cache ; si le serveur dit autre chose, trente
            // valeurs bougent en silence sous les yeux de quelqu'un qui lisait.
            // Le balayage et la pastille le disent — voir `BrandRefreshFlash`.
            .brandRefreshFlash(model.freshness.isUpdated)
            // Les valeurs elles-mêmes se remplacent en fondu chiffré plutôt que
            // d'un coup : c'est ce qui rend le changement lisible au lieu de le
            // rendre surprenant.
            .animation(.smooth(duration: 0.35), value: model.settings)
            .padding(.horizontal, MemoBookSpacing.screenMargin)
            .padding(.top, MemoBookSpacing.xs)
            .padding(.bottom, MemoBookSpacing.l)
        }
        .scrollIndicators(.hidden)
        .background(MemoBookColor.background.ignoresSafeArea())
        // L'écran dessine son propre en-tête, comme la maquette : la flèche et
        // le titre partagent une ligne, à la marge de la colonne.
        // Le nom du voyage se corrige sur place : la barre qui range le
        // clavier, la même que sur le profil.
        .brandKeyboardDismissBar()
        .brandHiddenNavigationBar()
        // Le crème de la marque ne se retourne pas en sombre — voir
        // `MemoBookColor`.
        .environment(\.colorScheme, .light)
        .task { await model.load() }
        .brandLongWait(model.isLoading)
        .brandSheet(item: $sheet) { destination in
            switch destination {
            case .dates: TripDatesSheet(model: model)
            case .pace: TripPaceSheet(model: model)
            case .notifications: TripNotificationsSheet(model: model)
            case .theme: TripThemeSheet(model: model)
            case .companions: TripInviteSheet(model: model)
            case .redaction: RedactionMannerSheet(model: model)
            case .dailyCredit:
                DailyCreditSheet(
                    model: model,
                    onSubscribe: {
                        sheet = nil
                        showsPaywall = true
                    },
                    // « Résilier » (Hugo, 27/10/2026) : la feuille referme,
                    // et « Mon abonnement » prend la suite — c'est là que la
                    // résiliation se fait, en trois confirmations. Une feuille
                    // ne s'empile pas sur une autre, même motif que le paywall
                    // juste au-dessus.
                    onCancelSubscription: {
                        sheet = nil
                        onIntent(.manageSubscription)
                    }
                )
            }
        }
        .fullScreenCover(isPresented: $showsPaywall) {
            PaywallView(
                subscription: .offer,
                variant: subscriptionSession?.paywallVariant ?? .firstTime,
                previewMemoId: model.settings?.tripId,
                onSubscribe: {
                    subscriptionSession?.record(isSubscribed: true)
                    showsPaywall = false
                    // Le geste a déjà rendu la ligne « Illimité » (voir
                    // ``SubscriptionSession/applied(to:)``) ; les réglages
                    // relus le font dire au serveur, qui seul sait que
                    // l'achat est passé.
                    Task { await model.load() }
                }
            )
        }
        .brandSheet(isPresented: $isConfirmingConversationClearing) {
            ClearConversationSheet(
                isClearing: model.isClearingConversation,
                errorMessage: model.errorMessage,
                onKeep: { isConfirmingConversationClearing = false },
                onClear: {
                    Task {
                        // On reste sur les réglages : c'est le fil, en
                        // dessous dans la pile, qui se vide — et c'est lui
                        // qu'on retrouve en revenant.
                        if await model.clearConversation() {
                            isConfirmingConversationClearing = false
                        }
                    }
                }
            )
        }
        .brandSheet(isPresented: $isConfirmingDeletion) {
            DeleteTripSheet(
                tripName: model.settings?.name,
                isDeleting: model.isDeleting,
                errorMessage: model.errorMessage,
                onKeep: { isConfirmingDeletion = false },
                onDelete: {
                    Task {
                        // Le voyage n'existe plus : l'app ne peut que revenir
                        // à l'accueil, et c'est `RootView` qui vide la pile.
                        if await model.delete() {
                            isConfirmingDeletion = false
                            onIntent(.tripDeleted)
                        }
                    }
                }
            )
        }
    }

    // MARK: - Gère ton aventure

    private var adventureSection: some View {
        let settings = model.settings
        let isLoading = model.isLoading

        return VStack(alignment: .leading, spacing: MemoBookSpacing.snug) {
            sectionTitle(BookCopy.Settings.adventureSection)

            // Le nom a **sa carte**, et ce n'est pas un oubli de la maquette :
            // c'est une valeur qu'on vient chercher du regard, pas un réglage.
            // La carte de la cagnotte, à côté, est partie avec elle (Hugo,
            // 06/10/2026, T230).
            // Le nom se corrige **sur la ligne**, comme le téléphone du profil :
            // toucher ouvre le clavier, sortir du champ enregistre, la coche
            // verte accuse réception (Hugo, 18/09/2026). Il menait avant à une
            // intention que personne ne routait — la ligne s'ouvrait sur rien.
            BrandRowGroup {
                BrandRow(
                    BookCopy.Settings.name,
                    text: nameBinding,
                    isValueLoading: isLoading,
                    isConfirmed: model.justSaved == .name
                )
            }

            // **Le crédit du jour, toujours visible** (Hugo, 03/10/2026). Ce
            // n'est plus un garde-fou discret qu'on ne remarque qu'au seuil :
            // c'est le levier de l'abonnement. Un non-abonné y lit en
            // permanence ce que le voyage peut encore raconter aujourd'hui, la
            // jauge comprise ; un abonné y lit « Illimité ». Sans crédit servi
            // (un serveur plus ancien), la ligne se tait plutôt que d'inventer.
            if let credit = dailyCredit {
                // **« Résilier » est passé dans la feuille** (Hugo,
                // 27/10/2026) : il était sous cette ligne, il prend désormais
                // la place de « Fermer » dans la modale que la ligne ouvre —
                // voir ``DailyCreditSheet``. Les réglages n'ont plus de bouton
                // rouge posé au milieu de leurs lignes.
                DailyCreditRow(credit: credit) { sheet = .dailyCredit }
            }

            BrandRowGroup {
                BrandRow(
                    BookCopy.Settings.dates,
                    value: settings?.dateRangeLabel ?? BookCopy.Settings.noValue,
                    isValueLoading: isLoading,
                    action: { sheet = .dates }
                )
                BrandRow(
                    BookCopy.Settings.pace,
                    value: settings?.narrationPace?.displayName ?? BookCopy.Settings.noValue,
                    isValueLoading: isLoading,
                    action: { sheet = .pace }
                )
                BrandRow(BookCopy.Settings.notifications, isOn: notificationsBinding)
                BrandRow(BookCopy.Settings.manageNotifications) { sheet = .notifications }
                BrandRow(
                    BookCopy.Settings.companions,
                    value: settings?.companionsLabel ?? BookCopy.Settings.noValue,
                    isValueLoading: isLoading,
                    action: { sheet = .companions }
                )
            }
            // Le groupe attend **le temps de la lecture**, et pas plus : les
            // interrupteurs agissent, et les basculer sur des réglages pas
            // encore lus enverrait un état qu'on n'a pas. Mais une lecture qui a
            // échoué ne doit pas geler l'écran — les lignes rouvraient leurs
            // feuilles quand même, elles ne le pouvaient plus derrière un 500
            // (Hugo, 15/09/2026) ; une bascule sans réglages, elle, reste sans
            // effet (le modèle la refuse).
            .disabled(model.isLoading)

            BrandRowGroup {
                BrandRow(
                    BookCopy.Settings.theme,
                    value: settings?.theme ?? BookCopy.Settings.noValue,
                    isValueLoading: isLoading,
                    action: { sheet = .theme }
                )
                BrandRow(BookCopy.Settings.publicGallery, isOn: galleryBinding)
            }
            .disabled(model.isLoading)

            BrandRowGroup {
                BrandRow(
                    BookCopy.Settings.style,
                    value: settings?.styleSummary ?? BookCopy.Settings.noValue,
                    isValueLoading: isLoading,
                    action: { onIntent(.openCustomisation) }
                )
                // **La manière d'être rédigé**, juste sous le style (T292) :
                // l'une dit comment le livre se dessine, l'autre comment il
                // s'écrit. La ligne se montre à tout le monde — c'est la
                // feuille qui pâlit ses options pour qui n'est pas abonné.
                BrandRow(
                    BookCopy.Settings.redaction,
                    value: redactionLabel,
                    isValueLoading: isLoading,
                    action: { sheet = .redaction }
                )
            }

            // **À venir** (Hugo, 08/10/2026), comme les connecteurs du
            // profil : rien ne se branche encore (T76). La carte se montre
            // dans la version livrée — elle ne vivait qu'en Debug depuis le
            // 29/09 —, pâlie, sa pastille sur le coin, et ne répond pas au
            // doigt.
            TricountCallout(
                connected: settings?.tricountLabel,
                isLoading: isLoading,
                action: { onIntent(.connectTricount) }
            )
            .brandComingSoon()
            .padding(.top, MemoBookSpacing.xs)
        }
    }

    // MARK: - Accès rapide

    private var quickAccessSection: some View {
        VStack(alignment: .leading, spacing: MemoBookSpacing.snug) {
            sectionTitle(BookCopy.Settings.quickAccessSection)

            PdfPreviewRow(action: { onIntent(.openBookPreview) })

            // « Commander le carnet » ouvre le tunnel de commande, toujours :
            // c'est lui qui sait dire s'il y a un carnet à imprimer, et une
            // ligne qui ne mène nulle part se lit comme une ligne cassée (Hugo,
            // 15/09/2026). Elle attendait un `isPrintable` que l'écran ne peut
            // pas lire quand les réglages ne chargent pas.
            BrandRowGroup {
                BrandRow(BookCopy.Settings.order) { onIntent(.orderBook) }
            }
        }
    }

    private func sectionTitle(_ title: String) -> some View {
        Text(title)
            .font(MemoBookFont.sectionOverline)
            .foregroundStyle(MemoBookColor.inkMuted)
            .textCase(.uppercase)
            .accessibilityAddTraits(.isHeader)
    }

    /// Le crédit servi avec les réglages, relu avec le dernier geste de la
    /// session : la ligne passe à « Illimité » dès l'achat, avant même que les
    /// réglages soient relus.
    private var dailyCredit: DailyCredit? {
        // Par le modèle, qui recharge le crédit d'hier passé minuit.
        let served = model.dailyCredit
        return subscriptionSession?.applied(to: served) ?? served
    }

    private var helpLink: some View {
        BrandButton(
            BookCopy.Settings.help,
            style: .link,
            isSubdued: true,
            fillsWidth: true
        ) {
            onIntent(.openHelp)
        }
    }

    /// « Supprimer la conversation », juste au-dessus du voyage — à l'encre et
    /// avec la bulle, sur le dessin de « Me déconnecter » : c'est un geste qui
    /// se rattrape moins qu'un réglage et plus qu'une suppression de voyage,
    /// et deux croix rouges l'une sur l'autre auraient dit deux fois la même
    /// chose (Hugo, 17/09/2026).
    private var clearConversationLink: some View {
        VStack(spacing: MemoBookSpacing.snug) {
            exitLink(
                icon: "IconBubble",
                title: BookCopy.Settings.clearConversation,
                tint: MemoBookColor.ink
            ) {
                // **Ce qu'on ne peut pas faire pâlit, ça ne se désactive pas** :
                // un co-voyageur ne supprime pas le fil de tout le monde, et
                // l'appui le lui dit au lieu d'avaler le geste.
                if canClearConversation {
                    isConfirmingConversationClearing = true
                } else {
                    withAnimation(.snappy(duration: 0.25)) { explainsOwnerOnlyClearing = true }
                }
            }
            .opacity(canClearConversation ? 1 : 0.4)
            .disabled(model.isClearingConversation)

            if explainsOwnerOnlyClearing {
                BrandNotice(BookCopy.Settings.ClearConversation.ownerOnly, tone: .information)
                    .transition(.opacity.combined(with: .move(edge: .top)))
            }
        }
    }

    /// Le serveur l'a dit ; sans réponse — un jeu d'essai —, on laisse faire
    /// et c'est lui qui refusera.
    private var canClearConversation: Bool {
        model.settings?.canClearConversation ?? true
    }

    /// Le serveur l'a dit (T233) ; sans réponse, on montre la ligne et c'est
    /// lui qui refusera.
    private var canDelete: Bool {
        model.settings?.canDelete ?? true
    }

    /// La notice posée par un co-voyageur qui a touché le lien pâli.
    @State private var explainsOwnerOnlyClearing = false

    /// « Supprimer ce voyage », tout en bas — le même dessin que « Supprimer
    /// mon compte » sur le profil : une croix rouge et un mot, centrés, sans
    /// carte ni bouton plein. On ne met pas en avant la porte de sortie, mais
    /// elle existe (Hugo, 15/09/2026). La confirmation est dans la feuille ;
    /// après elle, il n'y a plus rien à annuler.
    private var deleteLink: some View {
        exitLink(icon: "IconCross", title: BookCopy.Settings.delete, tint: MemoBookColor.error) {
            isConfirmingDeletion = true
        }
        .disabled(model.isDeleting)
    }

    /// Le dessin commun des deux portes de sortie : une icône et un mot,
    /// centrés, sans carte ni bouton plein — celui des actions de sortie du
    /// profil.
    private func exitLink(icon: String, title: String, tint: Color, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            HStack(spacing: MemoBookSpacing.xs) {
                Image(brand: icon)
                    .resizable()
                    .renderingMode(.template)
                    .scaledToFit()
                    .frame(width: MemoBookSpacing.contentIcon, height: MemoBookSpacing.contentIcon)
                Text(title)
                    .font(MemoBookFont.button)
                    .fixedSize(horizontal: false, vertical: true)
            }
            .foregroundStyle(tint)
            .frame(maxWidth: .infinity, minHeight: MemoBookSpacing.minimumTapTarget)
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(.isButton)
    }

    // MARK: - Les deux interrupteurs

    /// La valeur posée en bout de la ligne « Manière d'être rédigé » : la
    /// manière en cours, suivie d'un point quand des indications s'y ajoutent —
    /// la ligne dit ainsi qu'il y a plus à voir, sans recopier le texte.
    private var redactionLabel: String {
        guard let redaction = model.settings?.redaction else { return BookCopy.Settings.noValue }
        let name: String
        switch redaction.manner {
        case .spoken: name = BookCopy.Settings.Redaction.spoken
        case .literary: name = BookCopy.Settings.Redaction.literary
        case .factual: name = BookCopy.Settings.Redaction.factual
        }
        return redaction.notes == nil ? name : "\(name) ·"
    }

    /// Les liaisons passent par le modèle et non par `settings` : une vue ne
    /// doit pas pouvoir poser une valeur sans qu'elle parte au serveur.
    /// La ligne relit le nom du modèle, et lui rend ce qu'on a tapé en sortant
    /// du champ. Voir ``TripSettingsModel/setName(_:)``.
    private var nameBinding: Binding<String> {
        Binding(
            get: { model.settings?.name ?? "" },
            set: { model.setName($0) }
        )
    }

    private var notificationsBinding: Binding<Bool> {
        Binding(
            get: { model.settings?.wantsNotifications ?? false },
            set: { model.setNotifications($0) }
        )
    }

    private var galleryBinding: Binding<Bool> {
        Binding(
            get: { model.settings?.isPublicGallery ?? false },
            set: { model.setPublicGallery($0) }
        )
    }
}

/// Ce que les paramètres d'un voyage demandent à l'app d'**ouvrir ailleurs**.
///
/// L'écran ne pousse rien lui-même : ``RootView`` seul tient la pile de
/// navigation, comme pour l'accueil et le voyage.
///
/// Cinq intentions ont disparu de cette liste — dates, rythme, notifications,
/// co-voyageurs, thème — parce qu'elles ne mènent plus ailleurs : elles ouvrent
/// une feuille **sur** cet écran (``TripSettingsSheet``). Une intention qui
/// remonte pour redescendre aussitôt n'apprend rien à personne.
public enum TripSettingsIntent: Sendable, Hashable {
    /// « Style du carnet » — les personnalisations de la mise en page.
    case openCustomisation
    case connectTricount
    /// « Résilier » sous la ligne « Crédit du jour » d'un abonné : « Mon
    /// abonnement », là où se fait la résiliation (18/10/2026).
    case manageSubscription
    case openBookPreview
    /// « Commander le carnet » — le tunnel de commande, en sept étapes.
    case orderBook
    case openHelp
    /// Le voyage vient d'être supprimé : il n'y a plus rien à afficher ici, et
    /// l'app revient à l'accueil.
    case tripDeleted
}

// MARK: - Les blocs qui ne sont pas des lignes

/// La ligne du **crédit du jour** : ce qui reste aujourd'hui sur ce voyage, et
/// la jauge qui le montre.
///
/// **Elle parle tout le temps**, et c'est le changement de fond (Hugo,
/// 03/10/2026) : la ligne des limites de souvenirs se taisait tant qu'il
/// restait de la marge, parce qu'elle n'était qu'un garde-fou de coût. Le
/// crédit du jour, lui, est ce que l'abonnement lève — un non-abonné doit
/// pouvoir le lire d'un regard, à 4 min comme à 30 s. La jauge est donc
/// toujours là : vide et grise au matin, le vert y avance à mesure qu'on
/// raconte, et rougit quand tout est dit (Hugo, 08/10/2026 ; ``BrandGauge``
/// n'a que ces deux couleurs). Le chiffre, lui, dit **ce qui reste** —
/// « 3 min 20 restantes ». Un abonné lit « Illimité », sans jauge : il n'a
/// rien à compter.
///
/// Ce n'est pas une ``BrandRow`` : celle-ci porte un intitulé et une valeur,
/// et n'a pas de place pour une barre qui pousse sous elle. Elle en reprend la
/// coque — même fond, même filet, même chevron.
///
/// ⚠️ **Aucune maquette ne la dessine** (T248) : elle reste à valider dans
/// Figma, avec la feuille qu'elle ouvre.
private struct DailyCreditRow: View {
    let credit: DailyCredit
    let action: () -> Void

    @ScaledMetric(relativeTo: .body) private var chevronSide: CGFloat = 14
    @Environment(\.dynamicTypeSize) private var typeSize
    @Environment(\.subscriptionSession) private var subscriptionSession

    private var shape: RoundedRectangle {
        .rect(cornerRadius: MemoBookSpacing.largeCornerRadius)
    }

    var body: some View {
        Button(action: action) {
            VStack(alignment: .leading, spacing: MemoBookSpacing.xs) {
                HStack(spacing: MemoBookSpacing.s) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(DailyCreditCopy.title)
                            .font(MemoBookFont.body)
                            .foregroundStyle(MemoBookColor.ink)
                        // La règle avant qu'on la demande : la durée du
                        // crédit, et qu'elle se partage.
                        Text(caption)
                            .font(MemoBookFont.caption)
                            .foregroundStyle(MemoBookColor.inkMuted)
                        // Aux tailles accessibles, la valeur passe **sous**
                        // l'intitulé, comme celle des lignes d'à côté : à
                        // côté, elle gardait sa largeur et coupait les mots en
                        // deux (recette du 30/09/2026).
                        if typeSize.isAccessibilitySize { value }
                    }
                    .multilineTextAlignment(.leading)
                    .fixedSize(horizontal: false, vertical: true)
                    .frame(maxWidth: .infinity, alignment: .leading)

                    if !typeSize.isAccessibilitySize { value }

                    Image(brand: "IconChevron")
                        .resizable()
                        .renderingMode(.template)
                        .scaledToFit()
                        .frame(width: chevronSide, height: chevronSide)
                        .foregroundStyle(MemoBookColor.inkMuted)
                }

                if !credit.isUnlimited {
                    // Vide et grise au matin, le vert avance à mesure qu'on
                    // raconte, et rougit quand tout est dit (Hugo,
                    // 08/10/2026). Le chiffre d'à côté dit le reste. VoiceOver
                    // le lit déjà dans le libellé de la ligne ; la jauge ne le
                    // redit pas.
                    BrandGauge(
                        fraction: credit.fraction,
                        isExhausted: credit.isExhausted,
                        accessibilityLabel: DailyCreditCopy.title
                    )
                    .accessibilityHidden(true)
                }
            }
            .padding(.horizontal, MemoBookSpacing.s)
            .padding(.vertical, MemoBookSpacing.snug)
            .frame(minHeight: MemoBookSpacing.minimumTapTarget)
            .background(MemoBookColor.surface, in: shape)
            .overlay { shape.strokeBorder(MemoBookColor.hairline, lineWidth: 1) }
            .contentShape(shape)
        }
        .buttonStyle(.plain)
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(.isButton)
        .accessibilityLabel(DailyCreditCopy.rowAccessibilityLabel(credit))
    }

    private var caption: String {
        credit.isUnlimited
            ? DailyCreditCopy.rowCaptionUnlimited(until: subscriptionSession?.endsAt?.dayAndMonth)
            : DailyCreditCopy.rowCaption(limitMs: credit.limitMs)
    }

    @ViewBuilder
    private var value: some View {
        HStack(spacing: MemoBookSpacing.xs) {
            // La pastille lime de l'abonné (18/10/2026) : la même que celle du
            // profil — le lime ne dit que l'abonnement.
            if credit.isUnlimited {
                // Le genre du compte n'est pas lu ici : « Abonné(e) », comme
                // à qui ne l'a pas dit.
                BrandTagPill(SubscriptionCopy.currentBadge(for: .undisclosed), tone: .accentOutlined, isUppercased: true)
                    .dynamicTypeSize(...DynamicTypeSize.xxxLarge)
            }
            Text(DailyCreditCopy.rowValue(credit))
                .font(MemoBookFont.label)
                .foregroundStyle(credit.isExhausted ? MemoBookColor.error : MemoBookColor.inkMuted)
                .monospacedDigit()
                .fixedSize()
        }
    }
}

/// L'invitation à relier son Tricount : une carte à trois étages — le
/// pictogramme, ce que ça apporte, et le chevron.
///
/// Ce n'est pas une ``BrandRow`` parce que son texte fait deux lignes et porte
/// une explication, pas une valeur. Une ligne de réglage qui explique n'est plus
/// une ligne de réglage.
private struct TricountCallout: View {
    let connected: String?
    let isLoading: Bool
    let action: () -> Void

    @Environment(\.dynamicTypeSize) private var typeSize
    @ScaledMetric(relativeTo: .body) private var markSide: CGFloat = MemoBookSpacing.l

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: MemoBookSpacing.largeCornerRadius)

        return Button(action: action) {
            content
                .padding(MemoBookSpacing.s)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(MemoBookColor.surface, in: shape)
                .overlay { shape.strokeBorder(MemoBookColor.hairline, lineWidth: 1) }
                .contentShape(shape)
        }
        .buttonStyle(.plain)
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(.isButton)
    }

    /// En taille accessible, le pictogramme passe au-dessus du texte : lui
    /// garder une colonne ne laisserait au titre que deux mots de large.
    @ViewBuilder
    private var content: some View {
        if typeSize.isAccessibilitySize {
            VStack(alignment: .leading, spacing: MemoBookSpacing.snug) {
                mark
                text
            }
        } else {
            // Sans chevron tant que la carte est « À venir » : il promettait
            // un écran derrière elle.
            HStack(spacing: MemoBookSpacing.snug) {
                mark
                text
                Spacer(minLength: MemoBookSpacing.xs)
            }
        }
    }

    /// Le logo de Tricount, tel que Tricount le dessine (`assets/logos/Tricount
    /// Icon.png`, importé par `import-brand-logos.py`). Il a longtemps été un
    /// « tt » dans le bleu de la marque, faute d'asset — Hugo l'a déposé le
    /// 15/09/2026, ce qui clôt T73. Jamais en `renderingMode(.template)` : c'est
    /// la marque d'un tiers, elle garde ses couleurs.
    private var mark: some View {
        Image(brand: "LogoTricount")
            .resizable()
            .scaledToFit()
            .frame(width: markSide, height: markSide)
            .clipShape(.rect(cornerRadius: MemoBookSpacing.xs))
            .accessibilityHidden(true)
    }

    private var text: some View {
        VStack(alignment: .leading, spacing: MemoBookSpacing.xs / 2) {
            Text(connected ?? BookCopy.Settings.tricountTitle)
                .font(MemoBookFont.bodySemibold)
                .foregroundStyle(MemoBookColor.ink)

            if isLoading {
                BrandSkeleton()
            } else {
                Text(BookCopy.Settings.tricountMessage)
                    .font(MemoBookFont.caption)
                    .foregroundStyle(MemoBookColor.inkMuted)
            }
        }
        .multilineTextAlignment(.leading)
        .fixedSize(horizontal: false, vertical: true)
    }
}

/// La ligne « Prévisualisation PDF » : l'intitulé, sa précision, et en
/// vignette **la page de la composition, toute montée**.
///
/// La vignette était un livre gris vide tant qu'aucune couverture n'était
/// servie — c'est-à-dire presque toujours. Hugo veut à la place le squelette
/// de chargement du PDF dans son état final, « quand tous les morceaux de la
/// page ont fini de se placer » (06/10/2026, T220) : la même page que l'écran
/// de composition, figée à la fin de sa cascade. La ligne annonce ainsi ce
/// qu'elle ouvre — on y retrouve la page, cette fois en train de se monter.
private struct PdfPreviewRow: View {
    let action: () -> Void

    /// La vignette garde le rapport d'une page A5 — c'est le format du carnet
    /// (voir `MemoBook Generator/templates/travel-journal/print.json`). Fixe, hors Dynamic Type :
    /// une image n'est pas du texte.
    private static let thumbnailWidth: CGFloat = 56
    private static let thumbnailRatio: CGFloat = 1.414

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: MemoBookSpacing.largeCornerRadius)

        return Button(action: action) {
            HStack(spacing: MemoBookSpacing.snug) {
                VStack(alignment: .leading, spacing: MemoBookSpacing.xs / 2) {
                    Text(BookCopy.Settings.pdfPreview)
                        .font(MemoBookFont.body)
                        .foregroundStyle(MemoBookColor.ink)
                    Text(BookCopy.Settings.pdfPreviewDetail)
                        .font(MemoBookFont.caption)
                        .foregroundStyle(MemoBookColor.inkMuted)
                }
                .multilineTextAlignment(.leading)
                .fixedSize(horizontal: false, vertical: true)

                Spacer(minLength: MemoBookSpacing.xs)

                thumbnail
                BrandChevron()
            }
            .padding(.horizontal, MemoBookSpacing.s)
            .padding(.vertical, MemoBookSpacing.snug)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(MemoBookColor.surface, in: shape)
            .overlay { shape.strokeBorder(MemoBookColor.hairline, lineWidth: 1) }
            .contentShape(shape)
        }
        .buttonStyle(.plain)
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(.isButton)
        .accessibilityLabel("\(BookCopy.Settings.pdfPreview). \(BookCopy.Settings.pdfPreviewDetail)")
    }

    private var thumbnail: some View {
        // Pas d'attente à dessiner : la page ne dépend de rien que le serveur
        // doive envoyer. `progress: 1`, c'est la cascade finie — chaque morceau
        // à sa place, sans mouvement.
        BookCompositionPage(progress: 1)
            .frame(
                width: Self.thumbnailWidth,
                height: Self.thumbnailWidth * Self.thumbnailRatio
            )
            .accessibilityHidden(true)
    }
}

/// Le chevron de bout de ligne, à la taille et à la couleur des lignes de
/// réglages.
///
/// Il vit ici et non dans ``BrandRowGroup`` parce que trois blocs de cet écran
/// ne sont pas des lignes de réglage — la carte, l'aperçu PDF, le Tricount — et
/// doivent pourtant porter le même chevron qu'elles.
struct BrandChevron: View {
    @ScaledMetric(relativeTo: .body) private var side: CGFloat = 22

    var body: some View {
        Image(brand: "IconChevron")
            .resizable()
            .renderingMode(.template)
            .scaledToFit()
            .frame(width: side, height: side)
            .foregroundStyle(MemoBookColor.inkMuted)
            .accessibilityHidden(true)
    }
}

#Preview("Paramètres du voyage") {
    NavigationStack {
        TripSettingsView(model: TripSettingsModel(tripId: "preview")) { _ in }
    }
}

#Preview("Paramètres — valeurs en route") {
    NavigationStack {
        TripSettingsView(
            model: TripSettingsModel(
                tripId: "preview",
                // Une source qui ne répond jamais : c'est l'état de chargement,
                // celui que la maquette ne dessine pas et que R11 réclame.
                source: { _ in
                    try await Task.sleep(for: .seconds(3600))
                    return .fixture
                }
            )
        ) { _ in }
    }
}

#Preview("Paramètres — AX3") {
    NavigationStack {
        TripSettingsView(model: TripSettingsModel(tripId: "preview")) { _ in }
    }
    .environment(\.dynamicTypeSize, .accessibility3)
}
