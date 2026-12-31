import Anthropic from "@anthropic-ai/sdk";
import type { Logger } from "pino";
import { pageDensityInstruction, tripDays as pageTargetTripDays } from "./pageTarget.js";
import type { Env } from "../env.js";
import { logModelUsage } from "./modelUsage.js";
import { loadWritingRules } from "../lib/templates.js";
import { EDITORIAL_LIMITS, STEP_SIZES } from "./payloadValidator.js";
import { calendarColumn, calendarDate, localDate, tripDate, type LocalDate } from "./localCalendar.js";
import { mannerBlock } from "./redactionManners.js";

/**
 * Passe de rédaction — étape 2 du pipeline, entre la transcription et la mise
 * en page.
 *
 * Elle existe séparément parce que les deux passes n'ont ni le même moment, ni
 * la même matière, ni les mêmes règles :
 *
 * - **Rédiger** se fait souvenir par souvenir, juste après l'enregistrement,
 *   pendant que l'utilisateur est là pour relire et corriger. Le contrat est
 *   `agents/agent-transcription.md`.
 * - **Mettre en page** se fait à la prévisualisation, sur l'ensemble du carnet,
 *   à partir de textes déjà validés. Le contrat est `LAYOUT_KB.md`.
 *
 * Les mélanger reviendrait à réécrire, à chaque aperçu PDF, un texte que
 * l'utilisateur a corrigé à la main.
 */

/** Ce que la rédaction sait déjà du carnet quand elle écrit une étape. */
export interface CoherenceSheet {
  people: { canonicalName: string; notes: string }[];
  places: { canonicalName: string; notes: string }[];
  lexicon: { term: string; notes: string }[];
  narration: { person: string; tense: string };
  /** Chiffres déjà annoncés dans le carnet, pour ne pas se contredire. */
  figures: { label: string; value: string }[];
  /**
   * Le portrait du narrateur — ses mots, son registre, son humour —, affiné
   * d'étape en étape. C'est ce qui fait reconnaître sa voix à la vingtième
   * page, quand les premières sont sorties du contexte. Absent des fiches
   * écrites avant le 02/10/2026 : relu comme une liste vide.
   */
  voice: string[];
}

export const EMPTY_COHERENCE_SHEET: CoherenceSheet = {
  people: [],
  places: [],
  lexicon: [],
  narration: { person: "", tense: "" },
  figures: [],
  voice: [],
};

/**
 * Ce qu'une étape **ajoute** à la fiche — et non la fiche réécrite (T307).
 *
 * Le schéma faisait rendre la fiche entière à chaque étape. Sur le banc des
 * neuf vocaux de Maxime, ça donnait, à la dernière étape, **7 233 caractères
 * de fiche pour 1 193 caractères de texte** — six fois le livrable —, et ça
 * grandissait en ligne droite depuis 1 586 à la première. Or une réponse plus
 * longue est une attente plus longue, et rien de ce que le voyageur attendait
 * n'était dans ces 7 233 caractères : ils étaient déjà dans la fiche, recopiés.
 * « La retranscription des étapes est un peu trop longue » (Hugo, 18/10/2026)
 * — c'était le dernier levier nommé par `docs/redaction.md`.
 *
 * Le modèle **lit** donc toujours la fiche entière, c'est elle qui tient la
 * cohérence du carnet ; il ne rend que le neuf. Le reste se recoud ici, par
 * ``mergeCoherenceSheet``, où ça ne coûte rien et ne peut plus se perdre.
 *
 * Deux champs n'ont pas d'ajouts, et c'est voulu :
 * - `narration` est fixée pour tout le carnet, deux mots posés une fois ;
 * - `voice` est un portrait de trois à six lignes qu'on **affine**, pas une
 *   liste qui s'allonge. Le banc le montre : six lignes à la première étape,
 *   six à la neuvième. N'en demander que les ajouts l'aurait fait enfler sans
 *   fin, et c'est justement le défaut qu'on corrige.
 *
 * La **grammaire compilée** ne bouge pas : même nombre de champs, mêmes formes
 * d'entrées, seuls les noms changent. C'est la contrainte qui a mis la
 * rédaction à terre pendant trois semaines — voir ``RECIT_KEYS``.
 */
export interface CoherenceAdditions {
  newPeople: { canonicalName: string; notes: string }[];
  newPlaces: { canonicalName: string; notes: string }[];
  newLexicon: { term: string; notes: string }[];
  newFigures: { label: string; value: string }[];
  narration: { person: string; tense: string };
  voice: string[];
}

/** La même entrée à la casse et aux accents près : « Naxos » n'entre pas deux fois. */
function sameCoherenceKey(left: string, right: string): boolean {
  return left.trim().localeCompare(right.trim(), "fr", { sensitivity: "base" }) === 0;
}

/** Les entrées d'avant, plus celles qu'on ne connaissait pas encore. */
function appendedEntries<T>(existing: T[], additions: T[], keyOf: (entry: T) => string): T[] {
  const kept = [...existing];
  for (const addition of additions) {
    const key = (keyOf(addition) ?? "").trim();
    if (key === "") continue;
    if (kept.some((entry) => sameCoherenceKey(keyOf(entry) ?? "", key))) continue;
    kept.push(addition);
  }
  return kept;
}

/**
 * La fiche d'avant, plus ce que l'étape ajoute : la couture que le modèle
 * faisait lui-même avant T307, et qu'on lui payait à chaque étape.
 *
 * Elle est **sourde aux retraits**. « Ne jamais retirer une entrée existante
 * ni changer une graphie déjà fixée » était une consigne dans un schéma — la
 * seule chose qu'on pouvait faire quand c'est le modèle qui rend la fiche.
 * Ici, c'est la forme du code : une entrée posée ne peut plus disparaître.
 *
 * `narration` ne se prend donc qu'**une** fois, à la première étape qui la
 * pose : « le même pour tout le carnet » devient vrai au lieu d'être demandé.
 * `voice` se remplace quand l'étape en rend une, parce que c'est un portrait
 * affiné et non une liste.
 */
export function mergeCoherenceSheet(
  previous: CoherenceSheet,
  additions: CoherenceAdditions,
): CoherenceSheet {
  const voice = additions.voice ?? [];
  return {
    people: appendedEntries(previous.people, additions.newPeople ?? [], (entry) => entry.canonicalName),
    places: appendedEntries(previous.places, additions.newPlaces ?? [], (entry) => entry.canonicalName),
    lexicon: appendedEntries(previous.lexicon, additions.newLexicon ?? [], (entry) => entry.term),
    figures: appendedEntries(previous.figures, additions.newFigures ?? [], (entry) => entry.label),
    narration:
      previous.narration.person.trim() !== ""
        ? previous.narration
        : (additions.narration ?? EMPTY_COHERENCE_SHEET.narration),
    voice: voice.length > 0 ? voice : previous.voice,
  };
}

/** Une étape déjà rédigée et validée, donnée en contexte à la suivante. */
export interface RedactedNeighbour {
  capturedAt: Date;
  placeLabel: string | null;
  title: string | null;
  text: string;
  /**
   * **Les jours que cette étape raconte** (T337-C), main du voyageur comprise.
   * C'est d'eux que part « le lendemain ». Nuls : elle ne s'est pas située, et
   * le prompt le dit — sa date d'envoi n'en est pas un substitut.
   */
  livedFrom?: Date | null;
  livedTo?: Date | null;
}

/**
 * **Une étape que ce récit peut compléter** (T337-D2) : toutes celles du carnet,
 * en une ligne chacune. L'écrivain n'en lit que les trois dernières en entier.
 */
export interface CompletableStep {
  number: number;
  placeName: string | null;
  title: string | null;
  livedFrom: Date | null;
  livedTo: Date | null;
  /** Le récit qui porte l'étape : c'est lui qu'on retient, un numéro change. */
  entryId: string;
  /** Un de ses récits porte déjà un quiz : un seul par étape. */
  hasQuiz: boolean;
  /** C'est elle qu'on vient de raconter : « et sinon, le soir » la prolonge. */
  isLatest: boolean;
}

/**
 * Le sujet d'une précision qui **corrige** le texte : le vocal dicté après
 * « J'aimerais faire des modifications à l'oral » (Hugo, 12/10/2026). Elle
 * remplace ce qu'elle contredit au lieu de s'ajouter à la suite.
 */
export const ORAL_CORRECTION_TOPIC = "correction_orale";

/**
 * Une précision donnée dans la conversation à propos de ce souvenir — la
 * réponse à une question de MEMO. `topic` nomme la question quand elle a un
 * sens pour la rédaction : `rose_epine_graine` (`docs/conversation.md` § 3),
 * ou ``ORAL_CORRECTION_TOPIC`` pour une correction dictée.
 */
export interface RedactionPrecision {
  text: string;
  topic: string | null;
}

export interface RedactionInput {
  memo: {
    title: string;
    subtitle: string | null;
    authors: string | null;
    theme: string | null;
    styleKey: string | null;
    /**
     * Le contexte du voyage en lignes lisibles (`describeTripContext`) : qui
     * voyage avec qui, d'où, quand, et quel genre de voyage. Vide s'il n'a pas
     * été raconté. C'est ce qui fait écrire « Clara » et non « une amie ».
     */
    tripContext?: string[];
    /** Les jours du voyage, tels que l'app les affiche. */
    startDate?: Date | null;
    endDate?: Date | null;
    /** « Naxos », « Cyclades, Grèce » — ce que le carnet sait de la destination. */
    destination?: string | null;
    /** La clé du rythme de récit (`narrationPace.ts`) : `daily`, `by_place`… */
    narrationPace?: string | null;
    /**
     * Le nombre de pages cible du carnet (`services/pageTarget.ts`) : il règle
     * la densité du récit — la taille d'étape vers laquelle on tire. Absent,
     * la taille suit la seule matière du vocal.
     */
    targetPageCount?: number | null;
    /** Le ratio photo / texte : les paliers de la cible en dépendent (`pageTarget.ts`). */
    photoTextRatio?: number | null;
    /**
     * La manière d'être rédigé choisie par le voyageur — T292,
     * `services/redactionManners.ts`. `null` et une clé inconnue valent
     * `spoken`, la manière par défaut, qui n'ajoute rien au prompt.
     */
    redactionManner?: string | null;
    /**
     * Ses indications libres. Elles entrent **après** la manière, et le prompt
     * dit leur rang : une indication qui contredirait une règle de rédaction
     * ne s'applique pas.
     */
    redactionNotes?: string | null;
  };
  /**
   * Qui raconte. Sans lui, l'écrivain prend le voyageur qui parle de lui à la
   * troisième personne — « sieste bien méritée pour Max » — pour un compagnon,
   * et la fiche de cohérence le consacre (Grèce, 01/10/2026).
   */
  narrator?: {
    /** Le prénom de celui qui a enregistré le vocal. */
    firstName: string | null;
    /** Les autres membres du carnet, par leur prénom. */
    companions: string[];
  };
  entry: {
    transcript: string;
    /**
     * **Le voyageur l'a tapé** (T334) : aucune machine n'a rien entendu, et
     * ses noms propres sont écrits comme il les veut. Absent ou faux : une
     * transcription, avec ses erreurs d'oreille.
     */
    typed?: boolean;
    /**
     * Quand le vocal a été **envoyé** — pas forcément le jour qu'il raconte :
     * on raconte le soir, le lendemain, ou de retour chez soi.
     */
    capturedAt: Date;
    /**
     * Le vrai jour où le voyageur a parlé, quand `capturedAt` a été déplacé
     * sur la journée racontée (T337-A). Sans lui, « hier » se comptait depuis
     * le jour raconté, et la date reculait d'un jour. Absent : `capturedAt`.
     */
    spokenAt?: Date;
    /**
     * Le fuseau du voyageur (T337-C) : à 7 h du matin à Tokyo il est encore la
     * veille en temps universel, et « hier » tombait un jour trop tôt. Absent :
     * temps universel.
     */
    timeZone?: string;
    /** Le jour que ce récit raconte, quand on le sait déjà (`knownDayOf`). */
    knownDay?: LocalDate | null;
    placeLabel: string | null;
    /** Dans l'ordre où elles ont été dites. Vide pour un souvenir raconté hors du chat. */
    precisions?: RedactionPrecision[];
    /** L'étape du voyage à laquelle le souvenir est rattaché, s'il l'est. */
    step?: {
      number: number;
      placeName: string | null;
      /**
       * **Les jours que l'étape raconte**, et non ceux où on les a envoyés
       * (T308) : c'est ce que l'écrivain doit avoir sous les yeux pour poser
       * « le lendemain ». Nuls tant qu'aucun récit de l'étape ne s'est situé,
       * et le prompt n'affiche alors aucune date — la date d'envoi du vocal,
       * elle, y est toujours.
       */
      livedFrom?: Date | null;
      livedTo?: Date | null;
    } | null;
  };
  coherenceSheet: CoherenceSheet;
  /** Étapes précédentes, de la plus ancienne à la plus récente. */
  previous: RedactedNeighbour[];
  /** Les étapes déjà racontées, dans l'ordre du voyage. Absent : aucune. */
  completable?: CompletableStep[];
  /**
   * Ce que le carnet entier a déjà employé, au-delà des trois dernières
   * étapes : sans eux, « jamais deux fois le même encart » est une règle que
   * l'écrivain n'a aucun moyen de tenir.
   */
  earlier?: { titles: string[]; funFacts: string[] };
  /**
   * Les quiz du carnet : les questions déjà posées, qui ne se reposent pas,
   * et la distance au dernier, qui règle la cadence — environ un quiz toutes
   * les trois étapes (Hugo, 15/10/2026). Absent : aucun quiz encore.
   */
  quizzes?: QuizHistory;
}

/**
 * Où en est le carnet de ses quiz, vu de l'étape à rédiger. Calculé par le
 * job (`quizHistoryOf`, `jobs/redact.ts`) : l'écrivain ne voit que les trois
 * dernières étapes, il ne saurait pas compter.
 */
export interface QuizHistory {
  /** Les questions déjà posées dans le carnet, dans l'ordre. */
  asked: string[];
  /** Étapes passées depuis le dernier quiz ; `null` s'il n'y en a encore aucun. */
  stepsSinceLast: number | null;
  /** Un autre souvenir de la même étape porte déjà un quiz : un seul par étape. */
  thisStepHasOne: boolean;
}

/**
 * Un quiz tel que la rédaction le rend : une question, des propositions, et
 * le rang de la bonne. C'est la forme des colonnes de `Entry`
 * (`quizQuestion`, `quizAnswers`, `quizAnswerIndex`) ; le gabarit, lui, lit
 * `{ question, choices, answer }` (`quizForBook`, `structuring.ts`).
 */
export interface RedactionQuiz {
  question: string;
  choices: string[];
  answerIndex: number;
}

/**
 * Les bornes d'un quiz imprimable : le bloc remplace la zone flottante du bas
 * de page, il ne doit pas la dépasser (LAYOUT_KB § « Occuper les blancs »).
 * Deux à quatre propositions (`agent-transcription-carnet.md` § 1), trois de
 * préférence.
 */
export const QUIZ_LIMITS = { questionChars: 120, choiceChars: 40, minChoices: 2, maxChoices: 4 } as const;

/** Un quiz toutes les trois étapes environ : jamais à moins de deux du précédent. */
export const QUIZ_MIN_STEPS_APART = 2;

/**
 * Les moyens de transport que la rédaction sait nommer. Fermée, parce que
 * l'app en écrit le libellé et l'accord — « 2 trains », « scooter » — et
 * qu'une valeur libre ne se compte pas d'un souvenir à l'autre.
 *
 * Plus large que `TripTransport` (ce qu'on déclare entre deux étapes) : un
 * récit parle aussi de métro, de taxi et de scooter, et c'est précisément ce
 * que le profil veut compter.
 */
export const TRANSPORT_KINDS = [
  "plane",
  "train",
  "bus",
  "car",
  "boat",
  "bike",
  "walk",
  "scooter",
  "motorbike",
  "metro",
  "taxi",
] as const;

export type TransportKind = (typeof TRANSPORT_KINDS)[number];

/**
 * Ce que la rédaction **relève** dans un souvenir pour les statistiques du
 * profil. Un relevé par étape, additionné à la lecture par
 * `travelStatistics.ts` ; rien ici n'est un total.
 *
 * Tout est nullable ou vide par défaut, et c'est le contrat : un chiffre que
 * le récit ne donne pas ne s'invente pas. « On a pris le train » compte un
 * train ; « on a passé la semaine en scooter » compte un scooter **sans
 * nombre** (`count: null`) — l'app l'écrit alors sans chiffre, comme la
 * maquette.
 */
export interface EntryInsights {
  /** Pays cités comme visités, en ISO 3166-1 alpha-2 et avec leur nom français. */
  countries: { code: string; name: string }[];
  /** Régions, provinces ou îles traversées — « Toscane », « Latium ». */
  regions: string[];
  /** Villes et villages où le voyageur a été. */
  cities: string[];
  /** Combien de personnes rencontrées — nommées ou comptées dans le récit. */
  peopleMet: number;
  /** Kilomètres parcourus **dans cette étape**, quand le récit permet de les estimer. */
  distanceKilometres: number | null;
  /** Les moyens de transport employés, avec le nombre de trajets quand il est dit. */
  transports: { kind: TransportKind; count: number | null }[];
  /** Où le voyageur se trouve en racontant — la ville, telle qu'on la dirait. */
  currentPlace: string | null;
}

export const EMPTY_INSIGHTS: EntryInsights = {
  countries: [],
  regions: [],
  cities: [],
  peopleMet: 0,
  distanceKilometres: null,
  transports: [],
  currentPlace: null,
};

const TRANSPORT_KIND_SET: ReadonlySet<string> = new Set(TRANSPORT_KINDS);

function cleanStrings(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of value) {
    if (typeof item !== "string") continue;
    const trimmed = item.trim();
    if (!trimmed || seen.has(trimmed.toLowerCase())) continue;
    seen.add(trimmed.toLowerCase());
    out.push(trimmed);
  }
  return out;
}

function finiteOrNull(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
}

/**
 * Le relevé, relu de façon défensive — modèle comme base : un champ absent ou
 * d'une forme inattendue devient sa valeur vide, jamais une exception. Un
 * relevé raté ne doit pas faire échouer un souvenir dont le texte est bon,
 * et une colonne écrite par une version plus ancienne du schéma doit se lire
 * encore.
 *
 * Les doublons et les transports inconnus sont écartés ici, une fois, plutôt
 * que dans chaque lecteur.
 */
export function parseInsights(value: unknown): EntryInsights {
  if (!value || typeof value !== "object") return EMPTY_INSIGHTS;
  const candidate = value as Record<string, unknown>;

  const countries: EntryInsights["countries"] = [];
  const seenCodes = new Set<string>();
  if (Array.isArray(candidate["countries"])) {
    for (const item of candidate["countries"]) {
      if (!item || typeof item !== "object") continue;
      const { code, name } = item as Record<string, unknown>;
      if (typeof code !== "string" || typeof name !== "string") continue;
      const upper = code.trim().toUpperCase();
      if (!/^[A-Z]{2}$/.test(upper) || seenCodes.has(upper)) continue;
      seenCodes.add(upper);
      countries.push({ code: upper, name: name.trim() || upper });
    }
  }

  const transports: EntryInsights["transports"] = [];
  const seenKinds = new Set<string>();
  if (Array.isArray(candidate["transports"])) {
    for (const item of candidate["transports"]) {
      if (!item || typeof item !== "object") continue;
      const { kind, count } = item as Record<string, unknown>;
      if (typeof kind !== "string" || !TRANSPORT_KIND_SET.has(kind) || seenKinds.has(kind)) continue;
      seenKinds.add(kind);
      const rides = finiteOrNull(count);
      transports.push({
        kind: kind as TransportKind,
        count: rides === null ? null : Math.round(rides),
      });
    }
  }

  const peopleMet = finiteOrNull(candidate["peopleMet"]);
  const currentPlace =
    typeof candidate["currentPlace"] === "string" && candidate["currentPlace"].trim()
      ? candidate["currentPlace"].trim()
      : null;

  return {
    countries,
    regions: cleanStrings(candidate["regions"]),
    cities: cleanStrings(candidate["cities"]),
    peopleMet: peopleMet === null ? 0 : Math.round(peopleMet),
    distanceKilometres: finiteOrNull(candidate["distanceKilometres"]),
    transports,
    currentPlace,
  };
}

/**
 * Ce que l'écrivain a compris du vocal **avant** d'écrire — le § 1 de
 * `agents/agent-transcription.md`. Demandée en premier dans le schéma, elle
 * oblige le modèle à lire avant de rédiger, et elle dit, au banc, pourquoi un
 * texte a pris la forme qu'il a.
 */
export interface RedactionUnderstanding {
  /** Le cœur de l'étape : ce que le voyageur raconterait en premier. */
  heart: string;
  /** Le ton, et ce qu'il voulait faire ressentir. */
  tone: string;
  /** Les passages qui ne se lisaient pas tels quels, et ce qu'ils voulaient dire. */
  readings: { heard: string; meaning: string }[];
}

export interface RedactionResult {
  understanding: RedactionUnderstanding;
  title: string;
  text: string;
  /** `null` sauf quand le vocal dit clairement le temps qu'il faisait. */
  weatherKey: "sun" | "sun-wind" | "cloud" | "rain" | "snow" | null;
  /**
   * La température **dite** par le voyageur, en degrés Celsius entiers, ou
   * `null` — le cas courant (T263). Relevée, jamais déduite : ce qui n'est pas
   * dit se cherche ailleurs (`services/weatherLookup.ts`), et ça ne regarde
   * pas la rédaction.
   */
  temperatureC: number | null;
  /**
   * **Le jour que ce récit raconte**, et le dernier quand il en couvre
   * plusieurs (T308). `null` tous les deux le plus souvent, et c'est voulu.
   *
   * Un vocal dit **quand on en parle** ; il ne dit pas toujours quand on a
   * vécu. L'étape affichait jusqu'ici le jour de l'enregistrement, c'est-à-dire
   * une date que personne n'avait donnée : un dimanche pour une journée de
   * vendredi, et une « tranche » de trois jours pour une étape racontée en
   * trois fois.
   *
   * Relevés, jamais déduits — même règle que `temperatureC` juste au-dessus :
   * « hier », « le premier jour », « on y a passé trois jours ». Au moindre
   * doute, `null`, et l'étape se taira plutôt que d'inventer. Relus ensuite
   * contre la fenêtre du voyage (``parseLivedDays``).
   *
   * `livedTo` ne se renseigne que pour une **période** : une journée n'a
   * qu'un `livedFrom`.
   */
  livedFrom: LocalDate | null;
  livedTo: LocalDate | null;
  funFact: string | null;
  funFactTitle: string | null;
  /** Le quiz de l'étape, ou `null` — le plus souvent. Voir `withinQuizLimits`. */
  quiz: RedactionQuiz | null;
  coherenceSheet: CoherenceSheet;
  /** Le relevé pour les statistiques — voir `EntryInsights`. */
  insights: EntryInsights;
  /**
   * Les passages que l'écrivain n'a pas compris, cités tels que transcrits.
   * Il ne les a ni imprimés, ni devinés : MEMO les signale au voyageur en lui
   * proposant le texte (`askValidation`), et sa précision relance la
   * rédaction. Vide le plus souvent.
   */
  doubts: string[];
  /**
   * **L'étape que ce souvenir complète**, par son numéro, ou 0 s'il ouvre la
   * sienne (T337-D2). Un récit n'est pas toujours une étape (Hugo, 28/10/2026) :
   * « et sinon, le soir, on est retournés au même bar » prolonge la dernière,
   * « j'ai oublié de dire qu'à Kyoto… » en complète une plus ancienne.
   *
   * C'est l'écrivain qui tranche, il est le seul à lire les deux. Zéro le plus
   * souvent, et ce qu'il rend se vérifie (``completedStepOf``).
   */
  completesStep: number;
  /**
   * **Les moments distincts entendus dans ce seul récit** (Hugo, 28/10/2026 —
   * « 1 message n'est pas toujours égal à 1 étape »).
   *
   * Vide le plus souvent : un récit raconte un moment, et c'est la règle. Mais
   * quelqu'un qui rattrape trois jours d'un coup en raconte trois, et le
   * carnet n'a aucune raison de les coudre en une seule étape.
   *
   * Chaque part cite **mot pour mot** sa tranche de la transcription :
   * l'écrivain découpe, il ne réécrit pas. C'est ce qui rend la proposition
   * vérifiable — et c'est ce texte-là qui deviendra le souvenir, rédigé
   * ensuite comme n'importe quel autre.
   *
   * Ce n'est **qu'une proposition** : MEMO la pose dans le fil, et rien n'est
   * découpé avant que le voyageur réponde.
   *
   * **Chaque part dit aussi QUAND elle a été vécue**, quand le récit le dit
   * (Hugo, 05/11/2026 — « les souvenirs ne sont pas toujours dans l'ordre
   * chronologique et gardent l'ordre du vocal »). Les parts, elles, restent
   * dans l'ordre du récit : c'est ce qui permet de vérifier qu'elles citent
   * sans se chevaucher. C'est `entrySplit.ts` qui les date, et le carnet les
   * range ensuite par `capturedAt` comme tous les souvenirs.
   */
  moments: RedactedMoment[];

  /**
   * **Les noms propres que l'écrivain n'ose pas écrire** (Hugo, 05/11/2026 —
   * « faire valider les noms propres, surtout ceux des amis : “Kom” au lieu
   * de “Come” »).
   *
   * Un prénom se transcrit mal et ne se devine pas : le contexte ne dit pas
   * si l'on a entendu Côme, Kom ou Comme. Imprimé une fois, il entre dans la
   * fiche de cohérence, et le carnet entier le répète — le prénom d'un ami,
   * mal écrit, sur soixante pages.
   *
   * Vide le plus souvent, et il faut que ça le reste : MEMO en fait une
   * question dans le fil, et une question à chaque souvenir se lit comme un
   * refus (voir `redactionKept`, 16/11/2026). D'où **un seul** nom par
   * question, et jamais un que la fiche de cohérence connaît déjà.
   */
  namesToConfirm: string[];

  /** Modèle qui a produit le texte, tracé sur l'entrée. */
  model: string;
}

/**
 * **Le moment de la journée**, quand le récit le dit — « le matin », « le
 * soir ». Grossier exprès : personne ne dit 9 h 14, et prétendre le savoir
 * mettrait des souvenirs dans un ordre que le voyageur n'a jamais donné.
 */
export const PARTS_OF_DAY = ["matin", "midi", "apres-midi", "soir", "nuit"] as const;
export type PartOfDay = (typeof PARTS_OF_DAY)[number];

/** L'heure que chaque moment de la journée vaut, dans le fuseau du voyage. */
export const PART_OF_DAY_HOURS: Record<PartOfDay, number> = {
  matin: 9,
  midi: 12,
  "apres-midi": 15,
  soir: 20,
  nuit: 23,
};

/** Une part d'un récit découpé : ce qu'elle raconte, et quand ça a eu lieu. */
export interface RedactedMoment {
  title: string;
  transcript: string;
  /** Le jour vécu, `AAAA-MM-JJ`, quand le récit le dit. `null` sinon. */
  day: LocalDate | null;
  /** Le moment de cette journée, quand le récit le dit. `null` sinon. */
  partOfDay: PartOfDay | null;
}

/** Au-delà, ce n'est plus un récit à découper : c'est un carnet entier. */
export const MAX_MOMENTS = 4;

/**
 * Les moments proposés, relus de façon défensive — un modèle peut rendre
 * n'importe quoi, et une proposition douteuse ne doit pas couper un souvenir.
 *
 * On ne garde la proposition **que** si elle tient debout :
 * - au moins deux parts, au plus ``MAX_MOMENTS`` ;
 * - chacune avec un titre et un texte non vides ;
 * - et **chaque texte retrouvé dans la transcription** : l'écrivain devait
 *   citer, pas réécrire. Une part inventée découperait le souvenir sur des
 *   mots que personne n'a dits.
 *
 * Rend un tableau vide dès qu'un doute subsiste : ne rien proposer est
 * toujours mieux que proposer de couper au mauvais endroit.
 *
 * **La date, elle, ne fait pas tomber la proposition.** Un jour illisible ou
 * hors du voyage redevient `null` pour cette part seule : le découpage reste
 * bon, la part garde simplement sa place dans l'ordre du récit. Refuser la
 * coupe entière parce qu'une date est fautive reviendrait à perdre le
 * découpage pour sauver un détail.
 */
export function parseMoments(
  value: unknown,
  transcript: string | null,
  trip?: { startDate: Date | null; endDate: Date | null },
): RedactionResult["moments"] {
  if (!Array.isArray(value) || value.length < 2 || value.length > MAX_MOMENTS) return [];
  const haystack = normalizeForMatching(transcript ?? "");
  if (!haystack) return [];

  const moments: RedactionResult["moments"] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") return [];
    const { title, transcript: part } = item as { title?: unknown; transcript?: unknown };
    if (typeof title !== "string" || typeof part !== "string") return [];
    const cleanTitle = title.trim();
    const cleanPart = part.trim();
    if (!cleanTitle || !cleanPart) return [];
    if (!haystack.includes(normalizeForMatching(cleanPart))) return [];
    moments.push({
      title: cleanTitle,
      transcript: cleanPart,
      day: parseMomentDay((item as { day?: unknown }).day, trip),
      partOfDay: parsePartOfDay((item as { partOfDay?: unknown }).partOfDay),
    });
  }
  return moments;
}

/** `AAAA-MM-JJ`, et rien d'autre. */
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Le jour d'un moment, relu **contre la fenêtre du voyage**.
 *
 * Un modèle à qui l'on demande de situer « hier » rend parfois l'année en
 * cours là où le voyage est l'an dernier, ou une date qu'il a déduite d'un
 * jour de semaine. Hors de la fenêtre, on préfère ne rien savoir : la part
 * garde alors sa place dans l'ordre du récit, qui est au moins ce que le
 * voyageur a dit. Sans fenêtre connue, on accepte un jour bien formé.
 */
export function parseMomentDay(
  value: unknown,
  trip?: { startDate: Date | null; endDate: Date | null },
): LocalDate | null {
  if (typeof value !== "string") return null;
  const day = value.trim();
  if (!ISO_DAY.test(day) || Number.isNaN(Date.parse(`${day}T12:00:00Z`))) return null;
  // `tripDate`, comme partout : la fin du voyage est un minuit **local**, donc la
  // veille au soir en temps universel, et le dernier jour était refusé (T337-C).
  if (trip?.startDate && day < tripDate(trip.startDate)) return null;
  if (trip?.endDate && day > tripDate(trip.endDate)) return null;
  return day;
}

/** Le moment de la journée, ou `null` dès que ce n'en est pas un. */
export function parsePartOfDay(value: unknown): PartOfDay | null {
  if (typeof value !== "string") return null;
  const found = PARTS_OF_DAY.find((part) => part === value.trim().toLowerCase());
  return found ?? null;
}

/**
 * **Les jours que le récit raconte**, relus comme ceux d'un moment : contre la
 * fenêtre du voyage, et sans rien accepter de bancal (T308).
 *
 * Trois refus, et dans les trois cas on ne garde rien plutôt qu'à moitié :
 *
 * - un **début** illisible ou hors du voyage efface aussi la fin : une fin
 *   sans début ne situe rien, et afficherait « jusqu'au 14 avril » tout seul ;
 * - une **fin** illisible ou hors du voyage redevient nulle, et l'étape
 *   raconte alors une journée — ce qu'elle disait déjà sans elle ;
 * - une fin **le même jour ou avant** le début n'est pas une période : nulle
 *   aussi. C'est ce qui rend la règle simple partout ailleurs — une fin
 *   renseignée veut dire une tranche, toujours.
 */
export function parseLivedDays(
  value: { livedFrom?: unknown; livedTo?: unknown },
  trip?: { startDate: Date | null; endDate: Date | null },
): { livedFrom: LocalDate | null; livedTo: LocalDate | null } {
  const from = parseMomentDay(value.livedFrom, trip);
  if (!from) return { livedFrom: null, livedTo: null };
  const to = parseMomentDay(value.livedTo, trip);
  return { livedFrom: from, livedTo: to && to > from ? to : null };
}

/**
 * De quoi comparer deux bouts de transcription sans se faire piéger par la
 * ponctuation ni les espaces : un modèle qui cite recolle parfois autrement.
 */
function normalizeForMatching(text: string): string {
  return text
    .toLowerCase()
    .replace(/[’']/g, "'")
    .replace(/[^\p{Letter}\p{Number}' ]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Au-delà, un doute n'est plus un passage, c'est une phrase : MEMO le cite, il doit tenir dans une bulle. */
export const DOUBT_MAX_CHARS = 40;

/**
 * Les doutes, relus de façon défensive : ce qui n'est pas une chaîne saute,
 * les guillemets que le modèle aurait ajoutés tombent — MEMO met les siens —
 * et un passage trop long se coupe plutôt que d'envahir la bulle.
 */
export function parseDoubts(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const doubts: string[] = [];
  for (const item of value) {
    if (typeof item !== "string") continue;
    const clean = item.trim().replace(/^[«"“\s]+|[»"”\s]+$/g, "").replace(/\s+/g, " ");
    if (!clean || doubts.includes(clean)) continue;
    doubts.push(clean.length > DOUBT_MAX_CHARS ? `${clean.slice(0, DOUBT_MAX_CHARS - 1).trimEnd()}…` : clean);
  }
  return doubts;
}

/** Au-delà, ce n'est pas un nom propre : c'est une phrase. */
const NAME_MAX_CHARS = 40;

/**
 * Les noms à faire confirmer, relus **contre la transcription**.
 *
 * Un nom que personne n'a prononcé n'a rien à faire dans une question : MEMO
 * demanderait comment s'écrit un prénom inventé. On ne garde donc que ceux
 * qu'on retrouve dans ce qui a été dit — la même garantie que `parseMoments`,
 * et pour la même raison.
 *
 * On ne garde pas non plus ceux que la fiche de cohérence porte déjà : ils
 * sont réglés, et les reposer serait la question de trop.
 */
export function parseNamesToConfirm(
  value: unknown,
  transcript: string | null,
  known: readonly string[] = [],
): string[] {
  if (!Array.isArray(value)) return [];
  const haystack = normalizeForMatching(transcript ?? "");
  if (!haystack) return [];
  const seen = new Set(known.map((name) => normalizeForMatching(name)));

  const names: string[] = [];
  for (const item of value) {
    if (typeof item !== "string") continue;
    const clean = item.trim().replace(/^[«"“\s]+|[»"”\s]+$/g, "").replace(/\s+/g, " ");
    if (!clean || clean.length > NAME_MAX_CHARS) continue;
    const key = normalizeForMatching(clean);
    if (!key || seen.has(key)) continue;
    if (!haystack.includes(key)) continue;
    seen.add(key);
    names.push(clean);
  }
  return names;
}

/**
 * **Le premier nom qui mérite encore une question** (T334, Hugo, 09/12/2026 —
 * « un nom propre déjà écrit ne se fait pas vérifier »).
 *
 * La question vient des vocaux, où une machine entend mal. Un nom que le
 * voyageur a **tapé** quelque part dans ce voyage est donc réglé : dans le
 * récit lui-même, dans une réponse, dans un message d'il y a dix jours.
 *
 * Le nom se cherche **entier** — « Tom » n'est pas écrit dans « automne » — et
 * avec ses accents : avoir tapé « Côme » ne dit rien d'un « Come » entendu.
 */
export function firstUnwrittenName(names: readonly string[], typedTexts: readonly string[]): string | null {
  const words = (text: string) => ` ${normalizeForMatching(text.normalize("NFC").replace(/[’']/g, " "))} `;
  const written = typedTexts.map(words);
  for (const candidate of names) {
    const name = candidate.trim();
    if (name && !written.some((text) => text.includes(words(name)))) return name;
  }
  return null;
}

export interface Redactor {
  redact(input: RedactionInput): Promise<RedactionResult>;
}

const DATE_FORMATTER = new Intl.DateTimeFormat("fr-FR", {
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

const DAY_FORMATTER = new Intl.DateTimeFormat("fr-FR", {
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

const HALF_DAY_MS = 12 * 60 * 60 * 1000;

/**
 * Un jour du calendrier, tel que l'app l'affiche. Les dates de voyage et
 * d'étape sont des minuits **locaux** stockés en UTC — le 26 août à Paris
 * arrive en base le 25 à 22 h — : on les ramène au minuit UTC le plus proche
 * avant de les écrire, sans quoi le carnet commencerait la veille.
 */
function calendarDay(date: Date): string {
  return DAY_FORMATTER.format(new Date(date.getTime() + HALF_DAY_MS)).replace(/^1 /, "1er ");
}

function dayRange(start: Date | null | undefined, end: Date | null | undefined): string | null {
  if (start && end) return `du ${calendarDay(start)} au ${calendarDay(end)}`;
  if (start) return `à partir du ${calendarDay(start)}`;
  if (end) return `jusqu'au ${calendarDay(end)}`;
  return null;
}

/** Les rythmes de récit, dits comme l'écrivain doit les entendre. */
const PACE_LABELS: Record<string, string> = {
  daily: "un récit par jour",
  every_two_days: "un récit tous les deux jours",
  every_three_days: "un récit tous les trois jours",
  weekly: "un récit par semaine",
  custom: "un rythme personnalisé",
  by_place: "un récit à chaque lieu",
};

/**
 * Le schéma de sortie. Les contraintes de longueur du gabarit
 * (`LAYOUT_KB.md` § Contraintes de longueur) sont rappelées ici *et* dans le
 * prompt : le schéma ne sait pas compter les caractères, mais il empêche au
 * moins les champs manquants et les clés inventées.
 */
const COHERENCE_ENTRY_SCHEMA = {
  type: "object",
  properties: {
    canonicalName: { type: "string", description: "La graphie retenue, à réutiliser telle quelle." },
    notes: { type: "string", description: "Ce qu'il faut savoir : lien, rôle, prononciation." },
  },
  required: ["canonicalName", "notes"],
  additionalProperties: false,
} as const;

const REDACTION_SCHEMA = {
  type: "object",
  properties: {
    understanding: {
      type: "object",
      description:
        "Ta lecture du vocal, établie AVANT d'écrire (§ 1 des règles). C'est elle qui décide de la page.",
      properties: {
        heart: {
          type: "string",
          description: "Le cœur de l'étape, en une phrase : ce que le voyageur raconterait en premier.",
        },
        tone: {
          type: "string",
          description: "Le ton du voyageur et ce qu'il veut faire ressentir : humour, fatigue heureuse, tendresse…",
        },
        readings: {
          type: "array",
          description:
            "Les passages qui ne se lisent pas tels quels — oral elliptique, correction à voix haute, " +
            "blague, mot mal transcrit — et ce qu'ils veulent dire.",
          items: {
            type: "object",
            properties: {
              heard: { type: "string", description: "Le passage, tel que transcrit." },
              meaning: { type: "string", description: "Ce que le voyageur voulait dire." },
            },
            required: ["heard", "meaning"],
            additionalProperties: false,
          },
        },
      },
      required: ["heart", "tone", "readings"],
      additionalProperties: false,
    },
    title: {
      type: "string",
      description:
        "Titre manuscrit de l'étape : trois à six mots, qui disent le cœur de l'étape. " +
        "Même registre que les titres déjà employés dans le carnet, et jamais l'un d'eux.",
    },
    text: {
      type: "string",
      description:
        "Le récit rédigé, à la première personne, écrit à partir de ta lecture. Paragraphes séparés " +
        `par une ligne vide. Taille S, M, L ou XL du barème ; ${STEP_SIZES.S.max} caractères maximum par paragraphe.`,
    },
    weatherKey: {
      anyOf: [{ type: "string", enum: ["sun", "sun-wind", "cloud", "rain", "snow"] }, { type: "null" }],
      description:
        "Le temps de l'étape, UNIQUEMENT si le voyageur le dit clairement dans son vocal ou ses " +
        "précisions (« il a plu toute la journée », « grand soleil », « tempête de neige »). " +
        "null dans tous les autres cas : rien ne se déduit du lieu, de la saison, d'une photo ni " +
        "d'un « coucher de soleil » — une météo supposée est une invention.",
    },
    temperatureC: {
      anyOf: [{ type: "integer" }, { type: "null" }],
      description:
        "La température en degrés Celsius, UNIQUEMENT si le voyageur la dit (« il faisait 30 », " +
        "« moins 5 ce matin », « 86 degrés Fahrenheit » → convertis en Celsius). Entier, négatif " +
        "l'hiver. null dans tous les autres cas : rien ne se déduit du lieu, de la saison ni du " +
        "temps qu'il fait — une température supposée est une invention.",
    },
    livedFrom: {
      anyOf: [{ type: "string" }, { type: "null" }],
      description:
        "Le premier jour que ce récit raconte, au format AAAA-MM-JJ, UNIQUEMENT si le récit le " +
        "situe — « hier », « le premier jour », « mardi », « le lendemain » — et que la date " +
        "d'envoi du vocal, les dates du voyage et les jours des étapes précédentes te permettent de le poser sans deviner. null " +
        "dès qu'il y a le moindre doute, et c'est le cas le plus fréquent : un voyageur qui " +
        "raconte sa journée ne la date pas. Ne le déduis jamais de la date d'envoi : parler le " +
        "dimanche ne veut pas dire avoir vécu le dimanche.",
    },
    livedTo: {
      anyOf: [{ type: "string" }, { type: "null" }],
      description:
        "Le dernier jour que ce récit raconte, au format AAAA-MM-JJ, UNIQUEMENT quand il couvre " +
        "plusieurs journées et que le récit dit laquelle le termine — « on y a passé trois " +
        "jours », « du lundi au jeudi ». null pour une seule journée, et c'est le cas courant.",
    },
    funFact: {
      anyOf: [{ type: "string" }, { type: "null" }],
      description:
        "Encart de culture générale sur un lieu réellement visité, 140 caractères maximum. " +
        "null si rien de sûr et de pertinent — une étape sur deux au maximum en porte un.",
    },
    funFactTitle: {
      anyOf: [
        { type: "string", enum: ["Fun fact", "Infos", "Culture générale", "Chiffres clés"] },
        { type: "null" },
      ],
      description: "Titre de l'encart. null quand funFact est null.",
    },
    quiz: {
      anyOf: [
        {
          type: "object",
          properties: {
            question: {
              type: "string",
              description: `La question, ${QUIZ_LIMITS.questionChars} caractères au plus, terminée par un point d'interrogation.`,
            },
            choices: {
              type: "array",
              items: { type: "string" },
              description:
                `Trois propositions (deux à quatre), ${QUIZ_LIMITS.choiceChars} caractères au plus chacune, ` +
                "une seule juste, les autres plausibles.",
            },
            answerIndex: { type: "integer", description: "Le rang de la bonne proposition dans choices, à partir de 0." },
          },
          required: ["question", "choices", "answerIndex"],
          additionalProperties: false,
        },
        { type: "null" },
      ],
      description:
        "Un petit quiz imprimé dans la page, sur ce que le voyageur a raconté ou sur un fait vérifiable " +
        "du lieu — jamais inventé. Environ une étape sur trois, jamais deux étapes de suite : null le plus souvent.",
    },
    coherenceAdditions: {
      type: "object",
      description:
        "Ce que CETTE étape ajoute à la fiche de cohérence — pas la fiche entière. " +
        "La fiche d'avant t'est donnée plus haut et elle est conservée telle quelle : ne la " +
        "recopie pas, n'en retire rien, ne change aucune graphie déjà fixée. Une personne, un " +
        "lieu, un mot ou un chiffre qui y figure déjà ne se redonne pas.",
      properties: {
        newPeople: {
          type: "array",
          description: "Les personnes qui apparaissent pour la première fois dans le carnet. Vide si aucune.",
          items: COHERENCE_ENTRY_SCHEMA,
        },
        newPlaces: {
          type: "array",
          description: "Les lieux qui apparaissent pour la première fois dans le carnet. Vide si aucun.",
          items: COHERENCE_ENTRY_SCHEMA,
        },
        newLexicon: {
          type: "array",
          description: "Les mots du voyageur à fixer, découverts dans cette étape seulement. Vide si aucun.",
          items: {
            type: "object",
            properties: {
              term: { type: "string" },
              notes: { type: "string" },
            },
            required: ["term", "notes"],
            additionalProperties: false,
          },
        },
        newFigures: {
          type: "array",
          description:
            "Les chiffres annoncés dans CETTE étape, pour ne pas s'y contredire plus tard. " +
            "Pas ceux des étapes précédentes : ils sont déjà dans la fiche.",
          items: {
            type: "object",
            properties: {
              label: { type: "string" },
              value: { type: "string" },
            },
            required: ["label", "value"],
            additionalProperties: false,
          },
        },
        narration: {
          type: "object",
          description:
            "Le choix de narration. Il est fixé pour tout le carnet : si la fiche en porte " +
            "déjà un, redonne-le à l'identique — il ne sera de toute façon pas changé.",
          properties: {
            person: { type: "string", description: "« je », « on » ou « nous » — le même pour tout le carnet." },
            tense: { type: "string", description: "Le système de temps retenu." },
          },
          required: ["person", "tense"],
          additionalProperties: false,
        },
        voice: {
          type: "array",
          description:
            "Le portrait du narrateur EN ENTIER, trois à six lignes courtes : ses mots " +
            "signature, son registre, son humour, la longueur de ses phrases. C'est le seul " +
            "champ qu'on te demande en entier, parce qu'il s'affine au lieu de s'allonger : " +
            "reprends celui de la fiche et retouche-le. Jamais un mot que tu n'as pas compris.",
          items: { type: "string" },
        },
      },
      required: ["newPeople", "newPlaces", "newLexicon", "newFigures", "narration", "voice"],
      additionalProperties: false,
    },
    insights: {
      type: "object",
      description:
        "Ce que ce souvenir apporte aux statistiques du voyage. Un relevé de CETTE étape seulement, " +
        "jamais un total du carnet. Ne rien inventer : ce que le récit ne dit pas reste vide ou null.",
      properties: {
        countries: {
          type: "array",
          description: "Les pays où le voyageur a été pendant cette étape.",
          items: {
            type: "object",
            properties: {
              code: { type: "string", description: "Code ISO 3166-1 alpha-2, en majuscules : IT, FR." },
              name: { type: "string", description: "Le nom du pays en français : Italie, France." },
            },
            required: ["code", "name"],
            additionalProperties: false,
          },
        },
        regions: {
          type: "array",
          description: "Régions, provinces ou îles traversées, en français : Toscane, Latium, Sicile.",
          items: { type: "string" },
        },
        cities: {
          type: "array",
          description: "Villes et villages où le voyageur a été. Pas les quartiers ni les monuments.",
          items: { type: "string" },
        },
        peopleMet: {
          type: "integer",
          description:
            "Combien de personnes le voyageur a rencontrées dans cette étape : nommées, ou comptées " +
            "(« un couple d'Australiens » = 2). 0 si le récit n'en parle pas. Jamais les compagnons de voyage.",
        },
        distanceKilometres: {
          anyOf: [{ type: "number" }, { type: "null" }],
          description:
            "Kilomètres parcourus pendant cette étape, si le récit permet de les estimer (une distance dite, " +
            "un trajet entre deux villes connues). null sinon. Arrondir : au km sous 100, à la dizaine au-delà.",
        },
        transports: {
          type: "array",
          description: "Les moyens de transport employés dans cette étape.",
          items: {
            type: "object",
            properties: {
              kind: { type: "string", enum: [...TRANSPORT_KINDS] },
              count: {
                anyOf: [{ type: "integer" }, { type: "null" }],
                description:
                  "Le nombre de trajets, quand le récit le dit (« deux trains » = 2, « on a pris l'avion » = 1). " +
                  "null quand le moyen est utilisé sans se compter (« la semaine en scooter »).",
              },
            },
            required: ["kind", "count"],
            additionalProperties: false,
          },
        },
        currentPlace: {
          anyOf: [{ type: "string" }, { type: "null" }],
          description:
            "La ville où le voyageur se trouve en racontant — telle qu'on la dirait : « Rome ». " +
            "null si le récit ne permet pas de le dire.",
        },
      },
      required: [
        "countries",
        "regions",
        "cities",
        "peopleMet",
        "distanceKilometres",
        "transports",
        "currentPlace",
      ],
      additionalProperties: false,
    },
    namesToConfirm: {
      type: "array",
      description:
        "Les NOMS PROPRES que tu as entendus sans pouvoir les écrire avec certitude — un prénom " +
        "surtout, celui d'un ami : « Côme », « Kom », « Comme » s'entendent pareil, et le contexte " +
        "ne tranche pas. Cite la graphie que tu as entendue, telle quelle. " +
        "Tableau VIDE dans le cas normal, et c'est le cas de presque tous les souvenirs : " +
        "n'y mets un nom que si l'écrire au jugé risquerait vraiment de le défigurer. " +
        "JAMAIS un nom que la fiche de cohérence porte déjà — il est réglé. " +
        "JAMAIS une ville ni un monument connus : ceux-là se vérifient. " +
        "MEMO en posera la question au voyageur, et une question de trop vaut moins qu'un prénom " +
        "approximatif imprimé soixante fois.",
      items: { type: "string" },
    },
    doubts: {
      type: "array",
      description:
        "Les passages de la transcription que tu n'as pas compris avec certitude, cités tels que transcrits " +
        `(${DOUBT_MAX_CHARS} caractères au plus chacun) : tu ne les as ni imprimés, ni devinés. ` +
        "Vide le plus souvent — un mot que le contexte rend certain se corrige sans doute.",
      items: { type: "string" },
    },
    // Un entier, et non un « entier ou null » : il remplace un booléen dans le
    // bloc qui a déjà fait dépasser la grammaire, et ne l'alourdit pas.
    completesStep: {
      type: "integer",
      description:
        "Le numéro de l'étape déjà racontée que ce souvenir COMPLÈTE, pris dans « Les étapes du " +
        "carnet » — ou 0 s'il ouvre sa propre étape, et c'est le cas le plus fréquent. Il en " +
        "complète une quand il en reprend le même moment, la même scène. Soit la dernière " +
        "racontée, reprise là où elle s'était arrêtée : « et sinon, le soir, on est retournés au " +
        "même bar ». Soit une plus ancienne, que ses mots désignent clairement : « j'ai oublié de " +
        "dire qu'à Kyoto, dans ce temple… ». Le même lieu ou le même jour ne suffit PAS : un " +
        "nouveau lieu, un autre jour, une autre scène ouvrent une étape, même au même endroit. " +
        "0 dès que tu hésites, et 0 sans étape déjà racontée.",
    },
    moments: {
      type: "array",
      description:
        "Les moments **distincts** que ce seul récit contient, quand il y en a plusieurs : " +
        "quelqu'un qui rattrape trois jours d'un coup en raconte trois. Tableau VIDE dans le cas " +
        `normal — un récit, un moment — et jamais plus de ${MAX_MOMENTS} parts. Un changement de ` +
        "jour ou de lieu fait un moment ; un détail ajouté après coup, non. Chaque part cite " +
        "**mot pour mot** sa tranche de la transcription, sans un mot ajouté, retiré ni " +
        "remplacé : tu découpes, tu ne réécris pas. Les parts se suivent dans l'ordre du récit " +
        "et ne se chevauchent pas — même quand le récit n'est pas dans l'ordre : c'est `day` et " +
        "`partOfDay` qui disent quand chaque moment a été vécu, pas leur place dans la liste.",
      items: {
        type: "object",
        properties: {
          title: { type: "string", description: "Trois à six mots qui disent ce moment-là." },
          transcript: {
            type: "string",
            description: "La tranche de la transcription qui raconte ce moment, citée mot pour mot.",
          },
          day: {
            anyOf: [{ type: "string" }, { type: "null" }],
            description:
              "Le jour que ce moment raconte, au format AAAA-MM-JJ, UNIQUEMENT si le récit le " +
              "situe — « hier », « le premier jour », « mardi », « le lendemain » — et que les " +
              "dates du voyage, celle de ce souvenir et les jours des étapes précédentes te " +
              "permettent de le poser sans deviner. " +
              "null dès qu'il y a le moindre doute, et c'est le cas le plus fréquent : un " +
              "voyageur qui raconte sa journée ne la date pas.",
          },
          partOfDay: {
            anyOf: [{ type: "string", enum: [...PARTS_OF_DAY] }, { type: "null" }],
            description:
              "Le moment de la journée, UNIQUEMENT si le récit le dit — « au réveil », « à " +
              "midi », « en fin d'après-midi », « le soir », « dans la nuit ». null sinon. " +
              "Ne le déduis jamais de ce qui est raconté : un musée n'est pas le matin.",
          },
        },
        required: ["title", "transcript", "day", "partOfDay"],
        additionalProperties: false,
      },
    },
  },
  required: [
    "understanding",
    "title",
    "text",
    "weatherKey",
    "temperatureC",
    "funFact",
    "funFactTitle",
    "quiz",
    "coherenceAdditions",
    "insights",
    "livedFrom",
    "livedTo",
    "doubts",
    "completesStep",
    "moments",
    "namesToConfirm",
  ],
  additionalProperties: false,
} as const;

/**
 * **Le schéma part en deux, et c'est une contrainte d'Anthropic** (04/11/2026).
 *
 * Une sortie contrainte par schéma est compilée en grammaire, et celle-ci a
 * une taille maximale. Les champs `continuesPrevious` (devenu `completesStep`) et `moments`, arrivés
 * les 29-30/10/2026 avec le groupement et le découpage des étapes, ont fait
 * passer le schéma au-dessus : depuis, **chaque rédaction est refusée** par un
 * 400 « The compiled grammar is too large », avant même de commencer. La
 * dernière rédaction réussie en production date du 30 octobre, et rien ne le
 * disait — l'app n'affiche qu'une phrase générique.
 *
 * On a cherché à repasser dessous sans rien perdre, sans y arriver : les
 * `anyOf: [X, null]` réécrits en type nullable sont refusés par le validateur,
 * et retirer **toutes** les descriptions fait tomber le schéma de 9 200 à
 * 3 500 caractères sans rien changer — seule la structure est comptée. Il
 * fallait donc lui enlever un bloc.
 *
 * Alors on demande deux fois : **le récit**, puis **le relevé** qu'il
 * alimente. Aucun champ n'est perdu. Le relevé lit le texte déjà écrit, ce
 * qu'il faisait déjà — il le relevait de sa propre page. Le prompt système
 * étant mis en cache, le second appel ne repaie que son message.
 */
const RECIT_KEYS = [
  "understanding",
  "title",
  "text",
  "weatherKey",
  "funFact",
  "funFactTitle",
  "quiz",
  "doubts",
  "namesToConfirm",
  "completesStep",
  "moments",
] as const;

/**
 * ⚠️ **`temperatureC` est ici, et non avec le récit, à cause de la grammaire.**
 *
 * Sa place naturelle serait à côté de `weatherKey` : c'est le même genre de
 * fait, relevé du même vocal. Mais c'est précisément ce schéma-là qui a fait
 * dépasser la grammaire compilée le 04/11/2026, et la panne est totale et
 * muette — toutes les rédactions refusées par un 400, pendant trois semaines,
 * sans que rien ne le dise. On ne rajoute pas un champ dans ce bloc pour la
 * commodité.
 *
 * **`livedFrom` et `livedTo` y sont pour la même raison** (T308). Leur place
 * naturelle est aussi le récit : ce sont des faits relevés du vocal. Mais le
 * récit est le bloc qui a fait dépasser la grammaire, et on n'y ajoute rien
 * pour la commodité — surtout pas deux champs. Le relevé, lui, voit la
 * transcription entière et la date d'envoi du vocal : il a tout ce qu'il faut
 * pour situer « hier ».
 *
 * Le relevé n'en compte que deux, et il voit la même chose : `buildRelevePrompt`
 * reprend **tout** le prompt du récit, transcription comprise, avant d'y
 * ajouter le texte écrit. Une température dite dans le vocal lui est donc
 * accessible, même si le récit ne l'a pas reprise.
 */
const RELEVE_KEYS = ["coherenceAdditions", "insights", "temperatureC", "livedFrom", "livedTo"] as const;

function sousSchema(keys: readonly string[]) {
  const properties = Object.fromEntries(
    keys.map((key) => [key, REDACTION_SCHEMA.properties[key as keyof typeof REDACTION_SCHEMA.properties]]),
  );
  return { type: "object", properties, required: [...keys], additionalProperties: false } as const;
}

export const RECIT_SCHEMA = sousSchema(RECIT_KEYS);
export const RELEVE_SCHEMA = sousSchema(RELEVE_KEYS);

/**
 * Ce que le relevé rend. `insights` et `temperatureC` sont ceux du résultat ;
 * la fiche, elle, n'arrive qu'en **ajouts** — le résultat porte la fiche
 * entière, recousue par ``mergeCoherenceSheet``. C'est la seule différence
 * entre ce que le modèle rend et ce que la rédaction rend.
 */
type RelevePart = Pick<RedactionResult, "insights" | "temperatureC" | "livedFrom" | "livedTo"> & {
  coherenceAdditions: CoherenceAdditions;
};
type RecitPart = Omit<
  RedactionResult,
  "model" | "coherenceSheet" | "insights" | "temperatureC" | "livedFrom" | "livedTo"
>;

/**
 * Le relevé ne rédige pas : il lit le texte écrit et en tire des listes. Un
 * effort bas suffit, et c'est ce qui rend le second appel presque gratuit.
 */
const RELEVE_EFFORT: RedactionEffort = "low";

/**
 * Le plafond du récit.
 *
 * **La réflexion adaptative se compte dedans**, avec le texte produit. À
 * 16 000 elle absorbait le budget et le JSON s'arrêtait au milieu.
 *
 * Mesuré le 17/11/2026 sur le carnet de Hugo (89 souvenirs), en jetons
 * d'entrée du même appel :
 *
 * | Souvenir | Entrée | Issue |
 * |---|---|---|
 * | 472 car. | 24 182 jetons | passe |
 * | 1 944 car. | 26 211 jetons | plafond atteint |
 * | 786 car. | 27 604 jetons | plafond atteint |
 * | 3 530 car. | 28 357 jetons | plafond atteint |
 *
 * **Ce qui décide n'est pas la longueur du vocal mais la taille du prompt** :
 * plus le carnet donne de matière à lire, plus le modèle réfléchit avant
 * d'écrire. Un souvenir de 786 caractères échouait quand un de 4 273 passait,
 * dans un carnet plus jeune. Le seuil se déplace donc avec le carnet, et un
 * carnet ne fait que grossir.
 *
 * On prend large, pas juste : à `stop_reason: "max_tokens"` on ne perd pas un
 * morceau de texte, on perd la rédaction entière. Et un plafond large ne coûte
 * rien en soi — seuls les jetons réellement produits sont facturés.
 *
 * Il **impose la diffusion** (`demander`) : sans elle la requête expire sur le
 * délai HTTP du SDK avant la fin de la réponse.
 *
 * ⚠️ Reste à faire, et c'est la cause de fond : le prompt porte les titres et
 * les encarts de **tout** le carnet (`earlier`), plus l'historique des quiz.
 * C'est l'essentiel de ces 24 000 jetons, et ça grandira. Les tailler est un
 * choix de rendu — « jamais deux fois le même encart » en dépend —, pas une
 * correction technique.
 */
const RECIT_MAX_TOKENS = 64_000;

/**
 * Le plafond du relevé. Il n'écrit pas : il relit le texte qui vient d'être
 * produit et en tire des listes, à effort bas. 4 000 suffisaient et aucun
 * relevé n'a jamais buté — on double la marge sans plus, pour que ce plafond
 * reste ce qu'il est : une borne sur un appel qui ne doit pas s'étendre.
 */
const RELEVE_MAX_TOKENS = 8_000;

/**
 * Un encart trop long fait échouer la validation du carnet entier
 * (`payloadValidator.ts`), et le schéma ne sait pas compter les caractères.
 * L'encart est facultatif : trop long, il saute — le couper ferait imprimer
 * une phrase tronquée.
 */
export function withinFunFactLimit(result: Pick<RedactionResult, "funFact" | "funFactTitle">): {
  funFact: string | null;
  funFactTitle: RedactionResult["funFactTitle"];
} {
  const funFact = result.funFact?.trim() || null;
  return funFact && funFact.length <= EDITORIAL_LIMITS.funFactChars
    ? { funFact, funFactTitle: result.funFactTitle ?? "Fun fact" }
    : { funFact: null, funFactTitle: null };
}

/**
 * Un quiz hors bornes fait déborder sa page, et le schéma ne sait ni compter
 * les caractères ni vérifier un rang. Comme l'encart, le quiz est facultatif :
 * mal formé, il saute — rien n'en est réparé à l'aveugle.
 */
export function withinQuizLimits(quiz: RedactionQuiz | null | undefined): RedactionQuiz | null {
  if (!quiz || typeof quiz !== "object") return null;
  const question = typeof quiz.question === "string" ? quiz.question.replace(/\s+/g, " ").trim() : "";
  const choices = Array.isArray(quiz.choices)
    ? quiz.choices.map((choice) => (typeof choice === "string" ? choice.replace(/\s+/g, " ").trim() : ""))
    : [];
  const distinct = new Set(choices.map((choice) => choice.toLocaleLowerCase("fr")));
  const valid =
    question.length > 0 &&
    question.length <= QUIZ_LIMITS.questionChars &&
    choices.length >= QUIZ_LIMITS.minChoices &&
    choices.length <= QUIZ_LIMITS.maxChoices &&
    choices.every((choice) => choice.length > 0 && choice.length <= QUIZ_LIMITS.choiceChars) &&
    distinct.size === choices.length &&
    Number.isInteger(quiz.answerIndex) &&
    quiz.answerIndex >= 0 &&
    quiz.answerIndex < choices.length;
  return valid ? { question, choices, answerIndex: quiz.answerIndex } : null;
}

/** La cadence des quiz, dite à l'écrivain : où en est le carnet, et ce qu'il peut faire ici. */
function quizLines(quizzes: QuizHistory | undefined): string[] {
  const asked = quizzes?.asked.filter(Boolean) ?? [];
  const lines = ["", "## Les quiz du carnet"];
  if (quizzes?.thisStepHasOne) {
    lines.push("Un autre souvenir de cette étape porte déjà son quiz : `quiz` est `null`.");
  } else if (quizzes?.stepsSinceLast == null) {
    lines.push("Aucun quiz encore dans le carnet. Vise environ une étape sur trois.");
  } else if (quizzes.stepsSinceLast < QUIZ_MIN_STEPS_APART) {
    lines.push(
      `Le dernier quiz est à ${quizzes.stepsSinceLast} étape${quizzes.stepsSinceLast > 1 ? "s" : ""} : ` +
        "trop près, `quiz` est `null`.",
    );
  } else {
    lines.push(
      `Le dernier quiz remonte à ${quizzes.stepsSinceLast} étapes. Vise environ une étape sur trois — ` +
        "et seulement si l'étape en offre un bon.",
    );
  }
  if (asked.length > 0) {
    lines.push("Questions déjà posées — aucune ne se repose, même reformulée :");
    lines.push(...asked.map((question) => `- ${question}`));
  }
  return lines;
}

/** « jeudi 1er octobre 2026 » — l'ordinal que `Intl` ne met pas. */
function longDate(date: Date): string {
  return DATE_FORMATTER.format(date).replace(/^(\S+) 1 /, "$1 1er ");
}

/** Un jour de calendrier (minuit UTC), dit en toutes lettres et sous la forme que le modèle doit rendre. */
function toldDay(column: Date): string {
  return `${longDate(column)} (${calendarDate(column)})`;
}

/** Les jours qu'une étape raconte, ou `null` : une journée seule n'est pas un « à partir du ». */
function toldDays(from: Date | null | undefined, to: Date | null | undefined): string | null {
  if (!from) return null;
  return to ? `du ${toldDay(from)} au ${toldDay(to)}` : toldDay(from);
}

/**
 * Toutes les étapes du carnet, une ligne chacune (T337-D2) : de quoi reconnaître
 * celle dont « j'ai oublié de dire qu'à Kyoto » parle.
 */
function completableLines(steps: readonly CompletableStep[]): string[] {
  if (steps.length === 0) return [];
  return [
    "",
    "## Les étapes du carnet",
    "Pour `completesStep` seulement : ce souvenir en complète peut-être une. Le plus souvent, aucune.",
    ...steps.map((step) =>
      [
        `- Étape ${step.number}`,
        step.placeName ?? "lieu inconnu",
        toldDays(step.livedFrom, step.livedTo) ?? "jour inconnu",
        ...(step.title ? [`« ${step.title} »`] : []),
        ...(step.isLatest ? ["la dernière racontée"] : []),
      ].join(" — "),
    ),
  ];
}

/**
 * **L'étape complétée, vérifiée** (T337-D2) — ou `null`, et le récit ouvre la
 * sienne.
 *
 * Un numéro absent de la liste ne désigne rien. Et deux jours connus qui ne se
 * touchent pas se contredisent : un récit du 20 n'est pas la suite d'une étape
 * du 12, quoi qu'en dise l'écrivain. Un jour inconnu, lui, ne contredit rien.
 */
export function completedStepOf(
  number: number,
  steps: readonly CompletableStep[],
  told: { from: Date | null; to: Date | null },
): CompletableStep | null {
  const step = steps.find((candidate) => candidate.number === number);
  if (!step) return null;
  if (!step.livedFrom || !told.from) return step;
  const overlaps =
    told.from.getTime() <= (step.livedTo ?? step.livedFrom).getTime() &&
    (told.to ?? told.from).getTime() >= step.livedFrom.getTime();
  return overlaps ? step : null;
}

/**
 * **Comment poser un jour dit en mots** (T337-C). Chaque repère a son point de
 * départ, et c'est de s'en tromper que viennent les dates fausses : « le
 * lendemain » se comptait depuis l'envoi, faute de savoir où en était le récit.
 *
 * Mesuré par `npm run dates:eval`, dont chaque exemple tient une de ces lignes.
 */
const DAY_RULES = [
  "  - « hier », « avant-hier », « aujourd'hui », « ce matin », « ce soir » : depuis la **date d'envoi**.",
  "  - « le lendemain », « deux jours après » : depuis le **dernier jour raconté** — plus haut dans ce",
  "    récit, sinon par la dernière des étapes précédentes. Si son jour est inconnu : `null`.",
  "  - « mardi » : le mardi du voyage qui suit le dernier jour raconté quand il est connu, sinon le",
  "    dernier avant l'envoi. S'il y en a plusieurs possibles et que rien ne tranche : `null`.",
  "  - « le premier jour », « le dernier jour » : ceux du voyage, sauf si le récit parle d'un lieu.",
  "  - « comme si c'était hier », un projet pour demain, un souvenir d'un autre voyage ne datent rien.",
];

/** Le barème, en une ligne, tiré de `STEP_SIZES` : la rédaction et la validation comptent la même chose. */
function sizeScale(): string {
  return (Object.entries(STEP_SIZES) as [string, { min: number; max: number; paragraphes: number }][])
    .map(([name, size]) => `${name} ${size.min}–${size.max} (${size.paragraphes} paragraphe${size.paragraphes > 1 ? "s" : ""})`)
    .join(", ")
    .concat(" ; XXL seulement si la consigne de cible dit « détaillé »");
}

/**
 * Le message de la rédaction : tout ce que l'écrivain doit savoir pour
 * **comprendre** une étape avant de l'écrire — qui raconte, quand, où, ce que
 * le carnet a déjà dit et comment —, puis la transcription.
 *
 * Exporté pour être testé : une ligne de contexte qui disparaît ne fait
 * échouer aucun appel, elle fait seulement écrire plus mal.
 */
export function buildRedactionPrompt(input: RedactionInput): string {
  const { memo, narrator, entry, coherenceSheet, previous, earlier, quizzes } = input;

  const lines: string[] = ["## Le carnet", `Titre : ${memo.title}`];
  if (memo.subtitle) lines.push(`Sous-titre : ${memo.subtitle}`);
  if (memo.authors) lines.push(`Voyageurs : ${memo.authors}`);
  if (memo.theme) lines.push(`Thème : ${memo.theme}`);
  if (memo.styleKey) lines.push(`Style de carnet : ${memo.styleKey}`);
  if (memo.destination) lines.push(`Destination : ${memo.destination}`);
  const tripDays = dayRange(memo.startDate, memo.endDate);
  if (tripDays) lines.push(`Dates du voyage : ${tripDays}`);
  const pace = memo.narrationPace ? (PACE_LABELS[memo.narrationPace] ?? memo.narrationPace) : null;
  if (pace) lines.push(`Rythme de récit choisi : ${pace}`);
  if (memo.targetPageCount) {
    lines.push(
      pageDensityInstruction(
        memo.targetPageCount,
        pageTargetTripDays(memo.startDate ?? null, memo.endDate ?? null),
        memo.photoTextRatio ?? undefined,
      ),
    );
  }

  lines.push("", "## Qui raconte");
  if (narrator?.firstName) {
    lines.push(
      `Le narrateur : ${narrator.firstName}. C'est lui qui a enregistré ce vocal : s'il parle de ` +
        `« ${narrator.firstName} » à la troisième personne, c'est de lui-même (§ 1.3).`,
    );
  } else {
    lines.push("Le narrateur : prénom inconnu.");
  }
  if (narrator && narrator.companions.length > 0) {
    lines.push(`Avec lui sur le carnet : ${narrator.companions.join(", ")}`);
  }

  if (memo.tripContext && memo.tripContext.length > 0) {
    lines.push(
      "",
      "## Le contexte du voyage",
      "_Raconté par le voyageur avant la première étape. Les prénoms s'écrivent comme ici._",
      ...memo.tripContext,
    );
  }

  lines.push(
    "",
    "## Fiche de cohérence",
    previous.length === 0
      ? "Première étape du carnet : la fiche est vide, c'est toi qui l'ouvres. " +
          "Les choix que tu fais ici (personne, temps, appellations) engagent tout le carnet."
      : "Elle est acquise : relis-la avant d'écrire, et tu n'en rendras ensuite que les " +
          "**ajouts**. Rien ne s'en retire, aucune graphie fixée ne se change.",
    "```json",
    JSON.stringify(coherenceSheet, null, 2),
    "```",
  );

  const titles = earlier?.titles.filter(Boolean) ?? [];
  const funFacts = earlier?.funFacts.filter(Boolean) ?? [];
  if (titles.length > 0 || funFacts.length > 0) {
    lines.push("", "## Ce que le carnet a déjà employé");
    if (titles.length > 0) {
      lines.push(`Titres, dans l'ordre : ${titles.map((title) => `« ${title} »`).join(" · ")}`);
    }
    if (funFacts.length > 0) {
      lines.push("Encarts déjà écrits — aucun ne se répète, aucun registre ne revient à la suite :");
      lines.push(...funFacts.map((funFact) => `- ${funFact}`));
    }
  }

  lines.push(...quizLines(quizzes));

  if (previous.length > 0) {
    // Les trois dernières suffisent : au-delà, la fiche de cohérence porte
    // ce qui doit rester stable, et le contexte coûterait plus qu'il
    // n'apporte.
    const recent = previous.slice(-3);
    lines.push(
      "",
      `## Les ${recent.length} étapes précédentes, déjà écrites`,
      "Elles donnent le ton, le rythme et la voix à tenir, et les fils qui restent ouverts.",
      "Ne les résume pas, ne les reprends pas : enchaîne. La dernière phrase de la dernière",
      "étape et la première phrase de la tienne ne doivent pas se recouvrir.",
    );
    for (const neighbour of recent) {
      lines.push(
        "",
        `### ${neighbour.title ?? "(sans titre)"}${neighbour.placeLabel ? ` — ${neighbour.placeLabel}` : ""}`,
        `Jour raconté : ${toldDays(neighbour.livedFrom, neighbour.livedTo) ?? "inconnu"}`,
        neighbour.text,
      );
    }
  }

  lines.push(...completableLines(input.completable ?? []));

  // La manière d'être rédigé se pose juste avant la matière : c'est la
  // dernière consigne que l'écrivain lit avant la transcription. Elle est
  // absente du prompt quand le voyageur n'a rien choisi et n'a rien écrit —
  // le prompt est alors celui d'avant T292, à l'octet près.
  const manner = mannerBlock({ manner: memo.redactionManner, notes: memo.redactionNotes });
  if (manner) lines.push("", manner);

  lines.push("", "## L'étape à rédiger");
  if (entry.step) {
    const stepDays = toldDays(entry.step.livedFrom, entry.step.livedTo);
    lines.push(
      `Étape n°${entry.step.number} du voyage` +
        (entry.step.placeName ? ` — ${entry.step.placeName}` : "") +
        (stepDays ? `, ${stepDays}` : ""),
    );
  }
  lines.push(
    entry.placeLabel ? `Lieu : ${entry.placeLabel}` : "Lieu : non précisé par le voyageur",
    `${entry.typed ? "Texte" : "Vocal"} envoyé le ${longDate(calendarColumn(localDate(entry.spokenAt ?? entry.capturedAt, entry.timeZone ?? "UTC")))}. Le jour raconté est celui que dit le voyageur : ` +
      "souvent le jour même ou la veille, parfois bien avant — on raconte aussi après coup.",
    ...(entry.knownDay
      ? [
          `Jour raconté, déjà connu : ${longDate(new Date(`${entry.knownDay}T00:00:00Z`))} (${entry.knownDay}). ` +
            "Garde-le, sauf si le récit ou une précision donne une autre date en toutes lettres.",
        ]
      : []),
    "",
    entry.typed
      ? "Texte tapé par le voyageur lui-même : ses noms propres font foi, tels qu'il les a écrits (§ 1.2) :"
      : "Transcription brute, faite par une machine qui entend mal les noms propres et l'argot (§ 1.2) :",
    "```",
    entry.transcript,
    "```",
  );

  const all = entry.precisions ?? [];
  const precisions = all.filter((precision) => precision.topic !== ORAL_CORRECTION_TOPIC);
  const corrections = all.filter((precision) => precision.topic === ORAL_CORRECTION_TOPIC);
  if (precisions.length > 0) {
    // Les réponses aux questions de MEMO, et aux doutes de l'écrivain. Elles
    // ne sont pas un second récit à côté du premier : elles complètent
    // celui-ci, à leur place.
    lines.push(
      "",
      "## Précisions données par le voyageur dans la conversation",
      "Elles font partie du récit au même titre que la transcription, et lèvent tes doutes",
      "quand elles y répondent (§ 1.6).",
    );
    for (const precision of precisions) {
      lines.push(`- ${precision.topic ? `[${precision.topic}] ` : ""}${precision.text}`);
    }
  }

  if (corrections.length > 0) {
    // Dictées après avoir relu ton texte : elles le **corrigent**. Le texte
    // final se lit comme si le voyageur l'avait dit juste du premier coup.
    lines.push(
      "",
      "## Corrections dictées par le voyageur après avoir relu ton texte",
      "Elles **remplacent** ce qu'elles contredisent dans la transcription et dans ton texte",
      "précédent — une date, un lieu, une personne, un détail — et ajoutent ce qu'elles apportent,",
      "à sa place dans le récit. N'écris jamais la correction elle-même (« enfin non, ce n'était",
      "pas… ») : ne garde que la version corrigée (§ 1.6). Dans l'ordre où elles ont été dites ;",
      "la dernière l'emporte.",
    );
    for (const correction of corrections) lines.push(`- ${correction.text}`);
  }

  lines.push(
    "",
    "## Rappels",
    "- Lis d'abord, écris ensuite : `understanding` se remplit avant `text`, et c'est lui qui décide",
    "  de la page — son cœur, son ton, ce que veut dire chaque passage (§ 1).",
    `- \`text\` : une taille du barème — ${sizeScale()} —, et **${STEP_SIZES.S.max} caractères au plus`,
    "  par paragraphe**, séparés par une ligne vide. Un dépassement fait échouer la génération du carnet.",
    "- Texte nu dans `text` : ni HTML, ni Markdown, ni emoji.",
    "- Tout ce que tu écris dans `text` se retrouve dans la transcription ou les précisions. La",
    "  culture générale va dans `funFact` (140 caractères, ou `null`), jamais dans le récit.",
    "- `quiz` : `null` le plus souvent. Sinon une question sur ce que le voyageur a raconté — ici ou",
    "  dans une étape précédente — ou sur un fait sûr du lieu, trois propositions dont une juste,",
    "  `answerIndex` pour la bonne. Rien d'inventé, rien de deviné (§ 6).",
    "- Un mot que tu n'as pas compris ne s'imprime pas et n'entre pas dans la fiche : il va dans",
    "  `doubts`, que tu laisses vide quand tout est clair.",
    "- `insights` : ce que **cette étape** apporte aux statistiques du profil. Un relevé, pas un",
    "  total : ne reprends rien des étapes précédentes, et n'invente aucun chiffre.",
  );

  return lines.join("\n");
}

/**
 * Le second message : la même matière, plus le texte qu'on vient d'écrire, et
 * on ne demande que ce qui s'en relève. Voir `RECIT_SCHEMA` pour la raison de
 * cette coupe en deux.
 */
function buildRelevePrompt(input: RedactionInput, texte: string): string {
  return [
    buildRedactionPrompt(input),
    "",
    "## Le texte que tu viens d'écrire pour cette étape",
    texte,
    "",
    "## Ce qui t'est demandé maintenant",
    "Tu n'écris plus : tu relèves. Rends seulement `coherenceAdditions`, `insights`, " +
      "`temperatureC`, `livedFrom` et `livedTo`.",
    "- `coherenceAdditions` : **seulement ce que cette étape ajoute** à la fiche de cohérence.",
    "  La fiche d'avant, donnée plus haut, est gardée telle quelle : ne la recopie pas. Une",
    "  personne, un lieu, un mot ou un chiffre qui y figure déjà ne se redonne pas, et rien ne",
    "  s'en retire. `voice` est la seule exception : rends le portrait en entier, retouché.",
    "- `insights` : ce que **cette étape** apporte aux statistiques du profil. Un relevé, pas un",
    "  total : ne reprends rien des étapes précédentes, et n'invente aucun chiffre. Ce que le",
    "  récit ne dit pas reste vide ou `null`.",
    "- `temperatureC` : la température **dite** par le voyageur, en degrés Celsius entiers. Lis la",
    "  transcription, pas le texte réécrit — elle a pu y disparaître. `null` si elle n'est pas dite,",
    "  et c'est le cas courant : une température se relève, elle ne se devine pas.",
    "- `livedFrom` et `livedTo` : **le ou les jours que ce récit raconte**, pas celui où il a été",
    "  enregistré. La date d'envoi est donnée plus haut, les dates du voyage aussi : elles servent",
    "  à poser « hier » ou « le premier jour », jamais à supposer qu'on raconte le jour même. Une",
    "  seule journée ne remplit que `livedFrom` ; `livedTo` est pour une période que le récit",
    "  borne lui-même. `null` au moindre doute — c'est le cas le plus fréquent, et une étape sans",
    "  date vaut mieux qu'une étape mal datée. Chaque repère a son point de départ :",
    ...DAY_RULES,
  ].join("\n");
}

/**
 * Rédaction réelle, par Claude.
 *
 * Le prompt système est **le fichier de règles lui-même**, pas une
 * paraphrase : quand l'équipe édite `agents/agent-transcription.md`, le
 * comportement change au redémarrage suivant, sans toucher au code. C'est le
 * même contrat que `templates/` a déjà avec la mise en page.
 */
/** L'effort de réflexion de la rédaction (`ANTHROPIC_REDACTION_EFFORT`). */
export type RedactionEffort = "low" | "medium" | "high";

export class AnthropicRedactor implements Redactor {
  constructor(
    private readonly client: Anthropic,
    private readonly model: string,
    /**
     * **Obligatoire, et c'est voulu.** Chaque appel est payé sur un compte
     * prépayé qui s'est déjà vidé en silence (`logModelUsage`) : un rédacteur
     * qui pourrait ne pas compter serait, à nouveau, une panne qui ressemble
     * à un succès. Les tests passent un logger muet.
     *
     * Il passe **avant** l'effort, qui a une valeur par défaut : derrière,
     * chaque appelant devait réécrire `"high"` pour atteindre le logger.
     */
    private readonly logger: Logger,
    private readonly effort: RedactionEffort = "high",
  ) {}

  private buildSystemPrompt(): Anthropic.TextBlockParam[] {
    return [
      {
        type: "text",
        text: [
          "Tu es l'écrivain de MemoBook. D'un souvenir raconté à l'oral, tu fais la page de",
          "carnet de voyage que le voyageur aurait écrite lui-même : tu comprends d'abord ce",
          "qu'il a vécu et ce qu'il voulait en dire, puis tu l'écris.",
          "",
          "Les règles ci-dessous font autorité et s'appliquent intégralement, sans exception.",
          "Elles priment sur tes habitudes de rédaction. En cas de conflit entre deux règles,",
          "la hiérarchie des quatre principes tranche.",
          "",
          "Tu réponds uniquement par l'objet JSON demandé.",
          "",
          "---",
          "",
          loadWritingRules(),
        ].join("\n"),
        // Les règles sont identiques d'un souvenir à l'autre : mises en cache,
        // elles ne sont facturées plein tarif qu'au premier appel de la série.
        cache_control: { type: "ephemeral" },
      },
    ];
  }

  /**
   * Une demande au modèle, contrainte par un schéma, rendue déjà analysée.
   *
   * Le prompt système est le même pour les deux appels, et mis en cache : le
   * relevé ne repaie que son propre message.
   */
  private async demander<T>(
    step: "recit" | "releve",
    schema: unknown,
    prompt: string,
    effort: RedactionEffort,
    maxTokens: number,
  ): Promise<T> {
    // **Diffusée, pas demandée d'un coup.** Le plafond doit laisser la place à
    // la réflexion *et* au texte (voir `RECIT_MAX_TOKENS`), et un plafond large
    // sans diffusion expire sur le délai HTTP du SDK avant la fin de la
    // réponse. `finalMessage()` rend le message complet : rien à recoller ici.
    const stream = this.client.messages.stream({
      max_tokens: maxTokens,
      model: this.model,
      thinking: { type: "adaptive" },
      output_config: { effort, format: { type: "json_schema", schema } },
      system: this.buildSystemPrompt(),
      messages: [{ role: "user", content: prompt }],
    } as never);
    const response = await stream.finalMessage();

    // **Compté avant d'être jugé** : un appel qui a réfléchi jusqu'au plafond
    // est facturé comme les autres, et c'est précisément celui dont on veut
    // lire le compte. Mettre ça après les gardes ci-dessous, c'est ne plus
    // mesurer que les appels qui réussissent.
    logModelUsage(this.logger, step, this.model, maxTokens, response.usage);

    // À vérifier avant de lire `content` : un refus renvoie un 200 avec un
    // tableau vide, et `content[0]` planterait sur un souvenir parfaitement
    // anodin mais mal classé.
    if (response.stop_reason === "refusal") {
      throw new Error(
        "Le modèle a refusé de rédiger ce souvenir. Le texte brut reste disponible : " +
          "corrige-le à la main dans l'app, ou relance la rédaction.",
      );
    }

    if (response.stop_reason === "max_tokens") {
      // ⚠️ **Ne pas accuser la longueur du souvenir.** C'est ce que disait ce
      // message, et c'était faux : le 17/11/2026, un souvenir de 1 944
      // caractères butait ici pendant qu'un de 4 273 passait. Ce qui déborde,
      // c'est le plafond partagé avec la réflexion — pas le récit du voyageur,
      // qui n'y peut rien et qu'on envoyait raccourcir pour rien.
      throw new Error(
        "La rédaction s'est arrêtée avant la fin : le modèle a atteint son plafond de " +
          "jetons. Ton vocal et sa transcription sont intacts — relance la rédaction.",
      );
    }

    const text = response.content.find((block) => block.type === "text")?.text;
    if (!text) {
      throw new Error("Le modèle n'a produit aucun texte exploitable.");
    }

    return JSON.parse(text) as T;
  }

  /**
   * Le second appel, seul : il n'écrit rien, il lit le texte et en tire des
   * listes. Un effort bas suffit, et un plafond bien plus court.
   *
   * Public pour le banc des dates (`scripts/dates-eval.ts`) : juger « le
   * lendemain » n'a pas à payer la rédaction du texte.
   */
  async relever(input: RedactionInput, texte: string): Promise<RelevePart> {
    const releve = await this.demander<RelevePart>(
      "releve",
      RELEVE_SCHEMA,
      buildRelevePrompt(input, texte),
      RELEVE_EFFORT,
      RELEVE_MAX_TOKENS,
    );
    return {
      ...releve,
      // Relus contre la fenêtre du voyage, comme le jour d'un moment : un
      // « hier » mal posé rangerait l'étape hors du carnet (``parseLivedDays``).
      ...parseLivedDays(releve, {
        startDate: input.memo.startDate ?? null,
        endDate: input.memo.endDate ?? null,
      }),
    };
  }

  /**
   * Le premier appel, seul. Public pour le banc des étapes
   * (`scripts/etapes-eval.ts`) : juger `completesStep` n'a pas à payer le relevé.
   */
  async raconter(input: RedactionInput): Promise<RecitPart> {
    return this.demander<RecitPart>(
      "recit",
      RECIT_SCHEMA,
      buildRedactionPrompt(input),
      this.effort,
      RECIT_MAX_TOKENS,
    );
  }

  async redact(input: RedactionInput): Promise<RedactionResult> {
    const recit = await this.raconter(input);

    const releve = await this.relever(input, recit.text);

    const parsed: Omit<RedactionResult, "model"> = {
      ...recit,
      insights: releve.insights,
      temperatureC: releve.temperatureC,
      livedFrom: releve.livedFrom,
      livedTo: releve.livedTo,
      // La fiche entière se recoud **ici** : le modèle n'a rendu que le neuf.
      coherenceSheet: mergeCoherenceSheet(input.coherenceSheet, releve.coherenceAdditions),
    };
    return {
      ...parsed,
      ...withinFunFactLimit(parsed),
      quiz: withinQuizLimits(parsed.quiz),
      doubts: parseDoubts(parsed.doubts),
      // Relus contre la transcription, et contre ce que le carnet sait déjà :
      // MEMO ne demande pas comment s'écrit un prénom qu'il a lui-même inventé,
      // ni un qui est réglé depuis dix étapes.
      namesToConfirm: parseNamesToConfirm(
        parsed.namesToConfirm,
        input.entry.transcript,
        input.coherenceSheet.people.map((person) => person.canonicalName),
      ),
      // Relus **contre la transcription** : une part que personne n'a dite
      // découperait le souvenir sur des mots inventés. Et contre la fenêtre
      // du voyage : un jour hors d'elle redevient `null` plutôt que de ranger
      // un souvenir ailleurs qu'au voyage.
      moments: parseMoments(parsed.moments, input.entry.transcript, {
        startDate: input.memo.startDate ?? null,
        endDate: input.memo.endDate ?? null,
      }),
      model: this.model,
    };
  }
}

/**
 * Rédaction déterministe, sans réseau ni clé — tests, smoke et boucle de
 * travail sur la mise en page.
 *
 * Elle nettoie ce qu'un vrai passage nettoierait (hésitations, tics) sans rien
 * inventer : le texte produit reste reconnaissable, ce qui rend les tests de
 * bout en bout lisibles.
 */
export class FakeRedactor implements Redactor {
  private static readonly ORAL_TICS =
    /\b(euh+|ben|bah|du coup|en fait|genre|voilà quoi|tu vois|quoi)\b[,.]?\s*/gi;

  async redact(input: RedactionInput): Promise<RedactionResult> {
    const cleaned = input.entry.transcript
      .replace(FakeRedactor.ORAL_TICS, "")
      .replace(/\s{2,}/g, " ")
      .trim();

    const body = cleaned.length > 0 ? cleaned : "Souvenir sans récit exploitable.";
    const capitalized = body.charAt(0).toUpperCase() + body.slice(1);

    const firstSentence = capitalized.split(/(?<=[.!?…])\s+/)[0] ?? capitalized;

    // Les précisions de la conversation arrivent **dans** le texte, pour que
    // le test de bout en bout les voie atteindre le carnet.
    const precisions = (input.entry.precisions ?? []).map((precision) => precision.text.trim());
    const withPrecisions = [capitalized, ...precisions].filter(Boolean).join(" ");

    return {
      understanding: { heart: firstSentence, tone: "", readings: [] },
      // Le faux rédacteur ne juge pas ce qui tient ensemble : chaque souvenir
      // fait son étape, comme avant le 28/10/2026. Les tests qui veulent un
      // groupement posent la colonne eux-mêmes.
      completesStep: 0,
      // Le faux rédacteur n'entend qu'un moment : les tests qui veulent un
      // découpage posent la proposition eux-mêmes.
      moments: [],
      // Il ne doute d'aucun nom non plus : les tests qui veulent la question
      // posent `namesToConfirm` eux-mêmes.
      namesToConfirm: [],
      title: firstSentence.slice(0, 60).replace(/[.!?…]+$/, ""),
      text: withPrecisions.slice(0, 420),
      // Le faux rédacteur ne lit pas le temps dans le vocal : il n'en met pas.
      weatherKey: null,
      // Le faux rédacteur ne relève pas de température : les tests qui en
      // veulent une la posent eux-mêmes, et l'étape ira la chercher ailleurs.
      temperatureC: null,
      // Le simulé ne relève pas de date : il ne lit pas, il nettoie. Les
      // tests qui ont besoin d'un jour vécu l'écrivent eux-mêmes.
      livedFrom: null,
      livedTo: null,
      funFact: null,
      funFactTitle: null,
      // Ni fait du lieu ni mémoire du carnet : le faux rédacteur ne pose pas de quiz.
      quiz: null,
      // La fiche est propagée telle quelle : le faux rédacteur ne prétend pas
      // tenir une cohérence, mais il ne la détruit pas non plus.
      coherenceSheet: input.coherenceSheet,
      insights: FakeRedactor.insightsFrom(input.entry),
      doubts: [],
      model: "fake-redactor",
    };
  }

  /**
   * Un relevé **sans modèle**, tiré de ce que l'app a déclaré : le lieu du
   * souvenir. « Trastevere, Rome » donne la ville Rome ; les kilomètres, les
   * rencontres et les transports restent vides, parce que rien ne les lit.
   *
   * C'est ce qui fait vivre les statistiques en développement — le profil
   * voit une ville apparaître à chaque souvenir — sans prétendre à ce que
   * seule la vraie rédaction sait relever.
   */
  static insightsFrom(entry: { placeLabel: string | null }): EntryInsights {
    const parts = (entry.placeLabel ?? "")
      .split(",")
      .map((part) => part.trim())
      .filter(Boolean);
    const city = parts.length > 1 ? (parts[parts.length - 1] ?? null) : null;

    return {
      ...EMPTY_INSIGHTS,
      cities: city ? [city] : [],
      currentPlace: city,
    };
  }
}

/**
 * Qui rédige : Claude dès qu'il a **sa** clé, comme MEMO (`createResponder`).
 *
 * `env.live` ne dépend que de la clé OpenAI, celle de la transcription. S'y
 * fier ici remettait la rédaction en simulé — tics retirés, coupe à la
 * longueur, rien de compris — le jour où cette clé manque, avec une clé
 * Anthropic valide, et sans que rien ne le dise : c'est le piège de
 * `docs/modeles-ia.md` § 5, corrigé pour la conversation le 24/09/2026.
 * Seul `PIPELINE_MODE=fake` coupe Claude.
 */
export function createRedactor(env: Env, logger: Logger): Redactor {
  if (env.PIPELINE_MODE === "fake" || env.ANTHROPIC_API_KEY === "") return new FakeRedactor();
  return new AnthropicRedactor(
    new Anthropic({ apiKey: env.ANTHROPIC_API_KEY }),
    env.ANTHROPIC_REDACTION_MODEL,
    logger,
    env.ANTHROPIC_REDACTION_EFFORT,
  );
}
