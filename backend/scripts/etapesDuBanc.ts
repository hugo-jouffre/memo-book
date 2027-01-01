import type { CompletableStep, RedactionInput } from "../src/services/redaction.js";
import { inputOf, type DateScene, type LivedPair } from "./datesDuBanc.js";
import { calendarColumn } from "../src/services/localCalendar.js";

/** La part du banc des étapes qui ne paie rien (T337-D2) ; `etapes-eval.ts` appelle le modèle. */

export interface StepExample {
  id: string;
  /** La règle que cet exemple tient, et elle seule. */
  why: string;
  transcript: string;
  /** Le numéro de l'étape complétée, 0 si le récit ouvre la sienne. */
  expected: number;
}

export interface StepScene extends Omit<DateScene, "examples"> {
  sentAt: string;
  steps: ({ number: number; place: string; title: string; text: string } & LivedPair)[];
  examples: StepExample[];
}

/**
 * Les erreurs ne se valent pas : une étape de trop se réunit à la main, un récit
 * cousu à la mauvaise étape se cherche.
 */
export type StepVerdict = "juste" | "manquée" | "à tort" | "mauvaise étape";

export function verdictDeLEtape(expected: number, got: number): StepVerdict {
  if (expected === got) return "juste";
  if (got === 0) return "manquée";
  return expected === 0 ? "à tort" : "mauvaise étape";
}

export function stepInputOf(scene: StepScene, example: StepExample): RedactionInput {
  const completable: CompletableStep[] = scene.steps.map((step, index) => ({
    number: step.number,
    placeName: step.place,
    title: step.title,
    livedFrom: step.livedFrom ? calendarColumn(step.livedFrom) : null,
    livedTo: step.livedTo ? calendarColumn(step.livedTo) : null,
    entryId: `recit-${step.number}`,
    hasQuiz: false,
    isLatest: index === scene.steps.length - 1,
  }));
  const input = inputOf(
    { ...scene, examples: [] },
    { ...example, sentAt: scene.sentAt, previous: scene.steps, expected: { livedFrom: null, livedTo: null } },
  );
  return { ...input, completable };
}
