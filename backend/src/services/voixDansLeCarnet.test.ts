import { describe, expect, it } from "vitest";
import { composerCarnet } from "./bookComposer.js";
import { ecartDeTexte, mesurerLaFidelite, texteTouche } from "./fideliteDuRecit.js";
import { ATTRIBUTION_CLASS, HeuristicStructurer, type StructuringEntry } from "./structuring.js";
import type { PhotoRatio } from "./photoRatio.js";

/**
 * **Le texte et les prénoms, jusqu'aux pages finales** (T337-E). T317 posait les
 * prénoms avant le composeur, qui refait toutes les pages : ils en sortaient
 * comme du récit, 174 fois dans un carnet, et coupaient 11 phrases en deux.
 */
const LIEUX = ["port", "marché", "temple", "jardin", "musée", "refuge", "phare", "village"];

/** Un récit dont chaque phrase est unique : une phrase perdue ou répétée se voit. */
const recit = (nom: string, phrases: number) =>
  Array.from(
    { length: phrases },
    (_, i) =>
      `Ce jour-là ${nom} a noté le détail numéro ${i + 1}, près du ${LIEUX[i % LIEUX.length]}, avant de repartir à pied.`,
  ).join(" ");

const entry = (jour: number, overrides: Partial<StructuringEntry>): StructuringEntry => ({
  kind: "audio",
  transcript: null,
  editedByUser: false,
  title: "Une journée",
  funFact: null,
  funFactTitle: null,
  weatherKey: null,
  capturedAt: new Date(Date.UTC(2026, 3, jour, 9, overrides.narrator === "Paul" ? 30 : 0)),
  stepPlace: "Kyoto",
  photoUrl: null,
  ...overrides,
});

const photo = (jour: number, rang: number) =>
  entry(jour, { kind: "photo", narrator: "Paul", photoUrl: `https://exemple.test/${jour}-${rang}.jpg` });

async function carnet(entries: StructuringEntry[], ratio: PhotoRatio = 25) {
  const payload = await new HeuristicStructurer().structure({
    title: "Carnet",
    subtitle: null,
    authors: null,
    theme: null,
    coverPhotoUrl: null,
    entries,
    tripContext: null,
  });
  const days = composerCarnet(payload, { ratio, funFacts: true, decorations: 0 });
  return { avant: payload, apres: { ...payload, days } };
}

const pagesDe = (payload: Record<string, unknown>) =>
  (payload["days"] as Record<string, unknown>[]).flatMap((page) =>
    ["body_html", "body_html_apres"].map((champ) => (page[champ] as string | undefined) ?? ""),
  );

const ETIQUETTE = new RegExp(`<p class="${ATTRIBUTION_CLASS}">([^<]*)</p>`, "g");

describe("les prénoms dans les pages finales", () => {
  const deuxVoix = [1, 2, 3, 4].flatMap((jour) => [
    entry(jour, { narrator: "Maÿlis", transcript: recit(`Maÿlis${jour}`, 3 + jour * 2) }),
    entry(jour, { narrator: "Paul", transcript: recit(`Paul${jour}`, 12 - jour * 2) }),
    photo(jour, 1),
    photo(jour, 2),
  ]);

  it.each([0, 25, 50] as const)("restent des étiquettes, sans toucher au texte (ratio %i)", async (ratio) => {
    const { apres } = await carnet(deuxVoix, ratio);
    const html = pagesDe(apres).join("");

    expect(html).not.toMatch(/<p>(Maÿlis|Paul)<\/p>/);
    expect(html).not.toMatch(/[\u2063\u2064]/);
    expect(new Set([...html.matchAll(ETIQUETTE)].map((m) => m[1]))).toEqual(new Set(["Maÿlis", "Paul"]));
    expect(ecartDeTexte(apres, deuxVoix)).toBeNull();
    expect(mesurerLaFidelite(apres, deuxVoix).introuvables).toEqual([]);
  });

  it("nomment toujours la bonne personne", async () => {
    const { apres } = await carnet(deuxVoix);
    let voix = "";
    for (const [, nom, texte] of pagesDe(apres)
      .join("")
      .matchAll(/<p class="mb-note__qui">([^<]*)<\/p>|<p>([^<]*)<\/p>/g)) {
      if (nom) voix = nom;
      for (const [, qui] of (texte ?? "").matchAll(/(Maÿlis|Paul)\d/g)) expect(qui).toBe(voix);
    }
    expect(voix).not.toBe("");
  });

  it("ne restent jamais seuls en bas d'une page, ni ne coupent une phrase", async () => {
    const { apres } = await carnet(deuxVoix);
    for (const html of pagesDe(apres)) {
      expect(html).not.toMatch(new RegExp(`<p class="${ATTRIBUTION_CLASS}">[^<]*</p>$`));
      expect(html).not.toMatch(new RegExp(`[^.!?…]</p><p class="${ATTRIBUTION_CLASS}">`));
    }
  });

  it("gardent un prénom composé et ses signes", async () => {
    const entries = [
      entry(1, { narrator: "Anne Marie", transcript: recit("Anne", 4) }),
      entry(1, { narrator: "D'Arcy & Cie", transcript: recit("Darcy", 4), capturedAt: new Date("2026-04-01T12:00:00Z") }),
    ];
    const { apres } = await carnet(entries);
    const noms = [...pagesDe(apres).join("").matchAll(ETIQUETTE)].map((m) => m[1]!.replace(/&#39;|&#039;/g, "'"));
    expect(noms).toContain("Anne Marie");
    expect(noms).toContain("D'Arcy &amp; Cie");
  });

  it("n'apparaissent pas dans un carnet à une seule voix", async () => {
    const seule = [1, 2].map((jour) => entry(jour, { narrator: "Paul", transcript: recit(`Paul${jour}`, 9) }));
    const { apres } = await carnet(seule);
    expect(pagesDe(apres).join("")).not.toContain(ATTRIBUTION_CLASS);
    expect(ecartDeTexte(apres, seule)).toBeNull();
  });
});

describe("ecartDeTexte", () => {
  const souvenirs = [{ transcript: "On a pris le « train » de nuit. C’était long, mais beau." }];
  const pages = (...html: string[]) => ({ days: html.map((body_html) => ({ body_html })) });

  it("ne dit rien quand tout y est, à la typographie près", () => {
    expect(ecartDeTexte(pages('<p>On a pris le "train" de nuit.</p>', "<p>C'était long, mais <strong>beau</strong>.</p>"), souvenirs)).toBeNull();
  });

  it("voit une phrase oubliée", () => {
    expect(ecartDeTexte(pages("<p>On a pris le « train » de nuit.</p>"), souvenirs)).toEqual({ manquants: 5, enTrop: 0 });
  });

  it("voit une phrase imprimée deux fois", () => {
    const tout = `<p>${souvenirs[0]!.transcript}</p>`;
    expect(ecartDeTexte(pages(tout, "<p>On a pris le « train » de nuit.</p>"), souvenirs)).toEqual({ manquants: 0, enTrop: 7 });
  });

  it("voit un mot changé", () => {
    expect(ecartDeTexte(pages("<p>On a pris le « bus » de nuit. C’était long, mais beau.</p>"), souvenirs)).toEqual({ manquants: 1, enTrop: 1 });
  });
});

describe("le composeur sans modèle", () => {
  it("n'accuse personne pour une journée sans récit", async () => {
    const entries = [entry(1, { narrator: "Paul", transcript: recit("Paul", 5) }), photo(2, 1)];
    const { avant } = await carnet(entries);
    expect(pagesDe(avant).join("")).toContain("sans récit");
    expect(mesurerLaFidelite(avant, entries).introuvables).toEqual([]);
    expect(ecartDeTexte(avant, entries)).toBeNull();
  });

  it("garde tout d'une phrase plus longue qu'un paragraphe", async () => {
    const souffle = `On marche ${Array.from({ length: 90 }, (_, i) => `pas${i}`).join(" ")} et on arrive.`;
    const entries = [entry(1, { narrator: "Paul", transcript: souffle })];
    const { avant, apres } = await carnet(entries);
    expect(ecartDeTexte(avant, entries)).toBeNull();
    expect(ecartDeTexte(apres, entries)).toBeNull();
  });

  it("répare un carnet dont le modèle a oublié, changé ou répété un passage", async () => {
    const entries = [1, 2, 3].map((jour) => entry(jour, { narrator: "Paul", transcript: recit(`Paul${jour}`, 6) }));
    const { avant } = await carnet(entries);
    expect(texteTouche(avant, entries)).toBe(false);

    const days = avant["days"] as Record<string, unknown>[];
    const premiere = days[0]!["body_html"] as string;
    const abimes = [
      days.slice(1),
      [...days, days[0]!],
      [{ ...days[0]!, body_html: premiere.replace("noté", "écrit") }, ...days.slice(1)],
      [{ ...days[0]!, body_html: premiere.replace("a noté le détail", "le détail a noté") }, ...days.slice(1)],
    ];
    for (const pages of abimes) expect(texteTouche({ ...avant, days: pages }, entries)).toBe(true);
  });

  it("ne s'alarme pas des signes que le HTML écrit autrement", async () => {
    const entries = [entry(1, { narrator: "Paul", transcript: "L'hôtel \"Chez R&B\" coûte < 40 € : une cœur-de-ville à 1 250 m." })];
    const { avant, apres } = await carnet(entries);
    expect(texteTouche(avant, entries)).toBe(false);
    expect(texteTouche(apres, entries)).toBe(false);
  });
});
