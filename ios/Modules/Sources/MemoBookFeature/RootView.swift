import MemoBookCore
import MemoBookDesign
import MemoBookNetworking
import MemoBookPayments
import StoreKit
import SwiftUI

/// Point d'entrée de l'interface, et le seul endroit qui décide de l'étape où
/// se trouve l'utilisateur : le tracé du M au lancement, l'accueil au tout
/// premier démarrage, puis l'entrée dans le compte, puis l'app.
///
/// Rien n'est mis derrière un écran d'attente réseau : les erreurs
/// appartiennent à l'écran qui fait l'appel — voir ``AppDependencies``.
///
/// La seule exception est la **restauration de session** : elle décide de
/// l'écran à montrer, donc elle doit répondre avant qu'on montre quoi que ce
/// soit. Elle est bornée par le délai du client d'API ; une panne ouvre
/// l'accueil avec le compte d'hier, et seul un refus de la session ouvre
/// l'écran d'entrée — voir ``SessionRestore``.
public struct RootView: View {
    @Environment(AppDependencies.self) private var dependencies
    @Environment(\.scenePhase) private var scenePhase
    @State private var stage: Stage = .restoring

    private enum Stage: Equatable {
        /// On regarde si la session gardée au trousseau vaut encore quelque chose.
        case restoring
        case signedOut
        /// Le compte vient d'être ouvert : les « Dernières questions » avant
        /// l'accueil — voir ``LastQuestionsView``.
        case lastQuestions(Account)
        case signedIn(Account)
    }

    /// Le M est en train de s'écrire par-dessus tout le reste.
    ///
    /// **Faux au démarrage.** Le tracé n'est pas une marque d'ouverture, c'est
    /// l'attente de l'accueil : il ne s'écrit que lorsqu'on va vers l'accueil,
    /// et pendant que celui-ci se charge. Quelqu'un qui n'a pas encore de compte
    /// arrive donc directement sur l'écran d'entrée, sans animation devant.
    ///
    /// Il s'écrit **dès qu'un jeton est au trousseau**, pas une fois le compte
    /// relu : l'aller-retour qui vérifie la session se joue sous le tracé, pas
    /// avant lui. Le lancement durait le temps du réseau **plus** celui du
    /// tracé ; les deux se recouvrent (Hugo, 18/09/2026).
    @State private var isLaunching = false

    /// Le M a fini de s'écrire, mais l'accueil n'est pas encore là pour le
    /// recevoir — la session se vérifie toujours. Le voile se lèvera à
    /// l'arrivée du compte, pas sur le crème vide.
    @State private var drawingFinished = false

    /// La pile de l'écran d'entrée : vide sur l'accueil, un cran quand on ouvre
    /// le formulaire par e-mail.
    ///
    /// Une pile et non un booléen : c'est elle qui donne la flèche de retour, le
    /// glissé depuis le bord et la transition latérale d'iOS, sans rien écrire.
    @State private var signedOutPath: [SignedOutRoute] = []

    /// Les feuilles modales ouvertes dans l'app. C'est ce compteur qui fait
    /// reculer l'écran du dessous — voir ``BrandSheetPresentation``.
    @State private var sheets = BrandSheetPresentation()

    /// Ce que la session sait de l'abonnement. Elle vit ici parce que le profil
    /// l'écrit et que l'accueil le lit — voir ``SubscriptionSession``.
    @State private var subscription = SubscriptionSession()

    /// Les deux plats du carnet en cours de réglage, partagés par les quatre
    /// écrans du parcours — voir ``covers(for:)``.
    @State private var coversModel: CoversModel?

    /// Le support. **Un seul pour la session**, et non un par ouverture : les
    /// votes « Est-ce utile ? » déjà donnés ne doivent pas se redemander parce
    /// qu'on a refermé l'écran entre-temps.
    @State private var support = SupportModel()

    /// La pile de navigation de l'app, une fois entré.
    @State private var path: [HomeRoute] = []

    /// **Les visites délibérées d'un voyage** (T268) : deux en 24 h et l'app
    /// s'ouvre dessus plutôt que sur l'accueil. Voir ``RecentTripVisits``,
    /// qui porte la règle et le piège qu'elle évite.
    private let visites = RecentTripVisits()

    /// L'ouverture automatique n'a lieu **qu'une fois par lancement** : sans
    /// ce drapeau, elle se rejouerait à chaque réapparition de l'accueil et
    /// renverrait le voyageur sur son voyage dès qu'il en revient.
    @State private var aRepriseLeVoyage = false

    /// **La demande d'avis** (T273) : la campagne vient du serveur, et elle
    /// ne se demande qu'une fois par lancement — la demander compte comme un
    /// affichage. Tenu ici parce que la modale appartient à l'accueil.
    @State private var avis: FeedbackModel?

    /// Ce qui empêche d'aller là où on vient de demander à aller. Une alerte
    /// **sur l'accueil**, et non un écran poussé qui ne montrerait qu'une
    /// erreur : quand la destination n'existe pas, on ne quitte pas la page.
    /// Le vocal enregistré depuis l'accueil, le temps d'ouvrir la conversation
    /// qui va le montrer. Il ne survit pas à la fermeture de celle-ci : rouvrir
    /// un fil ne doit pas y reposer un vocal déjà posé.
    @State private var recordingHandoff: RecordingHandoff?

    @State private var routingProblem: String?

    /// **Le message fugitif de l'app** (``BrandToast``) : trois secondes en
    /// haut de l'écran, puis plus rien. Posé ici, à la racine, parce qu'il
    /// doit survivre au changement d'écran qui le provoque — on rejoint un
    /// voyage *et* on arrive dessus.
    @State private var toast: String?

    /// **Le code d'un lien d'invitation** (``InviteLink``), en attendant une
    /// session : un lien ouvert app fermée, ou par quelqu'un qui n'est pas
    /// encore entré, rejoint le voyage dès l'entrée. Gardé ici et non dans
    /// les notifications : le bac à sable n'en branche pas.
    @State private var pendingInviteCode: String?

    /// Le secret d'un lien « Réinitialiser mon mot de passe » ouvert depuis
    /// l'e-mail, en attendant que l'écran d'entrée le consomme. Reçu ici, au
    /// seul niveau qui existe toujours : un lien ouvert à froid arrive avant
    /// que ``AuthView`` soit là, et se perdrait s'il l'attendait.
    @State private var pendingResetToken: String?

    /// Un lien de réinitialisation ouvert **depuis l'app entrée** — après
    /// « Mot de passe oublié ? » sur la feuille du profil (Hugo, 29/09/2026).
    /// Il ouvre la feuille du nouveau mot de passe par-dessus ce qu'on faisait.
    @State private var signedInResetToken: ResetLinkToken?

    /// L'offre, ouverte par un lien `memobook://paywall` — une notification
    /// déjà livrée, un e-mail. Les autres écrans présentent la leur ; celle-ci
    /// n'a pas d'écran d'attache.
    @State private var showsNotificationPaywall = false

    /// La gestion des abonnements d'iOS, ouverte par le rappel de résiliation
    /// de fin de voyage (`memobook://subscription`, Hugo, 03/10/2026).
    ///
    /// **La feuille d'Apple et non « Mon abonnement »** : le rappel ne vise
    /// que des abonnements App Store qui vont se renouveler, et c'est là, et
    /// seulement là, qu'on les coupe — la feuille du profil y renvoie de toute
    /// façon, après trois confirmations qu'on n'a pas à refaire depuis une
    /// notification. C'est aussi ce que fait l'alerte de l'accueil.
    @State private var managesSubscriptionFromNotification = false

    /// Le jour où l'accueil a proposé de résilier — la même clé que son alerte
    /// « Ton voyage est terminé » (``TripEndReminder``).
    ///
    /// **Le lien du rappel le marque fait** (03/10/2026) : toucher la
    /// notification ouvre déjà la feuille d'Apple, et l'accueil qui se charge
    /// au même moment ouvrait aussi son alerte. Deux présentations se
    /// disputaient l'écran — l'une échouait, ou l'alerte redemandait de
    /// résilier juste après qu'on l'avait fait.
    @AppStorage(TripEndReminder.storageKey) private var tripEndRemindedDay = ""

    /// Fait relire l'accueil quand la feuille d'Apple ouverte par le rappel se
    /// referme : le serveur aura appris ce qui a été coupé. L'accueil a son
    /// modèle à lui, que ce niveau ne tient pas — voir
    /// ``SwiftUI/EnvironmentValues/homeReloadRequest``.
    @State private var homeReloadRequest = 0

    /// **Le widget « Raconter » a été touché** (T324) et l'app n'est pas encore
    /// prête à l'entendre : un lancement à froid reçoit l'adresse avant d'avoir
    /// restauré la session. Il attend ici, comme le jeton d'un lien de mot de
    /// passe oublié.
    @State private var pendingRecordingRequest = false

    /// Fait ouvrir la feuille d'enregistrement de l'accueil. Même motif que
    /// ``homeReloadRequest`` : l'accueil a son modèle et ses états à lui, que
    /// ce niveau ne tient pas — voir
    /// ``SwiftUI/EnvironmentValues/homeRecordingRequest``.
    @State private var homeRecordingRequest = 0

    /// Les notifications de l'app — le jeton, l'autorisation, le toucher. Jamais
    /// branchées dans le bac à sable : il n'a pas de session à qui remettre un
    /// jeton.
    private var push: PushNotifications? {
        OnboardingStorage.isPreviewingSignedIn ? nil : PushNotifications.shared
    }

    public init() {}

    public var body: some View {
        ZStack {
            // **Pas** de fondu sur le contenu entier. C'est l'écran de
            // lancement qui s'efface par-dessus, et chaque bloc de l'accueil qui
            // monte à son tour — un fondu global les recouvrirait tous et la
            // cascade ne se verrait plus.
            content

            if isLaunching {
                LaunchView { drawingDidFinish() }
                    // Le signe grandit d'un cheveu en s'effaçant : il s'éloigne
                    // au lieu de s'éteindre.
                    .transition(.opacity.combined(with: .scale(scale: 1.06)))
            }
        }
        // Le compteur de feuilles descend à tous les écrans **et à toutes les
        // feuilles** : c'est lui qui les relie.
        .environment(\.brandSheetPresentation, sheets)
        .environment(\.subscriptionSession, subscription)
        // Le support **de la session**, à portée du paywall : « Besoin d'aide ? »
        // l'ouvre par-dessus l'offre au lieu de la refermer, pour que la flèche
        // de retour ramène à l'étape qu'on regardait (Hugo, 16/09/2026).
        .environment(\.supportModel, support)
        .environment(\.pushNotifications, push)
        .onOpenURL { url in
            // **Stripe d'abord** : le retour d'un paiement passé par une autre
            // app ou une page (3-D Secure, Klarna) revient par
            // `memobook://stripe-redirect`, et la feuille l'attend. Il n'était
            // rendu à personne, et le paiement restait suspendu.
            if StripeSDK.handle(url) { return }
            // Les liens des notifications marchent aussi d'ailleurs : ils
            // passent par le même chemin que le toucher.
            if let link = NotificationLink(url: url) {
                if case .join(let code) = link {
                    pendingInviteCode = code
                    openPendingInvite()
                    return
                }
                // **Le widget ne passe pas par les notifications** (T324) : il
                // n'en est pas une, et surtout `push` est absent dans le bac à
                // sable — un `memobook://record` lancé à la main n'y aurait
                // rien ouvert, et c'est le seul moyen de vérifier ce chemin
                // sans poser la tuile sur un écran d'accueil.
                if case .record = link {
                    pendingRecordingRequest = true
                    openPendingRecording()
                    return
                }
                push?.pendingLink = link
                return
            }
            guard let token = PasswordResetLink.token(from: url) else { return }
            // Déjà entré : c'est le lien de « Mot de passe oublié ? » de la
            // feuille du profil — il ouvre la même feuille, en mode nouveau
            // mot de passe, par-dessus l'écran où l'on est.
            if case .signedIn = stage {
                signedInResetToken = ResetLinkToken(value: token)
                return
            }
            pendingResetToken = token
            // C'est l'écran d'entrée par e-mail qui le consomme. Depuis
            // l'accueil, ou à froid, il n'est pas là : on le pousse — le
            // chemin survit au temps que dure ``restoreSession()``.
            if signedOutPath.isEmpty { signedOutPath.append(.email) }
        }
        // Un lien reçu pendant qu'on restaurait la session, et la session a
        // tenu : il ne doit pas ressortir à la prochaine déconnexion.
        .onChange(of: stage) { _, stage in
            if case .signedIn = stage {
                pendingResetToken = nil
                // Une notification touchée app fermée attendait l'accueil.
                openPendingNotification()
                // Une invitation aussi.
                openPendingInvite()
                // Et un appui sur le widget, qui arrive avant la session.
                openPendingRecording()
            }
        }
        // `initial` : une notification touchée app fermée pose son lien avant
        // que cette vue existe. Le rappel du jour se marque **dès l'arrivée du
        // lien**, avant que l'accueil se charge et décide de son alerte.
        .onChange(of: push?.pendingLink, initial: true) { _, link in
            if link == .subscription { tripEndRemindedDay = TripEndReminder.today() }
            openPendingNotification()
        }
    }

    @ViewBuilder
    private var content: some View {
        Group {
            switch stage {
            case .restoring:
                restoring
            case .signedOut:
                signedOut
            case .lastQuestions(let account):
                LastQuestionsView(
                    model: LastQuestionsModel(account: account) { [api = dependencies.api] edit in
                        _ = try await api.updateProfile(edit)
                    },
                    onFinished: { finishLastQuestions(as: $0) }
                )
                .transition(.move(edge: .trailing).combined(with: .opacity))
            case .signedIn(let account):
                NavigationStack(path: $path) {
                    HomeView(model: dependencies.homeModel(), onIntent: handle)
                        .navigationDestination(for: HomeRoute.self, destination: destination)
                        .environment(\.homeReloadRequest, homeReloadRequest)
                        .environment(\.homeRecordingRequest, homeRecordingRequest)
                }
                .tint(MemoBookColor.action)
                // **Revenir deux fois sur un voyage en 24 h ouvre dessus**
                // (T268). Le voyage se pose **au-dessus** de l'accueil, qui
                // reste la racine de la pile : la flèche de retour y ramène,
                // et personne n'est piégé.
                //
                // Une fois par lancement (`aRepriseLeVoyage`), et seulement
                // si la pile est vide : rouvrir l'app sur un écran plus
                // profond — une conversation, un aperçu — ne doit pas être
                // écrasé par ce raccourci.
                // **Deux gestes d'ouverture, dans cet ordre** : reprendre le
                // voyage où l'on revient, puis — seulement si on est resté sur
                // l'accueil — demander l'avis. Une seule `task` pour les deux,
                // parce que l'ordre compte et que deux `task` concurrentes ne
                // le garantissent pas.
                .task {
                    // **Revenir deux fois sur un voyage en 24 h ouvre dessus**
                    // (T268), une fois par lancement et sur une pile vide.
                    if !aRepriseLeVoyage {
                        aRepriseLeVoyage = true
                        if path.isEmpty, let voyage = visites.voyageAReprendre() {
                            path = [.trip(id: voyage)]
                        }
                    }

                    // **La demande d'avis** (T273) : sur l'accueil, et nulle
                    // part ailleurs. La demander compte comme un affichage
                    // côté serveur — c'est ce compteur qui borne le nombre de
                    // fois qu'on dérange quelqu'un —, et une modale qui
                    // s'ouvre par-dessus la composition d'un carnet ou le
                    // voyage qu'on vient de rouvrir arrive au pire moment.
                    guard path.isEmpty else { return }
                    let model = avis ?? dependencies.feedbackModel()
                    avis = model
                    await model.askOnce()
                }
                .sheet(
                    item: Binding(
                        get: { avis?.campaign },
                        // Refermée d'un glissé comme par la croix : dans les
                        // deux cas, le serveur apprend qu'on l'a écartée.
                        set: { if $0 == nil { avis?.dismiss() } }
                    )
                ) { campaign in
                    if let avis { FeedbackSheet(campaign: campaign, model: avis) }
                }
                // Le vocal en route vers la conversation ne vit que le temps
                // de celle-ci : refermer le fil le jette.
                .onChange(of: path) { _, routes in
                    let isChatting = routes.contains { if case .chat = $0 { true } else { false } }
                    if !isChatting { recordingHandoff = nil }
                }
                // Le prénom du compte, pour les deux écrans qui s'adressent
                // à la personne : le mot des fondateurs et le support. Il
                // était déclaré depuis le mot des fondateurs mais **jamais
                // posé** — celui-ci écrivait donc « Hello, » à tout le monde
                // en dehors des aperçus.
                .environment(\.travellerFirstName, account.firstName)
                // Les voyages créés hors ligne que le serveur n'a pas encore
                // reçus : leurs réglages, leur aperçu et leur commande
                // pâlissent partout où on les ouvre (T239).
                .environment(\.tripsAwaitingServer, Set(dependencies.outbox.localTrips.map(\.id)))
                // L'achat de l'abonnement, au nom de **ce** compte : son
                // identifiant part dans chaque transaction Apple.
                .environment(\.subscriptionPurchase, dependencies.subscriptionPurchase(accountId: account.id))
                .environment(\.managePaymentMethods, { await dependencies.managePaymentMethods() })
                .environment(\.finishAbandonedOrder, { await dependencies.finishAbandonedOrder(orderId: $0) })
                // Ce que StoreKit a gardé pendant que personne n'était
                // connecté — un renouvellement, une validation parentale —
                // part maintenant qu'une session peut le remettre.
                .task(id: account.id) { await dependencies.deliverUnfinishedTransactions() }
                // Le jeton APNs, au serveur de **cette** session — sans poser
                // la question de l'autorisation, qui attend l'étape
                // « Notifications » de la création d'un voyage.
                .task(id: account.id) { await push?.connect(api: dependencies.api) }
                // Le support écrit et vote **au nom de ce compte** (T226) ; les
                // votes du compte d'avant s'effacent.
                .task(id: account.id) { await support.connect(SupportBackend(api: dependencies.api)) }
                .fullScreenCover(isPresented: $showsNotificationPaywall) {
                    PaywallView(
                        subscription: .offer,
                        variant: subscription.paywallVariant,
                        onSubscribe: {
                            subscription.record(isSubscribed: true)
                            showsNotificationPaywall = false
                            homeReloadRequest += 1
                        }
                    )
                }
                .manageSubscriptionsSheet(isPresented: $managesSubscriptionFromNotification)
                // Comme la feuille de l'accueil : au retour de celle d'Apple,
                // l'accueil se relit et le rappel cesse.
                .onChange(of: managesSubscriptionFromNotification) { _, isOpen in
                    if !isOpen { homeReloadRequest += 1 }
                }
                // Une transaction remise hors du paywall (un renouvellement,
                // un achat d'un lancement précédent) : l'accueil se relit, et
                // l'abonnement qu'il apprend libère la file (plus bas).
                .onChange(of: dependencies.deliveredTransactions) {
                    homeReloadRequest += 1
                    // Le profil aussi, s'il est ouvert : un remboursement
                    // arrive par là, et sa pastille « Abonné(e) » doit tomber.
                    subscription.noteOutsideChange()
                }
                // **La fin du mois payé, à l'heure dite** (Hugo, 06/10/2026 :
                // « attention à ce que tous les endroits qui indiquaient
                // “abonné” ne l'indiquent plus »). Un renouvellement coupé
                // garde l'illimité jusqu'à sa date ; l'app ouverte à ce
                // moment-là le fait tomber partout, puis relit l'accueil pour
                // que le serveur le confirme. Une app suspendue passe par le
                // retour au premier plan, plus bas.
                .task(id: subscription.endsAt) {
                    guard let end = subscription.endsAt else { return }
                    let wait = end.timeIntervalSinceNow
                    if wait > 0 {
                        do { try await Task.sleep(for: .seconds(wait)) } catch { return }
                    }
                    expireSubscriptionIfDue()
                }
            }
        }
        .animation(.snappy, value: stage)
        // **Le voile de la barre d'état, une fois pour toute l'app** (T210) :
        // tous les écrans sont poussés dans l'une des piles ci-dessus. Posé
        // avant le recul des feuilles, il recule avec l'écran qu'il couvre.
        // Sauf sur l'accueil d'un voyage : sa photo monte sous l'heure, pleine
        // page, comme avant (Hugo, 08/10/2026 — le dégradé crème y faisait
        // une bande étrange).
        .brandStatusBarScrim(isVisible: !showsFullBleedPhoto)
        // L'app entière recule pendant qu'une feuille est ouverte, comme dans
        // les Réglages. C'est ici que ça se joue et non dans l'écran qui
        // présente : le recul doit emporter la pile de navigation avec lui, et
        // c'est le seul niveau qui occupe vraiment tout l'écran, safe areas
        // comprises — plus bas, les coins arrondis couperaient le fond au ras de
        // la barre d'état.
        .brandSheetPresenter(isPresented: sheets.isPresenting)
        .brandSheet(item: $signedInResetToken) { token in
            PasswordChangeSheet(
                model: PasswordChangeModel(
                    mode: .reset(token: token.value),
                    email: "",
                    reset: { [api = dependencies.api] token, password in
                        _ = try await api.resetPassword(token: token, password: password)
                    }
                )
            )
        }
        // L'accueil se pose **derrière** le tracé du M, pas après lui : sans
        // cette information, sa cascade se jouait entièrement sous le voile et
        // l'écran apparaissait déjà en place.
        .environment(\.launchOverlayIsVisible, isLaunching)
        .brandToast($toast)
        .alert(
            "Impossible d’ouvrir ce voyage",
            isPresented: .init(
                get: { routingProblem != nil },
                set: { if !$0 { routingProblem = nil } }
            ),
            presenting: routingProblem
        ) { _ in
            Button("D’accord", role: .cancel) { routingProblem = nil }
        } message: { message in
            Text(message)
        }
        .task { await restore() }
        // L'app passe derrière : la file finit ce qui part, puis confie le
        // reste à iOS (T328). Au retour elle le reprend et se vide — le
        // moniteur réseau ne dit rien quand c'est le serveur, et non le
        // réseau, qui manquait. Sans effet quand la file est vide.
        .onChange(of: scenePhase) { _, phase in
            if phase == .background { BackgroundSending.begin(for: dependencies.outbox) }
            guard phase == .active else { return }
            Task { await dependencies.outbox.returnToForeground() }
            Task { await leaveIfSessionWasRefused() }
            // Même raison pour un achat qu'Apple a encaissé et que le serveur
            // n'a pas reçu (`awaitingServer`) : StoreKit garde la transaction
            // ouverte, mais ne la redonne d'elle-même qu'au prochain lancement
            // (03/10/2026). Sans effet quand rien n'attend.
            if case .signedIn = stage, !OnboardingStorage.isPreviewingSignedIn {
                Task { await dependencies.deliverUnfinishedTransactions() }
                Task { await withdrawPurchaseAppleNoLongerHolds() }
            }
            if case .signedIn = stage { expireSubscriptionIfDue() }
        }
        // **L'illimité libère la file** (03/10/2026) : un achat, une
        // restauration, un abonnement pris sur un autre appareil et que
        // l'accueil vient d'apprendre — ce qui attendait le crédit de demain
        // ou l'illimité repart tout de suite, au lieu d'attendre minuit. Une
        // seconde fois quand **le serveur** le confirme : juste après l'achat,
        // il peut ne pas le savoir encore, et refuser de nouveau. La session
        // ne connaît pas la file, ni la file la session : c'est ici, où vivent
        // les deux, qu'on les relie.
        .onChange(of: [subscription.isUnlimited, subscription.known == true]) { before, now in
            guard zip(before, now).contains(where: { !$0 && $1 }) else { return }
            Task { await dependencies.outbox.releaseCreditHolds() }
        }
    }

    // MARK: - L'abonnement qui s'arrête

    /// L'échéance d'un renouvellement coupé est passée : l'illimité tombe
    /// dans la session, et l'accueil se relit — le profil, lui, suit la
    /// session (``SubscriptionSession/revision``).
    private func expireSubscriptionIfDue() {
        let before = subscription.revision
        subscription.expireIfDue()
        if subscription.revision != before { homeReloadRequest += 1 }
    }

    /// **Un achat que le serveur n'a jamais confirmé, et qu'Apple ne tient
    /// plus** — remboursé, révoqué, ou expiré avant d'atteindre l'API : le
    /// geste « acheté » de la session rend la main (``Transaction.currentEntitlements``).
    /// Rien à demander tant que le serveur a parlé : c'est lui qui fait foi.
    private func withdrawPurchaseAppleNoLongerHolds() async {
        guard subscription.override == true, subscription.known != true else { return }
        guard await dependencies.hasCurrentEntitlement() == false else { return }
        subscription.withdrawUnconfirmedPurchase()
        homeReloadRequest += 1
    }

    // MARK: - Hors session

    /// L'accueil, et le formulaire par e-mail qu'il pousse.
    ///
    /// **Deux écrans et non deux états d'une vue** : le retour — la flèche comme
    /// le glissé depuis le bord — doit ramener à l'accueil et à ses deux entrées
    /// rapides, et c'est exactement ce qu'une pile de navigation sait faire sans
    /// qu'on écrive une ligne d'animation.
    private var signedOut: some View {
        NavigationStack(path: $signedOutPath) {
            WelcomeView(
                onAuthenticated: { enterApp(as: $0) },
                onEmail: { signedOutPath.append(.email) },
                onTermsOfUse: { signedOutPath.append(.termsOfUse) }
            )
            .navigationDestination(for: SignedOutRoute.self) { route in
                switch route {
                case .email:
                    AuthView(resetToken: $pendingResetToken) { enterApp(as: $0) }
                case .termsOfUse:
                    // Sans « Besoin d'aide ? » : le support demande un compte,
                    // et la flèche de retour ramène à l'écran d'entrée (T151).
                    LegalDocumentView(document: TermsOfUse.document, showsHelp: false)
                }
            }
        }
        .tint(MemoBookColor.action)
    }

    /// Volontairement muet : sans jeton en trousseau, la décision est immédiate
    /// et cet écran n'apparaît pas. Avec un jeton, il dure le temps d'un
    /// aller-retour — y afficher « Connexion… » ferait clignoter un mot.
    private var restoring: some View {
        Color.clear
            .background(BrandBackdrop())
            .environment(\.colorScheme, .light)
    }

    /// Décide de l'écran d'ouverture.
    ///
    /// Une session périmée ou révoquée renvoie 401, que le client traduit en
    /// oubli du jeton : on repart proprement sur l'écran d'entrée. **Une panne
    /// n'y mène plus** — un 500, un délai, un réseau coupé : on entre avec le
    /// compte gardé la dernière fois, et l'accueil dit lui-même ce qui ne
    /// répond pas. Les deux cas se confondaient, et trois jours de 500 sur
    /// `GET /v1/auth/me` ont sorti les testeurs de leur compte à chaque
    /// lancement (``SessionRestore``, 29/09/2026).
    private func restore() async {
        guard stage == .restoring else { return }

        // Le raccourci de vérification en simulateur — sans effet en release.
        // Voir ``OnboardingStorage/previewSignedInArgument``.
        if OnboardingStorage.isPreviewingSignedIn {
            enterApp(as: Account(id: "preview", firstName: "Camille", createdAt: .now))
            return
        }

        // Pas de jeton en trousseau : la décision est immédiate, on ouvre
        // l'écran d'entrée. **Pas de tracé du M** — il n'y a rien à attendre, et
        // une animation devant un formulaire ne fait que retarder la saisie.
        guard await dependencies.api.hasStoredSession() else {
            stage = .signedOut
            return
        }

        // Il y a un jeton : on va vers l'accueil, sauf surprise. Le M commence
        // à s'écrire **maintenant**, et la vérification se fait dessous.
        isLaunching = true

        switch await dependencies.restoreSession() {
        case .verified(let account), .remembered(let account):
            enterApp(as: account)
        case .closed, .unreachable:
            // La session a été refusée, ou rien ne permet d'entrer : le voile
            // se lève sur l'écran d'entrée, que le tracé soit fini ou non.
            stage = .signedOut
            endLaunch()
        }
    }

    /// Entrer dans l'app, d'où qu'on vienne — session restaurée au lancement, ou
    /// formulaire tout juste envoyé.
    ///
    /// C'est **le seul chemin** vers l'accueil, et c'est pour ça que le tracé du
    /// M est ici : il couvre le chargement de l'accueil, qui est la seule chose
    /// qu'il ait jamais eu à couvrir. L'écran d'accueil du tout premier
    /// démarrage, lui, ne passe pas par là et n'a donc pas d'animation devant.
    private func enterApp(as account: Account) {
        remember(account)

        // Un compte qui vient d'être ouvert passe d'abord par les « Dernières
        // questions » (Clara, 26/09/2026) — une seule fois, et jamais dans le
        // bac à sable.
        let asksLastQuestions =
            OnboardingStorage.isShowingLastQuestions
            || (!OnboardingStorage.isPreviewingSignedIn && LastQuestionsModel.shouldAsk(account))
        if asksLastQuestions, stage != .lastQuestions(account) {
            signedOutPath.removeAll()
            stage = .lastQuestions(account)
            endLaunch()
            return
        }
        openApp(as: account)
    }

    /// Garde le compte pour le prochain lancement — voir
    /// ``AppDependencies/rememberAccount(_:)``. Jamais celui du bac à sable :
    /// il n'a pas de jeton, et un lancement normal ne doit pas le retrouver.
    private func remember(_ account: Account) {
        guard !OnboardingStorage.isPreviewingSignedIn else { return }
        Task { await dependencies.rememberAccount(account) }
    }

    /// Les trois questions sont passées ou validées : on ne les reposera plus
    /// à ce compte, et l'on entre — avec le prénom qu'on vient de confirmer.
    private func finishLastQuestions(as account: Account) {
        LastQuestionsModel.markAnswered(account)
        // Le prénom vient peut-être de changer : c'est ce compte-là qu'on
        // relira le jour où le serveur ne répond pas.
        remember(account)
        openApp(as: account)
    }

    private func openApp(as account: Account) {
        stage = .signedIn(account)
        // La pile de l'entrée est vidée : quelqu'un qui se déconnecte doit
        // retrouver l'accueil, pas le formulaire qu'il venait d'envoyer.
        signedOutPath.removeAll()

        // Le raccourci qui ouvre le tunnel de commande — sans effet en release.
        // Voir ``OnboardingStorage/openOrderArgument``.
        #if DEBUG
            if OnboardingStorage.isOpeningOrder {
                // Le carnet du jeu d'essai du tunnel — voir ``OrderContext/fixture``.
                path = [.order(memoId: "trip-rome")]
            }
            // Voir ``OnboardingStorage/composeBookArgument``.
            if OnboardingStorage.isComposingBook {
                path = [.trip(id: FixtureTripId.rome), .bookPreview(memoId: FixtureTripId.rome)]
            }
        #endif
        // Depuis le formulaire, le tracé commence ici ; depuis le trousseau, il
        // est déjà en cours — et s'il est déjà fini, le voile se lève tout de
        // suite sur l'accueil qui vient d'arriver.
        isLaunching = true
        if drawingFinished { endLaunch() }
    }

    /// Le tracé est fini. Le voile se lève si l'accueil est là pour le
    /// recevoir ; sinon il attend le compte — voir ``drawingFinished``.
    private func drawingDidFinish() {
        drawingFinished = true
        if case .restoring = stage { return }
        endLaunch()
    }

    private func endLaunch() {
        drawingFinished = false
        // Court : le voile se lève pendant que l'accueil se pose, au lieu de
        // le cacher jusqu'à ce que tout soit déjà en place.
        withAnimation(.smooth(duration: 0.45)) { isLaunching = false }
    }

    /// Un appel a reçu un 401 pendant qu'on était dans l'app : le client a
    /// effacé le jeton, et plus rien ne passera. Sans ça, chaque écran
    /// répondait « Cet appareil n'est pas encore enregistré. » et rien ne
    /// ramenait vers l'entrée. On y retourne au retour dans l'app, comme après
    /// une déconnexion.
    private func leaveIfSessionWasRefused() async {
        guard case .signedIn = stage, !OnboardingStorage.isPreviewingSignedIn else { return }
        guard !(await dependencies.api.hasStoredSession()) else { return }
        await dependencies.forgetAccountContent()
        // Les visites de voyages aussi (T268) : elles appartiennent à ce
        // compte, et la personne suivante sur ce téléphone n'a pas à ouvrir
        // sur le voyage de la précédente.
        visites.toutOublier()
        // L'abonnement de ce compte ne doit pas suivre le prochain — voir
        // ``SubscriptionSession/reset()``.
        subscription.reset()
        push?.disconnect()
        path.removeAll()
        stage = .signedOut
    }

    /// Ferme la session.
    ///
    /// L'ordre compte : on vide d'abord la pile de navigation, sinon l'écran de
    /// profil resterait poussé au-dessus de l'écran d'entrée le temps de
    /// l'animation. ``MemoBookAPI/signOut()`` ne peut pas échouer — il oublie le
    /// jeton local même si le serveur est injoignable — donc rien à rattraper
    /// ici : quelqu'un qui demande à sortir sort.
    private func signOut() {
        Task {
            await dependencies.api.signOut()
            // Et ce que l'app gardait de ce compte : le dernier accueil reçu
            // dort sur le disque pour être relu hors ligne, il ne doit pas
            // attendre la personne suivante sur ce téléphone.
            await dependencies.forgetAccountContent()
            visites.toutOublier()
            // Ce que la session savait de l'abonnement — un achat, une
            // résiliation, « déjà abonné » — appartient à ce compte. La
            // suppression du compte passe aussi par ici (03/10/2026).
            subscription.reset()
            // Le serveur a oublié le jeton avec la session ; l'app oublie la
            // session à qui elle l'avait remis.
            push?.disconnect()
            path.removeAll()
            stage = .signedOut
        }
    }

    /// Ouvre l'écran d'une notification touchée — ou d'un lien `memobook://`.
    ///
    /// **Une pile neuve**, posée sur le voyage : la flèche de retour ramène au
    /// voyage, puis à l'accueil, comme si on y était allé à la main — et non à
    /// l'écran qu'on regardait avant de toucher la notification, qui n'a rien à
    /// voir avec elle. Hors session, le lien attend : l'entrée le rouvrira.
    private func openPendingNotification() {
        guard case .signedIn = stage, let push, let link = push.pendingLink else { return }
        push.pendingLink = nil

        switch link {
        case .paywall:
            showsNotificationPaywall = true
        case .subscription:
            // Déjà marqué à l'arrivée du lien ; redit ici pour un lien posé
            // par un autre chemin que `pendingLink`.
            tripEndRemindedDay = TripEndReminder.today()
            managesSubscriptionFromNotification = true
        case .newTrip:
            path = [.tripCreation]
        case .record:
            // Aucune notification ne porte ce lien ; il arrive par
            // `onOpenURL`, qui le traite avant d'en venir ici. On le sert
            // quand même, pour qu'un lien posé par un autre chemin que le
            // widget fasse la même chose.
            pendingRecordingRequest = true
            openPendingRecording()
        case .join(let code):
            pendingInviteCode = code
            openPendingInvite()
        case .chat(let tripId), .bookPreview(let tripId):
            // Même garde-fou que depuis l'accueil : un identifiant qui n'est
            // pas celui d'une ressource n'ouvre rien.
            guard UUID(uuidString: tripId) != nil else { return }
            let screen: HomeRoute =
                switch link {
                case .bookPreview: .bookPreview(memoId: tripId)
                default: .chat(tripId: tripId, stepId: nil)
                }
            path = [.trip(id: tripId), screen]
        }
    }

    /// **Ouvre la feuille d'enregistrement après un appui sur le widget**
    /// (T324).
    ///
    /// Elle se pose sur l'**accueil**, et pas ailleurs : c'est l'accueil qui
    /// sait quel est le voyage en cours, et le vocal du widget doit partir là
    /// où part celui du gros bouton. L'instantané que la tuile affiche ne
    /// décide de rien — voir ``CurrentTripSnapshot``.
    ///
    /// Hors session, l'appui attend : l'entrée le rouvrira.
    private func openPendingRecording() {
        guard pendingRecordingRequest, case .signedIn = stage else { return }
        pendingRecordingRequest = false

        guard !path.isEmpty else {
            homeRecordingRequest += 1
            return
        }
        // ⚠️ **La feuille attend que la pile soit redescendue.** Présenter une
        // feuille pendant que des écrans se dépilent, c'est présenter dans le
        // vide : iOS l'avale sans rien dire, et l'appui sur le widget aurait
        // l'air de n'avoir rien fait.
        path.removeAll()
        Task { @MainActor in
            try? await Task.sleep(for: .milliseconds(350))
            homeRecordingRequest += 1
        }
    }

    /// **Rejoint le voyage d'un lien d'invitation, puis ouvre son écran
    /// d'accueil** (Hugo, 18/10/2026). Une pile neuve, comme une notification :
    /// la flèche de retour ramène à l'accueil. Déjà membre, le serveur rend le
    /// même voyage (`POST /v1/trips/join`) : le lien ouvre simplement le voyage.
    /// Hors session, le code attend l'entrée.
    private func openPendingInvite() {
        guard case .signedIn = stage, let code = pendingInviteCode else { return }
        pendingInviteCode = nil
        Task {
            do {
                let joined = try await dependencies.api.joinTrip(code: code)
                homeReloadRequest += 1
                path = [.trip(id: joined.trip.id)]
                // Le message fugitif, une fois le voyage ouvert : il dit ce
                // qui vient de se passer, puis s'en va (Hugo, 10/11/2026).
                // **Pas sur son propre voyage** : rouvrir son propre lien
                // n'est pas « rejoindre », et l'annoncer serait absurde.
                let owner = joined.trip.companions.first { $0.isOwner }
                if owner?.isViewer != true {
                    toast = BookCopy.Invite.joined(owner: owner?.name ?? "")
                }
            } catch let error as APIError {
                if case .server(let status, let reason, _) = error, status == 404 || reason == "trip_not_found" {
                    routingProblem = BookCopy.Invite.linkNotFound
                } else {
                    routingProblem = error.localizedDescription
                }
            } catch {
                routingProblem = error.localizedDescription
            }
        }
    }

    /// Où mène chaque intention de l'accueil.
    ///
    /// Les voyages sont désormais une ressource du back-end : l'accueil vient
    /// de `GET /v1/home`, l'écran d'un voyage de `GET /v1/trips/:id`, et
    /// l'identifiant qui les relie est celui du serveur. Ouvrir une carte mène
    /// donc au voyage qu'elle montrait — mais aucune de ses étapes ne mène
    /// encore au carnet, faute d'un identifiant commun.
    ///
    /// L'impression n'a pas d'écran dessiné : elle ne mène nulle part, et c'est
    /// ici que ça se voit. La carte de découverte, elle, ouvre désormais la
    /// galerie des carnets de la communauté.
    ///
    /// L'envoi d'un vocal, lui, ne passe pas par ici : la feuille le rend à
    /// ``HomeModel/upload(_:)``, qui l'envoie aux carnets en cours. Ce qui
    /// passe par ici, c'est **la suite** — on arrive dans la conversation du
    /// voyage, le vocal déjà posé dans le fil (``RecordingHandoff``).
    private func handle(_ intent: HomeIntent) {
        switch intent {
        case .openProfile:
            path.append(.profile)
        case .openTrip(let id):
            // **On n'ouvre pas un voyage dont l'identifiant n'est pas celui
            // d'une ressource.** Les voyages du bac à sable n'existent que dans
            // l'app : les pousser quand même ouvrait un écran vide sur
            // « Requête invalide. » — le 400 que le serveur renvoie à un
            // identifiant qui n'est pas un UUID, et qui n'a rien à dire à
            // l'utilisateur. On reste sur l'accueil, et on le dit.
            guard UUID(uuidString: id) != nil else {
                routingProblem =
                    "Ce voyage n’existe pas encore sur ton compte : il n’y a rien à ouvrir."
                return
            }
            // Sortir de la création **remplace** l'étape au lieu de s'empiler
            // dessus : la flèche de retour du voyage doit ramener à l'accueil,
            // et non au formulaire qu'on vient de finir. Les deux écritures
            // n'en font qu'une, ce qui évite la page blanche qu'un `dismiss()`
            // suivi d'un empilement laissait derrière lui.
            if path.last == .tripCreation { path.removeLast() }
            visites.noter(id)
            path.append(.trip(id: id))
        case .openGallery:
            path.append(.gallery)
        case .openPublicBook(let trip, let resumableTripId):
            path.append(.publicBook(trip: trip, resumableTripId: resumableTripId))
        case .createTrip:
            path.append(.tripCreation)
        case .orderPrint(let tripId):
            // **L'imprimante ouvre l'aperçu**, et non un tunnel de commande.
            // On ne commande pas un carnet qu'on n'a pas vu : l'aperçu porte
            // « Commander ce carnet » en bas de page, donc rien n'est perdu —
            // on ajoute seulement l'étape qui manquait.
            guard UUID(uuidString: tripId) != nil else {
                routingProblem =
                    "Ce voyage n’existe pas encore sur ton compte : il n’y a rien à prévisualiser."
                return
            }
            path.append(.bookPreview(memoId: tripId))
        case .shareTrip(let id):
            guard UUID(uuidString: id) != nil else {
                routingProblem =
                    "Ce voyage n’existe pas encore sur ton compte : il n’y a rien à partager."
                return
            }
            path.append(.bookPreview(memoId: id, sharing: true))
        case .openMap:
            path.append(.map)
        case .openHelp:
            path.append(.support)
        case .openConversation(let tripId, let handoff):
            // Le paquet est posé **avant** la destination : c'est en se
            // construisant que la conversation le lit.
            recordingHandoff = handoff
            path.append(.chat(tripId: tripId, stepId: nil))
        case .importFromPolarsteps:
            break
        }
    }

    /// Où mène chaque intention de l'accueil d'un voyage.
    ///
    /// Les deux mènent au **même** écran : raconter la suite et ouvrir une
    /// étape sont la même conversation, posée à deux endroits différents du
    /// voyage. C'est ce qui évite un deuxième écran de saisie qui aurait dit la
    /// même chose.
    private func handle(_ intent: TripIntent) {
        switch intent {
        case .tellMore(let tripId):
            path.append(.chat(tripId: tripId, stepId: nil))
        case .openStep(let tripId, let stepId):
            path.append(.chat(tripId: tripId, stepId: stepId))
        case .openMap:
            path.append(.map)
        case .openSettings(let tripId):
            path.append(.tripSettings(id: tripId))
        case .openBookPreview(let tripId):
            path.append(.bookPreview(memoId: tripId))
        case .openHelp:
            path.append(.support)
        }
    }

    /// Où mènent les intentions du profil.
    private func handle(_ intent: ProfileIntent) {
        switch intent {
        case .openTrip(let id):
            // Même garde-fou que depuis l'accueil : un voyage du bac à sable
            // n'a pas d'identifiant de ressource, et n'ouvre rien.
            guard UUID(uuidString: id) != nil else {
                routingProblem =
                    "Ce voyage n’existe pas encore sur ton compte : il n’y a rien à ouvrir."
                return
            }
            visites.noter(id)
            path.append(.trip(id: id))
        case .openGallery:
            path.append(.gallery)
        case .openHelp:
            path.append(.support)
        case .openTermsOfUse:
            path.append(.legal(.termsOfUse))
        case .openPrivacyPolicy:
            path.append(.legal(.privacyPolicy))
        case .orderBook(let memoId):
            guard UUID(uuidString: memoId) != nil else {
                routingProblem =
                    "Ce voyage n’existe pas encore sur ton compte : il n’y a rien à commander."
                return
            }
            path.append(.order(memoId: memoId))
        }
    }

    /// Où mène l'unique intention d'un document légal : le support, par
    /// « Découvrir notre FAQ ».
    private func handle(_ intent: LegalIntent) {
        switch intent {
        case .openHelp:
            path.append(.support)
        }
    }

    /// Où mène chaque intention de la conversation.
    private func handle(_ intent: ChatIntent) {
        switch intent {
        case .openSettings(let tripId):
            path.append(.tripSettings(id: tripId))
        case .openBookPreview(let memoId):
            path.append(.bookPreview(memoId: memoId))
        }
    }

    /// Où mène chaque intention des paramètres d'un voyage.
    ///
    /// Quatre destinations : l'aperçu du carnet, les personnalisations, le
    /// tunnel de commande, le support — et une sortie,
    /// quand le voyage vient d'être supprimé. Cinq lignes de plus ouvrent leur
    /// **feuille** sans passer par ici (``TripSettingsSheet``). Restent deux
    /// lignes inertes — renommer, relier un Tricount —, et elles le sont
    /// toujours faute de maquette, pas faute de branchement.
    private func handle(_ intent: TripSettingsIntent) {
        switch intent {
        case .openBookPreview:
            // Le carnet d'un voyage porte aujourd'hui le même identifiant que
            // lui : un voyage est un `memo` côté serveur. La distinction existe
            // dans les routes (`/v1/trips/:id` et `/v1/memos/:id`) parce qu'elle
            // existera dans le produit — un voyage pourra donner deux carnets.
            guard let tripId = currentTripId else { return }
            path.append(.bookPreview(memoId: tripId))
        case .openCustomisation:
            guard let tripId = currentTripId else { return }
            path.append(.bookCustomisation(tripId: tripId))
        case .openHelp:
            path.append(.support)
        case .orderBook:
            // « Commander le carnet » ouvre le tunnel de commande, comme le
            // bouton de l'aperçu (Hugo, 15/09/2026). Le tunnel lit son propre
            // contexte et dit lui-même s'il n'y a rien à imprimer.
            guard let memoId = currentTripId else { return }
            path.append(.order(memoId: memoId))
        case .tripDeleted:
            // Le voyage n'existe plus : derrière les réglages il y avait le
            // voyage lui-même, ou sa conversation — reculer d'un cran
            // rouvrirait un écran sur un 404. On revient à l'accueil, qui se
            // relit en réapparaissant.
            path.removeAll()
        case .connectTricount:
            break
        case .manageSubscription:
            path.append(.manageSubscription)
        }
    }

    /// Où mènent les intentions des personnalisations.
    private func handle(_ intent: BookCustomisationIntent) {
        switch intent {
        case .openCovers:
            openCovers()
        case .openBookPreview:
            guard let tripId = currentTripId else { return }
            path.append(.bookPreview(memoId: tripId))
        case .openHelp:
            path.append(.support)
        }
    }

    /// Où mène chaque intention du parcours des couvertures.
    ///
    /// Les trois écrans se poussent sur la pile plutôt que de remplacer le choix
    /// des couvertures : c'est ce qui rend la flèche de retour — et le glissé
    /// depuis le bord — juste sans rien écrire.
    private func handle(_ intent: CoversIntent) {
        guard let tripId = currentTripId else { return }

        switch intent {
        case .openStyle: path.append(.coverStyle(tripId: tripId))
        case .openPhoto: path.append(.coverPhoto(tripId: tripId))
        case .openTexts: path.append(.coverTexts(tripId: tripId))
        case .openCustomisation: show(.bookCustomisation(tripId: tripId))
        }
    }

    /// Pousse un écran, **ou revient dessus** s'il est déjà dans la pile.
    ///
    /// Les personnalisations et les couvertures mènent chacune à l'autre
    /// (19/10/2026) : aller et revenir trois fois empilait six écrans, et la
    /// flèche de retour les redéroulait tous. Revenir à celui qu'on a déjà
    /// ouvert garde le chemin court, et ce qu'on y avait réglé.
    private func show(_ route: HomeRoute) {
        if let index = path.lastIndex(of: route) {
            path.removeLast(path.count - index - 1)
        } else {
            path.append(route)
        }
    }

    /// Ouvre le parcours des couvertures, en posant d'abord le modèle que ses
    /// quatre écrans partagent.
    private func openCovers() {
        guard let tripId = currentTripId else { return }

        // Un nouveau voyage demande un nouveau modèle ; le même voyage garde le
        // sien, avec l'onglet et le plat qu'on regardait.
        if coversModel?.tripId != tripId {
            coversModel = dependencies.coversModel(tripId: tripId)
        }
        show(.covers(tripId: tripId))
    }

    /// Où mène chaque intention de l'aperçu du carnet.
    private func handle(_ intent: BookPreviewIntent) {
        switch intent {
        case .customise:
            // « Personnaliser mon carnet » mène aux **personnalisations du
            // carnet**, et non aux réglages du voyage : c'est le style du
            // livre qu'on vient régler en le feuilletant — les pointillés, les
            // quiz, les couvertures —, pas ses dates ni ses co-voyageurs.
            guard let tripId = currentTripId else { return }
            path.append(.bookCustomisation(tripId: tripId))
        case .configureCovers:
            // « Définis maintenant ta 1ère et 4ème de couverture » → « Configurer ».
            // C'est le chemin le plus important vers les couvertures : c'est en
            // feuilletant son carnet qu'on s'aperçoit qu'il n'en a pas.
            openCovers()
        case .order:
            // « Commander ce carnet » ouvre le tunnel en sept étapes. On y
            // arrive **d'ici et de nulle part ailleurs** : l'imprimante de
            // l'accueil mène à l'aperçu, et l'aperçu mène ici. On ne commande
            // pas un carnet qu'on n'a pas vu.
            guard let memoId = currentTripId else { return }
            path.append(.order(memoId: memoId))
        case .shareFeedback:
            // Le mot des fondateurs ouvre un courrier — la feuille s'en occupe
            // elle-même.
            break
        }
    }

    /// Où mène chaque intention du tunnel de commande.
    ///
    /// Le partage n'y est pas : c'est la feuille du système, que la vue
    /// présente elle-même — voir ``OrderView``.
    private func handle(_ intent: OrderIntent) {
        switch intent {
        case .openHelp:
            path.append(.support)
        case .finish:
            // « Retour à l'accueil » **vide la pile** au lieu de reculer d'un
            // écran : derrière la commande il y a l'aperçu, les réglages, le
            // voyage — reculer les rejouerait un par un, et le premier
            // ramènerait sur le paiement d'une commande déjà passée.
            path.removeAll()
        case .openBook(let memoId):
            // « Envie de l'offrir ? » mène au carnet, d'où un exemplaire se
            // recommande. Même raison qu'au-dessus de vider la pile d'abord :
            // le carnet se pose alors sur l'accueil, et sa flèche de retour y
            // ramène au lieu de rouvrir le tunnel.
            path.removeAll()
            path.append(.bookPreview(memoId: memoId))
        }
    }

    /// Le modèle du tunnel de commande.
    ///
    /// Sous `-previewSignedIn` il travaille **en mémoire** : aucun appel réseau
    /// n'aboutirait — c'est la règle de cet interrupteur — et un écran d'erreur
    /// ne montre pas la maquette qu'on cherche à vérifier. Partout ailleurs,
    /// les trois routes du serveur.
    private func orderModel(memoId: String) -> OrderModel {
        #if DEBUG
            if OnboardingStorage.isPreviewingSignedIn {
                return OrderModel(memoId: memoId, email: accountEmail)
            }
        #endif
        return dependencies.orderModel(memoId: memoId, email: accountEmail)
    }

    /// L'adresse du compte connecté. Elle ne sert qu'à une phrase — celle qui
    /// annonce où partira l'email de confirmation d'une commande. `nil` pour un
    /// compte entré par Apple sans adresse relayée : la phrase s'abrège alors
    /// plutôt que de promettre un envoi sans destinataire.
    private var accountEmail: String? {
        guard case .signedIn(let account) = stage else { return nil }
        return account.email
    }

    /// Le voyage ouvert, s'il y en a un dans la pile.
    ///
    /// Il se lit **dans le chemin** plutôt que d'être porté par chaque écran :
    /// l'aperçu et la commande s'ouvrent depuis les réglages d'un voyage, depuis
    /// sa conversation ou depuis son accueil, et tous les trois doivent revenir
    /// au même voyage. Le déduire du chemin évite de le trimballer dans quatre
    /// intentions.
    /// L'écran du dessus pose sa photo sous la barre d'état : l'accueil d'un
    /// voyage. Le voile de T210 s'efface alors — voir `brandStatusBarScrim`.
    private var showsFullBleedPhoto: Bool {
        guard case .signedIn = stage, case .trip = path.last else { return false }
        return true
    }

    private var currentTripId: String? {
        for route in path.reversed() {
            switch route {
            case .trip(let id), .tripSettings(let id), .bookPreview(let id, _),
                .order(let id), .bookCustomisation(let id), .covers(let id),
                .coverStyle(let id), .coverPhoto(let id), .coverTexts(let id):
                return id
            case .chat(let tripId, _):
                return tripId
            // ⚠️ `.publicBook` est dans cette liste et doit y rester : le carnet
            // qu'on lit là est celui de **quelqu'un d'autre**. Le rendre ici
            // ferait croire aux écrans du dessus — aperçu, commande, réglages —
            // qu'on travaille sur un voyage à soi.
            case .profile, .manageSubscription, .gallery, .publicBook, .tripCreation, .memos,
                .map, .support, .legal:
                continue
            }
        }
        return nil
    }

    @ViewBuilder
    private func destination(for route: HomeRoute) -> some View {
        switch route {
        case .profile, .manageSubscription:
            ProfileView(
                model: dependencies.profileModel(),
                statistics: dependencies.statisticsModel(),
                opening: route == .manageSubscription ? .subscription : nil,
                onSignOut: signOut,
                onIntent: handle
            )
        case .trip(let id):
            TripHomeView(
                tripId: id,
                model: dependencies.tripModel(id: id),
                companions: dependencies.tripSettingsModel(tripId: id),
                onIntent: handle
            )
        case .chat(let tripId, let stepId):
            // La file passe par ici parce que c'est par ici qu'on arrive après
            // un enregistrement rapide : le vocal est déjà parti, et la bulle
            // doit suivre son sort au lieu de l'inventer.
            ChatView(
                model: dependencies.chatModel(tripId: tripId, stepId: stepId),
                tripId: tripId,
                stepId: stepId,
                handoff: recordingHandoff,
                onIntent: handle
            )
        case .gallery:
            // La galerie **réémet** des intentions : son bouton du bas crée un
            // carnet ou ramène au voyage en cours. Elles repassent donc par le
            // même routeur que celles de l'accueil, et non par un second.
            GalleryView(model: dependencies.galleryModel(), onIntent: handle)
        case .publicBook(let trip, let resumableTripId):
            // Il **réémet** des intentions comme la galerie : son bouton du bas
            // crée un carnet ou ramène au voyage en cours.
            PublicBookView(
                model: dependencies.publicBookModel(
                    trip: trip,
                    resumableTripId: resumableTripId
                ),
                onIntent: handle
            )
        case .tripCreation:
            // Elle **réémet** une intention, comme la galerie : « Commencer ! »
            // ouvre le voyage qui vient d'être créé, et c'est encore ce
            // routeur-ci qui le pousse.
            TripCreationView(model: dependencies.tripCreationModel(), onIntent: handle)
        case .memos:
            MemoListView()
        case .map:
            MapComingSoonView()
        case .tripSettings(let id):
            TripSettingsView(
                model: dependencies.tripSettingsModel(tripId: id),
                onIntent: handle
            )
        case .bookPreview(let memoId, let sharing):
            BookPreviewFlowView(
                model: dependencies.bookPreviewModel(memoId: memoId),
                opensShare: sharing,
                onIntent: handle
            )
        case .order(let memoId):
            OrderView(model: orderModel(memoId: memoId), onIntent: handle)
        case .bookCustomisation(let tripId):
            BookCustomisationView(
                model: dependencies.bookCustomisationModel(tripId: tripId),
                onIntent: handle
            )
        case .covers(let tripId):
            CoversView(model: covers(for: tripId), onIntent: handle)
        case .coverStyle(let tripId):
            CoverCarouselView(kind: .style, model: covers(for: tripId))
        case .coverPhoto(let tripId):
            CoverCarouselView(kind: .photo, model: covers(for: tripId))
        case .coverTexts(let tripId):
            CoverTextsView(model: covers(for: tripId))
        case .support:
            // Le voyage d'où l'on vient part avec le message (T226).
            SupportView(model: support, tripId: path.lazy.reversed().compactMap(\.supportTripId).first)
        case .legal(let document):
            LegalDocumentView(document: document.content, onIntent: handle)
        }
    }

    /// Le modèle des couvertures, **partagé par les quatre écrans du parcours**.
    ///
    /// Il vit ici et non dans chaque écran pour la même raison que
    /// ``SubscriptionSession`` : plusieurs destinations lisent et écrivent le
    /// même état. On passe du choix au style, puis à la photo, puis aux textes
    /// sans jamais quitter les mêmes deux plats — et l'onglet « 1re / 4e » doit
    /// suivre. Quatre modèles auraient rechargé à chaque pas et perdu l'onglet.
    ///
    /// Il est posé par ``openCovers()``, l'intention qui ouvre le parcours. Le
    /// repli ne sert qu'à une pile restaurée sans elle — et il **garde** ce
    /// qu'il fabrique.
    ///
    /// ⚠️ Sans cette mise de côté, le repli rendait un modèle neuf **à chaque
    /// rendu** : l'écran repartait à vide au premier redessin, l'onglet
    /// revenait sur la première de couverture et la feuille des chiffres
    /// s'ouvrait sur une grille vide. Un modèle ne se fabrique pas dans un
    /// `body` ; l'écriture est donc renvoyée après le rendu en cours.
    private func covers(for tripId: String) -> CoversModel {
        if let coversModel, coversModel.tripId == tripId { return coversModel }

        let model = dependencies.coversModel(tripId: tripId)
        Task { @MainActor in coversModel = model }
        return model
    }
}

extension EnvironmentValues {
    /// Le tracé du M couvre encore l'écran.
    ///
    /// Il descend jusqu'à l'accueil pour que celui-ci retarde sa cascade
    /// d'apparition : elle doit **prolonger** le tracé, donc commencer quand le
    /// voile se lève, et non pendant qu'il cache tout.
    @Entry var launchOverlayIsVisible: Bool = false
}

/// Ce que l'écran d'entrée peut pousser. Une seule destination, et c'est très
/// bien : Apple et Google se règlent **sur** l'accueil, sans quitter l'écran.
enum SignedOutRoute: Hashable {
    /// Inscription et connexion par e-mail, sous leur sélecteur.
    case email
    /// Les conditions d'utilisation, par le lien de la mention légale — on doit
    /// pouvoir les lire avant de créer un compte (T151).
    case termsOfUse
}

/// Les destinations que l'accueil peut pousser.
enum HomeRoute: Hashable {
    case profile
    /// Le profil, « Mon abonnement » ouvert dessus — « Résilier » de la ligne
    /// « Crédit du jour » des réglages d'un voyage (18/10/2026).
    case manageSubscription
    case trip(id: String)
    /// La conversation avec MEMO. `stepId` la pose sur une étape précise ;
    /// `nil` la pose sur le voyage entier.
    case chat(tripId: String, stepId: String?)
    /// Les carnets de la communauté, ouverts par la carte de découverte.
    case gallery
    /// **Un carnet de la communauté, ouvert** par sa carte dans la galerie
    /// (T236).
    ///
    /// La carte voyage dans la destination, et pas seulement son identifiant :
    /// l'écran s'ouvre sur le titre et la photo qu'elle montrait déjà, au lieu
    /// d'ouvrir sur un vide le temps d'un aller-retour réseau.
    case publicBook(trip: GalleryTrip, resumableTripId: String?)
    /// Les six étapes de « Créer un voyage ».
    case tripCreation
    case memos
    /// « La carte sera bientôt disponible » (T343). Sans identifiant : tant que
    /// la carte n'existe pas, l'écran est le même pour tous les voyages.
    case map
    /// Les réglages d'un voyage, ouverts par la roue crantée — depuis son
    /// accueil comme depuis la conversation.
    case tripSettings(id: String)
    /// L'aperçu du carnet : la page qui se monte, puis le PDF qu'on feuillette.
    ///
    /// L'identifiant est celui du **carnet** et non du voyage : c'est le carnet
    /// qu'on compose, et `memos` est la ressource qui le porte. `sharing`
    /// ouvre l'aperçu **sur sa feuille de partage** — le tiroir d'une carte de
    /// l'accueil.
    case bookPreview(memoId: String, sharing: Bool = false)
    /// Les sept étapes de « Commander mon Carnet ».
    ///
    /// On n'y arrive **que par l'aperçu** : on ne commande pas un carnet qu'on
    /// n'a pas vu. L'identifiant est celui du carnet, comme pour l'aperçu.
    case order(memoId: String)
    /// Les personnalisations du carnet, ouvertes par « Style du carnet ».
    case bookCustomisation(tripId: String)

    /// Les deux plats du carnet. On y arrive par la ligne « Couvertures » des
    /// personnalisations, et par la pastille « Configurer » posée sur la
    /// première et la dernière page de l'aperçu PDF.
    case covers(tripId: String)
    /// Les trois écrans qui changent un plat. **Trois destinations et non trois
    /// états d'une même vue** : le geste de retour d'iOS — la flèche comme le
    /// glissé depuis le bord — doit ramener au choix des couvertures, pas
    /// quitter le parcours. Elles partagent le modèle que ``RootView`` tient
    /// pour elles.
    case coverStyle(tripId: String)
    case coverPhoto(tripId: String)
    case coverTexts(tripId: String)

    /// Le support, ouvert par tous les « Besoin d'aide ? » de l'app.
    ///
    /// Sans identifiant : l'aide n'appartient à aucun voyage. C'est aussi ce qui
    /// fait qu'on y arrive de l'accueil, du profil et du paywall, où il n'y a
    /// pas de voyage ouvert.
    case support
    /// Un document légal, depuis le groupe légal du profil. Sans identifiant
    /// de voyage, pour la même raison que le support.
    case legal(LegalRoute)
}

/// Les documents légaux que l'app sait ouvrir. Une énumération et non le
/// ``LegalDocument`` lui-même dans la route : un chemin restauré ne doit
/// porter qu'un nom, pas onze chapitres de texte.
enum LegalRoute: Hashable {
    case termsOfUse
    case privacyPolicy

    var content: LegalDocument {
        switch self {
        case .termsOfUse: TermsOfUse.document
        case .privacyPolicy: PrivacyPolicy.document
        }
    }
}

/// Le secret d'un lien de réinitialisation reçu quand on est déjà entré, tel
/// que la feuille du nouveau mot de passe le présente.
struct ResetLinkToken: Identifiable {
    let value: String
    var id: String { value }
}
