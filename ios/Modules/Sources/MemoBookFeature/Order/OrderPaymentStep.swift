import MemoBookCore
import MemoBookDesign
import SwiftUI

/// Étape 6 — par quoi on paie, où ça va, et combien.
///
/// « Payer » enregistre la commande en brouillon **puis ouvre la feuille
/// Stripe**, et ne passe à la confirmation qu'une fois le paiement accepté.
/// Voir ``OrderModel/pay()``, qui tient les trois chemins possibles.
///
/// **Le moyen de paiement se choisit dans la feuille de Stripe** (01/10/2026).
/// L'étape affichait une carte dessinée et une feuille de choix — cartes
/// fabriquées par l'app, Apple Pay —, et rien de ce choix n'arrivait à Stripe.
/// La feuille, elle, montre les cartes enregistrées du compte, en accepte une
/// nouvelle, et propose Apple Pay quand l'identifiant marchand est posé.
struct OrderPaymentStep: View {
    let model: OrderModel

    /// La notice « aucun rendu » à amener sous les yeux quand elle apparaît :
    /// en très grand texte, elle tombe sous le pli, et le geste semblerait
    /// encore ne rien faire.
    @State private var scrollTarget: Int?

    /// L'identifiant de défilement de la notice. Un seul repère dans l'étape.
    private static let missingRenderNotice = 1

    var body: some View {
        OrderStepLayout(scrollTarget: $scrollTarget) {
            OrderSectionHeader(title: BookCopy.Order.Payment.title)

            method

            address

            OrderPriceRow(
                label: BookCopy.Order.Payment.total,
                amount: model.quote?.total,
                isProminent: true
            )

            if let message = model.paymentError {
                ErrorBanner(message: message)
            }

            // « Payer » sans carnet composé (T224) : la cause et la sortie, en
            // réponse au geste — rien n'a raté, d'où l'information et non le
            // bandeau d'erreur. Voir ``OrderModel/isMissingRender``.
            if model.isMissingRender {
                BrandNotice(BookCopy.Order.Payment.noRender, tone: .information)
                    .id(Self.missingRenderNotice)
                    .transition(.opacity.combined(with: .move(edge: .bottom)))
            }
        } actions: {
            BrandButton(
                BookCopy.Order.Payment.cta,
                isLoading: model.isSubmitting,
                waitingTitle: model.isConfirmingPayment ? LongWaitCopy.payment : nil,
                fillsWidth: true
            ) {
                Task { await model.pay() }
            }
            .disabled(!model.canContinue || model.isSubmitting)
        }
        .animation(.snappy(duration: 0.25), value: model.isMissingRender)
        .onChange(of: model.isMissingRender) { _, isMissing in
            if isMissing { scrollTarget = Self.missingRenderNotice }
        }
    }

    // MARK: Le moyen de paiement

    private var method: some View {
        BrandNotice(BookCopy.Order.Payment.inStripeSheet)
    }

    // MARK: L'adresse

    private var address: some View {
        VStack(alignment: .leading, spacing: MemoBookSpacing.xs) {
            Text(BookCopy.Order.Payment.address)
                .font(MemoBookFont.h2)
                .foregroundStyle(MemoBookColor.ink)

            VStack(alignment: .leading, spacing: 2) {
                Text(model.draft.shipping.name)
                    .font(MemoBookFont.bodySemibold)
                    .foregroundStyle(MemoBookColor.ink)

                Text(formattedAddress)
                    .font(MemoBookFont.body)
                    .foregroundStyle(MemoBookColor.inkMuted)
                    .fixedSize(horizontal: false, vertical: true)
                    .multilineTextAlignment(.leading)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(MemoBookSpacing.s)
            .background(
                MemoBookColor.surface,
                in: .rect(cornerRadius: MemoBookSpacing.controlCornerRadius)
            )
            .overlay {
                RoundedRectangle(cornerRadius: MemoBookSpacing.controlCornerRadius)
                    .strokeBorder(MemoBookColor.hairline, lineWidth: 1)
            }
            .accessibilityElement(children: .combine)
        }
    }

    /// « 7 Rue Simon Fryd, Lyon, FRANCE 69007 ». Le pays s'écrit en toutes
    /// lettres — le code ISO est ce que la base garde, pas ce qui se lit.
    private var formattedAddress: String {
        let shipping = model.draft.shipping
        let country = model.context?.countries
            .first { $0.code == shipping.country }?
            .name ?? shipping.country

        return [shipping.line1, shipping.line2, shipping.city, "\(country) \(shipping.postalCode)"]
            .compactMap { $0 }
            .filter { !$0.trimmingCharacters(in: .whitespaces).isEmpty }
            .joined(separator: ", ")
    }
}
