import MemoBookCore
import MemoBookDesign
import SwiftUI

/// « La carte sera bientôt disponible » (T343) : ce que l'app montre en
/// attendant la carte du voyage (T33).
///
/// **Rien n'y dépend du voyage ni du réseau.** L'image est la même pour tous —
/// un archipel sans nom, pour ne pas faire croire que c'est le trajet du
/// voyageur —, et l'écran s'ouvre donc aussi hors ligne. Elle est dessinée par
/// `ios/Tools/make-map-teaser.mts`, avec le moteur des cartes du carnet.
struct MapComingSoonView: View {
    var body: some View {
        ScrollView {
            VStack(spacing: MemoBookSpacing.m) {
                BrandScreenHeader(title: MapCopy.title) { EmptyView() }

                Image(brand: "IllustrationMapTeaser")
                    .resizable()
                    .scaledToFit()
                    .clipShape(.rect(cornerRadius: MemoBookSpacing.largeCornerRadius))
                    // Elle ne dit rien que le titre ne dise déjà.
                    .accessibilityHidden(true)

                VStack(spacing: MemoBookSpacing.xs) {
                    Text(MapCopy.soon)
                        .font(MemoBookFont.h1)
                        .foregroundStyle(MemoBookColor.ink)
                        .accessibilityAddTraits(.isHeader)
                    Text(MapCopy.soonDetail)
                        .font(MemoBookFont.body)
                        .foregroundStyle(MemoBookColor.inkMuted)
                }
                .multilineTextAlignment(.center)
                .fixedSize(horizontal: false, vertical: true)
            }
            .padding(.horizontal, MemoBookSpacing.screenMargin)
            .padding(.bottom, MemoBookSpacing.l)
        }
        .scrollBounceBehavior(.basedOnSize)
        .background(MemoBookColor.background.ignoresSafeArea())
        .brandHiddenNavigationBar()
        .environment(\.colorScheme, .light)
    }
}

#Preview("La carte, bientôt") {
    NavigationStack { MapComingSoonView() }
}
