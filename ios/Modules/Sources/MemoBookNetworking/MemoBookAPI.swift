import Foundation
import MemoBookCore

/// Le contrat que les écrans connaissent. Les modèles de vue en dépendent, pas
/// de l'implémentation : c'est ce qui permet de les piloter avec un double en
/// test et dans les aperçus SwiftUI.
public protocol MemoBookAPI: Sendable {
    /// Enregistre l'appareil si nécessaire et mémorise son token.
    func ensureDeviceRegistered() async throws

    // MARK: - Compte

    /// Une session est-elle déjà en trousseau ? Ne dit pas si elle est encore
    /// valide — seul le serveur le sait, via ``currentAccount()``.
    func hasStoredSession() async -> Bool

    func signUp(
        email: String,
        password: String,
        firstName: String?,
        lastName: String?
    ) async throws -> AuthSession

    func signIn(email: String, password: String) async throws -> AuthSession

    /// Échange un jeton d'identité Apple ou Google contre une session. Le
    /// serveur vérifie le jeton auprès du fournisseur avant de répondre.
    func signIn(with credential: SocialSignIn) async throws -> AuthSession

    /// Le compte de la session en cours. Sert aussi à savoir, au lancement, si
    /// la session gardée au trousseau vaut encore quelque chose.
    func currentAccount() async throws -> Account

    /// Ferme la session courante, et elle seule. Oublie le jeton local même si
    /// le serveur est injoignable : l'utilisateur a demandé à sortir.
    func signOut() async

    /// Demande l'e-mail qui permet de choisir un nouveau mot de passe.
    ///
    /// Sans session : c'est précisément parce qu'on ne peut pas entrer qu'on
    /// l'appelle. Le serveur répond **la même chose** que l'adresse existe ou
    /// non — on ne renseigne pas un inconnu sur qui a un compte —, si bien que
    /// la réussite ici veut dire « si cette adresse est la tienne, regarde ta
    /// boîte », jamais « ce compte existe ».
    func requestPasswordReset(email: String) async throws

    /// Le nouveau mot de passe, avec le secret reçu par e-mail. Répond comme
    /// ``signIn(email:password:)`` : la session est ouverte, l'app entre.
    func resetPassword(token: String, password: String) async throws -> AuthSession

    // MARK: - Les écrans
    //
    // Une réponse par écran, et non une par bloc : l'accueil et le profil
    // s'affichent d'un seul tenant, et les découper ferait apparaître leurs
    // morceaux les uns après les autres au lancement.

    /// Tout ce qu'il faut pour dessiner l'accueil : le voyageur, ses voyages et
    /// ceux où il est co-voyageur, la carte de découverte.
    func homeFeed() async throws -> HomeFeed

    /// Un voyage ouvert : sa couverture, la relance et ses étapes.
    func tripDetail(id: String) async throws -> TripDetail

    /// « Valider cette étape » : confirme l'étape et déclenche en fond une
    /// nouvelle génération du carnet — sauf la première fois sur un mémo
    /// encore vide. Idempotente : revalider une étape déjà validée ne fait
    /// rien de plus. Rend le voyage entier, comme ``tripDetail(id:)``.
    func validateStep(tripId: String, stepId: String) async throws -> TripDetail

    /// **« Séparer ces récits »** : une étape qui en réunit plusieurs redevient
    /// une étape par récit (Hugo, 28/10/2026). Le choix du voyageur l'emporte
    /// ensuite sur ce que la rédaction comprend. Rend le voyage relu.
    func separateStep(tripId: String, stepId: String) async throws -> TripDetail

    /// Crée un voyage à partir des six étapes de « Créer un voyage ». Rend le
    /// voyage **et son code d'accès**, que la dernière étape affiche.
    func createTrip(_ draft: TripDraft) async throws -> CreatedTrip

    /// Corrige un voyage avec les mêmes six champs. Sert à la flèche de retour
    /// de la création : revenir sur les dates après avoir vu le code d'accès ne
    /// doit pas créer un second voyage.
    func updateTrip(id: String, draft: TripDraft) async throws -> CreatedTrip

    /// Rejoint le voyage de quelqu'un par son code d'accès — « Rejoins une
    /// aventure ». Rend le voyage et son code, comme la création. Un code qui
    /// ne mène nulle part lève `APIError.server` en 404, code `trip_not_found`.
    func joinTrip(code: String) async throws -> CreatedTrip

    /// Les thèmes de « Contexte de ton voyage », dans l'ordre du serveur —
    /// « Autre » en dernier. Une table de référence, pas une liste dans l'app.
    func tripThemes() async throws -> [TripTheme]

    /// La galerie des carnets de la communauté : ses catégories, les carnets
    /// publics, et le voyage que celui qui regarde peut reprendre.
    func gallery() async throws -> Gallery

    /// **Un carnet de la galerie, ouvert** (T236). L'un des deux appels du
    /// contrat qui ne demandent **aucune** identification : une vitrine se
    /// regarde sans compte, c'est tout son objet.
    ///
    /// Ce qu'il rend ne porte rien de son auteur — voir ``PublicBook`` et
    /// `backend/src/routes/publicBook.ts`.
    func publicBook(id: String) async throws -> PublicBook

    /// Les carnets mis en avant sur l'écran de bienvenue. Seul appel du
    /// contrat qui ne demande **aucune** identification : cet écran s'affiche
    /// avant l'entrée dans un compte.
    func welcomeShowcases() async throws -> [Showcase]

    func profile() async throws -> TravellerProfile

    /// Les chiffres du profil — la feuille « Statistiques », réservée aux
    /// abonnés. Additionnés par le serveur depuis les relevés de la rédaction ;
    /// l'app les relit tant que `pendingDetections` n'est pas à zéro.
    func travelStatistics() async throws -> TravelStatistics

    /// Corrige le profil. Renvoie la version enregistrée par le serveur, qui
    /// fait ensuite autorité sur ce que l'écran affiche.
    func updateProfile(_ edit: ProfileEdit) async throws -> TravellerProfile

    /// Envoie la photo de profil — `POST /v1/profile/avatar`, en JPEG ou PNG.
    /// Renvoie le profil relu, dont `avatarUrl` pointe désormais sur elle.
    func uploadAvatar(data: Data, mimeType: String) async throws -> TravellerProfile

    /// Retire la photo de profil — `DELETE /v1/profile/avatar`. Renvoie le
    /// profil relu, sans `avatarUrl`.
    func removeAvatar() async throws -> TravellerProfile

    /// Change le mot de passe du compte — `POST /v1/profile/password`, avec
    /// l'actuel pour preuve. Codes : `wrong_password`, `same_password`,
    /// `no_password` (compte Apple ou Google). Les autres sessions du compte
    /// sont fermées ; la sienne reste.
    func changePassword(current: String, new: String) async throws

    /// **La demande d'avis à montrer**, s'il y en a une pour ce compte —
    /// `GET /v1/feedback-campaign` (T273). `nil` est la réponse la plus
    /// fréquente, et c'est bien.
    ///
    /// ⚠️ La lire **compte comme un affichage** côté serveur : ne l'appeler
    /// que là où la modale paraîtra vraiment.
    func feedbackCampaign() async throws -> FeedbackCampaign?

    /// Ce qu'on a fait de la modale — répondu, ou fermé —
    /// `POST /v1/feedback-campaigns/:id/response`.
    func sendFeedbackResponse(campaignId: String, response: FeedbackResponse) async throws

    /// Écrit à l'équipe — `POST /v1/support/messages` (T226). Ne rend rien
    /// d'utile à l'écran : « envoyé » se dit **après** la réponse.
    /// `429 support_rate_limited` au-delà de vingt messages en 24 h.
    func sendSupportMessage(_ message: SupportMessage) async throws

    /// « Est-ce utile ? » — `PUT /v1/support/faq-votes/:questionId`. Revoter
    /// remplace.
    func voteOnFaq(questionId: String, isHelpful: Bool, appVersion: String?) async throws

    /// Les votes déjà donnés par ce compte — `GET /v1/support/faq-votes` —,
    /// pour remplacer les pouces par « Merci ! ».
    func faqVotes() async throws -> [FaqVote]

    /// Résilie l'abonnement, au bout des trois confirmations de la feuille.
    ///
    /// Rend le profil relu : c'est lui qui porte l'abonnement fermé, la date de
    /// résiliation et la période encore réglée. Le geste ne se devine pas côté
    /// app — sans cet aller-retour, la résiliation ne survivait pas au
    /// chargement suivant (Hugo, 19/09/2026).
    func cancelSubscription(
        reason: SubscriptionCancellationReason?
    ) async throws -> TravellerProfile

    /// **Ce que le store dit du renouvellement**, lu sur l'appareil au retour
    /// de la feuille d'abonnements d'iOS : il est coupé.
    ///
    /// Apple ne laisse aucune app résilier à la place de son client, et le
    /// serveur ne l'apprend que par sa notification — quelques secondes plus
    /// tard, parfois jamais en bac à sable. Entre-temps, il répondait « abonné,
    /// renouvellement armé », et le prochain chargement du profil effaçait la
    /// résiliation qu'on venait de confirmer trois fois (Hugo, 27/10/2026).
    /// Cette route lui fait prendre acte tout de suite ; la période payée, elle,
    /// ne bouge pas. Rend le profil relu.
    func reportSubscriptionRenewalStopped() async throws -> TravellerProfile

    /// Remet au serveur une transaction App Store — l'achat qui vient d'avoir
    /// lieu, une restauration, ou ce que StoreKit rend au lancement.
    ///
    /// Le serveur vérifie la signature d'Apple et ouvre l'abonnement : c'est ce
    /// qui laisse raconter dans la seconde, sans attendre la notification
    /// d'Apple. `memoId` rattache l'achat au voyage qu'il finance. Rend le
    /// profil relu, comme la résiliation.
    func syncAppStoreTransaction(
        signedTransaction: String,
        memoId: String?
    ) async throws -> TravellerProfile

    /// Branche ou débranche un connecteur.
    func setConnector(key: String, isEnabled: Bool) async throws

    /// Rattache l'appareil courant au compte connecté. À appeler juste après
    /// une connexion.
    ///
    /// Il n'y a rien à transférer au passage : un carnet naît avec son
    /// propriétaire, et l'appareil n'en possède aucun. Ce lien dit seulement sur
    /// quelles installations le compte est ouvert.
    func linkCurrentDevice() async throws

    /// Dit au serveur où joindre ce téléphone — `POST /v1/push-tokens`.
    ///
    /// À chaque entrée dans l'app, une fois l'autorisation donnée : Apple peut
    /// changer le jeton, et le fuseau suit le voyageur d'un pays à l'autre. Le
    /// jeton est rattaché à **la session** : se déconnecter le fait oublier au
    /// serveur, sans appel de plus.
    func registerPushToken(_ registration: PushTokenRegistration) async throws

    /// On a touché une notification — `POST /v1/notifications/:id/opened`.
    /// C'est le « comportement réel » qui ajuste le rythme des relances.
    func markNotificationOpened(id: String) async throws

    /// Supprime le compte et **tout** ce qui est à lui : ses carnets, leurs
    /// souvenirs et leurs médias, ses commandes, ses moyens de paiement, ses
    /// connecteurs et ses appareils.
    ///
    /// Définitif et sans retour. **Un voyage partagé, lui, n'est pas supprimé :
    /// il passe à son co-voyageur le plus ancien** — un récit écrit à plusieurs
    /// ne s'efface pas parce que l'un s'en va. Seuls partent les voyages dont
    /// personne d'autre ne fait partie. L'écran qui l'appelle doit avoir
    /// demandé confirmation.
    func deleteAccount() async throws

    /// « Exporter mes données » : le serveur envoie à l'adresse du compte le
    /// lien d'une page où télécharger toutes ses données — RGPD, droit d'accès
    /// et portabilité. Valable sept jours.
    ///
    /// Une seconde demande dans les cinq minutes n'envoie rien et le dit
    /// (`alreadyRequested`). Codes : `no_email` (le compte n'a pas d'adresse),
    /// `email_unavailable` (l'envoi a échoué, rien n'est parti).
    func requestDataExport() async throws -> DataExportReceipt

    // MARK: - Carnets

    func memos() async throws -> [MemoSummary]
    func createMemo(_ memo: NewMemo) async throws -> Memo
    func memo(id: String) async throws -> MemoDetail
    /// `DELETE /v1/memos/:id` — **jette** un carnet : il part à la corbeille,
    /// d'où son propriétaire peut le reprendre pendant trente jours. Il quitte
    /// toutes les vues aussitôt, celles de ses co-voyageurs comprises.
    func deleteMemo(id: String) async throws

    /// `POST /v1/memos/:id/restore` — le sort de la corbeille, entier. `404`
    /// s'il n'y est plus : repris ailleurs, ou effacé au bout de trente jours.
    func restoreMemo(id: String) async throws

    /// `DELETE /v1/entries/:id` — efface un souvenir, pour tous les
    /// co-voyageurs (T235). `204` sans corps ; `404` s'il n'existe plus.
    func deleteEntry(id: String) async throws

    func addTextEntry(memoId: String, entry: NewTextEntry) async throws -> Entry

    /// - Parameter durationSeconds: la durée **réellement capturée**, pauses
    ///   déduites — voir `AudioRecorder.elapsed`. Elle part encore avec le
    ///   fichier, mais **le serveur ne la croit plus** pour décompter le crédit
    ///   du jour (Hugo, 03/10/2026) : il mesure la durée dans le conteneur
    ///   MPEG-4 lui-même (`lib/mp4Duration.ts`), et refuse un fichier
    ///   illisible. Une durée déclarée se falsifie d'un champ de formulaire.
    func uploadAudio(
        memoId: String,
        data: Data,
        filename: String,
        mimeType: String,
        capturedAt: Date,
        durationSeconds: TimeInterval?,
        placeLabel: String?
    ) async throws -> Entry

    func uploadPhoto(
        memoId: String,
        data: Data,
        filename: String,
        mimeType: String,
        capturedAt: Date,
        placeLabel: String?
    ) async throws -> Entry

    func entry(id: String) async throws -> Entry

    /// Corrige un souvenir à la main. Le texte corrigé fait ensuite autorité :
    /// la mise en page le reprend au mot près.
    func updateEntry(id: String, edit: EntryEdit) async throws -> Entry

    /// Redemande une rédaction — après un échec, ou quand le texte proposé ne
    /// convient pas. Refusée si le souvenir a été corrigé à la main.
    func retryRedaction(entryId: String) async throws -> Entry

    // MARK: - La conversation avec MEMO — `docs/conversation.md`

    /// Le fil d'un voyage. Le serveur y reconstruit d'abord les souvenirs
    /// racontés hors du chat, pour qu'on les retrouve.
    func chatThread(tripId: String) async throws -> ChatThread

    /// La suite du fil depuis un instant — le `now` de la lecture précédente,
    /// en temps serveur. C'est ce que l'écran sonde tant qu'un tour est en vol.
    func chatUpdates(tripId: String, since: Date) async throws -> ChatThreadUpdate

    /// Un tour de conversation **prêt à partir sans l'app** (T328) — la même
    /// requête que ``sendChatText(tripId:turn:)`` et ses jumelles, son corps à
    /// part. `nil` pour un double qui n'a pas de serveur derrière lui.
    func prepareChatTurn(tripId: String, turn: ChatTurnPayload) async throws -> PreparedUpload?

    /// Un texte ou une puce. Le serveur répond tout de suite ; MEMO, ensuite.
    func sendChatText(tripId: String, turn: ChatTextTurn) async throws -> ChatTurnReceipt

    /// Un vocal : le souvenir est créé, sa fiche posée, la transcription enfilée.
    func sendChatVoice(tripId: String, turn: ChatVoiceTurn) async throws -> ChatTurnReceipt

    /// Une à six photos : un souvenir par image, une seule bulle.
    func sendChatPhotos(tripId: String, turn: ChatPhotosTurn) async throws -> ChatTurnReceipt

    /// **La pleine définition d'une photo déjà posée** (T309) : la
    /// conversation a reçu l'aperçu de 1 200 px, celle-ci le remplace — et
    /// c'est sur elle que le serveur mesure enfin la netteté.
    func replacePhoto(entryId: String, data: Data, filename: String, mimeType: String) async throws -> Entry

    /// « Ça me convient » : le souvenir est relu et validé.
    func validateEntry(id: String) async throws -> EntryValidation

    /// « Supprimer la conversation » — propriétaire seul, garde l'ouverture.
    func clearChat(tripId: String) async throws

    /// **« Déplacer dans une autre étape »** — l'appui long sur une bulle
    /// (T270). Le sujet est la **bulle** : des photos envoyées ensemble
    /// partagent leur étape, et partent ensemble.
    ///
    /// Un souvenir seulement — un récit, un vocal, des photos : le serveur
    /// refuse le reste (400). Une photo suit l'étape de sa bulle ; un récit
    /// reçoit `entries.pinnedStepId`, sans quoi le découpage le rendrait à
    /// son étape d'origine au prochain recalcul.
    func moveChatMessage(tripId: String, messageId: String, toStepId: String) async throws

    /// **« Définir comme photo principale de l'étape »** — l'étoile verte
    /// (T270). `entryId` nul défait le choix : l'étape reprend son élection
    /// automatique (sa première photo).
    ///
    /// La photo doit être **de cette étape** ; le serveur refuse sinon (400).
    /// Rend le voyage entier, comme « Valider cette étape » : on modifie une
    /// chose, on relit tout.
    func setStepCoverPhoto(tripId: String, stepId: String, entryId: String?) async throws -> TripDetail

    /// **« Définir comme photo principale du voyage »** — l'étoile lime
    /// (T270). Elle ne touche pas la couverture composée dans l'atelier, qui
    /// passe devant.
    func setTripCoverPhoto(tripId: String, entryId: String?) async throws -> TripDetail

    /// Le fichier d'un souvenir — un vocal à réécouter, une photo —, servi
    /// avec la session : une URL nue ne suffirait pas.
    func entryMedia(id: String) async throws -> Data

    /// Le fichier d'un vocal du **contexte du voyage** : il n'est pas un
    /// souvenir, son fichier pend au message (`/v1/chat-messages/:id/media`).
    func chatMessageMedia(id: String) async throws -> Data

    /// Lance la génération du carnet. Le résultat arrive de façon asynchrone :
    /// suivre ensuite avec `render(id:)`.
    func startRender(memoId: String) async throws -> Render
    func render(id: String) async throws -> Render

    /// Tout ce que le tunnel de commande a besoin de savoir pour s'ouvrir :
    /// la carte du voyage, les prix, l'adresse proposée et les moyens de
    /// paiement.
    ///
    /// **Une réponse pour les sept étapes.** Le parcours est une seule
    /// destination, et le découper ferait apparaître une attente à chaque
    /// « Continuer ».
    func orderContext(memoId: String) async throws -> OrderContext

    /// Le récapitulatif de l'étape 5, compté **par le serveur**. L'app
    /// n'additionne aucun montant : deux calculs finissent par diverger, et
    /// c'est le client qui a tort devant la personne qui paie.
    func orderQuote(
        memoId: String,
        copies: Int,
        shippingSpeed: ShippingSpeed,
        copyOptions: [PrintedCopyOptions]
    ) async throws -> OrderQuote

    /// Accepte — ou refuse — d'être prévenu par WhatsApp de l'acheminement.
    /// Le numéro remonte sur le compte quand celui-ci n'en a pas encore.
    func setOrderWhatsApp(
        orderId: String,
        phone: String?
    ) async throws -> PrintOrder

    /// L'aperçu du carnet : son statut de composition, le PDF une fois prêt,
    /// et de quoi remplir la carte de partage. Pensée pour être interrogée en
    /// boucle pendant la composition — la réponse est volontairement petite.
    func bookPreview(memoId: String) async throws -> BookPreview

    /// Le lien public de prévisualisation du carnet, créé au premier appel et
    /// rendu tel quel ensuite.
    ///
    /// **Idempotente côté serveur** : repartager deux fois ne donne pas deux
    /// liens, et celui qu'on a envoyé hier marche encore aujourd'hui — un lien
    /// parti dans une conversation ne se rattrape pas.
    func bookShareLink(memoId: String) async throws -> URL

    /// Commande le carnet imprimé, sur un rendu déjà prévisualisé.
    ///
    /// **N'encaisse rien.** Elle enregistre la commande en brouillon et rend,
    /// à côté, de quoi la régler — voir ``PlacedPrintOrder``. Le passage en
    /// `submitted` viendra du webhook de Stripe, jamais de l'app : entre le
    /// moment où la feuille se ferme et celui où elle rappellerait le serveur,
    /// l'app peut être tuée, et le paiement n'en aurait pas moins eu lieu.
    func createPrintOrder(
        memoId: String,
        order: NewPrintOrderRequest
    ) async throws -> PlacedPrintOrder

    /// Relit une commande, pour savoir ce que le serveur en dit **maintenant**.
    ///
    /// C'est la lecture qui suit un paiement : la feuille qui rend
    /// `.succeeded` dit que Stripe a accepté, pas que notre serveur l'a appris.
    func printOrder(id: String) async throws -> PrintOrder

    func printOrders(memoId: String) async throws -> [PrintOrder]

    /// Reprend le paiement d'une commande déjà passée, **sur la même
    /// intention** — `POST /v1/orders/:id/payment`. « Payer » après une feuille
    /// refermée créait une seconde commande.
    /// Une commande expirée répond 409 (`order_expired`).
    func resumePrintOrderPayment(
        orderId: String,
        stripeApiVersion: String?
    ) async throws -> ResumedOrderPayment

    /// Abandonne une commande pas encore payée. Idempotente ; 409 si elle
    /// vient d'être payée.
    func cancelPrintOrder(orderId: String) async throws -> PrintOrder

    /// Ce qui ouvre la feuille « Moyens de paiement » de Stripe — le client du
    /// compte et une clé éphémère dans la version d'API du SDK.
    func paymentMethodsKey(stripeApiVersion: String) async throws -> CustomerPaymentKey

    /// Une intention d'enregistrement de carte, demandée par la feuille
    /// « Moyens de paiement » au moment où l'on en ajoute une.
    func paymentMethodsSetupIntent() async throws -> String

    // MARK: - Les réglages d'un voyage

    /// Les réglages d'un voyage : nom, dates, rythme, alertes, co-voyageurs,
    /// code d'accès — **et les personnalisations du carnet**.
    ///
    /// Tout arrive en une réponse parce que l'écran les affiche ensemble : sept
    /// appels feraient apparaître ses lignes une à une. Les personnalisations
    /// voyagent avec, parce qu'il y en a un jeu par voyage et qu'aucune requête
    /// ne les interroge seules.
    func tripSettings(id: String) async throws -> TripSettings

    /// Les deux plats du carnet — `GET /v1/trips/:id/covers` : ce qu'on a
    /// choisi, les styles, les photos du voyage et les chiffres du dos (T88).
    func bookCovers(tripId: String) async throws -> BookCovers

    /// Un geste sur un plat — `PATCH /v1/trips/:id/covers`. Rend les plats relus.
    func updateBookCovers(tripId: String, edit: BookCoverEdit) async throws -> BookCovers

    /// Une photo importée pour la couverture — `POST /v1/trips/:id/covers/photos`,
    /// en JPEG. Elle entre dans les photos du voyage ; la poser sur un plat est
    /// un `updateBookCovers` de plus.
    func uploadCoverPhoto(tripId: String, data: Data) async throws -> CoverPhoto

    /// Change **un** réglage, et relit tout.
    ///
    /// Un à la fois, et non la structure entière : un co-voyageur peut régler le
    /// même voyage au même moment, et renvoyer l'objet complet écraserait ce
    /// qu'il vient de poser. La réponse est le voyage relu, ce que l'écran garde
    /// à l'affichage.
    func updateTripSettings(id: String, edit: TripSettingsEdit) async throws -> TripSettings

    /// Change une personnalisation du carnet. Même route, même règle.
    func updateBookCustomisation(
        tripId: String,
        edit: BookCustomisationEdit
    ) async throws -> TripSettings

    /// Réécrit les étapes déjà écrites au nombre de pages cible actuel —
    /// `POST /v1/trips/:id/page-target/rewrite`, sans corps. Le serveur
    /// répond `202` avec les réglages relus et fait le travail en arrière-plan ;
    /// il refuse (`409 page_target_rewrite_unavailable`) une seconde
    /// réécriture pour le même changement.
    func rewritePageTarget(tripId: String) async throws -> TripSettings

    /// **Fait reprendre tout le carnet** dans la manière en cours —
    /// `POST /v1/trips/:id/redaction/rewrite`, sans corps (T292). Le serveur
    /// répond `202` avec les réglages relus et travaille en arrière-plan.
    ///
    /// Contrairement à ``rewritePageTarget(tripId:)``, **il est rejouable** :
    /// ici le geste *est* la demande, il n'est pas la conséquence d'un réglage
    /// touché. Il refuse (`402 redaction_manner_needs_unlimited`) à qui n'est
    /// pas abonné sur un carnet de plus d'une étape.
    func rewriteRedaction(tripId: String) async throws -> TripSettings

    /// Retire un co-voyageur du voyage, et relit les réglages.
    ///
    /// **Le propriétaire ne se retire pas** : le serveur refuse, et l'app ne le
    /// propose pas. Les souvenirs de la personne retirée restent dans le
    /// carnet — ils appartiennent au récit.
    func removeCompanion(tripId: String, companionId: String) async throws -> TripSettings

    /// Renvoie son lien d'invitation à quelqu'un qui n'est jamais entré.
    func resendInvitation(tripId: String, companionId: String) async throws
}

extension MemoBookAPI {
    public func prepareChatTurn(tripId: String, turn: ChatTurnPayload) async throws -> PreparedUpload? { nil }
}

/// Ce qu'un tour de conversation porte, tel que la route le reçoit.
public enum ChatTurnPayload: Sendable {
    case text(ChatTextTurn)
    case voice(ChatVoiceTurn)
    case photos(ChatPhotosTurn)
}
