import Foundation

/// **Le voyage en cours, lisible hors de l'app** (T324, Hugo, 08/11/2026 —
/// « un widget qui enregistre un vocal, ajouté tout seul au voyage en cours »).
///
/// Un widget est un **autre processus**. Il ne voit ni les modèles d'écran, ni
/// le cache de contenu, ni l'`UserDefaults` de l'app : la seule chose que deux
/// processus d'une même équipe peuvent lire ensemble est un conteneur partagé.
/// L'app y dépose donc ce peu qu'un widget a besoin de savoir, et rien de plus.
///
/// ## Ce que ce n'est pas
///
/// Ce n'est **pas** la règle qui choisit le voyage. Celle-là est à l'accueil,
/// qui vise « le premier en cours » (`HomeView.ongoingTripId`) — le même que le
/// vocal de l'accueil, pour que le widget et le gros bouton envoient au même
/// endroit. Ici, on ne fait que l'écrire.
///
/// Ce n'est pas un cache non plus : rien ne s'en déduit, et perdu, le widget
/// dit simplement « Raconter » sans nommer de voyage. ⚠️ Le vocal, lui, part
/// quand même : c'est **l'app** qui décide de sa destination au moment de
/// l'envoi, jamais cet instantané, qui pourrait dater. Un widget qui ouvrirait
/// un voyage terminé parce que son instantané est vieux de trois semaines
/// serait pire qu'un widget muet.
public struct CurrentTripSnapshot: Codable, Hashable, Sendable {
    /// L'identifiant du voyage. Il sert au **lien** que le widget ouvre, et
    /// l'app le revérifie avant d'aller quelque part.
    public let tripId: String

    /// De quoi le nommer sur une tuile de 150 pt : la ville quand il y en a
    /// une — « Rome » —, sinon le titre du voyage.
    public let name: String

    public init(tripId: String, name: String) {
        self.tripId = tripId
        self.name = name
    }

    /// L'instantané d'un voyage.
    public init(trip: Trip) {
        self.init(tripId: trip.id, name: Self.name(of: trip))
    }

    /// **La ville quand il y en a une, sinon le titre.**
    ///
    /// La même préférence que partout ailleurs dans l'app : « Rome » se lit
    /// d'un coup d'œil sur une tuile de 150 pt, « Rome entre frère et sœur »
    /// est une phrase — voir ``Destination/city``. Un voyage qui n'est pas
    /// situé dans une ville, un tour du monde, garde son titre : c'est tout ce
    /// qu'il a.
    static func name(of trip: Trip) -> String {
        let ville = trip.destination?.city?.trimmingCharacters(in: .whitespaces)
        if let ville, !ville.isEmpty { return ville }
        return trip.title
    }
}

/// Les identifiants des widgets, **partagés entre l'app et l'extension**.
///
/// L'app en a besoin pour demander un redessin
/// (`WidgetCenter.reloadTimelines(ofKind:)`), l'extension pour déclarer sa
/// tuile. Deux chaînes écrites séparément finiraient par diverger, et le jour
/// où elles divergent la tuile cesse simplement de se rafraîchir — sans rien
/// dire.
///
/// ⚠️ **Ils ne se renomment pas.** Un identifiant entre dans les réglages du
/// téléphone et dans ses sauvegardes : le changer fait disparaître la tuile des
/// écrans d'accueil où elle est déjà posée.
public enum WidgetKind {
    public static let tellSomething = "MemoBookTellSomething"
}

/// Le conteneur que l'app et ses extensions partagent.
///
/// ⚠️ **L'identifiant doit être déclaré dans les deux cibles** (`ios/project.yml`,
/// `com.apple.security.application-groups`) **et activé sur l'App ID** dans le
/// portail Apple Developer. Sans lui, `UserDefaults(suiteName:)` rend un objet
/// qui n'écrit nulle part — en silence. D'où ``CurrentTripStore/read()``, qui
/// n'a jamais le droit d'échouer autrement qu'en ne sachant rien.
public enum AppGroup {
    public static let identifier = "group.com.memobook.app"

    /// Les réglages partagés, ou `nil` si le groupe n'est pas accessible.
    public static func defaults() -> UserDefaults? {
        UserDefaults(suiteName: identifier)
    }
}

/// Ce que l'app dépose pour ses widgets, et ce qu'ils y lisent.
///
/// ⚠️ **`UserDefaults` dans `MemoBookCore`, alors que ``RecentTripVisits`` a
/// justement été mis dans `MemoBookFeature` pour l'éviter.** La raison tient en
/// une phrase, et c'est la seule : l'extension widget ne peut pas lier
/// `MemoBookFeature`, qui tire le SDK Google et celui de Stripe pour une tuile
/// de 150 pt. Ce qui doit être lu des deux côtés n'a d'autre maison que `Core`.
/// Rien d'autre ne passe par ici : les visites, les files du disque et le cache
/// restent où ils sont.
public struct CurrentTripStore {
    static let key = "currentTrip"

    private let defaults: UserDefaults?

    /// - Parameter defaults: les réglages à employer. Par défaut ceux du
    ///   groupe ; un test en passe les siens.
    public init(defaults: UserDefaults? = AppGroup.defaults()) {
        self.defaults = defaults
    }

    /// Le voyage en cours, ou `nil` si l'app n'en a jamais déposé — ou si le
    /// groupe n'est pas accessible.
    public func read() -> CurrentTripSnapshot? {
        guard let data = defaults?.data(forKey: Self.key) else { return nil }
        return try? JSONDecoder().decode(CurrentTripSnapshot.self, from: data)
    }

    /// Dépose le voyage en cours, ou l'efface — plus de voyage en cours, le
    /// widget cesse d'en nommer un.
    ///
    /// Rend `true` si le contenu a changé. C'est ce qui dit à l'appelant s'il
    /// doit demander à WidgetKit de redessiner : lui redemander à chaque
    /// chargement de l'accueil, pour la même valeur, dépenserait son budget de
    /// rafraîchissement pour rien.
    ///
    /// 🔴 **On compare les valeurs, pas les octets.** La première version
    /// comparait le JSON encodé à celui qui était rangé, et le test du dépôt
    /// identique a rougi en CI (02/12/2026) : `JSONEncoder` ne promet pas
    /// d'écrire deux fois les mêmes octets pour la même valeur, l'ordre de ses
    /// clés n'étant pas garanti. On déclarait donc un changement là où il n'y
    /// en avait aucun — et la tuile se faisait redessiner pour rien, ce que
    /// cette méthode existe précisément pour éviter. C'est de toute façon la
    /// bonne question : ce qui compte est si le **contenu** a bougé.
    @discardableResult
    public func write(_ snapshot: CurrentTripSnapshot?) -> Bool {
        guard let defaults else { return false }
        guard read() != snapshot else { return false }
        guard let snapshot else {
            defaults.removeObject(forKey: Self.key)
            return true
        }
        guard let data = try? JSONEncoder().encode(snapshot) else { return false }
        defaults.set(data, forKey: Self.key)
        return true
    }
}
