import { createRequire } from "node:module";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Browser, Page } from "playwright-core";
import { installOfflineRouting, renderTemplateToHtml, settle } from "../../src/services/bookPdf.js";

/**
 * **Les gribouillis tiennent dans les blancs du gabarit** (Paul, 19/12/2026).
 * Le composeur dit où (`griffonner`, `gribouillisAtelier.test.ts`) ; ce test
 * tient, dans le navigateur du rendu, aux trois corps de texte et sur les
 * gabarits qui en portent :
 *
 * - aucun ne touche une ligne de récit, une photo, un scotch ;
 * - chacun est tout près de ce à quoi il s'accroche : le titre, la dernière
 *   ligne, la photo que la flèche montre ;
 * - aucun ne déplace le récit ni les photos : la page est celle d'avant, un
 *   trait en plus.
 */
const require = createRequire(import.meta.url);
const M = require("../../../MemoBook Generator/public/mise-en-page.js") as { DESSINS_GRIBOUILLIS: Record<string, string[]> };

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

const image = (couleur: string) =>
  "data:image/svg+xml;base64," +
  Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="300" height="400"><rect width="300" height="400" fill="${couleur}"/></svg>`).toString("base64");
const recit = (phrases: number) => `<p>${"On embarque à seize heures, le pont est encore mouillé. ".repeat(phrases)}</p><p>Jusqu'ici, gagné.</p>`;

type Cas = { ou: string; dessin: string; layout: string; taille?: string; cote?: string; phrases: number };
const jour = (c: Cas, avec: boolean) => ({
  title: "Jusqu'à la gare, quatre valises",
  body_html: recit(c.phrases),
  [c.layout]: true,
  trace: "a",
  fun_facts: [],
  ...(c.taille ? { taille_texte: c.taille } : {}),
  ...(avec ? { gribouillis: { ou: c.ou, dessin: c.dessin, ...(c.cote ? { cote: c.cote } : {}) } } : {}),
  // Les angles et le décalage qui mènent les photos au plus près du récit.
  photos:
    c.layout === "layout_hero_top"
      ? [{ url: image("#7fa7b8") }]
      : [
          { url: image("#7fa7b8"), angle: -2, decalage: c.cote ? 6 : -6, tape_corner: "bottom-left" },
          { url: image("#c98f6b"), angle: 2, decalage: c.cote ? -6 : 6, tape_corner: "bottom-right" },
        ],
});

type Boite = [number, number, number, number];
type Mesure = { trait: Boite | null; titre: Boite[]; lignes: Boite[]; photos: Boite[]; scotchs: Boite[]; page: [number, number] };
/** Une ligne : la boîte de l'interligne, pas celle de la police, plus haute que lui. */
const SONDE = `(() => {
  const PT = 72 / 96;
  return [...document.querySelectorAll(".page")].filter((pg) => pg.querySelector(".mb-note__texte")).map((pg) => {
    const r0 = pg.getBoundingClientRect();
    const boite = (r) => [(r.left - r0.left) * PT, (r.top - r0.top) * PT, (r.right - r0.left) * PT, (r.bottom - r0.top) * PT];
    const lignes = (el) => {
      const out = [], w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      while (w.nextNode()) {
        if (!w.currentNode.data.trim()) continue;
        const i = parseFloat(getComputedStyle(w.currentNode.parentElement).lineHeight) * PT;
        const r = document.createRange();
        r.selectNodeContents(w.currentNode);
        for (const c of r.getClientRects()) { if (c.width < 2) continue; const b = boite(c), m = (b[1] + b[3]) / 2; out.push([b[0], m - i / 2, b[2], m + i / 2]); }
      }
      return out;
    };
    const note = pg.querySelector(".mb-note__texte");
    const use = pg.querySelector(".mb-gribouillis use");
    return {
      trait: use ? boite(use.getBoundingClientRect()) : null,
      titre: lignes(note.querySelector(".mb-note__title")),
      lignes: [...note.querySelectorAll("p")].flatMap(lignes),
      photos: [...pg.querySelectorAll(".mb-photo img")].map((p) => boite(p.getBoundingClientRect())),
      scotchs: [...pg.querySelectorAll(".mb-photo__tape")].map((p) => boite(p.getBoundingClientRect())),
      page: [pg.offsetWidth * PT, pg.offsetHeight * PT],
    };
  });
})()`;
/** L'écart entre deux boîtes, négatif quand elles se recouvrent. */
const ecart = (a: Boite, b: Boite) => Math.max(b[0] - a[2], a[0] - b[2], b[1] - a[3], a[1] - b[3]);

describe.runIf(disponible)("les gribouillis sur la page rendue", () => {
  let browser: Browser;
  let page: Page;
  const rendre = async (days: unknown[]) => {
    await page.setContent(renderTemplateToHtml({ payload: { book_title: "Essai", sans_couvertures: true, days }, profile: "print" }), { waitUntil: "load" });
    await settle(page);
    return page.evaluate<Mesure[]>(SONDE);
  };
  beforeAll(async () => {
    browser = (await lancer())!;
    const context = await browser.newContext({ deviceScaleFactor: 1, viewport: { width: 900, height: 1000 } });
    await installOfflineRouting(context);
    page = await context.newPage();
    await page.emulateMedia({ media: "print" });
  });
  afterAll(async () => browser?.close());

  const cas: Cas[] = [];
  for (const taille of [undefined, "serre", "ample"]) {
    for (const [ou, dessins] of Object.entries(M.DESSINS_GRIBOUILLIS)) {
      for (const dessin of dessins) {
        const layouts = ou === "photo" ? ["layout_split_left", "layout_collage"] : ["layout_split_left", "layout_hero_top", "layout_chapter_map"];
        for (const layout of layouts) {
          for (const cote of ou === "photo" ? [undefined, "droite"] : [undefined]) {
            cas.push({ ou, dessin, layout, phrases: layout === "layout_hero_top" ? 5 : 11, ...(taille ? { taille } : {}), ...(cote ? { cote } : {}) });
          }
        }
      }
    }
  }

  it("ne touchent ni le récit, ni une photo, ni un scotch, et restent près de ce qu'ils accrochent", async () => {
    const mesures = await rendre(cas.map((c) => jour(c, true)));
    expect(mesures).toHaveLength(cas.length);
    mesures.forEach((m, k) => {
      const c = cas[k]!;
      const nom = JSON.stringify(c);
      const t = m.trait!;
      expect(t, nom).not.toBeNull();
      for (const l of [...m.titre, ...m.lignes]) expect(ecart(t, l), nom).toBeGreaterThanOrEqual(0);
      for (const p of m.photos) expect(ecart(t, p), nom).toBeGreaterThanOrEqual(3);
      for (const s of m.scotchs) expect(ecart(t, s), nom).toBeGreaterThanOrEqual(1);
      // Au-dedans de la marge de sécurité : 6 mm de la coupe.
      expect(Math.min(t[0], t[1], m.page[0] - t[2], m.page[1] - t[3]), nom).toBeGreaterThanOrEqual(17);
      const accroche = c.ou === "titre" ? m.titre : c.ou === "fin" ? m.lignes.slice(-1) : [c.cote ? m.photos.at(-1)! : m.photos[0]!];
      expect(Math.min(...accroche.map((b) => ecart(t, b))), nom).toBeLessThanOrEqual(c.ou === "photo" ? 16 : 5);
    });
  });

  it("ne déplacent rien : le récit et les photos sont où ils étaient", async () => {
    const [avec, sans] = [await rendre(cas.map((c) => jour(c, true))), await rendre(cas.map((c) => jour(c, false)))];
    avec.forEach((m, k) => {
      const places = (x: Mesure) => [...x.titre, ...x.lignes, ...x.photos].flat().map((v) => Math.round(v * 10) / 10);
      expect(places(m), JSON.stringify(cas[k])).toEqual(places(sans[k]!));
      expect(sans[k]!.trait).toBeNull();
    });
  });
});
