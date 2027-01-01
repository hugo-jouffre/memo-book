import { Ajv, type ValidateFunction } from "ajv";
import addFormatsModule from "ajv-formats";
import { loadPayloadSchema } from "../lib/templates.js";

// `ajv-formats` est un module CommonJS dont l'export par défaut est la fonction
// elle-même. Sous `module: NodeNext`, TypeScript la voit comme un espace de
// noms : le cast rétablit la signature réelle, la valeur d'exécution est bonne.
const addFormats = addFormatsModule as unknown as typeof addFormatsModule.default;

/**
 * Deux niveaux de contrôle sur le payload produit par le modèle :
 *
 * 1. le JSON Schema de `MemoBook Generator/templates/travel-journal/gpt_image_schema.yaml`, qui
 *    dit ce qui existe ;
 * 2. les règles éditoriales de `LAYOUT_KB.md`, qui disent ce qui tient dans la
 *    page. Ces limites de longueur existent pour éviter le débordement à
 *    l'impression : les faire respecter côté serveur, pas seulement les
 *    suggérer au modèle.
 */

/**
 * Barème S / M / L / XL — mesuré en rendant le gabarit, pas estimé.
 *
 * Le problème qu'il résout : la mise en page comptait par layout, la rédaction
 * écrivait librement, et une étape allait de 200 à 1260 caractères sans que
 * personne ne sache laquelle tenait sur la page. Les deux agents comptent
 * désormais la même chose — **le récit d'une étape entière**, jamais un
 * paragraphe isolé. Le nombre de paragraphes se déduit de la taille, il ne la
 * définit pas.
 *
 * Chaque borne haute est un plafond relevé par `scripts/calibrate-lengths.ts`,
 * qui rend chaque layout à longueur croissante et note le point où la bande de
 * photos se comprime ou le contenu passe sous la marge. Redériver le barème,
 * c'est relancer ce script — pas rouvrir cette table.
 *
 * `max` est inclusif ; les fourchettes sont contiguës et couvrent 200 → 2300.
 * `paragraphes` est une **cible de rédaction**, pas un plafond : ce qui se
 * vérifie, c'est le nombre de paragraphes que chaque page peut porter
 * (`PARAGRAPHS_PER_PAGE`), parce que c'est lui qui a été mesuré.
 *
 * Les bornes datent de la colonne de 360 pt. Les marges de reliure
 * (12/10/2026) ont retiré environ 3 % à chaque page (`LAYOUT_CAPACITY`), mais
 * le barème reste une cible de rédaction : l'étape prend désormais autant de
 * pages qu'il lui faut (six au plus), et c'est `LAYOUT_CAPACITY` qui décide
 * des coupes.
 */
export const STEP_SIZES = {
  /** Un souvenir, une page. Le cas le plus courant. */
  S: { min: 200, max: 379, cible: 290, paragraphes: 1, pages: 1 },
  /** Une page bien remplie : le plafond mesuré d'une page à bandeau. */
  M: { min: 380, max: 559, cible: 470, paragraphes: 2, pages: 1 },
  /** Deux pages : la première porte le bandeau, la seconde enchaîne. */
  L: { min: 560, max: 899, cible: 720, paragraphes: 3, pages: 2 },
  /** 1440 = 560 (page à bandeau) + 880 (page de suite). Les deux mesurés. */
  XL: { min: 900, max: 1440, cible: 1150, paragraphes: 4, pages: 2 },
  /**
   * **Réservée à la cible « Détaillé »** (Hugo, 18/10/2026) : un vocal très
   * riche, trois pages de récit — quatre quand les photos de l'étape en
   * prennent leur part. 2300 ≈ 560 (page à bandeau) + 2 × 860 (pages de
   * suite). La rédaction ne la prend qu'à cette cible (`pageDensityInstruction`).
   */
  XXL: { min: 1441, max: 2300, cible: 1850, paragraphes: 6, pages: 3 },
} as const;

export type StepSize = keyof typeof STEP_SIZES;

const SIZE_ORDER: readonly StepSize[] = ["S", "M", "L", "XL", "XXL"];

/** Limites reprises de LAYOUT_KB.md § « Longueur des textes ». */
export const EDITORIAL_LIMITS = {
  introTextCharsPerParagraph: 700,
  introTextMaxParagraphs: 3,
  /**
   * Un paragraphe ne dépasse jamais la taille S : au-delà, c'est un mur de
   * texte quelle que soit la taille de l'étape. Valeur déduite du barème
   * (`STEP_SIZES.S.max`), plus inventée séparément.
   */
  bodyHtmlCharsPerParagraph: STEP_SIZES.S.max,
  /** Plancher absolu : en dessous, ce n'est plus une étape, c'est une légende. */
  stepMinChars: 120,
  /**
   * Plafond absolu : au-delà, il faut deux étapes, pas une étape plus longue.
   * C'est celui de la taille XXL ; hors cible « Détaillé », la rédaction
   * s'arrête au XL — une consigne d'écriture, pas un refus du carnet.
   */
  stepMaxChars: STEP_SIZES.XXL.max,
  funFactChars: 140,
  /**
   * Un encart qui redit la phrase qu'il surplombe ne donne rien, et prend la
   * place d'un fait. Le carnet de Gaëlle en porte le cas d'école : le récit
   * annonce « le dress code est annoncé : noir et blanc, avec une touche de
   * rouge », et l'encart répond « le dress code noir et blanc avec une touche
   * de rouge est souvent utilisé pour des soirées élégantes » — huit mots
   * repris, puis une généralité.
   *
   * LAYOUT_KB § « Les fun facts » demande déjà que **la matière vienne du
   * récit**, ce qui est juste : un fait vécu vaut mieux qu'une donnée
   * encyclopédique. Mais rien n'interdisait d'en reprendre la phrase. Quatre
   * mots laissent passer les reprises inévitables — un nom de lieu, un plat —
   * sans laisser passer la paraphrase.
   */
  maxMotsConsecutifsRepris: 4,
  highlightChars: 80,
  maxHighlights: 3,
  /** LAYOUT_KB : « les layouts sont exclusifs (activer 1 à 2 maximum par jour) ». */
  maxLayoutsPerDay: 2,
} as const;

/**
 * Capacité d'**une page**, en caractères de récit, photos gardées à leur
 * hauteur de conception. `bandeau` : première page d'une étape, celle qui porte
 * `day_intro` et le titre. `suite` : page suivante de la même étape, qui n'a ni
 * l'un ni l'autre et gagne donc ~320 caractères.
 *
 * Mesuré, layout par layout. `layout_photo_page` ne rend aucun récit : sa
 * capacité est nulle, ce n'est pas une erreur de barème.
 *
 * Les 860 de `suite` gardent 20 caractères de marge sur les 880 relevés : le
 * balayage avance par pas de 20, et la dernière valeur qui passe n'est pas la
 * première qui casse. Arrondir vers le bas, jamais vers le haut.
 */
// Recalibré le 12/10/2026 pour les marges de reliure (15 mm côté pli, 10 mm à
// l'extérieur) : la colonne passe de 360 à 349 pt, environ 3 % de signes en
// moins. Le récit qui contourne une grande photo n'en perd pas.
export const LAYOUT_CAPACITY: Readonly<Record<string, { bandeau: number; suite: number }>> = {
  layout_photo_page: { bandeau: 0, suite: 0 },
  // La planche qui ouvre une étape à 100 % de photos : bandeau, fun fact et
  // légendes, aucun récit imprimé.
  layout_photo_wall_intro: { bandeau: 0, suite: 0 },
  layout_hero_top: { bandeau: 380, suite: 660 },
  layout_chapter_map: { bandeau: 500, suite: 830 },
  layout_split_left: { bandeau: 540, suite: 860 },
  layout_collage: { bandeau: 540, suite: 860 },
  layout_story_opener: { bandeau: 540, suite: 860 },
  layout_story_facts: { bandeau: 540, suite: 860 },
  // Palier 0 % du ratio texte / photo : aucune photo, le récit prend la feuille
  // entière et la réglure descend jusqu'en bas. C'est la seule configuration où
  // `mb-note` occupe toute la page — d'où des plafonds sans rapport avec les
  // autres. Calculés sur le budget de lignes : 26 lignes sur une page à
  // bandeau, 34 sur une page de suite, à 57 signes la ligne depuis les marges
  // de reliure, moins les lignes vides entre paragraphes.
  layout_story_full: { bandeau: 1140, suite: 1640 },
  // Pages de suite seulement : sous un bandeau, les trois photos n'ont plus
  // leur hauteur. Trio des maquettes du 15/10/2026 (récit en colonne à côté
  // d'une grande photo) : 500 signes mesurés en deux paragraphes, 450 retenus.
  // Le récit qui contourne une grande photo (maquette faite à la main) : la
  // capacité ordinaire ; avec le post-it « Infos », 760 en page de suite
  // (remesuré le 15/10/2026, photo écartée du texte).
  layout_recit_photo: { bandeau: 560, suite: 860 },
  layout_trio_portrait: { bandeau: 0, suite: 450 },
  layout_trio_landscape: { bandeau: 0, suite: 450 },
  // Les layouts du 15/10/2026 (`mise-en-page.js`, `CAPACITE_PAGE`) :
  // ouverture à deux photos (360 mesurés), deux photos en tête d'une page de
  // suite (820 mesurés, 320 avec le post-it), récit coupé par une photo et un
  // post-it (840 mesurés, `body_html` et `body_html_apres` additionnés).
  layout_recit_deux_photos: { bandeau: 340, suite: 340 },
  layout_photos_en_tete: { bandeau: 0, suite: 780 },
  layout_recit_encart_milieu: { bandeau: 0, suite: 800 },
};

/** Les layouts réservés aux pages de suite : sous un bandeau, leurs photos n'ont plus leur hauteur. */
export const SUITE_LAYOUTS = ["layout_photos_en_tete", "layout_recit_encart_milieu"] as const;

/** Les deux trios (récit court, une photo en haut, deux en bas). */
export const TRIO_LAYOUTS = ["layout_trio_portrait", "layout_trio_landscape"] as const;
/** Un trio tient deux paragraphes : au troisième, les photos cèdent. */
export const TRIO_MAX_PARAGRAPHS = 2;

/** Capacité par défaut : celle du layout de récit pleine largeur. */
const DEFAULT_CAPACITY = { bandeau: 540, suite: 860 } as const;

/**
 * Combien de paragraphes une page porte, à sa capacité.
 *
 * Chaque `<p>` est suivi d'une ligne vide — c'est l'espace resté libre dans le
 * gabarit, et il se paie. Aux plafonds mesurés ci-dessus, un paragraphe de plus
 * fait passer le contenu sous la marge : 540 caractères tiennent en 2
 * paragraphes et débordent en 3, 860 tiennent en 4 et débordent en 5.
 *
 * C'est donc bien un couple (caractères, paragraphes) qui a été mesuré, pas un
 * nombre de caractères seul.
 */
export const PARAGRAPHS_PER_PAGE = { bandeau: 2, suite: 4 } as const;

/**
 * Le même plafond, quand un layout n'a pas la géométrie du cas général.
 *
 * `layout_story_full` (palier 0 % du ratio texte / photo) n'a ni zone flottante
 * ni bande de photos : le récit occupe la feuille, et la réglure descend
 * jusqu'en bas. Son budget n'est donc pas 2 paragraphes mais le nombre de
 * lignes de la page — 26 sur une page à bandeau, 34 sur une page de suite, à
 * 15,6 pt l'interligne. À sa capacité en caractères (1180 / 1700), cinq
 * paragraphes tiennent et le sixième pousse le contenu sous la marge.
 */
export const LAYOUT_PARAGRAPHS: Readonly<
  Record<string, { bandeau: number; suite: number }>
> = {
  layout_story_full: { bandeau: 5, suite: 5 },
  layout_recit_deux_photos: { bandeau: 2, suite: 2 },
  layout_photos_en_tete: { bandeau: 3, suite: 3 },
};

/**
 * Layouts qui restent beaux sous le minimum de S : la grande photo ou la carte
 * tiennent la hauteur à eux seuls, un récit court n'y creuse pas de trou.
 * Vérifié à l'œil sur le rendu, pas seulement au décamètre.
 *
 * Le drapeau ne suffit pas : c'est l'image qui porte la page. Un
 * `layout_hero_top` sans photo, c'est le layout par défaut avec un trou en
 * plus — d'où le prédicat `portéeParImage` plutôt qu'une simple appartenance.
 */
export const SUB_S_LAYOUTS = [
  "layout_hero_top",
  "layout_chapter_map",
  "layout_photo_page",
  "layout_photo_wall_intro",
] as const;

/**
 * Les deux messages que l'app affiche pendant que l'utilisateur écrit. Ils
 * vivent ici pour que le texte du bandeau d'alerte et celui du refus serveur
 * soient le même — l'app iOS les recopie (`EntryEditorView.swift`).
 */
export const LENGTH_HINTS = {
  tropCourt:
    `Encore quelques lignes : sous ${STEP_SIZES.S.min} caractères, l'étape laisse une page ` +
    "aux trois quarts vide. Raconte un détail de plus — ce que tu as vu, mangé, entendu.",
  tropLong:
    `Ce souvenir dépasse ce qu'une étape peut contenir : ${STEP_SIZES.XXL.max} caractères, ` +
    "soit trois pages de carnet. Coupe-le en deux étapes, chacune aura les siennes.",
} as const;

/**
 * Les layouts qui n'impriment aucun récit : les deux planches du palier 100 %
 * du ratio texte / photo. Leur texte ne compte ni dans la longueur de l'étape,
 * ni dans son nombre de pages de récit.
 */
export const PHOTO_WALL_LAYOUTS = ["layout_photo_page", "layout_photo_wall_intro"] as const;

/** Les layouts qui calent une bande de photos en bas de page. */
export const GALLERY_LAYOUTS = ["layout_collage", "layout_split_left"] as const;

/** La page tient-elle debout toute seule, sans récit pour la remplir ? */
export function carriedByImage(day: Record<string, unknown>): boolean {
  const photos = Array.isArray(day["photos"]) ? day["photos"].length : 0;
  const layout = Object.entries(day)
    .filter(([key, value]) => key.startsWith("layout_") && value === true)
    .map(([key]) => key)[0];

  if (layout === "layout_photo_page") return photos >= 1;
  if (layout === "layout_photo_wall_intro") return photos >= 1;
  if (layout === "layout_hero_top") return photos >= 1;
  if (layout === "layout_chapter_map") return Boolean(day["map"] ?? day["map_svg"]);
  // Une bande de photos **à sa hauteur de conception ou au-dessus** tient la
  // page elle aussi : 260 pt de photos sur 535, c'est la moitié de la feuille.
  // C'est le cas d'un souvenir court à ratio élevé — le module de ratio a
  // délibérément haussé la bande pour occuper le blanc (`band_scale`), et
  // refuser la page ici reviendrait à refuser ce qu'on vient de composer.
  if (GALLERY_LAYOUTS.includes(layout as (typeof GALLERY_LAYOUTS)[number])) {
    return photos >= 2 && Number(day["band_scale"] ?? 1) >= 1;
  }
  return false;
}

/** La taille du barème qui correspond à une longueur, si elle en a une. */
export function sizeForStep(chars: number): StepSize | undefined {
  return SIZE_ORDER.find((size) => chars >= STEP_SIZES[size].min && chars <= STEP_SIZES[size].max);
}

export interface ValidationIssue {
  /** Chemin JSON de l'élément fautif, ex. `days[2].body_html`. */
  path: string;
  message: string;
}

export interface ValidationResult {
  valid: boolean;
  /** Bloquant : le payload ne doit pas partir chez APITemplate. */
  errors: ValidationIssue[];
  /** Non bloquant : s'écarte des bonnes pratiques sans casser le rendu. */
  warnings: ValidationIssue[];
}

let cachedValidator: ValidateFunction | undefined;

function getSchemaValidator(): ValidateFunction {
  if (cachedValidator) return cachedValidator;

  // `strict: false` : le schéma du dépôt utilise `$defs` en draft-07 et des
  // descriptions libres, ce qui n'a pas à faire échouer la compilation.
  const ajv = new Ajv({ allErrors: true, strict: false });
  addFormats(ajv);
  cachedValidator = ajv.compile(loadPayloadSchema());
  return cachedValidator;
}

/** Découpe un fragment HTML en paragraphes de texte brut. */
export function splitParagraphs(html: string): string[] {
  return html
    .replace(/<br\s*\/?>\s*<br\s*\/?>/gi, "\n\n")
    .replace(/<\/p>/gi, "\n\n")
    .replace(/<[^>]+>/g, "")
    .split(/\n{2,}/)
    .map((paragraph) => paragraph.replace(/\s+/g, " ").trim())
    .filter((paragraph) => paragraph.length > 0);
}

const LAYOUT_FLAG_PREFIX = "layout_";

/**
 * Les pages du livre avant la première étape : le colophon (page 1, à droite),
 * l'introduction s'il y en a une, et les pages libres posées pour que la
 * première étape s'ouvre à gauche.
 */
export function pagesAvantEtapes(payload: Record<string, unknown>): number {
  const libres = Number(payload["pages_libres_avant"]);
  return 1 + (payload["intro_text"] ? 1 : 0) + (Number.isInteger(libres) && libres > 0 ? libres : 0);
}

/**
 * **Le prénom de qui raconte** (T317) : la classe que porte son `<p>` dans
 * `body_html`. Le gabarit la pose sur une ligne de réglure pleine, et le
 * validateur l'écarte du récit (``sansAttributions``).
 */
export const ATTRIBUTION_CLASS = "mb-note__qui";

/**
 * Ce qu'une attribution coûte à la capacité d'une page, en signes de récit.
 *
 * Le barème des capacités (`payloadValidator.LAYOUT_CAPACITY`) compte des
 * signes, et chaque `<p>` du carnet traîne déjà une ligne vide derrière lui
 * (`.mb-note p { margin-bottom: var(--mb-line) }`). Une attribution est un
 * `<p>` de plus : elle coûte donc **deux lignes**, la sienne et sa ligne vide.
 * À 45 à 55 signes par ligne sur une page A5, cela fait une centaine de
 * signes.
 *
 * ⚠️ **C'est une arithmétique, pas une mesure.** Elle penche exprès du côté de
 * la page un peu trop vide, qui est le bon côté de l'erreur : un récit qui
 * déborde de sa page est un carnet raté, un récit qui s'arrête deux lignes
 * trop tôt ne se voit pas. À confirmer sur un carnet rendu.
 */
export const ATTRIBUTION_COST = 100;

/** Ce que dit une journée sans aucun récit : c'est le serveur qui l'écrit. */
export const SANS_RECIT = "Journée sans récit enregistré.";

const ATTRIBUTION_HTML = new RegExp(`<p class="${ATTRIBUTION_CLASS}">[^<]*</p>`, "g");

/**
 * Le récit sans les attributions : ce n'est pas du récit, et sa place est déjà
 * payée ailleurs.
 *
 * ⚠️ **Deux comptes, et il ne faut pas payer deux fois.** Une attribution
 * occupe bien deux lignes de la page, la sienne et sa ligne vide — mais
 * ``structuring`` les a déjà retirées de la capacité avant d'y verser le récit
 * (``ATTRIBUTION_COST``). La compter ici comme un paragraphe de plus
 * rétrécirait la page une seconde fois, et un carnet à deux voix se ferait
 * refuser des pages qui tiennent.
 */
export function sansAttributions(html: string): string {
  return html.replace(ATTRIBUTION_HTML, "");
}

/**
 * Le récit d'une journée, en paragraphes : `body_html`, puis `body_html_apres`
 * — la suite du récit sous la bande du milieu (`layout_recit_encart_milieu`).
 */
function paragraphsOf(day: Record<string, unknown>): string[] {
  return (["body_html", "body_html_apres"] as const).flatMap((champ) => {
    const valeur = day[champ];
    return typeof valeur === "string" ? splitParagraphs(sansAttributions(valeur)) : [];
  });
}

/** Longueur du récit d'une journée, en caractères de texte brut. */
export function bodyLength(day: Record<string, unknown>): number {
  return paragraphsOf(day).join(" ").length;
}

/** En mots comparables : sans accents, sans casse, sans ponctuation. */
function motsComparables(texte: string): string[] {
  return texte
    .normalize("NFD")
    .replace(/\p{M}+/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(" ")
    .filter(Boolean);
}

/**
 * Le plus long emprunt mot à mot d'un encart au récit de sa journée.
 *
 * Le récit comprend l'ouverture et la suite d'après la bande : un encart peut
 * surplomber n'importe laquelle des pages de l'étape.
 */
export function motsReprisAuRecit(fact: string, day: Record<string, unknown>): number {
  const recit = (["opener_body_html", "body_html", "body_html_apres"] as const)
    .flatMap((champ) => {
      const valeur = day[champ];
      return typeof valeur === "string" ? splitParagraphs(sansAttributions(valeur)) : [];
    })
    .join(" ");
  const aiguille = motsComparables(fact);
  const botte = ` ${motsComparables(recit).join(" ")} `;
  if (aiguille.length === 0 || botte.trim().length === 0) return 0;

  let plusLong = 0;
  for (let debut = 0; debut < aiguille.length; debut += 1) {
    // On ne teste que les suites plus longues que la meilleure déjà trouvée,
    // et on s'arrête dès qu'une ne figure plus : l'allonger ne la ramènera pas.
    for (let fin = debut + plusLong + 1; fin <= aiguille.length; fin += 1) {
      if (!botte.includes(` ${aiguille.slice(debut, fin).join(" ")} `)) break;
      plusLong = fin - debut;
    }
  }
  return plusLong;
}

/** Les `layout_*` à `true` sur une journée, dans l'ordre du catalogue. */
function activeLayouts(day: Record<string, unknown>): string[] {
  return Object.entries(day)
    .filter(([key, value]) => key.startsWith(LAYOUT_FLAG_PREFIX) && value === true)
    .map(([key]) => key);
}

/** Le layout qui décide du rendu : le premier drapeau actif l'emporte. */
function mainLayout(day: Record<string, unknown>): string {
  return activeLayouts(day)[0] ?? "layout_story_opener";
}

/**
 * Combien de caractères cette page-là accepte.
 *
 * Trois correctifs s'appliquent à la capacité de base, tous mesurés :
 *
 * - la **carte info rétrécit la colonne**. Sur `layout_split_left` et
 *   `layout_chapter_map`, l'encart occupe 173 pt : le récit passe de ~59 à ~24
 *   caractères par ligne. C'est le piège principal du barème — un `fun_facts`
 *   sur ces deux layouts retire une taille ;
 * - une **ouverture de chapitre qui porte aussi une bande d'images** doit loger
 *   la carte *et* les photos ;
 * - un **bloc interactif** (`prompt`, `quiz`) remplace la zone flottante du bas
 *   et libère de la place — mais seul le layout par défaut en rend un.
 *
 * Et le **corps serré** (`taille_texte: "serre"`, 11 pt) accepte 8 % de plus :
 * c'est la limite que s'impose le composeur, bien en deçà de ce que le 11 pt
 * tient vraiment (+30 % mesuré le 12/10/2026).
 */
export const SERRE_FACTOR = 1.08;

export function pageCapacity(day: Record<string, unknown>): number {
  const layout = mainLayout(day);
  const suite = !day["day_intro"];
  const table = LAYOUT_CAPACITY[layout] ?? DEFAULT_CAPACITY;
  let capacity = suite ? table.suite : table.bandeau;

  const photos = Array.isArray(day["photos"]) ? day["photos"].length : 0;
  const funFact = Array.isArray(day["fun_facts"]) && day["fun_facts"].length > 0;

  if (layout === "layout_chapter_map" && photos >= 2) {
    capacity = funFact ? 110 : suite ? 470 : 300;
  } else if (layout === "layout_split_left" && funFact) {
    capacity = 230;
  } else if (layout === "layout_recit_photo" && funFact && suite) {
    capacity = 760;
  } else if (layout === "layout_photos_en_tete" && funFact) {
    capacity = 300;
  }

  const parDefaut = layout === "layout_story_opener" || layout === "layout_story_facts";
  if (parDefaut && (day["prompt"] || day["quiz"])) capacity = Math.max(capacity, 740);

  if (day["taille_texte"] === "serre") capacity = Math.floor((capacity * SERRE_FACTOR) / 10) * 10;

  return capacity;
}

/**
 * Une **étape** est une ou plusieurs entrées consécutives de `days[]` : la
 * première porte le bandeau `day_intro`, les suivantes enchaînent le récit sans
 * le remettre (LAYOUT_KB § « Étapes, chapitres et sauts de page »). Le barème
 * se mesure sur l'étape entière, c'est donc ce découpage-là qu'il faut faire
 * avant de compter quoi que ce soit.
 */
export function groupSteps(
  days: Record<string, unknown>[],
): { start: number; days: Record<string, unknown>[] }[] {
  const steps: { start: number; days: Record<string, unknown>[] }[] = [];
  for (const [index, day] of days.entries()) {
    if (day["day_intro"] || steps.length === 0) {
      steps.push({ start: index, days: [day] });
    } else {
      (steps[steps.length - 1] as { days: Record<string, unknown>[] }).days.push(day);
    }
  }
  return steps;
}

/** Le layout à conseiller pour loger `chars` caractères sur une page. */
function fallbackLayout(chars: number, day: Record<string, unknown>): string {
  if (chars < STEP_SIZES.S.min) {
    return day["map"] ? "layout_chapter_map" : "layout_hero_top";
  }
  const candidat = Object.entries(LAYOUT_CAPACITY).find(
    ([flag, capacity]) =>
      !PHOTO_WALL_LAYOUTS.includes(flag as (typeof PHOTO_WALL_LAYOUTS)[number]) &&
      capacity.bandeau >= chars,
  );
  // Au-delà de la plus grande capacité d'une page, aucun layout ne sauve
  // l'étape : c'est le découpage qui doit changer, pas le drapeau.
  return candidat ? candidat[0] : "";
}

/**
 * Contrôles de longueur d'une étape : la taille du barème, le découpage en
 * paragraphes qu'elle implique, et la capacité de chacune de ses pages.
 */
function checkStep(
  step: { start: number; days: Record<string, unknown>[] },
  errors: ValidationIssue[],
  warnings: ValidationIssue[],
  photosIntercalees = false,
): void {
  // Les planches ne rendent pas de récit : ces pages ne comptent ni dans la
  // longueur de l'étape, ni dans son nombre de pages.
  const recit = step.days.filter(
    (day) => !PHOTO_WALL_LAYOUTS.includes(mainLayout(day) as (typeof PHOTO_WALL_LAYOUTS)[number]),
  );
  const chars = recit.reduce((total, day) => total + bodyLength(day), 0);
  const at = `days[${step.start}]`;

  // Le récit d'une étape se lit d'un seul tenant : ses pages de photos seules
  // viennent après lui, jamais entre deux de ses pages (LAYOUT_KB § « Structure
  // d'une étape »). Sauf quand le carnet porte toutes les photos du voyageur au
  // fil du récit (`photos_intercalees`, Gaëlle, 29/12/2026) : l'album d'un
  // passage vient alors juste après lui, avant la suite du récit.
  const premierePlanche = photosIntercalees ? -1 : step.days.findIndex((day) => mainLayout(day) === "layout_photo_page");
  const recitApres =
    premierePlanche >= 0
      ? step.days.slice(premierePlanche).findIndex((day) => mainLayout(day) !== "layout_photo_page")
      : -1;
  if (recitApres >= 0) {
    errors.push({
      path: `days[${step.start + premierePlanche + recitApres}]`,
      message:
        "page de récit après une page de photos de la même étape : le récit est coupé. " +
        "Les pages de photos seules vont à la fin de l'étape.",
    });
  }
  // Une étape sans photo garde un nombre de pages pair. Une étape qui en a
  // peut être impaire : ses photos de fin d'étape se regroupent en album
  // plutôt que de se disperser une par page pour la rendre paire (Paul,
  // 21/12/2026 — LAYOUT_KB § « Structure d'une étape »).
  const sansPhoto = step.days.every((day) => !(Array.isArray(day["photos"]) && day["photos"].length > 0));
  if (step.days.length % 2 === 1 && sansPhoto) {
    warnings.push({
      path: at,
      message:
        `${step.days.length} page(s) pour cette étape sans photo, un nombre impair. Une étape sans photo ` +
        "compte un nombre de pages pair : répartis le récit sur une page de plus.",
    });
  }

  for (const [offset, day] of step.days.entries()) {
    const index = step.start + offset;
    const longueur = bodyLength(day);
    const capacity = pageCapacity(day);
    const layout = mainLayout(day);

    if (PHOTO_WALL_LAYOUTS.includes(layout as (typeof PHOTO_WALL_LAYOUTS)[number])) {
      if (longueur > 0) {
        warnings.push({
          path: `days[${index}].body_html`,
          message:
            `${longueur} caractères sur un \`${layout}\`, qui ne rend aucun récit — ` +
            "le texte serait perdu. Déplace-le sur la page précédente ou change de layout.",
        });
      }
      continue;
    }

    const paragraphes = paragraphsOf(day).length;
    const tableParagraphes = LAYOUT_PARAGRAPHS[layout] ?? PARAGRAPHS_PER_PAGE;
    const plafondParagraphes = day["day_intro"]
      ? tableParagraphes.bandeau
      : tableParagraphes.suite;

    if (paragraphes > plafondParagraphes) {
      errors.push({
        path: `days[${index}].body_html`,
        message:
          `${paragraphes} paragraphes sur une ${day["day_intro"] ? "page à bandeau" : "page de suite"}, ` +
          `qui en porte ${plafondParagraphes} — chaque paragraphe est suivi d'une ligne vide, et ` +
          "celle de trop pousse le contenu sous la marge. Regroupe deux idées, ou " +
          "scinde l'étape en deux entrées consécutives.",
      });
    }

    if (longueur > capacity) {
      const repli = fallbackLayout(longueur, day);
      errors.push({
        path: `days[${index}].body_html`,
        message:
          `${longueur} caractères sur \`${layout}\`, qui en tient ${capacity} ` +
          `(${day["day_intro"] ? "page à bandeau" : "page de suite"}) — la bande de photos ` +
          "serait écrasée ou le texte passerait sous la marge. " +
          (repli
            ? `Bascule sur \`${repli}\`, ou scinde l'étape en deux entrées consécutives.`
            : "Scinde l'étape en deux entrées consécutives : la seconde n'a pas de " +
              `bandeau et accepte ${DEFAULT_CAPACITY.suite} caractères.`),
      });
    }
  }

  if (recit.length === 0) return;


  if (chars > EDITORIAL_LIMITS.stepMaxChars) {
    errors.push({
      path: at,
      message:
        `${chars} caractères pour l'étape — maximum ${EDITORIAL_LIMITS.stepMaxChars} ` +
        `(taille XXL, trois pages). ${LENGTH_HINTS.tropLong}`,
    });
    return;
  }

  const size = sizeForStep(chars);

  /*
   * Sous le minimum de S, la page reste aux trois quarts vide. La sévérité
   * dépend de ce qu'on pouvait faire :
   *
   * - une image ou une carte porte déjà la page → rien à redire ;
   * - le layout ne respire pas mais l'étape a des photos → **refus**, parce
   *   qu'un layout qui aurait tenu la page était disponible et n'a pas été
   *   choisi. C'est le cas que le barème vise ;
   * - ni photo ni carte → **avertissement** seulement. Refuser un carnet
   *   entier parce qu'un souvenir est court, alors qu'aucun layout n'aurait
   *   fait mieux, coûterait à l'utilisateur ce qu'il n'a pas les moyens de
   *   corriger. Une page trop vide s'imprime ; une page qui déborde, non.
   */
  if (!size) {
    const aQuoiSeRaccrocher = recit.filter((day) => !carriedByImage(day));
    const auraitPu = aQuoiSeRaccrocher.filter(
      (day) => (Array.isArray(day["photos"]) ? day["photos"].length : 0) >= 1 || day["map"],
    );

    if (auraitPu.length > 0) {
      errors.push({
        path: at,
        message:
          `${chars} caractères pour l'étape, sous le minimum de S (${STEP_SIZES.S.min}), ` +
          `sur un layout de récit. À cette longueur la page reste aux trois quarts vide : ` +
          `bascule sur \`${auraitPu[0]?.["map"] ? "layout_chapter_map" : "layout_hero_top"}\`, ` +
          "qui tient la page par l'image ou la carte.",
      });
    } else if (aQuoiSeRaccrocher.length > 0) {
      warnings.push({
        path: at,
        message:
          `${chars} caractères pour l'étape, sous le minimum de S (${STEP_SIZES.S.min}), ` +
          "et rien pour porter la page — ni photo, ni carte. Elle s'imprimera très aérée. " +
          "Fusionne-la avec l'étape voisine si le récit s'y prête.",
      });
    }
    return;
  }

  const attendu = STEP_SIZES[size];

  if (recit.length > attendu.pages) {
    warnings.push({
      path: at,
      message:
        `étape de taille ${size} étalée sur ${recit.length} pages — ${attendu.pages} suffi` +
        `${attendu.pages > 1 ? "sent" : "t"} pour ${chars} caractères.`,
    });
  }

}

function checkDay(
  day: Record<string, unknown>,
  index: number,
  errors: ValidationIssue[],
  warnings: ValidationIssue[],
): void {
  const at = (field: string) => `days[${index}].${field}`;

  const activeLayouts = Object.entries(day)
    .filter(([key, value]) => key.startsWith(LAYOUT_FLAG_PREFIX) && value === true)
    .map(([key]) => key);

  if (activeLayouts.length === 0) {
    errors.push({
      path: `days[${index}]`,
      message:
        "aucun layout activé — le jour ne serait pas rendu. Active exactement " +
        "un `layout_*` (voir LAYOUT_KB.md § « Sélection rapide du layout »).",
    });
  } else if (activeLayouts.length > EDITORIAL_LIMITS.maxLayoutsPerDay) {
    errors.push({
      path: `days[${index}]`,
      message: `${activeLayouts.length} layouts activés (${activeLayouts.join(", ")}) — maximum ${EDITORIAL_LIMITS.maxLayoutsPerDay}.`,
    });
  } else if (activeLayouts.length === EDITORIAL_LIMITS.maxLayoutsPerDay) {
    warnings.push({
      path: `days[${index}]`,
      message:
        `${activeLayouts.length} layouts activés (${activeLayouts.join(", ")}). ` +
        "LAYOUT_KB recommande un seul layout fort par jour.",
    });
  }

  const layout = mainLayout(day);
  if ((SUITE_LAYOUTS as readonly string[]).includes(layout) && day["day_intro"]) {
    errors.push({
      path: `days[${index}]`,
      message:
        `\`${layout}\` est réservé aux pages de suite : sous le bandeau de la première ` +
        "page d'une étape, ses photos n'ont plus leur hauteur.",
    });
  }
  if ((TRIO_LAYOUTS as readonly string[]).includes(layout)) {
    if (day["day_intro"]) {
      errors.push({
        path: `days[${index}]`,
        message:
          `\`${layout}\` est réservé aux pages de suite : sous le bandeau de la première ` +
          "page d'une étape, les trois photos n'ont plus leur hauteur.",
      });
    }
    const photos = Array.isArray(day["photos"]) ? day["photos"].length : 0;
    if (photos < 3) {
      errors.push({ path: at("photos"), message: `\`${layout}\` exige 3 photos (${photos} fournie(s)).` });
    }
    const paragraphs =
      typeof day["body_html"] === "string"
        ? splitParagraphs(sansAttributions(day["body_html"])).length
        : 0;
    if (paragraphs > TRIO_MAX_PARAGRAPHS) {
      errors.push({
        path: at("body_html"),
        message: `${paragraphs} paragraphes — \`${layout}\` en tient ${TRIO_MAX_PARAGRAPHS} au plus.`,
      });
    }
  }

  for (const field of ["body_html", "opener_body_html"] as const) {
    const value = day[field];
    if (typeof value !== "string") continue;

    const paragraphs = splitParagraphs(sansAttributions(value));
    for (const [paragraphIndex, paragraph] of paragraphs.entries()) {
      if (paragraph.length > EDITORIAL_LIMITS.bodyHtmlCharsPerParagraph) {
        errors.push({
          path: `${at(field)}[¶${paragraphIndex + 1}]`,
          message:
            `${paragraph.length} caractères — maximum ${EDITORIAL_LIMITS.bodyHtmlCharsPerParagraph}, ` +
            "soit la taille S : au-delà, c'est un mur de texte quelle que soit la taille " +
            "de l'étape. Coupe-le en deux `<p>`.",
        });
      }
    }
  }

  const funFacts = day["fun_facts"];
  if (Array.isArray(funFacts)) {
    for (const [factIndex, fact] of funFacts.entries()) {
      if (typeof fact !== "string") continue;
      if (fact.length > EDITORIAL_LIMITS.funFactChars) {
        errors.push({
          path: `${at("fun_facts")}[${factIndex}]`,
          message: `${fact.length} caractères — maximum ${EDITORIAL_LIMITS.funFactChars}.`,
        });
      }
      const repris = motsReprisAuRecit(fact, day);
      if (repris > EDITORIAL_LIMITS.maxMotsConsecutifsRepris) {
        errors.push({
          path: `${at("fun_facts")}[${factIndex}]`,
          message:
            `${repris} mots consécutifs repris au récit — maximum ` +
            `${EDITORIAL_LIMITS.maxMotsConsecutifsRepris}. L'encart redit la phrase ` +
            `qu'il surplombe : il ne donne rien et prend la place d'un fait. ` +
            `Écris-en un autre, ou n'en mets pas — omettre est toujours préférable.`,
        });
      }
    }
  }

  const highlights = day["highlights"];
  if (Array.isArray(highlights)) {
    if (highlights.length > EDITORIAL_LIMITS.maxHighlights) {
      errors.push({
        path: at("highlights"),
        message: `${highlights.length} bullets — maximum ${EDITORIAL_LIMITS.maxHighlights}.`,
      });
    }
    for (const [bulletIndex, bullet] of highlights.entries()) {
      if (
        typeof bullet === "string" &&
        bullet.length > EDITORIAL_LIMITS.highlightChars
      ) {
        errors.push({
          path: `${at("highlights")}[${bulletIndex}]`,
          message: `${bullet.length} caractères — maximum ${EDITORIAL_LIMITS.highlightChars}.`,
        });
      }
    }
  }
}

function checkEditorialRules(payload: Record<string, unknown>): {
  errors: ValidationIssue[];
  warnings: ValidationIssue[];
} {
  const errors: ValidationIssue[] = [];
  const warnings: ValidationIssue[] = [];

  const introText = payload["intro_text"];
  if (typeof introText === "string") {
    const paragraphs = splitParagraphs(introText);
    for (const [index, paragraph] of paragraphs.entries()) {
      if (paragraph.length > EDITORIAL_LIMITS.introTextCharsPerParagraph) {
        errors.push({
          path: `intro_text[¶${index + 1}]`,
          message: `${paragraph.length} caractères — maximum ${EDITORIAL_LIMITS.introTextCharsPerParagraph}.`,
        });
      }
    }
    if (paragraphs.length > EDITORIAL_LIMITS.introTextMaxParagraphs) {
      warnings.push({
        path: "intro_text",
        message: `${paragraphs.length} paragraphes — LAYOUT_KB en recommande ${EDITORIAL_LIMITS.introTextMaxParagraphs} au maximum.`,
      });
    }
  }

  const days = payload["days"];
  if (Array.isArray(days)) {
    for (const [index, day] of days.entries()) {
      if (day && typeof day === "object") {
        checkDay(day as Record<string, unknown>, index, errors, warnings);
      }
    }

    // Le barème se mesure sur l'étape, pas sur la page : il faut donc regrouper
    // les journées avant de compter.
    const objets = days.filter(
      (day): day is Record<string, unknown> => Boolean(day) && typeof day === "object",
    );
    const photosIntercalees = payload["photos_intercalees"] === true;
    for (const step of groupSteps(objets)) checkStep(step, errors, warnings, photosIntercalees);

    // Une étape commence toujours sur une page de gauche (Hugo, 12/10/2026) :
    // le colophon est la page 1, à droite ; ce qui le suit avant la première
    // étape doit donc faire un nombre pair de pages.
    if (pagesAvantEtapes(payload) % 2 === 0) {
      warnings.push({
        path: "pages_libres_avant",
        message:
          "La première étape commencerait sur une page de droite : le colophon et l'introduction font " +
          "un nombre pair de pages. Ajoute `pages_libres_avant: 1`.",
      });
    }
  }

  return { errors, warnings };
}

/**
 * Valide un payload de carnet. Ne lève jamais : le pipeline a besoin du détail
 * des erreurs pour les remonter à l'utilisateur et, à terme, les renvoyer au
 * modèle pour correction.
 */
export function validatePayload(payload: unknown): ValidationResult {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return {
      valid: false,
      errors: [{ path: "", message: "le payload doit être un objet JSON." }],
      warnings: [],
    };
  }

  const validate = getSchemaValidator();
  const schemaValid = validate(payload);

  const errors: ValidationIssue[] = schemaValid
    ? []
    : (validate.errors ?? []).map((error) => ({
        path: error.instancePath.replace(/^\//, "").replace(/\//g, ".") || "",
        message: `${error.message ?? "invalide"}${
          error.keyword === "required"
            ? ` (${String((error.params as { missingProperty?: string }).missingProperty)})`
            : ""
        }`,
      }));

  const editorial = checkEditorialRules(payload as Record<string, unknown>);
  errors.push(...editorial.errors);

  return { valid: errors.length === 0, errors, warnings: editorial.warnings };
}

/** Variante levante, pour les appels où un payload invalide est un bug. */
export function assertValidPayload(payload: unknown): void {
  const result = validatePayload(payload);
  if (!result.valid) {
    const details = result.errors
      .map((issue) => `  - ${issue.path || "(racine)"}: ${issue.message}`)
      .join("\n");
    throw new Error(`Payload de carnet invalide :\n${details}`);
  }
}
