/**
 * La composition du carnet de l'app, par **le même composeur que l'atelier**.
 *
 * Hugo, 13/10/2026 : « le composeur compose, le ratio dit combien de photos ».
 * Jusqu'ici l'app recomposait chaque étape avec le module de ratio
 * (`appliquerRatio`), qui choisissait seul ses layouts : ni étapes paires, ni
 * photos en fin d'étape, ni planches, ni décors. Désormais :
 *
 * 1. le **module de ratio** (`photoRatio.ts`, `photosRequired`) dit combien de
 *    photos chaque étape garde, selon le palier du voyageur ;
 * 2. le **composeur de l'atelier** (`MemoBook Generator/public/mise-en-page.js`,
 *    `composerJours`) met en page — structure de l'étape, layouts, cartes de
 *    chapitre, fun facts, tracé, étiquettes, stickers — exactement comme pour
 *    le PDF de l'atelier.
 *
 * Le composeur est chargé tel quel (`createRequire`), pas recopié : c'est un
 * module UMD sans dépendance, que les tests chargent déjà de la même façon.
 * L'image Docker le copie à côté des gabarits (`backend/Dockerfile`).
 *
 * Ce qui vient de l'Agent Mise en page et que le composeur ne sait pas
 * deviner — le bandeau (météo, nuit, hôte), l'étiquette de section, le champ à
 * remplir, la carte du chapitre — est repris sur la première page de
 * l'étape. Le quiz, lui, est placé par le composeur (`placerQuiz`) : il
 * remplace la zone flottante du bas, et la première page n'a pas toujours de
 * quoi le porter sans perdre une photo. **Le récit ne perd ni ne gagne un mot** : ses paragraphes passent
 * tels quels, au pire coupés sur une fin de phrase entre deux pages.
 */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { etapesDe, layoutDe, paragraphesDe, PLANCHES, photosRequired, type PhotoRatio } from "./photoRatio.js";
import { ATTRIBUTION_CLASS, ATTRIBUTION_COST, EDITORIAL_LIMITS, bodyLength, pageCapacity } from "./payloadValidator.js";

type Jour = Record<string, unknown>;

interface Sticker {
  fichier: string;
  famille?: string;
  url?: string;
  [cle: string]: unknown;
}

interface Composeur {
  composerJours: (etapes: unknown[], options: Record<string, unknown>) => Jour[];
  paragraphesEnHtml: (paragraphes: string[]) => string;
  /** Le paragraphe, ouvert par le prénom de qui raconte (T337-E). */
  avecLaVoix: (prenom: string, texte: string) => string;
}

const require = createRequire(import.meta.url);
const ATELIER = resolve(import.meta.dirname, "../../../MemoBook Generator/public/mise-en-page.js");
const STICKERS = resolve(import.meta.dirname, "../../../assets/stickers/stickers.json");

/**
 * Les fichiers de stickers, servis par GitHub à une adresse publique que le
 * moteur PDF peut charger — la même que l'atelier (`STICKERS_URL`, `app.js`).
 */
export const STICKERS_URL = "https://raw.githubusercontent.com/hugo-jouffre/memo-book/main/assets/stickers/";

let composeur: Composeur | undefined;
function charger(): Composeur {
  composeur ??= require(ATELIER) as Composeur;
  return composeur;
}

let bibliotheque: Sticker[] | undefined;
/** La bibliothèque de stickers (`assets/stickers/stickers.json`), avec l'adresse de chaque fichier. */
export function stickersDuCarnet(): Sticker[] {
  if (!bibliotheque) {
    try {
      const index = JSON.parse(readFileSync(STICKERS, "utf8")) as { stickers?: Sticker[] };
      bibliotheque = (index.stickers ?? []).map((s) => ({ ...s, url: `${STICKERS_URL}${encodeURIComponent(s.fichier)}` }));
    } catch {
      // Sans bibliothèque, le carnet n'a pas de stickers : rien d'autre ne change.
      bibliotheque = [];
    }
  }
  return bibliotheque;
}

/**
 * Ce que l'agent pose sur la première page d'une étape et que le composeur
 * reprend tel quel. Pas le quiz : le composeur le place lui-même, et un quiz
 * recopié ici reviendrait sur une page qui a peut-être des photos — le gabarit
 * les remplacerait par lui.
 */
const CHAMPS_DU_BANDEAU = ["title", "date", "city", "country", "day_intro", "tag", "prompt"] as const;

/** Les pages qui précèdent la première étape : colophon, introduction, et la page blanche qui la met à gauche. */
function pagesAvant(payload: Record<string, unknown>): number {
  const avant = 1 + (payload["intro_text"] ? 1 : 0);
  return avant + (avant % 2 === 0 ? 1 : 0);
}

/**
 * Les pages du carnet hors des étapes : celles d'avant. Les pages libres de
 * fin ne sont plus imprimées (15/10/2026) : `pages_libres` ne compte plus.
 */
function pagesFixes(payload: Record<string, unknown>): number {
  return pagesAvant(payload);
}

const texte = (valeur: unknown): string => (typeof valeur === "string" ? valeur : "");
const urlDe = (photo: unknown): string =>
  typeof photo === "string" ? photo : texte((photo as Record<string, unknown> | null)?.["url"]);

/** Un paragraphe de récit, et le prénom posé juste au-dessus de lui (T317). */
interface Paragraphe {
  texte: string;
  voix: string | null;
}

const PRENOM_OU_RECIT = new RegExp(
  `<p class="${ATTRIBUTION_CLASS}">([^<]*)</p>|((?:(?!<p class="${ATTRIBUTION_CLASS}">)[\\s\\S])+)`,
  "g",
);

/**
 * Le récit d'une étape, ses pages d'avant oubliées (T337-E).
 *
 * Le composeur refait les pages : ce que la mise en page précédente avait posé
 * **à cause d'un bas de page** n'a plus de raison d'être. Un prénom redit en
 * haut de page part, seul le changement de voix reste ; et une phrase que la
 * page coupait en deux se recolle, tant que le paragraphe reste lisible.
 */
function recitDeLEtape(pages: Jour[]): Paragraphe[] {
  const recit: Paragraphe[] = [];
  let voixCourante: string | null = null;

  for (const page of pages) {
    let prenom: string | null = null;
    let enTeteDePage = true;
    for (const [, nom, html] of texte(page["body_html"]).matchAll(PRENOM_OU_RECIT)) {
      if (nom !== undefined) {
        prenom = paragraphesDe(nom)[0] ?? null;
        continue;
      }
      for (const morceau of paragraphesDe(html ?? "")) {
        const change = prenom !== null && prenom !== voixCourante;
        const precedent = recit.at(-1);
        if (
          enTeteDePage &&
          !change &&
          precedent &&
          !/[.!?…]["'»”)\s]*$/.test(precedent.texte) &&
          /^\p{Ll}/u.test(morceau) &&
          precedent.texte.length + 1 + morceau.length <= EDITORIAL_LIMITS.bodyHtmlCharsPerParagraph
        ) {
          precedent.texte += ` ${morceau}`;
        } else {
          recit.push({ texte: morceau, voix: change ? prenom : null });
        }
        if (change) voixCourante = prenom;
        prenom = null;
        enTeteDePage = false;
      }
    }
  }
  return recit;
}

/**
 * **Redire qui raconte en haut de page** (Hugo, 28/11/2026), sur les pages que
 * le composeur vient de faire — et seulement là où deux lignes de plus ne
 * dérangent rien. Une page à photos, à encart ou à quiz se règle à la hauteur
 * de son récit : on n'y ajoute rien. Sans ce rappel, le lecteur reste sur le
 * dernier prénom lu, qui est le bon : un changement de voix, lui, est toujours
 * nommé.
 */
function redireQuiRaconte(jours: Jour[]): void {
  const prenomDe = new RegExp(`<p class="${ATTRIBUTION_CLASS}">([^<]*)</p>`, "g");
  const enTete = `<p class="${ATTRIBUTION_CLASS}">`;
  let voix: string | null = null;

  for (const jour of jours) {
    if (jour["day_intro"]) voix = null;
    const recit = texte(jour["body_html"]);
    const occupe = (["photos", "fun_facts", "stickers"] as const).some(
      (champ) => Array.isArray(jour[champ]) && jour[champ].length > 0,
    );
    if (
      voix !== null &&
      recit.length > 0 &&
      !recit.startsWith(enTete) &&
      !occupe &&
      !jour["quiz"] &&
      !jour["prompt"] &&
      !jour["taille_texte"]
    ) {
      const prenoms = [...recit.matchAll(prenomDe)].length;
      if (bodyLength(jour) + (prenoms + 1) * ATTRIBUTION_COST <= pageCapacity(jour)) {
        jour["body_html"] = `${enTete}${voix}</p>${recit}`;
      }
    }
    // Le nom est relu tel qu'il est écrit, déjà échappé.
    for (const champ of ["body_html", "body_html_apres"]) {
      for (const [, nom] of texte(jour[champ]).matchAll(prenomDe)) voix = nom ?? voix;
    }
  }
}

/** Une étape du payload de l'app, dans la forme que le composeur lit (`composerJours`). */
function etapeDuPayload(pages: Jour[], rang: number, funFacts: boolean, quiz: boolean) {
  const premiere = pages[0] ?? {};
  const intro = (premiere["day_intro"] ?? {}) as Record<string, unknown>;
  const recit = recitDeLEtape(
    pages.filter((page) => !(PLANCHES as readonly string[]).includes(layoutDe(page))),
  );
  const { avecLaVoix } = charger();
  const photos = pages
    .flatMap((page) => (Array.isArray(page["photos"]) ? (page["photos"] as unknown[]) : []))
    .filter((p) => urlDe(p))
    .map((p, i) => {
      const objet = typeof p === "string" ? {} : (p as Record<string, unknown>);
      return {
        id: `${rang}-${i}`,
        src: urlDe(p),
        // Le format et la photo de groupe, quand l'analyse d'image les a donnés.
        ...(typeof objet["format"] === "number" ? { format: objet["format"] } : {}),
        groupe: objet["fit"] === "contain",
      };
    });
  // Tous les fun facts de l'étape, de toutes ses pages : la mise en page en
  // pose environ un toutes les trois pages (Hugo, 13/10/2026).
  // Chacun avec le titre que la rédaction lui a donné (« Infos », « Culture
  // générale »…) : le composeur le garde, et varie les autres.
  const funFactsDeLEtape = pages.flatMap((page) =>
    (Array.isArray(page["fun_facts"]) ? (page["fun_facts"] as unknown[]) : [])
      .filter((f): f is string => typeof f === "string" && f.trim().length > 0)
      .map((texte) => ({ texte, titre: typeof page["fun_facts_title"] === "string" ? page["fun_facts_title"] : "" })),
  );
  // Le quiz de l'étape, où que le metteur en page l'ait posé — un seul.
  const quizDeLEtape = pages.find((page) => page["quiz"] && typeof page["quiz"] === "object")?.["quiz"] ?? null;
  return {
    titre: texte(premiere["title"]),
    lieu: texte(premiere["city"]) || texte(intro["location"]),
    destination: texte(premiere["country"]),
    numero: texte(intro["day_number"]),
    lieuComplet: texte(intro["location"]),
    dateLongue: texte(intro["date"]) || texte(premiere["date"]),
    paragraphes: recit.map(({ texte: mots, voix }) => (voix ? avecLaVoix(voix, mots) : mots)),
    // Sans les prénoms : c'est là que se cherchent les mots du récit.
    recit: recit.map(({ texte: mots }) => mots).join(" "),
    photos,
    // La carte que l'agent a choisie pour ouvrir le chapitre.
    carte: premiere["map"] ?? premiere["map_svg"] ?? null,
    // Les fun facts déjà rédigés et bornés à 140 signes par la rédaction : ils
    // ont passé leur tri, ils sont imprimables.
    analyse: funFacts && funFactsDeLEtape.length ? { funFacts: funFactsDeLEtape.map((f) => ({ ...f, pertinence: 8 })) } : null,
    // Le quiz déjà rédigé, déjà filtré par le réglage (`structure.ts`).
    quiz: quiz ? quizDeLEtape : null,
    // Le champ à remplir revient sur la première page : le quiz ne s'y pose pas.
    promptEnTete: Boolean(premiere["prompt"]),
    premiere,
  };
}

/**
 * **Un sticker découpé dans une vraie photo du voyageur**, tel que le
 * composeur le reçoit (Hugo, 10/11/2026 — voir `services/photoStickers.ts`).
 *
 * Il ne se place pas comme ceux de la bibliothèque. Ceux-là se cherchent par
 * mots déclencheurs — « train » dans le récit appelle le sticker du train ;
 * celui-ci n'a qu'un seul endroit juste : **l'étape de la photo dont il
 * sort**, que `source` désigne. L'atelier le pose là, et nulle part ailleurs.
 */
export interface BookPhotoSticker {
  /** L'adresse du PNG découpé. */
  url: string;
  /** L'adresse de la photo d'où il sort : c'est elle qui dit où le poser. */
  source: string;
  /** « billet de train », « tampon de passeport » — pour le journal. */
  label: string;
  width: number;
  height: number;
}

/**
 * La définition minimale d'un sticker découpé à l'impression. 150 dpi, comme
 * la bibliothèque (`scripts/preparer-stickers.ts`) : au-delà, le dessin se
 * pixellise.
 */
const DPI_STICKER = 150;

/** Les stickers découpés, dans la forme que l'atelier lit. */
export function stickersDesPhotos(photos: readonly BookPhotoSticker[]): Sticker[] {
  return photos.map((photo, rang) => ({
    fichier: photo.url,
    nom: photo.label,
    // Une famille par sticker : deux billets ne se remplacent pas l'un
    // l'autre, chacun appartient à son étape.
    famille: `photo-${rang + 1}`,
    style: "sticker" as const,
    mots: [],
    largeur: photo.width,
    hauteur: photo.height,
    maxPt: Math.round((photo.width / DPI_STICKER) * 72),
    url: photo.url,
    source: photo.source,
  }));
}

export interface ComposerOptions {
  ratio: PhotoRatio;
  funFacts: boolean;
  /** « Quiz intégrés à l'histoire ». Absent : allumé, comme le défaut du carnet. */
  quiz?: boolean;
  decorations: number;
  /**
   * Le nombre de pages cible du voyage (`Memo.targetPageCount`). Le carnet
   * entier — étapes, et les pages fixes autour : colophon, introduction, pages
   * libres — tient alors dans la cible à ± `PAGE_TARGET_TOLERANCE` pages, par
   * ses seules planches de photos (`recalerSurLaCible`, `mise-en-page.js`).
   * Absent : aucun recalage.
   */
  pagesCible?: number;
  /** Ce que le composeur note en chemin : photos écartées, cible hors d'atteinte. */
  journal?: (texte: string) => void;
  /**
   * Les stickers découpés dans les photos du voyageur. Ils s'ajoutent à la
   * bibliothèque, et se posent chacun sur l'étape de sa photo.
   */
  photoStickers?: readonly BookPhotoSticker[];
}

/**
 * Les `days[]` de l'app, recomposés par le composeur de l'atelier, au palier
 * de photos du voyageur.
 */
export function composerCarnet(payload: Record<string, unknown>, options: ComposerOptions): Jour[] {
  const days = Array.isArray(payload["days"]) ? (payload["days"] as Jour[]) : [];
  const quiz = options.quiz !== false;
  const etapes = etapesDe(days).map((pages, rang) => etapeDuPayload(pages, rang, options.funFacts, quiz));
  const { composerJours, paragraphesEnHtml } = charger();

  const sortie: Jour[] = [];
  let etapeCourante = -1;
  const jours = composerJours(
    etapes.map(({ premiere: _premiere, ...etape }) => etape),
    {
      pagesAvant: pagesAvant(payload),
      funFacts: options.funFacts,
      quiz,
      stickers:
        options.decorations > 0
          ? [...stickersDesPhotos(options.photoStickers ?? []), ...stickersDuCarnet()]
          : [],
      decorations: options.decorations,
      ratio: options.ratio,
      ...(options.pagesCible ? { pagesCible: options.pagesCible, pagesFixes: pagesFixes(payload) } : {}),
      ...(options.journal ? { journal: options.journal } : {}),
      budgetPhotos: (etape: { paragraphes: string[] }) =>
        photosRequired({ body_html: paragraphesEnHtml(etape.paragraphes) }, options.ratio, "a5", {
          funFacts: options.funFacts,
          decorations: options.decorations > 0,
        }).photos,
    },
  );

  // Le bandeau de l'agent revient sur la page qui ouvre chaque étape : c'est
  // elle qui porte `day_intro` en sortie du composeur.
  for (const jour of jours) {
    if (jour["day_intro"]) {
      etapeCourante += 1;
      const premiere = etapes[etapeCourante]?.premiere ?? {};
      for (const champ of CHAMPS_DU_BANDEAU) {
        if (premiere[champ] !== undefined) jour[champ] = premiere[champ];
      }
    }
    sortie.push(jour);
  }
  redireQuiRaconte(sortie);
  return sortie;
}
