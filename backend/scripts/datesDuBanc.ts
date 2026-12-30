import type { RedactionInput } from "../src/services/redaction.js";
import { EMPTY_COHERENCE_SHEET } from "../src/services/redaction.js";
import { calendarColumn, type LocalDate } from "../src/services/localCalendar.js";

/**
 * La part du banc des dates qui ne paie rien (T337-C) : la scène, ce qu'on en
 * envoie, et le verdict. `scripts/dates-eval.ts` y ajoute l'appel au modèle.
 */

export interface LivedPair {
  livedFrom: LocalDate | null;
  livedTo: LocalDate | null;
}

export interface DateExample {
  id: string;
  /** La règle que cet exemple tient, et elle seule. */
  why: string;
  sentAt: string;
  transcript: string;
  previous: ({ title: string; place: string; text: string } & LivedPair)[];
  expected: LivedPair;
}

export interface DateScene {
  name: string;
  why: string;
  memo: { title: string; startDate: LocalDate; endDate: LocalDate; destination: string };
  timeZone: string;
  examples: DateExample[];
}

/**
 * Quatre verdicts, parce que les erreurs ne se valent pas : une date manquée
 * laisse la fiche muette, une date fausse range l'étape au mauvais endroit.
 */
export type DateVerdict = "juste" | "manquée" | "inventée" | "fausse";

export function verdictDeLaDate(expected: LivedPair, got: LivedPair): DateVerdict {
  if (expected.livedFrom === got.livedFrom && expected.livedTo === got.livedTo) return "juste";
  if (got.livedFrom === null) return "manquée";
  return expected.livedFrom === null ? "inventée" : "fausse";
}

const column = (day: LocalDate | null) => (day ? calendarColumn(day) : null);

export function inputOf(scene: DateScene, example: DateExample): RedactionInput {
  return {
    memo: {
      title: scene.memo.title,
      subtitle: null,
      authors: null,
      theme: null,
      styleKey: null,
      tripContext: [],
      startDate: calendarColumn(scene.memo.startDate),
      endDate: calendarColumn(scene.memo.endDate),
      destination: scene.memo.destination,
      narrationPace: null,
    },
    narrator: { firstName: "Léa", companions: ["Clara"] },
    entry: {
      transcript: example.transcript,
      capturedAt: new Date(example.sentAt),
      timeZone: scene.timeZone,
      placeLabel: null,
      precisions: [],
      step: null,
    },
    coherenceSheet: EMPTY_COHERENCE_SHEET,
    previous: example.previous.map((step) => ({
      capturedAt: new Date(example.sentAt),
      placeLabel: step.place,
      title: step.title,
      text: step.text,
      livedFrom: column(step.livedFrom),
      livedTo: column(step.livedTo),
    })),
  };
}
