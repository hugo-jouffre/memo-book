import { createRequire } from "node:module";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Browser, Page } from "playwright-core";
import { installOfflineRouting, renderTemplateToHtml, settle } from "../../src/services/bookPdf.js";

/**
 * **L'intro tient sur sa page** (Hugo, 10/12/2026).
 *
 * Mesuré sur le gabarit rendu : sous les deux photos, la page tient 18 lignes
 * de récit, blancs entre paragraphes compris. Au-delà, la colonne comprimait
 * le bloc des photos et le titre « Intro » remontait dessous — à 1 100
 * signes, il les chevauchait. Le composeur rabote donc l'intro
 * (`MiseEnPage.ajusterIntro`) en comptant 48 signes par ligne, pour 53 en
 * moyenne.
 *
 * Ce test rend, pour chaque disposition des photos, l'intro la plus longue
 * que le composeur laisse passer, écrite de trois façons — mots courts, mots
 * moyens, mots longs : le titre ne bouge pas, le texte finit dans la page.
 * Et la disposition en hauteur reprend la page d'intro du carnet de Maÿlis :
 * deux photos de 35 % × 33 % de la page, à −3° et +4°, qui se touchent.
 */
const require = createRequire(import.meta.url);
const M = require("../../../MemoBook Generator/public/mise-en-page.js") as {
  ajusterIntro: (p: string[]) => string[];
  paragraphesEnHtml: (p: string[]) => string;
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

const photo = (l: number, h: number) =>
  "data:image/svg+xml;base64," + Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${l}" height="${h}"><rect width="${l}" height="${h}" fill="#7fa7b8"/></svg>`).toString("base64");
const PHOTOS = {
  "paysage-portrait": [photo(400, 300), photo(300, 400)],
  portraits: [photo(300, 400), photo(300, 400)],
};
const PHRASES = {
  courts: "On a vu la mer, le port, un bus, des amis et un bon plat le soir. ",
  moyens: "On a pris le bateau au petit matin, les valises encore pleines de sable de la veille. ",
  longs: "L'embarcadère municipal accueillait quotidiennement d'innombrables passagers transatlantiques. ",
};
/** L'intro la plus longue que le composeur laisse passer : trois paragraphes trop longs, rabotés. */
const introLongue = (phrase: string) => M.ajusterIntro([phrase.repeat(8), phrase.repeat(6), phrase.repeat(4)]);
const COURTE = ["On part demain."];

type Mesure = { titre: number; basTexte: number; basPage: number; blocPhotos: number; photos: { l: number; h: number; x: number; bas: number; angle: number }[] };

describe.runIf(disponible)("l'intro tient sur sa page", () => {
  let browser: Browser;
  let page: Page;

  beforeAll(async () => {
    browser = (await lancer())!;
    const context = await browser.newContext({ deviceScaleFactor: 1, locale: "fr-FR", timezoneId: "UTC" });
    await installOfflineRouting(context);
    page = await context.newPage();
    await page.emulateMedia({ media: "print" });
  });
  afterAll(async () => {
    await browser?.close();
  });

  async function mesurer(disposition: keyof typeof PHOTOS, paragraphes: string[]): Promise<Mesure> {
    const payload = {
      book_title: "Méditerranée",
      sans_couvertures: true,
      intro_text: M.paragraphesEnHtml(paragraphes),
      intro_photos: PHOTOS[disposition],
      intro_disposition: disposition,
      days: [],
    };
    await page.setContent(renderTemplateToHtml({ payload, profile: "print" }), { waitUntil: "load" });
    await settle(page);
    await page.evaluate("globalThis.__name = (f) => f");
    return page.evaluate(() => {
      const pg = document.querySelector<HTMLElement>(".page--intro")!;
      const contenu = pg.querySelector<HTMLElement>(".page__content")!;
      const P = pg.getBoundingClientRect();
      const pt = 595 / P.height;
      const titre = pg.querySelector<HTMLElement>(".mb-note__title")!.getBoundingClientRect();
      let basTexte = 0;
      const tw = document.createTreeWalker(pg.querySelector(".mb-note__texte")!, NodeFilter.SHOW_TEXT);
      for (let n = tw.nextNode(); n; n = tw.nextNode()) {
        if (!n.textContent!.trim()) continue;
        const r = document.createRange();
        r.selectNodeContents(n);
        for (const q of r.getClientRects()) if (q.width > 1) basTexte = Math.max(basTexte, q.bottom);
      }
      const styleContenu = getComputedStyle(contenu);
      const basPage = contenu.getBoundingClientRect().bottom - parseFloat(styleContenu.paddingBottom);
      const photos = [...pg.querySelectorAll<HTMLElement>(".mb-intro__photos .mb-photo")].map((el) => {
        const m = new DOMMatrixReadOnly(getComputedStyle(el).transform);
        const r = el.getBoundingClientRect();
        return {
          l: (100 * el.offsetWidth) / P.width,
          h: (100 * el.offsetHeight) / P.height,
          // Dans le bloc des photos, que les deux partagent.
          x: el.offsetLeft * pt,
          // Le pied de la photo tournée, depuis le haut de la page.
          bas: (r.bottom - P.top) * pt,
          angle: Math.round((Math.atan2(m.b, m.a) * 180) / Math.PI),
        };
      });
      return {
        titre: (titre.top - P.top) * pt,
        basTexte: (basTexte - P.top) * pt,
        basPage: (basPage - P.top) * pt,
        blocPhotos: pg.querySelector<HTMLElement>(".mb-intro__photos")!.offsetHeight * pt,
        photos,
      };
    });
  }

  for (const disposition of Object.keys(PHOTOS) as (keyof typeof PHOTOS)[]) {
    for (const [nom, phrase] of Object.entries(PHRASES)) {
      it(`${disposition}, mots ${nom} : le titre reste sous les photos, le texte finit dans la page`, async () => {
        const reference = await mesurer(disposition, COURTE);
        const longue = await mesurer(disposition, introLongue(phrase));
        expect(Math.abs(longue.titre - reference.titre)).toBeLessThan(1);
        expect(longue.blocPhotos).toBeCloseTo(reference.blocPhotos, 0);
        expect(longue.basTexte).toBeLessThanOrEqual(longue.basPage + 1);
      });
    }
  }

  it("dispose deux photos en hauteur comme la page d'intro de Maÿlis", async () => {
    const { photos, titre } = await mesurer("portraits", COURTE);
    expect(photos).toHaveLength(2);
    for (const p of photos) {
      expect(p.l).toBeGreaterThan(32);
      expect(p.l).toBeLessThan(38);
      expect(p.h).toBeGreaterThan(30);
      expect(p.h).toBeLessThan(36);
    }
    expect(photos.map((p) => p.angle)).toEqual([-3, 4]);
    // Les coins se touchent : la seconde commence où finit la première, à 4 pt près.
    expect(Math.abs(photos[1]!.x - (photos[0]!.x + (photos[0]!.l * 419) / 100))).toBeLessThanOrEqual(4);
    // Le titre se glisse sous le coin de la première : il commence avant son pied.
    expect(titre).toBeLessThan(photos[0]!.bas);
  });
});
