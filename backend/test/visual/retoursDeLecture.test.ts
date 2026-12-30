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
 *    (jours 2 et 3) ;
 * 4. un tiers de page blanc sous un récit qui contourne une seule photo
 *    (jour 6) : « dans ce cas de figure je veux toujours deux photos » ;
 * 5. un post-it recouvert par la photo, son scotch caché (jour 6) : il doit
 *    « toujours être au-dessus de la photo et non en dessous » ;
 * 6. la salle du palais de Queluz en bas de page, petite, un grand blanc à
 *    côté (jour 7) : deux photos se mettent côte à côte quand elles y sont
 *    plus grandes ;
 * 7. un plat de raviolis seul en pleine page (jour 12) : « on veut bien une
 *    photo unique par page, mais il faut que ce soit une belle photo […] ; une
 *    page sans texte, c'est souvent 3, 4 ou 5 photos bien harmonieuses ». Les
 *    photos de fin d'étape font un album, et le post-it se colle dans son coin.
 */
const require = createRequire(import.meta.url);
const M = require("../../../MemoBook Generator/public/mise-en-page.js") as {
  paragraphesEnHtml: (p: string[]) => string;
  composerJours: (etapes: unknown[], options: Record<string, unknown>) => Record<string, unknown>[];
  bandeAjustee: (p: unknown[]) => { poids: number[]; bandeMax: number; entieres: ({ format: number; hauteur: number } | null)[] } | null;
  contourneADeux?: (t: string[], p: unknown[]) => { cadres: { l: number; h: number }[] } | null;
  contourneMieux?: (t: string[], p: unknown[], sorte: string) => boolean;
  rangeeSurMesure?: (p: unknown[], largeur: number, hauteurMax: number) => { aires: number[] };
  SURFACE_PAGE?: number;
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

  it("4. sous le récit, la page est remplie : pas de grand blanc en bas, ni de photo sur le texte", async () => {
    // Des étapes comme celles de Gaëlle : cinq photos, un récit de trois pages.
    const phrase = "On s'arrête à Europa Point, juste à temps pour voir le lever du soleil. ";
    const longueurs = [[4, 5, 3], [3, 6, 2], [5, 4, 4], [4, 3, 6], [6, 4, 2], [3, 3, 8]];
    const etapes = longueurs.map((L, e) => {
      const photos = Array.from({ length: 5 }, (_, i) => {
        const format = [0.75, 0.75, 4 / 3, 0.75, 1][(i + e) % 5]!;
        return { id: `e${e}p${i}`, src: image(Math.round(400 * format), 400), format, groupe: false };
      });
      return {
        titre: "Lever de soleil",
        lieu: `Port ${e}`,
        destination: "Méditerranée",
        numero: String(e + 1),
        lieuComplet: `Port ${e}`,
        dateLongue: "18 novembre 2026",
        recit: L.map((n) => phrase.repeat(n).trim()).join("\n\n"),
        photos,
        analyse: { photos: photos.map((p, i) => ({ id: p.id, paragraphe: i % 3, personnes: 0 })) },
      };
    });
    const days = M.composerJours(etapes, { pagesAvant: 1 });
    await rendre(days);
    const pages = await page.evaluate<{ blanc: number; touche: boolean }[]>(`[...document.querySelectorAll(".page--day")].map((pg) => {
      const r0 = pg.getBoundingClientRect(), H = r0.height, note = pg.querySelector(".mb-note__texte");
      if (!note) return { blanc: 0, touche: false };
      const lignes = [...note.querySelectorAll("p")].flatMap((p) => [...p.getClientRects()].length ? (() => { const r = document.createRange(); r.selectNodeContents(p); return [...r.getClientRects()]; })() : []);
      const photos = [...pg.querySelectorAll(".mb-photo")].map((p) => { const a = p.style.transform; p.style.transform = "none"; const r = p.getBoundingClientRect(); p.style.transform = a; return r; });
      const bas = Math.max(...lignes.map((l) => l.bottom), ...photos.map((p) => p.bottom)) - r0.top;
      // La case, sans son inclinaison ; 4 px : le blanc entre deux lignes.
      const touche = photos.some((p) => lignes.some((l) => l.right > p.left + 4 && l.left < p.right - 4 && l.bottom - 4 > p.top && l.top + 4 < p.bottom));
      return { blanc: 0.95 - bas / H, touche };
    })`);
    const recits = days.flatMap((j, i) => (j["body_html"] && (j["photos"] as unknown[]).length ? [{ j, m: pages[i]! }] : []));
    expect(recits.length).toBeGreaterThan(10);
    expect(recits.some(({ j }) => j["layout_recit_photo"] && (j["photos"] as unknown[]).length === 2)).toBe(true);
    for (const { j, m } of recits) {
      const nom = `${Object.keys(j).find((k) => k.startsWith("layout_") && j[k])}, ${(j["photos"] as unknown[]).length} photo(s)`;
      // 28 % sur la page de Gibraltar ; le plus grand blanc de Maÿlis en fait 12.
      expect(m.blanc, nom).toBeLessThan(0.15);
      expect(m.touche, nom).toBe(false);
    }
  });

  it("5. le post-it est toujours devant la photo qu'il touche, et aucun scotch de photo ne sort de dessous", async () => {
    const phrase = "On s'arrête à Europa Point, juste à temps pour voir le lever du soleil. ";
    // Assez d'étapes pour que le composeur passe par tous ses gabarits à post-it.
    const longueurs = [[4, 5, 3], [3], [5, 4, 4], [2, 2], [6, 4, 2], [3, 3, 8], [4], [7, 2], [3, 5], [2, 6, 3], [5], [4, 4]];
    const etapes = longueurs.map((L, e) => {
      const photos = Array.from({ length: 1 + (e % 5) }, (_, i) => {
        const format = [0.75, 4 / 3, 0.75, 0.75, 1][(i + e) % 5]!;
        return { id: `p${e}-${i}`, src: image(Math.round(400 * format), 400), format, groupe: false };
      });
      return {
        titre: "Lever de soleil",
        lieu: `Port ${e}`,
        destination: "Méditerranée",
        numero: String(e + 1),
        lieuComplet: `Port ${e}`,
        dateLongue: "18 novembre 2026",
        recit: L.map((n) => phrase.repeat(n).trim()).join("\n\n"),
        photos,
        analyse: {
          photos: photos.map((p, i) => ({ id: p.id, paragraphe: i % L.length, personnes: 0, legende: "Casemates Square" })),
          funFacts: L.map((_, i) => ({ texte: `Le port ${e}-${i} abrite la seule population sauvage de macaques en Europe.`, registre: "nature", paragraphe: i, pertinence: 9 })),
        },
      };
    });
    const days = M.composerJours(etapes, { pagesAvant: 1, funFacts: true });
    await rendre(days);
    const vus = await page.evaluate<{ i: number; devant: boolean[]; scotch: boolean; coins: number }[]>(`[...document.querySelectorAll(".page--day")].flatMap((pg, i) => {
      const carte = pg.querySelector(".mb-card"); if (!carte) return [];
      pg.scrollIntoView({ block: "start" });
      const c = carte.getBoundingClientRect(), devant = [];
      const photos = [...pg.querySelectorAll(".mb-photo:not(.mb-photo--fun-fact)")];
      // Une grille de points sur le post-it : là où une photo est aussi, qui se voit ?
      for (let x = c.left + 2; x < c.right; x += 4) for (let y = c.top + 2; y < c.bottom; y += 4) {
        const pile = document.elementsFromPoint(x, y), a = pile.findIndex((e) => e === carte), b = pile.findIndex((e) => e.matches(".mb-photo:not(.mb-photo--fun-fact) img, .mb-photo:not(.mb-photo--fun-fact) .mb-photo__image, .mb-photo:not(.mb-photo--fun-fact) .mb-photo__image *"));
        if (a >= 0 && b >= 0) devant.push(a < b);
      }
      const attache = carte.querySelector(".mb-card__tape, .mb-card__clip").getBoundingClientRect();
      const coins = photos.flatMap((p) => [...p.querySelectorAll(":scope > .mb-photo__tape")]).filter((t) => {
        const r = t.getBoundingClientRect(), m = [r.left + r.width / 2, r.top + r.height / 2];
        return r.width && document.elementsFromPoint(m[0], m[1]).includes(carte);
      }).length;
      return [{ i, devant, scotch: Boolean(document.elementFromPoint(attache.left + attache.width / 2, attache.top + attache.height / 2)?.closest(".mb-card")), coins }];
    })`);
    const touchent = vus.filter((v) => v.devant.length);
    const gabarits = new Set(touchent.map((v) => Object.keys(days[v.i]!).find((k) => k.startsWith("layout_") && days[v.i]![k])));
    expect(gabarits.size).toBeGreaterThanOrEqual(3);
    for (const v of vus) {
      const nom = `page ${v.i + 1}, ${Object.keys(days[v.i]!).find((k) => k.startsWith("layout_") && days[v.i]![k])}`;
      expect(v.devant.every(Boolean), nom).toBe(true);
      expect(v.scotch, nom).toBe(true);
      expect(v.coins, nom).toBe(0);
    }
  });

  it("6. deux photos sous un récit long se mettent côte à côte, plus grandes que contournées", () => {
    // Le jour 7 de Gaëlle : 571 signes, la salle du palais (un groupe) et le jardin, en hauteur.
    const jour7 = [
      "Rendez-vous à dix heures pour notre excursion.",
      "Le bus nous emmène d'abord au palais royal de Queluz, surnommé le « Petit Versailles » : très beau. On déjeune ensuite dans un restaurant typique de la région de Sintra, puis on prend les navettes de la ville pour rejoindre le centre et le visiter. À quatre heures, on part pour Cascais. On s'y promène en bord de mer et on goûte des douceurs portugaises.",
      "Sur la route du retour, le soleil se couche sur la mer. Dernier arrêt à Belém, avec le monastère des Hiéronymites et le passage obligé par la fabrique du pastel de Belém.",
    ];
    // Gibraltar, tel que Paul l'a relevé : 460 signes, une photo en hauteur et une en largeur.
    const gibraltar = [
      "On s'arrête d'abord à Europa Point, juste à temps pour voir le lever du soleil.",
      "Plus haut sur le rocher, on croise les macaques, avec une belle vue panoramique sur Gibraltar et sur notre bateau, le Costa Fascinosa. La troisième halte nous mène aux Great Siege Tunnels. On fait ensuite un tour panoramique de la ville en bus, puis on repart à pied faire quelques emplettes dans le centre.",
      "On s'offre une pause gourmandise au passage : un cinnamon roll pour moi.",
    ];
    const haute = { format: 0.75, groupe: false };
    for (const groupe of [false, true]) {
      const photos = [haute, { format: 0.75, groupe }];
      // Contournée, la plus petite fait 8 à 10 % de la page ; côte à côte, chacune 14 % et plus.
      const contournees = M.contourneADeux!(jour7, photos)!.cadres.map(({ l, h }) => (l * h) / M.SURFACE_PAGE!);
      const rangee = M.rangeeSurMesure!(photos, 325, 270);
      expect(Math.min(...contournees), `groupe : ${groupe}`).toBeLessThan(0.11);
      expect(Math.min(...rangee.aires), `groupe : ${groupe}`).toBeGreaterThan(0.14);
      expect(M.contourneMieux!(jour7, photos, "suite"), `groupe : ${groupe}`).toBe(false);
    }
    // Quand la page contournée tient ses deux photos en grand, elle reste.
    expect(M.contourneMieux!(gibraltar, [haute, { format: 4 / 3, groupe: false }], "suite")).toBe(true);
  });

  /** Une étape comme une journée de Gaëlle : deux paragraphes, cinq photos notées par l'analyse. */
  const journee = (e: number, notes: number[]) => {
    const phrase = "On rentre au bateau à sept heures et quart, juste le temps de boire un verre. ";
    const photos = notes.map((_, i) => ({ id: `j${e}-${i}`, src: image(300, 400), format: 0.75, groupe: false }));
    return {
      titre: "Un bonnet à Savone",
      lieu: `Port ${e}`,
      destination: "Méditerranée",
      numero: String(e + 1),
      lieuComplet: `Port ${e}`,
      dateLongue: "15 novembre 2026",
      recit: [phrase.repeat(6).trim(), phrase.repeat(6).trim()].join("\n\n"),
      photos,
      analyse: {
        photos: photos.map((p, i) => ({ id: p.id, paragraphe: i % 2, scene: `scène ${i}`, couverture: notes[i] })),
      },
    };
  };
  const planches = (days: Record<string, unknown>[]) =>
    days.filter((j) => j["layout_photo_page"]) as { photos: { url: string }[]; fun_facts?: string[] }[];

  it("7. une photo seule sur une page de photos est une belle photo ; les autres font un album", () => {
    // Le jour 3 de Gaëlle : le port, la machine à sous, le salon, puis deux
    // assiettes notées 2 — elles finissaient chacune seule sur sa page.
    const days = M.composerJours([journee(0, [6, 4, 5, 2, 2]), journee(1, [7, 5, 6, 3, 4])], { pagesAvant: 1 });
    expect(planches(days).length).toBeGreaterThan(0);
    for (const p of planches(days)) expect(p.photos.length).toBeGreaterThanOrEqual(2);
    expect(days.flatMap((j) => j["photos"] as unknown[])).toHaveLength(10);
    // La photo au-delà du ratio (la moins bien notée) : belle, elle a sa page
    // à elle ; faible, elle n'en a pas et reste au placard.
    const belle = M.composerJours([journee(0, [9, 8, 7, 7, 6])], { pagesAvant: 1, budgetPhotos: () => 4 });
    expect(planches(belle).map((p) => p.photos.length)).toEqual([1]);
    const faible = M.composerJours([journee(0, [9, 8, 7, 7, 3])], { pagesAvant: 1, budgetPhotos: () => 4 });
    expect(planches(faible)).toEqual([]);
    expect(faible.flatMap((j) => j["photos"] as unknown[])).toHaveLength(4);
  });

  it("7. le post-it d'un album de deux photos se colle dans son coin, devant, sans les réduire", async () => {
    // Le composeur pose le fun fact sur l'album de deux quand la cadence l'y
    // amène (testé dans `miseEnPageAtelier`) ; ici, chaque album en porte un,
    // et c'est sa place sur la page qu'on mesure.
    const days = M.composerJours(
      Array.from({ length: 3 }, (_, e) => journee(e, [6, 4, 5, 2, 2])),
      { pagesAvant: 1 },
    ).map((j) =>
      j["layout_photo_page"] && (j["photos"] as unknown[]).length === 2
        ? { ...j, fun_facts: ["Le Costa Fascinosa peut accueillir jusqu'à 3 800 passagers."], fun_facts_title: "Fun fact" }
        : j,
    );
    const albums = planches(days).filter((p) => p.photos.length === 2 && p.fun_facts?.length);
    expect(albums.length).toBe(3);
    await rendre(days);
    const mesures = await page.evaluate<{ cachee: number[]; aires: number[]; bord: number[]; marges: [number, number] }[]>(`[...document.querySelectorAll(".mb-photowall--album-encart")].map((w) => {
      const pg = w.closest(".page"); pg.scrollIntoView({ block: "start" });
      const p = pg.getBoundingClientRect(), PT = 72 / 96, carte = w.querySelector(".mb-card--album"), c = carte.getBoundingClientRect();
      const s = getComputedStyle(pg), marge = (v) => parseFloat(s.getPropertyValue(v));
      const photos = [...w.querySelectorAll(".mb-photo")].map((ph) => (ph.querySelector(".mb-photo__tirage") || ph).getBoundingClientRect());
      return {
        cachee: photos.map((r) => { let n = 0, sous = 0; for (let x = r.left + 1; x < r.right; x += 3) for (let y = r.top + 1; y < r.bottom; y += 3) { n++; const e = document.elementFromPoint(x, y); if (e && carte.contains(e)) sous++; } return sous / n; }),
        aires: photos.map((r) => (r.width * r.height) / (p.width * p.height)),
        // Gauche, bas : la distance du post-it au bord coupé, en points.
        bord: [(c.left - p.left) * PT - marge("--mb-bleed"), (p.bottom - c.bottom) * PT - marge("--mb-bleed")],
        marges: [pg.classList.contains("page--gauche") ? marge("--mb-safe") : marge("--mb-safe-int"), marge("--mb-safe")],
      };
    })`);
    expect(mesures).toHaveLength(albums.length);
    for (const m of mesures) {
      // Il mord la photo du bas comme les post-it du carnet de référence
      // (3 % en médiane), et ne touche pas celle du haut.
      expect(m.cachee[0]).toBe(0);
      expect(m.cachee[1]).toBeLessThan(0.045);
      // Les deux photos restent grandes : 15 % de la page au moins.
      for (const a of m.aires) expect(a).toBeGreaterThan(0.15);
      // Dans les marges de sécurité, au coin près que l'inclinaison avance.
      expect(m.bord[0]).toBeGreaterThanOrEqual(m.marges[0] - 4);
      expect(m.bord[1]).toBeGreaterThanOrEqual(m.marges[1] - 4);
    }
  });
});
