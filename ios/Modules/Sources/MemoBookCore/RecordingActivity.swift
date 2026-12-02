import Foundation

#if canImport(ActivityKit)
    import ActivityKit
#endif

/// **Ce que la Dynamic Island montre pendant qu'on parle** (T323, Hugo,
/// 08/11/2026 — « la forme d'onde de MemoBook dans la Dynamic Island des
/// iPhones qui en ont une »).
///
/// Ce fichier ne porte que les **règles** : ce que l'îlot affiche, d'après ce
/// que la capture sait d'elle-même. Le dessin vit dans l'extension widget
/// (`ios/Widgets/RecordingLiveActivity.swift`), et le branchement sur
/// ActivityKit dans `MemoBookRecording`. Comme ``RecordingInterruption``, c'est
/// ce découpage qui permet de tester sans micro ni téléphone.
///
/// ## Pourquoi la frise de l'îlot n'est pas celle de l'écran
///
/// 🔴 **Une Live Activity ne se rafraîchit pas à la cadence d'une animation.**
/// La feuille d'enregistrement relève un niveau toutes les 80 ms et
/// ``BrandWaveform`` les fait glisser ; ici, chaque image est une mise à jour
/// qu'iOS peut refuser — le système borne leur fréquence, et une app qui en
/// demande trop voit les suivantes ignorées, puis l'activité figée. L'îlot est
/// donc rafraîchi **quatre fois par seconde** (``refreshInterval``), et chaque
/// barre porte le **pic** de sa tranche et non la moyenne : une moyenne
/// aplatit ce qu'une forme d'onde a justement à montrer.
///
/// On voit donc le rythme de sa voix, pas le détail de ses syllabes. C'est le
/// plafond du système, pas un choix de dessin — et le dire ici évite de
/// chercher un bug qui n'existe pas le jour où l'îlot paraît moins vif que la
/// feuille.
///
/// ⚠️ **Le chrono, lui, tourne sans aucune mise à jour.** Il ne se transmet
/// pas, il se **déduit** : l'activité porte la date dont il part
/// (``countingFrom(elapsed:now:)``) et l'îlot compte tout seul, à l'image.
/// Envoyer la durée chaque seconde consommerait tout le budget de
/// rafraîchissement pour afficher ce qu'une horloge sait déjà.
public enum RecordingActivity {
    /// Le nombre de barres de la frise de l'îlot.
    ///
    /// Douze, parce que c'est ce que tient la pastille compacte — à 3 pt de
    /// large et 2 pt d'écart, douze barres font 58 pt. Au-delà, elles sortent
    /// de la pastille ; en dessous, on ne lit plus un rythme mais des points.
    public static let barCount = 12

    /// Le temps entre deux mises à jour de l'activité. Voir la discussion
    /// ci-dessus : c'est un plafond du système, pas une préférence.
    public static let refreshInterval: TimeInterval = 0.25

    /// **La date dont un chrono qui tourne tout seul doit partir**, pauses
    /// déduites.
    ///
    /// L'îlot affiche `Text(timerInterval:)`, qui compte depuis une date. Or le
    /// temps capturé n'est pas « maintenant moins le début » : une pause creuse
    /// l'écart (voir `ios/CLAUDE.md`, « La durée d'un enregistrement ne se lit
    /// pas à l'horloge »). On recule donc du temps **réellement capturé**, ce
    /// qui donne la date depuis laquelle une horloge murale afficherait la
    /// bonne durée. Chaque reprise en recalcule une nouvelle, et le décompte
    /// reste juste sans qu'on ait rien à envoyer entre-temps.
    public static func countingFrom(elapsed: TimeInterval, now: Date = .now) -> Date {
        now.addingTimeInterval(-max(0, elapsed))
    }

    /// La frise avancée d'une barre.
    ///
    /// La plus récente est à droite, et la plus ancienne tombe quand il n'y a
    /// plus de place : c'est le même geste que la frise de l'écran, à une
    /// cadence plus lente.
    public static func advancing(
        _ frieze: [Double],
        with level: Double,
        bars: Int = barCount
    ) -> [Double] {
        guard bars > 0 else { return [] }
        var avancee = frieze
        avancee.append(min(max(level, 0), 1))
        if avancee.count > bars {
            avancee.removeFirst(avancee.count - bars)
        }
        return avancee
    }

    /// **La frise complétée à gauche**, pour qu'elle occupe tout de suite la
    /// place qu'elle gardera.
    ///
    /// Sans ça, l'îlot s'ouvre sur du vide et se remplit barre par barre
    /// pendant trois secondes : on croit à un défaut d'affichage. Les barres
    /// ajoutées valent zéro, c'est-à-dire la barre d'un silence — ce que
    /// ``BrandWaveform`` dessine au minimum, et non rien. C'est honnête : avant
    /// qu'on parle, il n'y avait pas de son.
    public static func padded(_ frieze: [Double], bars: Int = barCount) -> [Double] {
        guard bars > 0 else { return [] }
        let derniere = frieze.suffix(bars)
        return Array(repeating: 0, count: bars - derniere.count) + derniere
    }

    /// Les mots de l'îlot et de l'écran verrouillé.
    ///
    /// Ils vivent ici, et non dans `RecordingCopy` (`MemoBookFeature`), pour
    /// une raison de construction : **l'extension widget ne peut pas lier
    /// `MemoBookFeature`**, qui tire le SDK Google et celui de Stripe. Un
    /// widget dispose d'une poignée de mégaoctets.
    public enum Copy {
        /// Ce que fait l'app, en un mot — le même que sous la frise de la
        /// feuille, pour qu'on lise la même chose aux deux endroits.
        public static func status(isPaused: Bool) -> String {
            isPaused ? "En pause" : "MemoBook enregistre"
        }

        /// Le titre : le voyage, quand on le connaît.
        ///
        /// Sans voyage, « Ton carnet » — et non « MemoBook », déjà dit par
        /// l'icône que le système pose à côté.
        public static func title(tripName: String?) -> String {
            guard let tripName, !tripName.trimmingCharacters(in: .whitespaces).isEmpty else {
                return "Ton carnet"
            }
            return tripName
        }

        /// Le chrono figé d'une pause, dans la forme de la feuille
        /// d'enregistrement : « 0:06 », et non « 00:06 ».
        ///
        /// Il ne sert **qu'**en pause. Tant que ça tourne, l'îlot compte tout
        /// seul depuis une date et ce texte-là n'existe pas — voir
        /// ``countingFrom(elapsed:now:)``.
        public static func elapsedLabel(_ elapsed: TimeInterval) -> String {
            let total = Int(max(0, elapsed))
            return String(format: "%d:%02d", total / 60, total % 60)
        }
    }
}

#if canImport(ActivityKit)

    /// **Le contrat de la Live Activity** : ce que l'app envoie, ce que
    /// l'extension dessine.
    ///
    /// Deux parts, et la distinction est celle d'ActivityKit :
    ///
    /// - les **attributs** ne changent pas de toute la vie de l'activité —
    ///   ici le nom du voyage, fixé quand on appuie sur le micro ;
    /// - l'**état** est ce qui se rafraîchit : la frise, et le chrono sous la
    ///   forme d'une date ou d'une durée figée.
    ///
    /// ⚠️ **Il traverse deux processus**, donc il se sérialise. Un champ
    /// ajouté ici doit rester lisible par une extension d'une version
    /// antérieure, restée en mémoire le temps d'une mise à jour de l'app :
    /// on ajoute en option, on ne renomme pas. C'est la même prudence que
    /// pour les deux files du disque (`ios/CLAUDE.md`, § Hors ligne), pour la
    /// même raison — un format qu'on ne sait plus lire ne fait aucun bruit.
    // `Sendable` est redit explicitement : une `struct` **publique** ne le
    // devient pas toute seule hors de son module, et ces valeurs traversent
    // les processus.
    public struct RecordingActivityAttributes: ActivityAttributes, Sendable {
        public struct ContentState: Codable, Hashable, Sendable {
            /// Les barres de la frise, de la plus ancienne à la plus récente,
            /// entre 0 et 1. Au plus ``RecordingActivity/barCount``.
            public var levels: [Double]

            /// La date depuis laquelle l'îlot fait courir son chrono, pauses
            /// déduites — voir ``RecordingActivity/countingFrom(elapsed:now:)``.
            /// `nil` en pause : il n'y a plus rien à faire courir.
            public var countingFrom: Date?

            /// Le temps capturé, **figé**, pendant une pause. `nil` tant que
            /// ça tourne.
            public var pausedAt: TimeInterval?

            public var isPaused: Bool { pausedAt != nil }

            public init(
                levels: [Double] = [],
                countingFrom: Date? = nil,
                pausedAt: TimeInterval? = nil
            ) {
                self.levels = levels
                self.countingFrom = countingFrom
                self.pausedAt = pausedAt
            }

            /// L'état d'une capture qui tourne.
            public static func recording(
                levels: [Double],
                elapsed: TimeInterval,
                now: Date = .now
            ) -> Self {
                Self(
                    levels: levels,
                    countingFrom: RecordingActivity.countingFrom(elapsed: elapsed, now: now)
                )
            }

            /// L'état d'une capture suspendue. **Les barres restent en
            /// place** : on n'efface pas ce qui a été dit, on l'éteint — comme
            /// `BrandWaveform(isDimmed:)` sur la feuille.
            public static func paused(levels: [Double], elapsed: TimeInterval) -> Self {
                Self(levels: levels, pausedAt: max(0, elapsed))
            }
        }

        /// Le voyage qu'on raconte, quand l'écran qui a ouvert le micro le
        /// connaît. La feuille de l'accueil le reçoit de l'accueil, la barre
        /// du chat le tient déjà ; `nil` donne « Ton carnet ».
        public let tripName: String?

        public init(tripName: String? = nil) {
            self.tripName = tripName
        }
    }

#endif
