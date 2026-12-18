import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Browser, Page } from "playwright-core";
import { installOfflineRouting, renderTemplateToHtml, settle } from "../../src/services/bookPdf.js";

/**
 * **Le sticker du coin de la bande mord la photo, où que la bande soit**
 * (Paul, 13/12/2026 — retour de Gaëlle : « des stickers qui chevauchent les
 * photos »).
 *
 * Le sticker du coin du bas d'une bande de photos était posé à 12 pt du bas
 * de la feuille. Quand un récit court remonte la bande au milieu de la page,
 * il restait seul dans le blanc : sur le carnet de Gaëlle recomposé, un
 * bateau à 106 pt sous les photos, qui n'en couvrait rien. Les stickers de
 * Maÿlis posés sur une photo en couvrent 3 à 11 % (10 % en médiane), par un
 * coin. Le sticker `band-bottom-*` est maintenant dans la bande, à cheval
 * sur le coin extérieur de la photo. Ce test le tient, bande en bas de page
 * et bande remontée, de la plus petite à la plus grande largeur que le
 * composeur lui donne :
 *
 * - plus de la moitié du sticker est sur une photo, qu'il couvre de 15 % au
 *   plus ;
 * - il garde 10 pt jusqu'à la coupe, sur les côtés comme en bas ;
 * - il ne touche pas le récit.
 */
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
const BATEAU =
  "data:image/png;base64," + readFileSync(resolve(import.meta.dirname, "../../../assets/stickers/bateau-1.png")).toString("base64");
const recit = (phrases: number) => `<p>${"On embarque à seize heures, le pont est encore mouillé. ".repeat(phrases)}</p>`;

type Cas = { phrases: number; largeur: number; place: "band-bottom-left" | "band-bottom-right" };
const jour = ({ phrases, largeur, place }: Cas) => ({
  title: "Essai",
  body_html: recit(phrases),
  layout_collage: true,
  trace: "a",
  fun_facts: [],
  photos: [
    { url: image("#7fa7b8"), angle: -4 },
    { url: image("#c98f6b"), angle: 4 },
  ],
  stickers: [{ url: BATEAU, place, largeur, angle: 0 }],
});

const SONDE = `(() => {
  const PT = 72 / 96;
  const coins = (el, pg) => {
    const r0 = pg.getBoundingClientRect();
    const t = getComputedStyle(el).transform;
    const avant = el.style.transform;
    el.style.transform = "none";
    const r = el.getBoundingClientRect();
    el.style.transform = avant;
    const m = new DOMMatrix(t === "none" ? undefined : t);
    const x = r.left - r0.left, y = r.top - r0.top, w = r.width, h = r.height, cx = x + w / 2, cy = y + h / 2;
    return [[x, y], [x + w, y], [x + w, y + h], [x, y + h]].map(([px, py]) => {
      const p = m.transformPoint(new DOMPoint(px - cx, py - cy));
      return [(p.x + cx) * PT, (p.y + cy) * PT];
    });
  };
  return [...document.querySelectorAll(".page")].filter((pg) => pg.querySelector(".mb-sticker")).map((pg) => {
    const texte = pg.querySelector(".mb-note__texte > :last-child").getBoundingClientRect();
    const r0 = pg.getBoundingClientRect();
    return {
      largeur: pg.offsetWidth * PT,
      hauteur: pg.offsetHeight * PT,
      photos: [...pg.querySelectorAll(".mb-gallery > .mb-photo")].map((p) => coins(p, pg)),
      sticker: coins(pg.querySelector(".mb-sticker img"), pg),
      texte: [(texte.left - r0.left) * PT, (texte.top - r0.top) * PT, (texte.right - r0.left) * PT, (texte.bottom - r0.top) * PT],
    };
  });
})()`;
type Mesure = { largeur: number; hauteur: number; photos: number[][][]; sticker: number[][]; texte: number[] };

const aire = (P: number[][]) =>
  Math.abs(P.reduce((s, [x, y], i) => s + x! * P[(i + 1) % P.length]![1]! - P[(i + 1) % P.length]![0]! * y!, 0)) / 2;
const sens = (P: number[][]) => (P.reduce((s, [x, y], i) => s + x! * P[(i + 1) % P.length]![1]! - P[(i + 1) % P.length]![0]! * y!, 0) > 0 ? P : [...P].reverse());
/** L'aire commune de deux quadrilatères convexes (Sutherland–Hodgman). */
function commun(A: number[][], B: number[][]): number {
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
  return out.length > 2 ? aire(out) : 0;
}

describe.runIf(disponible)("le sticker du coin de la bande", () => {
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

  // 4 phrases : la bande remonte au milieu de la page ; 16 : elle est au bas.
  // 36 à 78 pt : les largeurs que le composeur donne (`largeurSticker`, `max: 78`).
  const cas: Cas[] = [4, 16].flatMap((phrases) =>
    [36, 60, 78].flatMap((largeur) => (["band-bottom-left", "band-bottom-right"] as const).map((place) => ({ phrases, largeur, place }))),
  );

  it("mord le coin d'une photo, garde 10 pt jusqu'à la coupe et ne touche pas le récit", async () => {
    await page.setContent(renderTemplateToHtml({ payload: { book_title: "Essai", sans_couvertures: true, days: cas.map(jour) }, profile: "print" }), { waitUntil: "load" });
    await settle(page);
    const mesures = await page.evaluate<Mesure[]>(SONDE);
    expect(mesures).toHaveLength(cas.length);
    for (const [k, m] of mesures.entries()) {
      const nom = JSON.stringify(cas[k]);
      const S = m.sticker;
      const surPhoto = Math.max(...m.photos.map((p) => commun(S, p) / aire(S)));
      const couverte = Math.max(...m.photos.map((p) => commun(S, p) / aire(p)));
      expect(surPhoto, nom).toBeGreaterThan(0.5);
      // Un sticker de 36 pt ne couvre que 2 % d'une photo de bande : il mord,
      // mais il est petit — la taille, c'est la définition des images.
      expect(couverte, nom).toBeGreaterThan(0.01);
      expect(couverte, nom).toBeLessThan(0.15);
      const xs = S.map((p) => p[0]!), ys = S.map((p) => p[1]!);
      expect(Math.min(...xs), nom).toBeGreaterThanOrEqual(10);
      expect(m.largeur - Math.max(...xs), nom).toBeGreaterThanOrEqual(10);
      expect(m.hauteur - Math.max(...ys), nom).toBeGreaterThanOrEqual(10);
      const [, , , basTexte] = m.texte as [number, number, number, number];
      expect(Math.min(...ys), nom).toBeGreaterThan(basTexte);
    }
  });
});
