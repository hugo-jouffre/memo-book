import Foundation
import MemoBookCore
import MemoBookNetworking
import MemoBookPayments
import Observation

/// Ce que le tunnel de commande sait faire : porter les sept étapes, tenir le
/// brouillon, et demander au serveur ce qu'il est le seul à savoir — les prix.
///
/// Comme ``HomeModel`` et ``ProfileModel``, il ne connaît pas `MemoBookAPI` :
/// il reçoit trois fonctions. L'app y branche les routes, les aperçus n'en
/// fournissent aucune et tombent sur le jeu d'essai — c'est ce qui montre les
/// sept étapes sans serveur.
@MainActor
@Observable
public final class OrderModel {
    /// Où en est le chargement de ce que les sept étapes lisent.
    public enum Phase: Equatable {
        /// La page est dessinée, ses valeurs ne sont pas encore arrivées : les
        /// squelettes tiennent leur place. **L'écran ne disparaît jamais.**
        case loading
        case ready
        /// Le contexte n'est pas venu. L'écran garde son en-tête et propose de
        /// réessayer — jamais un mur d'erreur.
        case failed(String)
    }

    public private(set) var phase: Phase = .loading
    public private(set) var context: OrderContext?

    public private(set) var step: OrderStep = .start

    /// Le sens du dernier changement d'étape. C'est lui qui décide du côté par
    /// lequel la nouvelle étape entre — sans quoi un retour se jouerait comme
    /// une avance, et le geste ne raconterait plus rien.
    public private(set) var isAdvancing = true

    public var draft: PrintOrderDraft

    /// Le récapitulatif, par couple (exemplaires, rapidité).
    ///
    /// **Un cache et non une valeur** : revenir de l'étape 5 à l'étape 3 puis
    /// repartir en avant ne doit pas rappeler le serveur pour la même réponse.
    /// La clé porte les deux seuls choix dont le montant dépend.
    private var quotes: [QuoteKey: OrderQuote] = [:]
    public private(set) var isQuoting = false
    public private(set) var quoteError: String?

    /// La commande passée. C'est elle qui remplit l'écran de confirmation.
    public private(set) var order: PrintOrder?
    public private(set) var isSubmitting = false

    /// La carte est acceptée, et on attend que notre serveur l'apprenne — voir
    /// ``settled(_:)``. **Distinct de ``isSubmitting``**, qui court dès l'appui
    /// et pendant toute la saisie de la carte : « On confirme ton paiement… »
    /// y annoncerait un paiement qui n'a pas eu lieu (T331).
    public private(set) var isConfirmingPayment = false

    /// Ce qui a empêché de payer. Affiché **dans la feuille de paiement**, là
    /// où se corrige le choix — pas en haut d'un écran qu'on vient de quitter.
    public private(set) var paymentError: String?

    /// « Payer » a été touché sur un carnet qu'aucune composition n'a rendu —
    /// voir ``BookCopy/Order/Payment/noRender``. Ce n'est pas une panne : rien
    /// n'a raté, il manque le carnet. L'étape le dit donc en notice
    /// d'information, sous le geste, et non en bandeau d'erreur.
    public private(set) var isMissingRender = false

    /// L'erreur d'une étape, posée en bandeau sous son en-tête.
    public private(set) var errorMessage: String?

    private let memoId: String
    private let email: String?
    private let loadContext: (String) async throws -> OrderContext
    private let loadQuote: (String, Int, ShippingSpeed, [PrintedCopyOptions]) async throws -> OrderQuote
    private let submit: (String, NewPrintOrderRequest) async throws -> PlacedPrintOrder
    private let requestShareLink: (String) async throws -> URL
    private let setWhatsApp: (String, String?) async throws -> PrintOrder

    /// Qui ouvre la feuille de paiement. Une fonction et non le SDK : les
    /// previews Xcode en passent une qui n'appelle personne.
    private let presentPayment: (PaymentIntentTicket) async -> PaymentOutcome

    /// Relit la commande auprès du serveur. `nil` dans les previews Xcode, qui n'ont
    /// pas de serveur à qui demander — la commande y est réglée d'avance.
    private let reloadOrder: ((String) async throws -> PrintOrder)?

    /// Rouvre la feuille sur **la même** intention, et abandonne un brouillon
    /// qui ne correspond plus — voir ``pay()``. `nil` en aperçu.
    private let resumePayment: ((String) async throws -> ResumedOrderPayment)?
    private let cancelOrder: ((String) async throws -> PrintOrder)?

    /// Ce que la commande en cours a été passée avec. C'est ce qui dit si
    /// « Payer » peut la reprendre, ou si l'adresse, les exemplaires ou la
    /// rapidité ont changé depuis.
    private var placedRequest: NewPrintOrderRequest?

    /// L'accord de suivi est en train de partir. Le bouton tourne plutôt que de
    /// basculer avant que le serveur ait confirmé.
    public private(set) var isSavingWhatsApp = false

    /// Le lien de prévisualisation, une fois demandé. Gardé : la route est
    /// idempotente côté serveur, mais un aller-retour de moins est un
    /// aller-retour de moins.
    public private(set) var shareLink: URL?
    public private(set) var isPreparingLink = false

    /// La tâche de devis en cours. Gardée pour l'annuler : taper cinq fois sur
    /// « + » ne doit pas laisser cinq réponses se courir après.
    private var quoteTask: Task<Void, Never>?

    private struct QuoteKey: Hashable {
        let copies: Int
        let speed: ShippingSpeed
        /// **Ce que les options changent au montant** : « Zones libres » se
        /// facture par exemplaire qui le porte (3,00 €), et c'est le seul
        /// extra qui coûte. Deux choix d'options qui facturent pareil
        /// partagent donc la même réponse.
        let freeZonesCopies: Int
    }

    /// La clé du devis courant — voir ``QuoteKey``.
    private var quoteKey: QuoteKey {
        QuoteKey(
            copies: draft.copies,
            speed: draft.shippingSpeed,
            freeZonesCopies: draft.copyOptions.filter(\.freeZonesEnabled).count
        )
    }

    public init(
        memoId: String,
        email: String? = nil,
        context: @escaping (String) async throws -> OrderContext = { _ in .fixture },
        quote: @escaping (String, Int, ShippingSpeed, [PrintedCopyOptions]) async throws -> OrderQuote = {
            _, copies, speed, _ in .fixture(copies: copies, speed: speed)
        },
        submit: @escaping (String, NewPrintOrderRequest) async throws -> PlacedPrintOrder = {
            memoId, request in
            // Le jeu d'essai répond comme le serveur à une commande sans
            // rendu : c'est ce qui montre la notice dans le bac à sable.
            // (Écrit en clair : un argument par défaut public ne voit que ce
            // qui l'est.)
            guard request.renderId != nil else {
                throw APIError.server(
                    statusCode: 409,
                    code: "no_render",
                    message: BookCopy.Order.Payment.noRender
                )
            }
            return .fixture(memoId: memoId, request: request)
        },
        shareLink: @escaping (String) async throws -> URL = { memoId in
            BookPreview.sampleShareLink(memoId: memoId)
        },
        setWhatsApp: @escaping (String, String?) async throws -> PrintOrder = { _, _ in
            .fixture(memoId: "preview", request: .previewRequest)
        },
        presentPayment: @escaping (PaymentIntentTicket) async -> PaymentOutcome = { _ in
            .succeeded
        },
        reloadOrder: ((String) async throws -> PrintOrder)? = nil,
        resumePayment: ((String) async throws -> ResumedOrderPayment)? = nil,
        cancelOrder: ((String) async throws -> PrintOrder)? = nil
    ) {
        self.memoId = memoId
        self.email = email
        self.loadContext = context
        self.loadQuote = quote
        self.submit = submit
        self.requestShareLink = shareLink
        self.setWhatsApp = setWhatsApp
        self.presentPayment = presentPayment
        self.reloadOrder = reloadOrder
        self.resumePayment = resumePayment
        self.cancelOrder = cancelOrder
        self.draft = PrintOrderDraft(shipping: .empty)
    }

    // MARK: - Ouvrir

    /// Charge ce que les sept étapes lisent. Idempotent : revenir sur l'écran
    /// ne relance rien si la réponse est déjà là.
    public func load() async {
        if case .ready = phase { return }

        do {
            let loaded = try await loadContext(memoId)
            context = loaded

            // Le brouillon part de ce que le serveur propose : l'adresse du
            // profil et le style du carnet. Personne ne ressaisit ce qu'on sait
            // déjà. La carte, elle, se choisit dans la feuille de Stripe.
            draft = PrintOrderDraft(
                copies: 1,
                shippingSpeed: .standard,
                shipping: loaded.shipping,
                copyOptions: [loaded.options.moved(to: 1)]
            )
            phase = .ready

            // Le premier devis part tout de suite : il sera là bien avant que
            // quiconque ait rempli son adresse, et l'étape 5 s'ouvrira sans
            // attente.
            refreshQuote()
        } catch {
            phase = .failed(error.localizedDescription)
        }
    }

    public func retry() async {
        phase = .loading
        await load()
    }

    // MARK: - Avancer, reculer

    /// On commande un carnet que le serveur n'a pas encore composé.
    ///
    /// **La porte de service de la première étape** (Hugo, 19/09/2026). Le
    /// tunnel refuse de s'ouvrir sans rendu — c'est le bon défaut, on ne fait
    /// pas imprimer ce qui n'existe pas —, mais il n'y avait alors aucun moyen
    /// de voir les six étapes suivantes sur un compte dont aucun carnet n'est
    /// composé. Le lien de la boîte lève le verrou, et il est **dans l'app
    /// livrée** : un carnet se compose pendant qu'on remplit son adresse, et
    /// refuser la commande pour ça ferait perdre la vente.
    public private(set) var ordersWithoutRender = false

    public func orderWithoutRender() {
        ordersWithoutRender = true
    }

    /// L'étape courante laisse-t-elle passer ?
    public var canContinue: Bool {
        switch step {
        case .start: context?.renderId != nil || ordersWithoutRender
        case .shipping: draft.hasCompleteAddress
        case .copies: draft.copies >= 1
        case .speed: true
        case .summary: quote != nil
        // Rien à choisir avant « Payer » : la feuille de Stripe porte le moyen
        // de paiement, cartes enregistrées comprises.
        case .payment: true
        case .confirmation: false
        }
    }

    public func advance() {
        guard canContinue, let next = OrderStep(rawValue: step.rawValue + 1) else { return }
        errorMessage = nil
        isAdvancing = true
        step = next
    }

    private var previousStep: OrderStep? {
        step.allowsGoingBack ? OrderStep(rawValue: step.rawValue - 1) : nil
    }

    /// `false` quand la flèche et le glissé quittent le tunnel.
    public var canGoBack: Bool { previousStep != nil }

    /// Recule d'une étape. Rend `false` quand il n'y a plus d'étape derrière —
    /// c'est alors à l'écran de quitter le tunnel.
    @discardableResult
    public func goBack() -> Bool {
        guard let previous = previousStep else { return false }
        errorMessage = nil
        isAdvancing = false
        step = previous
        return true
    }

    // MARK: - Étape 3 — les exemplaires

    public static let maximumCopies = 20

    public func addCopy() {
        guard draft.copies < Self.maximumCopies else {
            errorMessage = BookCopy.Order.Copies.maximumReached
            return
        }
        errorMessage = nil
        setCopies(draft.copies + 1)
    }

    public func removeCopy() {
        guard draft.copies > 1 else {
            errorMessage = BookCopy.Order.Copies.minimumReached
            return
        }
        errorMessage = nil
        setCopies(draft.copies - 1)
    }

    private func setCopies(_ count: Int) {
        draft.copies = count
        draft.alignCopyOptions(defaults: context?.options ?? PrintedCopyOptions(position: 1))
        refreshQuote()
    }

    /// Les trois gestes de l'étape 3 appartiennent au **brouillon** : ce sont
    /// des règles sur des données, pas des règles d'écran, et elles se testent
    /// donc sans simulateur. Voir ``PrintOrderDraft``.
    public func setOption(
        _ option: PrintedCopyOption,
        to isOn: Bool,
        forCopyAt position: Int
    ) {
        draft.setOption(option, to: isOn, forCopyAt: position)
        // « Zones libres » se facture (27/10/2026) : le récapitulatif doit
        // suivre le geste, comme il suit le nombre d'exemplaires.
        refreshQuote()
    }

    public func followsFirstCopy(_ position: Int) -> Bool {
        draft.followsFirstCopy(position)
    }

    public func setFollowsFirstCopy(_ follows: Bool, forCopyAt position: Int) {
        draft.setFollowsFirstCopy(follows, forCopyAt: position)
        // Recopier le premier exemplaire peut allumer ou éteindre ses zones
        // libres : même raison que ci-dessus.
        refreshQuote()
    }

    // MARK: - Étape 4 — la rapidité

    public func select(speed: ShippingSpeed) {
        guard draft.shippingSpeed != speed else { return }
        draft.shippingSpeed = speed
        refreshQuote()
    }

    // MARK: - Étape 5 — le récapitulatif

    /// Le devis du couple choisi, s'il est déjà arrivé.
    public var quote: OrderQuote? {
        quotes[quoteKey]
    }

    /// Demande le récapitulatif du couple courant, sauf s'il est déjà en cache.
    ///
    /// Appelé à **chaque** changement d'exemplaires ou de rapidité, donc bien
    /// avant l'étape 5 : quand on y arrive, la réponse est là.
    public func refreshQuote() {
        let key = quoteKey
        quoteTask?.cancel()
        guard quotes[key] == nil else {
            quoteError = nil
            isQuoting = false
            return
        }

        isQuoting = true
        quoteError = nil
        quoteTask = Task { [weak self] in
            guard let self else { return }
            do {
                let loaded = try await loadQuote(memoId, key.copies, key.speed, draft.copyOptions)
                guard !Task.isCancelled else { return }
                quotes[key] = loaded
                quoteError = nil
            } catch {
                guard !Task.isCancelled else { return }
                quoteError = error.localizedDescription
            }
            if !Task.isCancelled { isQuoting = false }
        }
    }

    // MARK: - Étape 6 — payer

    /// Enregistre la commande, l'encaisse, puis ouvre la confirmation.
    ///
    /// Le montant n'est **pas** envoyé : le serveur le recalcule. Ce que l'app
    /// a affiché ne l'engage pas, sans quoi un total deviendrait réécrivable.
    ///
    /// Deux chemins :
    ///
    /// - feuille Stripe, puis relecture de la commande ;
    /// - le serveur n'a pas donné de quoi ouvrir la feuille → on le dit. C'est
    ///   une panne de configuration, et afficher la confirmation annoncerait
    ///   une commande payée qui ne l'est pas.
    ///
    /// Le troisième — la cagnotte qui couvrait tout, sans feuille — est parti
    /// avec elle (Hugo, 06/10/2026, T230).
    ///
    /// **Une commande déjà passée se reprend** (01/10/2026). « Payer » après une
    /// feuille refermée ou une carte refusée créait une seconde commande. Si
    /// rien n'a changé depuis, on rouvre la feuille sur **la même** intention ;
    /// si l'adresse, les exemplaires ou la rapidité ont changé, l'ancienne
    /// commande est abandonnée avant d'en passer une neuve.
    ///
    /// **Sans rendu, le serveur choisit** (06/10/2026). Le tunnel peut s'ouvrir
    /// sur un carnet pas encore composé ; la commande part alors sans
    /// `renderId`, et le serveur prend le dernier rendu prêt — celui d'une
    /// composition qui a pu aboutir pendant qu'on remplissait son adresse. S'il
    /// n'y en a aucun (`409 no_render`), l'étape le dit au lieu de ne rien
    /// faire, ce qu'elle faisait.
    public func pay() async {
        guard !isSubmitting, context != nil else { return }

        isSubmitting = true
        paymentError = nil
        isMissingRender = false
        defer { isSubmitting = false }

        let request = NewPrintOrderRequest(renderId: context?.renderId, draft: draft)

        do {
            let payment: OrderPayment
            if let resumed = try await resumeIfUnchanged(request) {
                order = resumed.order
                guard let resumedPayment = resumed.payment else {
                    // Plus rien à régler : payée entre-temps, ou en cours.
                    order = await settled(resumed.order)
                    showConfirmation()
                    return
                }
                payment = resumedPayment
            } else {
                await abandonPlacedOrder()
                let placed = try await submit(memoId, request)
                order = placed.order
                placedRequest = request
                payment = placed.payment
            }

            guard let placedOrder = order else { return }

            switch payment.settlement {
            case .unavailable:
                paymentError = BookCopy.Order.Payment.unavailable
                return

            case .card(let ticket):
                switch await presentPayment(ticket) {
                case .cancelled:
                    // Pas une erreur, un choix — donc pas de message. La
                    // commande reste en brouillon, et « Payer » la reprendra
                    // sur la même intention : pas de second débit.
                    return

                case .failed(let message):
                    paymentError = message
                    return

                case .succeeded:
                    order = await settled(placedOrder)
                }
            }

            showConfirmation()
        } catch {
            if Self.isMissingRender(error) {
                isMissingRender = true
            } else {
                paymentError = error.localizedDescription
            }
        }
    }

    /// Le refus du serveur quand le voyage n'a aucun rendu prêt.
    nonisolated static let missingRenderCode = "no_render"

    nonisolated static func isMissingRender(_ error: any Error) -> Bool {
        (error as? APIError)?.code == missingRenderCode
    }

    /// La commande déjà passée, rouverte — si elle existe, si elle attend
    /// encore d'être payée, et si rien n'a changé depuis. `nil` sinon : il
    /// faut en passer une neuve.
    private func resumeIfUnchanged(_ request: NewPrintOrderRequest) async throws -> ResumedOrderPayment? {
        guard let order, order.status == .draft, request == placedRequest, let resumePayment else {
            return nil
        }
        do {
            return try await resumePayment(order.id)
        } catch {
            // Expirée (409) ou introuvable : on repart d'une commande neuve.
            // L'ancienne a rendu sa réservation de son côté.
            placedRequest = nil
            self.order = nil
            return nil
        }
    }

    /// Abandonne la commande en brouillon qui ne correspond plus, avant d'en
    /// passer une neuve. Sans réponse du serveur, le ménage des brouillons
    /// s'en chargera.
    private func abandonPlacedOrder() async {
        guard let stale = order, stale.status == .draft else { return }
        _ = try? await cancelOrder?(stale.id)
        order = nil
        placedRequest = nil
    }

    private func showConfirmation() {
        isAdvancing = true
        step = .confirmation
    }

    /// Combien de fois relire la commande avant de passer à la confirmation.
    ///
    /// Une seconde entre deux lectures. Le webhook arrive en général avant la
    /// deuxième ; le budget couvre un Stripe qui traîne sans faire tourner le
    /// bouton pendant une demi-minute.
    private static let settlementAttempts = 6

    /// Relit la commande jusqu'à ce que le serveur la dise payée.
    ///
    /// **Une feuille qui rend `.succeeded` dit que Stripe a accepté, pas que
    /// notre serveur l'a appris.** Le passage en `submitted` vient du webhook,
    /// qui arrive par un autre chemin — d'où cette relecture, plutôt que de
    /// conclure depuis le retour de la feuille.
    ///
    /// Au bout du budget, on rend ce qu'on a et la confirmation s'affiche quand
    /// même : l'argent est pris, la confirmation est due. Un échec ici
    /// annoncerait une commande perdue sur un paiement réussi, et l'écran de
    /// suivi relira l'état plus tard de toute façon.
    private func settled(_ placed: PrintOrder) async -> PrintOrder {
        guard let reloadOrder else { return placed }

        isConfirmingPayment = true
        defer { isConfirmingPayment = false }

        for _ in 0..<Self.settlementAttempts {
            try? await Task.sleep(for: .seconds(1))
            guard let fresh = try? await reloadOrder(placed.id) else { continue }
            if fresh.status != .draft { return fresh }
        }

        return placed
    }

    // MARK: - Étape 7 — la confirmation

    /// Ce que l'écran de confirmation raconte. Il lit la **commande** et non le
    /// brouillon : c'est le serveur qui a le dernier mot sur ce qui a été
    /// enregistré, y compris le délai.
    public var confirmationDetail: String {
        BookCopy.Order.Confirmation.detail(book: context?.bookTitle ?? "ton carnet", email: email)
    }

    public var confirmationDays: DayRange? {
        order?.estimatedDays ?? context.map { $0.days(for: draft.shippingSpeed) }
    }

    /// Le lien public du carnet, demandé au premier partage.
    ///
    /// Rend `nil` quand le serveur refuse : l'écran n'ouvre alors pas une
    /// feuille de partage vide, il ne se passe rien — et l'erreur se lit dans
    /// le bandeau plutôt que dans une feuille du système à moitié remplie.
    public func prepareShareLink() async -> URL? {
        if let shareLink { return shareLink }

        isPreparingLink = true
        defer { isPreparingLink = false }

        do {
            let link = try await requestShareLink(memoId)
            shareLink = link
            errorMessage = nil
            return link
        } catch {
            errorMessage = error.localizedDescription
            return nil
        }
    }

    // MARK: Le suivi par WhatsApp

    /// Le numéro qu'on proposera : celui déjà connu du compte. `nil` quand il
    /// n'y en a pas — l'écran le demande alors au lieu de le supposer.
    public var suggestedPhoneNumber: String? { context?.phoneNumber }

    /// Le carnet commandé — ce que la carte « Envie de l'offrir ? » ouvre, et
    /// la seule chose que la vue ait à savoir pour annoncer son intention.
    public var orderedBookId: String { memoId }

    /// Le suivi est-il accepté ? C'est **la commande** qui le dit, pas un état
    /// d'écran : ce qui compte est ce que le serveur a enregistré.
    public var wantsWhatsApp: Bool { order?.notifyByWhatsApp ?? false }

    /// Accepte le suivi avec ce numéro, ou le refuse en passant `nil`.
    ///
    /// Le numéro **remonte sur le compte** quand celui-ci n'en a pas : c'est la
    /// seule fois où on le demande aujourd'hui, et le redemander à la commande
    /// suivante serait une question déjà posée.
    public func setWhatsAppTracking(phone: String?) async {
        guard let orderId = order?.id, !isSavingWhatsApp else { return }

        isSavingWhatsApp = true
        defer { isSavingWhatsApp = false }

        do {
            order = try await setWhatsApp(orderId, phone)
            errorMessage = nil
        } catch {
            errorMessage = error.localizedDescription
        }
    }

    public var confirmationSummary: String {
        BookCopy.Order.Confirmation.summary(
            copies: order?.copies ?? draft.copies,
            pages: order?.pageCount ?? context?.pageCount
        )
    }
}

extension ShippingAddress {
    /// Une adresse vide, le temps que celle du profil arrive.
    static var empty: ShippingAddress {
        ShippingAddress(name: "", line1: "", postalCode: "", city: "", country: "FR")
    }
}
