import { addDays, calendarDate, DEFAULT_TIME_ZONE, localDate, type LocalDate } from "./localCalendar.js";
import { MAX_MOMENTS } from "./redaction.js";

/**
 * **Les jours qu'un souvenir raconte** — ceux que la rédaction a compris, ou
 * ceux que le voyageur a fixés lui-même (T288).
 *
 * Deux paires de colonnes vivent côte à côte sur `entries` : `livedFromDay` et
 * `livedToDay`, remplis par la rédaction quand le récit dit un jour (T308), et
 * `pinnedLivedFromDay` / `pinnedLivedToDay`, écrits à la main depuis la fiche.
 * La main gagne, et `null` rend la parole au modèle — c'est tout ce que fait
 * cette fonction, et c'est pour qu'elle soit **le seul** endroit où la règle
 * s'écrit.
 *
 * ⚠️ La paire est indivisible : une main qui dit « le 12 seulement » doit
 * effacer la fin que le modèle avait mise, sans quoi on lirait « du 12 au 15 »
 * en ayant corrigé le départ. C'est donc `pinnedLivedFromDay` seul qui décide
 * de laquelle des deux paires on lit.
 */
export interface LivedDaysSource {
  livedFromDay: Date | null;
  livedToDay: Date | null;
  pinnedLivedFromDay?: Date | null;
  pinnedLivedToDay?: Date | null;
}

export function livedDaysOf(entry: LivedDaysSource): { from: Date | null; to: Date | null } {
  if (entry.pinnedLivedFromDay) {
    return { from: entry.pinnedLivedFromDay, to: entry.pinnedLivedToDay ?? null };
  }
  return { from: entry.livedFromDay, to: entry.livedToDay };
}

/** Le plus grand écart entre midi UTC d'un jour et une heure de ce jour, tous fuseaux confondus. */
const DAY_REACH_MS = 24 * 60 * 60 * 1000;

/**
 * **Le jour qu'on connaissait avant que la rédaction ne lise** (T337-A) — ou
 * `null`, et c'est le cas courant.
 *
 * Deux chemins savent de quel jour un récit parle sans avoir à le déduire :
 * la journée manquante que le voyageur a accepté de raconter (`converse.ts`),
 * et la part d'un vocal découpé qui disait son jour (`entrySplit.ts`). Tous
 * deux posent le souvenir à une **heure ronde** de ce jour-là — midi, ou celle
 * du moment de journée — et y écrivent `livedFromDay`. C'est à cela qu'on les
 * reconnaît : un vocal ordinaire porte l'instant où l'on a parlé.
 *
 * ⚠️ On ne lit pas `livedFromDay` seul : il porte aussi ce qu'une rédaction
 * **précédente** a compris, et « Ré-analyser » doit pouvoir s'en défaire.
 *
 * Sans fuseau, et c'est voulu : celui du voyageur a pu changer depuis. D'où le
 * quart d'heure (tous les fuseaux en sont des multiples) plutôt que l'heure.
 */
export function knownDayOf(entry: { capturedAt: Date; livedFromDay: Date | null }): LocalDate | null {
  if (!entry.livedFromDay) return null;
  const sinceQuarter = entry.capturedAt.getTime() % (15 * 60 * 1000);
  // Une seconde par rang : l'ordre des parts d'un même récit (`momentInstants`).
  if (sinceQuarter % 1_000 !== 0 || sinceQuarter >= MAX_MOMENTS * 1_000) return null;
  const noon = entry.livedFromDay.getTime() + DAY_REACH_MS / 2;
  if (Math.abs(entry.capturedAt.getTime() - noon) > DAY_REACH_MS) return null;
  return calendarDate(entry.livedFromDay);
}

/** Ce qu'il faut d'un récit pour savoir de quels jours il parle, la main du voyageur déjà comprise. */
export interface ToldStory {
  capturedAt: Date;
  livedFromDay: Date | null;
  livedToDay: Date | null;
}

/** Au-delà, une période est une erreur de lecture : on n'en déroule pas les jours. */
const MAX_PERIOD_DAYS = 400;

/**
 * **Les journées qu'un récit raconte** (T337-B) : le jour vécu, ou chaque jour
 * de la période. Faute de le savoir, celui de l'envoi — un récit sans date
 * raconte le plus souvent sa journée, et MEMO n'a pas à réclamer un jour qu'on
 * vient peut-être de lui dire.
 */
export function toldDaysOf(story: ToldStory, timeZone: string = DEFAULT_TIME_ZONE): LocalDate[] {
  if (!story.livedFromDay) return [localDate(story.capturedAt, timeZone)];
  const from = calendarDate(story.livedFromDay);
  const to = story.livedToDay ? calendarDate(story.livedToDay) : from;
  const days = [from];
  for (let day = addDays(from, 1); day <= to && days.length < MAX_PERIOD_DAYS; day = addDays(day, 1)) {
    days.push(day);
  }
  return days;
}

/**
 * **Le jour où chaque récit se range** (T337-B).
 *
 * - Un récit daté se range à son jour vécu.
 * - Un récit sans date suit le récit **daté** envoyé juste avant lui, le même
 *   jour : quelqu'un qui rattrape trois semaines d'un coup les raconte à la
 *   suite, et n'en date pas chacune. Sur un vrai carnet, deux récits envoyés
 *   entre le 14 et le 17 novembre se seraient rangés sinon à leur jour
 *   d'envoi, après le 3 décembre.
 * - Sinon, il reste à son jour d'envoi.
 *
 * ⚠️ C'est une **place**, pas une date : rien de tout ça ne s'affiche. Un récit
 * qui n'a pas dit son jour n'en montre toujours aucun (T308).
 */
export function rangedDaysOf<Story extends ToldStory>(
  stories: readonly Story[],
  timeZone: string = DEFAULT_TIME_ZONE,
): Map<Story, LocalDate> {
  const ranged = new Map<Story, LocalDate>();
  let last: { sentOn: LocalDate; day: LocalDate } | null = null;
  for (const story of [...stories].sort((a, b) => a.capturedAt.getTime() - b.capturedAt.getTime())) {
    const sentOn = localDate(story.capturedAt, timeZone);
    if (story.livedFromDay) {
      last = { sentOn, day: calendarDate(story.livedFromDay) };
      ranged.set(story, last.day);
    } else {
      ranged.set(story, last?.sentOn === sentOn ? last.day : sentOn);
    }
  }
  return ranged;
}
