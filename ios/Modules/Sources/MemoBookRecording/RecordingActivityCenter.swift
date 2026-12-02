import Foundation
import MemoBookCore

#if canImport(ActivityKit)
    import ActivityKit
#endif

/// **La Live Activity d'un vocal en cours** : ce qui la demande, la rafraîchit
/// et la referme (T323).
///
/// La **règle** de ce qu'elle montre est dans ``RecordingActivity``
/// (`MemoBookCore`), le **dessin** dans l'extension widget
/// (`ios/Widgets/RecordingLiveActivity.swift`). Ici, seulement le branchement
/// sur ActivityKit — et c'est ``AudioRecorder`` qui l'actionne.
///
/// ## Pourquoi c'est l'enregistreur qui la tient, et pas un écran
///
/// Deux écrans ouvrent le micro : la feuille bleue de l'accueil
/// (`RecordingModel`) et la barre d'envoi de la conversation (`ChatModel`).
/// Chacun a sa frise, son échantillonnage, son crédit du jour. Mais tous les
/// deux passent par **le même** ``AudioRecorder``, et c'est lui — et lui seul —
/// qui sait quand la capture commence, s'interrompt, reprend et s'arrête.
///
/// 🔴 **Y compris quand c'est le système qui l'interrompt.** Posée dans les
/// écrans, l'activité aurait continué d'afficher un chrono qui court pendant
/// un appel téléphonique : l'écran ne sait pas qu'iOS a pris le micro, le
/// recorder le sait depuis la première moitié de T323
/// (``RecordingInterruption``). Un îlot qui prétend enregistrer pendant qu'on
/// téléphone est exactement le mensonge que T323 cherche à défaire.
///
/// ## 🔴 Ce centre ne garde aucune activité, et c'est nécessaire
///
/// `Activity` n'est **pas `Sendable`**, et ses méthodes `update` et `end` ne
/// sont isolées à aucun acteur. Garder une activité dans cette classe, qui est
/// `@MainActor`, puis la passer à l'une de ces méthodes est donc exactement ce
/// que la concurrence stricte de Swift 6 refuse — en ces termes :
/// *« sending main actor-isolated 'activity' to nonisolated instance method
/// 'end' risks causing data races »*. Trois erreurs, vérifiées en CI le
/// 02/12/2026.
///
/// On pourrait le faire taire avec un `nonisolated(unsafe)`. On s'en passe,
/// parce qu'il y a mieux : **ActivityKit tient déjà son registre**
/// (`Activity.activities`). Le centre ne retient donc qu'un `Bool` — il a
/// ouvert une activité, ou non — et chaque opération retrouve l'activité
/// *à l'intérieur* de la tâche qui va l'employer. Rien de non-`Sendable` ne
/// traverse quoi que ce soit, et il n'y a pas deux vérités sur ce qui est
/// ouvert.
///
/// ## Le type existe toujours, son corps non
///
/// ActivityKit n'existe pas sur macOS, et `MemoBookRecording` doit continuer
/// de se compiler pour un `swift build` lancé sur un Mac. L'API de cette
/// classe est donc inconditionnelle, et seuls ses corps sont gardés : rien
/// dans ``AudioRecorder`` n'a besoin de `#if`.
@MainActor
public final class RecordingActivityCenter {
    /// Ce centre a ouvert une activité. Un `Bool`, et non l'activité :
    /// voir la discussion ci-dessus.
    private var isOpen = false

    /// Les barres déjà affichées, de la plus ancienne à la plus récente.
    private var frieze: [Double] = []

    /// **Le pic de la tranche en cours.** Le relevé du micro arrive toutes les
    /// 50 ms, l'îlot n'accepte une barre que quatre fois par seconde : on
    /// garde le plus fort de l'intervalle, et non le dernier venu. Prendre le
    /// dernier ferait dépendre la frise du hasard de l'instant où le minuteur
    /// tombe ; prendre la moyenne aplatirait les pics, c'est-à-dire tout ce
    /// qu'une forme d'onde a à montrer.
    private var pendingPeak: Double = 0

    private var lastRefresh: Date = .distantPast

    public init() {}

    /// **Ouvre l'activité**, si le voyageur les a laissées actives.
    ///
    /// Rien ne remonte d'un échec, et c'est voulu : la Dynamic Island est un
    /// confort, l'enregistrement est le produit. Un refus d'ActivityKit ne doit
    /// pas empêcher de raconter, ni poser un bandeau d'erreur sur la feuille.
    public func begin(tripName: String?) {
        #if canImport(ActivityKit)
            // 🔴 **Un seul îlot, quel que soit l'enregistreur qui l'ouvre.**
            // Chaque ``AudioRecorder`` a son centre, et il y en a un par écran
            // qui ouvre le micro : la feuille de l'accueil et la barre du chat.
            // Toucher le widget pendant qu'on dicte dans le chat dépilerait
            // l'écran et ouvrirait la feuille — deux centres vivants, et iOS
            // afficherait **deux** activités empilées dans l'îlot. On ferme
            // donc tout ce que l'app a laissé ouvert, registre en main.
            end()
            guard ActivityAuthorizationInfo().areActivitiesEnabled else { return }

            frieze = []
            pendingPeak = 0
            lastRefresh = .now
            isOpen = Self.open(
                tripName: tripName,
                state: .recording(levels: [], elapsed: 0)
            )
        #endif
    }

    /// Un relevé du micro. Appelé à chaque tour de la boucle de mesure, soit
    /// bien plus souvent que l'îlot ne se rafraîchit : c'est cette méthode qui
    /// décide quand pousser une barre.
    public func sample(level: Double, elapsed: TimeInterval) {
        #if canImport(ActivityKit)
            guard isOpen else { return }
            pendingPeak = max(pendingPeak, min(max(level, 0), 1))

            let now = Date.now
            guard now.timeIntervalSince(lastRefresh) >= RecordingActivity.refreshInterval else { return }
            lastRefresh = now

            frieze = RecordingActivity.advancing(frieze, with: pendingPeak)
            pendingPeak = 0
            Self.push(.recording(levels: frieze, elapsed: elapsed, now: now))
        #endif
    }

    /// La capture est suspendue — par le voyageur ou par un appel. Le chrono
    /// se fige sur ce qui a été capturé, les barres s'éteignent sans
    /// disparaître.
    public func pause(elapsed: TimeInterval) {
        #if canImport(ActivityKit)
            guard isOpen else { return }
            pendingPeak = 0
            Self.push(.paused(levels: frieze, elapsed: elapsed))
        #endif
    }

    /// La capture reprend : un nouveau point de départ pour le chrono, qui
    /// repart tout seul de là.
    public func resume(elapsed: TimeInterval) {
        #if canImport(ActivityKit)
            guard isOpen else { return }
            lastRefresh = .now
            Self.push(.recording(levels: frieze, elapsed: elapsed))
        #endif
    }

    /// **Referme l'activité, tout de suite.**
    ///
    /// `.immediate` et non la politique par défaut : celle-ci laisse l'îlot
    /// quelques minutes sur l'écran verrouillé, ce qui a du sens pour une
    /// livraison en cours, aucun pour un vocal qu'on vient d'envoyer. Le
    /// souvenir est parti, l'îlot n'a plus rien à dire.
    public func end() {
        #if canImport(ActivityKit)
            isOpen = false
            frieze = []
            pendingPeak = 0
            Self.closeEverything()
        #endif
    }
}

#if canImport(ActivityKit)

    // MARK: - ActivityKit, hors de tout acteur

    /// ⚠️ **Tout ce qui touche une `Activity` vit ici, et nulle part ailleurs.**
    ///
    /// Ces fonctions sont `nonisolated` et `static` : elles ne reçoivent que des
    /// valeurs `Sendable` et retrouvent l'activité **elles-mêmes**, à l'intérieur
    /// de la tâche qui l'emploie. Aucune `Activity` ne franchit donc de frontière
    /// d'acteur, ce qui est la seule façon d'y arriver sans `nonisolated(unsafe)`.
    ///
    /// La règle à tenir si on ajoute une opération : **ne jamais prendre ni
    /// rendre une `Activity`.** Dès qu'une de ces fonctions en reçoit une en
    /// paramètre, les trois erreurs du 02/12/2026 reviennent.
    extension RecordingActivityCenter {
        /// Demande l'activité. Rend `true` si le système l'a accordée.
        ///
        /// Synchrone — `Activity.request` l'est — donc appelée sur le fil de
        /// l'appelant, c'est-à-dire le principal, ce qu'ActivityKit demande de
        /// toute façon : une activité ne s'ouvre que depuis une app au premier
        /// plan.
        fileprivate nonisolated static func open(
            tripName: String?,
            state: RecordingActivityAttributes.ContentState
        ) -> Bool {
            let demandee = try? Activity<RecordingActivityAttributes>.request(
                attributes: RecordingActivityAttributes(tripName: tripName),
                content: ActivityContent(state: state, staleDate: Self.staleDate())
            )
            return demandee != nil
        }

        /// Pousse un état, sans attendre qu'il arrive.
        ///
        /// Attendre bloquerait la boucle de mesure du micro, qui a mieux à
        /// faire. Deux mises à jour qui se croiseraient ne peuvent pas nuire :
        /// chacune porte **l'état entier**, la dernière arrivée gagne, et une
        /// barre d'avance ou de retard sur une frise ne se voit pas.
        fileprivate nonisolated static func push(
            _ state: RecordingActivityAttributes.ContentState
        ) {
            Task {
                guard let vivante = current() else { return }
                await vivante.update(ActivityContent(state: state, staleDate: staleDate()))
            }
        }

        /// Referme toutes les activités de ce type **qui existent maintenant**.
        ///
        /// 🔴 **Les identifiants sont relevés tout de suite, la fermeture
        /// attend.** Fermer est asynchrone, ouvrir ne l'est pas : dans
        /// ``begin(tripName:)``, la tâche de fermeture ne s'exécute qu'**après**
        /// que la nouvelle activité a été demandée, et une boucle qui relirait
        /// le registre là-bas fermerait celle qu'on vient d'ouvrir. On relève
        /// donc la liste des anciennes avant de rendre la main.
        ///
        /// Ce sont des `String`, donc `Sendable` : c'est tout ce qui traverse.
        /// La boucle reste **dans** la tâche — la sortir mettrait les activités
        /// du registre dans une région qu'on enverrait morceau par morceau, et
        /// le compilateur a raison de refuser ça.
        fileprivate nonisolated static func closeEverything() {
            let anciennes = Set(Activity<RecordingActivityAttributes>.activities.map(\.id))
            guard !anciennes.isEmpty else { return }
            Task {
                for ouverte in Activity<RecordingActivityAttributes>.activities
                where anciennes.contains(ouverte.id) {
                    await ouverte.end(nil, dismissalPolicy: .immediate)
                }
            }
        }

        /// L'activité qu'on rafraîchit : la seule qui soit encore quelque chose.
        ///
        /// Une activité `.ended` ou `.dismissed` reste un instant dans le
        /// registre et n'accepte plus rien ; une `.stale` accepte, et revient
        /// même à la vie. Par construction il n'y en a qu'une — voir
        /// ``begin(tripName:)``.
        private nonisolated static func current() -> Activity<RecordingActivityAttributes>? {
            Activity<RecordingActivityAttributes>.activities.first {
                $0.activityState == .active || $0.activityState == .stale
            }
        }

        /// Au-delà, iOS grise l'activité de lui-même. Une minute : bien plus que
        /// l'intervalle de rafraîchissement, mais assez peu pour qu'un vocal dont
        /// l'app s'est fait tuer ne laisse pas un chrono courir indéfiniment sur
        /// l'écran verrouillé.
        private nonisolated static func staleDate() -> Date {
            .now.addingTimeInterval(60)
        }
    }

#endif
