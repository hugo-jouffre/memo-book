import MemoBookDesign
import SwiftUI
import WidgetKit

/// **L'extension widget de MemoBook** : une cible, deux usages.
///
/// | Ce qu'on y trouve | Ticket | Où ça se voit |
/// |---|---|---|
/// | ``RecordingLiveActivity`` | T323 | la Dynamic Island et l'écran verrouillé **pendant** qu'on parle |
/// | ``TellSomethingWidget`` | T324 | l'écran d'accueil et l'écran verrouillé, pour **commencer** à parler |
///
/// Les deux dans la même cible, et c'est tout l'intérêt de les avoir faits
/// ensemble : une extension widget est une cible Xcode, un bundle, un profil
/// de signature et un groupe d'app. En ouvrir deux pour deux tuiles aurait
/// coûté deux fois ce prix-là pour rien.
///
/// ## Ce que cette extension est, et ce qu'elle n'est pas
///
/// 🔴 **Elle n'enregistre rien.** Un widget ne peut pas ouvrir le micro : il
/// n'a ni session audio, ni mode d'arrière-plan, ni le droit de tourner plus
/// de quelques secondes. ``TellSomethingWidget`` **ouvre l'app** sur la feuille
/// bleue, qui s'enregistre toute seule à l'ouverture — un appui, et on parle.
/// C'est aussi ce que fait Dictaphone, et pour les mêmes raisons.
///
/// ⚠️ **Elle ne lie que `MemoBookDesign`** (et `MemoBookCore` derrière lui).
/// Pas `MemoBookFeature`, qui tirerait le SDK Google et celui de Stripe dans
/// un processus qui dispose d'une poignée de mégaoctets. Tout ce que les deux
/// côtés doivent partager vit donc dans `Core` : ``RecordingActivity``,
/// ``CurrentTripSnapshot``.
@main
struct MemoBookWidgetsBundle: WidgetBundle {
    init() {
        // Les polices de la marque sont des ressources du module design,
        // enregistrées auprès de CoreText au premier usage — et
        // **l'enregistrement est par processus**. Celui de l'app ne vaut pas
        // ici : sans cet appel, Sora et General Sans tomberaient sur la police
        // du système, et la tuile ne ressemblerait plus à l'app.
        BrandFonts.registerIfNeeded()
    }

    var body: some Widget {
        TellSomethingWidget()
        RecordingLiveActivity()
    }
}
