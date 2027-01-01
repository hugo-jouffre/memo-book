import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { stepInputOf, verdictDeLEtape, type StepScene } from "../scripts/etapesDuBanc.js";
import { completableStepsOf } from "../src/jobs/redact.js";
import { buildRedactionPrompt, completedStepOf, RECIT_SCHEMA, type CompletableStep } from "../src/services/redaction.js";

/**
 * **Un récit complète la bonne étape, même ancienne** (T337-D2). Il ne pouvait
 * rejoindre que le récit envoyé juste avant : « j'ai oublié de dire qu'à
 * Kyoto… », dit trois étapes plus tard, en ouvrait une de plus.
 */
const day = (iso: string) => new Date(`${iso}T00:00:00Z`);

const step = (over: Partial<CompletableStep> = {}): CompletableStep => ({
  number: 2,
  placeName: "Nikko",
  title: "Les temples",
  livedFrom: day("2026-11-12"),
  livedTo: null,
  entryId: "nikko",
  hasQuiz: false,
  isLatest: false,
  ...over,
});
const told = (from: string | null, to: string | null = null) => ({ from: from ? day(from) : null, to: to ? day(to) : null });

describe("l'étape complétée se vérifie", () => {
  it("accepte une étape de la liste, le même jour ou sans jour connu", () => {
    expect(completedStepOf(2, [step()], told("2026-11-12"))?.entryId).toBe("nikko");
    expect(completedStepOf(2, [step()], told(null))?.entryId).toBe("nikko");
    expect(completedStepOf(2, [step({ livedFrom: null })], told("2026-11-20"))?.entryId).toBe("nikko");
  });

  it("refuse zéro, et un numéro qui n'existe pas", () => {
    expect(completedStepOf(0, [step()], told(null))).toBeNull();
    expect(completedStepOf(7, [step()], told(null))).toBeNull();
  });

  it("refuse deux jours connus qui se contredisent", () => {
    expect(completedStepOf(2, [step()], told("2026-11-13"))).toBeNull();
    expect(completedStepOf(2, [step()], told("2026-11-10", "2026-11-11"))).toBeNull();
  });

  it("compare des périodes entières", () => {
    const sejour = step({ livedTo: day("2026-11-15") });
    expect(completedStepOf(2, [sejour], told("2026-11-14"))).not.toBeNull();
    expect(completedStepOf(2, [sejour], told("2026-11-15", "2026-11-17"))).not.toBeNull();
    expect(completedStepOf(2, [sejour], told("2026-11-16"))).toBeNull();
  });
});

describe("les étapes proposées à l'écrivain", () => {
  const row = (id: string, number: number, over: Record<string, unknown> = {}) => ({
    id,
    stepId: `etape-${number}`,
    pinnedStepId: null,
    suggestedTitle: `Titre ${id}`,
    quizQuestion: null,
    step: { number, placeName: null, livedFromDay: null, livedToDay: null },
    ...over,
  });

  it("en donne une ligne par étape, dans l'ordre du voyage, avec son premier récit", () => {
    const steps = completableStepsOf([row("a", 2), row("b", 2, { quizQuestion: "Où ?" }), row("c", 1)]);
    expect(steps.map((s) => [s.number, s.entryId, s.hasQuiz, s.isLatest])).toEqual([
      [1, "c", false, true],
      [2, "a", true, false],
    ]);
  });

  it("ne s'ancre pas à un récit déplacé à la main", () => {
    expect(completableStepsOf([row("venu", 1, { pinnedStepId: "etape-1" }), row("chez-lui", 1)])[0]?.entryId).toBe("chez-lui");
    expect(completableStepsOf([row("venu", 1, { pinnedStepId: "etape-1" })])).toEqual([]);
  });

  it("oublie un récit qui n'a pas encore d'étape", () => {
    expect(completableStepsOf([row("neuf", 1, { stepId: null, step: null })])).toEqual([]);
  });
});

describe("ce que l'écrivain reçoit et rend", () => {
  const scene = JSON.parse(
    readFileSync(new URL("./fixtures/redaction/etapes.json", import.meta.url), "utf8"),
  ) as StepScene;
  const example = scene.examples[0]!;

  it("lit toutes les étapes, une ligne chacune", () => {
    const prompt = buildRedactionPrompt(stepInputOf(scene, example));
    expect(prompt).toContain("- Étape 2 — Nikko — jeudi 12 novembre 2026 (2026-11-12) — « Les temples dans la brume »\n");
    expect(prompt).toContain("« Dotonbori la nuit » — la dernière racontée");
  });

  it("ne reçoit pas de liste vide au premier récit", () => {
    expect(buildRedactionPrompt({ ...stepInputOf(scene, example), completable: [] })).not.toContain("Les étapes du carnet");
  });

  /** Ce bloc a déjà dépassé la grammaire compilée : un entier y remplace le booléen, rien de plus. */
  it("ne rend qu'un entier, à la place de l'ancien champ", () => {
    const properties = RECIT_SCHEMA.properties as Record<string, { type?: string }>;
    expect(properties["completesStep"]?.type).toBe("integer");
    expect(properties).not.toHaveProperty("continuesPrevious");
    expect(Object.keys(properties)).toHaveLength(11);
  });

  it("n'a au banc que des réponses attendues possibles", () => {
    const numbers = [0, ...scene.steps.map((s) => s.number)];
    expect(scene.examples.every((e) => numbers.includes(e.expected))).toBe(true);
    expect(new Set(scene.examples.map((e) => e.id)).size).toBe(scene.examples.length);
    expect([verdictDeLEtape(2, 2), verdictDeLEtape(2, 0), verdictDeLEtape(0, 2), verdictDeLEtape(2, 3)]).toEqual([
      "juste",
      "manquée",
      "à tort",
      "mauvaise étape",
    ]);
  });
});
