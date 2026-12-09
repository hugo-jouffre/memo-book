import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Browser, Page } from "playwright-core";
import { installOfflineRouting, renderTemplateToHtml, settle } from "../../src/services/bookPdf.js";

/**
 * **La carte contre la photo** (Hugo, 09/12/2026, d'après le carnet de Maÿlis).
 *
 * Mesuré dans le PDF de la référence : 15 cartes sur 22 touchent la photo de
 * leur page. Elles en mordent un coin — 3 % de la photo en médiane, de 1 à
 * 10 % — et font 40 à 59 % de la largeur de la page. Les nôtres en faisaient
 * 35 %, à 26 pt de la photo : mesuré sur 150 pages rendues, aucune carte sur
 * 23 ne touchait une photo.
 *
 * La carte s'élargit donc jusque sous la photo, qui passe par-dessus. Ce test
 * tient ce que la mesure a établi, dans le navigateur du rendu : la carte
 * touche, la photo est dessus, et rien de ce qui se lit sur la carte — son
 * titre, son texte — ne passe dessous, aux angles extrêmes que le composeur
 * donne à la photo et avec le plus long fun fact permis.
 *
 * Il vit avec la suite visuelle parce que c'est elle que la CI lance dans un
 * conteneur qui porte Chromium. Sans navigateur, il se saute. Il mesure des
 * boîtes, pas des pixels : le Chrome du poste lui convient aussi, là où le
 * Chromium de Playwright n'est pas installé.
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

const PHOTO =
  "data:image/svg+xml;base64," + Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="300" height="400"><rect width="300" height="400" fill="#7fa7b8"/></svg>').toString("base64");
const COURT = "Bogotá est perchée à 2 640 m d'altitude, l'une des capitales les plus hautes du monde.";
/** 140 signes : le plus long fun fact que le composeur imprime (`MAX_SIGNES_ENCART`). */
const LONG = "Siquijor est surnommée l'île de feu : les Espagnols y voyaient danser des nuées de lucioles, la nuit, depuis le pont de leurs hauts galions.";
const RECIT = "<p>Nous avons quitté le port au lever du jour, les sacs encore humides de la veille. Le chauffeur connaissait chaque virage.</p>";

type Cas = { gabarit: string; angle: number; texte: string; echelle?: number };
/** Les trois gabarits où la carte et la photo sont voisines, aux bornes de l'angle de la photo. */
const CAS: Cas[] = [
  ...[-2, -6].flatMap((angle) => [COURT, LONG].map((texte) => ({ gabarit: "flottante", angle, texte }))),
  // La photo agrandie ou réduite par le ratio texte / photo : la carte suit.
  { gabarit: "flottante", angle: -6, texte: LONG, echelle: 1.25 },
  { gabarit: "flottante", angle: -2, texte: LONG, echelle: 0.75 },
  ...[-2, -7].flatMap((angle) => [COURT, LONG].map((texte) => ({ gabarit: "bas", angle, texte }))),
  ...[2, 5].flatMap((angle) => [COURT, LONG].map((texte) => ({ gabarit: "milieu", angle, texte }))),
];

function jour({ gabarit, angle, texte, echelle }: Cas, n: number): Record<string, unknown> {
  const commun = { fun_facts: [texte], fun_facts_title: "Infos", body_html: RECIT, ...(echelle ? { band_scale: echelle } : {}) };
  if (gabarit === "flottante") return { ...commun, title: "", layout_story_facts: true, photos: [{ url: PHOTO, angle }] };
  if (gabarit === "bas") {
    return { ...commun, title: `Jour ${n}`, day_intro: { day_number: String(n) }, layout_recit_deux_photos: true, photos: [{ url: PHOTO, angle: 3 }, { url: PHOTO, angle }] };
  }
  return { ...commun, title: "", layout_recit_encart_milieu: true, body_html_apres: RECIT, photos: [{ url: PHOTO, angle }] };
}

type Mesure = { largeurPct: number; photoPct: number; contenu: number; recit: number; dessus: string };

describe.runIf(disponible)("la carte contre la photo", () => {
  let browser: Browser;
  let page: Page;
  let mesures: Mesure[];

  beforeAll(async () => {
    browser = (await lancer())!;
    const context = await browser.newContext({ deviceScaleFactor: 1, locale: "fr-FR", timezoneId: "UTC" });
    await installOfflineRouting(context);
    page = await context.newPage();
    await page.emulateMedia({ media: "print" });
    const payload = { book_title: "La carte contre la photo", authors: "Test", date_range: "2026", sans_couvertures: true, days: CAS.map(jour) };
    await page.setContent(renderTemplateToHtml({ payload, profile: "print" }), { waitUntil: "load" });
    await settle(page);
    // tsx nomme les fonctions fléchées qu'il transmet à la page ; elle ne connaît pas ce nom.
    await page.evaluate("globalThis.__name = (f) => f");
    mesures = await page.evaluate(() => {
      type P = number[];
      const quad = (cx: number, cy: number, w: number, h: number, deg: number): P[] => {
        const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
        return [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]].map(([x, y]) => [cx + x! * c - y! * s, cy + x! * s + y! * c]);
      };
      const aire = (p: P[]) => Math.abs(p.reduce((t, [x, y], i) => { const [u, v] = p[(i + 1) % p.length]!; return t + x! * v! - u! * y!; }, 0)) / 2;
      // Sutherland–Hodgman : `sujet` rogné par le convexe `fenetre`.
      const rogner = (sujet: P[], fenetre: P[]): P[] => {
        let out = sujet;
        const sens = fenetre.reduce((t, [x, y], i) => { const [u, v] = fenetre[(i + 1) % fenetre.length]!; return t + x! * v! - u! * y!; }, 0) > 0 ? 1 : -1;
        for (let i = 0; i < fenetre.length && out.length; i += 1) {
          const [ax, ay] = fenetre[i]!, [bx, by] = fenetre[(i + 1) % fenetre.length]!;
          const dedans = ([x, y]: P) => sens * ((bx! - ax!) * (y! - ay!) - (by! - ay!) * (x! - ax!)) >= 0;
          const entree = out;
          out = [];
          for (let k = 0; k < entree.length; k += 1) {
            const p = entree[k]!, q = entree[(k + 1) % entree.length]!;
            if (dedans(p)) out.push(p);
            if (dedans(p) !== dedans(q)) {
              const d1 = [q[0]! - p[0]!, q[1]! - p[1]!], d2 = [bx! - ax!, by! - ay!];
              const t = ((ax! - p[0]!) * d2[1]! - (ay! - p[1]!) * d2[0]!) / (d1[0]! * d2[1]! - d1[1]! * d2[0]!);
              out.push([p[0]! + t * d1[0]!, p[1]! + t * d1[1]!]);
            }
          }
        }
        return out;
      };
      const commun = (a: P[], b: P[]) => { const i = rogner(a, b); return i.length >= 3 ? aire(i) : 0; };
      const angleDe = (el: Element) => { const t = getComputedStyle(el).transform; if (!t || t === "none") return 0; const m = new DOMMatrixReadOnly(t); return (Math.atan2(m.b, m.a) * 180) / Math.PI; };
      const boite = (el: HTMLElement) => { const r = el.getBoundingClientRect(); return quad((r.left + r.right) / 2, (r.top + r.bottom) / 2, el.offsetWidth, el.offsetHeight, angleDe(el)); };

      return [...document.querySelectorAll<HTMLElement>(".page--day")].map((pg) => {
        pg.scrollIntoView({ block: "center" });
        const largeurPage = pg.getBoundingClientRect().width;
        const carte = pg.querySelector<HTMLElement>(".mb-card")!;
        const photos = [...pg.querySelectorAll<HTMLElement>(".mb-photo")].map((el) => ({ el, q: boite(el) }));
        const qc = boite(carte);
        // La photo que la carte touche le plus.
        const voisine = photos.map((ph) => ({ ...ph, rec: commun(qc, ph.q) })).sort((a, b) => b.rec - a.rec)[0]!;
        // Ce qui se lit sur la carte, tourné avec elle.
        const rc = carte.getBoundingClientRect(), cx = (rc.left + rc.right) / 2, cy = (rc.top + rc.bottom) / 2;
        const a = (angleDe(carte) * Math.PI) / 180, co = Math.cos(a), si = Math.sin(a);
        const contenu = [...carte.querySelectorAll<HTMLElement>(".mb-card__title, .mb-card__body")].reduce((somme, e) => {
          const x0 = e.offsetLeft - carte.offsetWidth / 2, y0 = e.offsetTop - carte.offsetHeight / 2;
          const q = [[x0, y0], [x0 + e.offsetWidth, y0], [x0 + e.offsetWidth, y0 + e.offsetHeight], [x0, y0 + e.offsetHeight]].map(([x, y]) => [cx + x! * co - y! * si, cy + x! * si + y! * co]);
          return somme + photos.reduce((u, ph) => u + commun(q, ph.q), 0);
        }, 0);
        // Les lignes du récit, hors carte et photos.
        let recit = 0;
        const tw = document.createTreeWalker(pg, NodeFilter.SHOW_TEXT);
        for (let n = tw.nextNode(); n; n = tw.nextNode()) {
          if (!n.textContent!.trim() || n.parentElement!.closest(".mb-photo, .mb-card, svg")) continue;
          const range = document.createRange();
          range.selectNodeContents(n);
          for (const r of range.getClientRects()) recit += commun(qc, [[r.left, r.top], [r.right, r.top], [r.right, r.bottom], [r.left, r.bottom]]);
        }
        // Qui est dessus, au milieu de ce que les deux ont en commun.
        const zone = rogner(qc, voisine.q);
        const centre = zone.length ? [zone.reduce((t, p) => t + p[0]!, 0) / zone.length, zone.reduce((t, p) => t + p[1]!, 0) / zone.length] : null;
        const sous = centre ? document.elementFromPoint(centre[0]!, centre[1]!) : null;
        return {
          largeurPct: (100 * carte.offsetWidth) / largeurPage,
          photoPct: (100 * voisine.rec) / aire(voisine.q),
          contenu,
          recit,
          dessus: sous?.closest(".mb-photo") ? "photo" : sous?.closest(".mb-card") ? "carte" : "rien",
        };
      });
    });
  }, 120_000);

  afterAll(async () => {
    await browser?.close();
  });

  const nom = (c: Cas) => `${c.gabarit}, photo à ${c.angle}°, ${c.texte.length} signes${c.echelle ? `, échelle ${c.echelle}` : ""}`;

  it("rend une page par cas", () => {
    expect(mesures).toHaveLength(CAS.length);
  });

  it.each(CAS.map((c, i) => [nom(c), i] as const))("touche la photo et en mord un coin — %s", (_, i) => {
    // La référence : 3 % en médiane. Mesuré chez nous : de 1,6 à 5,3 %.
    expect(mesures[i]!.photoPct).toBeGreaterThan(1);
    expect(mesures[i]!.photoPct).toBeLessThan(7);
  });

  it.each(CAS.map((c, i) => [nom(c), i] as const))("passe sous la photo, sans rien y perdre de ce qui se lit — %s", (_, i) => {
    expect(mesures[i]!.dessus).toBe("photo");
    // En px² : moins d'un demi-point carré, l'arrondi du calcul.
    expect(mesures[i]!.contenu).toBeLessThan(1);
    expect(mesures[i]!.recit).toBeLessThan(1);
  });

  it("fait de 40 à 59 % de la largeur de la page, comme dans la référence", () => {
    // Hors la photo agrandie par le ratio, où la carte garde sa largeur d'avant (35 %).
    CAS.forEach((c, i) => {
      if (c.echelle && c.echelle > 1) return;
      expect(mesures[i]!.largeurPct, nom(c)).toBeGreaterThanOrEqual(40);
      expect(mesures[i]!.largeurPct, nom(c)).toBeLessThanOrEqual(59);
    });
  });
});
