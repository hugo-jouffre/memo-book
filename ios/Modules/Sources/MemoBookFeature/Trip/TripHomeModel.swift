import Foundation
import MemoBookCore
import MemoBookNetworking
import Observation

/// Ce que l'accueil d'un voyage sait faire : charger son contenu, et filtrer
/// ses étapes.
///
/// Même construction que ``HomeModel`` et ``ProfileModel`` : le modèle ne
/// connaît pas l'API, il reçoit **une source**. L'app y branche
/// `api.tripDetail(id:)` (voir ``AppDependencies/tripModel(id:)``), les aperçus
/// n'en fournissent aucune et montrent les quatre états sur le jeu d'essai.
@MainActor
@Observable
public final class TripHomeModel {
    public private(set) var detail: TripDetail?
    public private(set) var errorMessage: String?

    // Les deux filtres. `nil` veut dire « tous » : c'est l'état d'ouverture de
    // l'écran, et celui vers lequel « Tout afficher » ramène. Il y en a eu un
    // troisième, sur une étape — retiré, voir ``TripStepsSection`` (T30).
    public var country: String?
    public var transport: TripTransport?

    private let tripId: String
    private let source: (String) async throws -> TripDetail

    /// Ce qu'on avait sur le disque — voir ``ContentCache``. `nil` en aperçu.
    private let cached: CachedValue<TripDetail>?

    /// Ce que la carte de l'accueil sait du voyage — titre, dates, photo —,
    /// pour l'ouvrir hors ligne quand il n'a **jamais** été ouvert ici (D11,
    /// Hugo, 19/10/2026). `nil` en aperçu.
    private let homeCard: CachedValue<Trip>?

    /// Ce que le dernier chargement a appris. C'est lui que la vue anime —
    /// voir ``SwiftUI/View/brandRefreshFlash(_:)``.
    public private(set) var freshness: ContentFreshness = .unknown

    /// « Valider cette étape ». `nil` en aperçu, où le geste reste possible
    /// mais ne parle à aucun serveur.
    private let validateStepRemotely: ((String, String) async throws -> TripDetail)?

    /// « Séparer ces récits » — voir ``separateStories(of:)``. `nil` en aperçu.
    private let separateStepRemotely: ((String, String) async throws -> TripDetail)?
    private var pendingValidation: Task<Void, Never>?

    /// Un mot qui s'efface tout seul, après une validation réussie — même
    /// motif que `TripSettingsModel.confirm(_:)`.
    public private(set) var confirmation: String?

    /// Efface un souvenir — `DELETE /v1/entries/:id` (T235). `nil` en aperçu :
    /// la croix ne paraît pas.
    private let deleteEntry: ((String) async throws -> Void)?

    /// L'étape dont on efface les souvenirs, le temps des requêtes.
    public private(set) var deletingStepId: String?

    /// Ce que le serveur a répondu si l'effacement a échoué — lu dans la
    /// feuille de confirmation.
    public private(set) var stepDeletionError: String?

    public init(
        tripId: String,
        source: @escaping (String) async throws -> TripDetail = { .fixture(id: $0) },
        cached: CachedValue<TripDetail>? = nil,
        homeCard: CachedValue<Trip>? = nil,
        validateStep: ((String, String) async throws -> TripDetail)? = nil,
        separateStep: ((String, String) async throws -> TripDetail)? = nil,
        deleteEntry: ((String) async throws -> Void)? = nil
    ) {
        self.tripId = tripId
        self.source = source
        self.cached = cached
        self.homeCard = homeCard
        self.validateStepRemotely = validateStep
        self.separateStepRemotely = separateStep
        self.deleteEntry = deleteEntry
    }

    /// `true` tant qu'on n'a rien à montrer. L'écran ne dessine alors rien
    /// plutôt qu'un demi-voyage.
    public var isLoading: Bool { detail == nil && errorMessage == nil }

    public func load() async {
        // Ce qu'on avait, tout de suite, et seulement au premier chargement :
        // un « tirer pour rafraîchir » ne doit pas repasser par une copie.
        if detail == nil, let stored = await cached?() {
            detail = stored
            freshness = .restored
        }

        do {
            let loaded = try await source(tripId)
            freshness = contentFreshness(of: loaded, replacing: detail)
            detail = loaded
            errorMessage = nil
        } catch {
            // Un échec **ne vide pas** ce qui vient du disque : on garde la
            // page et on pose le bandeau. C'est la même règle que l'accueil
            // hors ligne.
            errorMessage = error.localizedDescription

            // Rien sur le disque, et pas de réseau : un voyage rejoint
            // ailleurs, ou une installation neuve. L'écran s'ouvrait sur un
            // squelette et son bandeau, sans chemin vers la conversation — qui,
            // elle, s'ouvre hors ligne. On le dessine d'après la carte de
            // l'accueil, sans étapes, **sous** le bandeau : la page ne prétend
            // pas être à jour (D11). Une réponse du serveur — un 404, un 500 —
            // n'est pas une panne : elle garde son écran d'erreur.
            if detail == nil, (error as? APIError)?.isTransport == true, let card = await homeCard?() {
                detail = TripDetail(trip: card)
                freshness = .restored
            }
        }
    }

    // MARK: - Filtres

    /// Les étapes qui restent une fois les filtres posés, **de la plus
    /// récente à la plus ancienne** (T293).
    ///
    /// Les deux filtres se combinent : choisir un pays **et** un transport ne
    /// garde que ce qui satisfait les deux. C'est ce qu'on attend d'une barre
    /// de filtres, et ça évite d'avoir à expliquer une règle de priorité.
    ///
    /// ⚠️ **L'ordre se calcule, il ne s'hérite pas.** Le serveur sert ses
    /// étapes dans l'ordre du voyage, du premier jour au dernier ; renverser
    /// cette liste marcherait tant que personne ne change l'ordre de la route.
    /// On trie donc sur ``TripStep/number``, le rang de l'étape dans le
    /// voyage, qui est la donnée qui porte vraiment la chronologie.
    ///
    /// Le tri vit ici et non dans la vue : un `body` ne trie pas, sans quoi il
    /// trierait à chaque image d'animation (`ios/CLAUDE.md`).
    public var visibleSteps: [TripStep] {
        guard let steps = detail?.steps else { return [] }

        return steps
            .filter { step in
                if let country, step.destination?.name != country { return false }
                if let transport, step.transport != transport { return false }
                return true
            }
            .sorted { $0.number > $1.number }
    }

    public var hasActiveFilter: Bool {
        country != nil || transport != nil
    }

    public func clearFilters() {
        country = nil
        transport = nil
    }

    // MARK: - Valider une étape

    /// « Valider cette étape » : confirme l'étape et déclenche en fond une
    /// nouvelle génération du carnet — l'écran n'a rien d'autre à faire que le
    /// dire.
    ///
    /// **L'écran a déjà bougé** quand la requête part : une coche qui attend un
    /// aller-retour réseau pour apparaître se lit comme cassée. Un échec revient
    /// à l'état du serveur (`load()`), pas seulement à celui d'avant — une
    /// deuxième validation pourrait avoir eu lieu entre-temps.
    public func validateStep(_ step: TripStep) {
        guard let validateStepRemotely, step.validatedAt == nil, let current = detail else { return }
        guard current.steps.contains(where: { $0.id == step.id }) else { return }

        detail = TripDetail(
            trip: current.trip,
            prompt: current.prompt,
            steps: current.steps.map { $0.id == step.id ? $0.validated() : $0 }
        )

        pendingValidation?.cancel()
        pendingValidation = Task {
            do {
                let updated = try await validateStepRemotely(tripId, step.id)
                guard !Task.isCancelled else { return }
                detail = updated
                errorMessage = nil
                confirm("Étape validée. Ton carnet va se mettre à jour.")
            } catch {
                guard !Task.isCancelled else { return }
                errorMessage = error.localizedDescription
                await load()
            }
        }
    }

    // MARK: - Séparer les récits d'une étape

    /// **« Séparer ces récits »** : une étape qui en réunit plusieurs redevient
    /// une étape par récit (Hugo, 28/10/2026).
    ///
    /// La rédaction réunit ce qui se prolonge — « et sinon, le soir, on est
    /// retournés au même bar ». Elle se trompe parfois, et c'est le voyageur
    /// qui a raison : son geste est retenu, et une rédaction qui repasse ne
    /// les réunira plus.
    ///
    /// L'écran n'anticipe pas, contrairement à la validation : séparer
    /// renumérote les étapes suivantes, et deviner ce découpage côté app
    /// reviendrait à réécrire la règle du serveur. On attend donc sa réponse,
    /// qui est le voyage entier.
    public func separateStories(of step: TripStep) {
        guard let separateStepRemotely, step.groupsSeveralStories else { return }
        guard separatingStepId == nil else { return }

        separatingStepId = step.id
        Task { [weak self] in
            guard let self else { return }
            defer { separatingStepId = nil }
            do {
                detail = try await separateStepRemotely(tripId, step.id)
                errorMessage = nil
                confirm("Récits séparés.")
            } catch {
                // **Le bandeau après la relecture, et pas avant** : `load()`
                // efface `errorMessage` quand il réussit, et l'erreur posée
                // d'abord disparaissait aussitôt — le refus ne se voyait nulle
                // part. On relit donc le voyage, puis on dit ce qui s'est
                // passé.
                await load()
                errorMessage = error.localizedDescription
            }
        }
    }

    /// L'étape dont on sépare les récits, le temps de l'aller-retour.
    public private(set) var separatingStepId: String?

    /// Le geste s'offre : le serveur dit que l'étape réunit plusieurs récits,
    /// et l'app sait les séparer.
    public func canSeparateStories(of step: TripStep) -> Bool {
        separateStepRemotely != nil && step.groupsSeveralStories
    }

    // MARK: - Supprimer les souvenirs d'une étape

    /// La croix s'offre sur cette étape : l'app sait l'effacer, et le serveur
    /// a dit quels souvenirs elle porte (``TripStep/entryIds``).
    public func canDeleteMemories(of step: TripStep) -> Bool {
        deleteEntry != nil && step.hasDeletableMemories
    }

    /// Efface **tous** les souvenirs d'une étape — une étape est un lieu, elle
    /// en porte souvent plusieurs : un vocal, un texte, des photos (T235).
    ///
    /// Un à un, parce que c'est la route qui existe ; un souvenir déjà parti
    /// (un co-voyageur l'a effacé entre-temps) n'est pas un échec — la
    /// fonction branchée par l'app avale ce 404. Au premier vrai refus, on
    /// s'arrête et on relit le voyage : ce qui est parti est parti, la feuille
    /// dit le reste.
    ///
    /// - Returns: `true` quand tout est effacé — la feuille se referme.
    public func deleteMemories(of step: TripStep) async -> Bool {
        guard let deleteEntry, let ids = step.entryIds, !ids.isEmpty, deletingStepId == nil else { return false }
        deletingStepId = step.id
        stepDeletionError = nil
        defer { deletingStepId = nil }

        do {
            for id in ids { try await deleteEntry(id) }
        } catch {
            stepDeletionError = error.localizedDescription
            await load()
            return false
        }

        // L'étape quitte l'écran tout de suite ; la relecture dit ce que le
        // serveur en a fait — une étape sans souvenir disparaît du voyage.
        if let current = detail {
            detail = TripDetail(
                trip: current.trip,
                prompt: current.prompt,
                steps: current.steps.filter { $0.id != step.id }
            )
        }
        confirm(DeleteStepCopy.done(count: ids.count))
        await load()
        return true
    }

    /// Oublie l'erreur d'un effacement, quand la feuille se referme.
    public func dismissStepDeletionError() {
        stepDeletionError = nil
    }

    /// Un mot qui s'efface tout seul, quatre secondes après une validation —
    /// même motif que `TripSettingsModel.confirm(_:)`.
    private func confirm(_ message: String) {
        confirmation = message
        Task {
            try? await Task.sleep(for: .seconds(4))
            guard confirmation == message else { return }
            confirmation = nil
        }
    }
}

/// Ce que l'accueil d'un voyage peut demander à l'app de faire.
///
/// L'écran ne navigue pas lui-même : il annonce une intention, et `RootView`
/// décide où elle mène. Même contrat que ``HomeIntent`` — c'est sa deuxième
/// occurrence, et le motif se tient donc désormais sur deux écrans.
public enum TripIntent: Sendable, Hashable {
    /// Raconter la suite du voyage. C'est le CTA « Continuer à enregistrer »,
    /// et il ouvre la conversation avec MEMO.
    case tellMore(tripId: String)

    /// Ouvrir une étape. Elle ouvre la **même** conversation, mais posée sur
    /// cette étape-là : c'est ce qui permet à MEMO de savoir de quelle journée
    /// on parle sans avoir à le demander.
    case openStep(tripId: String, stepId: String)

    /// Le « + » de la file des collaborateurs, sur la photo : inviter
    /// quelqu'un. Il ouvre les réglages du voyage **sur la feuille des
    /// co-voyageurs** — c'est là que vivent l'invitation, la liste et le lien,
    /// et un second écran d'invitation aurait dit la même chose (Clara,
    /// 17/09/2026 : le « + » n'était pas cliquable).
    case inviteCompanions(tripId: String)

    /// « Besoin d'aide ? » depuis le paywall qu'ouvre un micro verrouillé :
    /// le support, la même destination que depuis l'accueil et le profil.
    case openHelp

    /// La roue crantée de l'en-tête : les réglages du voyage.
    ///
    /// Elle est posée au **même endroit** que sur la conversation, et elle mène
    /// au même écran : les réglages appartiennent au voyage, pas à l'écran
    /// depuis lequel on les ouvre.
    case openSettings(tripId: String)

    /// L'imprimante de l'en-tête : l'aperçu du carnet.
    ///
    /// Elle ouvre l'**aperçu** et non un tunnel de commande, pour la même
    /// raison que celle des cartes de l'accueil : on ne commande pas un carnet
    /// qu'on n'a pas vu. « Commander ce carnet » attend en bas de l'aperçu.
    case openBookPreview(tripId: String)
}
