import Foundation
import MemoBookCore

/// Implémentation HTTP du contrat `MemoBookAPI`.
public actor MemoBookAPIClient: MemoBookAPI {
    private let configuration: APIConfiguration
    private let session: URLSession
    private let tokenStore: any TokenStore
    private let sessionStore: any TokenStore
    private let decoder = JSONDecoder.memoBook
    private let encoder = JSONEncoder.memoBook

    /// L'en-tête qui porte le fuseau de l'appareil (identifiant IANA), posé
    /// sur chaque appel — voir ``makeRequest(method:path:credential:)``.
    public static let timeZoneHeader = "X-Time-Zone"

    /// Qui parle.
    ///
    /// **La session de compte, pour tout ce qui appartient à quelqu'un.** Le
    /// jeton d'appareil n'ouvre plus rien : depuis qu'un carnet a toujours un
    /// propriétaire, et que ce propriétaire est un compte, il ne sert qu'à
    /// s'enregistrer et à se rattacher — et il voyage alors dans le corps de la
    /// requête, pas dans son en-tête.
    private enum Credential {
        case none
        case session
    }

    /// Enregistrement en cours, partagé : deux écrans qui démarrent en même
    /// temps ne doivent pas créer deux appareils.
    private var registrationTask: Task<Void, any Error>?

    /// L'adresse à laquelle les requêtes partent **en ce moment** : la
    /// configurée, jusqu'à ce qu'elle refuse la connexion et qu'un secours
    /// existe — voir ``rebasedOnFallback(_:after:)``. Une bascule tient pour
    /// toute la session du client.
    private var activeBaseURL: URL

    public init(
        configuration: APIConfiguration = .localDevelopment,
        session: URLSession = .shared,
        tokenStore: any TokenStore = KeychainTokenStore(),
        sessionStore: any TokenStore = KeychainTokenStore(account: "session-token")
    ) {
        self.configuration = configuration
        self.session = session
        self.tokenStore = tokenStore
        self.sessionStore = sessionStore
        self.activeBaseURL = configuration.baseURL
    }

    // MARK: - Identité

    public func ensureDeviceRegistered() async throws {
        if tokenStore.read() != nil { return }

        if let registrationTask {
            return try await registrationTask.value
        }

        let task = Task<Void, any Error> { [tokenStore] in
            let registration: DeviceRegistration = try await self.send(
                method: "POST",
                path: "/v1/devices",
                body: ["platform": "ios"],
                credential: .none
            )
            tokenStore.write(registration.token)
        }

        registrationTask = task
        defer { registrationTask = nil }
        try await task.value
    }

    // MARK: - Compte

    public func hasStoredSession() -> Bool {
        sessionStore.read() != nil
    }

    public func signUp(
        email: String,
        password: String,
        firstName: String?,
        lastName: String?
    ) async throws -> AuthSession {
        var body = ["email": email, "password": password]
        // Champs facultatifs : les envoyer vides ferait échouer la validation
        // du serveur, qui exige au moins un caractère quand ils sont présents.
        if let firstName, !firstName.isEmpty { body["firstName"] = firstName }
        if let lastName, !lastName.isEmpty { body["lastName"] = lastName }
        return try await openSession(path: "/v1/auth/signup", body: body)
    }

    public func signIn(email: String, password: String) async throws -> AuthSession {
        try await openSession(
            path: "/v1/auth/signin",
            body: ["email": email, "password": password]
        )
    }

    public func signIn(with credential: SocialSignIn) async throws -> AuthSession {
        var body = ["identityToken": credential.identityToken]
        if let nonce = credential.nonce { body["nonce"] = nonce }
        if let firstName = credential.firstName, !firstName.isEmpty {
            body["firstName"] = firstName
        }
        if let lastName = credential.lastName, !lastName.isEmpty {
            body["lastName"] = lastName
        }
        return try await openSession(
            path: "/v1/auth/\(credential.provider.rawValue)",
            body: body
        )
    }

    public func currentAccount() async throws -> Account {
        struct Response: Decodable { let account: Account }
        let response: Response = try await send(
            method: "GET",
            path: "/v1/auth/me",
            credential: .session
        )
        return response.account
    }

    public func signOut() async {
        // Le trousseau est vidé quoi qu'il arrive : quelqu'un qui se déconnecte
        // dans un train sans réseau ne doit pas rester connecté sur son écran.
        // La session côté serveur expirera d'elle-même.
        defer { sessionStore.clear() }
        try? await sendIgnoringResponse(
            method: "POST",
            path: "/v1/auth/signout",
            credential: .session
        )
    }

    public func requestPasswordReset(email: String) async throws {
        try await sendIgnoringResponse(
            method: "POST",
            path: "/v1/auth/password/forgot",
            body: ["email": email],
            credential: .none
        )
    }

    public func resetPassword(token: String, password: String) async throws -> AuthSession {
        try await openSession(
            path: "/v1/auth/password/reset",
            body: ["token": token, "password": password]
        )
    }

    private func openSession(path: String, body: [String: String]) async throws -> AuthSession {
        let session: AuthSession = try await send(
            method: "POST",
            path: path,
            body: body,
            credential: .none
        )
        sessionStore.write(session.token)
        return session
    }

    // MARK: - Les écrans

    public func homeFeed() async throws -> HomeFeed {
        try await send(method: "GET", path: "/v1/home", credential: .session)
    }

    public func tripDetail(id: String) async throws -> TripDetail {
        try await send(method: "GET", path: "/v1/trips/\(id)", credential: .session)
    }

    public func validateStep(tripId: String, stepId: String) async throws -> TripDetail {
        try await send(
            method: "POST",
            path: "/v1/trips/\(tripId)/steps/\(stepId)/validate",
            credential: .session
        )
    }

    public func separateStep(tripId: String, stepId: String) async throws -> TripDetail {
        try await send(
            method: "POST",
            path: "/v1/trips/\(tripId)/steps/\(stepId)/separate",
            credential: .session
        )
    }

    public func createTrip(_ draft: TripDraft) async throws -> CreatedTrip {
        try await send(method: "POST", path: "/v1/trips", encodableBody: draft, credential: .session)
    }

    public func updateTrip(id: String, draft: TripDraft) async throws -> CreatedTrip {
        try await send(
            method: "PATCH",
            path: "/v1/trips/\(id)",
            encodableBody: draft,
            credential: .session
        )
    }

    public func joinTrip(code: String) async throws -> CreatedTrip {
        struct Body: Encodable { let code: String }
        return try await send(
            method: "POST",
            path: "/v1/trips/join",
            encodableBody: Body(code: code),
            credential: .session
        )
    }

    public func tripThemes() async throws -> [TripTheme] {
        let response: TripThemes = try await send(method: "GET", path: "/v1/trip-themes", credential: .session)
        return response.themes
    }

    public func gallery() async throws -> Gallery {
        try await send(method: "GET", path: "/v1/gallery", credential: .session)
    }

    public func publicBook(id: String) async throws -> PublicBook {
        struct Response: Decodable { let book: PublicBook }
        // `.none` : un carnet de la galerie se lit sans compte, et l'envoyer
        // avec une session ne changerait rien à ce que le serveur rend.
        let response: Response = try await send(
            method: "GET",
            path: "/v1/gallery/\(id)",
            credential: .none
        )
        return response.book
    }

    public func welcomeShowcases() async throws -> [Showcase] {
        struct Response: Decodable { let showcases: [Showcase] }
        let response: Response = try await send(
            method: "GET",
            path: "/v1/showcases/welcome",
            credential: .none
        )
        return response.showcases
    }

    public func profile() async throws -> TravellerProfile {
        try await send(method: "GET", path: "/v1/profile", credential: .session)
    }

    public func travelStatistics() async throws -> TravelStatistics {
        try await send(method: "GET", path: "/v1/profile/statistics", credential: .session)
    }

    public func uploadAvatar(data: Data, mimeType: String) async throws -> TravellerProfile {
        var form = MultipartFormData()
        form.addFile(
            name: "file",
            filename: mimeType == "image/png" ? "avatar.png" : "avatar.jpg",
            mimeType: mimeType,
            data: data
        )

        let contentType = form.contentType
        var request = try makeRequest(method: "POST", path: "/v1/profile/avatar")
        request.setValue(contentType, forHTTPHeaderField: "Content-Type")
        request.httpBody = form.finalized()

        return try await perform(request, credential: .session)
    }

    public func removeAvatar() async throws -> TravellerProfile {
        try await send(method: "DELETE", path: "/v1/profile/avatar", credential: .session)
    }

    public func changePassword(current: String, new: String) async throws {
        try await sendIgnoringResponse(
            method: "POST",
            path: "/v1/profile/password",
            body: ["currentPassword": current, "newPassword": new],
            credential: .session
        )
    }

    public func sendSupportMessage(_ message: SupportMessage) async throws {
        struct Receipt: Decodable { let id: String }
        let _: Receipt = try await send(
            method: "POST",
            path: "/v1/support/messages",
            encodableBody: message,
            credential: .session
        )
    }

    public func voteOnFaq(questionId: String, isHelpful: Bool, appVersion: String?) async throws {
        struct Body: Encodable {
            let isHelpful: Bool
            let appVersion: String?
        }
        let _: FaqVote = try await send(
            method: "PUT",
            path: "/v1/support/faq-votes/\(questionId)",
            encodableBody: Body(isHelpful: isHelpful, appVersion: appVersion),
            credential: .session
        )
    }

    public func faqVotes() async throws -> [FaqVote] {
        struct Response: Decodable { let votes: [FaqVote] }
        let response: Response = try await send(method: "GET", path: "/v1/support/faq-votes")
        return response.votes
    }

    public func cancelSubscription(
        reason: SubscriptionCancellationReason?
    ) async throws -> TravellerProfile {
        struct Body: Encodable { let reason: String? }

        return try await send(
            method: "POST",
            path: "/v1/profile/subscription/cancel",
            encodableBody: Body(reason: reason?.rawValue),
            credential: .session
        )
    }

    public func reportSubscriptionRenewalStopped() async throws -> TravellerProfile {
        // La même route que la résiliation : ce qu'on lui apprend ici, c'est
        // que le store a coupé le renouvellement. Sans raison — elle est déjà
        // partie, à la confirmation.
        struct Body: Encodable { let renewalStopped: Bool }

        return try await send(
            method: "POST",
            path: "/v1/profile/subscription/cancel",
            encodableBody: Body(renewalStopped: true),
            credential: .session
        )
    }

    public func syncAppStoreTransaction(
        signedTransaction: String,
        memoId: String?
    ) async throws -> TravellerProfile {
        struct Body: Encodable {
            let signedTransaction: String
            let memoId: String?
        }

        return try await send(
            method: "POST",
            path: "/v1/subscriptions/app-store",
            encodableBody: Body(signedTransaction: signedTransaction, memoId: memoId),
            credential: .session
        )
    }

    public func updateProfile(_ edit: ProfileEdit) async throws -> TravellerProfile {
        try await send(
            method: "PATCH",
            path: "/v1/profile",
            encodableBody: edit,
            credential: .session
        )
    }

    public func setConnector(key: String, isEnabled: Bool) async throws {
        struct Body: Encodable { let isEnabled: Bool }
        struct Response: Decodable { let key: String }
        let _: Response = try await send(
            method: "PUT",
            path: "/v1/profile/connectors/\(key)",
            encodableBody: Body(isEnabled: isEnabled),
            credential: .session
        )
    }

    public func linkCurrentDevice() async throws {
        // Les deux jetons dans la même requête, et c'est voulu : celui du
        // compte dans l'en-tête prouve qui reçoit, celui de l'appareil dans le
        // corps prouve ce qui est rattaché.
        try await ensureDeviceRegistered()
        guard let deviceToken = tokenStore.read() else { throw APIError.notAuthenticated }

        struct Body: Encodable { let deviceToken: String }
        struct Response: Decodable { let deviceId: String }

        let _: Response = try await send(
            method: "POST",
            path: "/v1/profile/link-device",
            encodableBody: Body(deviceToken: deviceToken),
            credential: .session
        )
    }

    public func registerPushToken(_ registration: PushTokenRegistration) async throws {
        try await sendIgnoringResponse(
            method: "POST",
            path: "/v1/push-tokens",
            body: registration.body,
            credential: .session
        )
    }

    public func markNotificationOpened(id: String) async throws {
        try await sendIgnoringResponse(
            method: "POST",
            path: "/v1/notifications/\(id)/opened",
            credential: .session
        )
    }

    public func deleteAccount() async throws {
        try await sendIgnoringResponse(
            method: "DELETE",
            path: "/v1/accounts/me",
            credential: .session
        )

        // Les deux jetons partent, et pas seulement celui de la session : le
        // compte n'existe plus, et son appareil a disparu avec lui côté
        // serveur. Garder un jeton d'appareil périmé, ce serait rendre l'app
        // muette au prochain lancement, avec des 401 qu'elle ne saurait pas
        // expliquer.
        sessionStore.clear()
        tokenStore.clear()
    }

    public func requestDataExport() async throws -> DataExportReceipt {
        try await send(method: "POST", path: "/v1/accounts/me/export", credential: .session)
    }

    // MARK: - Carnets

    public func memos() async throws -> [MemoSummary] {
        struct Response: Decodable { let memos: [MemoSummary] }
        let response: Response = try await send(method: "GET", path: "/v1/memos")
        return response.memos
    }

    public func createMemo(_ memo: NewMemo) async throws -> Memo {
        try await send(method: "POST", path: "/v1/memos", encodableBody: memo)
    }

    public func memo(id: String) async throws -> MemoDetail {
        try await send(method: "GET", path: "/v1/memos/\(id)")
    }

    public func deleteMemo(id: String) async throws {
        try await sendIgnoringResponse(method: "DELETE", path: "/v1/memos/\(id)")
    }

    public func restoreMemo(id: String) async throws {
        try await sendIgnoringResponse(method: "POST", path: "/v1/memos/\(id)/restore")
    }

    public func deleteEntry(id: String) async throws {
        try await sendIgnoringResponse(method: "DELETE", path: "/v1/entries/\(id)")
    }

    // MARK: - Souvenirs

    public func addTextEntry(memoId: String, entry: NewTextEntry) async throws -> Entry {
        try await send(
            method: "POST",
            path: "/v1/memos/\(memoId)/entries",
            encodableBody: entry
        )
    }

    public func uploadAudio(
        memoId: String,
        data: Data,
        filename: String,
        mimeType: String,
        capturedAt: Date,
        durationSeconds: TimeInterval?,
        placeLabel: String?
    ) async throws -> Entry {
        try await uploadMedia(
            memoId: memoId,
            data: data,
            filename: filename,
            mimeType: mimeType,
            capturedAt: capturedAt,
            durationSeconds: durationSeconds,
            placeLabel: placeLabel
        )
    }

    public func uploadPhoto(
        memoId: String,
        data: Data,
        filename: String,
        mimeType: String,
        capturedAt: Date,
        placeLabel: String?
    ) async throws -> Entry {
        try await uploadMedia(
            memoId: memoId,
            data: data,
            filename: filename,
            mimeType: mimeType,
            capturedAt: capturedAt,
            placeLabel: placeLabel
        )
    }

    private func uploadMedia(
        memoId: String,
        data: Data,
        filename: String,
        mimeType: String,
        capturedAt: Date,
        durationSeconds: TimeInterval? = nil,
        placeLabel: String?
    ) async throws -> Entry {
        var form = MultipartFormData()
        form.addField(name: "capturedAt", value: ISO8601DateFormatter.memoBookString(from: capturedAt))
        if let durationSeconds {
            // Arrondie à la seconde : le serveur compte en minutes entamées, et
            // une décimale ne changerait rien qu'à la taille de la requête.
            form.addField(name: "durationSeconds", value: String(Int(durationSeconds.rounded())))
        }
        if let placeLabel {
            form.addField(name: "placeLabel", value: placeLabel)
        }
        form.addFile(name: "file", filename: filename, mimeType: mimeType, data: data)

        let contentType = form.contentType
        var request = try makeRequest(method: "POST", path: "/v1/memos/\(memoId)/entries")
        request.setValue(contentType, forHTTPHeaderField: "Content-Type")
        request.httpBody = form.finalized()

        return try await perform(request, credential: .session)
    }

    public func entry(id: String) async throws -> Entry {
        try await send(method: "GET", path: "/v1/entries/\(id)")
    }

    public func updateEntry(id: String, edit: EntryEdit) async throws -> Entry {
        try await send(method: "PATCH", path: "/v1/entries/\(id)", encodableBody: edit)
    }

    public func retryRedaction(entryId: String) async throws -> Entry {
        try await send(method: "POST", path: "/v1/entries/\(entryId)/redaction")
    }

    // MARK: - La conversation avec MEMO

    public func chatThread(tripId: String) async throws -> ChatThread {
        try await send(method: "GET", path: "/v1/trips/\(tripId)/chat")
    }

    public func chatUpdates(tripId: String, since: Date) async throws -> ChatThreadUpdate {
        var components = URLComponents()
        components.path = "/v1/trips/\(tripId)/chat"
        components.queryItems = [
            URLQueryItem(name: "since", value: ISO8601DateFormatter.memoBookString(from: since))
        ]
        guard let path = components.string else {
            throw APIError.server(statusCode: 0, code: nil, message: "Chemin d’API invalide.")
        }
        return try await send(method: "GET", path: path)
    }

    /// Le même tour, prêt à partir **sans l'app** — voir ``BackgroundUploads``.
    public func prepareChatTurn(tripId: String, turn: ChatTurnPayload) async throws -> PreparedUpload? {
        var request = try makeRequest(method: "POST", path: "/v1/trips/\(tripId)/chat")
        switch turn {
        case .text(let text):
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
            return PreparedUpload(request: request, body: try encoder.encode(text))
        case .voice(let voice):
            let form = Self.form(for: voice)
            request.setValue(form.contentType, forHTTPHeaderField: "Content-Type")
            return PreparedUpload(request: request, body: form.finalized())
        case .photos(let photos):
            let form = Self.form(for: photos)
            request.setValue(form.contentType, forHTTPHeaderField: "Content-Type")
            return PreparedUpload(request: request, body: form.finalized())
        }
    }

    public func sendChatText(tripId: String, turn: ChatTextTurn) async throws -> ChatTurnReceipt {
        try await send(method: "POST", path: "/v1/trips/\(tripId)/chat", encodableBody: turn)
    }

    public func sendChatVoice(tripId: String, turn: ChatVoiceTurn) async throws -> ChatTurnReceipt {
        try await postForm(Self.form(for: turn), path: "/v1/trips/\(tripId)/chat")
    }

    private static func form(for turn: ChatVoiceTurn) -> MultipartFormData {
        var form = MultipartFormData()
        form.addField(name: "id", value: turn.id)
        form.addField(name: "capturedAt", value: ISO8601DateFormatter.memoBookString(from: turn.capturedAt))
        // **Le moment du geste** : il range la bulle dans le fil (T309).
        form.addField(name: "postedAt", value: ISO8601DateFormatter.memoBookString(from: turn.postedAt))
        // Arrondie à la seconde, et **pour mémoire** : depuis le crédit du jour
        // (03/10/2026), le serveur relit la durée dans le fichier et ne croit
        // plus celle-ci. Elle part quand même, inoffensive — un serveur d'avant
        // la lit encore.
        form.addField(name: "durationSeconds", value: String(Int(turn.durationSeconds.rounded())))
        if let placeLabel = turn.placeLabel {
            form.addField(name: "placeLabel", value: placeLabel)
        }
        if let stepId = turn.stepId {
            form.addField(name: "stepId", value: stepId)
        }
        if !turn.levels.isEmpty,
            let levels = try? JSONEncoder().encode(turn.levels.map { Float($0) }),
            let json = String(data: levels, encoding: .utf8)
        {
            // La forme d'onde part avec le vocal : c'est elle que la bulle
            // redessine depuis un autre appareil.
            form.addField(name: "levels", value: json)
        }
        form.addFile(name: "file", filename: turn.filename, mimeType: turn.mimeType, data: turn.data)

        return form
    }

    public func sendChatPhotos(tripId: String, turn: ChatPhotosTurn) async throws -> ChatTurnReceipt {
        try await postForm(Self.form(for: turn), path: "/v1/trips/\(tripId)/chat")
    }

    private static func form(for turn: ChatPhotosTurn) -> MultipartFormData {
        var form = MultipartFormData()
        form.addField(name: "id", value: turn.id)
        form.addField(name: "capturedAt", value: ISO8601DateFormatter.memoBookString(from: turn.capturedAt))
        // **Le moment du geste** : il range la bulle dans le fil (T309), et
        // c'est tout l'objet du ticket — une photo qui attend trois jours ne
        // doit pas changer de place en arrivant.
        form.addField(name: "postedAt", value: ISO8601DateFormatter.memoBookString(from: turn.postedAt))
        if let stepId = turn.stepId {
            form.addField(name: "stepId", value: stepId)
        }
        // **Ce que chaque photo sait d'elle-même** (T280) : un tableau JSON
        // aligné sur l'ordre des fichiers, et non un champ multipart répété —
        // celui-ci se relit différemment d'une pile serveur à l'autre.
        // Omis quand aucune ne dit rien : la requête reste celle d'avant.
        if turn.photos.contains(where: { $0.capturedAt != nil || $0.capturedPlaceName != nil }) {
            let metas = turn.photos.map { photo in
                PhotoMetaField(
                    capturedAt: photo.capturedAt.map { ISO8601DateFormatter.memoBookString(from: $0) },
                    capturedPlaceName: photo.capturedPlaceName
                )
            }
            if let json = try? JSONEncoder().encode(metas), let value = String(data: json, encoding: .utf8) {
                form.addField(name: "photos", value: value)
            }
        }
        // **Ce ne sont que des aperçus** (T309) : le serveur le note, et ne
        // juge pas la netteté d'une photo de 1 200 px sur un barème calibré
        // pour 2400. La pleine définition suit, photo par photo.
        if turn.photos.contains(where: \.isPreview) {
            form.addField(name: "lightweight", value: "1")
        }
        for photo in turn.photos {
            form.addFile(name: "file", filename: photo.filename, mimeType: photo.mimeType, data: photo.data)
        }
        return form
    }

    /// **La pleine définition d'une photo déjà posée** (T309) : la
    /// conversation a reçu l'aperçu, celle-ci le remplace.
    public func replacePhoto(entryId: String, data: Data, filename: String, mimeType: String) async throws -> Entry {
        var form = MultipartFormData()
        form.addFile(name: "file", filename: filename, mimeType: mimeType, data: data)

        let contentType = form.contentType
        var request = try makeRequest(method: "PUT", path: "/v1/entries/\(entryId)/photo")
        request.setValue(contentType, forHTTPHeaderField: "Content-Type")
        request.httpBody = form.finalized()
        return try await perform(request, credential: .session)
    }

    private func postForm<Response: Decodable>(_ form: MultipartFormData, path: String) async throws -> Response {
        let contentType = form.contentType
        var request = try makeRequest(method: "POST", path: path)
        request.setValue(contentType, forHTTPHeaderField: "Content-Type")
        request.httpBody = form.finalized()
        return try await perform(request, credential: .session)
    }

    public func validateEntry(id: String) async throws -> EntryValidation {
        try await send(method: "POST", path: "/v1/entries/\(id)/validate")
    }

    public func feedbackCampaign() async throws -> FeedbackCampaign? {
        struct Envelope: Decodable { let campaign: FeedbackCampaign? }
        let envelope: Envelope = try await send(method: "GET", path: "/v1/feedback-campaign")
        return envelope.campaign
    }

    public func sendFeedbackResponse(campaignId: String, response: FeedbackResponse) async throws {
        try await sendIgnoringResponse(
            method: "POST",
            path: "/v1/feedback-campaigns/\(campaignId)/response",
            encodableBody: response
        )
    }

    public func clearChat(tripId: String) async throws {
        try await sendIgnoringResponse(method: "DELETE", path: "/v1/trips/\(tripId)/chat")
    }

    public func moveChatMessage(tripId: String, messageId: String, toStepId: String) async throws {
        try await sendIgnoringResponse(
            method: "POST",
            path: "/v1/trips/\(tripId)/chat/\(messageId)/step",
            body: ["stepId": toStepId]
        )
    }

    /// Le corps des deux élections (T270). `entryId` nul défait le choix — et
    /// il doit donc **partir dans le JSON**, pas en être absent : c'est la
    /// différence entre « enlève l'étoile » et « ne touche à rien ».
    private struct CoverPhotoChoice: Encodable {
        let entryId: String?

        // ⚠️ Écrit **à la main** : l'encodeur synthétisé emploie
        // `encodeIfPresent` pour un optionnel, et `nil` ne partirait pas du
        // tout. Le serveur, lui, attend la clé avec `null` dedans — il
        // refuserait (400) une requête sans elle, et « enlever l'étoile »
        // n'aurait jamais marché.
        private enum CodingKeys: String, CodingKey { case entryId }

        func encode(to encoder: any Encoder) throws {
            var container = encoder.container(keyedBy: CodingKeys.self)
            try container.encode(entryId, forKey: .entryId)
        }
    }

    public func setStepCoverPhoto(tripId: String, stepId: String, entryId: String?) async throws -> TripDetail {
        try await send(
            method: "PUT",
            path: "/v1/trips/\(tripId)/steps/\(stepId)/cover-photo",
            encodableBody: CoverPhotoChoice(entryId: entryId)
        )
    }

    public func setTripCoverPhoto(tripId: String, entryId: String?) async throws -> TripDetail {
        try await send(
            method: "PUT",
            path: "/v1/trips/\(tripId)/cover-photo",
            encodableBody: CoverPhotoChoice(entryId: entryId)
        )
    }

    public func entryMedia(id: String) async throws -> Data {
        let request = try makeRequest(method: "GET", path: "/v1/entries/\(id)/media")
        return try await performRaw(request, credential: .session)
    }

    public func chatMessageMedia(id: String) async throws -> Data {
        let request = try makeRequest(method: "GET", path: "/v1/chat-messages/\(id)/media")
        return try await performRaw(request, credential: .session)
    }

    // MARK: - Génération

    public func startRender(memoId: String) async throws -> Render {
        try await send(method: "POST", path: "/v1/memos/\(memoId)/renders")
    }

    public func render(id: String) async throws -> Render {
        try await send(method: "GET", path: "/v1/renders/\(id)")
    }

    // MARK: - Impression

    public func orderContext(memoId: String) async throws -> OrderContext {
        try await send(method: "GET", path: "/v1/memos/\(memoId)/order-context")
    }

    public func orderQuote(
        memoId: String,
        copies: Int,
        shippingSpeed: ShippingSpeed,
        copyOptions: [PrintedCopyOptions]
    ) async throws -> OrderQuote {
        // **Les options partent avec le devis** (27/10/2026) : « Zones libres »
        // se facture par exemplaire qui le porte, et le récapitulatif doit
        // compter les mêmes que la commande.
        struct Body: Encodable {
            let copies: Int
            let shippingSpeed: ShippingSpeed
            let copyOptions: [PrintedCopyOptions]
        }
        return try await send(
            method: "POST",
            path: "/v1/memos/\(memoId)/orders/quote",
            encodableBody: Body(copies: copies, shippingSpeed: shippingSpeed, copyOptions: copyOptions)
        )
    }

    public func setOrderWhatsApp(orderId: String, phone: String?) async throws -> PrintOrder {
        // Le corps porte **l'accord et le numéro ensemble** : le serveur refuse
        // l'un sans l'autre, et les séparer côté client laisserait composer une
        // requête qu'il rejettera.
        struct Enabled: Encodable {
            let enabled = true
            let phone: String
        }
        struct Disabled: Encodable {
            let enabled = false
        }

        if let phone {
            return try await send(
                method: "POST",
                path: "/v1/orders/\(orderId)/whatsapp",
                encodableBody: Enabled(phone: phone)
            )
        }
        return try await send(
            method: "POST",
            path: "/v1/orders/\(orderId)/whatsapp",
            encodableBody: Disabled()
        )
    }

    public func bookPreview(memoId: String) async throws -> BookPreview {
        try await send(method: "GET", path: "/v1/memos/\(memoId)/preview")
    }

    public func bookShareLink(memoId: String) async throws -> URL {
        struct Response: Decodable { let url: URL }
        let response: Response = try await send(
            method: "POST",
            path: "/v1/memos/\(memoId)/share-link"
        )
        return response.url
    }

    public func createPrintOrder(
        memoId: String,
        order: NewPrintOrderRequest
    ) async throws -> PlacedPrintOrder {
        try await send(
            method: "POST",
            path: "/v1/memos/\(memoId)/orders",
            encodableBody: order
        )
    }

    public func printOrder(id: String) async throws -> PrintOrder {
        try await send(method: "GET", path: "/v1/orders/\(id)")
    }



    // MARK: - Les réglages d'un voyage

    public func tripSettings(id: String) async throws -> TripSettings {
        try await send(method: "GET", path: "/v1/trips/\(id)/settings")
    }

    public func bookCovers(tripId: String) async throws -> BookCovers {
        try await send(method: "GET", path: "/v1/trips/\(tripId)/covers")
    }

    public func updateBookCovers(tripId: String, edit: BookCoverEdit) async throws -> BookCovers {
        try await send(
            method: "PATCH",
            path: "/v1/trips/\(tripId)/covers",
            encodableBody: CoverEditBody(edit),
            credential: .session
        )
    }

    public func uploadCoverPhoto(tripId: String, data: Data) async throws -> CoverPhoto {
        struct Response: Decodable { let photo: CoverPhoto }
        var form = MultipartFormData()
        form.addFile(name: "file", filename: "cover.jpg", mimeType: "image/jpeg", data: data)
        let response: Response = try await postForm(form, path: "/v1/trips/\(tripId)/covers/photos")
        return response.photo
    }

    /// Le corps du `PATCH` des couvertures : le plat, et **un seul geste** —
    /// c'est ce que `BookCoverEdit` porte, et le serveur ne touche à rien
    /// d'autre.
    /// Une entrée du champ `photos` d'un envoi de photos (T280). Les noms
    /// sont ceux que `routes/chat.ts` relit — ce tableau est un contrat.
    private struct PhotoMetaField: Encodable {
        let capturedAt: String?
        let capturedPlaceName: String?
    }

    private struct CoverEditBody: Encodable {
        let face: String
        var styleId: String?
        var photoId: String??
        var title: String?
        var subtitle: String?
        var statIds: [String]?

        init(_ edit: BookCoverEdit) {
            switch edit {
            case .style(let face, let styleId):
                self.face = face.rawValue
                self.styleId = styleId
            case .photo(let face, let photoId):
                self.face = face.rawValue
                self.photoId = .some(photoId)
            case .texts(let face, let title, let subtitle):
                self.face = face.rawValue
                self.title = title
                self.subtitle = subtitle
            case .stats(let ids):
                self.face = CoverFace.back.rawValue
                self.statIds = ids
            }
        }

        private enum CodingKeys: String, CodingKey {
            case face, styleId, photoId, title, subtitle, statIds
        }

        func encode(to encoder: any Encoder) throws {
            var container = encoder.container(keyedBy: CodingKeys.self)
            try container.encode(face, forKey: .face)
            try container.encodeIfPresent(styleId, forKey: .styleId)
            // « Retirer la photo » est un `null` explicite, que `encodeIfPresent`
            // aurait avalé : le double optionnel distingue « pas touché » de
            // « effacée ».
            if let photoId {
                if let photoId { try container.encode(photoId, forKey: .photoId) }
                else { try container.encodeNil(forKey: .photoId) }
            }
            try container.encodeIfPresent(title, forKey: .title)
            try container.encodeIfPresent(subtitle, forKey: .subtitle)
            try container.encodeIfPresent(statIds, forKey: .statIds)
        }
    }

    public func updateTripSettings(id: String, edit: TripSettingsEdit) async throws -> TripSettings {
        try await send(
            method: "PATCH",
            path: "/v1/trips/\(id)/settings",
            encodableBody: TripSettingsPatch(edit)
        )
    }

    public func updateBookCustomisation(
        tripId: String,
        edit: BookCustomisationEdit
    ) async throws -> TripSettings {
        try await send(
            method: "PATCH",
            path: "/v1/trips/\(tripId)/settings",
            encodableBody: TripSettingsPatch(edit)
        )
    }

    public func rewritePageTarget(tripId: String) async throws -> TripSettings {
        try await send(method: "POST", path: "/v1/trips/\(tripId)/page-target/rewrite")
    }

    /// **Tout faire reprendre, sans rien changer** (T292) — le bouton de
    /// l'abonné. Rejouable, contrairement à la reprise d'un changement de
    /// cible, qui est à un coup.
    public func rewriteRedaction(tripId: String) async throws -> TripSettings {
        try await send(method: "POST", path: "/v1/trips/\(tripId)/redaction/rewrite")
    }

    public func removeCompanion(tripId: String, companionId: String) async throws -> TripSettings {
        try await send(method: "DELETE", path: "/v1/trips/\(tripId)/members/\(companionId)")
    }

    public func resendInvitation(tripId: String, companionId: String) async throws {
        try await sendIgnoringResponse(
            method: "POST",
            path: "/v1/trips/\(tripId)/members/\(companionId)/invitation"
        )
    }

    /// Le corps du `PATCH` des réglages : **un seul réglage à la fois** — un
    /// champ, sauf l'assortiment de typographies, qui pose ses quatre polices
    /// et les pointillés ensemble (`BookCustomisationEdit.fontCombo`).
    ///
    /// Tous optionnels, et l'encodeur ne pose que ceux qui valent quelque chose
    /// (`encodeIfPresent`) : le serveur ne touche qu'aux champs présents, et
    /// n'efface que ceux posés explicitement à `null`. C'est ce qui distingue
    /// « je n'ai pas parlé de la date de fin » de « il n'y a plus de date de
    /// fin » — et c'est pour ça que les dates portent, en plus, leur propre
    /// drapeau de présence.
    private struct TripSettingsPatch: Encodable {
        var name: String?
        var startDate: Date?
        var endDate: Date?
        var editsDates = false
        var narrationPace: String?
        var notificationsEnabled: Bool?
        var notifications: TripNotificationPreferences?
        var theme: String?
        var isPublicGallery: Bool?

        var photoTextRatio: Int?
        var targetPageCount: Int?
        var funFactsEnabled: Bool?
        var rulesEnabled: Bool?
        var photoFramesEnabled: Bool?
        var decorationQuota: Int?
        var fontDisplay: String?
        var fontTitle: String?
        var fontHand: String?
        var fontFacts: String?
        var quizEnabled: Bool?
        var freeZonesEnabled: Bool?
        var crosswordEnabled: Bool?

        var redactionManner: String?
        /// Les indications s'effacent par `null`, donc elles portent leur
        /// propre drapeau de présence — même raison que les dates.
        var redactionNotes: String?
        var editsNotes = false

        init(_ edit: TripSettingsEdit) {
            switch edit {
            case .name(let value): name = value
            case .dates(let start, let end):
                startDate = start
                endDate = end
                editsDates = true
            case .narrationPace(let pace): narrationPace = pace.rawValue
            case .notifications(let isOn): notificationsEnabled = isOn
            case .notificationPreferences(let preferences): notifications = preferences
            case .theme(let value): theme = value
            case .publicGallery(let isOn): isPublicGallery = isOn
            case .redactionManner(let manner): redactionManner = manner.rawValue
            case .redactionNotes(let notes):
                // Vide vaut effacé : un champ qu'on a vidé au clavier ne doit
                // pas enregistrer une chaîne de blancs.
                let trimmed = notes?.trimmingCharacters(in: .whitespacesAndNewlines)
                redactionNotes = (trimmed?.isEmpty ?? true) ? nil : trimmed
                editsNotes = true
            }
        }

        init(_ edit: BookCustomisationEdit) {
            switch edit {
            case .photoTextRatio(let value): photoTextRatio = value
            case .targetPageCount(let value): targetPageCount = value
            case .funFacts(let isOn): funFactsEnabled = isOn
            case .rules(let isOn): rulesEnabled = isOn
            case .photoFrames(let isOn): photoFramesEnabled = isOn
            case .decorationQuota(let value): decorationQuota = value
            case .fontDisplay(let value): fontDisplay = value
            case .fontTitle(let value): fontTitle = value
            case .fontHand(let value): fontHand = value
            case .fontFacts(let value): fontFacts = value
            case .fontCombo(let combo, let rules):
                rulesEnabled = rules
                fontDisplay = combo.font(.titles)
                fontTitle = combo.font(.subtitles)
                fontHand = combo.font(.texts)
                fontFacts = combo.font(.funFacts)
            case .quiz(let isOn): quizEnabled = isOn
            case .freeZones(let isOn): freeZonesEnabled = isOn
            case .crossword(let isOn): crosswordEnabled = isOn
            }
        }

        private enum CodingKeys: String, CodingKey {
            case name, startDate, endDate, narrationPace, notificationsEnabled, notifications
            case theme, isPublicGallery
            case photoTextRatio, targetPageCount, funFactsEnabled, rulesEnabled, photoFramesEnabled, decorationQuota
            case fontDisplay, fontTitle, fontHand, fontFacts
            case quizEnabled, freeZonesEnabled, crosswordEnabled
            case redactionManner, redactionNotes
        }

        func encode(to encoder: any Encoder) throws {
            var container = encoder.container(keyedBy: CodingKeys.self)
            try container.encodeIfPresent(name, forKey: .name)
            // Les deux dates s'écrivent **ensemble ou pas du tout**, `null`
            // compris : effacer une date de fin, c'est envoyer `endDate: null`,
            // et `encodeIfPresent` ne l'écrirait jamais.
            if editsDates {
                try container.encode(startDate, forKey: .startDate)
                try container.encode(endDate, forKey: .endDate)
            }
            try container.encodeIfPresent(narrationPace, forKey: .narrationPace)
            try container.encodeIfPresent(notificationsEnabled, forKey: .notificationsEnabled)
            try container.encodeIfPresent(notifications, forKey: .notifications)
            try container.encodeIfPresent(theme, forKey: .theme)
            try container.encodeIfPresent(isPublicGallery, forKey: .isPublicGallery)
            try container.encodeIfPresent(photoTextRatio, forKey: .photoTextRatio)
            try container.encodeIfPresent(targetPageCount, forKey: .targetPageCount)
            try container.encodeIfPresent(funFactsEnabled, forKey: .funFactsEnabled)
            try container.encodeIfPresent(rulesEnabled, forKey: .rulesEnabled)
            try container.encodeIfPresent(photoFramesEnabled, forKey: .photoFramesEnabled)
            try container.encodeIfPresent(decorationQuota, forKey: .decorationQuota)
            try container.encodeIfPresent(fontDisplay, forKey: .fontDisplay)
            try container.encodeIfPresent(fontTitle, forKey: .fontTitle)
            try container.encodeIfPresent(fontHand, forKey: .fontHand)
            try container.encodeIfPresent(fontFacts, forKey: .fontFacts)
            try container.encodeIfPresent(quizEnabled, forKey: .quizEnabled)
            try container.encodeIfPresent(freeZonesEnabled, forKey: .freeZonesEnabled)
            try container.encodeIfPresent(crosswordEnabled, forKey: .crosswordEnabled)
            try container.encodeIfPresent(redactionManner, forKey: .redactionManner)
            // `null` efface les indications, et `encodeIfPresent` ne l'écrirait
            // jamais : le drapeau distingue « je n'en parle pas » de « il n'y
            // en a plus ».
            if editsNotes { try container.encode(redactionNotes, forKey: .redactionNotes) }
        }
    }

    private struct StripeVersionBody: Encodable {
        let stripeApiVersion: String?
    }

    public func resumePrintOrderPayment(
        orderId: String,
        stripeApiVersion: String?
    ) async throws -> ResumedOrderPayment {
        try await send(
            method: "POST",
            path: "/v1/orders/\(orderId)/payment",
            encodableBody: StripeVersionBody(stripeApiVersion: stripeApiVersion)
        )
    }

    public func cancelPrintOrder(orderId: String) async throws -> PrintOrder {
        try await send(method: "POST", path: "/v1/orders/\(orderId)/cancel")
    }

    public func paymentMethodsKey(stripeApiVersion: String) async throws -> CustomerPaymentKey {
        try await send(
            method: "POST",
            path: "/v1/payments/ephemeral-key",
            encodableBody: StripeVersionBody(stripeApiVersion: stripeApiVersion)
        )
    }

    public func paymentMethodsSetupIntent() async throws -> String {
        struct Response: Decodable { let clientSecret: String }
        let response: Response = try await send(method: "POST", path: "/v1/payments/setup-intent")
        return response.clientSecret
    }

    public func printOrders(memoId: String) async throws -> [PrintOrder] {
        struct Response: Decodable { let orders: [PrintOrder] }
        let response: Response = try await send(method: "GET", path: "/v1/memos/\(memoId)/orders")
        return response.orders
    }

    // MARK: - Transport

    /// Le magasin qui porte un type de jeton donné, ou `nil` pour un appel qui
    /// n'en présente aucun.
    private func store(for credential: Credential) -> (any TokenStore)? {
        switch credential {
        case .none: nil
        case .session: sessionStore
        }
    }

    private func makeRequest(
        method: String,
        path: String,
        credential: Credential = .session
    ) throws -> URLRequest {
        guard let url = URL(string: path, relativeTo: activeBaseURL) else {
            throw APIError.server(statusCode: 0, code: nil, message: "Chemin d’API invalide : \(path)")
        }

        var request = URLRequest(url: url, timeoutInterval: configuration.timeout)
        request.httpMethod = method
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        // **Le fuseau de l'appareil, sur chaque appel** (03/10/2026) : le
        // crédit du jour se recharge à minuit **chez celui qui raconte**, et le
        // voyageur change de fuseau avec son voyage. Le serveur met à jour le
        // compte quand il change — une écriture, pas une par requête. Lu à
        // chaque appel et non une fois pour toutes : l'avion atterrit pendant
        // que l'app est ouverte.
        request.setValue(TimeZone.current.identifier, forHTTPHeaderField: Self.timeZoneHeader)

        if let store = store(for: credential) {
            guard let token = store.read() else { throw APIError.notAuthenticated }
            request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        }

        return request
    }

    private func send<Response: Decodable>(
        method: String,
        path: String,
        body: [String: String]? = nil,
        credential: Credential = .session
    ) async throws -> Response {
        var request = try makeRequest(method: method, path: path, credential: credential)

        if let body {
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
            request.httpBody = try JSONSerialization.data(withJSONObject: body)
        }

        return try await perform(request, credential: credential)
    }

    private func send<Body: Encodable, Response: Decodable>(
        method: String,
        path: String,
        encodableBody: Body,
        credential: Credential = .session
    ) async throws -> Response {
        var request = try makeRequest(method: method, path: path, credential: credential)
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.httpBody = try encoder.encode(encodableBody)
        return try await perform(request, credential: credential)
    }

    /// La même chose avec un corps **typé** : un dictionnaire de chaînes ne
    /// sait pas porter une liste de réponses.
    private func sendIgnoringResponse(
        method: String,
        path: String,
        encodableBody: some Encodable,
        credential: Credential = .session
    ) async throws {
        var request = try makeRequest(method: method, path: path, credential: credential)
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.httpBody = try encoder.encode(encodableBody)
        _ = try await performRaw(request, credential: credential)
    }

    private func sendIgnoringResponse(
        method: String,
        path: String,
        body: [String: String]? = nil,
        credential: Credential = .session
    ) async throws {
        var request = try makeRequest(method: method, path: path, credential: credential)

        if let body {
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
            request.httpBody = try JSONSerialization.data(withJSONObject: body)
        }

        _ = try await performRaw(request, credential: credential)
    }

    private func perform<Response: Decodable>(
        _ request: URLRequest,
        credential: Credential
    ) async throws -> Response {
        let data = try await performRaw(request, credential: credential)
        do {
            return try decoder.decode(Response.self, from: data)
        } catch {
            throw APIError.decoding(error)
        }
    }

    /// Exécute la requête et traduit tout ce qui n'est pas un 2xx en `APIError`.
    private func performRaw(
        _ request: URLRequest,
        credential: Credential
    ) async throws -> Data {
        let data: Data
        let response: URLResponse

        #if DEBUG
            let started = NetworkLog.start(request)
        #endif

        do {
            (data, response) = try await session.data(for: request)
        } catch {
            #if DEBUG
                NetworkLog.fail(request, error: error, since: started)
            #endif
            // Porte close sur l'adresse configurée, et un secours : on y
            // bascule et on rejoue **la même** requête, une fois. Le secours
            // qui échoue à son tour remonte son erreur comme n'importe quelle
            // autre.
            if let retried = rebasedOnFallback(request, after: error) {
                #if DEBUG
                    NetworkLog.fallback(from: request.url, to: retried.url)
                #endif
                return try await performRaw(retried, credential: credential)
            }
            throw APIError.transport(error, url: request.url)
        }

        guard let http = response as? HTTPURLResponse else {
            throw APIError.server(statusCode: 0, code: nil, message: "Réponse non HTTP.")
        }

        #if DEBUG
            NetworkLog.finish(request, statusCode: http.statusCode, since: started)
        #endif

        guard (200..<300).contains(http.statusCode) else {
            // Le décodeur de l'app, et non un `JSONDecoder()` nu : le solde
            // d'un refus de crédit porte une date (`resetsAt`) en ISO 8601.
            let body = try? decoder.decode(APIErrorBody.self, from: data)

            // Un jeton refusé ne vaudra pas mieux au prochain essai : on efface
            // celui qui a été présenté.
            if http.statusCode == 401 {
                store(for: credential)?.clear()
            }

            // Le crédit du jour épuisé garde son solde jusqu'à la file — voir
            // ``APIError/dailyCreditExhausted(message:credit:)``.
            if body?.error == APIError.dailyCreditExhaustedCode {
                throw APIError.dailyCreditExhausted(
                    message: body?.message ?? DailyCreditCopy.exhaustedTitle,
                    credit: body?.dailyCredit
                )
            }

            throw APIError.server(
                statusCode: http.statusCode,
                code: body?.error,
                message: body?.message ?? "Le serveur a répondu \(http.statusCode)."
            )
        }

        return data
    }

    /// La même requête, réécrite sur l'adresse de secours — ou `nil` quand il
    /// n'y a pas lieu de basculer.
    ///
    /// **Le simulateur, et lui seul, a un secours** : c'est là que la
    /// configuration vise `localhost` avec la production derrière
    /// (``APIConfiguration/effective(configured:productionFallback:runsInSimulator:)``).
    /// Le premier appel qui trouve porte close — connexion refusée, hôte
    /// introuvable — bascule le client entier sur le secours pour la durée de
    /// la session ; les suivants y vont tout droit. « Testing mode » marche
    /// donc que le back-end du Mac tourne ou non (Hugo, 16/09/2026).
    ///
    /// Un délai dépassé ne bascule pas : un serveur local qui rame n'est pas un
    /// serveur absent, et changer d'avis au bout de soixante secondes serait
    /// pire que l'erreur. Et on ne bascule qu'une fois : une adresse de secours
    /// qui refuse aussi ne fait pas repartir vers la première.
    private func rebasedOnFallback(_ request: URLRequest, after error: any Error) -> URLRequest? {
        guard
            let fallback = configuration.fallbackBaseURL,
            activeBaseURL == configuration.baseURL,
            let code = (error as? URLError)?.code,
            code == .cannotConnectToHost || code == .cannotFindHost,
            let url = request.url,
            var components = URLComponents(url: url, resolvingAgainstBaseURL: true),
            let target = URLComponents(url: fallback, resolvingAgainstBaseURL: true)
        else { return nil }

        components.scheme = target.scheme
        components.host = target.host
        components.port = target.port
        guard let rebased = components.url else { return nil }

        activeBaseURL = fallback
        var retried = request
        retried.url = rebased
        return retried
    }
}
