import { Prisma } from "@prisma/client";
import type { AppContext } from "../context.js";
import {
  completedStepOf,
  EMPTY_COHERENCE_SHEET,
  firstUnwrittenName,
  parseInsights,
  type CoherenceSheet,
  type CompletableStep,
  type QuizHistory,
  type RedactedNeighbour,
  type RedactionInput,
  type RedactionPrecision,
} from "../services/redaction.js";

import { describeTripContext, parseTripContext } from "../services/tripContext.js";
import {
  askForPlace,
  askToConfirmName,
  askToSplit,
  confirmRedaction,
  firstNameOf,
  typedTextsOf,
} from "../services/conversationThread.js";
import { timeZoneOf } from "../services/dailyCredit.js";
import { knownDayOf, livedDaysOf } from "../services/livedDays.js";
import { calendarColumn } from "../services/localCalendar.js";
import { refreshTripFactsQuietly } from "../services/tripFacts.js";
import { fillMissingStepTemperaturesQuietly } from "../services/weatherLookup.js";

export interface RedactJob {
  entryId: string;
  /**
   * Une réécriture après un changement de cible (`jobs/rewriteTrip.ts`) : le
   * souvenir a déjà été validé, MEMO ne le repropose pas dans le fil.
   */
  rewrite?: boolean;
}

/**
 * **Le texte qui fait foi pour un souvenir** — celui que le carnet imprime,
 * celui que la fiche du fil montre, celui que MEMO relit.
 *
 * Trois états, dans cet ordre :
 *
 * 1. la **correction au clavier** (`editedText`), toujours devant : ce sont
 *    les mots de quelqu'un, et la mise en page les reprend au mot près ;
 * 2. ce que le voyageur a **choisi de garder** (`prefersTranscript`, Hugo,
 *    28/10/2026) : la transcription littérale plutôt que le texte rédigé ;
 * 3. sinon le texte rédigé, et la transcription brute en dernier recours —
 *    une rédaction échouée vaut mieux qu'un carnet vide.
 *
 * `prefersTranscript` est **obligatoire dans le type**, et c'est voulu : la
 * hiérarchie était recopiée à quatre endroits, et un champ qu'on oublie de
 * lire rendrait au carnet un texte que le voyageur n'a pas choisi. Le
 * compilateur réclame donc la colonne à chaque appelant.
 */
export function finalTextOf(entry: {
  editedText: string | null;
  redactedText: string | null;
  transcript: string | null;
  prefersTranscript: boolean;
}): string | null {
  if (entry.editedText !== null) return entry.editedText;
  if (entry.prefersTranscript && entry.transcript !== null) return entry.transcript;
  return entry.redactedText ?? entry.transcript;
}

/**
 * La fiche de cohérence stockée est du JSON libre côté base : elle est relue
 * ici de façon défensive. Une fiche corrompue par une ancienne version du
 * schéma ne doit pas bloquer la rédaction — on repart d'une fiche vide plutôt
 * que de faire échouer le souvenir.
 */
export function parseCoherenceSheet(value: unknown): CoherenceSheet {
  if (!value || typeof value !== "object") return EMPTY_COHERENCE_SHEET;
  const candidate = value as Partial<CoherenceSheet>;

  return {
    people: Array.isArray(candidate.people) ? candidate.people : [],
    places: Array.isArray(candidate.places) ? candidate.places : [],
    lexicon: Array.isArray(candidate.lexicon) ? candidate.lexicon : [],
    narration:
      candidate.narration && typeof candidate.narration === "object"
        ? candidate.narration
        : EMPTY_COHERENCE_SHEET.narration,
    figures: Array.isArray(candidate.figures) ? candidate.figures : [],
    voice: Array.isArray(candidate.voice)
      ? candidate.voice.filter((line): line is string => typeof line === "string")
      : [],
  };
}

/**
 * Ce que la rédaction lit d'une entrée : son carnet, avec de quoi savoir qui
 * raconte et avec qui, et l'étape du voyage à laquelle elle appartient.
 */
export const ENTRY_FOR_REDACTION = {
  memo: {
    include: {
      owner: { select: { firstName: true, lastName: true, timeZone: true } },
      members: {
        where: { status: "active" },
        select: { accountId: true, displayName: true, account: { select: { firstName: true, lastName: true } } },
      },
    },
  },
  step: true,
} satisfies Prisma.EntryInclude;

export type EntryForRedaction = Prisma.EntryGetPayload<{ include: typeof ENTRY_FOR_REDACTION }>;

/**
 * Au-delà, une rédaction annoncée « en attente » ou « en cours » n'a plus de
 * job derrière elle, et plus rien ne la fera avancer : **c'est une épave**.
 *
 * Elle ne vient pas d'un défaut de la rédaction, mais de la file : pg-boss
 * fait expirer un job que personne n'a dépilé, puis l'archive. L'entrée, elle,
 * reste à `pending` pour toujours. Trente et une s'y trouvaient le 04/11/2026,
 * la plus ancienne du 29 octobre, et **aucun chemin de l'app ne les
 * reprenait** : la relance n'acceptait que `ready` et `failed`, et répondait
 * 200 sans rien faire. On ne voyait donc ni erreur ni blocage — seulement des
 * carnets qui refusaient de se composer, parce que `jobs/structure.ts` attend
 * ces rédactions-là trois minutes avant de renoncer.
 *
 * Un quart d'heure, parce qu'une rédaction Opus à effort élevé prend une à
 * deux minutes et qu'un redémarrage de service peut la décaler. En deçà, on
 * relancerait un job bien vivant — et on paierait deux fois.
 *
 * Le repère est `updatedAt`, que n'importe quelle écriture sur l'entrée
 * rafraîchit : une épave touchée par ailleurs attend un quart d'heure de plus.
 * C'est sans conséquence, et ça évite une colonne de plus.
 */
export const REDACTION_STRANDED_AFTER_MS = 15 * 60 * 1000;

/** La date avant laquelle une rédaction en attente est une épave. */
export function strandedBefore(now: Date = new Date()): Date {
  return new Date(now.getTime() - REDACTION_STRANDED_AFTER_MS);
}

/**
 * Étape 2 : la transcription brute devient un texte de carnet.
 *
 * Le job est **sérialisé par carnet** de fait : il lit la fiche de cohérence,
 * rédige, puis la réécrit. Deux souvenirs enregistrés coup sur coup partent
 * donc l'un après l'autre dans la file — c'est voulu, la cohérence dépend de
 * l'ordre. C'est aussi pour ça que le job ne se contente pas de la
 * transcription : il reçoit les étapes déjà validées, qui portent la voix.
 */
export async function redactEntry(
  context: AppContext,
  { entryId, rewrite = false }: RedactJob,
): Promise<void> {
  const { prisma, redactor, logger } = context;

  const entry = await prisma.entry.findUnique({
    where: { id: entryId },
    include: ENTRY_FOR_REDACTION,
  });

  if (!entry) {
    logger.warn({ entryId }, "Entrée introuvable, job de rédaction ignoré");
    return;
  }

  // Une photo seule n'a rien à rédiger, et un texte déjà corrigé à la main ne
  // doit surtout pas être réécrit par-dessus.
  if (entry.kind === "photo" || !entry.transcript || entry.editedText) {
    await prisma.entry.update({
      where: { id: entryId },
      data: { redactionStatus: "ready", redactionError: null },
    });
    return;
  }

  await prisma.entry.update({
    where: { id: entryId },
    data: { redactionStatus: "processing", redactionError: null },
  });

  // **Le jour qu'on savait déjà** (T337-A) : la rédaction peut le corriger,
  // jamais l'effacer faute de l'avoir retrouvé dans le récit.
  const knownDay = knownDayOf(entry);

  const started = Date.now();
  try {
    // Trois lectures indépendantes, lancées ensemble : elles précédaient
    // l'appel au modèle l'une après l'autre (Hugo, 18/10/2026 — « la
    // retranscription des étapes est un peu trop longue »).
    const [earlier, precisionRows, narrator, typed, spokenAt] = await Promise.all([
      // Les voisines : uniquement celles qui ont un texte abouti. Une étape en
      // cours de transcription n'apprend rien sur la voix du voyageur.
      prisma.entry.findMany({
        where: {
          memoId: entry.memoId,
          kind: { not: "photo" },
          capturedAt: { lt: entry.capturedAt },
        },
        orderBy: { capturedAt: "asc" },
        include: { step: { select: { number: true, placeName: true, livedFromDay: true, livedToDay: true } } },
      }),
      // Les précisions données dans la conversation — « c'était avec Clara, le
      // mardi » — font partie du récit au même titre que la transcription. Le
      // job `converse` les rattache au souvenir en cours (`disposition:
      // context`) et relance cette rédaction pour qu'elles atteignent le texte.
      prisma.chatMessage.findMany({
        where: { entryId, author: "traveller", disposition: "context", text: { not: null } },
        orderBy: { seq: "asc" },
        select: { text: true, payload: true },
      }),
      narratorOf(context, entry),
      wasTyped(context, entry),
      spokenAtOf(context, entry, knownDay !== null),
    ]);

    const previous: RedactedNeighbour[] = earlier.flatMap((neighbour) => {
      const text = neighbour.editedText ?? neighbour.redactedText;
      if (!text) return [];
      const lived = livedDaysOf(neighbour);
      return [
        {
          capturedAt: neighbour.capturedAt,
          livedFrom: lived.from,
          livedTo: lived.to,
          placeLabel: neighbour.placeLabel,
          title: neighbour.suggestedTitle,
          text,
        },
      ];
    });

    const precisions: RedactionPrecision[] = precisionRows.flatMap((row) => {
      if (!row.text) return [];
      const rawTopic =
        row.payload && typeof row.payload === "object" && "topic" in row.payload
          ? (row.payload as { topic?: unknown }).topic
          : undefined;
      return [{ text: row.text, topic: typeof rawTopic === "string" && rawTopic ? rawTopic : null }];
    });

    const quizzes = quizHistoryOf(earlier, entry);
    const completable = completableStepsOf(earlier);
    const memo = entry.memo;
    const modelStarted = Date.now();
    const result = await redactor.redact({
      memo: {
        title: memo.title,
        subtitle: memo.subtitle,
        authors: memo.authors,
        theme: memo.theme,
        styleKey: memo.styleKey,
        tripContext: describeTripContext(parseTripContext(memo.tripContext), narrator.firstName),
        startDate: memo.startDate,
        endDate: memo.endDate,
        destination: [...new Set([memo.destinationCity, memo.destinationName].filter(Boolean))].join(", ") || null,
        narrationPace: memo.narrationPace,
        // La cible du moment : un changement en cours de voyage vaut pour les
        // étapes suivantes, et pour celles qu'on réécrit (`rewriteTrip.ts`).
        targetPageCount: memo.targetPageCount,
        photoTextRatio: memo.photoTextRatio,
        // La manière d'être rédigé et les indications du voyageur (T292).
        // Changer l'une des deux reprend tout le carnet (`rewriteTrip.ts`) :
        // les étapes déjà écrites repassent ici avec la nouvelle manière.
        redactionManner: memo.redactionManner,
        redactionNotes: memo.redactionNotes,
      },
      narrator,
      entry: {
        transcript: entry.transcript,
        typed,
        capturedAt: entry.capturedAt,
        spokenAt,
        timeZone: timeZoneOf({ timeZone: memo.owner?.timeZone ?? null }),
        knownDay,
        placeLabel: entry.placeLabel,
        precisions,
        step: entry.step
          ? {
              number: entry.step.number,
              placeName: entry.step.placeName,
              // Les jours **racontés** par l'étape, pas ceux de ses envois
              // (T308) : c'est à partir d'eux que « le lendemain » se pose.
              livedFrom: entry.step.livedFromDay,
              livedTo: entry.step.livedToDay,
            }
          : null,
      },
      coherenceSheet: parseCoherenceSheet(memo.coherenceSheet),
      previous,
      completable,
      // Tout le carnet, pas seulement les trois dernières étapes : un encart
      // ne se répète pas à dix étapes d'écart non plus.
      earlier: {
        titles: earlier.flatMap((neighbour) => (neighbour.suggestedTitle ? [neighbour.suggestedTitle] : [])),
        funFacts: earlier.flatMap((neighbour) => (neighbour.funFact ? [neighbour.funFact] : [])),
      },
      quizzes,
    });
    const livedFrom = result.livedFrom ?? knownDay;

    // **L'étape que ce récit complète** (T337-D2), relue contre son jour — celui
    // que le voyageur a fixé à la main d'abord.
    const completed = completedStepOf(
      result.completesStep,
      completable,
      livedDaysOf({
        ...entry,
        livedFromDay: livedFrom ? calendarColumn(livedFrom) : null,
        livedToDay: result.livedTo ? calendarColumn(result.livedTo) : null,
      }),
    );
    // Un seul quiz par étape : la règle ne dépend pas de l'écrivain.
    const quiz = quizzes.thisStepHasOne || completed?.hasQuiz ? null : result.quiz;

    // La fiche et le texte sont écrits ensemble : une fiche mise à jour pour
    // un texte qui n'a pas été enregistré ferait dériver toutes les étapes
    // suivantes.
    await prisma.$transaction([
      prisma.entry.update({
        where: { id: entryId },
        data: {
          redactedText: result.text,
          suggestedTitle: result.title,
          // **Ce récit complète une étape déjà racontée**, la dernière ou une
          // plus ancienne : il la rejoint au lieu d'en ouvrir une. Le
          // découpage se refait tout seul derrière (`refreshTripFacts`).
          completesEntryId: completed?.entryId ?? null,
          // L'ancienne façon de le dire, que la nouvelle remplace.
          continuesPreviousStep: false,
          // **Les moments entendus dans ce seul récit**, s'il y en a
          // plusieurs (28/10/2026). Une proposition, rien de plus : c'est
          // MEMO qui la pose, et le voyageur qui tranche.
          splitSuggestion:
            result.moments.length > 0
              ? (result.moments as unknown as Prisma.InputJsonArray)
              : Prisma.DbNull,
          weatherKey: result.weatherKey,
          // La température **dite** (T263). Nulle le plus souvent : l'étape
          // ira alors la chercher (`services/weatherLookup.ts`), et celle-ci
          // l'emportera toujours sur celle-là.
          temperatureC: result.temperatureC,
          // **Le jour que le récit raconte** (T308), quand il le dit — et le
          // dernier d'une période. Nuls le plus souvent : l'étape n'affiche
          // alors aucune date, au lieu du jour de l'enregistrement.
          // `refreshTripFacts` les remonte ensuite sur l'étape.
          //
          // Rien à écrire ne veut pas dire effacer ici : voir juste après.
          ...(livedFrom
            ? {
                livedFromDay: calendarColumn(livedFrom),
                livedToDay: result.livedTo ? calendarColumn(result.livedTo) : null,
              }
            : {}),
          funFact: result.funFact,
          funFactTitle: result.funFactTitle,
          // Écrit même quand le réglage Quiz est coupé, comme le fun fact :
          // c'est la composition qui l'écarte (`structure.ts`).
          quizQuestion: quiz?.question ?? null,
          quizAnswers: quiz ? quiz.choices : Prisma.DbNull,
          quizAnswerIndex: quiz?.answerIndex ?? null,
          // Le relevé part avec le texte : c'est lui que le profil additionne,
          // et c'est à cet instant que les statistiques bougent.
          insights: parseInsights(result.insights) as unknown as Prisma.InputJsonObject,
          redactionStatus: "ready",
          redactionModel: result.model,
          redactedAt: new Date(),
          redactionError: null,
        },
      }),
      // Le récit ne dit plus de jour : on oublie celui d'une lecture passée.
      // ⚠️ **Seulement si le souvenir n'a pas été redaté entre-temps** : pour
      // un vocal, `converse` tourne à côté et peut venir d'y poser la journée
      // que le voyageur a accepté de raconter.
      ...(livedFrom
        ? []
        : [
            prisma.entry.updateMany({
              where: { id: entryId, capturedAt: entry.capturedAt },
              data: { livedFromDay: null, livedToDay: null },
            }),
          ]),
      prisma.memo.update({
        where: { id: entry.memoId },
        data: { coherenceSheet: result.coherenceSheet as unknown as Prisma.InputJsonObject },
      }),
    ]);

    logger.info(
      {
        entryId,
        model: result.model,
        characters: result.text.length,
        modelMs: Date.now() - modelStarted,
        totalMs: Date.now() - started,
      },
      "Souvenir rédigé",
    );
    // **Le découpage se demande avant le texte** (28/10/2026) : si l'on
    // sépare, les textes changent entièrement, et garder d'abord ne servirait
    // à rien. Sinon le texte est gardé d'office, et MEMO enchaîne sur ses
    // photos (`confirmRedaction`, 03/11/2026) : c'est la bulle que le
    // voyageur attend, sans la question qu'il devait cocher.
    //
    // ⚠️ **Les étapes se recalculent d'abord** (T267, 23/11/2026). Elles
    // tournaient après les bulles depuis T227 — « une transaction verrouillée
    // qui la retardait sans rien lui apporter ». Elles lui apportent désormais
    // quelque chose : le **lieu de l'étape**, que la question du lieu doit
    // connaître pour savoir s'il faut la poser. Avant le recalcul, un souvenir
    // tout neuf n'a pas encore d'étape, et l'on demanderait un lieu que le
    // texte qu'on vient d'écrire est peut-être en train de donner.
    await refreshTripFactsQuietly(context, entry.memoId);
    if (!rewrite) {
      // Le découpage d'abord : s'il a lieu, les textes changent entièrement,
      // et l'orthographe d'un prénom se redemandera sur la part qui le porte.
      const split = await askToSplit(prisma, entryId, result.moments);
      // Puis le nom propre dont l'écrivain doute (T282). Les doutes
      // ordinaires, eux, ne passent plus dans la bulle (Hugo, 16/11/2026) :
      // ils restent dans `doubts`, qui dit pourquoi un passage n'est pas dans
      // le texte, et se lisent dans « Mot pour mot ». Un prénom est à part :
      // ce n'est pas un passage écarté, c'est un mot imprimé soixante fois,
      // et faux.
      //
      // Puis le lieu, quand personne ne peut nommer la journée (T267). Il
      // vient **dans la chaîne**, et non après la bulle qui garde le texte :
      // elle valide le souvenir, et un souvenir validé n'accepte plus de
      // précision — la réponse du voyageur n'atteindrait alors rien.
      const asked =
        split ||
        (await askToConfirmName(prisma, entryId, result.namesToConfirm)) ||
        (await askForPlace(prisma, entryId));
      if (!asked) await confirmRedaction(prisma, entryId);
    }
    // **Après** le recalcul des étapes, et hors de sa transaction (T263) :
    // c'est lui qui vient de leur donner leur lieu et leurs dates, et un
    // appel réseau de huit secondes ferait expirer sa transaction de vingt.
    // Ici on est dans un travail de fond : personne n'attend.
    await fillMissingStepTemperaturesQuietly(context, entry.memoId);
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : String(cause);
    await prisma.entry.update({
      where: { id: entryId },
      data: { redactionStatus: "failed", redactionError: message },
    });
    // Sans relevé, le souvenir compte quand même (T227).
    await refreshTripFactsQuietly(context, entry.memoId);
    // La fiche garde le texte brut, et il part dans le carnet comme un
    // autre : il se garde donc d'office lui aussi (`finalTextOf` retombe sur
    // la transcription). La fiche dit à côté que la mise en forme manque —
    // voir `transcriptPhaseOf`, phase `unwritten`.
    if (!rewrite) await confirmRedaction(prisma, entryId).catch(() => false);
    throw cause;
  }
}

/**
 * **Les étapes que ce récit peut compléter** (T337-D2) : celles qui ont déjà un
 * récit, dans l'ordre du voyage.
 *
 * L'ancre est le premier récit de l'étape que le voyageur n'y a pas déplacé
 * lui-même : un récit déplacé peut repartir, et il emmènerait ceux qui le
 * complètent. Une étape qui n'a que des récits déplacés n'est pas proposée.
 */
export function completableStepsOf(
  earlier: {
    id: string;
    stepId: string | null;
    pinnedStepId: string | null;
    suggestedTitle: string | null;
    quizQuestion: string | null;
    step: { number: number; placeName: string | null; livedFromDay: Date | null; livedToDay: Date | null } | null;
  }[],
): CompletableStep[] {
  const latest = earlier.at(-1)?.stepId;
  const steps = new Map<string, CompletableStep>();
  for (const { stepId, step, ...story } of earlier) {
    if (!stepId || !step || story.pinnedStepId || steps.has(stepId)) continue;
    steps.set(stepId, {
      number: step.number,
      placeName: step.placeName,
      title: story.suggestedTitle,
      livedFrom: step.livedFromDay,
      livedTo: step.livedToDay,
      entryId: story.id,
      hasQuiz: earlier.some((row) => row.stepId === stepId && row.quizQuestion),
      isLatest: stepId === latest,
    });
  }
  return [...steps.values()].sort((a, b) => a.number - b.number);
}

/**
 * Où en est le carnet de ses quiz, vu du souvenir à rédiger : les questions
 * déjà posées, et combien d'étapes le séparent du dernier quiz — environ un
 * toutes les trois étapes (Hugo, 15/10/2026).
 *
 * Une étape se reconnaît à son `stepId` ; un souvenir hors étape compte pour
 * une étape à lui seul. Seuls comptent les souvenirs enregistrés avant
 * celui-ci : une rédaction relancée ne se compte pas elle-même.
 */
export function quizHistoryOf(
  earlier: { id: string; stepId: string | null; quizQuestion: string | null }[],
  entry: { id: string; stepId: string | null },
): QuizHistory {
  const stepOf = (row: { id: string; stepId: string | null }) => row.stepId ?? row.id;
  const steps = [...new Set([...earlier.map(stepOf), stepOf(entry)])];
  const withQuiz = earlier.filter((row) => row.quizQuestion);
  const last = withQuiz[withQuiz.length - 1];
  const current = stepOf(entry);
  return {
    asked: withQuiz.map((row) => row.quizQuestion as string),
    stepsSinceLast: last ? steps.indexOf(current) - steps.indexOf(stepOf(last)) : null,
    thisStepHasOne: withQuiz.some((row) => stepOf(row) === current),
  };
}

/**
 * **Ce récit a-t-il été tapé ?** (T334)
 *
 * `kind: "text"` ne suffit pas : les parts d'un vocal découpé sont du texte
 * elles aussi (`entrySplit.ts`), et une machine les a bel et bien entendues.
 * Pour un souvenir séparé, on regarde donc si ses mots se retrouvent dans ce
 * que les voyageurs ont tapé. Au moindre doute, c'est une transcription : la
 * règle d'avant.
 */
async function wasTyped(context: AppContext, entry: EntryForRedaction): Promise<boolean> {
  if (entry.kind !== "text" || !entry.transcript) return false;
  if (!entry.separatedByTraveller) return true;
  return firstUnwrittenName([entry.transcript], await typedTextsOf(context.prisma, entry.memoId)) === null;
}

/**
 * **Quand le voyageur a parlé**, si `capturedAt` ne le dit plus (T337-A).
 *
 * Un souvenir posé sur la journée qu'il raconte a perdu sa date d'envoi, et
 * l'écrivain compte « hier » depuis elle. On la reprend sur la bulle du
 * voyageur ; une part découpée n'en a pas, et sa création — l'instant où l'on
 * a dit oui au découpage — en est la plus proche.
 */
async function spokenAtOf(
  context: AppContext,
  entry: EntryForRedaction,
  isPlaced: boolean,
): Promise<Date> {
  if (!isPlaced && !entry.separatedByTraveller) return entry.capturedAt;
  const message = await context.prisma.chatMessage.findFirst({
    where: { entryId: entry.id, author: "traveller" },
    orderBy: { seq: "asc" },
    select: { postedAt: true },
  });
  return message?.postedAt ?? entry.createdAt;
}

/**
 * Qui raconte : le compte qui a envoyé le vocal — la bulle du voyageur qui
 * porte ce souvenir —, à défaut le propriétaire du carnet. Les autres membres
 * du carnet sont ses compagnons, sous le nom qu'ils y portent.
 */
export async function narratorOf(
  context: AppContext,
  entry: EntryForRedaction,
): Promise<NonNullable<RedactionInput["narrator"]>> {
  const { memo } = entry;
  const message = await context.prisma.chatMessage.findFirst({
    where: { entryId: entry.id, author: "traveller", accountId: { not: null } },
    orderBy: { seq: "asc" },
    select: { accountId: true, account: { select: { firstName: true, lastName: true } } },
  });
  const narratorAccountId = message?.accountId ?? memo.ownerAccountId;
  const firstName = message?.account ? firstNameOf(message.account) : firstNameOf(memo.owner);

  const others = [
    narratorAccountId === memo.ownerAccountId ? null : firstNameOf(memo.owner),
    ...memo.members
      .filter((member) => member.accountId !== narratorAccountId)
      .map((member) => member.displayName?.trim() || firstNameOf(member.account)),
  ];
  const companions = [...new Set(others)].filter(
    (name): name is string => Boolean(name) && name !== firstName,
  );
  return { firstName, companions };
}
