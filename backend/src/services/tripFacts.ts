import type { MemoStep, Prisma, PrismaClient, TripTransport } from "@prisma/client";
import type { AppContext } from "../context.js";
import { promptAfterStep } from "./conversationCopy.js";
import { timeZoneOf } from "./dailyCredit.js";
import { livedDaysOf, rangedDaysOf, toldDaysOf } from "./livedDays.js";
import { calendarColumn, DEFAULT_TIME_ZONE, localDate } from "./localCalendar.js";
import { parseInsights, type EntryInsights, type TransportKind } from "./redaction.js";

/**
 * **Les étapes et les chiffres d'un vrai voyage** (T227, Hugo 06/10/2026 —
 * « crée les routes nécessaires pour que les étapes, le nombre de souvenirs et
 * les chiffres du dos de couverture soient écrits et enregistrés pour chaque
 * voyage »).
 *
 * Jusque-là, seul le jeu d'essai écrivait `memo_steps`, la destination et les
 * compteurs du voyage (`memoryCount`, `photoCount`, `dayCount`,
 * `distanceKilometres`) : un vrai voyage montrait un accueil sans étape, un
 * dos de couverture sans chiffre et « 0 souvenir ». Pas de nouvelle route :
 * les champs que l'app lit déjà **se remplissent**, recalculés ici à chaque
 * souvenir traité — rédaction finie (c'est elle qui relève le lieu, le pays,
 * les kilomètres, les transports : `Entry.insights`), photo reçue, souvenir
 * supprimé, dates du voyage changées, et juste avant chaque composition.
 *
 * **Tout se recalcule depuis les souvenirs**, jamais par incrément : une
 * suppression, une rédaction relancée ou deux souvenirs traités ensemble
 * donnent le même résultat qu'un calcul à froid. Sous verrou par voyage, pour
 * que deux recalculs simultanés ne numérotent pas les étapes chacun de son
 * côté.
 *
 * **Rien n'est écrit qui n'a pas changé** : l'empreinte du carnet
 * (`bookFingerprint.ts`) lit la date de modification des souvenirs et des
 * étapes, et un recalcul à vide relancerait une composition pour rien.
 */

const DAY_MS = 86_400_000;

/**
 * Les transports que la rédaction relève, ramenés aux sept que porte une
 * étape (`TripTransport`, et l'icône de l'app). Le métro roule sur des rails,
 * le taxi et la moto sur la route, la trottinette se range avec le vélo.
 */
export const STEP_TRANSPORT: Record<TransportKind, TripTransport> = {
  plane: "plane",
  train: "train",
  bus: "bus",
  car: "car",
  boat: "boat",
  bike: "bike",
  walk: "walk",
  scooter: "bike",
  motorbike: "car",
  metro: "train",
  taxi: "car",
};

/** « Rome », « rome » et « Róme » sont le même lieu. */
function placeKey(place: string): string {
  return place
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .trim()
    .toLowerCase();
}

interface FactEntry {
  id: string;
  kind: "audio" | "text" | "photo";
  capturedAt: Date;
  createdAt: Date;
  stepId: string | null;
  insights: EntryInsights;
  cdnUrl: string | null;
  /**
   * **Ce récit prolonge le précédent** : les deux ne font qu'une étape — ce
   * que la rédaction a compris (`continuesPreviousStep`), sauf si le voyageur
   * les a séparés depuis la carte (`separatedByTraveller`), qui passe devant.
   */
  continuesPrevious: boolean;

  /**
   * **Le récit dont celui-ci complète l'étape** (T337-D2), la dernière ou une
   * plus ancienne. Nul s'il ouvre la sienne, ou si le voyageur l'a séparé.
   */
  completesEntryId: string | null;

  /**
   * **L'étape où le voyageur a mis ce récit lui-même** (T270) — « Déplacer
   * dans une autre étape ». Nulle d'ordinaire ; renseignée, elle passe devant
   * tout le découpage, `continuesPrevious` compris.
   */
  pinnedStepId: string | null;

  /**
   * **Où une photo a été prise**, nom lisible, lu sur la photo elle-même et
   * géocodé sur le téléphone (T280). Nul pour un récit — un récit dit son lieu
   * en mots, et c'est la rédaction qui le relève.
   */
  capturedPlaceName: string | null;

  /**
   * **Le ou les jours que ce récit raconte**, quand il les dit (T308). Nuls
   * le plus souvent, et nuls pour une photo — une photo ne raconte rien.
   * `livedToDay` ne vaut que pour une période.
   */
  livedFromDay: Date | null;
  livedToDay: Date | null;

  /** **Le nom du lieu écrit à la main** sur ce souvenir (T288), ou `null`. */
  pinnedPlaceName: string | null;
}

/** Un groupe de souvenirs qui deviendra une étape. */
export interface StepGroup {
  place: string | null;
  entries: FactEntry[];
  /** L'étape existante qu'il reprend, s'il y en a une. */
  stepId: string | null;
  /** Une étape choisie par le voyageur (`stepId` envoyé avec le message). */
  pinned: boolean;
}

/** L'élément le plus fréquent — le premier vu, à égalité. */
function mostCommon<T>(values: T[], key: (value: T) => string): T | null {
  const counts = new Map<string, { value: T; count: number }>();
  for (const value of values) {
    const k = key(value);
    const known = counts.get(k);
    if (known) known.count += 1;
    else counts.set(k, { value, count: 1 });
  }
  let best: { value: T; count: number } | null = null;
  for (const candidate of counts.values()) {
    if (!best || candidate.count > best.count) best = candidate;
  }
  return best?.value ?? null;
}

/**
 * **Le lieu d'un souvenir**, et dans cet ordre : ce que la rédaction a relevé
 * dans les mots, puis ce que la photo sait d'elle-même.
 *
 * Les mots d'abord, toujours (T280, 20/11/2026) : la rédaction a lu le récit,
 * tandis qu'une photo ne connaît que l'endroit où l'obturateur a cliqué — le
 * quai de gare entre deux villes, l'avion. Mais avant elle, **une photo ne
 * disait rien du tout** : 88 souvenirs sur 108 d'un vrai carnet étaient muets,
 * et le lieu d'une étape ne tenait qu'à un seul récit.
 */
function placeOf(entry: FactEntry): string | null {
  return entry.insights.currentPlace?.trim() || entry.capturedPlaceName?.trim() || null;
}

/** Le lieu qu'un **récit** dit, en mots — sans ce que les photos savent. */
function storyPlaceOf(entry: FactEntry): string | null {
  return entry.insights.currentPlace?.trim() || null;
}

/**
 * Le nombre de jours du voyage, comme le dos de couverture le dit : du départ
 * jusqu'au retour — **jusqu'à aujourd'hui** s'il est en cours —, bornes
 * comprises. Sans date de départ (un voyage d'avant T238), les jours qui ont
 * au moins un souvenir. `null` pour un voyage qui n'a pas commencé.
 */
export function dayCountOf(
  memo: { startDate: Date | null; endDate: Date | null },
  days: Date[],
  now: Date,
): number | null {
  const utcDay = (date: Date) => Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());

  if (memo.startDate) {
    if (utcDay(memo.startDate) > utcDay(now)) return null;
    const end = memo.endDate && memo.endDate.getTime() < now.getTime() ? memo.endDate : now;
    return Math.max(1, Math.round((utcDay(end) - utcDay(memo.startDate)) / DAY_MS) + 1);
  }

  const distinct = new Set(days.map((date) => utcDay(date)));
  return distinct.size > 0 ? distinct.size : null;
}

/**
 * Ce qui rattache une photo à une étape, lu dans le fil.
 *
 * - `stepOf` : l'étape que le voyageur a choisie — il a ouvert le fil depuis
 *   la carte d'une étape, et l'app a envoyé son `stepId` avec les photos.
 * - `illustrates` : le récit que les photos illustrent — celui dont MEMO
 *   venait de demander les photos (`payload.forEntryId` du message de photos).
 */
export interface StepPins {
  stepOf: Map<string, string>;
  illustrates: Map<string, string>;
}

/**
 * Découpe les souvenirs en étapes : **un récit, une étape** (Hugo,
 * 12/10/2026 — « c'est enregistré, ton carnet compte une étape de plus »
 * doit se voir sur l'accueil du voyage) — **sauf quand un récit en prolonge
 * un autre** (Hugo, 28/10/2026 : « 1 message n'est pas toujours égal à
 * 1 étape »).
 *
 * C'est la règle du fil : la fiche « Retranscription étape N » porte le
 * numéro de son étape (T350), MEMO compose « la page de cette étape » à chaque récit validé,
 * et le dos de couverture compte ces étapes. Le découpage par lieu successif
 * d'avant (T227) rangeait deux récits du même lieu dans une seule carte :
 * le chat annonçait une étape de plus, l'accueil n'en montrait aucune.
 *
 * - Un **récit** — un vocal, un texte — ouvre sa propre étape, dans l'ordre
 *   où il a été vécu (`capturedAt`). Un `stepId` envoyé avec lui ne le range
 *   pas ailleurs : ce n'était, le plus souvent, que l'étape où le voyage en
 *   était.
 * - …**sauf s'il prolonge le précédent** (``FactEntry/continuesPrevious``) :
 *   il rejoint alors son étape au lieu d'en ouvrir une. C'est l'écrivain qui
 *   le dit, à la rédaction — lui seul lit les deux récits. « Et sinon, le
 *   soir, on est retournés au même bar » n'est pas une étape de plus.
 *   Le voyageur peut le défaire depuis la carte, et sa main l'emporte.
 *   Depuis T337-D2, il peut aussi en compléter une **plus ancienne**
 *   (``FactEntry/completesEntryId``) : « j'ai oublié de dire qu'à Kyoto… ».
 *   ⚠️ Un récit qui prolonge **le premier de la liste** ne prolonge rien : il
 *   ouvre l'étape, faute de précédent.
 * - Une **photo** rejoint l'étape choisie par le voyageur s'il y en a une,
 *   sinon le récit qu'elle illustre, sinon le dernier récit vécu avant elle
 *   (le premier, si elle les précède tous). Sans aucun récit, les photos
 *   font une seule étape, sans nom — c'est elle qui porte la croix de
 *   l'accueil (T235).
 */
export function groupIntoSteps(
  entries: FactEntry[],
  pins: StepPins = { stepOf: new Map(), illustrates: new Map() },
): StepGroup[] {
  const stories: StepGroup[] = [];
  const storyOf = new Map<string, StepGroup>();
  const photos: FactEntry[] = [];
  // Les récits que le voyageur a déplacés lui-même. Mis de côté au premier
  // passage : leur étape d'arrivée n'existe peut-être pas encore comme
  // groupe, et ils ne doivent surtout pas ouvrir la leur.
  const moved: FactEntry[] = [];
  // Ceux qui complètent une étape : elle a pu être rangée après eux.
  const completing: FactEntry[] = [];

  for (const entry of entries) {
    if (entry.kind === "photo") {
      photos.push(entry);
      continue;
    }
    if (entry.pinnedStepId) {
      moved.push(entry);
      continue;
    }
    if (entry.completesEntryId) {
      completing.push(entry);
      continue;
    }
    // Prolonger le précédent, c'est le rejoindre : son groupe grandit, et
    // aucune étape ne s'ouvre. Le lieu reste celui du récit qui a ouvert
    // l'étape — c'est lui qui la nomme.
    const previous = stories[stories.length - 1];
    if (entry.continuesPrevious && previous) {
      previous.entries.push(entry);
      storyOf.set(entry.id, previous);
      continue;
    }

    const group: StepGroup = { place: placeOf(entry), entries: [entry], stepId: null, pinned: false };
    stories.push(group);
    storyOf.set(entry.id, group);
  }

  // **Compléter une étape, c'est rejoindre le récit qui la porte** (T337-D2).
  // S'il n'est plus là — effacé, ou déplacé ailleurs à la main —, ceux qui le
  // complétaient restent ensemble : le premier rouvre l'étape, les autres le
  // rejoignent.
  while (completing.length > 0) {
    const next = Math.max(0, completing.findIndex((entry) => storyOf.has(entry.completesEntryId!)));
    const [entry] = completing.splice(next, 1);
    const anchor = entry!.completesEntryId!;
    let group = storyOf.get(anchor);
    if (group) {
      group.entries.push(entry!);
    } else {
      group = { place: placeOf(entry!), entries: [entry!], stepId: null, pinned: false };
      stories.push(group);
      storyOf.set(anchor, group);
    }
    storyOf.set(entry!.id, group);
  }

  // Une étape choisie qui n'a plus son récit (effacé) garde ses photos — et
  // elle accueille aussi les récits qu'on y a déplacés.
  const pinnedOnly = new Map<string, StepGroup>();

  // **Les récits déplacés à la main** (T270) : ils rejoignent le groupe de
  // leur étape d'arrivée, exactement comme une photo épinglée. Si plus aucun
  // récit ne porte cette étape, elle s'ouvre pour eux — sans quoi déplacer le
  // dernier récit d'une étape vers une étape de photos la ferait disparaître
  // sous les doigts.
  for (const entry of moved) {
    const pin = entry.pinnedStepId!;
    const story = stories.find((group) => group.entries[0]?.stepId === pin);
    if (story) {
      story.entries.push(entry);
      storyOf.set(entry.id, story);
      continue;
    }
    const group = pinnedOnly.get(pin) ?? { place: null, entries: [], stepId: pin, pinned: true };
    group.entries.push(entry);
    // Le lieu du groupe est celui du premier récit qui l'ouvre : une étape
    // faite de photos n'en avait pas, celui qui arrive le lui donne.
    group.place ??= placeOf(entry);
    pinnedOnly.set(pin, group);
    storyOf.set(entry.id, group);
  }
  const loose: FactEntry[] = [];

  for (const photo of photos) {
    const pin = pins.stepOf.get(photo.id);
    if (pin) {
      const story = stories.find((group) => group.entries[0]?.stepId === pin);
      if (story) {
        story.entries.push(photo);
      } else {
        const group = pinnedOnly.get(pin) ?? { place: null, entries: [], stepId: pin, pinned: true };
        group.entries.push(photo);
        pinnedOnly.set(pin, group);
      }
      continue;
    }

    const illustrated = pins.illustrates.get(photo.id);
    const target = (illustrated ? storyOf.get(illustrated) : undefined) ?? stepCovering(stories, photo);
    if (target) target.entries.push(photo);
    else loose.push(photo);
  }

  const groups = [...stories, ...pinnedOnly.values()];
  if (loose.length > 0) groups.push({ place: null, entries: loose, stepId: null, pinned: false });
  return groups;
}

/**
 * **L'étape du jour où la photo a été prise** (Hugo, 04/11/2026 : « on prend
 * en compte la date de la photo, càd le moment où elle a été prise »).
 *
 * Celle dont les dates **couvrent** ce jour-là ; plusieurs se chevauchant, la
 * plus courte gagne — c'est la plus précise. Aucune ne le couvre : la plus
 * proche, d'un côté ou de l'autre.
 *
 * ⚠️ Elle remplace « le dernier récit raconté **avant** la photo ». Une photo
 * choisie dans la photothèque porte sa date EXIF, celle du jour où on l'a
 * prise : comparée à la date d'**enregistrement** des récits, elle partait
 * systématiquement dans une étape d'avant, et celle qu'on illustrait restait
 * sans vignette (04/11/2026). Une photo prise à l'appareil ne bouge pas : sa
 * date est celle du moment, et elle tombe dans l'étape du moment.
 */
function stepCovering(stories: StepGroup[], photo: FactEntry): StepGroup | undefined {
  if (stories.length === 0) return undefined;
  const taken = photo.capturedAt.getTime();
  // Les dates d'une étape sont celles de **ses récits** (08/11/2026). Les
  // photos déjà rangées n'en font pas partie : sinon une photo élargissait
  // l'étape où elle venait de tomber, et la suivante s'y collait — le
  // rangement dépendait de l'ordre de traitement, pas du jour de la prise.
  // Un groupe sans récit (des photos seules) garde ses propres dates.
  const span = (group: StepGroup) => {
    const stories = group.entries.filter((entry) => entry.kind !== "photo");

    // **Et quand les récits disent ce qu'ils racontent, c'est ça** (T308).
    //
    // Une photo porte le jour où l'obturateur a cliqué ; un récit, le jour où
    // on l'a envoyé. Une journée racontée deux jours plus tard n'attirait donc
    // aucune de ses photos : la plus proche des étapes était celle qu'on
    // enregistrait ce jour-là. Les jours **racontés** mettent les deux sur la
    // même échelle. La tranche va jusqu'à la fin du dernier jour, sinon une
    // photo de l'après-midi tomberait hors d'une journée qui commence et
    // finit à minuit.
    const lived = stories.flatMap((entry) =>
      entry.livedFromDay
        ? [entry.livedFromDay.getTime(), (entry.livedToDay ?? entry.livedFromDay).getTime() + DAY_MS - 1]
        : [],
    );
    if (lived.length > 0) return { from: Math.min(...lived), to: Math.max(...lived) };

    const times = (stories.length > 0 ? stories : group.entries).map((entry) => entry.capturedAt.getTime());
    return { from: Math.min(...times), to: Math.max(...times) };
  };

  // Ce que la photo sait d'elle-même, quand elle le sait (T280).
  const here = photo.capturedPlaceName?.trim() ? placeKey(photo.capturedPlaceName.trim()) : null;

  let covering: { group: StepGroup; width: number } | null = null;
  let nearest: { group: StepGroup; distance: number } | null = null;
  let nearestHere: { group: StepGroup; distance: number } | null = null;

  for (const group of stories) {
    const { from, to } = span(group);
    if (taken >= from && taken <= to) {
      const width = to - from;
      // La plus courte l'emporte : une étape d'un jour est plus précise
      // qu'une étape d'une semaine qui la contient.
      if (!covering || width < covering.width) covering = { group, width };
      continue;
    }
    const distance = taken < from ? from - taken : taken - to;
    // Strictement plus proche : à égalité, la première reste — l'ordre du
    // voyage départage, comme avant.
    if (!nearest || distance < nearest.distance) nearest = { group, distance };
    // Et, parmi celles qui portent **le lieu de la photo**, la plus proche
    // aussi : c'est elle qui l'emporte quand aucune ne couvre la date.
    if (here && group.place && placeKey(group.place) === here) {
      if (!nearestHere || distance < nearestHere.distance) nearestHere = { group, distance };
    }
  }

  // **La date d'abord, le lieu en secours** (T280, 20/11/2026).
  //
  // Quand une étape couvre le jour de la prise, elle gagne même si la photo
  // dit une autre ville : une excursion à la journée est photographiée
  // ailleurs que là où le récit se passe, et déménager ces photos éparpillerait
  // la journée.
  //
  // Mais quand **aucune** ne couvre ce jour-là, l'ancienne règle prenait la
  // plus proche « d'un côté ou de l'autre » — un pur pari sur les dates. C'est
  // de là que venait « Shanghai alors qu'on est à Tokyo » : étape Shanghai le
  // 24, étape Tokyo le 26, une photo du 25 à égalité des deux, et la première
  // restait. La photo sait maintenant qu'elle est à Tokyo, et c'est une
  // meilleure raison qu'un jour d'écart.
  return covering?.group ?? nearestHere?.group ?? nearest?.group;
}

/**
 * Recalcule les étapes et les chiffres d'un voyage depuis ses souvenirs.
 * Sûr à rappeler : un second appel sans changement n'écrit rien.
 */
export async function refreshTripFacts(prisma: PrismaClient, memoId: string, now = new Date()): Promise<void> {
  await prisma.$transaction(
    async (tx) => {
      // Un verrou consultatif par voyage, et non `FOR UPDATE` sur la ligne du
      // voyage : celui-là, la conversation le prend (`lockThread`), et un
      // recalcul n'a pas à faire attendre un message.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`trip-facts:${memoId}`}))`;

      const memo = await tx.memo.findUnique({
        where: { id: memoId },
        select: {
          startDate: true,
          endDate: true,
          destinationName: true,
          destinationCountryCode: true,
          destinationCity: true,
          destinationInferred: true,
          memoryCount: true,
          photoCount: true,
          dayCount: true,
          distanceKilometres: true,
          prompt: true,
          steps: true,
          owner: { select: { timeZone: true } },
        },
      });
      if (!memo) return;
      const timeZone = timeZoneOf({ timeZone: memo.owner?.timeZone ?? null });

      const rows = await tx.entry.findMany({
        where: { memoId },
        orderBy: [{ capturedAt: "asc" }, { createdAt: "asc" }],
        select: {
          id: true,
          kind: true,
          capturedAt: true,
          createdAt: true,
          stepId: true,
          insights: true,
          continuesPreviousStep: true,
          completesEntryId: true,
          separatedByTraveller: true,
          pinnedStepId: true,
          capturedPlaceName: true,
          livedFromDay: true,
          livedToDay: true,
          pinnedLivedFromDay: true,
          pinnedLivedToDay: true,
          pinnedPlaceName: true,
          media: { select: { cdnUrl: true } },
        },
      });
      const entries: FactEntry[] = rows.map((row) => ({
        id: row.id,
        kind: row.kind,
        capturedAt: row.capturedAt,
        createdAt: row.createdAt,
        stepId: row.stepId,
        insights: parseInsights(row.insights),
        cdnUrl: row.media?.cdnUrl ?? null,
        // La main l'emporte sur la machine, comme partout ici.
        continuesPrevious: row.continuesPreviousStep && !row.separatedByTraveller,
        completesEntryId: row.separatedByTraveller ? null : row.completesEntryId,
        pinnedStepId: row.pinnedStepId,
        capturedPlaceName: row.capturedPlaceName,
        // **Les jours vécus, main comprise** (T288) : la résolution se fait
        // ici, une fois, et tout ce qui lit `FactEntry` lit déjà le bon jour —
        // le découpage des photos comme les dates de l'étape.
        livedFromDay: livedDaysOf(row).from,
        livedToDay: livedDaysOf(row).to,
        pinnedPlaceName: row.pinnedPlaceName,
      }));

      const before = [...memo.steps].sort((a, b) => b.number - a.number)[0] ?? null;
      const steps = await writeSteps(tx, memoId, memo.steps, entries, timeZone);
      await writeFigures(tx, memoId, memo, entries, now, timeZone);
      await writePrompt(tx, memoId, memo.prompt, before, steps.at(-1) ?? null);
    },
    { timeout: 20_000 },
  );
}

/**
 * La même chose, sans jamais faire échouer l'appelant : un souvenir enregistré
 * ou une rédaction finie ne doivent pas répondre 500 parce que les chiffres de
 * l'accueil n'ont pas pu suivre. Le recalcul suivant rattrape.
 */
export async function refreshTripFactsQuietly(context: Pick<AppContext, "prisma" | "logger">, memoId: string) {
  try {
    await refreshTripFacts(context.prisma, memoId);
  } catch (cause) {
    context.logger.warn({ err: cause, memoId }, "Étapes et chiffres du voyage non recalculés");
  }
}

type Tx = Prisma.TransactionClient;
type ExistingStep = MemoStep;

/**
 * Ce que le fil dit des photos : l'étape choisie depuis sa carte, et le récit
 * que MEMO venait d'illustrer — voir ``StepPins``. Seules les photos sont
 * rattachées ainsi : un récit fait toujours sa propre étape.
 */
export async function pinnedSteps(tx: Tx, memoId: string, steps: Pick<ExistingStep, "id">[]): Promise<StepPins> {
  const known = new Set(steps.map((step) => step.id));
  const messages = await tx.chatMessage.findMany({
    where: { memoId, author: "traveller", kind: "photos" },
    select: { stepId: true, entryId: true, payload: true },
  });

  const pins: StepPins = { stepOf: new Map(), illustrates: new Map() };
  for (const message of messages) {
    // Un message de photos en porte plusieurs (`payload.entryIds`).
    const payload = message.payload as { entryIds?: unknown; forEntryId?: unknown } | null;
    const ids = new Set<string>();
    if (message.entryId) ids.add(message.entryId);
    if (payload && Array.isArray(payload.entryIds)) {
      for (const id of payload.entryIds) if (typeof id === "string") ids.add(id);
    }
    const forEntryId = typeof payload?.forEntryId === "string" ? payload.forEntryId : null;
    for (const id of ids) {
      if (message.stepId && known.has(message.stepId)) pins.stepOf.set(id, message.stepId);
      if (forEntryId) pins.illustrates.set(id, forEntryId);
    }
  }
  return pins;
}

/** Une étape telle qu'elle est écrite : de quoi suivre la dernière. */
interface WrittenStep {
  id: string;
  placeName: string | null;
}

async function writeSteps(
  tx: Tx,
  memoId: string,
  existing: ExistingStep[],
  entries: FactEntry[],
  timeZone: string,
): Promise<WrittenStep[]> {
  const byId = new Map(existing.map((step) => [step.id, step]));
  const groups = groupIntoSteps(entries, await pinnedSteps(tx, memoId, existing));

  // --- Chaque groupe reprend une étape existante, si possible ---------------
  //
  // Celle de son récit d'abord, puis celle où la plupart de ses photos sont
  // déjà rangées, puis une étape libre du même lieu. Garder l'identifiant
  // garde ce qui y est attaché : la validation (« Valider cette étape »), la
  // photo, les messages du fil. Les récits passent dans l'ordre du voyage :
  // deux récits qu'une ancienne étape réunissait, c'est le premier qui la
  // garde, l'autre en ouvre une.
  const claimed = new Set(groups.filter((group) => group.pinned).map((group) => group.stepId!));
  const kept: StepGroup[] = groups.filter((group) => group.pinned);

  for (const group of groups) {
    if (group.pinned) continue;
    const free = (id: string | null | undefined): id is string => Boolean(id) && byId.has(id!) && !claimed.has(id!);

    const own = group.entries[0]?.kind === "photo" ? null : group.entries[0]?.stepId;
    const vote = mostCommon(
      group.entries.flatMap((entry) => (free(entry.stepId) ? [entry.stepId] : [])),
      (id) => id,
    );

    if (free(own)) {
      group.stepId = own;
    } else if (vote) {
      group.stepId = vote;
    } else if (group.place) {
      const key = placeKey(group.place);
      const samePlace = existing.find(
        (step) => !claimed.has(step.id) && step.placeName && placeKey(step.placeName) === key,
      );
      if (samePlace) group.stepId = samePlace.id;
    }
    if (group.stepId) claimed.add(group.stepId);
    kept.push(group);
  }

  sortSteps(kept, timeZone);

  // --- Les étapes qui ne portent plus rien disparaissent --------------------
  //
  // T235 : la croix efface les souvenirs d'une étape un à un ; le dernier parti,
  // l'étape n'a plus rien à montrer. Ses messages du fil restent (`SetNull`).
  const orphans = existing.filter((step) => !claimed.has(step.id)).map((step) => step.id);
  if (orphans.length > 0) await tx.memoStep.deleteMany({ where: { id: { in: orphans } } });

  // --- Les numéros, sans heurter l'unicité (voyage, numéro) -----------------
  //
  // Une étape qui change de rang passe d'abord par un numéro négatif : ainsi
  // aucune écriture ne prend un numéro qu'une autre tient encore.
  const moving = kept.flatMap((group, index) => {
    const step = group.stepId ? byId.get(group.stepId) : undefined;
    return step && step.number !== index + 1 ? [{ id: step.id, number: index + 1 }] : [];
  });
  for (const { id, number } of moving) {
    await tx.memoStep.update({ where: { id }, data: { number: -number } });
  }

  const written: WrittenStep[] = [];
  for (const [index, group] of kept.entries()) {
    const number = index + 1;
    const step = group.stepId ? byId.get(group.stepId) : undefined;
    const fields = stepFields(group, step);

    if (!step) {
      const created = await tx.memoStep.create({ data: { memoId, number, ...fields } });
      group.stepId = created.id;
    } else {
      const changed: Prisma.MemoStepUpdateInput = {};
      if (step.number !== number) changed.number = number;
      if (step.placeName !== fields.placeName) changed.placeName = fields.placeName;
      if (step.destinationName !== fields.destinationName) changed.destinationName = fields.destinationName;
      if (step.destinationCountryCode !== fields.destinationCountryCode) {
        changed.destinationCountryCode = fields.destinationCountryCode;
      }
      if (step.startDate?.getTime() !== fields.startDate.getTime()) changed.startDate = fields.startDate;
      if (step.endDate?.getTime() !== fields.endDate.getTime()) changed.endDate = fields.endDate;
      // Les jours racontés, qui peuvent redevenir nuls : une rédaction
      // relancée sur un récit corrigé peut ne plus rien situer.
      if ((step.livedFromDay?.getTime() ?? null) !== (fields.livedFromDay?.getTime() ?? null)) {
        changed.livedFromDay = fields.livedFromDay;
      }
      if ((step.livedToDay?.getTime() ?? null) !== (fields.livedToDay?.getTime() ?? null)) {
        changed.livedToDay = fields.livedToDay;
      }
      if (step.transport !== fields.transport) changed.transport = fields.transport;
      if (step.photoUrl !== fields.photoUrl) changed.photoUrl = fields.photoUrl;
      if (Object.keys(changed).length > 0) await tx.memoStep.update({ where: { id: step.id }, data: changed });
    }

    // Les souvenirs qui changent d'étape, et eux seuls.
    const moved = group.entries.filter((entry) => entry.stepId !== group.stepId).map((entry) => entry.id);
    if (moved.length > 0) {
      await tx.entry.updateMany({ where: { id: { in: moved } }, data: { stepId: group.stepId } });
    }
    written.push({ id: group.stepId!, placeName: fields.placeName });
  }
  return written;
}

/**
 * **Dans l'ordre où le voyage a été vécu** (T337-B), et c'est cet ordre qui
 * numérote les étapes.
 *
 * Une étape se range au premier jour que ses récits racontent ; une étape dont
 * aucun récit n'est daté, là où `rangedDaysOf` le met. L'envoi ne départage que
 * les étapes d'un même jour : il ordonnait tout jusque-là, et un vocal du
 * dimanche qui racontait vendredi était numéroté dimanche.
 *
 * Les photos n'y comptent pas (T350) : une photo choisie dans la photothèque
 * porte le jour de sa prise de vue, et une seule vieille photo faisait remonter
 * toute l'étape. Une étape sans aucun récit garde la date de ses photos : elle
 * n'a rien d'autre.
 */
export function sortSteps(groups: StepGroup[], timeZone: string = DEFAULT_TIME_ZONE): StepGroup[] {
  const isStory = (entry: FactEntry) => entry.kind !== "photo";
  const ranged = rangedDaysOf(
    groups.flatMap((group) => group.entries.filter(isStory)),
    timeZone,
  );
  const placeOfGroup = (group: StepGroup) => {
    const stories = group.entries.filter(isStory);
    const dated = stories.filter((entry) => entry.livedFromDay);
    const first = Math.min(
      ...(stories.length > 0 ? stories : group.entries).map((entry) => entry.capturedAt.getTime()),
    );
    // Un récit daté suffit à situer l'étape : ceux qui ne le sont pas s'y plient.
    const days = (dated.length > 0 ? dated : stories).map((entry) => ranged.get(entry)!).sort();
    return { day: days[0] ?? localDate(new Date(first), timeZone), first };
  };
  const places = new Map(groups.map((group) => [group, placeOfGroup(group)]));
  return groups.sort((a, b) => {
    const [left, right] = [places.get(a)!, places.get(b)!];
    return left.day.localeCompare(right.day) || left.first - right.first;
  });
}

/** Ce qu'une étape dit d'elle-même, tiré de ses souvenirs. */
export function stepFields(group: StepGroup, step: ExistingStep | undefined) {
  const times = group.entries.map((entry) => entry.capturedAt.getTime());
  const country = mostCommon(
    group.entries.flatMap((entry) => entry.insights.countries.slice(0, 1)),
    (candidate) => candidate.code,
  );
  // Comment on est arrivé : le premier transport que ses souvenirs nomment.
  const transport = group.entries.flatMap((entry) => entry.insights.transports)[0];
  // **La vignette : celle qu'on a élue d'abord** (T270, l'étoile verte), sinon
  // la première photo de l'étape. L'élection vit sur l'étape
  // (`memo_steps.coverEntryId`) et non ici : `photoUrl` est recalculée à
  // chaque passage, une élection écrite dedans s'effacerait toute seule.
  //
  // La photo élue partie dans une autre étape ne se trouve plus parmi celles
  // du groupe : l'élection automatique reprend, et la colonne attend son
  // retour. C'est plus doux que de vider l'étoile dès qu'une photo bouge.
  const elected = step?.coverEntryId
    ? group.entries.find((entry) => entry.id === step.coverEntryId && entry.cdnUrl)
    : undefined;
  const photo = elected ?? group.entries.find((entry) => entry.kind === "photo" && entry.cdnUrl);

  // **Les mots d'abord, les photos ensuite** (T280, 20/11/2026).
  //
  // Un récit dit où il se passe ; une photo ne connaît que l'endroit où
  // l'obturateur a cliqué — le quai de gare entre deux villes, l'avion. Dès
  // qu'un récit de l'étape nomme un lieu, c'est lui.
  //
  // Mais une étape sans aucun récit qui parle n'avait **rien** : sur un vrai
  // carnet, 88 souvenirs sur 108 étaient des photos muettes, et trois étapes
  // sur vingt s'affichaient sans lieu. Ce sont elles que les photos nomment.
  const storyPlace = mostCommon(
    group.entries.flatMap((entry) => {
      const place = storyPlaceOf(entry);
      return place ? [place] : [];
    }),
    placeKey,
  );
  // **Le nom écrit à la main gagne sur tout** (T288) : le voyageur a lu la
  // fiche et corrigé le lieu, c'est lui qui sait. Plusieurs souvenirs de
  // l'étape renommés, c'est le nom le plus fréquent — la même règle que
  // partout ici, et pas « le dernier a parlé ».
  const handPlace = mostCommon(
    group.entries.flatMap((entry) => (entry.pinnedPlaceName?.trim() ? [entry.pinnedPlaceName.trim()] : [])),
    placeKey,
  );
  const photoPlace = mostCommon(
    group.entries.flatMap((entry) => {
      const place = entry.kind === "photo" ? entry.capturedPlaceName?.trim() : null;
      return place ? [place] : [];
    }),
    placeKey,
  );

  // **Les jours que l'étape raconte** (T308) : ceux que ses récits ont dits,
  // et rien d'autre. Un seul récit situé suffit à dater l'étape ; aucun, et
  // elle n'affiche pas de date — plutôt que le jour de l'enregistrement, que
  // personne n'a donné.
  //
  // Un récit situé qui prolonge une journée déjà racontée élargit la tranche,
  // et c'est voulu : « une étape se raconte en plusieurs fois » (T308). Mais
  // deux récits du **même** jour ne font pas une période, d'où la fin laissée
  // nulle quand les deux bouts tombent le même jour — même règle que sur le
  // souvenir, et c'est elle qui donne « une date précise pour une journée,
  // une tranche pour une période ».
  const livedDays = group.entries
    .flatMap((entry) => (entry.livedFromDay ? [entry] : []))
    .flatMap((entry) => [entry.livedFromDay!, entry.livedToDay ?? entry.livedFromDay!])
    .map((day) => day.getTime());
  const livedFromDay = livedDays.length > 0 ? new Date(Math.min(...livedDays)) : null;
  const livedToDay = livedDays.length > 0 ? new Date(Math.max(...livedDays)) : null;

  return {
    livedFromDay,
    livedToDay:
      livedFromDay && livedToDay && livedToDay.getTime() > livedFromDay.getTime() ? livedToDay : null,
    // Une étape choisie par le voyageur garde son nom ; les autres prennent
    // celui de leur lieu. Ce que la rédaction ne sait pas, on ne l'efface pas.
    placeName:
      (handPlace ??
        (group.pinned
          ? (step?.placeName ?? storyPlace ?? photoPlace)
          : (group.place ?? storyPlace ?? photoPlace ?? step?.placeName))) ??
      null,
    destinationName: country?.name ?? step?.destinationName ?? null,
    destinationCountryCode: country?.code ?? step?.destinationCountryCode ?? null,
    startDate: new Date(Math.min(...times)),
    endDate: new Date(Math.max(...times)),
    transport: transport ? STEP_TRANSPORT[transport.kind] : (step?.transport ?? null),
    photoUrl: photo?.cdnUrl ?? step?.photoUrl ?? null,
  };
}

/**
 * **La relance de l'accueil du voyage suit la dernière étape racontée**
 * (Hugo, 12/10/2026 — « le chat doit mieux alimenter le texte d'accroche »).
 *
 * Elle n'était écrite qu'au tour de MEMO, et la plupart des tours sont
 * maintenant écrits par le code, avant que la rédaction ait lu le lieu : la
 * relance restait sur l'étape d'avant, ou vide. Elle se réécrit donc ici dès
 * qu'une étape **nouvelle** devient la dernière — ou que la dernière change de
 * lieu — et que ce lieu est connu. Le reste du temps, elle garde ce que MEMO a
 * écrit entre deux étapes.
 */
async function writePrompt(
  tx: Tx,
  memoId: string,
  current: string | null,
  before: Pick<MemoStep, "id" | "placeName"> | null,
  latest: WrittenStep | null,
) {
  if (!latest) return;
  const moved = before?.id !== latest.id || before.placeName !== latest.placeName;
  // Sans lieu, la nouvelle étape n'apprend rien de plus que la relance que
  // MEMO vient d'écrire en lisant le récit : elle ne remplace qu'une relance
  // absente.
  if (current && (!moved || !latest.placeName)) return;
  const prompt = promptAfterStep(latest.placeName);
  if (prompt !== current) await tx.memo.update({ where: { id: memoId }, data: { prompt } });
}

type MemoFigures = {
  startDate: Date | null;
  endDate: Date | null;
  destinationName: string | null;
  destinationCountryCode: string | null;
  destinationCity: string | null;
  destinationInferred: boolean;
  memoryCount: number;
  photoCount: number | null;
  dayCount: number | null;
  distanceKilometres: number | null;
};

async function writeFigures(tx: Tx, memoId: string, memo: MemoFigures, entries: FactEntry[], now: Date, timeZone: string) {
  const memories = entries.filter((entry) => entry.kind !== "photo");
  const photoCount = entries.length - memories.length;

  // Les kilomètres que la rédaction a pu estimer, souvenir par souvenir. Aucun :
  // `null`, et le dos de couverture n'affiche pas « 0 km parcourus ».
  const distances = entries.flatMap((entry) =>
    entry.insights.distanceKilometres && entry.insights.distanceKilometres > 0
      ? [entry.insights.distanceKilometres]
      : [],
  );
  const distanceKilometres =
    distances.length > 0 ? Math.round(distances.reduce((sum, km) => sum + km, 0) * 10) / 10 : null;

  const data: Prisma.MemoUpdateInput = {};
  if (memo.memoryCount !== memories.length) data.memoryCount = memories.length;
  if (memo.photoCount !== photoCount) data.photoCount = photoCount;
  if (memo.distanceKilometres !== distanceKilometres) data.distanceKilometres = distanceKilometres;

  // Les jours **vécus** (T337-B) : trois semaines rattrapées en un soir ne font
  // pas un voyage d'un jour. Une photo compte pour le jour de sa prise de vue.
  const days = entries.flatMap((entry) =>
    entry.kind === "photo" || !entry.livedFromDay
      ? [entry.capturedAt]
      : toldDaysOf(entry, timeZone).map(calendarColumn),
  );
  const dayCount = dayCountOf(memo, days, now);
  if (memo.dayCount !== dayCount) data.dayCount = dayCount;

  // **La destination**, quand personne ne l'a posée : le pays le plus cité par
  // les souvenirs, et sa ville la plus citée. Elle suit les souvenirs tant
  // qu'elle est déduite (`destinationInferred`).
  const mayInfer =
    memo.destinationInferred || (!memo.destinationName && !memo.destinationCountryCode && !memo.destinationCity);
  if (mayInfer) {
    const country = mostCommon(
      entries.flatMap((entry) => entry.insights.countries),
      (candidate) => candidate.code,
    );
    const city = country
      ? mostCommon(
          entries
            .filter((entry) => entry.insights.countries.some((candidate) => candidate.code === country.code))
            .flatMap((entry) => {
              const place = entry.insights.currentPlace ?? entry.insights.cities[0];
              return place ? [place] : [];
            }),
          placeKey,
        )
      : null;

    const next = {
      destinationName: country?.name ?? null,
      destinationCountryCode: country?.code ?? null,
      destinationCity: city,
      destinationInferred: country !== null,
    };
    if (
      next.destinationName !== memo.destinationName ||
      next.destinationCountryCode !== memo.destinationCountryCode ||
      next.destinationCity !== memo.destinationCity ||
      next.destinationInferred !== memo.destinationInferred
    ) {
      Object.assign(data, next);
    }
  }

  if (Object.keys(data).length > 0) await tx.memo.update({ where: { id: memoId }, data });
}
