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
/// ## Le type existe toujours, son corps non
///
/// ActivityKit n'existe pas sur macOS, et `MemoBookRecording` doit continuer
/// de se compiler pour un `swift build` lancé sur un Mac. L'API de cette
/// classe est donc inconditionnelle, et seuls ses corps sont gardés : rien
/// dans ``AudioRecorder`` n'a besoin de `#if`.
@MainActor
public final class RecordingActivityCenter {
    #if canImport(ActivityKit)
        private var activity: Activity<RecordingActivityAttributes>?
    #endif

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
            end()
            guard ActivityAuthorizationInfo().areActivitiesEnabled else { return }

            // 🔴 **Un seul îlot, quel que soit l'enregistreur qui l'ouvre.**
            // Chaque ``AudioRecorder`` a son centre, et il y en a un par écran
            // qui ouvre le micro : la feuille de l'accueil et la barre du
            // chat. Toucher le widget pendant qu'on dicte dans le chat
            // dépilerait l'écran et ouvrirait la feuille — deux centres
            // vivants, et iOS afficherait **deux** activités empilées dans
            // l'îlot. On ferme donc ce que l'app a laissé ouvert, en
            // interrogeant le registre d'ActivityKit plutôt qu'en se partageant
            // un singleton.
            for ouverte in Activity<RecordingActivityAttributes>.activities {
                Task { await ouverte.end(nil, dismissalPolicy: .immediate) }
            }

            frieze = []
            pendingPeak = 0
            lastRefresh = .now

            let state = RecordingActivityAttributes.ContentState.recording(levels: [], elapsed: 0)
            activity = try? Activity<RecordingActivityAttributes>.request(
                attributes: RecordingActivityAttributes(tripName: tripName),
                // `staleDate` : au-delà, iOS grise l'activité de lui-même.
                // Une minute, c'est-à-dire bien plus que l'intervalle de
                // rafraîchissement — mais assez peu pour qu'un vocal dont
                // l'app s'est fait tuer ne laisse pas un chrono courir
                // indéfiniment sur l'écran verrouillé.
                content: ActivityContent(state: state, staleDate: .now.addingTimeInterval(60))
            )
        #endif
    }

    /// Un relevé du micro. Appelé à chaque tour de la boucle de mesure, soit
    /// bien plus souvent que l'îlot ne se rafraîchit : c'est cette méthode qui
    /// décide quand pousser une barre.
    public func sample(level: Double, elapsed: TimeInterval) {
        #if canImport(ActivityKit)
            guard activity != nil else { return }
            pendingPeak = max(pendingPeak, min(max(level, 0), 1))

            let now = Date.now
            guard now.timeIntervalSince(lastRefresh) >= RecordingActivity.refreshInterval else { return }
            lastRefresh = now

            frieze = RecordingActivity.advancing(frieze, with: pendingPeak)
            pendingPeak = 0
            push(.recording(levels: frieze, elapsed: elapsed, now: now))
        #endif
    }

    /// La capture est suspendue — par le voyageur ou par un appel. Le chrono
    /// se fige sur ce qui a été capturé, les barres s'éteignent sans
    /// disparaître.
    public func pause(elapsed: TimeInterval) {
        #if canImport(ActivityKit)
            guard activity != nil else { return }
            pendingPeak = 0
            push(.paused(levels: frieze, elapsed: elapsed))
        #endif
    }

    /// La capture reprend : un nouveau point de départ pour le chrono, qui
    /// repart tout seul de là.
    public func resume(elapsed: TimeInterval) {
        #if canImport(ActivityKit)
            guard activity != nil else { return }
            lastRefresh = .now
            push(.recording(levels: frieze, elapsed: elapsed))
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
            guard let activity else { return }
            self.activity = nil
            frieze = []
            pendingPeak = 0
            Task { await activity.end(nil, dismissalPolicy: .immediate) }
        #endif
    }

    #if canImport(ActivityKit)
        /// Une mise à jour, sans attendre qu'elle arrive.
        ///
        /// `Activity.update` est asynchrone ; l'attendre bloquerait la boucle
        /// de mesure du micro, qui a mieux à faire. Deux mises à jour qui se
        /// croiseraient ne peuvent pas nuire : chacune porte **l'état entier**,
        /// la dernière arrivée gagne, et une barre d'avance ou de retard sur
        /// une frise ne se voit pas.
        private func push(_ state: RecordingActivityAttributes.ContentState) {
            guard let activity else { return }
            Task {
                await activity.update(
                    ActivityContent(state: state, staleDate: .now.addingTimeInterval(60))
                )
            }
        }
    #endif
}
