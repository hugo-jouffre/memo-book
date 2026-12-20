import { createRequire } from "node:module";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Browser, Page } from "playwright-core";
import { installOfflineRouting, renderTemplateToHtml, settle } from "../../src/services/bookPdf.js";
import { mesurerGeometrie, type Rect } from "../../src/services/remplissage.js";

/**
 * **Une photo seule prend la page** (Hugo, 10/12/2026 — retour de Gaëlle :
 * « beaucoup d'espaces vides qui devraient être comblés par des photos, ou en
 * grossissant les photos déjà présentes pour utiliser tout l'espace »).
 *
 * Sur la V5 de son carnet, 19 pages sur 48 ne portaient qu'une photo : le
 * nombre pair de pages par étape et le recalage sur la cible en créent à la
 * fin de chaque étape. Ce sont elles qui ouvraient les plus grands blancs —
 * 7 des 9 pages dont le blanc dépasse 12 % de la hauteur. Mesuré à la place
 * réelle des images et du post-it (`mesurerGeometrie`), avant ce changement :
 *
 *     photo seule en hauteur   47,8 % de la page
 *     photo seule en largeur   38,2 %
 *     photo et fun fact        35,5 %, et 8,1 % de blanc entre les deux
 *
 * Ce test tient la nouvelle géométrie dans le navigateur du rendu : la photo
 * couvre la page ; le post-it se colle sur son bord — devant elle, toujours
 * (Paul, 20/12/2026 : « au-dessus de la photo et non en dessous ») —, avec son
 * scotch, sans en cacher plus que le bord ni toucher son étiquette de titre,
 * aux angles extrêmes que le composeur donne à la photo ; et les formats que le composeur prête aux emplacements
 * (`FORMATS_EMPLACEMENTS`) sont ceux que le gabarit dessine — c'est sur eux
 * qu'il juge le rognage.
 */
const require = createRequire(import.meta.url);
const M = require("../../../MemoBook Generator/public/mise-en-page.js") as {
  FORMATS_EMPLACEMENTS: Record<string, Record<number, number[]>>;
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
const PORTRAIT = { url: image(300, 400), angle: -3 };
const PAYSAGE = { url: image(400, 300), angle: 3 };
/** 140 signes : le plus long fun fact que le composeur imprime. */
const FF = "Siquijor est surnommée l'île de feu : les Espagnols y voyaient danser des nuées de lucioles, la nuit, depuis le pont de leurs hauts galions.";
const planche = (photos: unknown[], extra: Record<string, unknown> = {}) => ({
  title: "",
  body_html: "",
  layout_photo_page: true,
  photos,
  fun_facts: [],
  trace: "aucun",
  ...extra,
});
const avecFF = (c: number) => ({ case_fun_fact: c, fun_facts: [FF], fun_facts_title: "Fun fact" });

type Mesure = {
  formats: { ff: boolean; f: number }[];
  page: Rect;
  images: Rect[];
  carte: Rect | null;
  /** Les points du titre et du texte du post-it où la photo passe par-dessus. */
  sousLaPhoto: number;
  /**
   * Au milieu du bord du post-it qui touche la photo, 5 pt en dedans : le
   * post-it est-il dessus ? Le milieu, parce que c'est là que l'inclinaison
   * de la photo ne déplace pas son bord — la boîte englobante d'une photo
   * tournée, elle, descend plus bas que la photo.
   */
  postitDessus: boolean | null;
  /** Le scotch du post-it, en son milieu : se voit-il ? */
  scotchVu: boolean | null;
  /** Le post-it recouvre-t-il l'étiquette de titre de la photo ? */
  etiquetteCachee: boolean;
};

describe.runIf(disponible)("une photo seule prend la page", () => {
  let browser: Browser;
  let page: Page;

  beforeAll(async () => {
    browser = (await lancer())!;
    // Assez haut pour une page entière : `elementFromPoint` ne voit que ce qui est à l'écran.
    const context = await browser.newContext({ deviceScaleFactor: 1, locale: "fr-FR", timezoneId: "UTC", viewport: { width: 900, height: 1000 } });
    await installOfflineRouting(context);
    page = await context.newPage();
    await page.emulateMedia({ media: "print" });
  });
  afterAll(async () => {
    await browser?.close();
  });

  async function mesurer(jour: Record<string, unknown>): Promise<Mesure> {
    const payload = { book_title: "Méditerranée", sans_couvertures: true, days: [jour] };
    await page.setContent(renderTemplateToHtml({ payload, profile: "print" }), { waitUntil: "load" });
    await settle(page);
    await page.evaluate("globalThis.__name = (f) => f");
    return page.evaluate(() => {
      const pg = document.querySelector<HTMLElement>(".page--photos")!;
      pg.scrollIntoView({ block: "start" });
      const P = pg.getBoundingClientRect();
      const r = (el: Element) => {
        const q = el.getBoundingClientRect();
        return { x: q.left - P.left, y: q.top - P.top, largeur: q.width, hauteur: q.height };
      };
      const carte = pg.querySelector(".mb-card");
      let sousLaPhoto = 0;
      if (carte) {
        for (const el of carte.querySelectorAll(".mb-card__title, .mb-card__body p")) {
          const q = el.getBoundingClientRect();
          for (const fx of [0.1, 0.5, 0.9]) {
            for (const fy of [0.2, 0.8]) {
              const dessus = document.elementFromPoint(q.left + q.width * fx, q.top + q.height * fy);
              if (dessus?.closest(".mb-photo:not(.mb-photo--fun-fact)")) sousLaPhoto += 1;
            }
          }
        }
      }
      let postitDessus: boolean | null = null;
      let scotchVu: boolean | null = null;
      const photo = pg.querySelector(".mb-photo:not(.mb-photo--fun-fact) img");
      if (carte && photo) {
        const a = carte.getBoundingClientRect();
        const b = photo.getBoundingClientRect();
        const enBas = a.top + a.height / 2 > b.top + b.height / 2;
        const pt = P.height / 595;
        const y = enBas ? a.top + 5 * pt : a.bottom - 5 * pt;
        const vu = (x: number, v: number, sel: string) => Boolean(document.elementFromPoint(x, v)?.closest(sel));
        postitDessus = vu(a.left + a.width / 2, y, ".mb-card");
        const t = carte.querySelector(".mb-card__tape")!.getBoundingClientRect();
        scotchVu = vu(t.left + t.width / 2, t.top + t.height / 2, ".mb-card");
      }
      const etiquette = pg.querySelector(".mb-photo__label");
      const coupe = (x: DOMRect, y: DOMRect) => x.left < y.right && y.left < x.right && x.top < y.bottom && y.top < x.bottom;
      return {
        postitDessus,
        scotchVu,
        etiquetteCachee: Boolean(carte && etiquette && coupe(carte.getBoundingClientRect(), etiquette.getBoundingClientRect())),
        formats: [...pg.querySelectorAll<HTMLElement>(".mb-photo")].map((el) => ({
          ff: el.classList.contains("mb-photo--fun-fact"),
          f: el.offsetWidth / el.offsetHeight,
        })),
        page: { x: 0, y: 0, largeur: P.width, hauteur: P.height },
        images: [...pg.querySelectorAll(".mb-photo:not(.mb-photo--fun-fact) img")].map(r),
        carte: carte ? r(carte) : null,
        sousLaPhoto,
      };
    });
  }

  const touche = (a: Rect, b: Rect) =>
    a.x <= b.x + b.largeur && b.x <= a.x + a.largeur && a.y <= b.y + b.hauteur && b.y <= a.y + a.hauteur;

  it("couvre plus de 60 % de la page avec une photo seule, en hauteur comme en largeur", async () => {
    const haute = await mesurer(planche([PORTRAIT]));
    const large = await mesurer(planche([PAYSAGE], { album_paysage: true }));
    expect(mesurerGeometrie(haute.page, haute.images).remplissagePct).toBeGreaterThan(60);
    expect(mesurerGeometrie(large.page, large.images).remplissagePct).toBeGreaterThan(55);
  });

  it("dessine les emplacements au format que le composeur leur prête", async () => {
    const F = M.FORMATS_EMPLACEMENTS;
    const haute = await mesurer(planche([PORTRAIT]));
    const large = await mesurer(planche([PAYSAGE], { album_paysage: true }));
    const encart = await mesurer(planche([PORTRAIT], avecFF(1)));
    const deux = await mesurer(planche([PORTRAIT, PAYSAGE]));
    expect(haute.formats[0]!.f).toBeCloseTo(F["layout_photo_page"]![1]![0]!, 1);
    expect(large.formats[0]!.f).toBeCloseTo(F["album_paysage"]![1]![0]!, 1);
    expect(encart.formats.find((x) => !x.ff)!.f).toBeCloseTo(F["album_encart"]![2]![0]!, 1);
    expect(deux.formats.map((x) => x.f)).toEqual(F["layout_photo_page"]![2]!.map((f) => expect.closeTo(f, 1) as unknown as number));
  });

  // Le sens de l'inclinaison suit la case du fun fact (`emplacementsDe`, `album_deux`) : vers la
  // gauche quand il est en bas, vers la droite quand il est en haut ; de 2 à 5°.
  for (const [c, angles] of [[1, [-2, -5]], [0, [2, 5]]] as const) {
    for (const angle of angles) {
      it(`colle le post-it sur le bord de la photo, sans cacher ni son étiquette ni son sujet (case ${c}, photo à ${angle}°)`, async () => {
        const m = await mesurer(planche([{ ...PORTRAIT, angle, label: "Casemates Square" }], avecFF(c)));
        const photo = m.images[0]!;
        const carte = m.carte!;
        // Il touche la photo…
        expect(touche(carte, photo)).toBe(true);
        // …dessus : son titre, son texte et son scotch se voient en entier.
        expect(m.postitDessus).toBe(true);
        expect(m.scotchVu).toBe(true);
        expect(m.sousLaPhoto).toBe(0);
        // Il n'en cache que le bord, inclinaison comprise, et pas son étiquette.
        const mord = c === 1 ? photo.y + photo.hauteur - carte.y : carte.y + carte.hauteur - photo.y;
        expect(mord / photo.hauteur).toBeLessThan(0.11);
        expect(m.etiquetteCachee).toBe(false);
        // Il reste entier sur la page.
        expect(carte.x).toBeGreaterThanOrEqual(0);
        expect(carte.x + carte.largeur).toBeLessThanOrEqual(m.page.largeur);
        expect(carte.y).toBeGreaterThanOrEqual(0);
        expect(carte.y + carte.hauteur).toBeLessThanOrEqual(m.page.hauteur);
        // La photo et le post-it couvrent la page d'un seul tenant.
        const g = mesurerGeometrie(m.page, [photo, carte]);
        expect(g.remplissagePct).toBeGreaterThan(55);
        expect(g.videInterieurPct).toBe(0);
      });
    }
  }
});
