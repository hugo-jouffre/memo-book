import { describe, expect, it } from "vitest";
import { serializeTripStep } from "./appSerializers.js";

type Step = Parameters<typeof serializeTripStep>[0];

const step = (fields: Partial<Step>) =>
  serializeTripStep(
    { id: "etape", number: 4, placeName: null, destinationName: null, entries: [], ...fields } as unknown as Step,
    [],
  );

/** T351 : « Etape n°4 » ne doit rester que quand on ne sait rien de mieux. */
describe("le nom d'une étape sans lieu", () => {
  it("prend le titre de son premier récit titré, jamais celui d'une photo", () => {
    const served = step({
      destinationName: "Indonésie",
      entries: [
        { id: "photo", kind: "photo", suggestedTitle: "Une photo" },
        { id: "muet", kind: "audio", suggestedTitle: "  " },
        { id: "recit", kind: "audio", suggestedTitle: " Une nuit sous l'orage " },
      ],
    });
    expect(served.fallbackTitle).toBe("Une nuit sous l'orage");
    // Le lieu reste vide : il nourrit la relance et la météo.
    expect(served.placeName).toBeNull();
  });

  it("prend le pays quand aucun récit n'a de titre", () => {
    expect(step({ destinationName: "Pérou" }).fallbackTitle).toBe("Pérou");
  });

  it("se tait quand le lieu est connu, ou qu'on ne sait rien", () => {
    const entries = [{ id: "recit", kind: "audio", suggestedTitle: "Une nuit sous l'orage" }];
    expect(step({ placeName: "Ubud", entries }).fallbackTitle).toBeNull();
    expect(step({}).fallbackTitle).toBeNull();
  });
});
