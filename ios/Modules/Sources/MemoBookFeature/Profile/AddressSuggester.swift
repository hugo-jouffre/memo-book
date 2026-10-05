import MapKit
import MemoBookCore
import Observation

/// Des adresses qui existent, proposées pendant qu'on tape la rue.
///
/// C'est l'autocomplétion d'Apple Plans (`MKLocalSearchCompleter`) : gratuite,
/// sans clé, sans passer par notre back-end, et qui couvre tous les pays où
/// l'imprimeur livre. Elle ne garde que des **adresses** — pas de restaurants
/// ni de monuments.
///
/// ⚠️ Plans ne complète pas un mot coupé loin de chez lui : depuis Kuala
/// Lumpur, « 7 rue simon fr » ne rend rien, « 7 rue simon fryd » trouve Lyon
/// (Paul, 28/09/2026). La Base Adresse Nationale fait mieux sur la France, et
/// seulement sur elle.
///
/// Une suggestion n'est qu'une ligne de texte (« 7 Rue Simon Fryd »,
/// « 69007 Lyon, France ») ; il faut la **résoudre** (``resolve(_:)``) pour en
/// tirer rue, code postal, ville et pays, champ par champ. Un seul aller-retour
/// à Plans, au moment du tap — pas un par frappe.
///
/// Rien ne part avant trois caractères : « 7 » ou « 7 r » ne désignent rien,
/// et c'est autant de requêtes épargnées.
@MainActor
@Observable
final class AddressSuggester {
    struct Suggestion: Identifiable, Hashable {
        let id: Int
        let title: String
        let subtitle: String
        fileprivate let completion: MKLocalSearchCompletion

        static func == (lhs: Self, rhs: Self) -> Bool { lhs.id == rhs.id && lhs.title == rhs.title }
        func hash(into hasher: inout Hasher) { hasher.combine(id); hasher.combine(title) }
    }

    /// Quatre au plus : la feuille est courte, et au-delà la bonne adresse
    /// n'est de toute façon pas plus haut.
    private(set) var suggestions: [Suggestion] = []

    @ObservationIgnored private let completer = MKLocalSearchCompleter()
    @ObservationIgnored private let relay = Relay()

    init() {
        completer.resultTypes = .address
        completer.delegate = relay
        relay.onUpdate = { [weak self] results in
            self?.suggestions = results.prefix(4).enumerated().map { index, completion in
                Suggestion(id: index, title: completion.title, subtitle: completion.subtitle, completion: completion)
            }
        }
        relay.onFailure = { [weak self] in self?.suggestions = [] }
    }

    /// À appeler à chaque frappe dans le champ « Adresse ».
    func search(_ query: String) {
        let query = query.trimmingCharacters(in: .whitespacesAndNewlines)
        guard query.count >= 3 else {
            clear()
            return
        }
        completer.queryFragment = query
    }

    /// Ferme la liste — après un choix, ou quand le champ perd le focus.
    func clear() {
        completer.cancel()
        suggestions = []
    }

    /// Les champs d'une suggestion. `nil` si Plans ne sait pas la situer.
    func resolve(_ suggestion: Suggestion) async -> ResolvedAddress? {
        let search = MKLocalSearch(request: MKLocalSearch.Request(completion: suggestion.completion))
        guard let item = try? await search.start().mapItems.first else { return nil }
        let placemark = item.placemark
        return ResolvedAddress(
            number: placemark.subThoroughfare,
            street: placemark.thoroughfare,
            postalCode: placemark.postalCode,
            city: placemark.locality,
            countryCode: placemark.isoCountryCode
        )
    }
}

/// Le délégué de `MKLocalSearchCompleter`, à part : la classe observée n'a pas
/// à être un `NSObject`, ni à exposer ses méthodes de délégué.
///
/// MapKit rappelle sur le fil principal, celui qui a posé la requête :
/// `@preconcurrency` le vérifie à l'exécution au lieu de le supposer.
@MainActor
private final class Relay: NSObject, @preconcurrency MKLocalSearchCompleterDelegate {
    var onUpdate: (([MKLocalSearchCompletion]) -> Void)?
    var onFailure: (() -> Void)?

    func completerDidUpdateResults(_ completer: MKLocalSearchCompleter) {
        onUpdate?(completer.results)
    }

    func completer(_ completer: MKLocalSearchCompleter, didFailWithError error: Error) {
        onFailure?()
    }
}
