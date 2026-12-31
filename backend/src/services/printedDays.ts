import { livedDaysOf, rangedDaysOf, toldDaysOf, type LivedDaysSource, type ToldStory } from "./livedDays.js";
import { DEFAULT_TIME_ZONE, localDate, type LocalDate } from "./localCalendar.js";

/** Ce qu'il faut d'un souvenir pour savoir sous quelle journée il s'imprime. */
export interface PrintedSource extends LivedDaysSource {
  id: string;
  kind: "audio" | "text" | "photo";
  capturedAt: Date;
  stepId: string | null;
}

interface Story extends ToldStory {
  id: string;
  stepId: string | null;
}

const daysApart = (a: LocalDate, b: LocalDate) => Math.abs(Date.parse(a) - Date.parse(b));

/**
 * **La journée du carnet sous laquelle chaque souvenir s'imprime** (T337-D1).
 *
 * Le carnet prenait le premier jour de l'étape pour tous ses récits, et le jour
 * d'envoi — en heure universelle — quand l'étape n'en avait pas. Un récit du 14
 * rangé dans une étape commencée le 12 s'imprimait donc au 12, et une étape sans
 * date pouvait tomber ailleurs qu'à son rang dans l'app.
 *
 * - Un récit **daté** s'imprime à son jour ; une période, à son premier jour.
 * - Un récit **sans date** ne quitte pas son étape : il suit le récit daté qui
 *   le précède dedans, sinon le premier. Si l'étape n'en a aucun, elle s'imprime
 *   d'un bloc, là où l'app la range (`rangedDaysOf`, comme `sortSteps`).
 * - Une **photo** suit le récit de son étape qu'elle illustre, sinon celui qui
 *   raconte le jour de sa prise, sinon le plus proche.
 *
 * ⚠️ **Dans une étape sans aucun récit daté, une photo garde le jour de sa
 * prise**, comme avant, même loin de son récit. Les réunir viderait le carnet :
 * une journée ne montre qu'un nombre limité de photos quand on n'a pas choisi
 * de toutes les garder. Essayé sur quarante photos : 24 imprimées au lieu de 40.
 */
export function printedDaysOf(
  entries: readonly PrintedSource[],
  illustrates: ReadonlyMap<string, string> = new Map(),
  timeZone: string = DEFAULT_TIME_ZONE,
): Map<string, LocalDate> {
  const stories: Story[] = entries
    .filter((entry) => entry.kind !== "photo")
    .map((entry) => {
      const lived = livedDaysOf(entry);
      return {
        id: entry.id,
        stepId: entry.stepId,
        capturedAt: entry.capturedAt,
        livedFromDay: lived.from,
        livedToDay: lived.to,
      };
    })
    .sort((a, b) => a.capturedAt.getTime() - b.capturedAt.getTime());
  const ranged = rangedDaysOf(stories, timeZone);

  const byStep = new Map<string, Story[]>();
  for (const story of stories) {
    // Un récit sans étape fait la sienne à lui seul.
    const key = story.stepId ?? story.id;
    byStep.set(key, [...(byStep.get(key) ?? []), story]);
  }

  const printed = new Map<string, LocalDate>();
  for (const group of byStep.values()) {
    const firstDated = group.find((story) => story.livedFromDay);
    let day = firstDated ? ranged.get(firstDated)! : group.map((story) => ranged.get(story)!).sort()[0]!;
    for (const story of group) {
      if (story.livedFromDay) day = ranged.get(story)!;
      printed.set(story.id, day);
    }
  }

  for (const photo of entries) {
    if (photo.kind !== "photo") continue;
    const taken = localDate(photo.capturedAt, timeZone);
    const stories = (photo.stepId && byStep.get(photo.stepId)) || [];
    const group = stories.some((story) => story.livedFromDay) ? stories : [];
    const illustrated = group.find((story) => story.id === illustrates.get(photo.id));

    let nearest: { story: Story; distance: number } | null = null;
    for (const story of illustrated ? [illustrated] : group) {
      const told = story.livedFromDay ? toldDaysOf(story, timeZone) : [printed.get(story.id)!];
      const distance = Math.min(...told.map((day) => daysApart(day, taken)));
      // À égalité, le premier raconté reste.
      if (!nearest || distance < nearest.distance) nearest = { story, distance };
    }
    printed.set(photo.id, nearest ? printed.get(nearest.story.id)! : taken);
  }
  return printed;
}
