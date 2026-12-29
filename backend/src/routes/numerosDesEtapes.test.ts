import { describe, expect, it } from "vitest";
import { cardStepNumber } from "./chatSerializers.js";

type Entry = Parameters<typeof cardStepNumber>[0];

const entry = (fields: Partial<Entry>) =>
  ({ status: "ready", redactionStatus: "ready", step: { number: 12 }, ...fields }) as unknown as Entry;

/** T350 : la fiche du fil porte le numéro de l'accueil du voyage. */
describe("le numéro d'étape d'une fiche", () => {
  it("est celui de son étape, que la mise en forme ait réussi ou non", () => {
    expect(cardStepNumber(entry({}))).toBe(12);
    expect(cardStepNumber(entry({ redactionStatus: "failed" }))).toBe(12);
  });

  // Le vocal est encore rattaché à l'étape où le voyage en était.
  it("se tait tant que le texte n'est pas là", () => {
    expect(cardStepNumber(entry({ status: "pending" }))).toBeNull();
    expect(cardStepNumber(entry({ redactionStatus: "processing" }))).toBeNull();
  });

  it("se tait quand le souvenir n'a pas d'étape", () => {
    expect(cardStepNumber(entry({ step: null }))).toBeNull();
  });
});
