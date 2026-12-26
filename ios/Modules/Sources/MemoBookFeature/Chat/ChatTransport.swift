import Foundation
import MemoBookCore
import MemoBookNetworking

/// Un tour que le voyageur envoie — ce que ``ChatTransport/send`` reçoit.
///
/// L'identifiant est **fabriqué par l'app** et devient celui du message côté
/// serveur : la bulle optimiste et la bulle servie sont la même, et un renvoi
/// après une panne de transport tombe sur l'existant au lieu d'un doublon.
public struct OutgoingTurn: Sendable, Hashable, Identifiable {
    public enum Body: Sendable, Hashable {
        /// Un texte libre, ou une puce (`suggestionId`), ou une commande
        /// silencieuse. `entryId` vise le souvenir de « Ça me convient ».
        case text(String, suggestionId: String? = nil, entryId: String? = nil)
        case voice(RecordedTurnAudio)
        case photos([ChatPhotoUpload], capturedAt: Date)
    }

    public let id: String
    public let stepId: String?
    public let body: Body

    /// Le tour attend, sur le disque de la file, que le crédit du jour se
    /// recharge — ``PendingTurn/waitingForCreditUntil``. `nil` pour un tour
    /// qu'on vient de dire, ou qui n'attend que le réseau. C'est ce qui fait
    /// rouvrir le fil sur une bulle « Partira demain » plutôt que sur « en
    /// cours d'envoi ».
    public let waitingForCreditUntil: Date?

    /// Le tour attend, sur le disque de la file, que le compte passe en
    /// illimité : il coûte plus qu'une journée entière de crédit —
    /// ``PendingTurn/waitingForUnlimited``. Le fil se rouvre alors sur une
    /// bulle « Trop long pour une journée ».
    public let waitingForUnlimited: Bool

    /// **Le moment où le voyageur a posé ce tour** (T309) — l'instant du
    /// geste, et non celui où l'envoi aboutit. Il part avec le tour, le
    /// serveur le garde, et c'est lui qui range la bulle dans le fil : une
    /// photo qui attend trois jours ne change pas de place en arrivant.
    ///
    /// Un tour relu de la file porte l'instant où il y est entré
    /// (``PendingTurn/queuedAt``), jamais celui de la relecture.
    public let postedAt: Date

    /// **La bulle de MEMO qu'un 👍 salue** (T296) : réagir vaut « Ça me
    /// convient », sans écrire.
    ///
    /// C'est une propriété **du tour** et non de son corps : le tour est une
    /// puce comme une autre — même texte, même puce, même gratuité —, et
    /// seule sa destination change ce qu'on en dessine. La mettre dans
    /// ``Body/text(_:suggestionId:entryId:)`` aurait demandé de rouvrir
    /// chaque filtrage de corps pour une clé qui ne les concerne pas.
    public let reactionTo: String?

    public init(
        id: String = UUID().uuidString.lowercased(),
        stepId: String? = nil,
        body: Body,
        waitingForCreditUntil: Date? = nil,
        waitingForUnlimited: Bool = false,
        postedAt: Date = .now,
        reactionTo: String? = nil
    ) {
        self.id = id
        self.stepId = stepId
        self.body = body
        self.waitingForCreditUntil = waitingForCreditUntil
        self.waitingForUnlimited = waitingForUnlimited
        self.postedAt = postedAt
        self.reactionTo = reactionTo
    }

    /// Le tour est retenu sur le disque — par le crédit de demain, ou par
    /// l'illimité. Ni l'un ni l'autre n'entame le crédit d'aujourd'hui.
    ///
    /// **Une attente échue ne retient plus rien** (03/10/2026) : refusé hier
    /// à 22 h jusqu'à minuit, le tour repart au prochain vidage, sur le crédit
    /// du jour où il part — comme ``PendingTurn/isOnHold(at:)`` côté disque.
    /// Lu sans la date, il se rouvrait le lendemain en « Partira demain »,
    /// hors du décompte du jour, alors que la file l'enverrait dès la
    /// reconnexion.
    public var isOnHold: Bool { waitingForUnlimited || isWaitingForCredit() }

    /// Le tour attend encore le crédit du jour à cet instant.
    public func isWaitingForCredit(at now: Date = .now) -> Bool {
        guard let waitingForCreditUntil else { return false }
        return waitingForCreditUntil > now
    }

    /// Ce que ce tour coûtera au crédit du jour, d'après ce que l'app en sait
    /// — l'estimation qu'elle tient entre deux réponses du serveur, qui
    /// tranche (`services/dailyCredit.ts`). Un vocal, sa durée ; un texte libre,
    /// ses caractères ; une puce ou une commande silencieuse (`suggestionId`),
    /// rien — le serveur ne fait payer qu'un texte qui n'est pas exactement
    /// son libellé, et l'app envoie toujours le libellé ; des photos, rien.
    public func creditCost(in credit: DailyCredit) -> Int {
        switch body {
        case .text(let text, let suggestionId, _):
            suggestionId == nil ? credit.cost(ofText: text) : 0
        case .voice(let audio):
            Int((audio.durationSeconds * 1000).rounded())
        case .photos:
            0
        }
    }

    /// Le tour coûte **plus qu'une journée entière** de crédit : le serveur
    /// le refusera même pot plein — un vocal au-delà de la limite et de la
    /// tolérance, un texte libre au-delà de la limite. Attendre demain ne
    /// servirait à rien (03/10/2026). Jamais une puce ni des photos.
    public func exceedsAWholeDay(in credit: DailyCredit) -> Bool {
        guard !credit.isUnlimited else { return false }
        let isVoice = if case .voice = body { true } else { false }
        return creditCost(in: credit) > credit.limitWithTolerance(forVoice: isVoice)
    }
}

/// Le vocal d'un tour : les octets, et ce qu'il faut pour les décompter et
/// les dessiner.
public struct RecordedTurnAudio: Sendable, Hashable {
    public let data: Data
    public let filename: String
    public let mimeType: String
    public let capturedAt: Date
    public let durationSeconds: TimeInterval
    public let levels: [Double]
    public let placeLabel: String?

    public init(
        data: Data,
        filename: String,
        mimeType: String,
        capturedAt: Date,
        durationSeconds: TimeInterval,
        levels: [Double],
        placeLabel: String? = nil
    ) {
        self.data = data
        self.filename = filename
        self.mimeType = mimeType
        self.capturedAt = capturedAt
        self.durationSeconds = durationSeconds
        self.levels = levels
        self.placeLabel = placeLabel
    }
}

/// Ce qu'un envoi a donné : le serveur a reçu — voici les bulles écrites —,
/// ou le tour attend le réseau sur le disque et partira tout seul. Ce second
/// cas **n'est pas un échec** : la bulle reste « en cours d'envoi », et c'est
/// la file qui la terminera (``ChatTransport/deliveries``).
public enum ChatSendOutcome: Sendable, Hashable {
    case received(ChatTurnReceipt)
    case queued
}

/// Le sort d'un tour parti par la file, suivi de bout en bout par son
/// identifiant. Le carnet est là pour que la conversation d'un autre voyage
/// n'y touche pas ; le reçu voyage avec, pour que le fil fusionne ce que le
/// serveur a écrit et se mette à attendre MEMO.
public struct ChatTurnDelivery: Sendable, Equatable {
    public let id: String
    public let tripId: String
    public let state: ChatDelivery
    public let receipt: ChatTurnReceipt?
    /// Le crédit du jour que le serveur a rendu avec un refus faute de crédit
    /// (``ChatDelivery/waitingForCredit(until:)``) : la barre passe à
    /// « épuisé » sans attendre de relire le fil. `nil` le reste du temps — un
    /// reçu porte le sien.
    public let credit: DailyCredit?

    /// Ce mot n'est pas nouveau : la file le **rejoue** à qui se met à
    /// l'écoute (``RecordingOutbox/turnDeliveries()``), pour qu'un écran
    /// ouvert après l'arrivée d'un vocal ne l'attende pas pour rien. Son état
    /// vaut toujours pour la bulle ; son crédit, lui, peut dater de l'envoi
    /// d'il y a des heures — il ne remplace jamais celui que le fil vient de
    /// lire (03/10/2026).
    public var isReplay: Bool

    public init(
        id: String,
        tripId: String,
        state: ChatDelivery,
        receipt: ChatTurnReceipt? = nil,
        credit: DailyCredit? = nil,
        isReplay: Bool = false
    ) {
        self.id = id
        self.tripId = tripId
        self.state = state
        self.receipt = receipt
        self.credit = credit
        self.isReplay = isReplay
    }

    /// Le même mot, marqué comme rejoué.
    public var replayed: ChatTurnDelivery {
        var copy = self
        copy.isReplay = true
        return copy
    }
}

/// Ce que ``ChatModel`` sait faire avec le monde extérieur, sous forme de
/// **fonctions-sources** — la préférence n° 1 de `ios/CLAUDE.md`, comme les
/// closures de `TripSettingsModel`.
///
/// Deux constructeurs, **un seul chemin de code dans le modèle** : ``remote``
/// parle au serveur par ``MemoBookAPI`` ; ``local`` rejoue le même contrat en
/// mémoire avec le moteur de règles, pour les aperçus Xcode, les tests et
/// `-previewSignedIn`. Le modèle ne sait pas lequel il tient.
public struct ChatTransport: Sendable {
    /// Le fil entier, tel que le serveur le sert.
    public var load: @Sendable () async throws -> ChatThread

    /// La suite du fil depuis un instant — le `now` de la lecture précédente.
    public var poll: @Sendable (Date) async throws -> ChatThreadUpdate

    /// Un tour de parole. Rend le reçu — les bulles écrites, l'état du tour —
    /// ou dit que le tour attend le réseau.
    public var send: @Sendable (OutgoingTurn) async throws -> ChatSendOutcome

    /// « À la main » : le texte corrigé fait autorité (`PATCH /v1/entries/:id`).
    public var editTranscript: @Sendable (_ entryId: String, _ text: String) async throws -> Entry

    /// Le fichier d'un vocal ou d'une photo, avec la session.
    public var media: @Sendable (URL) async throws -> Data

    /// Ce qui attend le réseau sur le disque **pour ce fil** — les tours que
    /// la file n'a pas encore fait partir. Le modèle les pose en bulles « en
    /// cours d'envoi » à l'ouverture : un texte dit dans le métro ne
    /// disparaît pas du fil parce qu'on a quitté l'écran et qu'on y revient
    /// (`docs/conversation.md` § 9). Vide sans file.
    public var waiting: @Sendable () async -> [OutgoingTurn]

    /// Le sort des tours partis par la file, au fil de l'eau — le vocal de
    /// l'accueil, un message d'ici qui attendait le réseau. Un flux et non une
    /// valeur observée : deux tours qui partent dans la même seconde font deux
    /// événements, et une bulle ne doit rater ni l'un ni l'autre. Commence par
    /// le dernier connu, pour l'écran ouvert après l'arrivée. Se tait sans
    /// file.
    public var deliveries: @Sendable () async -> AsyncStream<ChatTurnDelivery>

    /// Le fil à ouvrir quand ``load`` a échoué — sans réseau, ou pour un
    /// voyage créé hors ligne que le serveur n'a pas encore reçu. `nil` : il
    /// n'y en a pas, et l'échec se dit. Le modèle reçoit l'erreur pour que la
    /// décision reste ici : une panne du serveur ne se cache pas derrière un
    /// fil local.
    public var offlineThread: @Sendable (any Error) async -> ChatThread?

    /// **Le réseau est là, maintenant** (T318).
    ///
    /// Ce que le moniteur en dit à l'instant où on le demande, et non la
    /// raison pour laquelle un tour est parti dans la file : un tour qui
    /// attend pendant que le réseau va bien attend le **serveur**, et l'écran
    /// ne doit pas dire « hors ligne ». Vrai par défaut — un double qui ne
    /// s'en occupe pas n'a pas de panne de réseau à annoncer.
    public var isOnline: @Sendable () async -> Bool = { true }

    /// Oublie un tour qui attend sur le disque — « Supprimer », sous une
    /// bulle qui attend l'illimité (03/10/2026) : sans abonnement, rien ne le
    /// ferait jamais partir, et sa bulle se reposerait à chaque ouverture.
    /// `false` quand la file ne le retient pas — il n'y est pas, ou il est en
    /// train de partir. Rien sans file.
    public var discard: @Sendable (_ turnId: String) async -> Bool

    /// Garde sur le téléphone ce que le fil vient de lire — ses derniers
    /// messages arrivés —, pour le rouvrir sans réseau (08/10/2026). Rien
    /// sans cache.
    public var remember: @Sendable (ChatThread) async -> Void

    /// **Garder la transcription littérale**, ou revenir au texte rédigé
    /// (Hugo, 28/10/2026) — `PATCH /v1/entries/:id`. Ce n'est pas une
    /// correction : ça ne coûte rien.
    public var keepTranscript: @Sendable (_ entryId: String, _ keeps: Bool) async throws -> Entry

    /// **Les jours que ce récit raconte, fixés à la main** (T288) —
    /// `PATCH /v1/entries/:id`. `nil` partout revient aux dates déduites.
    /// Gratuit : ce n'est pas un texte, c'est une date.
    public var setLivedDays: @Sendable (_ entryId: String, _ from: Date?, _ to: Date?) async throws -> Entry

    /// **Le nom du lieu, écrit à la main** (T288) — même route. `nil` rend la
    /// parole au lieu que les récits de l'étape nomment.
    public var setPlaceName: @Sendable (_ entryId: String, _ name: String?) async throws -> Entry

    /// **Relancer l'analyse** d'un souvenir — `POST /v1/entries/:id/redaction`.
    /// L'IA le relit et en tire une version généralement plus complète ; le
    /// choix de garder la littérale tombe, puisqu'on redemande une rédaction.
    public var reanalyse: @Sendable (_ entryId: String) async throws -> Entry

    /// **« Supprimer »**, dans le menu d'un appui long (T270) —
    /// `DELETE /v1/entries/:id`. Le souvenir quitte le fil **et le carnet** :
    /// c'est le même geste que la croix du tiroir d'une étape, et c'est pour
    /// ça que la confirmation le dit.
    public var deleteMemory: @Sendable (_ entryId: String) async throws -> Void

    /// **« Définir comme photo principale de l'étape »** — l'étoile verte
    /// (T270), `PUT /v1/trips/:id/steps/:stepId/cover-photo`. `nil` défait le
    /// choix : l'étape reprend son élection automatique.
    public var electStepCover: @Sendable (_ stepId: String, _ entryId: String?) async throws -> Void

    /// **« Définir comme photo principale du voyage »** — l'étoile lime
    /// (T270), `PUT /v1/trips/:id/cover-photo`.
    public var electTripCover: @Sendable (_ entryId: String?) async throws -> Void

    /// **« Déplacer dans une autre étape »** (T270) —
    /// `POST /v1/trips/:id/chat/:messageId/step`. Le sujet est la bulle : des
    /// photos envoyées ensemble s'en vont ensemble. Un souvenir seulement,
    /// récit compris depuis le 19/11/2026 (`entries.pinnedStepId`).
    public var moveMessage: @Sendable (_ messageId: String, _ stepId: String) async throws -> Void

    public init(
        load: @escaping @Sendable () async throws -> ChatThread,
        poll: @escaping @Sendable (Date) async throws -> ChatThreadUpdate,
        send: @escaping @Sendable (OutgoingTurn) async throws -> ChatSendOutcome,
        editTranscript: @escaping @Sendable (String, String) async throws -> Entry,
        // Par défaut, les deux gestes de la fiche ne mènent nulle part : un
        // transport qui ne les porte pas — un aperçu, un double de test — les
        // refuse au lieu de faire croire qu'ils ont pris.
        keepTranscript: @escaping @Sendable (String, Bool) async throws -> Entry = { _, _ in
            throw APIError.server(statusCode: 0, code: nil, message: "Choix indisponible ici.")
        },
        reanalyse: @escaping @Sendable (String) async throws -> Entry = { _ in
            throw APIError.server(statusCode: 0, code: nil, message: "Analyse indisponible ici.")
        },
        setLivedDays: @escaping @Sendable (String, Date?, Date?) async throws -> Entry = { _, _, _ in
            throw APIError.server(statusCode: 0, code: nil, message: "Dates indisponibles ici.")
        },
        setPlaceName: @escaping @Sendable (String, String?) async throws -> Entry = { _, _ in
            throw APIError.server(statusCode: 0, code: nil, message: "Lieu indisponible ici.")
        },
        // Les deux gestes du menu d'un appui long ne mènent nulle part par
        // défaut, pour la même raison que les deux de la fiche : un transport
        // qui ne les porte pas les refuse, au lieu de laisser croire que la
        // bulle est partie.
        deleteMemory: @escaping @Sendable (String) async throws -> Void = { _ in
            throw APIError.server(statusCode: 0, code: nil, message: "Suppression indisponible ici.")
        },
        moveMessage: @escaping @Sendable (String, String) async throws -> Void = { _, _ in
            throw APIError.server(statusCode: 0, code: nil, message: "Déplacement indisponible ici.")
        },
        electStepCover: @escaping @Sendable (String, String?) async throws -> Void = { _, _ in
            throw APIError.server(statusCode: 0, code: nil, message: "Choix indisponible ici.")
        },
        electTripCover: @escaping @Sendable (String?) async throws -> Void = { _ in
            throw APIError.server(statusCode: 0, code: nil, message: "Choix indisponible ici.")
        },
        media: @escaping @Sendable (URL) async throws -> Data,
        waiting: @escaping @Sendable () async -> [OutgoingTurn] = { [] },
        deliveries: @escaping @Sendable () async -> AsyncStream<ChatTurnDelivery> = { AsyncStream { $0.finish() } },
        offlineThread: @escaping @Sendable (any Error) async -> ChatThread? = { _ in nil },
        discard: @escaping @Sendable (String) async -> Bool = { _ in false },
        remember: @escaping @Sendable (ChatThread) async -> Void = { _ in }
    ) {
        self.load = load
        self.poll = poll
        self.send = send
        self.editTranscript = editTranscript
        self.media = media
        self.waiting = waiting
        self.deliveries = deliveries
        self.offlineThread = offlineThread
        self.discard = discard
        self.remember = remember
        self.keepTranscript = keepTranscript
        self.reanalyse = reanalyse
        self.setLivedDays = setLivedDays
        self.setPlaceName = setPlaceName
        self.deleteMemory = deleteMemory
        self.moveMessage = moveMessage
        self.electStepCover = electStepCover
        self.electTripCover = electTripCover
    }

    // MARK: - Le vrai serveur

    /// Le transport de l'app, **sans la file** : chaque envoi part tout de
    /// suite, et rien n'attend. `AppDependencies` le construit, puis pose la
    /// file par-dessus `send`, `waiting` et `deliveries` (``RecordingOutbox``)
    /// — hors ligne, un tour attend au lieu d'échouer.
    public static func remote(api: any MemoBookAPI, tripId: String) -> ChatTransport {
        ChatTransport(
            load: { try await api.chatThread(tripId: tripId) },
            poll: { since in try await api.chatUpdates(tripId: tripId, since: since) },
            send: { turn in .received(try await Self.sendNow(turn, to: tripId, api: api)) },
            editTranscript: { entryId, text in
                try await api.updateEntry(id: entryId, edit: EntryEdit.text(text))
            },
            keepTranscript: { entryId, keeps in
                try await api.updateEntry(id: entryId, edit: EntryEdit.keepsTranscript(keeps))
            },
            reanalyse: { entryId in try await api.retryRedaction(entryId: entryId) },
            // Les jours et le lieu fixés à la main (T288). Le serveur les
            // écrit à côté de ce que la rédaction avait compris, puis remonte
            // la correction sur l'étape — c'est elle que la fiche affiche.
            setLivedDays: { entryId, from, to in
                try await api.updateEntry(
                    id: entryId,
                    // **Le jour lu à l'écran**, et non l'instant qu'il
                    // représente (``CalendarDay``) : le 14 touché à Paris ne
                    // doit pas partir comme le 13.
                    edit: EntryEdit.livedDays(
                        from: from.map { CalendarDay($0).iso },
                        to: to.map { CalendarDay($0).iso }
                    )
                )
            },
            setPlaceName: { entryId, name in
                try await api.updateEntry(id: entryId, edit: EntryEdit.place(name))
            },
            deleteMemory: { entryId in try await api.deleteEntry(id: entryId) },
            moveMessage: { messageId, stepId in
                try await api.moveChatMessage(tripId: tripId, messageId: messageId, toStepId: stepId)
            },
            electStepCover: { stepId, entryId in
                try await api.setStepCoverPhoto(tripId: tripId, stepId: stepId, entryId: entryId)
            },
            electTripCover: { entryId in
                try await api.setTripCoverPhoto(tripId: tripId, entryId: entryId)
            },
            media: { url in
                // `/v1/entries/<id>/media` pour un souvenir,
                // `/v1/chat-messages/<id>/media` pour un vocal du contexte du
                // voyage, qui n'en est pas un. L'identifiant est l'avant-dernier
                // segment, la ressource celui d'avant. Une URL d'une autre forme
                // ne se télécharge pas ici.
                let parts = url.pathComponents
                guard parts.count >= 3, parts.last == "media" else {
                    throw APIError.server(statusCode: 0, code: nil, message: "Média inconnu.")
                }
                let id = parts[parts.count - 2]
                switch parts[parts.count - 3] {
                case "entries": return try await api.entryMedia(id: id)
                case "chat-messages": return try await api.chatMessageMedia(id: id)
                default: throw APIError.server(statusCode: 0, code: nil, message: "Média inconnu.")
                }
            }
        )
    }

    /// L'envoi d'un tour au serveur, tel quel — ce que la file appelle quand
    /// le réseau est là.
    public static func sendNow(
        _ turn: OutgoingTurn,
        to tripId: String,
        api: any MemoBookAPI
    ) async throws -> ChatTurnReceipt {
        switch payload(of: turn) {
        case .text(let text): try await api.sendChatText(tripId: tripId, turn: text)
        case .voice(let voice): try await api.sendChatVoice(tripId: tripId, turn: voice)
        case .photos(let photos): try await api.sendChatPhotos(tripId: tripId, turn: photos)
        }
    }

    /// Le tour tel que la route le reçoit : **un seul endroit** l'écrit, que
    /// l'app l'envoie elle-même ou qu'iOS s'en charge (T328).
    static func payload(of turn: OutgoingTurn) -> ChatTurnPayload {
        switch turn.body {
        case .text(let text, let suggestionId, let entryId):
            .text(
                ChatTextTurn(
                    id: turn.id,
                    text: text,
                    stepId: turn.stepId,
                    suggestionId: suggestionId,
                    entryId: entryId,
                    reactionTo: turn.reactionTo,
                    postedAt: turn.postedAt
                )
            )
        case .voice(let audio):
            .voice(
                ChatVoiceTurn(
                    id: turn.id,
                    data: audio.data,
                    filename: audio.filename,
                    mimeType: audio.mimeType,
                    capturedAt: audio.capturedAt,
                    durationSeconds: audio.durationSeconds,
                    levels: audio.levels,
                    placeLabel: audio.placeLabel,
                    stepId: turn.stepId,
                    postedAt: turn.postedAt
                )
            )
        case .photos(let photos, let capturedAt):
            .photos(
                ChatPhotosTurn(
                    id: turn.id,
                    photos: photos,
                    capturedAt: capturedAt,
                    stepId: turn.stepId,
                    postedAt: turn.postedAt
                )
            )
        }
    }

    // MARK: - Le moteur local

    /// Le même contrat, sans serveur : le jeu d'essai du voyage et
    /// ``LocalMemoResponder`` derrière un fil en mémoire. Aperçus, tests,
    /// `-previewSignedIn`.
    public static func local(tripId: String, box: PreviewChatBox = PreviewChatBox()) -> ChatTransport {
        ChatTransport(
            load: { await box.read(tripId: tripId) },
            poll: { since in await box.updates(tripId: tripId, since: since) },
            send: { turn in
                let message: ChatMessage
                switch turn.body {
                case .text(let text, let suggestionId, let entryId):
                    if suggestionId == "accept", let entryId { _ = await box.validate(entryId: entryId) }
                    message = ChatMessage(
                        id: turn.id,
                        author: .traveller,
                        body: .text(text),
                        sentAt: .now,
                        stepId: turn.stepId,
                        disposition: suggestionId == nil ? .memory : .command
                    )
                case .voice(let audio):
                    message = ChatMessage(
                        id: turn.id,
                        author: .traveller,
                        body: .voice(VoiceNote(id: turn.id, duration: audio.durationSeconds, levels: audio.levels)),
                        sentAt: audio.capturedAt,
                        stepId: turn.stepId,
                        disposition: .memory
                    )
                case .photos(let photos, let capturedAt):
                    message = ChatMessage(
                        id: turn.id,
                        author: .traveller,
                        body: .photos(photos.indices.map { PhotoAttachment(id: "\(turn.id)-\($0)") }),
                        sentAt: capturedAt,
                        stepId: turn.stepId,
                        disposition: .memory
                    )
                }
                return .received(
                    await box.send(tripId: tripId, message: message, reactionTo: turn.reactionTo)
                )
            },
            editTranscript: { entryId, text in
                await box.edit(entryId: entryId, text: text)
                return Entry(
                    id: entryId,
                    memoId: tripId,
                    kind: .audio,
                    status: .ready,
                    redactionStatus: .ready,
                    editedText: text,
                    editedAt: .now,
                    capturedAt: .now,
                    createdAt: .now
                )
            },
            media: { _ in
                throw APIError.server(statusCode: 404, code: "not_found", message: "Média introuvable.")
            }
        )
    }
}

extension ChatTransport {
    /// Un transport qui échoue à tout — l'aperçu de l'état d'erreur, et les
    /// tests qui vérifient qu'un échec garde le message.
    public static func failing(_ error: any Error & Sendable) -> ChatTransport {
        ChatTransport(
            load: { throw error },
            poll: { _ in throw error },
            send: { _ in throw error },
            editTranscript: { _, _ in throw error },
            media: { _ in throw error }
        )
    }
}
