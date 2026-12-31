import { createRequire } from "node:module";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * **Le moteur « navigateur » de l'atelier** (`MemoBook Generator/public/moteur-navigateur.js`) :
 * la page appelle les modèles directement, avec la clé du visiteur. Testé ici
 * avec un `fetch` simulé, sans réseau ni clé.
 *
 * Le jour 8 du carnet de Gaëlle sortait « coupé avant la fin » à chaque
 * génération (Paul, 21/12/2026) : `claude-opus-5-6` réfléchit par défaut, sa
 * réflexion se compte dans `max_tokens`, et 16 000 ne suffisaient pas. La
 * rédaction et l'analyse demandent maintenant 64 000 jetons, en diffusion,
 * comme le back-end (`RECIT_MAX_TOKENS`, `redaction.ts`).
 */
const require = createRequire(import.meta.url);
type Moteur = {
  rediger: (corps: Record<string, unknown>) => Promise<Record<string, unknown>>;
  analyser: (corps: Record<string, unknown>) => Promise<Record<string, unknown>>;
  PATIENCE: { delais: number[]; plafond: number };
  MAX_TOKENS_ANTHROPIC: number;
};
let M: Moteur;

beforeAll(() => {
  // `extraireJson` et `messagesAnalyse` viennent de `partage.js`, chargé avant
  // le moteur dans la page.
  Object.assign(globalThis, require("../../MemoBook Generator/public/partage.js"));
  require("../../MemoBook Generator/public/moteur-navigateur.js");
  M = (globalThis as unknown as { MoteurNavigateur: Moteur }).MoteurNavigateur;
  // Pas d'attente entre deux essais.
  M.PATIENCE.delais = M.PATIENCE.delais.map(() => 0);
});
afterEach(() => vi.unstubAllGlobals());

/** Une réponse diffusée (Server-Sent Events), en morceaux coupés n'importe où, comme sur le réseau. */
function diffusion(texte: string, stopReason: string | null, { coupure = 7 } = {}): Response {
  const evenements = [
    { type: "message_start", message: { id: "msg_1", type: "message" } },
    { type: "content_block_start", index: 0, content_block: { type: "thinking", thinking: "" } },
    { type: "content_block_stop", index: 0 },
    { type: "content_block_start", index: 1, content_block: { type: "text", text: "" } },
    ...texte.match(/.{1,12}/gs)!.map((t) => ({ type: "content_block_delta", index: 1, delta: { type: "text_delta", text: t } })),
    { type: "content_block_stop", index: 1 },
    ...(stopReason ? [{ type: "message_delta", delta: { stop_reason: stopReason }, usage: { output_tokens: 42 } }, { type: "message_stop" }] : []),
  ];
  const brut = evenements.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join("");
  const octets = new TextEncoder().encode(brut);
  return new Response(
    new ReadableStream({
      start(controleur) {
        for (let i = 0; i < octets.length; i += coupure) controleur.enqueue(octets.slice(i, i + coupure));
        controleur.close();
      },
    }),
    { status: 200, headers: { "content-type": "text/event-stream" } },
  );
}

const page = { understanding: { heart: "la vieille ville à pied" }, title: "La vieille Lisbonne à pied", text: "On marche, on monte, on monte… Pas mal d'escaliers !", doubts: [] };
const corps = { fournisseur: "anthropic", cleAnthropic: "cle-de-test", modele: "claude-opus-5-6", systeme: "Tu es l'écrivain.", message: "Le vocal." };

describe("le moteur navigateur", () => {
  it("rédige en diffusion, avec un plafond qui laisse la place à la réflexion", async () => {
    const appels: { url: string; corps: Record<string, unknown> }[] = [];
    vi.stubGlobal("fetch", async (url: string, init: { body: string }) => {
      appels.push({ url, corps: JSON.parse(init.body) as Record<string, unknown> });
      return diffusion(JSON.stringify(page), "end_turn");
    });
    const resultat = await M.rediger(corps);
    expect(resultat).toEqual(page);
    expect(appels).toHaveLength(1);
    expect(appels[0]!.corps).toMatchObject({ model: "claude-opus-5-6", stream: true, max_tokens: 64000 });
    expect(M.MAX_TOKENS_ANTHROPIC).toBeGreaterThanOrEqual(64000);
  });

  it("analyse aussi en diffusion, au même plafond", async () => {
    let envoye: Record<string, unknown> = {};
    vi.stubGlobal("fetch", async (_url: string, init: { body: string }) => {
      envoye = JSON.parse(init.body) as Record<string, unknown>;
      return diffusion(JSON.stringify({ lieu: { nom: "Lisbonne" } }), "end_turn");
    });
    await M.analyser({ fournisseur: "anthropic", cleAnthropic: "cle-de-test", consigne: "Analyse.", images: [] });
    expect(envoye).toMatchObject({ stream: true, max_tokens: 64000 });
  });

  it("dit franchement une réponse coupée au plafond", async () => {
    vi.stubGlobal("fetch", async () => diffusion('{"title":"La vieille Lisbonne","text":"On marche', "max_tokens"));
    await expect(M.rediger(corps)).rejects.toThrow("coupée avant la fin");
  });

  it("réessaie une diffusion interrompue en route, sans fin annoncée", async () => {
    let essais = 0;
    vi.stubGlobal("fetch", async () => {
      essais += 1;
      return essais === 1 ? diffusion('{"title":"La vieille', null) : diffusion(JSON.stringify(page), "end_turn", { coupure: 3 });
    });
    expect(await M.rediger(corps)).toEqual(page);
    expect(essais).toBe(2);
  });
});
