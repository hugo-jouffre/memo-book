import { describe, expect, it } from "vitest";
import { texteDeLaReponse } from "./reponseClaude.js";

const texte = (text: string) => ({ type: "text", text });

describe("texteDeLaReponse", () => {
  it("lit le texte après la réflexion", () => {
    const content = [{ type: "thinking" }, texte('{"a":1}')];
    expect(texteDeLaReponse({ stop_reason: "end_turn", content })).toBe('{"a":1}');
  });

  it("lit le dernier bloc : le premier peut être inachevé", () => {
    const content = [texte('{"a":'), { type: "thinking" }, texte('{"a":1}')];
    expect(texteDeLaReponse({ stop_reason: "end_turn", content })).toBe('{"a":1}');
  });

  it("jette une réponse hors format, même lisible", () => {
    expect(() =>
      texteDeLaReponse({ stop_reason: "schema_enforcement_failed", content: [texte('{"a":1}')] }),
    ).toThrow(/format/);
  });

  it("lève quand il n'y a que de la réflexion", () => {
    expect(() => texteDeLaReponse({ stop_reason: "end_turn", content: [{ type: "thinking" }] })).toThrow(
      /aucun texte/,
    );
  });
});
