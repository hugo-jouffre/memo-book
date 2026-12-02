import ActivityKit
import MemoBookCore
import MemoBookDesign
import SwiftUI
import WidgetKit

/// **La forme d'onde de MemoBook dans la Dynamic Island** (T323, Hugo,
/// 08/11/2026), et sur l'écran verrouillé par la même occasion : ActivityKit
/// ne sait pas faire l'un sans l'autre, et c'est heureux — l'écran verrouillé
/// est le seul endroit où la frise a de la place.
///
/// ## Trois tailles, et elles ne disent pas la même chose
///
/// | Où | Ce qu'on y voit | Pourquoi |
/// |---|---|---|
/// | **pastille compacte** — le quotidien | le chrono à gauche, la frise à droite | les deux choses qu'on vient vérifier : ça tourne depuis combien de temps, et le micro entend-il |
/// | **îlot déplié** — appui long | le voyage, le chrono, la frise en grand | il y a la place de nommer ce qu'on raconte |
/// | **minimale** — une autre activité occupe l'îlot | le voyant du micro | il n'y a de place que pour un point |
///
/// 🔴 **Rien ici n'arrête l'enregistrement, et ça n'a pas été oublié.** Un
/// bouton dans l'îlot demanderait un `LiveActivityIntent` qui rendrait la main
/// à l'app pour qu'elle referme le micro — faisable, mais il décide du sort
/// d'un souvenir depuis un endroit où l'on ne voit ni le crédit du jour, ni la
/// conversation où le vocal va se poser, ni la corbeille qui le jette. Un
/// appui sur l'îlot ouvre l'app, qui montre tout cela. C'est la ligne à
/// reprendre le jour où Hugo veut couper sans déverrouiller.
struct RecordingLiveActivity: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: RecordingActivityAttributes.self) { context in
            LockScreenRecording(tripName: context.attributes.tripName, state: context.state)
                // Le crème de la marque jusque sur l'écran verrouillé : c'est
                // la seule surface du système qu'on peut encore teinter, et
                // une activité grise au milieu du papier de l'app se lirait
                // comme celle d'une autre app.
                .activityBackgroundTint(MemoBookColor.background)
                .activitySystemActionForegroundColor(MemoBookColor.ink)
        } dynamicIsland: { context in
            DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    HStack(spacing: 6) {
                        RecordingDot(isPaused: context.state.isPaused)
                        Text(RecordingActivity.Copy.title(tripName: context.attributes.tripName))
                            .font(MemoBookFont.tagline)
                            .foregroundStyle(MemoBookColor.onAction)
                            .lineLimit(1)
                    }
                    .padding(.leading, 4)
                }
                DynamicIslandExpandedRegion(.trailing) {
                    RecordingClock(state: context.state)
                        .font(MemoBookFont.bodySemibold)
                        .foregroundStyle(MemoBookColor.onAction)
                        .padding(.trailing, 4)
                }
                DynamicIslandExpandedRegion(.bottom) {
                    VStack(alignment: .leading, spacing: 6) {
                        IslandWaveform(state: context.state)
                            .frame(maxWidth: .infinity)
                        Text(RecordingActivity.Copy.status(isPaused: context.state.isPaused))
                            .font(MemoBookFont.caption)
                            .foregroundStyle(MemoBookColor.onAction.opacity(0.6))
                    }
                    .padding(.horizontal, 4)
                }
            } compactLeading: {
                RecordingClock(state: context.state)
                    .font(MemoBookFont.caption)
                    // Les chiffres ne dansent pas : sans chasse fixe, la
                    // pastille change de largeur à chaque seconde, et l'îlot
                    // entier tremble.
                    .monospacedDigit()
                    .foregroundStyle(MemoBookColor.onAction)
            } compactTrailing: {
                // ⚠️ **Une largeur explicite.** La frise se mesure avant de se
                // dessiner (voir ``BrandWaveform``) : sans cadre, la pastille
                // lui propose ce qu'elle veut, et le nombre de barres change
                // d'un téléphone à l'autre. Quarante-quatre points, soit onze
                // barres de deux points — ce que la pastille tient sans
                // pousser le chrono dehors.
                IslandWaveform(state: context.state)
                    .frame(width: 44)
            } minimal: {
                RecordingDot(isPaused: context.state.isPaused)
            }
            // Pas de `widgetURL` : un appui ouvre l'app telle qu'elle est, et
            // c'est exactement ce qu'on veut. Un lien `memobook://record`
            // ouvrirait une **seconde** feuille d'enregistrement par-dessus
            // celle qui tourne — deux enregistreurs pour un micro.
        }
    }
}

// MARK: - Les pièces

/// La frise, aux mesures de l'îlot.
///
/// Le vert clair et non le vert d'action : l'îlot est noir, et le vert foncé
/// de la marque y disparaîtrait. Le rouge du voyant est à côté, il dit déjà
/// que ça enregistre ; la frise, elle, dit ce que le micro entend.
private struct IslandWaveform: View {
    let state: RecordingActivityAttributes.ContentState

    var body: some View {
        BrandWaveform(
            live: RecordingActivity.padded(state.levels),
            size: .island,
            isDimmed: state.isPaused,
            tint: MemoBookColor.actionLight
        )
    }
}

/// Le chrono : il court tout seul, ou il est figé.
///
/// ⚠️ **Tant que ça tourne, aucune mise à jour ne l'alimente.** L'activité ne
/// porte que la date dont il part, et le système compte à l'image — voir
/// ``RecordingActivity/countingFrom(elapsed:now:)``. C'est ce qui permet de
/// garder le budget de rafraîchissement pour la frise, la seule chose qu'une
/// horloge ne sait pas deviner.
private struct RecordingClock: View {
    let state: RecordingActivityAttributes.ContentState

    var body: some View {
        if let from = state.countingFrom, !state.isPaused {
            // Vingt-quatre heures : la borne haute du décompte. Personne ne
            // raconte vingt-quatre heures d'affilée, et une borne basse
            // figerait le chrono au mauvais moment.
            Text(
                timerInterval: from...from.addingTimeInterval(24 * 60 * 60),
                countsDown: false,
                showsHours: false
            )
        } else {
            Text(RecordingActivity.Copy.elapsedLabel(state.pausedAt ?? 0))
        }
    }
}

/// Le voyant du micro. Rouge, comme Dictaphone — c'est la convention d'iOS, et
/// ``MemoBookColor/recording`` existe pour ça.
private struct RecordingDot: View {
    let isPaused: Bool

    var body: some View {
        Group {
            if isPaused {
                Image(systemName: "pause.fill")
                    .foregroundStyle(MemoBookColor.onAction.opacity(0.6))
            } else {
                Circle().fill(MemoBookColor.recording)
            }
        }
        .frame(width: 10, height: 10)
        // Il ne dit rien de plus que le texte d'état à côté de lui.
        .accessibilityHidden(true)
    }
}

/// Ce que l'écran verrouillé montre. La même chose que l'îlot déplié, sur le
/// papier crème de la marque — donc à l'encre, et non en blanc.
private struct LockScreenRecording: View {
    let tripName: String?
    let state: RecordingActivityAttributes.ContentState

    var body: some View {
        HStack(spacing: MemoBookSpacing.snug) {
            VStack(alignment: .leading, spacing: 6) {
                HStack(spacing: 6) {
                    RecordingDot(isPaused: state.isPaused)
                        .foregroundStyle(MemoBookColor.inkMuted)
                    Text(RecordingActivity.Copy.title(tripName: tripName))
                        .font(MemoBookFont.sectionTitle)
                        .foregroundStyle(MemoBookColor.ink)
                        .lineLimit(1)
                }
                Text(RecordingActivity.Copy.status(isPaused: state.isPaused))
                    .font(MemoBookFont.caption)
                    .foregroundStyle(MemoBookColor.inkMuted)
            }

            Spacer(minLength: MemoBookSpacing.xs)

            VStack(alignment: .trailing, spacing: 6) {
                RecordingClock(state: state)
                    .font(MemoBookFont.bodySemibold)
                    .monospacedDigit()
                    .foregroundStyle(MemoBookColor.ink)
                BrandWaveform(
                    live: RecordingActivity.padded(state.levels),
                    size: .bar,
                    isDimmed: state.isPaused,
                    tint: MemoBookColor.action
                )
                .frame(width: 86)
            }
        }
        .padding(.horizontal, MemoBookSpacing.s)
        .padding(.vertical, MemoBookSpacing.snug)
    }
}
