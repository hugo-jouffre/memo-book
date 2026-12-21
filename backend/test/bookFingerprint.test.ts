import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  BOOK_LAYOUT_VERSION,
  FINGERPRINT_MEMO_SELECT,
  fingerprintOf,
} from "../src/services/bookFingerprint.js";

/**
 * L'empreinte d'un carnet (`services/bookFingerprint.ts`) face à une colonne
 * ajoutée après coup : les contours des photos (21/12/2026).
 *
 * Éteints, ils ne doivent rien changer à l'empreinte d'un carnet déjà composé
 * — sinon chaque aperçu se recomposerait à sa prochaine ouverture, pour un
 * réglage que personne n'a touché. Allumés, ils la changent, comme n'importe
 * quel réglage.
 */
type Entree = Parameters<typeof fingerprintOf>[0];

const carnet: Entree["memo"] = {
  title: "Rome 2026",
  subtitle: null,
  authors: null,
  bookTitle: null,
  theme: null,
  startDate: new Date("2026-08-26T00:00:00.000Z"),
  endDate: null,
  coverPhotoUrl: null,
  styleKey: null,
  destinationName: "Italie",
  destinationCountryCode: "IT",
  destinationCity: null,
  tripContext: null,
  targetPageCount: 60,
  photoTextRatio: 50,
  funFactsEnabled: true,
  quizEnabled: true,
  rulesEnabled: true,
  photoFramesEnabled: true,
  freeZonesEnabled: true,
  crosswordEnabled: true,
  decorationQuota: 2,
  fontDisplay: "Playfair Display",
  fontTitle: "Hansley",
  fontHand: "Gloria Hallelujah",
  fontFacts: "Playfair Display",
  coverFront: null,
  coverBack: null,
};

const lignes = {
  entries: { count: 4, lastChange: "2026-12-20T10:00:00.000Z" },
  steps: { count: 2, lastChange: "2026-12-20T09:00:00.000Z" },
  coverPhotos: { count: 0, lastChange: null },
};

/** L'empreinte telle qu'elle se calculait avant la colonne : la même recette, sans elle. */
function empreinteDAvant(memo: Entree["memo"]): string {
  const colonnes = Object.fromEntries(
    (Object.keys(FINGERPRINT_MEMO_SELECT) as (keyof Entree["memo"])[])
      .filter((key) => key !== "photoFramesEnabled")
      .map((key) => {
        const value = memo[key];
        return [key, value instanceof Date ? value.toISOString() : (value ?? null)];
      }),
  );
  return createHash("sha256")
    .update(JSON.stringify({ layout: BOOK_LAYOUT_VERSION, memo: colonnes, ...lignes }))
    .digest("hex");
}

describe("l'empreinte du carnet et les contours des photos", () => {
  it("garde, contours allumés comme avant, l'empreinte qu'avait le carnet avant la colonne", () => {
    expect(fingerprintOf({ memo: carnet, ...lignes })).toBe(empreinteDAvant(carnet));
  });

  it("change quand on retire les contours, et revient quand on les remet", () => {
    const allumes = fingerprintOf({ memo: carnet, ...lignes });
    const eteints = fingerprintOf({ memo: { ...carnet, photoFramesEnabled: false }, ...lignes });
    expect(eteints).not.toBe(allumes);
    expect(fingerprintOf({ memo: { ...carnet, photoFramesEnabled: true }, ...lignes })).toBe(allumes);
  });

  it("suit toujours les autres réglages, contours allumés", () => {
    const avant = fingerprintOf({ memo: carnet, ...lignes });
    expect(fingerprintOf({ memo: { ...carnet, rulesEnabled: false }, ...lignes })).not.toBe(avant);
  });
});
