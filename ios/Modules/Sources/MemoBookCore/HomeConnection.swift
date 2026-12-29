import Foundation

/// **Ce que l'icône de connexion de l'accueil raconte** (T329, Hugo,
/// 09/12/2026) — à gauche de la photo de profil, à la place du bandeau qui
/// s'ouvrait sous la salutation.
///
/// `nil`, c'est le cas ordinaire : tout va bien, et rien ne le dit. Un vocal
/// envoyé avec du réseau n'y passe donc jamais.
///
/// ⚠️ **Barrée seulement si le réseau manque.** Un tour qui attend pendant que
/// le réseau est debout attend le serveur (T318) : le bandeau annonçait alors
/// « Ta connexion internet est interrompue », et c'était faux.
public enum HomeConnection: Equatable, Sendable {
    /// Pas de réseau, et ce qui attend sur le téléphone — zéro, souvent.
    case offline(waiting: Int)

    /// Le réseau est là, il reste des messages à faire arriver.
    case catchingUp(waiting: Int)

    /// Tout est rentré dans l'ordre. Deux secondes, puis l'icône s'en va.
    case restored

    public init?(isOnline: Bool, waiting: Int, isRestored: Bool) {
        if !isOnline {
            self = .offline(waiting: waiting)
        } else if waiting > 0 {
            self = .catchingUp(waiting: waiting)
        } else if isRestored {
            self = .restored
        } else {
            return nil
        }
    }

    /// Combien de temps le vert reste à l'écran.
    public static let restoredSeconds = 2

    /// Le chiffre du petit cercle, ou `nil` quand rien n'attend.
    public var badge: String? {
        switch self {
        case .offline(let count), .catchingUp(let count):
            if count <= 0 { nil } else if count > 99 { "99+" } else { "\(count)" }
        case .restored: nil
        }
    }

    /// Ce qu'on lit en touchant l'icône, la partie qui compte entre `**`.
    ///
    /// La file porte des vocaux, des textes et des photos : on dit « message »,
    /// jamais « vocal » (T170).
    public var message: String {
        switch self {
        case .offline(let count) where count <= 0:
            "**Tu es hors ligne.** Tu peux relire tes récits et continuer à raconter\u{00A0}: tout est gardé sur ton téléphone."
        case .offline(1):
            "**Tu es hors ligne.** Ton message est gardé sur ton téléphone, et partira dès que la connexion reviendra."
        case .offline(let count):
            "**Tu es hors ligne.** Tes \(count) messages sont gardés sur ton téléphone, et partiront dès que la connexion reviendra."
        case .catchingUp(let count) where count <= 1:
            "**Ton message est en route.** Il reste gardé sur ton téléphone tant qu’il n’est pas arrivé."
        case .catchingUp(let count):
            "**Tes \(count) messages sont en route.** Ils restent gardés sur ton téléphone tant qu’ils ne sont pas arrivés."
        case .restored:
            "**Tu es bien en ligne.**"
        }
    }

    /// Le même message sans son balisage : ce que VoiceOver lit sur l'icône, et
    /// annonce quand elle change.
    public var spokenMessage: String { message.replacingOccurrences(of: "**", with: "") }
}
