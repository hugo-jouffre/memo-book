/// Une adresse telle qu'un service de cartes la découpe — Apple Plans, pour
/// l'autocomplétion de la feuille « Adresse postale ». Chaque morceau peut
/// manquer : une suggestion peut n'être qu'une rue sans numéro, ou une ville.
public struct ResolvedAddress: Equatable, Sendable {
    public var number: String?
    public var street: String?
    public var postalCode: String?
    public var city: String?
    /// ISO 3166-1 alpha-2, comme ``PostalAddress/country``.
    public var countryCode: String?

    public init(
        number: String? = nil,
        street: String? = nil,
        postalCode: String? = nil,
        city: String? = nil,
        countryCode: String? = nil
    ) {
        self.number = number
        self.street = street
        self.postalCode = postalCode
        self.city = city
        self.countryCode = countryCode
    }
}

public extension PostalAddress {
    /// Pose une adresse trouvée par Plans sur le brouillon.
    ///
    /// Ce que Plans ne sait pas **ne remplace rien** : une rue sans code postal
    /// garde celui qu'on avait tapé. Le pays ne se pose que s'il est livrable —
    /// sinon le menu resterait sur un code qu'il ne connaît pas ; c'est à
    /// l'écran de le dire. Sans liste, le pays se tape, et reste tel quel.
    func filled(with found: ResolvedAddress, countries: [ShippingCountry]) -> PostalAddress {
        var filled = self
        if let street = found.street?.nonEmpty {
            filled.street = [found.number?.nonEmpty, street].compactMap(\.self).joined(separator: " ")
        }
        if let postalCode = found.postalCode?.nonEmpty { filled.postalCode = postalCode }
        if let city = found.city?.nonEmpty { filled.city = city }
        if let code = found.countryCode?.uppercased(),
           let country = countries.first(where: { $0.code == code }) {
            filled.country = country.code
            filled.countryName = country.name
        }
        return filled
    }
}

private extension String {
    var nonEmpty: String? {
        let trimmed = trimmingCharacters(in: .whitespacesAndNewlines)
        return trimmed.isEmpty ? nil : trimmed
    }
}
