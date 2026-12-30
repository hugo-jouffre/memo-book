import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { inputOf, verdictDeLaDate, type DateScene } from "../scripts/datesDuBanc.js";
import { buildRedactionPrompt, parseLivedDays } from "../src/services/redaction.js";

/**
 * Le banc des dates se paie : ce qui peut se vérifier sans modèle l'est ici. Une
 * réponse attendue que `parseLivedDays` refuserait compterait une faute au
 * modèle pour une erreur de l'exemple.
 */
const scene = JSON.parse(
  readFileSync(new URL("./fixtures/redaction/dates.json", import.meta.url), "utf8"),
) as DateScene;

describe("le banc des dates", () => {
  it.each(scene.examples)("$id : la réponse attendue est recevable", (example) => {
    const { memo } = inputOf(scene, example);
    const trip = { startDate: memo.startDate ?? null, endDate: memo.endDate ?? null };
    expect(parseLivedDays(example.expected, trip)).toEqual(example.expected);
  });

  it("n'a pas deux exemples du même nom", () => {
    expect(new Set(scene.examples.map((example) => example.id)).size).toBe(scene.examples.length);
  });

  it("donne au modèle le jour où l'on a parlé, dans le fuseau du voyageur", () => {
    const matin = scene.examples.find((example) => example.id === "matin-a-tokyo")!;
    expect(buildRedactionPrompt(inputOf(scene, matin))).toContain("Vocal envoyé le samedi 21 novembre 2026.");
  });

  it("distingue une date manquée d'une date fausse", () => {
    const le = (livedFrom: string | null, livedTo: string | null = null) => ({ livedFrom, livedTo });
    expect(verdictDeLaDate(le("2026-11-12"), le("2026-11-12"))).toBe("juste");
    expect(verdictDeLaDate(le("2026-11-12"), le(null))).toBe("manquée");
    expect(verdictDeLaDate(le(null), le("2026-11-12"))).toBe("inventée");
    expect(verdictDeLaDate(le("2026-11-12"), le("2026-11-13"))).toBe("fausse");
    expect(verdictDeLaDate(le("2026-11-16", "2026-11-18"), le("2026-11-16"))).toBe("fausse");
  });
});
