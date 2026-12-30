import MemoBookCore
import MemoBookDesign
import SwiftUI

/// **L'icône de connexion de l'accueil** (T329) : barrée et grise sans réseau,
/// le nombre de messages en attente sur son coin, verte quand tout est arrivé.
///
/// Elle est discrète, donc elle s'explique : la toucher ouvre sa phrase sous la
/// salutation, et VoiceOver lit cette phrase au lieu d'un nom d'icône.
struct HomeConnectionButton: View {
    let connection: HomeConnection
    let onTap: () -> Void

    var body: some View {
        Button(action: onTap) {
            Image(brand: isOffline ? "IconWifiOff" : "IconWifi")
                .resizable()
                .renderingMode(.template)
                .scaledToFit()
                .frame(width: MemoBookSpacing.contentIcon, height: MemoBookSpacing.contentIcon)
                .foregroundStyle(tint)
                .frame(width: MemoBookSpacing.minimumTapTarget, height: MemoBookSpacing.minimumTapTarget)
                .overlay(alignment: .topTrailing) { badge }
                .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .accessibilityLabel(connection.spokenMessage)
    }

    @ViewBuilder
    private var badge: some View {
        if let count = connection.badge {
            Text(count)
                .font(MemoBookFont.caption)
                .monospacedDigit()
                .foregroundStyle(MemoBookColor.onAction)
                .padding(.horizontal, 5)
                .frame(minWidth: 18, minHeight: 18)
                .background(MemoBookColor.ink, in: .capsule)
                // Le cercle vit sur le coin d'une icône de taille fixe : aux
                // tailles accessibles, il la recouvrirait. La phrase, elle,
                // dit le nombre en grand.
                .dynamicTypeSize(...DynamicTypeSize.xLarge)
        }
    }

    private var isOffline: Bool {
        if case .offline = connection { true } else { false }
    }

    private var tint: Color {
        switch connection {
        case .offline: MemoBookColor.gray
        case .catchingUp: MemoBookColor.ink
        case .restored: MemoBookColor.valid
        }
    }
}
