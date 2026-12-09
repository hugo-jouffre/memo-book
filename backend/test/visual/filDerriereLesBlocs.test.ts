import { createRequire } from "node:module";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Browser } from "playwright-core";
import { installOfflineRouting, renderTemplateToHtml, settle } from "../../src/services/bookPdf.js";

/**
 * **Le fil passe derrière les blocs, jamais sur le récit** (Hugo, 09/12/2026 :
 * « Rouvre le fil »).
 *
 * Mesuré dans le PDF du carnet de Maÿlis, tiret par tiret : 2 % seulement du
 * fil est à la hauteur d'une ligne de récit, et il est sous tout le récit sur
 * 26 pages sur 35. Le nôtre passait sur une page sur trois ; il passe
 * maintenant sur chaque page qui a une photo ou un post-it pour le porter, ce
 * qui lui ouvre deux zones qu'il ne connaissait pas — la zone flottante du
 * bas, les deux photos en tête. Ce test compose un vrai carnet, récits longs
 * compris, le rend, et suit le trait point par point.
 *
 * Il vit avec la suite visuelle, que la CI lance dans un conteneur qui porte
 * Chromium ; il mesure des boîtes, pas des pixels, et le Chrome du poste lui
 * convient aussi. Sans navigateur, il se saute.
 */
const require = createRequire(import.meta.url);
const M = require("../../../MemoBook Generator/public/mise-en-page.js") as {
  composerJours: (etapes: unknown[], options?: Record<string, unknown>) => Record<string, unknown>[];
};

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

const PHRASES = [
  "Nous avons quitté le port au lever du jour, les sacs encore humides de la veille.",
  "Le chauffeur connaissait chaque virage et saluait tout le monde par la fenêtre.",
  "Au marché, une dame nous a fait goûter des mangues séchées en riant de nos grimaces.",
  "La pluie est arrivée d'un coup, puis repartie comme si de rien n'était.",
  "On a marché deux heures dans les rizières avant de trouver le village.",
];
/** Un récit de `signes` signes environ, en paragraphes de 220 à 360 signes. */
function recit(signes: number, graine: number): string {
  const paragraphes: string[] = [];
  let total = 0;
  let k = graine;
  while (total < signes) {
    let p = "";
    const cible = 220 + ((k * 37) % 140);
    while (p.length < cible && total + p.length < signes) p += (p ? " " : "") + PHRASES[k++ % PHRASES.length];
    paragraphes.push(p);
    total += p.length;
  }
  return paragraphes.join("\n\n");
}
const image = (n: number, format: number) =>
  "data:image/svg+xml;base64," +
  Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="600" height="${Math.round(600 / format)}"><rect width="100%" height="100%" fill="hsl(${(n * 47) % 360} 30% 62%)"/></svg>`).toString("base64");

const FORMATS = [0.75, 0.75, 1.33, 0.75, 0.56, 1, 0.75, 1.5];
/** Trois longueurs de récit, jusqu'à la plus longue étape, et de 0 à 8 photos de tous formats. */
function carnet(): Record<string, unknown>[] {
  const etapes: unknown[] = [];
  let n = 0;
  for (const signes of [420, 900, 1400]) {
    for (let nb = 0; nb <= 8; nb += 1) {
      const i = etapes.length;
      const photos = Array.from({ length: nb }, (_, k) => {
        n += 1;
        const format = FORMATS[(i + k * 3) % FORMATS.length]!;
        return { id: `p${n}`, src: image(n, format), format, groupe: false };
      });
      const texte = recit(signes, i * 3);
      etapes.push({
        titre: `Étape ${i + 1}`, lieu: "Siquijor", destination: "Philippines", numero: String(i + 1).padStart(2, "0"),
        lieuComplet: "Siquijor, Philippines", dateLongue: "14 novembre 2026", recit: texte, photos,
        analyse: {
          photos: photos.map((p, k) => ({ id: p.id, paragraphe: k % texte.split("\n\n").length, scene: `s${k}` })),
          funFacts: [0, 1, 2].map((q) => ({ texte: "Siquijor est surnommée l'île de feu : les Espagnols y voyaient danser des nuées de lucioles.", pertinence: 9 - q, registre: "culture", paragraphe: q })),
        },
      });
    }
  }
  return M.composerJours(etapes, { pagesAvant: 2, funFacts: true });
}

type Fil = { page: number; porteur: string; variante: string; points: number; surLeRecit: number };

describe.runIf(disponible)("le fil derrière les blocs", () => {
  let browser: Browser;
  let fils: Fil[];
  let pages = 0;

  beforeAll(async () => {
    browser = (await lancer())!;
    const context = await browser.newContext({ deviceScaleFactor: 1, locale: "fr-FR", timezoneId: "UTC" });
    await installOfflineRouting(context);
    const page = await context.newPage();
    await page.emulateMedia({ media: "print" });
    const payload = { book_title: "Le fil", authors: "Test", date_range: "2026", sans_couvertures: true, days: carnet() };
    await page.setContent(renderTemplateToHtml({ payload, profile: "print" }), { waitUntil: "load" });
    await settle(page);
    // tsx nomme les fonctions fléchées qu'il transmet à la page ; elle ne connaît pas ce nom.
    await page.evaluate("globalThis.__name = (f) => f");
    const mesure = await page.evaluate(() => {
      const sortie: { page: number; porteur: string; variante: string; points: number; surLeRecit: number }[] = [];
      const jours = [...document.querySelectorAll<HTMLElement>(".page--day")];
      jours.forEach((pg, rang) => {
        const pr = pg.getBoundingClientRect();
        // Les lignes du récit, hors photos, cartes et stickers.
        const lignes: DOMRect[] = [];
        const tw = document.createTreeWalker(pg, NodeFilter.SHOW_TEXT);
        for (let n = tw.nextNode(); n; n = tw.nextNode()) {
          if (!n.textContent!.trim() || n.parentElement!.closest(".mb-photo, .mb-sticker, .mb-card, svg, .mb-chapter__map")) continue;
          const range = document.createRange();
          range.selectNodeContents(n);
          for (const r of range.getClientRects()) if (r.width > 1 && r.height > 1) lignes.push(r);
        }
        for (const el of pg.querySelectorAll<HTMLElement>(".mb-path")) {
          if (getComputedStyle(el).display === "none") continue;
          const ref = (el.querySelector("use")!.getAttribute("href") || "").slice(1);
          const path = document.querySelector<SVGPathElement>(`#${ref} path`)!;
          const longueur = path.getTotalLength();
          const r = el.getBoundingClientRect();
          const t = getComputedStyle(el).transform;
          const m = t && t !== "none" ? new DOMMatrixReadOnly(t) : new DOMMatrixReadOnly();
          const cx = (r.left + r.right) / 2, cy = (r.top + r.bottom) / 2, w = el.offsetWidth, h = el.offsetHeight;
          // Le tracé vit dans un repère de 500 × 60, étiré à la boîte, puis tourné ou retourné avec elle.
          const N = 200;
          let points = 0, surLeRecit = 0;
          // La demi-épaisseur du trait, en pixels : 2 pt.
          const marge = (2 * pr.width) / 420;
          for (let i = 0; i <= N; i += 1) {
            const p = path.getPointAtLength((longueur * i) / N);
            const x0 = (p.x / 500 - 0.5) * w, y0 = (p.y / 60 - 0.5) * h;
            const x = cx + m.a * x0 + m.c * y0, y = cy + m.b * x0 + m.d * y0;
            if (x < pr.left || x > pr.right || y < pr.top || y > pr.bottom) continue;
            points += 1;
            if (lignes.some((l) => x >= l.left - marge && x <= l.right + marge && y >= l.top - marge && y <= l.bottom + marge)) surLeRecit += 1;
          }
          sortie.push({ page: rang + 1, porteur: el.parentElement!.className.split(" ")[0]!, variante: [...el.classList].find((c) => c.startsWith("mb-path--"))!.slice(9), points, surLeRecit });
        }
      });
      return { fils: sortie, pages: jours.length };
    });
    fils = mesure.fils;
    pages = mesure.pages;
  }, 180_000);

  afterAll(async () => {
    await browser?.close();
  });

  it("est sur plus de la moitié des pages rendues", () => {
    // Un par page au plus : la part des pages qui le portent. Avant : une sur trois.
    expect(new Set(fils.map((f) => f.page)).size).toBe(fils.length);
    expect(fils.length / pages).toBeGreaterThan(0.55);
  });

  it("passe derrière la zone flottante et derrière les photos en tête, ses deux nouvelles places", () => {
    const porteurs = new Set(fils.map((f) => f.porteur));
    expect(porteurs).toContain("mb-day__floats");
    expect(porteurs).toContain("mb-tete");
    // Et toujours derrière les bandes de photos.
    expect(porteurs).toContain("mb-gallery");
  });

  it("ne passe jamais sur une ligne de récit", () => {
    for (const f of fils) {
      expect(f.points, `page ${f.page}`).toBeGreaterThan(50);
      expect(f.surLeRecit, `page ${f.page}, ${f.porteur}, tracé ${f.variante}`).toBe(0);
    }
  });
});
