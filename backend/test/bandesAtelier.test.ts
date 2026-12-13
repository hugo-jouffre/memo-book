import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";

/**
 * **Deux photos côte à côte ne sont pas posées à la règle** (Paul, 13/12/2026 —
 * retour de Gaëlle : « on manque un peu de folie […] des photos qui se
 * chevauchent entre elles, qui se désalignent légèrement parfois »).
 *
 * Sur la V6 de son carnet, les 11 paires de photos côte à côte avaient leurs
 * centres à la même hauteur au point près 10 fois, et aucune ne se
 * chevauchait. Dans le carnet de Maÿlis, la moitié des paires sont décalées
 * de 5 à 19 pt et 3 paires sur 16 se chevauchent (4 % en médiane).
 *
 * Ce que le composeur décide (`desalignerBandes`) ; ce que le gabarit en
 * dessine est tenu par `visual/bandeDesalignee.test.ts`.
 */
const require = createRequire(import.meta.url);
type Photo = { url: string; angle?: number; decalage?: number; devant?: boolean };
type Jour = Record<string, unknown> & { photos: Photo[]; bande_chevauche?: number };
const M = require("../../MemoBook Generator/public/mise-en-page.js") as {
  desalignerBandes: (jours: Jour[], graines?: (p: Photo) => number | null, visages?: (p: Photo) => number | null) => Jour[];
  glissementDeBande: (a: number, b: number, echelle?: number) => number;
  DECALAGES_BANDE: number[];
};

/** Une graine par photo, comme celles que le composeur tire des identifiants. */
const graines = new Map<Photo, number>();
let suivante = 0;
const photo = (angle: number): Photo => {
  const p = { url: `p${suivante}.jpg`, angle };
  graines.set(p, Math.imul(suivante++ + 1, 2654435761) >>> 0);
  return p;
};
const bande = (layout = "layout_split_left", n = 2, extra: Record<string, unknown> = {}): Jour => ({
  [layout]: true,
  photos: Array.from({ length: n }, (_, k) => photo(k === 0 ? -4 : 4)),
  ...extra,
});
const desaligner = (jours: Jour[], visages: (p: Photo) => number | null = () => null) =>
  M.desalignerBandes(jours, (p) => graines.get(p) ?? null, visages);

describe("les bandes de deux photos", () => {
  it("se décalent une fois sur deux : l'une descend, l'autre monte d'autant, de 6 à 15 pt en tout", () => {
    const jours = desaligner(Array.from({ length: 60 }, () => bande()));
    const decalees = jours.filter((j) => j.photos.some((p) => p.decalage));
    expect(decalees.length).toBeGreaterThan(18);
    expect(decalees.length).toBeLessThan(42);
    for (const j of decalees) {
      const [a, b] = j.photos;
      expect(a!.decalage).toBe(-b!.decalage!);
      expect(M.DECALAGES_BANDE).toContain(Math.abs(a!.decalage! - b!.decalage!));
    }
    // Les autres restent alignées : aucun champ posé.
    for (const j of jours.filter((x) => !decalees.includes(x))) for (const p of j.photos) expect(p.decalage).toBeUndefined();
  });

  it("ne se chevauchent pas sans analyse : on ne couvre pas un visage qu'on ne connaît pas", () => {
    const jours = desaligner(Array.from({ length: 60 }, () => bande()));
    expect(jours.some((j) => j.bande_chevauche)).toBe(false);
    expect(jours.some((j) => j.photos.some((p) => p.devant))).toBe(false);
  });

  it("se chevauchent une fois sur trois quand une photo n'a pas de visage, celle-là dessous", () => {
    // La première photo a des visages, la seconde non.
    const jours = desaligner(Array.from({ length: 90 }, () => bande()), (p) => (p.angle! < 0 ? 2 : 0));
    const chevauchent = jours.filter((j) => j.bande_chevauche);
    expect(chevauchent.length).toBeGreaterThan(18);
    expect(chevauchent.length).toBeLessThan(42);
    for (const j of chevauchent) {
      expect(j.photos[0]!.devant).toBe(true);
      expect(j.photos[1]!.devant).toBeUndefined();
      expect(j.bande_chevauche).toBe(M.glissementDeBande(-4, 4));
    }
    // Deux photos avec des visages : jamais.
    const avecGens = desaligner(Array.from({ length: 60 }, () => bande()), () => 1);
    expect(avecGens.some((j) => j.bande_chevauche)).toBe(false);
  });

  it("tirent leur variante des deux photos : la même paire, la même page", () => {
    const a = bande();
    const b = { ...a, photos: a.photos.map((p) => ({ ...p })) };
    b.photos.forEach((p, k) => graines.set(p, graines.get(a.photos[k]!)!));
    const sans = () => 0;
    const [x] = desaligner([a], sans);
    const [y] = desaligner([bande(), b].slice(1), sans);
    expect(y!.photos.map((p) => [p.decalage, p.devant])).toEqual(x!.photos.map((p) => [p.decalage, p.devant]));
    expect(y!.bande_chevauche).toBe(x!.bande_chevauche);
  });

  it("ne touche qu'aux bandes de deux photos", () => {
    const autres = [
      bande("layout_recit_deux_photos"),
      bande("layout_photos_en_tete"),
      bande("layout_collage", 3),
      bande("layout_collage", 2, { case_fun_fact: 1, fun_facts: ["Un fait."] }),
      bande("layout_split_left", 1),
    ];
    for (const j of desaligner(autres.concat(Array.from({ length: 30 }, () => bande("layout_collage", 3))), () => 0)) {
      expect(j.bande_chevauche).toBeUndefined();
      for (const p of j.photos) expect(p.decalage).toBeUndefined();
    }
    // Les bandes de la carte de chapitre et du collage à deux, si.
    const touchees = desaligner(
      Array.from({ length: 30 }, (_, k) => bande(k % 2 ? "layout_chapter_map" : "layout_collage")),
      () => 0,
    );
    expect(touchees.some((j) => j.bande_chevauche || j.photos.some((p) => p.decalage))).toBe(true);
  });

  it("glisse d'autant moins que l'éventail rapproche déjà les photos", () => {
    expect(M.glissementDeBande(-2, 2)).toBeGreaterThan(M.glissementDeBande(-6, 6));
    expect(M.glissementDeBande(0, 0)).toBe(0);
    for (const [a, b] of [[-2, 2], [-4, 4], [-6, 6]] as const) {
      expect(M.glissementDeBande(a, b)).toBeGreaterThanOrEqual(14);
      expect(M.glissementDeBande(a, b)).toBeLessThanOrEqual(24);
    }
  });
});
