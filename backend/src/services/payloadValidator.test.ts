import { describe, expect, it } from "vitest";
import { loadSamplePayload } from "../lib/templates.js";
import {
  motsReprisAuRecit,
  EDITORIAL_LIMITS,
  LENGTH_HINTS,
  STEP_SIZES,
  groupSteps,
  pageCapacity,
  sizeForStep,
  splitParagraphs,
  validatePayload,
} from "./payloadValidator.js";

/**
 * Le payload d'exemple du dépôt est la référence : c'est lui qui alimente
 * APITemplate.io aujourd'hui. S'il cesse de passer le validateur, c'est le
 * validateur qui a tort.
 */
describe("validatePayload — référence du dépôt", () => {
  it("accepte MemoBook Generator/templates/travel-journal/data.json", () => {
    const result = validatePayload(loadSamplePayload());

    expect(result.errors).toEqual([]);
    expect(result.valid).toBe(true);
  });

  it("signale l'intro trop découpée sans la rejeter", () => {
    const result = validatePayload(loadSamplePayload());

    expect(result.warnings.map((warning) => warning.path)).toContain("intro_text");
  });
});

/** Un récit de taille S (290 caractères), la cible du barème. */
const RECIT_S = `<p>${"a".repeat(290)}</p>`;

function minimalPayload(day: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    book_title: "Carnet de test",
    days: [
      {
        title: "Jour 1",
        day_intro: { day_number: "01" },
        body_html: RECIT_S,
        layout_hero_top: true,
        ...day,
      },
    ],
  };
}

describe("validatePayload — schéma", () => {
  it("rejette un payload sans book_title", () => {
    const payload = minimalPayload();
    delete payload["book_title"];

    const result = validatePayload(payload);

    expect(result.valid).toBe(false);
    expect(result.errors.some((issue) => issue.message.includes("book_title"))).toBe(true);
  });

  it("rejette un jour sans body_html", () => {
    const result = validatePayload({
      book_title: "Carnet",
      days: [{ title: "Jour 1", layout_hero_top: true }],
    });

    expect(result.valid).toBe(false);
    expect(result.errors.some((issue) => issue.message.includes("body_html"))).toBe(true);
  });

  it("rejette autre chose qu'un objet", () => {
    expect(validatePayload(null).valid).toBe(false);
    expect(validatePayload([]).valid).toBe(false);
    expect(validatePayload("carnet").valid).toBe(false);
  });
});

describe("validatePayload — règles éditoriales de LAYOUT_KB", () => {
  it("rejette un jour sans aucun layout activé", () => {
    const result = validatePayload({
      book_title: "Carnet",
      days: [{ title: "Jour 1", body_html: "<p>Récit.</p>" }],
    });

    expect(result.valid).toBe(false);
    expect(result.errors[0]?.message).toContain("aucun layout activé");
  });

  it("rejette trois layouts activés sur le même jour", () => {
    const result = validatePayload(
      minimalPayload({ layout_collage: true, layout_timeline: true }),
    );

    expect(result.valid).toBe(false);
    expect(result.errors[0]?.message).toContain("3 layouts activés");
  });

  it("tolère deux layouts mais le signale", () => {
    const result = validatePayload(minimalPayload({ layout_collage: true }));

    expect(result.valid).toBe(true);
    expect(result.warnings[0]?.message).toContain("2 layouts activés");
  });

  it("rejette un paragraphe qui déborderait de la page", () => {
    const tooLong = "a".repeat(EDITORIAL_LIMITS.bodyHtmlCharsPerParagraph + 1);
    const result = validatePayload(minimalPayload({ body_html: `<p>${tooLong}</p>` }));

    expect(result.valid).toBe(false);
    expect(result.errors[0]?.path).toBe("days[0].body_html[¶1]");
  });

  it("accepte plusieurs paragraphes courts là où un seul long échoue", () => {
    // 2 × 265 = 530 caractères, taille M : ça tient sur `layout_collage`, qui
    // en accepte 540. Le même texte en un seul paragraphe dépasserait la
    // limite par paragraphe.
    const paragraph = "a".repeat(265);
    const result = validatePayload(
      minimalPayload({
        layout_hero_top: false,
        layout_collage: true,
        body_html: `<p>${paragraph}</p><p>${paragraph}</p>`,
      }),
    );

    expect(result.errors).toEqual([]);
    expect(result.valid).toBe(true);
  });

  it("avertit quand la première étape commencerait sur une page de droite", () => {
    const jour = { title: "Jour 1", day_intro: { day_number: "01" }, body_html: RECIT_S, layout_story_opener: true };
    const avecIntro = validatePayload({ book_title: "Carnet", intro_text: "<p>Intro.</p>", days: [jour] });
    expect(avecIntro.warnings.map((w) => w.message).join(" ")).toContain("page de droite");
    const corrige = validatePayload({ book_title: "Carnet", intro_text: "<p>Intro.</p>", pages_libres_avant: 1, days: [jour] });
    expect(corrige.warnings.map((w) => w.message).join(" ")).not.toContain("page de droite");
  });

  it("refuse un récit coupé par une page de photos, et signale une étape sans photo au nombre de pages impair", () => {
    const photos = ["a", "b", "c"].map((id) => `https://exemple.test/${id}.jpg`);
    const page = (day: Record<string, unknown>) => ({ title: "", body_html: "<p>Un passage du récit.</p>", ...day });
    const coupe = validatePayload({
      book_title: "Carnet",
      days: [
        page({ title: "Jour 1", day_intro: { day_number: "01" }, layout_story_opener: true }),
        { title: "", body_html: "", photos, layout_photo_page: true },
        page({ layout_story_facts: true }),
      ],
    });
    expect(coupe.errors.map((e) => e.message).join(" ")).toContain("le récit est coupé");
    // Une étape qui a des photos peut être impaire : celles de fin d'étape
    // font un album plutôt qu'une page chacune (Paul, 21/12/2026).
    expect(coupe.warnings.map((w) => w.message).join(" ")).not.toContain("nombre impair");

    const sansPhoto = validatePayload({
      book_title: "Carnet",
      days: [
        page({ title: "Jour 1", day_intro: { day_number: "01" }, layout_story_opener: true }),
        page({ layout_story_facts: true }),
        page({ layout_story_facts: true }),
      ],
    });
    expect(sansPhoto.warnings.map((w) => w.message).join(" ")).toContain("nombre impair");

    const enFin = validatePayload({
      book_title: "Carnet",
      days: [
        page({ title: "Jour 1", day_intro: { day_number: "01" }, layout_story_opener: true }),
        { title: "", body_html: "", photos: photos.slice(0, 1), layout_photo_page: true },
      ],
    });
    expect(enFin.errors).toEqual([]);
    expect(enFin.warnings.map((w) => w.message).join(" ")).not.toContain("nombre impair");
  });

  it("n'accepte un trio que sur une page de suite, avec trois photos et deux paragraphes au plus", () => {
    const photos = ["a", "b", "c"].map((id) => `https://exemple.test/${id}.jpg`);
    const suite = (day: Record<string, unknown>) => ({
      book_title: "Carnet",
      days: [
        { title: "Jour 1", day_intro: { day_number: "01" }, body_html: RECIT_S, layout_story_opener: true },
        { title: "", body_html: "<p>Un court passage pour finir l'étape.</p>", photos, ...day },
      ],
    });
    expect(validatePayload(suite({ layout_trio_portrait: true })).valid).toBe(true);
    expect(validatePayload(suite({ layout_trio_landscape: true })).valid).toBe(true);

    const sousBandeau = validatePayload(minimalPayload({ layout_hero_top: false, layout_trio_portrait: true, photos }));
    expect(sousBandeau.errors.map((e) => e.message).join(" ")).toContain("réservé aux pages de suite");

    const deuxPhotos = validatePayload(suite({ layout_trio_portrait: true, photos: photos.slice(0, 2) }));
    expect(deuxPhotos.errors.map((e) => e.message).join(" ")).toContain("exige 3 photos");

    const troisParagraphes = validatePayload(
      suite({ layout_trio_landscape: true, body_html: "<p>Un.</p><p>Deux.</p><p>Trois.</p>" }),
    );
    expect(troisParagraphes.errors.map((e) => e.message).join(" ")).toContain("en tient 2 au plus");
  });

  it("rejette un fun fact trop long", () => {
    const result = validatePayload(
      minimalPayload({ fun_facts: ["f".repeat(EDITORIAL_LIMITS.funFactChars + 1)] }),
    );

    expect(result.valid).toBe(false);
    expect(result.errors[0]?.path).toBe("days[0].fun_facts[0]");
  });

  it("rejette plus de trois highlights", () => {
    const result = validatePayload(
      minimalPayload({ highlights: ["un", "deux", "trois", "quatre"] }),
    );

    expect(result.valid).toBe(false);
    expect(result.errors[0]?.message).toContain("4 bullets");
  });

  it("rejette un highlight trop long", () => {
    const result = validatePayload(
      minimalPayload({ highlights: ["h".repeat(EDITORIAL_LIMITS.highlightChars + 1)] }),
    );

    expect(result.valid).toBe(false);
    expect(result.errors[0]?.path).toBe("days[0].highlights[0]");
  });

  it("applique les mêmes limites à opener_body_html", () => {
    const tooLong = "a".repeat(EDITORIAL_LIMITS.bodyHtmlCharsPerParagraph + 1);
    const result = validatePayload(
      minimalPayload({
        layout_hero_top: false,
        layout_story_opener: true,
        opener_body_html: `<p>${tooLong}</p>`,
      }),
    );

    expect(result.valid).toBe(false);
    expect(result.errors[0]?.path).toBe("days[0].opener_body_html[¶1]");
  });
});

describe("splitParagraphs", () => {
  it("découpe sur les balises <p>", () => {
    expect(splitParagraphs("<p>Un</p><p>Deux</p>")).toEqual(["Un", "Deux"]);
  });

  it("traite un double <br> comme une rupture de paragraphe", () => {
    expect(splitParagraphs("Un<br><br>Deux")).toEqual(["Un", "Deux"]);
  });

  it("garde un simple <br> à l'intérieur du paragraphe", () => {
    expect(splitParagraphs("Un<br>Deux")).toEqual(["UnDeux"]);
  });

  it("retire le balisage inline sans le compter dans la longueur", () => {
    expect(splitParagraphs("<p>Un <strong>mot</strong> fort</p>")).toEqual([
      "Un mot fort",
    ]);
  });

  it("ignore les paragraphes vides", () => {
    expect(splitParagraphs("<p></p><p>Un</p>")).toEqual(["Un"]);
  });
});

/**
 * Le barème S/M/L/XL. Les valeurs testées ici sont celles que
 * `scripts/calibrate-lengths.ts` a relevées sur le rendu : ce sont elles qui
 * font autorité, pas l'intuition.
 */
describe("barème S / M / L / XL", () => {
  const recit = (chars: number, paragraphes = 1): string =>
    Array.from({ length: paragraphes }, () => `<p>${"a".repeat(Math.round(chars / paragraphes))}</p>`).join("");

  const etape = (
    chars: number,
    day: Record<string, unknown> = {},
    paragraphes = 1,
  ): Record<string, unknown> => ({
    book_title: "Carnet",
    days: [
      {
        title: "Étape",
        day_intro: { day_number: "01" },
        body_html: recit(chars, paragraphes),
        layout_story_opener: true,
        ...day,
      },
    ],
  });

  it("range chaque longueur dans une seule taille", () => {
    expect(sizeForStep(290)).toBe("S");
    expect(sizeForStep(470)).toBe("M");
    expect(sizeForStep(720)).toBe("L");
    expect(sizeForStep(1150)).toBe("XL");
    expect(sizeForStep(1850)).toBe("XXL");
  });

  it("laisse les longueurs sous S sans taille", () => {
    expect(sizeForStep(STEP_SIZES.S.min - 1)).toBeUndefined();
  });

  it("couvre 200 → 2300 sans trou entre deux tailles", () => {
    for (let chars = STEP_SIZES.S.min; chars <= STEP_SIZES.XXL.max; chars += 1) {
      expect(sizeForStep(chars), `${chars} caractères`).toBeDefined();
    }
  });

  it("accepte une étape de taille M sur le layout par défaut", () => {
    const result = validatePayload(etape(470, {}, 2));

    expect(result.errors).toEqual([]);
  });

  it("refuse une étape de taille M sur `layout_hero_top`, qui plafonne à 380", () => {
    const result = validatePayload(
      etape(470, { layout_story_opener: false, layout_hero_top: true }, 2),
    );

    expect(result.valid).toBe(false);
    expect(result.errors[0]?.message).toContain("qui en tient 380");
  });

  it("nomme le layout de repli quand la page est trop pleine", () => {
    const result = validatePayload(
      etape(470, { layout_story_opener: false, layout_hero_top: true }, 2),
    );

    expect(result.errors[0]?.message).toContain("layout_chapter_map");
  });

  it("refuse une étape sous S quand une photo aurait pu porter la page", () => {
    const result = validatePayload(etape(150, { photos: ["https://cdn.test/a.jpg"] }));

    expect(result.valid).toBe(false);
    expect(result.errors[0]?.message).toContain("layout_hero_top");
  });

  it("accepte la même étape courte sur `layout_hero_top`", () => {
    const result = validatePayload(
      etape(150, {
        layout_story_opener: false,
        layout_hero_top: true,
        photos: ["https://cdn.test/a.jpg"],
      }),
    );

    expect(result.errors).toEqual([]);
  });

  it("se contente d'avertir quand rien n'aurait pu porter la page", () => {
    // Ni photo ni carte : aucun layout n'aurait fait mieux. Refuser le carnet
    // demanderait à l'utilisateur une correction qu'il ne peut pas faire.
    const result = validatePayload(etape(150));

    expect(result.errors).toEqual([]);
    expect(result.warnings.map((w) => w.message).join(" ")).toContain("rien pour porter la page");
  });

  it("laisse passer une étape très courte que l'image porte", () => {
    const result = validatePayload(
      etape(60, {
        layout_story_opener: false,
        layout_hero_top: true,
        photos: ["https://cdn.test/a.jpg"],
      }),
    );

    expect(result.errors).toEqual([]);
  });

  it("refuse une étape au-dessus de XXL", () => {
    const result = validatePayload({
      book_title: "Carnet",
      days: [
        {
          title: "Étape",
          day_intro: { day_number: "01" },
          body_html: recit(540, 2),
          layout_story_opener: true,
        },
        { title: "Suite", body_html: recit(950, 4), layout_story_opener: true },
        { title: "Suite", body_html: recit(950, 4), layout_story_opener: true },
      ],
    });

    expect(result.valid).toBe(false);
    expect(result.errors.some((issue) => issue.message.includes(LENGTH_HINTS.tropLong))).toBe(true);
  });

  it("accepte une taille L répartie sur deux entrées consécutives", () => {
    const result = validatePayload({
      book_title: "Carnet",
      days: [
        {
          title: "Étape",
          day_intro: { day_number: "01" },
          body_html: recit(400, 2),
          layout_story_opener: true,
        },
        { title: "", body_html: recit(400, 2), layout_story_opener: true },
      ],
    });

    expect(result.errors).toEqual([]);
  });
});

describe("groupSteps", () => {
  it("ouvre une étape à chaque `day_intro`", () => {
    const steps = groupSteps([
      { day_intro: {} },
      {},
      { day_intro: {} },
    ]);

    expect(steps.map((step) => step.days.length)).toEqual([2, 1]);
    expect(steps.map((step) => step.start)).toEqual([0, 2]);
  });

  it("ouvre une étape même si la première journée n'a pas de bandeau", () => {
    expect(groupSteps([{}, {}])).toHaveLength(1);
  });
});

describe("pageCapacity", () => {
  it("plafonne `layout_split_left` à 230 quand la carte info rétrécit la colonne", () => {
    const base = { day_intro: {}, layout_split_left: true, photos: ["a", "b"] };

    expect(pageCapacity(base)).toBe(540);
    expect(pageCapacity({ ...base, fun_facts: ["un fait"] })).toBe(230);
  });

  it("plafonne une ouverture de chapitre qui porte aussi une bande d'images", () => {
    const base = { day_intro: {}, layout_chapter_map: true };

    expect(pageCapacity(base)).toBe(500);
    expect(pageCapacity({ ...base, photos: ["a", "b"] })).toBe(300);
    expect(pageCapacity({ ...base, photos: ["a", "b"], fun_facts: ["f"] })).toBe(110);
  });

  it("ouvre la page de suite, qui n'a ni bandeau ni titre", () => {
    expect(pageCapacity({ layout_story_opener: true })).toBe(860);
    expect(pageCapacity({ day_intro: {}, layout_story_opener: true })).toBe(540);
  });

  it("accepte 8 % de plus en corps serré", () => {
    expect(pageCapacity({ layout_story_opener: true, taille_texte: "serre" })).toBe(920);
    expect(pageCapacity({ day_intro: {}, layout_story_opener: true, taille_texte: "serre" })).toBe(580);
    expect(pageCapacity({ day_intro: {}, layout_story_opener: true, taille_texte: "ample" })).toBe(540);
  });

  it("rend sa place au récit quand un bloc interactif remplace la zone du bas", () => {
    expect(pageCapacity({ day_intro: {}, layout_story_opener: true, prompt: { label: "x" } })).toBe(
      740,
    );
  });

  it("donne une capacité nulle à `layout_photo_page`, qui ne rend aucun récit", () => {
    expect(pageCapacity({ day_intro: {}, layout_photo_page: true })).toBe(0);
  });
});

describe("EDITORIAL_LIMITS", () => {
  it("déduit la limite par paragraphe du barème plutôt que de l'inventer", () => {
    expect(EDITORIAL_LIMITS.bodyHtmlCharsPerParagraph).toBe(STEP_SIZES.S.max);
  });
});

describe("motsReprisAuRecit", () => {
  const jour = (recit: string) => ({ body_html: `<p>${recit}</p>` });

  it("attrape l'encart qui redit la phrase qu'il surplombe", () => {
    // Le cas d'école, page 10 du carnet de Gaëlle.
    const recit = jour("Pour la soirée, le dress code est annoncé : noir et blanc, avec une touche de rouge.");
    const encart = "Le dress code noir et blanc avec une touche de rouge est souvent utilisé pour des soirées élégantes.";
    expect(motsReprisAuRecit(encart, recit)).toBe(8);
  });

  it("laisse passer un encart qui nomme son sujet sans le paraphraser", () => {
    expect(
      motsReprisAuRecit(
        "Les macaques de Gibraltar sont les seuls singes sauvages d'Europe.",
        jour("Plus haut sur le rocher : on croise les macaques, et une belle vue sur Gibraltar."),
      ),
    ).toBeLessThanOrEqual(EDITORIAL_LIMITS.maxMotsConsecutifsRepris);

    expect(
      motsReprisAuRecit(
        "Le pastel de Belém est un secret bien gardé depuis 1837.",
        jour("Passage obligé dans la fabrique du pastel de Belém !"),
      ),
    ).toBeLessThanOrEqual(EDITORIAL_LIMITS.maxMotsConsecutifsRepris);
  });

  it("ignore la casse, les accents et la ponctuation", () => {
    // 7 et non 6 : l'apostrophe sépare « l » de « horloge ».
    expect(motsReprisAuRecit("LA TOUR, DE L'HORLOGE ; DE CADIX", jour("la tour de l'horloge de Cadix"))).toBe(7);
  });

  it("lit tout le récit de l'étape, ouverture et suite comprises", () => {
    const encart = "le theatre romain de Gades";
    expect(motsReprisAuRecit(encart, { opener_body_html: "<p>On passe par le theatre romain de Gades.</p>" })).toBe(5);
    expect(motsReprisAuRecit(encart, { body_html_apres: "<p>Puis le theatre romain de Gades.</p>" })).toBe(5);
  });

  it("rend 0 quand il n'y a rien à comparer", () => {
    expect(motsReprisAuRecit("", jour("un récit"))).toBe(0);
    expect(motsReprisAuRecit("un encart", {})).toBe(0);
  });
});

describe("la redondance d'un encart dans validatePayload", () => {
  const avecEncart = (recit: string, fact: string) => {
    const payload = structuredClone(loadSamplePayload());
    const jours = payload["days"] as Record<string, unknown>[];
    payload["days"] = [{ ...jours[0]!, body_html: `<p>${recit}</p>`, fun_facts: [fact] }];
    return payload;
  };
  const redondances = (p: unknown) =>
    validatePayload(p).errors.filter((e) => e.message.includes("repris au récit"));

  it("refuse l'encart qui paraphrase", () => {
    const p = avecEncart(
      "Pour la soirée, le dress code est annoncé : noir et blanc, avec une touche de rouge.",
      "Le dress code noir et blanc avec une touche de rouge est souvent utilisé pour des soirées élégantes.",
    );
    const trouvees = redondances(p);
    expect(trouvees).toHaveLength(1);
    expect(trouvees[0]!.path).toContain("fun_facts");
  });

  it("accepte l'encart qui apporte un fait", () => {
    expect(
      redondances(
        avecEncart(
          "Pour la soirée, le dress code est annoncé : noir et blanc, avec une touche de rouge.",
          "Le restaurant Gattopardo tient son nom du film de Visconti, sorti en 1963.",
        ),
      ),
    ).toEqual([]);
  });

  it("ne refuse aucun encart des échantillons du dépôt", () => {
    // Si ce test tombe, c'est que la limite est trop serrée pour du contenu
    // légitime — pas qu'il faut retoucher l'échantillon.
    expect(redondances(loadSamplePayload())).toEqual([]);
  });
});

describe("un récit coupé par des pages de photos (30/12/2026)", () => {
  /**
   * Le récit d'une étape se lit d'un seul tenant (LAYOUT_KB § « Structure
   * d'une étape ») — sauf quand le carnet porte toutes les photos du voyageur
   * au fil du récit (`photos_intercalees`, Gaëlle, 29/12/2026) : l'album d'un
   * passage vient alors juste après lui.
   */
  const recit = (intro = false) => ({
    title: "Cadix",
    ...(intro ? { day_intro: { day_number: "05", location: "Cadix" } } : {}),
    body_html: "<p>" + "Une belle journée à Cadix, entre le port et la cathédrale. ".repeat(4) + "</p>",
    photos: ["https://exemple.test/a.jpg"],
    layout_story_opener: true,
  });
  const album = { title: "", body_html: "", photos: ["https://exemple.test/b.jpg", "https://exemple.test/c.jpg", "https://exemple.test/d.jpg"], layout_photo_page: true };
  const coupe = (extra: Record<string, unknown> = {}) =>
    validatePayload({ book_title: "Carnet", days: [recit(true), album, recit()], ...extra });
  const messages = (r: ReturnType<typeof validatePayload>) => r.errors.map((e) => e.message).join(" ");

  it("le refuse en temps normal", () => {
    expect(messages(coupe())).toMatch(/le récit est coupé/);
  });

  it("l'admet quand toutes les photos vont au fil du récit", () => {
    expect(messages(coupe({ photos_intercalees: true }))).not.toMatch(/le récit est coupé/);
  });
});
