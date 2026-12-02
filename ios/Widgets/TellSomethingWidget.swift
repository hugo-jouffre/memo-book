import MemoBookCore
import MemoBookDesign
import SwiftUI
import WidgetKit

/// **Le widget qui enregistre un vocal** (T324, Hugo, 08/11/2026 — « un
/// widget qui enregistre un vocal, ajouté tout seul au voyage en cours »).
///
/// Un appui, et on parle. Pas de choix de voyage, pas de titre à saisir : la
/// même promesse que le gros bouton de l'accueil, depuis l'écran d'accueil du
/// téléphone.
///
/// ## 🔴 Il n'enregistre pas lui-même, et il ne peut pas
///
/// Un widget n'a ni session audio, ni mode d'arrière-plan, ni le droit de
/// tourner plus de quelques secondes : le micro lui est fermé par
/// construction. Il **ouvre l'app** sur la feuille bleue, qui s'enregistre
/// d'elle-même à l'ouverture depuis le 14/09/2026 — « on appuie une fois, pas
/// deux » (``RecordingSheet``). Du point de vue du voyageur, le résultat est
/// celui du ticket : il touche la tuile, il raconte.
///
/// C'est aussi ce que fait Dictaphone. Un widget qui ouvrirait le micro sans
/// ouvrir l'app serait un micro qu'on ne peut pas voir couper.
///
/// ## Ce que le lien porte, et ce qu'il ne porte pas
///
/// ⚠️ **Le lien ne nomme aucun voyage** (`memobook://record`), et c'est
/// délibéré. L'instantané que la tuile affiche peut dater de trois semaines —
/// WidgetKit redessine quand il veut, et l'app n'est pas toujours là pour le
/// rafraîchir. C'est donc l'app qui choisit la destination au moment de
/// l'envoi, sur l'accueil qu'elle vient de relire : le même voyage que le
/// vocal du gros bouton. La tuile ne fait que **nommer** ce qu'elle croit
/// savoir, pour qu'on sache où ça va avant d'appuyer.
///
/// Et si elle ne sait rien — groupe d'app inaccessible, app jamais ouverte —
/// elle dit « Raconter » sans nommer de voyage, et marche quand même.
struct TellSomethingWidget: Widget {
    var body: some WidgetConfiguration {
        // L'identifiant vient de `MemoBookCore` : l'app s'en sert pour
        // demander un redessin, l'extension pour déclarer sa tuile. Deux
        // chaînes écrites séparément divergeraient un jour, et ce jour-là la
        // tuile cesserait de se rafraîchir sans rien dire.
        StaticConfiguration(kind: WidgetKind.tellSomething, provider: TellSomethingProvider()) { entry in
            TellSomethingView(trip: entry.trip)
                .widgetURL(URL(string: "memobook://record"))
        }
        .configurationDisplayName("Raconter")
        .description("Un appui, et tu racontes. Le souvenir se range dans ton carnet en cours.")
        // Deux tailles, et chacune pour un moment. La petite tuile vit sur
        // l'écran d'accueil ; la ronde vit sur **l'écran verrouillé**, c'est-à-dire
        // à portée sans déverrouiller — là où l'on est quand on veut raconter
        // quelque chose en marchant.
        //
        // Pas de `systemMedium` : une tuile deux fois plus large porterait deux
        // fois le même bouton, ou bien une liste de voyages à choisir, et
        // choisir est exactement ce que cette tuile promet d'éviter.
        .supportedFamilies([.systemSmall, .accessoryCircular])
    }
}

// MARK: - Ce que la tuile lit

struct TellSomethingEntry: TimelineEntry, Sendable {
    let date: Date
    let trip: CurrentTripSnapshot?
}

/// **Aucune chronologie**, et c'est le bon usage ici.
///
/// Le contenu de cette tuile ne dépend pas de l'heure : il change quand le
/// voyage en cours change, c'est-à-dire quand l'app le dit. Elle rend donc une
/// seule entrée en `.never`, et c'est `WidgetCenter.shared.reloadAllTimelines()`
/// — appelé par l'accueil quand l'instantané bouge — qui la redessine. Une
/// chronologie à intervalles dépenserait le budget de rafraîchissement du
/// téléphone pour redessiner la même tuile.
struct TellSomethingProvider: TimelineProvider {
    func placeholder(in context: Context) -> TellSomethingEntry {
        // Le gabarit que le système floute pendant qu'il charge : sans voyage,
        // donc dans la forme la plus courte. Une fausse ville ici
        // dessinerait une tuile plus large que la vraie.
        TellSomethingEntry(date: .now, trip: nil)
    }

    func getSnapshot(in context: Context, completion: @escaping (TellSomethingEntry) -> Void) {
        completion(TellSomethingEntry(date: .now, trip: CurrentTripStore().read()))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<TellSomethingEntry>) -> Void) {
        let entry = TellSomethingEntry(date: .now, trip: CurrentTripStore().read())
        completion(Timeline(entries: [entry], policy: .never))
    }
}

// MARK: - Le dessin

private struct TellSomethingView: View {
    let trip: CurrentTripSnapshot?

    @Environment(\.widgetFamily) private var family

    var body: some View {
        switch family {
        case .accessoryCircular:
            circular
        default:
            small
        }
    }

    /// La petite tuile : le disque vert, le verbe, et le voyage en dessous.
    ///
    /// Le vert d'action, et non le lime : **le lime ne dit que l'abonnement**
    /// (`ios/CLAUDE.md`, § Design system). Raconter est l'action du produit,
    /// elle porte la couleur de toutes les autres.
    private var small: some View {
        VStack(spacing: MemoBookSpacing.xs) {
            ZStack {
                Circle().fill(MemoBookColor.action)
                Image(systemName: "mic.fill")
                    .font(.system(size: 22, weight: .semibold))
                    .foregroundStyle(MemoBookColor.onAction)
            }
            .frame(width: 54, height: 54)

            VStack(spacing: 2) {
                Text("Raconter")
                    .font(MemoBookFont.buttonSmall)
                    .foregroundStyle(MemoBookColor.ink)
                Text(subtitle)
                    .font(MemoBookFont.caption)
                    .foregroundStyle(MemoBookColor.inkMuted)
                    .lineLimit(1)
                    // Une ville longue se resserre plutôt que de se faire
                    // couper par trois points : « Saint-Jacques-de-… » ne dit
                    // plus où l'on est.
                    .minimumScaleFactor(0.8)
            }
            .multilineTextAlignment(.center)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .containerBackground(MemoBookColor.background, for: .widget)
    }

    /// La tuile ronde de l'écran verrouillé. Le système la rend en monochrome :
    /// aucune couleur de marque n'y survivrait, et c'est pour ça qu'on ne lui
    /// en donne pas — seulement le pictogramme, dans le fond que le système
    /// fournit.
    private var circular: some View {
        ZStack {
            AccessoryWidgetBackground()
            Image(systemName: "mic.fill")
                .font(.system(size: 20, weight: .semibold))
        }
        .containerBackground(Color.clear, for: .widget)
        .accessibilityLabel("Raconter un souvenir")
    }

    /// Sous le verbe : le voyage, quand on le connaît.
    ///
    /// Sans voyage, la promesse plutôt qu'un vide — et au présent, parce que
    /// l'app rangera le souvenir même si cette tuile n'a jamais su où.
    private var subtitle: String {
        trip?.name ?? "dans ton carnet"
    }
}
