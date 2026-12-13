import { createRequire } from "node:module";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Browser, Page } from "playwright-core";
import { installOfflineRouting, renderTemplateToHtml, settle } from "../../src/services/bookPdf.js";

/**
 * **Deux photos d'une bande se décalent et se chevauchent** (Paul, 13/12/2026 —
 * retour de Gaëlle : « des photos qui se chevauchent entre elles, qui se
 * désalignent légèrement parfois »). Le composeur décide (`desalignerBandes`,
 * `bandesAtelier.test.ts`) ; ce test tient ce que le gabarit en dessine, dans
 * le navigateur du rendu, aux angles et aux hauteurs de bande que le composeur
 * peut donner :
 *
 * - la photo de dessous est couverte de 2 à 6 % — la fourchette du carnet de
 *   Maÿlis (4 % en médiane) ;
 * - celle qui doit être dessus l'est ;
 * - le décalage écarte les centres de ce qu'il dit, sans qu'aucune photo
 *   passe sous les 6 mm de la marge de sécurité ni monte à moins de 3 pt du
 *   récit, contour compris ;
 * - sans ces champs, la bande est celle d'avant : alignée, sans chevauchement.
 */
const require = createRequire(import.meta.url);
const M = require("../../../MemoBook Generator/public/mise-en-page.js") as {
  glissementDeBande: (a: number, b: number, echelle?: number) => number;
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

const image = (couleur: string) =>
  "data:image/svg+xml;base64," +
  Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="300" height="400"><rect width="300" height="400" fill="${couleur}"/></svg>`).toString("base64");
const recit = (phrases: number) => `<p>${"On embarque à seize heures, le pont est encore mouillé. ".repeat(phrases)}</p>`;

type Bande = { a: number; b: number; echelle: number; phrases: number; decalage?: number; chevauche: boolean; ajustee?: number };
const jour = ({ a, b, echelle, phrases, decalage, chevauche, ajustee }: Bande) => ({
  title: "Essai",
  body_html: recit(phrases),
  layout_collage: true,
  band_scale: echelle,
  trace: "a",
  fun_facts: [],
  ...(ajustee ? { bande_max: ajustee } : {}),
  ...(chevauche ? { bande_chevauche: M.glissementDeBande(a, b, echelle) } : {}),
  photos: [
    { url: image("#7fa7b8"), angle: a, ...(decalage ? { decalage: decalage / 2 } : {}), ...(ajustee ? { poids: 0.75 } : {}) },
    { url: image("#c98f6b"), angle: b, ...(chevauche ? { devant: true } : {}), ...(decalage ? { decalage: -decalage / 2 } : {}), ...(ajustee ? { poids: 0.75 } : {}) },
  ],
});

/** Les coins de chaque photo de la bande, en points dans la page, transformation comprise. */
const SONDE = `(() => {
  const PT = 72 / 96;
  const coins = (el, pg) => {
    let x = 0, y = 0, e = el;
    while (e && e !== pg) { x += e.offsetLeft; y += e.offsetTop; e = e.offsetParent; }
    const w = el.offsetWidth, h = el.offsetHeight, cx = x + w / 2, cy = y + h / 2;
    const t = getComputedStyle(el).transform;
    const m = new DOMMatrix(t === "none" ? undefined : t);
    return [[x, y], [x + w, y], [x + w, y + h], [x, y + h]].map(([px, py]) => {
      const p = m.transformPoint(new DOMPoint(px - cx, py - cy));
      return [(p.x + cx) * PT, (p.y + cy) * PT];
    });
  };
  return [...document.querySelectorAll(".page")].map((pg, index) => {
    const photos = [...pg.querySelectorAll(".mb-gallery > .mb-photo")];
    const texte = pg.querySelector(".mb-note__texte > :last-child");
    return {
      index,
      coins: photos.map((p) => coins(p, pg)),
      devant: photos.map((p) => p.classList.contains("mb-photo--devant")),
      hauteur: pg.offsetHeight * PT,
      basDuRecit: texte ? (texte.getBoundingClientRect().bottom - pg.getBoundingClientRect().top) * PT : 0,
    };
  });
})()`;
type Mesure = { index: number; coins: number[][][]; devant: boolean[]; hauteur: number; basDuRecit: number };

const aire = (P: number[][]) =>
  Math.abs(P.reduce((s, [x, y], i) => s + x! * P[(i + 1) % P.length]![1]! - P[(i + 1) % P.length]![0]! * y!, 0)) / 2;
const sens = (P: number[][]) => (P.reduce((s, [x, y], i) => s + x! * P[(i + 1) % P.length]![1]! - P[(i + 1) % P.length]![0]! * y!, 0) > 0 ? P : [...P].reverse());
/** L'intersection de deux quadrilatères convexes (Sutherland–Hodgman). */
function intersection(A: number[][], B: number[][]): number[][] {
  let out = sens(A);
  const C = sens(B);
  for (let i = 0; i < C.length && out.length; i += 1) {
    const a = C[i]!, b = C[(i + 1) % C.length]!;
    const d = (p: number[]) => (b[0]! - a[0]!) * (p[1]! - a[1]!) - (b[1]! - a[1]!) * (p[0]! - a[0]!);
    const entree = out;
    out = [];
    entree.forEach((p, j) => {
      const q = entree[(j + 1) % entree.length]!;
      const coupe = () => { const t = d(p) / (d(p) - d(q)); return [p[0]! + t * (q[0]! - p[0]!), p[1]! + t * (q[1]! - p[1]!)]; };
      if (d(q) >= 0) { if (d(p) < 0) out.push(coupe()); out.push(q); } else if (d(p) >= 0) out.push(coupe());
    });
  }
  return out.length > 2 ? out : [];
}
const centreY = (P: number[][]) => P.reduce((s, p) => s + p[1]!, 0) / P.length;

describe.runIf(disponible)("une bande de deux photos, décalée ou chevauchée", () => {
  let browser: Browser;
  let page: Page;

  const rendre = async (bandes: Bande[]): Promise<Mesure[]> => {
    await page.setContent(renderTemplateToHtml({ payload: { book_title: "Essai", sans_couvertures: true, days: bandes.map(jour) }, profile: "print" }), { waitUntil: "load" });
    await settle(page);
    return ((await page.evaluate(SONDE)) as Mesure[]).filter((m) => m.coins.length === 2);
  };

  beforeAll(async () => {
    browser = (await lancer())!;
    const context = await browser.newContext({ deviceScaleFactor: 1, viewport: { width: 900, height: 1000 } });
    await installOfflineRouting(context);
    page = await context.newPage();
    await page.emulateMedia({ media: "print" });
  });
  afterAll(async () => browser?.close());

  const angles = [[-2, 2], [-4, 4], [-6, 6], [-3, 5], [-5, 3]] as const;

  it("couvre la photo de dessous de 2 à 6 %, et pose dessus celle qui doit l'être", async () => {
    const bandes = angles.flatMap(([a, b]) => [0.78, 1, 1.26].map((echelle) => ({ a, b, echelle, phrases: 8, chevauche: true })));
    const mesures = await rendre(bandes);
    expect(mesures).toHaveLength(bandes.length);
    for (const [k, m] of mesures.entries()) {
      const [A, B] = m.coins as [number[][], number[][]];
      const commun = intersection(A, B);
      const part = aire(commun) / aire(A);
      expect(part, JSON.stringify(bandes[k])).toBeGreaterThan(0.02);
      expect(part, JSON.stringify(bandes[k])).toBeLessThan(0.06);
      expect(m.devant).toEqual([false, true]);
      // Au cœur du recouvrement, c'est la photo de dessus qu'on voit.
      const [x, y] = [commun.reduce((s, p) => s + p[0]!, 0) / commun.length, centreY(commun)];
      const vue = page.locator(".page").nth(m.index);
      await vue.scrollIntoViewIfNeeded();
      const boite = (await vue.boundingBox())!;
      const touche = await page.evaluate(
        `(() => { const e = document.elementFromPoint(${boite.x + (x * 96) / 72}, ${boite.y + (y * 96) / 72}); const p = e && e.closest(".mb-photo"); return p ? p.classList.contains("mb-photo--devant") : null; })()`,
      );
      expect(touche, JSON.stringify(bandes[k])).toBe(true);
    }
  });

  it("écarte les centres du décalage, sans sortir de la marge de sécurité ni monter sur le récit", async () => {
    // Le récit long et la bande ajustée poussent la bande au bas de la page.
    // Le plus grand décalage, aux angles les plus forts. 20 phrases : le
    // récit le plus long dont la bande tient encore sur la page sans
    // décalage — à 22, elle passe sous la marge d'elle-même.
    const bandes: Bande[] = [
      { a: -6, b: 6, echelle: 1, phrases: 16, decalage: 12, chevauche: true },
      { a: -6, b: 6, echelle: 0.78, phrases: 20, decalage: 12, chevauche: false },
      { a: -6, b: 6, echelle: 1, phrases: 14, decalage: 12, chevauche: true, ajustee: 260 },
      { a: -4, b: 4, echelle: 1.26, phrases: 12, decalage: 6, chevauche: false },
    ];
    const mesures = await rendre(bandes);
    expect(mesures).toHaveLength(bandes.length);
    for (const [k, m] of mesures.entries()) {
      const [A, B] = m.coins as [number[][], number[][]];
      expect(centreY(A) - centreY(B), JSON.stringify(bandes[k])).toBeCloseTo(bandes[k]!.decalage!, 0);
      const ys = [...A, ...B].map((p) => p[1]!);
      // Aucune photo à moins de 6 mm du bord coupé (LAYOUT_KB, « Marges de
      // sécurité »). Son contour dessiné, un décor, en sort de 3,5 pt : il
      // le faisait déjà sans décalage (16 pt du bord au bas des bandes du
      // carnet de Gaëlle recomposé).
      expect(m.hauteur - Math.max(...ys), JSON.stringify(bandes[k])).toBeGreaterThanOrEqual(17);
      // 3 pt de blanc sous le récit, contour compris (LAYOUT_KB).
      expect(Math.min(...ys) - 3.5 - m.basDuRecit, JSON.stringify(bandes[k])).toBeGreaterThanOrEqual(3);
    }
  });

  it("sans décalage ni chevauchement, la bande est celle d'avant : alignée, les photos à peine jointes", async () => {
    const mesures = await rendre(angles.map(([a, b]) => ({ a, b, echelle: 1, phrases: 8, chevauche: false })));
    for (const m of mesures) {
      const [A, B] = m.coins as [number[][], number[][]];
      expect(Math.abs(centreY(A) - centreY(B))).toBeLessThan(0.5);
      // À 6°, l'éventail joint déjà les coins du bas : 0,1 % de la photo.
      expect(aire(intersection(A, B)) / aire(A)).toBeLessThan(0.005);
      expect(m.devant).toEqual([false, false]);
    }
  });
});
