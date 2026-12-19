import { createRequire } from "node:module";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Browser, Page } from "playwright-core";
import { installOfflineRouting, renderTemplateToHtml, settle } from "../../src/services/bookPdf.js";

/**
 * **Les défauts que Paul relève à la lecture du carnet de Gaëlle** (V7,
 * 19/12/2026), tenus sur la page rendue pour qu'ils ne reviennent pas. Un
 * défaut, un test :
 *
 * 1. une ligne qui commence par « : » (jours 2, 9 et 10) ;
 * 2. un titre de post-it coupé en deux, « Le saviez- / vous ? » (jours 2 et 4) ;
 * 3. une photo de groupe réduite à un timbre-poste dans une rangée de photos
 *    (jours 2 et 3).
 */
const require = createRequire(import.meta.url);
const M = require("../../../MemoBook Generator/public/mise-en-page.js") as {
  paragraphesEnHtml: (p: string[]) => string;
  bandeAjustee: (p: unknown[]) => { poids: number[]; bandeMax: number; entieres: ({ format: number; hauteur: number } | null)[] } | null;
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
const image = (l: number, h: number) =>
  "data:image/svg+xml;base64," + Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${l}" height="${h}"><rect width="${l}" height="${h}" fill="#7fa7b8"/></svg>`).toString("base64");

describe.runIf(disponible)("les défauts relevés à la lecture", () => {
  let browser: Browser;
  let page: Page;
  const rendre = async (days: unknown[]) => {
    await page.setContent(renderTemplateToHtml({ payload: { book_title: "Essai", sans_couvertures: true, days }, profile: "print" }), { waitUntil: "load" });
    await settle(page);
  };
  beforeAll(async () => {
    browser = (await lancer())!;
    const context = await browser.newContext({ deviceScaleFactor: 1, viewport: { width: 900, height: 1000 } });
    await installOfflineRouting(context);
    page = await context.newPage();
    await page.emulateMedia({ media: "print" });
  });
  afterAll(async () => browser?.close());

  it("1. aucune ligne ne commence par une ponctuation double, ni ne finit par un guillemet ouvrant", async () => {
    // La même phrase, décalée d'un mot à chaque page : chaque ponctuation
    // passe par toutes les positions de la ligne.
    const mots = "on est partis tous les deux ce matin là avec nos valises sous le bras".split(" ");
    const phrase = "première partie à bord : sept à trois ! Au « marché » : gagné ? Oui ; encore.";
    const days = mots.map((_, n) => ({
      title: "",
      body_html: M.paragraphesEnHtml([`${mots.slice(0, n + 1).join(" ")} ${phrase}`, `${mots.slice(0, n + 1).join(" e ")} ${phrase}`]),
      layout_story_facts: true,
      photos: [],
      fun_facts: [],
    }));
    await rendre(days);
    const fautes = await page.evaluate<string[]>(`(() => {
      const out = [];
      for (const p of document.querySelectorAll(".mb-note__texte p")) {
        const n = p.firstChild, t = n.data, haut = (i) => { const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + 1); return r.getBoundingClientRect().top; };
        for (const m of t.matchAll(/[:;!?»]/g)) { let k = m.index - 1; while (/\\s/.test(t[k])) k -= 1; if (haut(m.index) > haut(k) + 5) out.push(t.slice(k - 8, m.index + 4)); }
        for (const m of t.matchAll(/«/g)) { let k = m.index + 1; while (/\\s/.test(t[k])) k += 1; if (haut(k) > haut(m.index) + 5) out.push(t.slice(m.index - 6, k + 4)); }
      }
      return out;
    })()`);
    expect(fautes).toEqual([]);
  });

  it("2. le titre du post-it tient sur une ligne, dans la case la plus étroite", async () => {
    const titres = ["Infos", "Le saviez-vous ?", "Fun fact", "Culture générale"];
    await rendre(
      titres.map((titre) => ({
        title: "",
        body_html: "<p>On embarque.</p>",
        layout_collage: true,
        photos: [{ url: image(300, 400) }, { url: image(300, 400) }],
        case_fun_fact: 2,
        fun_facts: ["Le port compte deux phares."],
        fun_facts_title: titre,
      })),
    );
    const mesures = await page.evaluate<{ texte: string; lignes: number; deborde: boolean }[]>(`[...document.querySelectorAll(".mb-card__title span")].map((s) => {
      const r = document.createRange(); r.selectNodeContents(s);
      return { texte: s.textContent, lignes: new Set([...r.getClientRects()].map((c) => Math.round(c.top))).size, deborde: s.scrollWidth > s.clientWidth + 1 };
    })`);
    expect(mesures).toEqual(titres.map((texte) => ({ texte, lignes: 1, deborde: false })));
  });

  it("3. une photo de groupe s'imprime entière, et en grand, à côté d'une autre", async () => {
    const cas = [4 / 3, 0.75, 1.78].flatMap((f) => [4, 14].map((phrases) => ({ f, phrases })));
    await rendre(
      cas.map(({ f, phrases }) => {
        const bande = M.bandeAjustee([{ format: f, groupe: true }, { format: 0.75 }])!;
        return {
          title: "Essai",
          body_html: `<p>${"On embarque à seize heures. ".repeat(phrases)}</p>`,
          layout_split_left: true,
          bande_max: bande.bandeMax,
          photos: [
            { url: image(Math.round(400 * f), 400), poids: bande.poids[0], entiere: bande.entieres[0], angle: -4 },
            { url: image(300, 400), poids: bande.poids[1], angle: 4 },
          ],
          fun_facts: [],
        };
      }),
    );
    const mesures = await page.evaluate<{ l: number; h: number; vl: number; bande: number; vhaut: number }[]>(`[...document.querySelectorAll(".mb-gallery")].map((g) => {
      const [a, b] = [...g.querySelectorAll(".mb-photo")]; const PT = 72 / 96;
      return { l: a.offsetWidth * PT, h: a.offsetHeight * PT, vl: b.offsetWidth * PT, bande: g.clientHeight * PT, vhaut: b.offsetHeight * PT };
    })`);
    expect(mesures).toHaveLength(cas.length);
    mesures.forEach((m, k) => {
      const nom = JSON.stringify(cas[k]);
      // Entière : son emplacement a le format de l'image.
      expect(Math.abs(m.l / m.h - cas[k]!.f) / cas[k]!.f, nom).toBeLessThan(0.02);
      // En grand : 107 × 76 pt, soit 8 100 pt², au jour 2 du carnet.
      expect(m.l * m.h, nom).toBeGreaterThan(2.5 * 8100);
      // Sa voisine garde une largeur lisible, et ne la dépasse guère : 15 %,
      // ou les 138 pt de la bande la plus basse à côté d'un panorama.
      expect(m.vl, nom).toBeGreaterThan(75);
      expect(m.vhaut / m.h, nom).toBeLessThan(1.25);
    });
  });
});
