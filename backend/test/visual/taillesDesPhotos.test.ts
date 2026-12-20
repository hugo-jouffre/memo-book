import { createRequire } from "node:module";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Browser, Page } from "playwright-core";
import { installOfflineRouting, renderTemplateToHtml, settle } from "../../src/services/bookPdf.js";

/**
 * **Aucune photo en timbre-poste** (Paul, 19/12/2026 : « je ne veux surtout
 * pas de photo aussi petite […] toujours une proportion des photos agréable à
 * regarder »).
 *
 * Les repères viennent du carnet de Maÿlis : sa plus petite photo fait 8,2 %
 * de la page, et sur une même page la plus grande ne dépasse jamais deux fois
 * la plus petite. Sur la V7 de Gaëlle, la photo de quatre personnes en faisait
 * 3,3 %, et sur 881 pages composées au hasard 284 avaient une photo sous 8 %.
 *
 * Ce test compose des carnets entiers — photos de tous formats, groupes, post-it,
 * cartes, tous les paliers de photos —, les rend, et mesure **ce qui
 * s'imprime** : la photo, pas la case où elle serait réduite.
 */
const require = createRequire(import.meta.url);
const M = require("../../../MemoBook Generator/public/mise-en-page.js") as {
  composerJours: (etapes: unknown[], options: Record<string, unknown>) => Record<string, unknown>[];
};
/** Les repères de Maÿlis, écrits ici et non lus dans le composeur : ils ne bougent pas avec lui. */
const TAILLE_MIN = 0.08;
const RAPPORT_MAX = 2;

async function lancer(): Promise<Browser | null> {
  const { chromium } = await import("playwright-core");
  for (const options of [{}, { channel: "chrome" }]) {
    try {
      return await chromium.launch(options);
    } catch {
      // Pas ce navigateur-là : on essaie le suivant.
    }
  }
  return null;
}
const disponible = await lancer().then(async (b) => {
  await b?.close();
  return b !== null;
});

/** Un hasard à graine fixe : le même carnet à chaque passage. */
function hasard(graine: number) {
  let g = graine;
  const alea = () => ((g = (Math.imul(g ^ (g >>> 15), 2246822519) + 0x6d2b79f5) | 0) >>> 0) / 4294967296;
  return (a: number, b: number) => a + Math.floor(alea() * (b - a + 1));
}
const image = (f: number) =>
  "data:image/svg+xml;base64," +
  Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${Math.round(400 * Math.sqrt(f))}" height="${Math.round(400 / Math.sqrt(f))}"><rect width="100%" height="100%" fill="#7fa7b8"/></svg>`).toString("base64");
/** Les formats d'un téléphone : 3:4 surtout, 4:3, carré, 9:16 et 16:9. */
const FORMATS = [0.56, 0.75, 0.75, 0.75, 0.75, 1, 4 / 3, 4 / 3, 16 / 9];
const PHRASES = ["On embarque à seize heures sur le bateau, le pont est encore mouillé.", "Séb s'achète un bonnet, il fait froid.", "Petit cocktail au bar avant le dîner, puis casino.", "Bonne nuit."];

function carnet(entre: (a: number, b: number) => number, ratio: number) {
  const etapes = Array.from({ length: 5 }, (_, e) => {
    const photos = Array.from({ length: entre(1, 6) }, (_, i) => {
      const format = FORMATS[entre(0, FORMATS.length - 1)]!;
      return { id: `e${e}p${i}`, src: image(format), format, groupe: false, etiquette: "" };
    });
    const paragraphes = Array.from({ length: entre(1, 5) }, () => Array.from({ length: entre(1, 7) }, () => PHRASES[entre(0, 3)]).join(" "));
    return {
      titre: ["Cadix", "Un bonnet à Savone", "Cocktail VIP et soirée gala"][entre(0, 2)],
      lieu: `Port ${e}`,
      destination: "Méditerranée",
      numero: String(e + 1),
      lieuComplet: `Port ${e}`,
      dateLongue: "novembre 2026",
      recit: paragraphes.join("\n\n"),
      photos,
      ...(entre(0, 1) ? { carte: image(0.75) } : {}),
      analyse: {
        photos: photos.map((p) => ({ id: p.id, paragraphe: entre(0, paragraphes.length - 1), scene: "", personnes: [0, 1, 2, 4][entre(0, 3)] })),
        funFacts: [{ texte: "Le port compte trois cents habitants et deux phares.", titre: "Fun fact", registre: "histoire", paragraphe: 0, pertinence: 9 }],
      },
    };
  });
  return M.composerJours(etapes, { pagesAvant: 3, funFacts: true, ratio });
}

describe.runIf(disponible)("la taille des photos imprimées", () => {
  let browser: Browser;
  let page: Page;
  beforeAll(async () => {
    browser = (await lancer())!;
    const context = await browser.newContext({ deviceScaleFactor: 1, viewport: { width: 900, height: 1000 } });
    await installOfflineRouting(context);
    page = await context.newPage();
    await page.emulateMedia({ media: "print" });
  });
  afterAll(async () => browser?.close());

  it.each([25, 50, 75, 100])("à %i %% de photos, aucune n'est un timbre-poste ni écrasée par sa voisine", async (ratio) => {
    const entre = hasard(1000 + ratio);
    const days = Array.from({ length: 5 }, () => carnet(entre, ratio)).flat();
    await page.setContent(renderTemplateToHtml({ payload: { book_title: "Essai", sans_couvertures: true, days }, profile: "print" }), { waitUntil: "load" });
    await settle(page);
    const pages = await page.evaluate<number[][]>(`[...document.querySelectorAll(".page--day")].map((pg) =>
      [...pg.querySelectorAll(".mb-photo:not(.mb-photo--fun-fact)")].map((p) => {
        const t = p.querySelector(".mb-photo__tirage") || p;
        return (t.offsetWidth * t.offsetHeight) / (pg.offsetWidth * pg.offsetHeight);
      }))`);
    expect(pages).toHaveLength(days.length);
    expect(pages.flat().length).toBeGreaterThan(40);
    pages.forEach((aires, i) => {
      if (!aires.length) return;
      const jour = days[i]!;
      const nom = `page ${i + 1}, ${Object.keys(jour).find((k) => k.startsWith("layout_") && jour[k])} : ${aires.map((a) => `${(100 * a).toFixed(1)} %`).join(", ")}`;
      // Un arrondi d'un point de côté : 2 % de la surface.
      expect(Math.min(...aires), nom).toBeGreaterThanOrEqual(TAILLE_MIN * 0.97);
      // Une page de photos peut en mettre une en avant ; sous un récit, non.
      const max = jour["layout_photo_page"] || jour["layout_photo_wall_intro"] ? 2.8 : RAPPORT_MAX * 1.05;
      expect(Math.max(...aires) / Math.min(...aires), nom).toBeLessThanOrEqual(max);
    });
  });
});
