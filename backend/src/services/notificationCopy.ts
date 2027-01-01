import type { LocalDate } from "./localCalendar.js";

/**
 * Les mots des notifications — **ici et nulle part ailleurs**, comme
 * `mailTemplates.ts` pour les e-mails : le planificateur décide *quand*, ce
 * fichier dit *quoi*.
 *
 * Les règles de l'app s'appliquent : on tutoie (R9), apostrophe typographique
 * (R8). Une notification se lit en deux secondes sur un écran verrouillé : un
 * titre qui dit de quoi il s'agit, une phrase qui dit quoi faire.
 *
 * ⚠️ **Aucun de ces textes ne vient d'une maquette** : la feuille ne les écrit
 * pas, elle en donne l'objectif et le ton. Ils sont à relire par Clara.
 */

export interface NotificationText {
  title: string;
  body: string;
}

const euroFormatter = new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" });

/** « 42,90 € ». */
export function formatEuros(cents: number): string {
  return euroFormatter.format(cents / 100);
}

/**
 * Un jour du calendrier du voyageur, déjà calculé dans son fuseau : on le lit
 * donc en UTC, pour qu'aucun décalage ne le fasse glisser d'un jour.
 */
const dayFormatter = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long", timeZone: "UTC" });

/**
 * « 12 novembre », « 1er novembre » — sans l'année : une notification parle
 * des semaines qui viennent. `Intl` ne sait pas écrire « 1er ».
 */
export function dayOf(date: LocalDate): string {
  return dayFormatter.format(new Date(`${date}T00:00:00Z`)).replace(/^1 /, "1er ");
}

/**
 * « à Rome » — mais « pour Notre tour du monde » quand on n'a qu'un titre :
 * « à Notre tour du monde » ne se dit pas.
 */
function atPlace(trip: { city: string | null; title: string }): string {
  return trip.city?.trim() ? `à ${trip.city.trim()}` : `« ${trip.title.trim()} »`;
}

/**
 * Un abonnement App Store **dont le renouvellement est armé** — le seul dont
 * une notification parle (Hugo, 03/10/2026).
 *
 * Plus aucun abonnement ne s'arrête seul : l'abonnement est mensuel, et c'est
 * Apple qui le renouvelle. Apple ne laisse aucune app résilier à la place de
 * son client : on ne peut que **l'inviter** à le couper — l'accueil le propose
 * en un geste (`subscriptionOutlivesTrip`), la feuille de l'abonnement aussi.
 */
export interface ArmedRenewal {
  /**
   * Le jour où il se renouvelle, chez le voyageur (`subscriptions.renewsAt`).
   * C'est aussi le dernier jour de l'illimité s'il le coupe : résilié, il
   * court jusqu'au bout de la période payée. Nul tant qu'Apple ne l'a pas dit.
   */
  renewsOn: LocalDate | null;
}

/**
 * « jusqu’au 12 novembre » — la fin de la période payée. Sans la date, on la
 * nomme sans la chiffrer : c'est juste aussi pour un ancien abonné à la
 * semaine.
 */
function unlimitedUntil(renewsOn: LocalDate | null): string {
  return renewsOn ? `jusqu’au ${dayOf(renewsOn)}` : "jusqu’à la fin de la période payée";
}

/**
 * **Fin du voyage** — le jour de la date de fin. L'abonnement s'il court
 * encore, puis l'estimation du carnet ; le toucher ouvre l'aperçu du carnet,
 * d'où il se commande (la cagnotte du voyage, qui l'ouvrait, est retirée le
 * 06/10/2026).
 *
 * L'abonnement est mensuel (Hugo, 03/10/2026) : la fin du voyage tombe
 * n'importe où dans le mois payé. On l'invite donc **doucement** à le couper,
 * en lui disant ce qu'il ne perd pas — l'illimité reste ouvert jusqu'au bout
 * de ce qu'il a payé. `renewal` est nul quand il n'y a rien à couper, ou
 * qu'un autre voyage le fait encore servir.
 */
export function tripEndText(input: {
  trip: { city: string | null; title: string };
  renewal: ArmedRenewal | null;
  estimateCents: number;
  /** Un carnet vide n'a ni estimation à donner, ni commande à proposer. */
  hasStories: boolean;
}): NotificationText {
  const sentences: string[] = [];

  if (input.renewal) {
    sentences.push(
      `Ton abonnement ne te sert plus d’ici ton prochain voyage ? Coupe-le en un geste depuis l’accueil, ` +
        `tu gardes l’illimité ${unlimitedUntil(input.renewal.renewsOn)}.`,
    );
  }

  if (input.hasStories) {
    sentences.push(`Ton carnet est estimé à ${formatEuros(input.estimateCents)}.`);
    sentences.push("Il n’attend plus que ta commande.");
  }

  return {
    title: `Ton voyage ${atPlace(input.trip)} se termine aujourd’hui`,
    body: sentences.join(" "),
  };
}

/**
 * **Avant le renouvellement** — trois jours avant (deux si la passe l'a
 * manqué), quand aucun voyage ne court (Hugo, 03/10/2026). Le toucher ouvre
 * la feuille de l'abonnement, où il se coupe en un geste.
 *
 * Le ton est celui d'un service rendu, pas d'une relance : on prévient avant
 * qu'Apple ne prélève, et on dit ce qu'il garde s'il coupe.
 */
export function renewalReminderText(input: { renewsOn: LocalDate; daysBefore: number }): NotificationText {
  return {
    title: `Ton abonnement se renouvelle dans ${input.daysBefore} jours`,
    body:
      `Pas de voyage en cours : si tu n’en as plus besoin, coupe-le en un geste. ` +
      `Tu gardes l’illimité ${unlimitedUntil(input.renewsOn)}.`,
  };
}

/**
 * **Relance d'écriture** — le carnet d'un voyage en cours se tait. La relance
 * du voyage (`memos.prompt`, « Comment ça se passe à Trastevere ? ») quand
 * elle existe : elle est écrite à partir de ce qui a déjà été raconté.
 *
 * ⚠️ **C'est la seule qui parle du présent** (T281, Hugo, 05/11/2026 — « les
 * notifications annoncent encore l'ancien lieu, on est encore à Tokyo alors
 * qu'on a bougé »). Elle demande « et la suite, à … ? » : le lieu doit être
 * celui de la **dernière étape**, pas la destination figée à la création du
 * voyage. Les trois autres notifications parlent du voyage entier — « ton
 * voyage à Tokyo se termine aujourd'hui » reste juste depuis Kyoto — et
 * gardent `city`.
 *
 * Sans étape — avant le départ, avant le premier récit —, on retombe sur la
 * destination : c'est tout ce qu'on sait, et c'est encore vrai.
 */
export function writingReminderText(input: {
  trip: { city: string | null; currentPlace?: string | null; title: string };
  prompt: string | null;
  /**
   * Les relances que ce voyageur a déjà lues sur ce voyage (T333-A). Une
   * accroche ne se redit pas : elle ne bouge pas tant que rien n'est raconté.
   */
  alreadyRead?: readonly string[];
  hasStories: boolean;
  /**
   * **La combientième relance de ce silence** (T325) : 1, 2 ou 3 — le
   * planificateur la calcule déjà (`rank`), et n'en envoie pas plus de trois.
   */
  rank?: number;
}): NotificationText {
  const trip = { title: input.trip.title, city: input.trip.currentPlace?.trim() || input.trip.city };
  const variants = input.hasStories ? SILENCE_AFTER_STORIES : SILENCE_BEFORE_FIRST;
  // Hors bornes — un rang que le planificateur n'enverra pas — on retombe sur
  // la première : c'est celle qui ne suppose rien.
  const rank = Math.min(Math.max(input.rank ?? 1, 1), variants.length);
  const variant = variants[rank - 1] ?? variants[0];

  const prompt = input.prompt?.trim();
  if (prompt && rank === 1 && !input.alreadyRead?.includes(prompt)) {
    const place = trip.city?.trim() || trip.title.trim();
    return {
      title: names(prompt, place) ? "Ton carnet t’attend" : `Ton carnet ${atPlace(trip)} t’attend`,
      body: prompt,
    };
  }
  return { title: variant.title(atPlace(trip)), body: variant.body };
}

/**
 * **« Tu as vu ça ? »** (T333-B) — une chose précise à voir là où l'on est,
 * reprise telle quelle d'un guide (`sightsToSee.ts`).
 *
 * ⚠️ **Le nom est seul devant ses deux-points** : un guide écrit « Château de
 * Nijō » ou « Kinkaku-ji », sans dire l'article ni le genre, et « tu as vu le
 * Villa Farnesina » serait pire que rien. ⚠️ **Le texte vaut aussi pour un
 * non** : on ne sait pas s'il y est allé.
 */
export function sightReminderText(input: { place: string; sight: string }): NotificationText {
  return {
    title: names(input.sight, input.place) ? "Tu as vu ça ?" : `Tu as vu ça, à ${input.place.trim()} ?`,
    body: `${input.sight} : si oui, raconte-le à MEMO. Sinon, dis-lui ce que tu as vu à la place.`,
  };
}

/** Le texte nomme-t-il ce lieu, en mot entier, aux accents et à la casse près ? */
function names(text: string, place: string): boolean {
  const words = (value: string) =>
    ` ${value
      .normalize("NFD")
      .replace(/\p{Diacritic}/gu, "")
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, " ")
      .trim()} `;
  const wanted = words(place);
  return wanted.trim().length > 0 && words(text).includes(wanted);
}

/**
 * **Les trois relances d'un même silence** (T325, Hugo, 08/11/2026 — « ajouter
 * plus de variantes […] et il faut vraiment éviter de se répéter entre le
 * titre et la description »).
 *
 * ⚠️ **Le lieu est dans le titre, jamais dans le texte.** C'est lui qui dit
 * de quel voyage on parle sur un écran verrouillé ; le redire dessous ne
 * donne rien de plus, et c'était le reproche — « ton carnet **à Rome**
 * t'attend / … pour ne rien oublier de **Rome** ».
 *
 * ⚠️ **Trois, et pas plus** : `MAX_REMINDERS_PER_SILENCE` en autorise trois au
 * rythme soutenu, une au modéré, aucune au léger. Une quatrième variante ne
 * serait jamais lue.
 *
 * ⚠️ **Le rang porte le ton, et non le hasard.** La première invite, la
 * deuxième dit ce qu'on perd à attendre, la troisième rappelle que quelques
 * phrases suffisent. Un tirage au sort se répéterait un jour sur trois et ne
 * suivrait aucun flow. En revanche, deux silences successifs rouvrent sur la
 * même phrase : entre les deux, le voyageur a raconté, et c'est un début de
 * conversation, pas une répétition.
 *
 * ⚠️ **Chaque titre doit se lire dans les deux formes** qu'`atPlace` rend :
 * « à Rome » quand la ville est connue, « « Notre tour du monde » » sinon.
 * « Il manque une voix à Rome » se dit, « Il manque une voix « Notre tour du
 * monde » » non — d'où des tournures qui acceptent les deux.
 *
 * ⚠️ **La relance du voyage passe devant** (`memos.prompt`) quand elle
 * existe : elle est écrite à partir de ce qui a déjà été raconté, donc plus
 * juste que n'importe laquelle de ces phrases. **Mais une seule fois**
 * (T333-A) : elle ne bouge pas pendant un silence, et la servir aux trois
 * rangs rendait trois fois le même texte — 6 relances sur 9 depuis T325. Elle
 * ouvre donc le premier silence où elle est neuve, puis ces phrases prennent
 * la suite. Son titre tait le lieu quand elle le nomme déjà.
 */
interface ReminderVariant {
  title: (place: string) => string;
  body: string;
}

type ReminderVariants = readonly [ReminderVariant, ...ReminderVariant[]];

const SILENCE_AFTER_STORIES: ReminderVariants = [
  {
    title: (place) => `Et la suite, ${place} ?`,
    body: "Un vocal de deux minutes, et ta journée est dans ton carnet.",
  },
  {
    title: (place) => `Ton carnet ${place} attend la suite`,
    body: "Ce qui t’a marqué s’oublie vite. Raconte-le à MEMO pendant que c’est frais.",
  },
  {
    title: (place) => `On reprend ${place} ?`,
    body: "Quelques phrases suffisent à renouer le fil. MEMO écrit le reste.",
  },
];

const SILENCE_BEFORE_FIRST: ReminderVariants = [
  {
    title: (place) => `Ton carnet ${place} t’attend`,
    body: "Raconte ta première journée à MEMO : deux minutes, et il commence.",
  },
  {
    title: (place) => `Rien encore dans ton carnet ${place}`,
    body: "Le premier vocal est le plus difficile. Dis simplement ce que tu as fait aujourd’hui.",
  },
  {
    title: (place) => `Et si on commençait ton carnet ${place} ?`,
    body: "Un seul vocal, et il y a déjà quelque chose à imprimer.",
  },
];

/** **Carnet terminé mais pas commandé** — quelques jours après la fin. */
export function unorderedBookText(trip: { city: string | null; title: string }): NotificationText {
  return {
    title: `Ton carnet ${atPlace(trip)} t’attend`,
    body: "Tes souvenirs sont prêts à devenir un vrai livre. Feuillette l’aperçu et commande-le quand tu veux.",
  };
}

/**
 * Une notification qui **se prolonge dans le fil du voyage** : MEMO y pose une
 * bulle qui reprend ses mots, pour qu'en touchant la notification on retrouve
 * dans la conversation ce qu'on vient de lire (Clara, 02/10/2026).
 *
 * Le fil est **commun** aux co-voyageurs (`ChatCopy.privacyNote`) : la bulle
 * est écrite pour tous ceux qui le lisent — l'auteur du récit compris —, la
 * notification pour celui qui la reçoit.
 */
export interface ThreadedNotificationText extends NotificationText {
  chat: string;
}

/** « un souvenir », « 3 photos ». */
function countOf(count: number, noun: "souvenir" | "photo"): string {
  if (count === 1) return noun === "photo" ? "une photo" : "un souvenir";
  return `${count} ${noun}s`;
}

/** « 2 souvenirs et 5 photos », « un souvenir », « une photo ». */
function captureOf(stories: number, photos: number): string {
  if (stories > 0 && photos > 0) return `${countOf(stories, "souvenir")} et ${countOf(photos, "photo")}`;
  return stories > 0 ? countOf(stories, "souvenir") : countOf(photos, "photo");
}

/** « capturés », accordé à ce qu'il qualifie — le masculin l'emporte. */
function capturedOf(stories: number, photos: number): string {
  const plural = stories + photos > 1 ? "s" : "";
  return stories > 0 ? `capturé${plural}` : `capturée${plural}`;
}

/** « Clara », « Clara et Paul », « Clara et 2 autres co-voyageurs ». */
function authorsOf(names: string[]): { who: string; plural: boolean } {
  const known = names.map((name) => name.trim()).filter(Boolean);
  if (known.length === 0) return { who: "Un co-voyageur", plural: false };
  if (known.length === 1) return { who: known[0]!, plural: false };
  if (known.length === 2) return { who: `${known[0]} et ${known[1]}`, plural: true };
  return { who: `${known[0]} et ${known.length - 1} autres co-voyageurs`, plural: true };
}

/** « à Rome », sinon « dans « Notre tour du monde » ». */
function inPlace(trip: { city: string | null; title: string }): string {
  return trip.city?.trim() ? `à ${trip.city.trim()}` : `dans « ${trip.title.trim()} »`;
}

function upperFirst(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/**
 * **Nouveau récit** — un co-voyageur a alimenté le carnet. `names` : les
 * prénoms de ceux qui ont raconté depuis la dernière fois, sans le
 * destinataire.
 */
export function newStoryText(input: {
  trip: { city: string | null; title: string };
  names: string[];
  stories: number;
  photos: number;
}): ThreadedNotificationText {
  const { who, plural } = authorsOf(input.names);
  const added = `${who} ${plural ? "ont" : "a"} ajouté ${captureOf(input.stories, input.photos)}`;
  return {
    title: `Nouveau récit ${inPlace(input.trip)}`,
    body: `${added} au carnet. Viens voir, et raconte la suite à ton tour.`,
    chat: `Nouveau récit dans le carnet : ${added}. Qui raconte la suite ?`,
  };
}

/**
 * **Résumé hebdomadaire** — le point sur ce que le voyage a capturé en sept
 * jours, tous les co-voyageurs confondus. `shared` : un voyage à plusieurs,
 * dont le carnet est « votre » carnet.
 */
export function weeklyDigestText(input: {
  trip: { city: string | null; title: string };
  stories: number;
  photos: number;
  shared: boolean;
}): ThreadedNotificationText {
  const captured = `${captureOf(input.stories, input.photos)} ${capturedOf(input.stories, input.photos)} cette semaine`;
  return {
    title: `Le point de la semaine ${inPlace(input.trip)}`,
    body: `${upperFirst(captured)}. ${input.shared ? "Votre" : "Ton"} carnet prend forme : viens voir où il en est.`,
    chat: `Le point de la semaine : ${captured}. Le carnet prend forme ! On continue ?`,
  };
}

/**
 * « vacances de la Toussaint », « vacances d’été » — le libellé du ministère,
 * mis en minuscule pour entrer dans une phrase.
 */
export function holidayName(label: string): string {
  const cleaned = label
    .replace(/^Début des\s+/i, "")
    .replace(/'/g, "’")
    // Les saisons sont des noms communs ; la Toussaint et Noël, non.
    .replace("Été", "été")
    .replace("Hiver", "hiver")
    .replace("Printemps", "printemps");
  return cleaned.charAt(0).toLowerCase() + cleaned.slice(1);
}

/** **Vacances scolaires** — J-7 et le jour J. */
export function schoolHolidaysText(label: string, daysBefore: number): NotificationText {
  const name = holidayName(label);
  const capitalised = name.charAt(0).toUpperCase() + name.slice(1);

  if (daysBefore === 0) {
    return {
      title: `C’est le début des ${name} !`,
      body: "Tu pars ? Crée ton voyage, et raconte-le à MEMO au fil des jours.",
    };
  }
  return {
    title: daysBefore === 7 ? `${capitalised} dans une semaine` : `${capitalised} dans ${daysBefore} jours`,
    body: "Un voyage en vue ? Crée-le dès maintenant : MEMO t’aidera à garder chaque souvenir.",
  };
}

/** **Comportement appris** — la période d'un voyage passé revient. */
export function learnedPeriodText(input: {
  trip: { city: string | null; title: string };
  yearsAgo: number;
}): NotificationText {
  const when = input.yearsAgo === 1 ? "L’an dernier" : `Il y a ${input.yearsAgo} ans`;
  return {
    title: `${when} à la même époque, tu partais ${atPlace(input.trip)}`,
    body: "Un nouveau voyage en vue cette année ? Crée-le, MEMO s’occupe du carnet.",
  };
}

/** **Anniversaire** — quelques jours avant. */
export function birthdayText(): NotificationText {
  return {
    title: "Ton anniversaire approche 🎂",
    body: "Et si tu le fêtais en voyage ? Crée ton prochain carnet, MEMO le racontera avec toi.",
  };
}
