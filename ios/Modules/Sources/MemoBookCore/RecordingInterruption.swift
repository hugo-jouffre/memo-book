import Foundation

/// **Ce qu'un vocal devient quand le système l'interrompt** (T323).
///
/// Un appel, Siri, une autre app qui prend le micro : iOS arrête la capture
/// et prévient. Jusqu'ici personne n'écoutait — en premier plan on s'en
/// apercevait, la barre cessant d'avancer ; **en arrière-plan, non**, et c'est
/// précisément ce que T323 ouvre. Un vocal qui meurt sans le dire est la pire
/// façon de perdre un récit.
///
/// Ce fichier ne porte que la **règle** : ce qu'on fait de l'avis du système,
/// d'après ce qu'on sait de l'enregistrement. Il ne touche ni `AVAudioSession`
/// ni l'enregistreur — c'est ce qui permet de le tester sans micro, comme
/// ``TripDayRail`` se teste sans écran.
public enum RecordingInterruption {
    /// Ce que le système annonce.
    public enum Event: Sendable, Equatable {
        /// Quelque chose prend le micro. La capture est **déjà** arrêtée.
        case began
        /// C'est fini. `shouldResume` est l'avis d'iOS : reprendre ou non.
        case ended(shouldResume: Bool)
    }

    /// Pourquoi la capture est suspendue, quand elle l'est.
    public enum PauseCause: Sendable, Equatable {
        /// Le voyageur a touché « pause ». **Son geste fait autorité.**
        case traveller
        /// Le système a pris le micro.
        case interruption
    }

    /// Ce que l'enregistreur en fait.
    public enum Decision: Sendable, Equatable {
        /// Marquer suspendu : la capture est arrêtée, l'écran doit le dire.
        case suspend
        /// Reprendre la capture là où elle s'est arrêtée.
        case resume
        /// Ne rien changer.
        case stayPaused
    }

    /// **La décision**, d'après l'avis du système et ce qui avait suspendu la
    /// capture — `nil` si elle tournait.
    ///
    /// ⚠️ **Une pause du voyageur ne se défait jamais toute seule.** C'est le
    /// cas qui demande de savoir *pourquoi* on est en pause : il met son vocal
    /// en pause, un appel arrive, et iOS dit « tu peux reprendre » à la fin.
    /// Reprendre alors enregistrerait ce qu'il n'a pas voulu enregistrer, et
    /// personne ne le lui dirait.
    ///
    /// ⚠️ **Sans l'aval du système, on ne reprend pas** : `shouldResume` à
    /// faux veut dire que le micro est encore pris ailleurs. Reprendre y
    /// échouerait sans bruit, et la barre repartirait sur un fichier qui ne
    /// grandit plus. Le voyageur reprend à la main, et il voit ce qu'il fait.
    public static func decide(_ event: Event, pausedBy cause: PauseCause?) -> Decision {
        switch event {
        case .began:
            return cause == nil ? .suspend : .stayPaused
        case .ended(let shouldResume):
            guard shouldResume, cause == .interruption else { return .stayPaused }
            return .resume
        }
    }
}
