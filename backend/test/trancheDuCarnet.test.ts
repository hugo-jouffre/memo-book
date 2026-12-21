import { describe, expect, it } from "vitest";
import { renderTemplateToHtml } from "../src/services/bookPdf.js";

/**
 * **Une tranche du carnet** (Paul, 21/12/2026 — « la qualité des photos est
 * très dégradée dans l'export de Gaëlle »).
 *
 * L'atelier envoie le carnet à APITemplate dans le corps de la requête, photos
 * comprises, et APITemplate refuse au-delà de 6 Mo : pour 59 photos, l'atelier
 * les réduisait à 500 px en JPEG 0,55 — 61 dpi pour la plus grande, imprimée
 * pleine page. Il envoie désormais le carnet en plusieurs morceaux, photos en
 * 1600 px, et `merge-pdfs` les recolle. Le gabarit rend chaque morceau avec
 * `tranche` : ce test vérifie que les morceaux, mis bout à bout, font
 * **exactement** les pages du carnet entier — même côté (gauche ou droite),
 * même tracé, même contenu.
 */
const photo = (n: number) => `https://exemple.test/${n}.jpg`;
const jour = (n: number) => ({
  title: `Jour ${n}`,
  day_intro: { day_number: String(n).padStart(2, "0"), location: `Escale ${n}` },
  body_html: `<p>Récit du jour ${n}.</p>`,
  photos: n % 3 === 0 ? [photo(n), photo(n + 100)] : [photo(n)],
  ...(n % 3 === 0 ? { layout_photo_page: true } : n % 3 === 1 ? { layout_story_opener: true } : { layout_hero_top: true }),
});
const DAYS = Array.from({ length: 9 }, (_, i) => jour(i + 1));
const CARNET = {
  book_title: "Croisière",
  authors: "Gaëlle, Séb",
  cover_photo: photo(0),
  intro_text: "<p>Il était une fois.</p>",
  intro_photos: [photo(200)],
  pages_libres_avant: 1,
  page_blanche_finale: true,
  back_cover: { closing_text: "Fin." },
  days: DAYS,
};

/**
 * Les pages du rendu, une chaîne par page : du `<div class="page …">` à la
 * page suivante, sans les commentaires ni les blancs, qui changent d'un
 * morceau à l'autre sans rien changer à l'impression.
 */
function pages(payload: Record<string, unknown>): string[] {
  const html = renderTemplateToHtml({ payload, profile: "print" });
  const corps = html.slice(0, html.lastIndexOf("</body>"));
  const debuts = [...corps.matchAll(/<div class="page[ "]/g)].map((m) => m.index);
  return debuts.map((d, i) =>
    corps
      .slice(d, debuts[i + 1] ?? corps.length)
      .replace(/<!--[\s\S]*?-->/g, "")
      .replace(/\s+/g, " ")
      .trim(),
  );
}

/** Le carnet coupé aux rangs donnés, comme l'atelier le découpe. */
function morceaux(carnet: Record<string, unknown> & { days: unknown[] }, coupes: number[]) {
  const bornes = [0, ...coupes, carnet.days.length];
  return bornes.slice(0, -1).map((debut, k) => ({
    ...carnet,
    days: carnet.days.slice(debut, bornes[k + 1]),
    tranche: { debut, tete: k === 0, fin: k === bornes.length - 2 },
  }));
}

describe("une tranche du carnet", () => {
  for (const sansCouvertures of [false, true]) {
    const carnet = { ...CARNET, sans_couvertures: sansCouvertures };
    const entier = pages(carnet);

    it(`mise bout à bout, refait exactement les pages du carnet entier${sansCouvertures ? " (version imprimeur)" : ""}`, () => {
      for (const coupes of [[4], [1, 5], [2, 3, 7], [1, 2, 3, 4, 5, 6, 7, 8]]) {
        expect(morceaux(carnet, coupes).flatMap(pages), `coupé en ${coupes.join(", ")}`).toEqual(entier);
      }
    });
  }

  it("garde le côté des pages : un morceau qui commence sur un rang impair commence à droite", () => {
    const cotes = (p: string[]) => p.filter((x) => x.includes("page--day")).map((x) => (x.includes("page--gauche") ? "G" : "D"));
    const [, second] = morceaux(CARNET, [3]);
    expect(cotes(pages(second!))).toEqual(cotes(pages(CARNET)).slice(3));
  });

  it("ne rend la couverture, le colophon et l'introduction que dans le premier morceau, la quatrième que dans le dernier", () => {
    const [premier, milieu, dernier] = morceaux(CARNET, [3, 6]).map(pages);
    const contient = (p: string[], classe: string) => p.some((x) => x.includes(classe));
    expect(contient(premier!, "page--cover")).toBe(true);
    expect(contient(premier!, "page--colophon")).toBe(true);
    expect(contient(premier!, "page--intro")).toBe(true);
    expect(contient(premier!, "page--back")).toBe(false);
    expect(milieu!.every((x) => x.includes("page--day"))).toBe(true);
    expect(contient(dernier!, "page--cover")).toBe(false);
    expect(contient(dernier!, "page--back")).toBe(true);
    expect(contient(dernier!, "page--blanche")).toBe(true);
  });

  it("sans `tranche`, rien ne change : le carnet entier", () => {
    expect(pages({ ...CARNET, tranche: undefined })).toEqual(pages(CARNET));
  });
});
