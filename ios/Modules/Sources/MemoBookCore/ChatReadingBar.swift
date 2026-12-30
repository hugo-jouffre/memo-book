import CoreGraphics

/// **Quand la barre d'envoi peut s'effacer** pendant qu'on remonte lire le fil
/// (T289, T339).
///
/// La barre tient sa place sous le fil. Quand elle part, il reste d'autant
/// moins à défiler jusqu'en bas ; quand elle revient, d'autant plus. Effacée
/// trop près du bas, elle ramenait donc le fil **en bas** à elle seule : on l'y
/// croyait revenu, elle reparaissait, le geste continuait, elle repartait.
/// Mesuré le 29/12/2026 : trois allers-retours en un quart de seconde pour un
/// seul geste lent, et le fil qui saute à chacun — « le défilement part en
/// vrille, et l'écran cligne ».
///
/// Elle ne part donc que s'il reste, **une fois partie**, de quoi être encore
/// loin du bas. Un fil trop court pour ça garde sa barre.
public enum ChatReadingBar {
    /// Ce qui peut rester sous l'écran en étant encore « en bas » : le rebond
    /// d'un doigt qui s'arrête ne fait pas paraître la pastille.
    public static let bottomTolerance: CGFloat = 32

    /// De combien il faut remonter pour que la barre s'efface : un geste franc
    /// décide, un tremblement de doigt non.
    public static let hideDistance: CGFloat = 60

    /// De combien il faut redescendre pour qu'elle revienne. 40 et non 20 : à
    /// vingt points, le rebond d'un doigt qui s'arrête suffisait.
    public static let revealDistance: CGFloat = 40

    public static func isAtBottom(gap: CGFloat) -> Bool { gap <= bottomTolerance }

    /// - Parameters:
    ///   - gap: ce qui reste à défiler sous l'écran, la barre étant là.
    ///   - footerHeight: la place que son départ rend au fil.
    ///
    /// ``revealDistance`` en plus de la tolérance : pour la faire revenir, il
    /// faut vraiment redescendre, pas seulement trembler.
    public static func canHide(gap: CGFloat, footerHeight: CGFloat) -> Bool {
        gap - footerHeight >= bottomTolerance + revealDistance
    }
}
