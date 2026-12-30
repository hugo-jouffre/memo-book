import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { renderTemplateToHtml } from "../src/services/bookPdf.js";

/**
 * Les pages du gabarit et leur côté dans le livre relié (décisions du
 * 12/10/2026) : marges miroir, corps ajusté, pages libres de fin de carnet.
 */
const photo = "https://exemple.test/a.jpg";
const jour = (n: string) => ({
  title: `Jour ${n}`,
  day_intro: { day_number: n },
  body_html: "<p>Récit.</p>",
  photos: [photo],
  layout_story_opener: true,
});

/** Les classes des pages intérieures, dans l'ordre, sans la couverture. */
const pages = (payload: Record<string, unknown>) =>
  [...renderTemplateToHtml({ payload: { sans_couvertures: true, ...payload }, profile: "print" }).matchAll(/<div class="(page [^"]*)"/g)].map(
    (m) => m[1] as string,
  );
const cote = (classes: string) => (classes.includes("page--gauche") ? "G" : classes.includes("page--droite") ? "D" : "?");

/** Le HTML entier, couverture comprise. */
const html = (payload: Record<string, unknown>) =>
  renderTemplateToHtml({ payload: { sans_couvertures: true, ...payload }, profile: "print" });

describe("le titre d'un quiz", () => {
  /**
   * **Un quiz s'appelle un quiz** (Hugo, 05/11/2026 — « parfois il est
   * indiqué "Le saviez-vous" alors que c'est un quiz »).
   *
   * Le repli du gabarit était « Le saviez-vous ? », l'un des quatre titres du
   * post-it de **fun fact** (`TITRES_ENCART`, `mise-en-page.js`) : il annonce
   * une anecdote qu'on lit, pas une question à laquelle on répond. Et comme
   * rien ne pose jamais `quiz.label`, ce repli s'appliquait à **tous** les
   * quiz du carnet.
   */
  const avecQuiz = { question: "Quelle est la plus haute montagne du Japon ?", choices: ["Fuji", "Haku"], answer: "Fuji" };

  it("ne reprend pas un titre de fun fact", () => {
    const rendu = html({ book_title: "Carnet", days: [{ ...jour("01"), quiz: avecQuiz }] });
    expect(rendu).toContain("mb-quiz__label");
    expect(rendu).toContain(">Quiz<");
    expect(rendu).not.toContain(">Le saviez-vous ?<");
  });

  /** Un titre posé par l'atelier reste le sien : le repli ne l'écrase pas. */
  it("garde le titre que l'atelier donne, s'il y en a un", () => {
    const rendu = html({ book_title: "Carnet", days: [{ ...jour("01"), quiz: { ...avecQuiz, label: "À toi de jouer" } }] });
    expect(rendu).toContain(">À toi de jouer<");
  });
});

describe("gabarit — pages du livre relié", () => {
  it("pose des marges miroir : le colophon à droite, puis gauche et droite en alternance", () => {
    const sansIntro = pages({ book_title: "Carnet", pages_libres_avant: 0, days: [jour("01"), jour("02"), jour("03")] });
    expect(sansIntro.map(cote).join("")).toBe("DGDG");
    // Une introduction et une page libre : la première étape reste à gauche.
    const avecIntro = pages({
      book_title: "Carnet",
      intro_text: "<p>Intro.</p>",
      pages_libres_avant: 1,
      days: [jour("01"), jour("02")],
    });
    expect(avecIntro.map(cote).join("")).toBe("DGDGD");
    expect(avecIntro[3]).toContain("page--day");
    expect(avecIntro[3]).toContain("page--gauche");
  });

  it("n'imprime plus de pages libres en fin de carnet, même demandées (15/10/2026)", () => {
    const liste = pages({ book_title: "Carnet", days: [jour("01"), jour("02")], pages_libres: 3 });
    // Colophon (D), deux étapes (G, D), et rien après.
    expect(liste.map(cote).join("")).toBe("DGD");
    expect(liste.some((c) => c.includes("page--libre"))).toBe(false);
  });

  it("met la première étape à gauche par une page blanche, sans réglure", () => {
    const html = renderTemplateToHtml({
      payload: { sans_couvertures: true, book_title: "Carnet", intro_text: "<p>Intro.</p>", pages_libres_avant: 1, days: [jour("01")] },
      profile: "print",
    });
    const blanche = html.match(/<div class="page page--libre[^"]*"><\/div>/);
    expect(blanche).not.toBeNull();
  });

  it("donne au récit le corps demandé par `taille_texte`", () => {
    const liste = pages({
      book_title: "Carnet",
      days: [
        { ...jour("01"), taille_texte: "serre" },
        { ...jour("02"), taille_texte: "ample" },
        { ...jour("03"), taille_texte: "énorme" },
      ],
    });
    expect(liste[1]).toContain("page--serre");
    expect(liste[2]).toContain("page--ample");
    expect(liste[3]).not.toContain("page--énorme");
  });
});

/** Sans navigateur installé, la mesure se saute, comme `pdfVector.test.ts`. */
async function chromiumDisponible(): Promise<boolean> {
  try {
    const { chromium } = await import("playwright-core");
    return existsSync(chromium.executablePath());
  } catch {
    return false;
  }
}
const avecChromium = await chromiumDisponible();

describe("gabarit — fond perdu de la version imprimeur", () => {
  const payload = (fond: boolean) => ({
    book_title: "Carnet",
    sans_couvertures: true,
    pages_libres_avant: 0,
    days: [
      jour("01"),
      { title: "", body_html: "", photos: [photo], layout_photo_page: true, pleine_page: true },
    ],
    ...(fond ? { fond_perdu: true } : {}),
  });

  it("n'agrandit la feuille que sur demande", () => {
    const avec = renderTemplateToHtml({ payload: payload(true), profile: "print" });
    expect(avec).toMatch(/<body class="[^"]*\bfond-perdu\b/);
    expect(avec).toContain("@page { size: 437.01pt 612.01pt");
    const sans = renderTemplateToHtml({ payload: payload(false), profile: "print" });
    expect(sans).not.toMatch(/<body class="[^"]*\bfond-perdu\b/);
    expect(sans).not.toContain("437.01pt");
  });

  it.runIf(avecChromium)("mesure sous Chromium : 3 mm autour de la page finie, colonne inchangée, pleine page bord à bord", async () => {
    const { chromium } = await import("playwright-core");
    const browser = await chromium.launch();
    try {
      const mesurer = async (fond: boolean) => {
        const page = await browser.newPage();
        await page.emulateMedia({ media: "print" });
        await page.setContent(renderTemplateToHtml({ payload: payload(fond), profile: "print" }));
        const mesure = await page.evaluate(`Array.from(document.querySelectorAll(".page--day")).map(function (p) {
          var r = p.getBoundingClientRect();
          var note = p.querySelector(".mb-note");
          var pleine = p.querySelector(".mb-pleine-page");
          return {
            largeur: r.width * 0.75,
            hauteur: r.height * 0.75,
            colonne: note ? [(note.getBoundingClientRect().left - r.left) * 0.75, note.getBoundingClientRect().width * 0.75] : null,
            pleine: pleine ? [pleine.getBoundingClientRect().width * 0.75, pleine.getBoundingClientRect().height * 0.75] : null
          };
        })`);
        await page.close();
        return mesure as { largeur: number; hauteur: number; colonne: [number, number] | null; pleine: [number, number] | null }[];
      };
      const [apercu, imprimeur] = [await mesurer(false), await mesurer(true)];
      const bleed = 8.504;
      // La page grandit de 2 × 3 mm, moins le jeu de 1,5 pt qui la fait tenir dans sa feuille.
      expect(imprimeur[0]!.largeur).toBeCloseTo(420 + 2 * bleed - 1.5, 0);
      expect(imprimeur[0]!.hauteur).toBeCloseTo(595 + 2 * bleed - 1.5, 0);
      // La colonne garde sa largeur et se décale de 3 mm.
      expect(imprimeur[0]!.colonne![1]).toBeCloseTo(apercu[0]!.colonne![1], 1);
      expect(imprimeur[0]!.colonne![0]).toBeCloseTo(apercu[0]!.colonne![0] + bleed, 0);
      // La photo en pleine page couvre toute la feuille, fond perdu compris.
      expect(imprimeur[1]!.pleine![0]).toBeCloseTo(imprimeur[1]!.largeur, 0);
      expect(imprimeur[1]!.pleine![1]).toBeCloseTo(imprimeur[1]!.hauteur, 0);
    } finally {
      await browser.close();
    }
  }, 60_000);
});

describe("gabarit — retouches du 13/10/2026", () => {
  /** Le corps seul : la feuille de style, en tête, nomme toutes les classes. */
  const html = (days: Record<string, unknown>[]) => {
    const rendu = renderTemplateToHtml({ payload: { book_title: "Carnet", sans_couvertures: true, pages_libres_avant: 0, days }, profile: "print" });
    return rendu.slice(rendu.indexOf("<body"));
  };
  const photos = (n: number) => Array.from({ length: n }, (_, i) => `https://exemple.test/${i}.jpg`);
  const planche = (extra: Record<string, unknown>) => ({ title: "", body_html: "", layout_photo_page: true, ...extra });

  it("entoure chaque photo d'un contour dessiné, sauf la pleine page", () => {
    const rendu = html([jour("01"), planche({ photos: photos(3) })]);
    const cadres = rendu.match(/class="mb-photo__cadre mb-photo__cadre--[abc]"/g) ?? [];
    const photosRendues = rendu.match(/<div class="mb-photo mb-photo--/g) ?? [];
    expect(cadres.length).toBe(photosRendues.length);
    expect(cadres.length).toBe(4);
    const pleine = html([planche({ photos: photos(1), pleine_page: true })]);
    expect(pleine).toContain("mb-photo--pleine-page");
    expect(pleine).not.toContain('class="mb-photo__cadre');
  });

  it("donne au contour d'une photo réduite la taille du tirage", () => {
    const rendu = html([planche({ photos: [{ url: photos(1)[0], fit: "contain", tirage: [100, 62] }, ...photos(2)] })]);
    expect(rendu).toMatch(/<span class="mb-photo__tirage" style="width: 100%; height: 62%"><img[^>]*\/><svg class="mb-photo__cadre/);
  });

  it("rend la planche de cinq photos en colonnes quand on la demande", () => {
    const colonnes = html([planche({ photos: photos(5), planche_colonnes: true })]);
    expect(colonnes).toContain("mb-photowall--colonnes");
    expect(colonnes.match(/mb-photo--colonne-[ab]/g)).toHaveLength(5);
    const rangees = html([planche({ photos: photos(5) })]);
    expect(rangees).not.toContain("mb-photowall--colonnes");
  });

  it("pose une photo seule au-dessus de la carte de chapitre, deux en bande", () => {
    const chapitre = (n: number) =>
      html([{ ...jour("01"), layout_story_opener: false, layout_chapter_map: true, map_svg: "data:image/svg+xml;base64,", photos: photos(n) }]);
    const une = chapitre(1);
    expect(une).toMatch(/class="mb-chapter__aside">\s*<div class="mb-photo mb-photo--chapitre/);
    expect(une).not.toContain('class="mb-gallery"');
    const deux = chapitre(2);
    expect(deux).not.toContain("mb-photo--chapitre");
    expect(deux).toContain('class="mb-gallery"');
  });
});

describe("gabarit — le fun fact à la place d'une photo (14/10/2026)", () => {
  const corps = (days: Record<string, unknown>[]) => {
    const rendu = renderTemplateToHtml({ payload: { book_title: "Carnet", sans_couvertures: true, pages_libres_avant: 0, days }, profile: "print" });
    return rendu.slice(rendu.indexOf("<body"));
  };
  const photos = (n: number) => Array.from({ length: n }, (_, i) => `https://exemple.test/${i}.jpg`);
  const fait = { fun_facts: ["Un fait sûr, tiré du récit."], fun_facts_title: "Infos" };
  /** Les emplacements de la page, dans l'ordre : l'URL de la photo, ou « fun fact ». */
  const emplacements = (html: string) =>
    [...html.matchAll(/<div class="mb-photo mb-photo--([^"]*)"[^>]*>(?:<span[^]*?<\/span>)?(?:<img src="([^"]+)")?/g)].map((m) =>
      m[1]!.includes("mb-photo--fun-fact") ? "fun fact" : (m[2] ?? "?"),
    );

  it("donne à la planche de k photos le gabarit de k + 1, le fun fact dans l'emplacement laissé libre", () => {
    // Trois photos et le fun fact au deuxième rang : la planche de quatre.
    const planche = corps([{ title: "", body_html: "", layout_photo_page: true, photos: photos(3), case_fun_fact: 1, ...fait }]);
    expect(emplacements(planche)).toEqual(["https://exemple.test/0.jpg", "fun fact", "https://exemple.test/1.jpg", "https://exemple.test/2.jpg"]);
    expect((planche.match(/<div class="mb-photowall__row/g) ?? []).length).toBe(2);
    // Une photo seule : la page d'album à deux emplacements.
    const album = corps([{ title: "", body_html: "", layout_photo_page: true, photos: photos(1), case_fun_fact: 1, ...fait }]);
    expect(album).toContain("mb-photowall--2");
    expect(emplacements(album)).toEqual(["https://exemple.test/0.jpg", "fun fact"]);
  });

  it("pose le fun fact dans le troisième emplacement d'un collage, jamais par-dessus une photo", () => {
    const recit = corps([{ ...jour("01"), layout_story_opener: false, layout_collage: true, photos: photos(2), case_fun_fact: 2, ...fait }]);
    expect(recit).toContain("mb-gallery--three");
    expect(emplacements(recit)).toEqual(["https://exemple.test/0.jpg", "https://exemple.test/1.jpg", "fun fact"]);
    // Plus de post-it posé sur les photos.
    expect(recit).not.toContain("mb-card--postit-");
  });

  it("garde la planche telle quelle sans `case_fun_fact` : le fun fact n'y a pas de place", () => {
    const pleine = corps([{ title: "", body_html: "", layout_photo_page: true, photos: photos(4), ...fait }]);
    expect(emplacements(pleine)).toHaveLength(4);
    expect(pleine).not.toContain("mb-photo--fun-fact");
    expect(pleine).not.toContain("Un fait sûr");
    // Sur une page de récit, la carte reste dans sa colonne, comme avant.
    const colonne = corps([{ ...jour("01"), layout_story_opener: false, layout_split_left: true, photos: photos(2), ...fait }]);
    expect(colonne).toContain("mb-split__aside");
    expect(colonne).not.toContain("mb-photo--fun-fact");
  });
});

describe("gabarit — l'inclinaison choisie par le composeur (09/12/2026)", () => {
  const page = (photos: unknown[]) => html({ days: [{ ...jour("1"), layout_split_left: true, layout_story_opener: false, photos }] });
  const balises = (h: string) => [...h.matchAll(/<div class="mb-photo mb-photo--tilt-[^"]*"[^>]*>/g)].map((m) => m[0]);

  it("applique l'angle de la photo par-dessus celui de son emplacement", () => {
    const [g, d] = balises(page([{ url: photo, angle: -4 }, { url: photo, angle: 3, poids: 1.2 }]));
    expect(g).toContain('style=" transform: rotate(-4deg);"');
    // La part de largeur d'une bande ajustée reste dans le même attribut.
    expect(d).toContain('style="flex-grow: 1.2; transform: rotate(3deg);"');
  });

  it("garde l'angle de l'emplacement à un payload qui n'en porte pas", () => {
    // Les échantillons du gabarit et les carnets déjà composés : leur rendu
    // ne bouge pas d'un pixel.
    for (const b of balises(page([photo, { url: photo }]))) expect(b).not.toContain("style=");
    expect(balises(page([{ url: photo, poids: 1.2 }, photo]))[0]).toContain('style="flex-grow: 1.2;"');
  });
});

describe("gabarit — l'inclinaison d'un sticker (09/12/2026)", () => {
  const sticker = (s: Record<string, unknown>) =>
    html({ days: [{ ...jour("1"), stickers: [{ url: "https://exemple.test/phare.png", place: "bottom-left", largeur: 90, ...s }] }] }).match(
      /<div class="mb-sticker mb-sticker--bottom-left"[^>]*><img[^>]*>/,
    )?.[0];

  it("tient droit un sticker à 0° : l'angle nul passe avant celui de la place", () => {
    // Le piège : un 0 pris pour « pas d'angle » laisserait le phare à −4°.
    expect(sticker({ angle: 0 })).toContain('style="transform: rotate(0deg)"');
    expect(sticker({ angle: -6 })).toContain('style="transform: rotate(-6deg)"');
  });

  it("garde l'angle de la place sans `angle`", () => {
    expect(sticker({})).toBeDefined();
    expect(sticker({})).not.toContain("transform");
  });
});

describe("gabarit — la carte contre la photo (09/12/2026)", () => {
  const page = (photos: unknown[]) => html({ days: [{ ...jour("1"), fun_facts: ["Bogotá est perchée à 2 640 m."], photos }] });
  const carte = (h: string) => h.match(/<div class="mb-card [^"]*"/)?.[0] ?? "";

  it("élargit la carte flottante jusque sous la photo posée à côté d'elle", () => {
    expect(carte(page([photo]))).toContain("mb-card--contre");
  });

  it("laisse sa largeur à la carte qui n'a pas de photo à côté", () => {
    // Sans photo, rien sous quoi glisser : la carte s'élargirait jusqu'au bord de la page.
    expect(carte(page([]))).not.toBe("");
    expect(carte(page([]))).not.toContain("mb-card--contre");
  });
});

describe("gabarit — le fil derrière la zone flottante et les photos en tête (09/12/2026)", () => {
  const page = (jourDe: Record<string, unknown>) => html({ days: [{ ...jour("1"), ...jourDe }] });
  const fils = (h: string) => [...h.matchAll(/<div class="mb-path mb-path--([abc])"/g)].map((m) => m[1]);
  /** Ce qui précède le premier tracé : la balise ouvrante de ce qui le porte. */
  const porteur = (h: string) => h.slice(0, h.indexOf('<div class="mb-path')).match(/<div class="([^"]*)"[^>]*>\s*$/)?.[1] ?? "";

  it("dessine le tracé dans la zone flottante, derrière la photo et le post-it", () => {
    const h = page({ trace: "b", fun_facts: ["Bogotá est perchée à 2 640 m."] });
    expect(fils(h)).toEqual(["b"]);
    expect(porteur(h)).toBe("mb-day__floats");
  });

  it("le dessine derrière les deux photos en tête quand elles n'ont pas de post-it", () => {
    const tete = { layout_story_opener: false, layout_photos_en_tete: true, photos: [photo, photo], trace: "a" };
    expect(porteur(page(tete))).toBe("mb-tete");
    // Avec un post-it, le tracé reste à côté de lui, en bas : un seul par page.
    const avecEncart = page({ ...tete, fun_facts: ["Un fait."] });
    expect(fils(avecEncart)).toEqual(["a"]);
    expect(porteur(avecEncart)).toContain("mb-bas");
  });

  it("n'en dessine aucun quand le composeur n'en veut pas", () => {
    expect(fils(page({ trace: "aucun", fun_facts: ["Un fait."] }))).toEqual([]);
  });
});

describe("gabarit — les tracés se raccordent au pli (09/12/2026)", () => {
  /**
   * Deux tracés posés à la même hauteur ne se raccordent que si leurs bouts y
   * sont : avant, chacun entrait et sortait à sa hauteur (26 → 14, 40 → 20,
   * 14 → 44 sur 60). Ils sont maintenant à plat, à y = 20, là où tombent les
   * bords de la page — et leur boucle pend sous cette ligne, pour ressortir
   * sous les photos.
   */
  const traces = [1, 2, 3].map((n) => {
    const d = html({ days: [jour("1")] }).match(new RegExp(`<symbol id="mb-path-${n}"[^>]*>\\s*<path d="([^"]+)"`))?.[1] ?? "";
    const nombres = (d.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number);
    return Array.from({ length: nombres.length / 2 }, (_, i) => ({ x: nombres[2 * i]!, y: nombres[2 * i + 1]! }));
  });

  it("a ses deux bouts à la même hauteur, à plat là où tombent les bords de la page", () => {
    for (const points of traces) {
      expect(points.length).toBeGreaterThan(20);
      expect(points[0]).toEqual({ x: 0, y: 20 });
      expect(points.at(-1)).toEqual({ x: 500, y: 20 });
      // Le bord de la page tombe entre 32 et 48 unités d'un côté, 439 et 453 de l'autre.
      for (const p of points.filter((q) => q.x <= 60 || q.x >= 426)) expect(p.y).toBe(20);
    }
  });

  it("garde sa boucle sous la ligne, d'où elle ressort sous les photos", () => {
    for (const points of traces) {
      expect(Math.min(...points.map((p) => p.y))).toBe(20);
      expect(Math.max(...points.map((p) => p.y))).toBeGreaterThan(50);
    }
  });
});

describe("gabarit — le fil en bas de la feuille (09/12/2026)", () => {
  const page = (jourDe: Record<string, unknown>) => html({ days: [{ ...jour("1"), ...jourDe }] });
  // Quel que soit le dessin, et même sans dessin : un tracé posé sur la feuille.
  const deLaPage = (h: string) => (h.match(/<div class="mb-path [^"]*mb-path--page"/g) ?? []).length;
  const tous = (h: string) => (h.match(/<div class="mb-path /g) ?? []).length;

  it("pose le tracé sur la feuille pour un récit sans photo ni post-it, et pour le récit qui contourne une photo", () => {
    expect(deLaPage(page({ trace: "a", photos: [] }))).toBe(1);
    const contourne = { layout_story_opener: false, layout_recit_photo: true, trace: "b" };
    expect(deLaPage(page(contourne))).toBe(1);
    // Avec son post-it aussi : le tracé passe derrière lui.
    expect(deLaPage(page({ ...contourne, fun_facts: ["Un fait."] }))).toBe(1);
    expect(deLaPage(page({ layout_story_opener: false, layout_hero_top: true, trace: "c" }))).toBe(1);
  });

  it("n'en pose qu'un : la zone flottante garde le sien", () => {
    const avecPhoto = page({ trace: "a" });
    expect(deLaPage(avecPhoto)).toBe(0);
    expect(tous(avecPhoto)).toBe(1);
    expect(tous(page({ trace: "a", photos: [] }))).toBe(1);
  });

  it("ne le pose jamais de lui-même : le composeur seul sait que le bas est libre", () => {
    // Sans `trace`, le gabarit dessine un tracé sur les pages de gauche qui ont
    // une bande. Pas celui-ci : sous un récit long, il passerait sur le texte.
    const sans = { photos: [] };
    for (const jours of [[{ ...jour("1"), ...sans }], [{ ...jour("1"), ...sans }, { ...jour("2"), ...sans }]]) {
      expect(deLaPage(html({ days: jours }))).toBe(0);
    }
    expect(deLaPage(page({ trace: "aucun", photos: [] }))).toBe(0);
  });
});

describe("les contours des photos et l'étiquette (Gaëlle, 21/12/2026)", () => {
  const corps = (rendu: string) => /<body class="([^"]*)"/.exec(rendu)?.[1] ?? "";

  it("dessine le contour des photos par défaut, et le retire seulement quand le réglage l'éteint", () => {
    // L'atelier l'envoie toujours à `true` (Paul, 21/12/2026) ; l'app, selon « Extras ».
    expect(corps(html({ book_title: "Carnet", days: [jour("01")] }))).not.toContain("sans-contours");
    expect(corps(html({ book_title: "Carnet", photo_frames_enabled: true, days: [jour("01")] }))).not.toContain("sans-contours");
    expect(corps(html({ book_title: "Carnet", photo_frames_enabled: false, days: [jour("01")] }))).toContain("sans-contours");
  });

  it("pose l'étiquette sous le cliché, hors de l'image, du contour et du scotch", () => {
    const rendu = html({
      book_title: "Carnet",
      days: [{ ...jour("01"), photos: [{ url: photo, label: "Europa Point", tape_corner: "bottom-left" }] }],
    });
    const bloc = /<div class="mb-photo [^"]*mb-photo--etiquetee[^"]*"[^>]*>([\s\S]*?)<\/div>/.exec(rendu)?.[1] ?? "";
    expect(bloc).toMatch(/^<span class="mb-photo__cliche">[\s\S]*<img[\s\S]*<\/span><span class="mb-photo__label/);
    // Le scotch et le contour restent dans le cliché : ils suivent l'image.
    const cliche = /<span class="mb-photo__cliche">([\s\S]*?)<\/span><span class="mb-photo__label/.exec(bloc)?.[1] ?? "";
    expect(cliche).toContain("mb-photo__tape");
    expect(cliche).toContain("mb-photo__cadre");
    expect(bloc).toContain("Europa Point");
  });

  it("une photo sans étiquette garde sa forme", () => {
    const rendu = html({ book_title: "Carnet", days: [jour("01")] });
    expect(rendu).not.toContain(`<span class="mb-photo__cliche">`);
  });
});

describe("une photo rognée garde son JPEG dans le PDF (30/12/2026)", () => {
  /**
   * Rognée par `object-fit: cover`, une photo sortait du Chromium 97
   * d'APITemplate en pixels bruts : 1 951 Ko au lieu de 231, et 152 Mo pour le
   * carnet de Gaëlle au lieu de 25. Dessinée entière dans un SVG qui la rogne,
   * elle garde son JPEG — mesuré sur ce Chromium-là.
   */
  const rendu = (photo: Record<string, unknown>) =>
    html({ book_title: "Carnet", days: [{ ...jour("01"), photos: [photo] }] });
  const blocPhoto = (r: string) => /<div class="mb-photo [^"]*"[^>]*>[\s\S]*?<\/div>/.exec(r.slice(r.indexOf("<body")))?.[0] ?? "";

  it("dessine la photo entière dans un SVG qui la rogne au centre", () => {
    const bloc = blocPhoto(rendu({ url: photo, format: 0.75, vue: "0 0 0.75 1" }));
    expect(bloc).toContain('<svg class="mb-photo__image" viewBox="0 0 0.75 1" preserveAspectRatio="xMidYMid slice"');
    expect(bloc).toContain(`<image href="${photo}" width="0.75" height="1" preserveAspectRatio="none" />`);
    expect(bloc).not.toContain("<img");
  });

  it("ancre en haut la photo qu'on cadre sur son haut", () => {
    const bloc = blocPhoto(rendu({ url: photo, format: 0.56, vue: "0 0.06 0.56 0.8", haut: true, focus: "50% 30%" }));
    expect(bloc).toContain('viewBox="0 0.06 0.56 0.8" preserveAspectRatio="xMidYMin slice"');
  });

  it("garde l'image d'avant sans format, et pour une photo qu'on ne rogne pas", () => {
    expect(blocPhoto(rendu({ url: photo }))).toContain(`<img src="${photo}"`);
    expect(blocPhoto(rendu({ url: photo, fit: "contain", format: 0.75, vue: "0 0 0.75 1" }))).toContain(`<img src="${photo}"`);
  });
});
