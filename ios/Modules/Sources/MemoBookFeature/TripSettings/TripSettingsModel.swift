import Foundation
import MemoBookCore
import MemoBookNetworking
import Observation

/// Ce que l'écran des paramètres d'un voyage sait faire : les charger, et
/// enregistrer ce qu'on y change.
///
/// Même construction que ``ProfileModel`` : le modèle ne connaît pas l'API, il
/// reçoit **deux fonctions** — une qui lit, une qui écrit. L'app leur branche
/// `GET` et `PATCH /v1/trips/:id/settings` ; les aperçus n'en fournissent aucune
/// et travaillent alors en mémoire, sans serveur.
///
/// **Un réglage modifié part au serveur dès qu'il est touché**, un par un. Pas
/// de bouton « Enregistrer » : c'est le contrat des lignes des Réglages, ici
/// comme dans le profil. Et un seul réglage à la fois dans la requête
/// (``TripSettingsEdit``), pour ne pas écraser ce qu'un co-voyageur aurait
/// changé entre-temps.
@MainActor
@Observable
public final class TripSettingsModel {
    public private(set) var settings: TripSettings?
    public private(set) var errorMessage: String?

    /// Ce qu'on peut **faire** de l'erreur, sous sa phrase — voir
    /// `APIError.recoveryAdvice`. « Erreur interne du serveur » seul laissait
    /// chercher ce qu'on avait mal fait (Hugo, 15/09/2026).
    public private(set) var errorAdvice: String?

    private let tripId: String
    private let source: (String) async throws -> TripSettings
    private let persist: ((String, TripSettingsEdit) async throws -> TripSettings)?

    /// `POST /v1/trips/:id/redaction/rewrite` — « Tout faire reprendre »
    /// (T292). Absent en aperçu : le bouton ne fait alors rien, comme les
    /// autres actions de réseau.
    private let rewriteRedactionCall: ((String) async throws -> TripSettings)?

    /// Ce qu'on avait sur le disque — voir ``ContentCache``. `nil` en aperçu.
    private let cached: CachedValue<TripSettings>?

    /// Ce que le dernier chargement a appris. C'est lui que la vue anime —
    /// voir ``SwiftUI/View/brandRefreshFlash(_:)``.
    public private(set) var freshness: ContentFreshness = .unknown

    /// Supprimer le voyage — **le propriétaire seul**, et le serveur le
    /// vérifie. `nil` en aperçu : on ne supprime pas un voyage depuis une
    /// maquette.
    private let remove: ((String) async throws -> Void)?

    /// Supprimer la conversation — le propriétaire seul, comme le voyage : le
    /// serveur refuse un co-voyageur (`docs/conversation.md` § 7), et l'écran
    /// pâlit le lien pour le dire avant. `nil` en aperçu, où la feuille se joue
    /// quand même.
    private let clearConversation: ((String) async throws -> Void)?

    /// `true` pendant la suppression. L'écran verrouille alors la feuille : la
    /// demande est définitive, elle ne doit pas partir deux fois.
    public private(set) var isDeleting = false

    /// `true` pendant la suppression de la conversation. Même verrou que pour
    /// le voyage : la feuille ne repart pas deux fois.
    public private(set) var isClearingConversation = false

    /// L'envoi en cours. Le garder permet d'annuler celui d'avant quand deux
    /// bascules s'enchaînent : c'est la dernière qui compte, et la réponse
    /// d'une requête dépassée réécrirait l'écran avec une valeur périmée.
    private var pendingSave: Task<Void, Never>?

    /// Retirer un co-voyageur, et renvoyer son lien d'invitation. Deux gestes
    /// que le `PATCH` des réglages ne sait pas porter : ils touchent
    /// `memo_members`, pas `memos`.
    private let removeCompanion: ((String, String) async throws -> TripSettings)?
    private let resendInvitation: ((String, String) async throws -> Void)?

    /// Ce qu'on vient de faire, et qu'il faut dire. Un mot sous la liste de la
    /// feuille — « Invitation renvoyée » —, pas une alerte : l'action a réussi,
    /// il n'y a rien à confirmer.
    public private(set) var confirmation: String?

    /// La ligne dont la correction sur place vient d'être enregistrée — la
    /// coche verte du crayon, le temps qu'on la voie. Voir ``SavedField``.
    public private(set) var justSaved: SavedField?

    /// Les lignes qui se corrigent sur place, sans feuille. Une seule pour
    /// l'instant ; le type est là pour que la coche ne soit jamais un booléen
    /// anonyme.
    public enum SavedField: Sendable, Hashable {
        case name
    }

    /// Les thèmes de voyage, dans l'ordre du serveur — « Autre » en dernier.
    ///
    /// **La même source qu'à la création du voyage**, et c'est la note du nœud
    /// qui l'exige : « les thèmes doivent venir de la même base de données que
    /// lors de la création ». Un second jeu ici ferait dériver `memos.theme`,
    /// que l'agent de rédaction lit tel quel.
    public private(set) var themes: [TripTheme] = []

    private let readThemes: @Sendable () async throws -> [TripTheme]

    /// Les tours **envoyés** à ce voyage que le serveur n'a pas encore reçus —
    /// ce que la file garde, hors ligne surtout. `nil` en aperçu.
    private let waitingTurns: (() async -> [OutgoingTurn])?

    /// Ce que ces tours coûteront au crédit d'aujourd'hui — relu après chaque
    /// lecture des réglages, jamais mêlé au crédit servi. Voir ``dailyCredit``.
    private var unreceivedCostMs = 0

    public init(
        tripId: String,
        source: @escaping (String) async throws -> TripSettings = { _ in .fixture },
        persist: ((String, TripSettingsEdit) async throws -> TripSettings)? = nil,
        rewriteRedaction: ((String) async throws -> TripSettings)? = nil,
        removeCompanion: ((String, String) async throws -> TripSettings)? = nil,
        resendInvitation: ((String, String) async throws -> Void)? = nil,
        delete: ((String) async throws -> Void)? = nil,
        clearConversation: ((String) async throws -> Void)? = nil,
        cached: CachedValue<TripSettings>? = nil,
        themes: @escaping @Sendable () async throws -> [TripTheme] = { TripTheme.fixtures },
        waitingTurns: (() async -> [OutgoingTurn])? = nil
    ) {
        self.cached = cached
        self.tripId = tripId
        self.source = source
        self.persist = persist
        self.rewriteRedactionCall = rewriteRedaction
        self.removeCompanion = removeCompanion
        self.resendInvitation = resendInvitation
        self.remove = delete
        self.clearConversation = clearConversation
        self.readThemes = themes
        self.waitingTurns = waitingTurns
    }

    // MARK: - Le crédit du jour

    /// Où en est le voyage aujourd'hui, et si celui qui lit raconte sans
    /// limite. `nil` quand le serveur ne le sert pas encore : la ligne
    /// disparaît alors, plutôt que d'annoncer un reste inventé.
    ///
    /// **Il ne se rafraîchit qu'avec les réglages** : une seule source, le
    /// `GET`. Après un abonnement, la vue appelle ``load()`` pour relire
    /// `isUnlimited` — le serveur seul sait que l'achat est passé.
    ///
    /// **Passé minuit, le crédit d'hier se recharge** (03/10/2026) —
    /// `DailyCredit.refreshed(now:)`, la règle de la conversation et de
    /// l'accueil. Les réglages s'ouvrent sur le cache : la ligne et la feuille
    /// y lisaient « Plus rien pour aujourd’hui » le lendemain d'un crédit
    /// épuisé, tant que le serveur n'avait pas répondu.
    ///
    /// **Seul l'envoyé compte** (Hugo, 06/10/2026 : « il ne faut pas que
    /// lorsqu'on va dans paramètres du voyage > crédits du jour ces derniers
    /// soient marqués comme consommés »). Le crédit servi ne contient que ce
    /// que le serveur a reçu ; on en retire ce qui a été **envoyé** et attend
    /// encore dans la file (``unreceivedCostMs``) — la règle de la
    /// conversation et de l'accueil, pour que les trois écrans disent le même
    /// reste. Un vocal en cours, **ou en pause**, n'est envoyé nulle part :
    /// il ne compte ici pour rien, et ne comptera qu'à son « Envoyer ».
    public var dailyCredit: DailyCredit? {
        settings?.dailyCredit?.refreshed(now: .now).consuming(unreceivedCostMs)
    }

    #if DEBUG
        /// Les états du crédit que le panneau de bac à sable rejoue.
        public enum DailyCreditDebugState: CaseIterable, Sendable {
            /// Rien raconté aujourd'hui : 2 minutes devant soi.
            case fresh
            /// Trente secondes : le seuil où la barre d'enregistrement prévient.
            case lastSeconds
            /// Plus rien : la ligne passe au rouge, la feuille dit « reviens
            /// demain ».
            case exhausted
            /// Abonné : « Illimité », sans jauge ni bouton.
            case unlimited
        }

        /// Rejoue un état du crédit du jour, **sans rien envoyer**.
        ///
        /// Le jeu d'essai n'en montre qu'un (un voyage entamé). Les trois
        /// autres sont ceux dont le dessin n'existe nulle part ailleurs : la
        /// jauge pleine, la jauge rouge, et la ligne d'un abonné. Si le serveur
        /// n'a pas servi de crédit, on part du barème du catalogue. Absent de
        /// l'app livrée.
        public func debugPlayDailyCredit(_ state: DailyCreditDebugState) {
            guard var current = settings else { return }
            var credit = current.dailyCredit ?? DailyCredit()
            credit.isUnlimited = state == .unlimited
            switch state {
            case .fresh, .unlimited: credit.usedMs = 0
            case .lastSeconds: credit.usedMs = max(0, credit.limitMs - credit.warningRemainingMs)
            case .exhausted: credit.usedMs = credit.limitMs
            }
            current.dailyCredit = credit
            settings = current
        }

        /// Ajoute un co-voyageur **à l'écran seulement**, pour voir la feuille
        /// se remplir et son tiroir se glisser.
        ///
        /// Le jeu d'essai en compte deux, et il faut un compte de plus pour en
        /// inviter un vrai : sans ça, le retrait et l'invitation relancée ne se
        /// vérifient qu'à deux, et jamais sur une invitation en attente.
        /// Retirer celui-ci passe par le même chemin que les autres — la
        /// réponse du serveur remettra la liste d'aplomb.
        func debugAddCompanion() {
            guard var current = settings else { return }
            let index = current.companions.count
            current.companions.append(
                Companion(
                    id: "debug-companion-\(index)-\(UUID().uuidString.prefix(4))",
                    name: Self.debugCompanionNames[index % Self.debugCompanionNames.count],
                    role: "Co-voyageur",
                    // Un sur deux n'a pas encore accepté : c'est l'état qui
                    // porte « Relancer l'invitation ».
                    isPending: index.isMultiple(of: 2)
                )
            )
            settings = current
        }

        private static let debugCompanionNames = [
            "Camille Roux", "Sacha Blin", "Inès Fabre", "Naïm Bacri", "Lou Vidal",
        ]
    #endif

    /// Les thèmes, chargés à l'ouverture de leur feuille et pas avant : c'est
    /// un appel de plus, et la plupart des visites de cet écran ne changent pas
    /// de thème. Un échec laisse la rangée vide et le champ libre ouvert — on
    /// peut toujours écrire son thème à la main.
    public func loadThemes() async {
        guard themes.isEmpty else { return }
        themes = (try? await readThemes()) ?? []
    }

    /// `true` tant qu'on n'a pas de valeurs. L'écran se dessine quand même :
    /// ses intitulés, ses groupes et ses lignes appartiennent à l'app, pas au
    /// serveur. Seules les valeurs portent une barre d'attente — voir
    /// ``BrandSkeleton``.
    public var isLoading: Bool { settings == nil && errorMessage == nil }

    public func load() async {
        // Trente valeurs pour un écran qu'on ouvre pour en changer une : c'est
        // celui qui gagne le plus à s'ouvrir sur ce qu'on avait.
        if settings == nil, let stored = await cached?() {
            settings = stored
            freshness = .restored
        }

        do {
            let loaded = try await source(tripId)
            freshness = contentFreshness(of: loaded, replacing: settings)
            settings = loaded
            clearError()
        } catch {
            report(error)
        }
        await countWaitingTurns()
    }

    /// Relit ce que la file garde pour ce voyage, et ce que ça coûtera au
    /// crédit d'aujourd'hui. Ce qui attend l'illimité ou la recharge de
    /// minuit prendra un autre crédit que celui-ci — même filtre que
    /// l'accueil (``OutgoingTurn/isOnHold``).
    private func countWaitingTurns(now: Date = .now) async {
        guard let waitingTurns,
              let credit = settings?.dailyCredit?.refreshed(now: now),
              !credit.isUnlimited
        else {
            unreceivedCostMs = 0
            return
        }
        let waiting = await waitingTurns().filter { !$0.waitingForUnlimited && !$0.isWaitingForCredit(at: now) }
        unreceivedCostMs = waiting.reduce(0) { $0 + $1.creditCost(in: credit) }
    }

    // MARK: - Supprimer le voyage

    /// Supprime le voyage et tout ce qui est à lui. Renvoie `true` quand c'est
    /// fait — c'est le signal qui ramène l'app à l'accueil.
    ///
    /// L'écran a déjà demandé confirmation : ce n'est pas au modèle de la
    /// redemander, et il n'y a rien à annuler après. Un refus du serveur — un
    /// co-voyageur qui essaie, le propriétaire seul y a droit — reste à
    /// l'écran, dans la feuille.
    public func delete() async -> Bool {
        guard let remove else { return false }

        isDeleting = true
        defer { isDeleting = false }

        do {
            try await remove(tripId)
            clearError()
            return true
        } catch {
            report(error)
            return false
        }
    }

    // MARK: - Supprimer la conversation

    /// Efface le fil de la conversation — les messages, pas le mot d'accueil
    /// de MEMO, qui est là pour quiconque n'a rien dit encore. Renvoie `true`
    /// quand c'est fait : la feuille se ferme, et on reste sur les réglages.
    ///
    /// L'écran a déjà demandé confirmation, comme pour le voyage. Sans
    /// fonction — en aperçu —, la feuille se ferme comme si c'était fait.
    public func clearConversation() async -> Bool {
        guard let clearConversation else { return true }

        isClearingConversation = true
        defer { isClearingConversation = false }

        do {
            try await clearConversation(tripId)
            clearError()
            return true
        } catch {
            report(error)
            return false
        }
    }

    /// Pose l'erreur **et son conseil** : la phrase dit ce qui s'est passé, le
    /// conseil ce qu'on peut faire.
    private func report(_ error: any Error) {
        errorMessage = error.localizedDescription
        errorAdvice = (error as? APIError)?.recoveryAdvice
    }

    private func clearError() {
        errorMessage = nil
        errorAdvice = nil
    }

    // MARK: - Ce qu'on change depuis l'écran
    //
    // Des méthodes plutôt qu'un `settings` ouvert en écriture : une vue ne doit
    // pas pouvoir poser une valeur sans qu'elle partie au serveur.

    /// Le nom du voyage, corrigé sur place depuis la première ligne de
    /// l'écran — comme le téléphone sur le profil : le clavier s'ouvre sur la
    /// ligne, et sortir du champ enregistre (Hugo, 18/09/2026).
    ///
    /// Un nom vide n'est pas un nom : on ne l'envoie pas, et la ligne reprend
    /// celui qu'elle avait — elle relit le modèle en sortant du champ.
    public func setName(_ name: String) {
        let trimmed = name.trimmingCharacters(in: .whitespacesAndNewlines)
        guard var current = settings, !trimmed.isEmpty, trimmed != current.name else { return }
        current.name = trimmed
        settings = current
        save(.name(trimmed), confirming: .name)
    }

    public func setNotifications(_ isOn: Bool) {
        guard var current = settings else { return }
        current.wantsNotifications = isOn
        settings = current
        save(.notifications(isOn))
    }

    public func setPublicGallery(_ isOn: Bool) {
        guard var current = settings else { return }
        current.isPublicGallery = isOn
        settings = current
        save(.publicGallery(isOn))
    }

    /// Les deux dates d'un coup : elles se bornent l'une l'autre, et les
    /// envoyer séparément ferait refuser l'intermédiaire par le serveur.
    public func setDates(start: Date?, end: Date?) {
        guard var current = settings else { return }
        current.startDate = start
        current.endDate = end
        settings = current
        save(.dates(start: start, end: end))
    }

    public func setPace(_ pace: NarrationPace) {
        guard var current = settings else { return }
        current.narrationPace = pace
        settings = current
        save(.narrationPace(pace))
    }

    public func setTheme(_ theme: String) {
        let trimmed = theme.trimmingCharacters(in: .whitespacesAndNewlines)
        guard var current = settings, !trimmed.isEmpty, trimmed != current.theme else { return }
        current.theme = trimmed
        settings = current
        save(.theme(trimmed))
    }

    public func setNotificationPreferences(_ preferences: TripNotificationPreferences) {
        guard var current = settings else { return }
        current.notifications = preferences
        settings = current
        save(.notificationPreferences(preferences))
    }

    // MARK: - La manière d'être rédigé (T292)

    /// Choisit la manière, et **reprend tout le carnet**.
    ///
    /// ⚠️ L'écran prévient **avant** d'appeler ça : le serveur ne redemande
    /// rien, il relance la rédaction de chaque étape dès que le réglage change.
    /// Une manière réécrite à l'identique ne reprend rien — c'est le serveur
    /// qui compare, pas l'app, mais on évite le voyage pour rien.
    public func setRedactionManner(_ manner: RedactionManner) {
        guard var current = settings else { return }
        var redaction = current.redactionSettings
        guard redaction.manner != manner else { return }
        redaction.chosenManner = manner
        current.redaction = redaction
        settings = current
        save(.redactionManner(manner))
    }

    /// Enregistre les indications libres. `nil` ou vide les efface.
    public func setRedactionNotes(_ notes: String?) {
        guard var current = settings else { return }
        let trimmed = notes?.trimmingCharacters(in: .whitespacesAndNewlines)
        let next = (trimmed?.isEmpty ?? true) ? nil : trimmed
        var redaction = current.redactionSettings
        guard redaction.notes != next else { return }
        redaction.notes = next
        current.redaction = redaction
        settings = current
        save(.redactionNotes(next))
    }

    /// Une reprise est en route — le temps que le serveur réponde `202`.
    public private(set) var isRewritingRedaction = false

    /// **Tout faire reprendre, sans rien changer.**
    ///
    /// Rejouable, contrairement à la reprise d'un changement de cible : ici le
    /// geste *est* la demande. L'écran prévient avant, comme pour un changement
    /// de manière — c'est le même travail et le même temps.
    public func rewriteRedaction() {
        guard let rewriteRedactionCall, !isRewritingRedaction else { return }
        isRewritingRedaction = true
        Task {
            defer { isRewritingRedaction = false }
            do {
                settings = try await rewriteRedactionCall(tripId)
                clearError()
            } catch {
                report(error)
            }
        }
    }

    // MARK: - Les co-voyageurs

    /// Retire quelqu'un du voyage.
    ///
    /// **Le propriétaire ne se retire pas** — c'est la note « Logique » de la
    /// maquette, et c'est aussi ce que le serveur refuserait. Le garde-fou est
    /// ici pour que l'action ne soit pas *proposée*, pas pour rattraper un
    /// appel.
    public func remove(_ companion: Companion) {
        guard let removeCompanion, !companion.isOwner, var current = settings else { return }

        // L'écran a déjà bougé : une ligne qui reste en place le temps d'un
        // aller-retour donne l'impression que le geste n'a pas pris.
        current.companions.removeAll { $0.id == companion.id }
        settings = current

        pendingSave?.cancel()
        pendingSave = Task {
            do {
                let updated = try await removeCompanion(tripId, companion.id)
                guard !Task.isCancelled else { return }
                settings = updated
                clearError()
            } catch {
                guard !Task.isCancelled else { return }
                // La ligne revient, **puis** on dit pourquoi : une relecture
                // réussie efface l'erreur, et le refus passait inaperçu (T341).
                await load()
                report(error)
            }
        }
    }

    /// Attend que le dernier geste soit arrivé au serveur — pour l'écran qui
    /// relit le voyage en refermant la feuille des co-voyageurs (T341).
    public func settle() async {
        await pendingSave?.value
    }

    /// Renvoie le lien d'invitation à quelqu'un qui n'est jamais entré.
    public func resendInvitation(to companion: Companion) {
        guard let resendInvitation, companion.isPending else { return }

        Task {
            do {
                try await resendInvitation(tripId, companion.id)
                clearError()
                confirm(BookCopy.Invite.resent(companion.name))
            } catch {
                report(error)
            }
        }
    }

    /// La coche d'une ligne qui se corrige sur place — le même accusé de
    /// réception que sur le profil, quatre secondes, puis plus rien.
    private func confirm(_ field: SavedField) {
        justSaved = field
        Task {
            try? await Task.sleep(for: .seconds(4))
            guard justSaved == field else { return }
            justSaved = nil
        }
    }

    /// Un mot qui s'efface tout seul. Il ne demande rien, il **accuse
    /// réception** — le laisser à l'écran obligerait à le refermer.
    private func confirm(_ message: String) {
        confirmation = message
        Task {
            try? await Task.sleep(for: .seconds(4))
            guard confirmation == message else { return }
            confirmation = nil
        }
    }

    /// Envoie un réglage, et remplace l'écran par ce que le serveur relit.
    ///
    /// **L'écran a déjà bougé** quand on arrive ici : un interrupteur qui
    /// attend un aller-retour réseau pour basculer se lit comme cassé. La
    /// réponse ne fait que confirmer — ou, en cas d'échec, remettre les
    /// valeurs du serveur, ce qui annule visiblement la bascule.
    private func save(_ edit: TripSettingsEdit, confirming field: SavedField? = nil) {
        guard let persist else { return }

        pendingSave?.cancel()
        justSaved = nil
        pendingSave = Task {
            do {
                let updated = try await persist(tripId, edit)
                guard !Task.isCancelled else { return }
                settings = updated
                clearError()
                if let field { confirm(field) }
            } catch {
                guard !Task.isCancelled else { return }
                report(error)
                // Remettre ce que le serveur a vraiment : sans ça,
                // l'interrupteur resterait sur une valeur que personne n'a
                // enregistrée.
                await load()
            }
        }
    }

    #if DEBUG
        /// Vide les valeurs pour rejouer l'état de chargement. Absent de l'app
        /// livrée.
        func debugShowSkeleton() {
            settings = nil
            clearError()
        }
    #endif
}
