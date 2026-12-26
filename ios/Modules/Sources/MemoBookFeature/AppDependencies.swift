import Foundation
import MemoBookCore
import MemoBookNetworking
import MemoBookPayments
import MemoBookRecording
import Observation
import SwiftUI
import WidgetKit

/// Les dépendances que les écrans partagent. Un seul point d'assemblage :
/// l'app en construit une instance réelle, les aperçus SwiftUI une simulée.
///
/// **L'enregistrement de l'appareil n'est pas une condition de démarrage.**
/// Il l'a été, et l'app ouvrait sur « Connexion impossible » avant même d'avoir
/// affiché quoi que ce soit — y compris pour des écrans qui n'ont besoin de
/// rien (l'accueil, par exemple). Ici l'enregistrement est **paresseux** : il
/// se déclenche au premier appel réseau qui en a besoin, et son échec est
/// l'erreur de cet appel-là, pas un mur devant l'app.
@MainActor
@Observable
public final class AppDependencies {
    public let api: any MemoBookAPI

    /// La file de départ des vocaux. Elle vit **ici** et non dans un écran :
    /// un souvenir raconté dans un tunnel doit repartir tout seul au retour du
    /// réseau, quel que soit l'écran affiché à ce moment-là — et même si on
    /// n'est jamais revenu sur l'accueil depuis.
    public let outbox: RecordingOutbox

    /// Qui ouvre une feuille de paiement.
    ///
    /// Une dépendance injectée et non un appel direct au SDK : les aperçus
    /// Xcode et les tests en fournissent une qui n'appelle personne.
    public let payments: any PaymentPresenter

    /// Qui achète l'abonnement — StoreKit, ou un double qui n'appelle personne.
    ///
    /// **À part de ``payments``, et pour de bon** : l'abonnement est un service
    /// numérique, Apple impose l'achat intégré, et le faire passer par la
    /// feuille Stripe ferait rejeter le binaire (règle 3.1.1).
    public let subscriptions: any SubscriptionStore

    /// Qui ouvre la feuille « Moyens de paiement » de Stripe, depuis le profil.
    /// La vraie par défaut ; un aperçu passe ``StubPaymentMethodsPresenter``.
    public let paymentMethods: any PaymentMethodsPresenter

    /// Ce que l'app garde du serveur sur l'appareil — voir ``ContentCache``.
    ///
    /// **Deux usages pour une seule pièce** : relire hors ligne, ce pour quoi
    /// il existait ; et **ouvrir vite**, ce qu'il fait depuis le 16/09/2026 —
    /// un écran déjà vu se dessine avec ce qu'on avait pendant que la lecture
    /// réseau continue derrière.
    private let content = ContentCache()

    /// Le dernier carnet composé de chaque voyage, gardé sur l'appareil pour
    /// que l'aperçu s'ouvre dessus — sans transfert, et sans réseau (T299).
    private let books = BookDocumentStore()

    /// Enregistrement en cours ou terminé. Le garder permet à plusieurs écrans
    /// qui démarrent en même temps d'attendre le même appel plutôt que d'en
    /// lancer un chacun.
    private var registration: Task<Void, any Error>?

    /// Combien de transactions App Store **remises hors du paywall** le
    /// serveur a acceptées : un renouvellement, une validation parentale, un
    /// achat qu'un lancement précédent n'avait pas pu remettre. `RootView`
    /// relit l'accueil à chaque fois — sans quoi l'abonnement restait inconnu
    /// de l'app, et les vocaux en attente du crédit attendaient minuit alors
    /// que le serveur était déjà en illimité.
    public private(set) var deliveredTransactions = 0

    /// - Parameters:
    ///   - connectivity: d'où l'app apprend qu'elle a du réseau. Le vrai
    ///     moniteur par défaut ; un test en fournit un qu'il pilote.
    ///   - pendingRecordings: où dorment les vocaux qui n'ont pas pu partir.
    ///   - pendingTrips: où dorment les voyages créés hors ligne.
    ///   - payments: qui ouvre la feuille de paiement. La vraie par défaut ;
    ///     une preview Xcode — et le lancement `-previewSignedIn` — passe
    ///     ``StubPaymentPresenter``, qui n'appelle personne.
    ///   - subscriptions: qui achète l'abonnement. StoreKit par défaut ; un
    ///     aperçu passe ``StubSubscriptionStore``.
    public init(
        api: any MemoBookAPI,
        connectivity: Connectivity = .system,
        pendingRecordings: PendingRecordingStore = .inLibrary(),
        pendingTrips: PendingTripStore = .inLibrary(),
        payments: (any PaymentPresenter)? = nil,
        subscriptions: (any SubscriptionStore)? = nil,
        paymentMethods: (any PaymentMethodsPresenter)? = nil,
    ) {
        self.api = api
        // La vraie feuille Stripe par défaut ; un aperçu passe la sienne.
        // Apple Pay n'y est pas codé : l'identifiant marchand arrive avec
        // chaque paiement (`PaymentIntentTicket.applePayMerchantId`), quand le
        // serveur a le certificat Apple Pay de son compte Stripe.
        self.payments = payments ?? StripePaymentSheetPresenter()
        self.subscriptions = subscriptions ?? StoreKitSubscriptionStore()
        self.paymentMethods = paymentMethods ?? StripeCustomerSheetPresenter()
        // Tout ce qu'on dit part par la file, et la file parle à la
        // conversation (`POST /v1/trips/:id/chat`) : le vocal de l'accueil est
        // un tour comme un autre, avec l'identifiant de sa bulle. Le serveur
        // relit la durée dans le fichier et la décompte du crédit du jour où
        // le tour **arrive** ; un refus faute de crédit le garde sur le disque
        // jusqu'à la recharge (03/10/2026).
        //
        // Les voyages créés hors ligne passent par elle aussi, et **avant** ce
        // qu'on y raconte : la création se rejoue sur l'identifiant que l'app
        // a tiré (`POST /v1/trips`), celui que les tours en attente portent.
        outbox = RecordingOutbox(
            store: pendingRecordings,
            trips: pendingTrips,
            connectivity: connectivity,
            send: { turn, tripId in try await ChatTransport.sendNow(turn, to: tripId, api: api) },
            createTrip: { draft in try await api.createTrip(draft) },
            // La pleine définition d'une photo déjà posée (T309) : la
            // conversation a reçu l'aperçu, celle-ci le remplace.
            replacePhoto: { entryId, data, filename, mimeType in
                _ = try await api.replacePhoto(
                    entryId: entryId, data: data, filename: filename, mimeType: mimeType
                )
            },
            // App fermée, c'est iOS qui envoie (T328). Un double sans serveur
            // ne prépare rien : son tour attend dans la file.
            handOver: { turn, tripId in
                guard
                    let upload = try? await api.prepareChatTurn(
                        tripId: tripId, turn: ChatTransport.payload(of: turn)
                    )
                else { return }
                try? BackgroundUploads.shared.send(upload, id: turn.id)
            },
            takeBack: { await BackgroundUploads.shared.cancelAll() }
        )

        // Au démarrage, et pas à l'ouverture d'un écran : c'est ce qui permet
        // de savoir qu'on est hors ligne **avant** de dessiner l'accueil, et de
        // repartir avec ce qu'un lancement précédent avait laissé en file.
        outbox.start()

        // Ce qu'iOS a envoyé sans nous. Seulement avec un vrai serveur : la
        // session de fond est unique, un aperçu ne doit pas la prendre.
        if api is MemoBookAPIClient {
            BackgroundUploads.shared.open()
            Task { [outbox] in
                for await event in BackgroundUploads.shared.events {
                    switch event {
                    case .arrived(let id, let body):
                        let receipt = try? JSONDecoder.memoBook.decode(ChatTurnReceipt.self, from: body)
                        await outbox.noteBackgroundArrival(of: id, receipt: receipt)
                    case .finished:
                        BackgroundUploads.shared.acknowledge()
                    }
                }
            }
        }

        // **Au lancement, et pas à l'ouverture du paywall** : un renouvellement,
        // une validation parentale ou un remboursement arrivent quand ils
        // veulent, et StoreKit garde ceux qu'on n'écoute pas.
        self.subscriptions.startListening(deliver: countingDelivery())
    }

    /// ``deliveringTransaction(to:memoId:)``, qui compte en plus ce que le
    /// serveur a accepté (``deliveredTransactions``).
    private func countingDelivery() -> TransactionDelivery {
        let deliver = Self.deliveringTransaction(to: api, memoId: nil)
        return { [weak self] signed in
            try await deliver(signed)
            await self?.noteDeliveredTransaction()
        }
    }

    private func noteDeliveredTransaction() {
        deliveredTransactions += 1
    }

    /// Remet une transaction App Store au serveur — voir
    /// ``MemoBookAPI/syncAppStoreTransaction(signedTransaction:memoId:)``.
    ///
    /// **Un refus définitif devient ``TransactionRefused``** : un achat fait
    /// depuis un autre compte MemoBook (403), un abonnement déjà rattaché
    /// ailleurs (409), une transaction que le serveur ne sait pas vérifier
    /// (400 — un achat Xcode envoyé à la production). StoreKit la finit alors,
    /// et l'écran affiche le message du serveur au lieu d'un abonnement qui
    /// n'existe pas. Tout le reste — pas de réseau, pas de session, une panne —
    /// lève tel quel, et la transaction reste ouverte pour la prochaine fois.
    nonisolated static func deliveringTransaction(
        to api: any MemoBookAPI,
        memoId: String?
    ) -> TransactionDelivery {
        { signed in
            do {
                _ = try await api.syncAppStoreTransaction(signedTransaction: signed.jws, memoId: memoId)
            } catch APIError.server(let statusCode, _, let message)
                where [400, 403, 409].contains(statusCode)
            {
                throw TransactionRefused(message: message)
            }
        }
    }

    /// Remet au serveur ce que StoreKit garde encore — à la connexion : un
    /// renouvellement arrivé pendant que personne n'était connecté n'a pas pu
    /// partir.
    func deliverUnfinishedTransactions() async {
        await subscriptions.deliverUnfinished(deliver: countingDelivery())
    }

    /// Ce qu'Apple tient pour cet identifiant Apple — voir
    /// ``SubscriptionStore/hasCurrentEntitlement()``.
    func hasCurrentEntitlement() async -> Bool? {
        await subscriptions.hasCurrentEntitlement()
    }

    /// Ce que l'offre sait faire de l'App Store, pour **ce** compte — posé par
    /// `RootView` une fois connecté. L'identifiant du compte devient
    /// l'`appAccountToken` de l'achat : c'est lui qui permet au serveur de
    /// rattacher chaque renouvellement sans que l'app soit ouverte.
    func subscriptionPurchase(accountId: String) -> SubscriptionPurchase {
        let token = UUID(uuidString: accountId)
        return SubscriptionPurchase(
            displayPrice: { [subscriptions] in await subscriptions.displayPrice() },
            displayPeriod: { [subscriptions] in await subscriptions.displayPeriod() },
            purchase: { [subscriptions, api] memoId in
                await subscriptions.purchase(
                    appAccountToken: token,
                    deliver: Self.deliveringTransaction(to: api, memoId: memoId)
                )
            },
            restore: { [subscriptions, api] in
                try await subscriptions.restore(deliver: Self.deliveringTransaction(to: api, memoId: nil))
            },
            willAutoRenew: { [subscriptions] in await subscriptions.willAutoRenew() },
            deliverUnfinished: { [subscriptions, api] in
                await subscriptions.deliverUnfinished(deliver: Self.deliveringTransaction(to: api, memoId: nil))
            }
        )
    }

    public convenience init(configuration: APIConfiguration = .localDevelopment) {
        self.init(api: MemoBookAPIClient(configuration: configuration))
    }

    /// Efface ce que l'app garde du compte qui s'en va. À appeler à la
    /// déconnexion : les voyages de quelqu'un ne doivent pas apparaître, même
    /// une demi-seconde, devant la personne suivante.
    ///
    /// **Les vocaux en attente, eux, restent.** Ce sont des souvenirs que
    /// personne n'a encore lus : si le même compte revient, ils repartent ; si
    /// c'en est un autre, le serveur les refuse et la file le dit. Les jeter
    /// serait le seul geste irréversible du lot.
    public func forgetAccountContent() async {
        await content.clearAll()
        // Les carnets composés gardés sur l'appareil : ce sont les voyages de
        // quelqu'un, et le PDF est ce qui en dit le plus (T299).
        await books.clearAll()
        // Les photos gardées décodées en mémoire (couvertures, en-tête du
        // fil) : elles appartiennent aux voyages de ce compte — voir
        // ``RemoteImageCache``.
        RemoteImageCache.shared.clear()
        // Le dernier crédit du jour que chaque conversation a lu porte
        // l'abonnement de ce compte : il ne suit pas le prochain. Ici, et donc
        // juste avant `SubscriptionSession.reset()` — déconnexion, session
        // refusée (`RootView`) — et à une session refusée au lancement
        // (``restoreSession()``).
        ChatModel.forgetRememberedCredits()
        // Les voyages créés hors ligne restent sur le disque, comme les
        // vocaux : ils ne se montrent plus, et ne partent plus, tant que leur
        // compte n'est pas revenu.
        outbox.setAccount(nil)
        // Et iOS n'envoie plus rien avec la session de quelqu'un qui est parti.
        await BackgroundUploads.shared.cancelAll()
        // **La tuile du widget cesse de nommer un voyage** (T324). Elle vit
        // hors de l'app, sur un écran d'accueil que n'importe qui regarde :
        // laisser « Rome » après une déconnexion afficherait le voyage de
        // quelqu'un d'autre. Elle continue de marcher — « Raconter », sans
        // nom — et l'app enverra vers l'offre ou l'entrée.
        if CurrentTripStore().write(nil) {
            WidgetCenter.shared.reloadTimelines(ofKind: WidgetKind.tellSomething)
        }
    }

    /// Relit la session gardée au trousseau — voir ``SessionRestore``.
    ///
    /// Une session refusée emporte ce qu'on gardait du compte, comme une
    /// déconnexion : l'écran d'entrée qui suit peut accueillir quelqu'un
    /// d'autre.
    public func restoreSession() async -> SessionRestore {
        let restore = await SessionRestore.resolve(
            verify: { [api] in try await api.currentAccount() },
            isStillStored: { [api] in await api.hasStoredSession() },
            remembered: { [content] in await content.read(.account, as: Account.self) }
        )
        if restore == .closed {
            await content.clearAll()
            ChatModel.forgetRememberedCredits()
        }
        return restore
    }

    /// Garde le compte de la session ouverte, pour rouvrir l'app le jour où
    /// le serveur ne répond pas. Effacé avec le reste à la déconnexion.
    public func rememberAccount(_ account: Account) async {
        await content.write(.account, account)
        // Ses voyages créés hors ligne réapparaissent, et partent s'il y a du
        // réseau.
        outbox.setAccount(account.id)
    }

    /// Garantit que l'appareil est enregistré avant un appel réseau.
    ///
    /// Idempotent, et rejouable : après une panne réseau, l'appel suivant
    /// retente au lieu de rester bloqué sur l'échec précédent.
    public func ensureRegistered() async throws {
        if let registration {
            do {
                return try await registration.value
            } catch {
                // L'essai précédent a échoué : on le jette et on retente.
                self.registration = nil
            }
        }

        let task = Task { try await api.ensureDeviceRegistered() }
        registration = task
        try await task.value
    }

    // MARK: - Les modèles branchés sur l'API
    //
    // Chaque écran reçoit une **source**, une fonction qui rend son contenu.
    // Par défaut c'est le jeu d'essai, ce qui laisse les aperçus SwiftUI
    // fonctionner sans serveur. Ces trois fabriques rendent le même modèle,
    // branché sur le réseau.
    //
    // C'est ce que `RootView` passe aux trois écrans : l'app tourne donc sur
    // les données du serveur, et les aperçus SwiftUI sur le jeu d'essai, sans
    // qu'aucune vue ni aucun modèle ait à savoir lequel des deux le sert.

    /// L'accueil, servi par `GET /v1/home`. Exige une session ouverte.
    ///
    /// La source **passe par le cache** : ce qui arrive du serveur y est
    /// recopié, et une panne de réseau relit ce qu'on avait au lieu de vider
    /// l'écran. C'est ce qui rend vraie la phrase de la boîte d'information —
    /// « tu peux consulter tes récits ».
    ///
    /// Les vocaux, eux, ne passent plus par une fonction de l'écran : ils vont
    /// dans la ``RecordingOutbox``, qui décide d'envoyer ou de garder. Un
    /// identifiant de voyage est un identifiant de carnet — `trips[].id` et
    /// `memos.id` sont la même colonne côté serveur —, donc la route des
    /// souvenirs le prend tel quel.
    ///
    /// Le lieu est laissé vide : l'app ne demande pas encore la position, et
    /// inventer un libellé serait pire que de n'en donner aucun.
    ///
    /// **Les voyages créés hors ligne s'y ajoutent**, devant ceux du serveur :
    /// on vient de les créer, et ils doivent être là — sur le cache comme sur
    /// la réponse fraîche, tant que le serveur ne les a pas reçus. En
    /// supprimer un l'oublie sur le téléphone, avec ce qu'on y avait raconté :
    /// personne d'autre ne l'a jamais vu.
    public func homeModel() -> HomeModel {
        let read = cachedSource(.home) { [api] in try await api.homeFeed() }

        return HomeModel(
            source: { [outbox] in
                let feed = try await read()
                // Sur le fil principal, comme la file : rien à attendre.
                return outbox.mergingLocalTrips(into: feed)
            },
            cached: { [content, outbox] in
                guard let stored = await content.read(.home, as: HomeFeed.self) else { return nil }
                return await outbox.mergingLocalTrips(into: stored)
            },
            outbox: outbox,
            remove: { [api, outbox] id in
                if await outbox.discardLocalTrip(id) { return }
                try await api.deleteMemo(id: id)
            },
            restore: { [api] id in try await api.restoreMemo(id: id) },
            join: { [api] code in try await api.joinTrip(code: code) }
        )
    }

    /// Enveloppe une lecture réseau du cache : elle **recopie** ce qui arrive,
    /// et **relit** ce qu'elle avait si le transport échoue.
    ///
    /// **On ne se replie que sur une panne de transport.** Un 500 ou un 404
    /// sont des réponses : les cacher derrière un contenu périmé, c'est masquer
    /// une panne du serveur — et laisser quelqu'un travailler sur un écran qui
    /// ment.
    ///
    /// Le repli et l'ouverture rapide sont **deux choses** : celui-ci rattrape
    /// une panne, l'autre — le `cached:` du modèle — dessine *avant* d'appeler.
    /// Les deux lisent le même fichier, et c'est pour ça qu'ils tiennent dans
    /// la même pièce.
    private func cachedSource<Value: Codable & Sendable>(
        _ slot: ContentCache.Slot,
        _ fetch: @escaping @Sendable () async throws -> Value
    ) -> @Sendable () async throws -> Value {
        { [content] in
            do {
                let fresh = try await fetch()
                await content.write(slot, fresh)
                return fresh
            } catch {
                guard (error as? APIError)?.isTransport == true,
                    let stored = await content.read(slot, as: Value.self)
                else { throw error }

                return stored
            }
        }
    }

    /// Le profil, servi par `GET /v1/profile` — et corrigé par `PATCH`.
    ///
    /// Les deux ensemble, et pas seulement la lecture : une ligne du profil
    /// s'enregistre en perdant le focus, sans bouton pour valider. Sans la
    /// seconde fonction, corriger son numéro de téléphone ne changeait rien
    /// ailleurs que sur l'écran, jusqu'au prochain chargement qui le remettait
    /// comme avant.
    /// **La demande d'avis** (T273) : la campagne vient du serveur, l'app ne
    /// dessine que les formes qu'elle connaît.
    ///
    /// La version de l'app part avec la réponse — un avis se lit autrement
    /// selon ce que la personne avait sous les yeux.
    public func feedbackModel() -> FeedbackModel {
        FeedbackModel(
            load: { [api] in try await api.feedbackCampaign() },
            submit: { [api] id, response in
                try await api.sendFeedbackResponse(campaignId: id, response: response)
            },
            appVersion: Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String
        )
    }

    public func profileModel() -> ProfileModel {
        ProfileModel(
            source: cachedSource(.profile) { [api] in try await api.profile() },
            persist: { [api] edit in try await api.updateProfile(edit) },
            // La troisième, et la seule sans retour : elle supprime le compte
            // et tout ce qui est à lui. L'écran demande confirmation avant.
            remove: { [api] in try await api.deleteAccount() },
            uploadAvatar: { [api] data, mimeType in
                try await api.uploadAvatar(data: data, mimeType: mimeType)
            },
            deleteAvatar: { [api] in try await api.removeAvatar() },
            changePassword: { [api] current, new in
                try await api.changePassword(current: current, new: new)
            },
            requestPasswordReset: { [api] email in try await api.requestPasswordReset(email: email) },
            // La résiliation, qui ne partait nulle part avant le 19/09/2026 —
            // voir ``ProfileModel/cancelSubscription(reason:)``.
            cancelSubscription: { [api] reason in
                try await api.cancelSubscription(reason: reason)
            },
            // Le renouvellement coupé chez Apple, dit au serveur sans attendre
            // sa notification (27/10/2026) — voir
            // ``ProfileModel/acknowledgeAppStoreRenewal(_:)``.
            reportRenewalStopped: { [api] in try await api.reportSubscriptionRenewalStopped() },
            // « Exporter mes données » : le lien part par e-mail, l'archive se
            // compose à son ouverture — voir ``DataExportSheet``.
            exportData: { [api] in try await api.requestDataExport() },
            cached: { [content] in await content.read(.profile, as: TravellerProfile.self) }
        )
    }

    /// Les chiffres du profil, servis par `GET /v1/profile/statistics`.
    ///
    /// Un modèle à part du profil, parce qu'il **veille** : il relit sa route
    /// tant que le serveur annonce des relevés en attente, et repart à chaque
    /// vocal livré — d'où la file, passée en plus de la source. Le cache lui
    /// donne son ouverture immédiate, comme aux cinq autres écrans.
    public func statisticsModel() -> StatisticsModel {
        StatisticsModel(
            source: cachedSource(.statistics) { [api] in try await api.travelStatistics() },
            cached: { [content] in await content.read(.statistics, as: TravelStatistics.self) },
            outbox: outbox
        )
    }

    /// Un voyage ouvert, servi par `GET /v1/trips/:id`.
    ///
    /// Un voyage créé hors ligne n'y est pas encore — le serveur répond par
    /// une panne de transport, ou par un 404 tant que la création n'est pas
    /// arrivée. Il s'ouvre alors sur ce que l'app en sait : son brouillon.
    public func tripModel(id: String) -> TripHomeModel {
        // La source est construite **ici**, une fois, parce que le voyage est
        // fixé à la construction du modèle : c'est ce qui permet au cache
        // d'avoir sa case (`.trip(id)`) sans que le modèle sache qu'il existe.
        let read = cachedSource(.trip(id)) { [api] in try await api.tripDetail(id: id) }

        return TripHomeModel(
            tripId: id,
            source: { [outbox] _ in
                do {
                    return try await read()
                } catch {
                    guard let waiting = outbox.localTrip(id) else { throw error }
                    return TripDetail(trip: waiting.trip)
                }
            },
            cached: { [content, outbox] in
                if let stored = await content.read(.trip(id), as: TripDetail.self) { return stored }
                return await outbox.localTrip(id).map { TripDetail(trip: $0.trip) }
            },
            // Jamais ouvert ici, et hors ligne : la carte de l'accueil gardé
            // (D11). Le modèle ne s'en sert que sur une panne de transport.
            homeCard: { [content] in
                await content.read(.home, as: HomeFeed.self)?.trips.first { $0.id == id }
            },
            validateStep: { [api] tripId, stepId in try await api.validateStep(tripId: tripId, stepId: stepId) },
            // « Séparer ces récits » (28/10/2026) — voir
            // ``TripHomeModel/separateStories(of:)``.
            separateStep: { [api] tripId, stepId in try await api.separateStep(tripId: tripId, stepId: stepId) },
            // Un souvenir déjà effacé — par un co-voyageur, entre deux
            // lectures — n'est pas un échec : c'est ce qu'on voulait (T235).
            deleteEntry: { [api] id in
                do {
                    try await api.deleteEntry(id: id)
                } catch let error as APIError where error.statusCode == 404 {
                    return
                }
            }
        )
    }

    /// La conversation avec MEMO — `docs/conversation.md`.
    ///
    /// Le fil vit sur le serveur (`GET`/`POST`/`DELETE /v1/trips/:id/chat`) et
    /// MEMO y répond dans un job : le modèle reçoit un ``ChatTransport`` qui
    /// relie ces routes, et **rien d'autre** — il ne sait pas s'il tient le
    /// serveur ou le moteur local des aperçus, qui offre le même contrat
    /// (`ChatTransport.local`). Pas de cache pour le fil, et c'est voulu : « un
    /// fil périmé se lit comme un message perdu ».
    ///
    /// **L'envoi passe par la file**, comme le vocal de l'accueil : hors
    /// ligne, un tour attend sur le disque au lieu d'échouer, et la bulle
    /// reste « en cours d'envoi » jusqu'à ce que la file dise qu'il est parti
    /// (``RecordingOutbox/turnDeliveries()``). Le modèle ne voit qu'un
    /// ``ChatSendOutcome``, ce qui attend, et ce qui part.
    public func chatModel(tripId: String, stepId: String? = nil) -> ChatModel {
        var transport = ChatTransport.remote(api: api, tripId: tripId)
        transport.send = { [outbox] turn in
            switch await outbox.submit(turn, to: tripId) {
            case .delivered(let receipt):
                // Sans reçu — réponse illisible —, le tour est arrivé quand
                // même : on dit au modèle qu'une réponse est en vol, et le
                // sondage relira ce que le serveur a écrit, depuis le curseur
                // qu'il tenait déjà.
                return .received(
                    receipt ?? ChatTurnReceipt(messages: [], turn: .replying(messageId: turn.id), now: .distantPast)
                )
            case .queued:
                return .queued
            case .rejected(let message):
                throw RecordingOutbox.Rejection(message: message)
            }
        }
        // **Le réseau, maintenant** (T318) : un tour qui attend pendant que
        // le moniteur dit « en ligne » attend le serveur, pas la connexion.
        transport.isOnline = { [outbox] in await outbox.isOnline }
        transport.waiting = { [outbox] in await outbox.waiting(for: tripId) }
        transport.deliveries = { [outbox] in await outbox.turnDeliveries() }
        // « Supprimer », sous une bulle qui attend l'illimité : le tour quitte
        // la file, fiche et fichiers.
        transport.discard = { [outbox] id in await outbox.discardTurn(id: id) }
        // Les derniers messages arrivés, gardés pour rouvrir le fil sans
        // réseau (Hugo, 08/10/2026) — voir ``ChatThread/forOfflineCache()``.
        transport.remember = { [content] thread in
            await content.write(.chat(tripId), thread.forOfflineCache())
        }
        // Sans réseau, ou pour un voyage que le serveur n'a pas encore reçu :
        // un fil **local** — les derniers messages gardés s'il y en a, sinon
        // l'accueil de MEMO —, et ce qui attend d'être envoyé.
        transport.offlineThread = { [outbox, content] error in
            let home = await content.read(.home, as: HomeFeed.self)
            let traveller = home?.traveller
            if let waiting = await outbox.localTrip(tripId) {
                // Un voyage neuf a son pot plein : le fil compte dès le premier
                // vocal dicté dans l'avion, illimité si l'accueil gardé dit que
                // le compte l'est (03/10/2026).
                let trip = RecordingOutbox.withFreshCredit(waiting.trip, isUnlimited: traveller?.isUnlimited ?? false)
                return .offline(trip: trip, traveller: traveller, isNew: true)
            }
            guard (error as? APIError)?.isTransport == true else { return nil }
            // Le titre du voyage, depuis ce qu'on en a gardé : l'écran du
            // voyage, à défaut l'accueil. **Le crédit du jour, le plus avancé
            // des deux** (``DailyCredit/merged(with:)``, 03/10/2026) : le
            // serveur sert le crédit d'un voyage en cours sur l'un comme sur
            // l'autre, et chacun date de sa dernière lecture. Le premier trouvé
            // gagnait — celui de l'écran du voyage, souvent le plus vieux : lu
            // le matin à 5:00, il passait devant l'accueil relu après un vocal
            // de 4 minutes.
            let homeTrip = home?.trips.first { $0.id == tripId }
            var known = await content.read(.trip(tripId), as: TripDetail.self)?.trip ?? homeTrip
            let detailCredit = known?.dailyCredit
            known?.dailyCredit = detailCredit.map { $0.merged(with: homeTrip?.dailyCredit) } ?? homeTrip?.dailyCredit
            let trip = known ?? Trip(id: tripId, title: TripDraft.untitled, stage: .ongoing)
            // Le fil déjà lu ici : on le rouvre sur ce qu'on s'était dit.
            if let cached = await content.read(.chat(tripId), as: ChatThread.self) {
                return .offline(cached: cached, trip: trip)
            }
            return .offline(trip: trip, traveller: traveller, isNew: false)
        }
        return ChatModel(
            transport: transport,
            focusStepId: stepId,
            drafts: .inLibrary(account: outbox.accountId, tripId: tripId)
        )
    }

    /// **Un carnet de la communauté, ouvert** — `GET /v1/gallery/:id` (T236).
    ///
    /// Sans cache, contrairement à la galerie : voir ``PublicBookModel``. La
    /// carte descend telle quelle, c'est elle qui remplit l'écran en attendant
    /// le récit.
    public func publicBookModel(trip: GalleryTrip, resumableTripId: String?) -> PublicBookModel {
        PublicBookModel(
            preview: trip,
            resumableTripId: resumableTripId,
            source: { [api] in try await api.publicBook(id: trip.id) }
        )
    }

    /// La galerie des carnets de la communauté, servie par `GET /v1/gallery`.
    public func galleryModel() -> GalleryModel {
        GalleryModel(
            source: cachedSource(.gallery) { [api] in try await api.gallery() },
            cached: { [content] in await content.read(.gallery, as: Gallery.self) }
        )
    }

    /// Les six étapes de « Créer un voyage ». Deux routes et non une : la
    /// seconde sert la flèche de retour, qui ne doit pas créer un second
    /// voyage — voir ``TripCreationModel``.
    ///
    /// **Une seule fonction pour les deux, désormais** (01/10/2026) : le
    /// voyage part par la file, sous l'identifiant que l'app a tiré, et la
    /// création se rejoue sur lui — corriger, c'est la renvoyer. Le code
    /// d'accès arrive quand le serveur l'a créé, hors ligne au retour du
    /// réseau.
    public func tripCreationModel() -> TripCreationModel {
        TripCreationModel(
            save: { [outbox] draft in
                let trip = try await outbox.saveTrip(draft)
                // Le voyage est créé **sur cet appareil** : sa conversation
                // posera la question des notifications à sa première
                // ouverture, si elle n'a jamais été posée
                // (``NotificationsPrimer``). Revalider le même brouillon ne
                // l'y met pas deux fois.
                NotificationsPrimer.markTripCreated(trip.id)
                return trip
            },
            sync: { [outbox] id in await outbox.tripSync(for: id) },
            themes: { [api] in try await api.tripThemes() },
            isOffline: { [outbox] in !outbox.isOnline },
            notificationsStepPassed: { NotificationsNudge.markStepPassed() }
        )
    }

    /// Les réglages d'un voyage, servis par `GET /v1/trips/:id/settings` — et
    /// corrigés par son `PATCH`.
    ///
    /// Deux fonctions de plus que les autres écrans, et elles ne pouvaient pas
    /// passer par le `PATCH` : retirer un co-voyageur et lui renvoyer son lien
    /// touchent `memo_members`, pas `memos`. Elles ont donc leur route, et le
    /// modèle les reçoit comme le reste.
    public func tripSettingsModel(tripId: String) -> TripSettingsModel {
        let read = cachedSource(.tripSettings(tripId)) { [api] in
            try await api.tripSettings(id: tripId)
        }

        return TripSettingsModel(
            tripId: tripId,
            source: { _ in try await read() },
            persist: { [api] id, edit in try await api.updateTripSettings(id: id, edit: edit) },
            // `POST /v1/trips/:id/redaction/rewrite` : tout faire reprendre
            // dans la manière en cours, sans rien changer (T292).
            rewriteRedaction: { [api] id in try await api.rewriteRedaction(tripId: id) },
            removeCompanion: { [api] id, companionId in
                try await api.removeCompanion(tripId: id, companionId: companionId)
            },
            resendInvitation: { [api] id, companionId in
                try await api.resendInvitation(tripId: id, companionId: companionId)
            },
            // La seule sans retour : `DELETE /v1/memos/:id`, que le serveur
            // réserve au propriétaire. L'écran demande confirmation avant.
            delete: { [api] id in try await api.deleteMemo(id: id) },
            // `DELETE /v1/trips/:id/chat` : le serveur efface le fil et repose
            // l'ouverture. Propriétaire seul — il refuse (403) à un co-voyageur,
            // et l'écran l'a déjà dit en pâlissant le lien.
            clearConversation: { [api] id in try await api.clearChat(tripId: id) },
            cached: { [content] in
                await content.read(.tripSettings(tripId), as: TripSettings.self)
            },
            themes: { [api] in try await api.tripThemes() },
            // Ce qui a été envoyé et attend la file : le crédit du jour des
            // réglages le compte, comme la conversation et l'accueil — et
            // rien d'autre, ni vocal en cours ni vocal en pause.
            waitingTurns: { [outbox] in await outbox.waiting(for: tripId) }
        )
    }

    /// Les personnalisations du carnet.
    ///
    /// **La même route que les réglages**, et c'est voulu : les
    /// personnalisations voyagent avec eux — il y en a un jeu par voyage, et
    /// les feuilles ont besoin des **dates** pour projeter leurs paliers de
    /// pages.
    ///
    /// ⚠️ L'aperçu du carnet, lui, reste à écrire : `GET /v1/memos/:id/preview`
    /// n'existe pas. Les deux pages qui flottent au-dessus des feuilles restent
    /// donc en papier nu tant qu'elle n'est pas là — voir ``BookPagesPeek``.
    public func bookCustomisationModel(tripId: String) -> BookCustomisationModel {
        BookCustomisationModel(
            tripId: tripId,
            source: { [api] id in try await api.tripSettings(id: id) },
            persist: { [api] id, edit in
                try await api.updateBookCustomisation(tripId: id, edit: edit)
            },
            // `POST /v1/trips/:id/page-target/rewrite` : réécrire les étapes
            // déjà écrites au nombre de pages cible qu'on vient de changer.
            rewrite: { [api] id in try await api.rewritePageTarget(tripId: id) },
            // Les pointillés d'avant le verrou, gardés sur le téléphone : ils
            // doivent survivre à la fermeture de l'écran (Hugo, 02/10/2026).
            rulesMemory: .device()
        )
    }

    /// Les deux plats du carnet, servis par `GET /v1/trips/:id/covers` et
    /// corrigés par son `PATCH` ; les photos importées partent par
    /// `POST /v1/trips/:id/covers/photos` (T88, 29/09/2026). Le style, la
    /// photo retenue, les deux textes et les chiffres du dos tiennent dans
    /// `memos.coverFront` et `coverBack` : choisir une couverture survit à la
    /// fermeture de l'écran.
    public func coversModel(tripId: String) -> CoversModel {
        CoversModel(
            tripId: tripId,
            source: { [api] id in try await api.bookCovers(tripId: id) },
            persist: { [api] id, edit in try await api.updateBookCovers(tripId: id, edit: edit) },
            upload: { [api] id, data in try await api.uploadCoverPhoto(tripId: id, data: data) }
        )
    }

    /// L'aperçu du carnet, branché sur le serveur : `POST /v1/memos/:id/renders`
    /// pour lancer la composition à l'ouverture (06/10/2026, T224),
    /// `GET /v1/memos/:id/preview` pour la suivre, `GET /v1/trips/:id/covers`
    /// pour les deux plats de la première et de la dernière page (T223),
    /// `POST /v1/memos/:id/share-link` pour le lien de partage.
    public func bookPreviewModel(memoId: String) -> BookPreviewModel {
        let model = BookPreviewModel(
            memoId: memoId,
            source: { [api] id in try await api.bookPreview(memoId: id) },
            // Le rendu que le serveur rend — en cours, à jour ou neuf — ne sert
            // à rien ici : c'est le sondage de l'aperçu qui dit où il en est.
            startComposition: { [api] id in _ = try await api.startRender(memoId: id) },
            covers: { [api] id in try await api.bookCovers(tripId: id) },
            requestLink: { [api] id in try await api.bookShareLink(memoId: id) }
        )
        // Le dernier carnet composé, gardé sur l'appareil : l'aperçu s'ouvre
        // dessus, sans transfert et sans réseau (T299).
        model.documents = books
        return model
    }

    /// Le tunnel de commande, **entièrement servi par le serveur** — c'est ce
    /// qui le distingue des quatre écrans ci-dessus.
    ///
    /// Quatre routes : `GET /v1/memos/:id/order-context` ouvre les sept étapes
    /// d'un seul appel, `POST /v1/memos/:id/orders/quote` compte le
    /// récapitulatif, `POST /v1/memos/:id/orders` enregistre **et rend de quoi
    /// payer**, et `GET /v1/orders/:id` relit ce que le webhook a conclu.
    ///
    /// La commande naît en `draft` et n'en sort que sur retour de Stripe au
    /// serveur : `presentPayment` ouvre la feuille, `reloadOrder` attend le
    /// verdict. L'app ne décide jamais qu'une commande est payée.
    ///
    /// - Parameter email: l'adresse à laquelle la confirmation partira, pour
    ///   la dernière phrase de l'écran de confirmation. `nil` quand le compte
    ///   n'en a pas — la phrase s'abrège alors au lieu de promettre un envoi
    ///   sans destinataire.
    public func orderModel(memoId: String, email: String? = nil) -> OrderModel {
        OrderModel(
            memoId: memoId,
            email: email,
            context: { [api] id in try await api.orderContext(memoId: id) },
            quote: { [api] id, copies, speed, options in
                try await api.orderQuote(
                    memoId: id,
                    copies: copies,
                    shippingSpeed: speed,
                    copyOptions: options
                )
            },
            submit: { [api] id, request in
                // La version du SDK Stripe part avec la commande : c'est elle
                // qui fait revenir une clé éphémère, et donc les cartes du
                // compte dans la feuille.
                var request = request
                request.stripeApiVersion = StripeSDK.apiVersion
                return try await api.createPrintOrder(memoId: id, order: request)
            },
            // Le lien et le suivi WhatsApp de la confirmation n'étaient pas
            // branchés : la confirmation partageait un lien fabriqué par l'app,
            // qui ne menait nulle part.
            shareLink: { [api] memoId in try await api.bookShareLink(memoId: memoId) },
            setWhatsApp: { [api] orderId, phone in
                try await api.setOrderWhatsApp(orderId: orderId, phone: phone)
            },
            presentPayment: { [payments] ticket in await payments.present(ticket) },
            reloadOrder: { [api] orderId in try await api.printOrder(id: orderId) },
            resumePayment: { [api] orderId in
                try await api.resumePrintOrderPayment(orderId: orderId, stripeApiVersion: StripeSDK.apiVersion)
            },
            cancelOrder: { [api] orderId in try await api.cancelPrintOrder(orderId: orderId) }
        )
    }

    /// « Finaliser ma commande » du suivi des commandes (T232) : rouvre le
    /// paiement d'une commande abandonnée, `POST /v1/orders/:id/payment`, et
    /// ouvre la feuille de Stripe sur la nouvelle intention.
    public func finishAbandonedOrder(orderId: String) async -> AbandonedOrderPayment.Outcome {
        await AbandonedOrderPayment(
            resume: { [api] id in
                try await api.resumePrintOrderPayment(orderId: id, stripeApiVersion: StripeSDK.apiVersion)
            },
            present: { [payments] ticket in await payments.present(ticket) },
            reload: { [api] id in try await api.printOrder(id: id) }
        )
        .finish(orderId: orderId)
    }

    /// Ouvre la feuille « Moyens de paiement » de Stripe — les cartes du compte,
    /// à ajouter ou à retirer. Rend un message si elle n'a pas pu s'ouvrir.
    public func managePaymentMethods() async -> String? {
        await paymentMethods.present(
            key: { [api] in try await api.paymentMethodsKey(stripeApiVersion: StripeSDK.apiVersion) },
            setupIntent: { [api] in try await api.paymentMethodsSetupIntent() }
        )
    }
}

extension EnvironmentValues {
    /// La feuille « Moyens de paiement » de Stripe, pour le profil — posée par
    /// `RootView`. `nil` en aperçu, où la ligne ne fait rien.
    @Entry public var managePaymentMethods: (@MainActor () async -> String?)?

    /// « Finaliser ma commande » du suivi des commandes — posée par
    /// `RootView`. `nil` en aperçu, où le bouton ne s'affiche pas.
    @Entry public var finishAbandonedOrder: (@MainActor (String) async -> AbandonedOrderPayment.Outcome)?

    /// Le support de la session, pour un écran qui doit l'ouvrir **par-dessus
    /// lui** au lieu de le faire pousser par ``RootView``.
    ///
    /// Un seul écran est dans ce cas, et c'est le paywall (Hugo, 16/09/2026) :
    /// « Besoin d'aide ? » y refermait l'offre avant de pousser le support, et
    /// la flèche de retour ramenait donc au profil — l'écran qui avait présenté
    /// le paywall — au lieu de l'étape qu'on regardait. Le support se pose
    /// désormais **sur** le paywall, qui reste monté derrière avec sa page.
    ///
    /// Le modèle est celui de la session et non un neuf : les votes « cette
    /// réponse t'a-t-elle aidé » et le message en cours d'écriture ne doivent
    /// pas repartir de zéro parce qu'on est entré par une porte plutôt qu'une
    /// autre. `nil` en aperçu, où le paywall en fabrique un à la volée.
    @Entry public var supportModel: SupportModel?
}
