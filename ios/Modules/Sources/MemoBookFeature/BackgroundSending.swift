import BackgroundTasks
import UIKit

/// Le temps qu'iOS prête à l'app pour finir d'envoyer (T328).
///
/// Trois relais, du plus rapide au plus lent :
/// 1. les trente secondes d'une tâche `beginBackgroundTask`, pour ce qui part ;
/// 2. ``BackgroundUploads``, pour ce qui attend le réseau : iOS envoie seul ;
/// 3. l'actualisation en arrière-plan, pour ce que lui seul ne sait pas faire :
///    créer un voyage puis y ranger ce qu'on a raconté, monter les photos en
///    pleine définition, renvoyer à minuit ce qui attendait le crédit. iOS en
///    choisit l'heure, et la personne peut la couper dans Réglages.
@MainActor
public enum BackgroundSending {
    /// Déclaré dans `BGTaskSchedulerPermittedIdentifiers` (`project.yml`).
    public nonisolated static let refreshIdentifier = "com.memobook.app.file"

    static func begin(for outbox: RecordingOutbox) {
        let application = UIApplication.shared
        var assertion = UIBackgroundTaskIdentifier.invalid
        let end = {
            guard assertion != .invalid else { return }
            application.endBackgroundTask(assertion)
            assertion = .invalid
        }
        assertion = application.beginBackgroundTask(withName: "envois") { end() }

        Task {
            await outbox.enterBackground()
            await scheduleRefresh(for: outbox)
            end()
        }
    }

    /// L'actualisation en arrière-plan : iOS a réveillé l'app.
    public static func refresh(_ outbox: RecordingOutbox) async {
        await outbox.returnToForeground()
        await outbox.enterBackground(patience: .zero)
        await scheduleRefresh(for: outbox)
    }

    private static func scheduleRefresh(for outbox: RecordingOutbox) async {
        guard let date = await outbox.nextBackgroundWork() else { return }
        let request = BGAppRefreshTaskRequest(identifier: refreshIdentifier)
        // Une minute de marge après minuit : le serveur tranche à son horloge.
        request.earliestBeginDate = date.addingTimeInterval(60)
        // Refusé quand la personne a coupé l'actualisation : ce qui attend
        // partira à l'ouverture, comme avant.
        try? BGTaskScheduler.shared.submit(request)
    }
}
