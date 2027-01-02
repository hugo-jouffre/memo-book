import { existsSync, readFileSync, statSync } from "node:fs";
import { extname, join, resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Browser, Page } from "playwright-core";

/**
 * **Pas de carnet avec du texte brut** (Paul, 19/12/2026). Les jours 8, 9 et 12
 * du carnet de Gaëlle ont été imprimés tels que transcrits : le modèle avait
 * refusé ces pages, l'atelier ne réessayait pas, et le PDF partait quand même.
 *
 * L'atelier tourne ici en entier, dans un navigateur, sans réseau : un faux
 * modèle répond, refuse ou tombe en panne, et l'on regarde ce qui s'écrit et
 * ce qui part — ou non — à l'impression.
 */
const RACINE = resolve(import.meta.dirname, "../../..");
const TYPES: Record<string, string> = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".json": "application/json", ".woff2": "font/woff2", ".md": "text/plain" };

async function lancer(): Promise<Browser | null> {
  const { chromium } = await import("playwright-core");
  for (const options of [{}, { channel: "chrome" }]) {
    try {
      return await chromium.launch(options);
    } catch {
      // Pas ce navigateur-là : on essaie le suivant.
    }
  }
  return null;
}
const disponible = await lancer().then(async (b) => {
  await b?.close();
  return b !== null;
});

const LIEUX = ["Lisbonne", "Cadix", "Malaga"];
const AVANCEMENT = JSON.stringify({
  format: "memobook-generator",
  version: 1,
  carnet: { titre: "Croisière", destination: "Méditerranée", voyageurs: "Gaëlle, Séb", funFacts: false, quiz: false },
  etapes: LIEUX.map((lieu, i) => ({
    id: `e${i}`,
    titre: `Jour ${i + 1}`,
    lieu,
    dateDebut: `2026-11-2${i}`,
    dateFin: `2026-11-2${i}`,
    manuel: {},
    souvenirs: [{ id: `s${i}`, texte: `BRUT ${lieu} 10h00, sur le balcon`, date: `2026-11-2${i}`, heure: "10:00" }],
    photos: [],
  })),
});

type Reponse = { status: number; body: unknown; headers?: Record<string, string> };
const ecrite = (lieu: string): Reponse => ({
  status: 200,
  body: { stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify({ title: `À ${lieu}`, text: `Une belle matinée à ${lieu}.`, doubts: [] }) }] },
});
const refus: Reponse = { status: 429, body: { error: { message: "Number of request tokens has exceeded your per-minute rate limit" } } };

/**
 * La même réponse, diffusée comme l'API le fait quand la requête demande
 * `stream: true` : la rédaction et l'analyse de l'atelier le demandent depuis
 * qu'elles ont 64 000 jetons (`MAX_TOKENS_ANTHROPIC`, `moteur-navigateur.js`).
 * Une erreur (statut autre que 200) arrive toujours en JSON, avant toute
 * diffusion.
 */
const diffusee = (message: { stop_reason: string; content: { type: string; text: string }[] }): string =>
  [
    { type: "message_start", message: { id: "msg_test", type: "message" } },
    { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } },
    { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: message.content.map((b) => b.text).join("") } },
    { type: "content_block_stop", index: 0 },
    { type: "message_delta", delta: { stop_reason: message.stop_reason }, usage: { output_tokens: 1 } },
    { type: "message_stop" },
  ]
    .map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`)
    .join("");

describe.runIf(disponible)("la rédaction des pages dans l'atelier", () => {
  let browser: Browser;
  beforeAll(async () => {
    browser = (await lancer())!;
  });
  afterAll(async () => browser?.close());

  /** L'atelier ouvert sur le carnet, et ce que le faux modèle a reçu. */
  async function atelier(repondre: (lieu: string, essai: number) => Reponse) {
    const context = await browser.newContext({ locale: "fr-FR" });
    const vu = { redactions: [] as string[], analyses: 0, pdf: 0 };
    await context.route("**/*", async (route) => {
      const u = new URL(route.request().url());
      const fichier =
        u.host === "atelier.test"
          ? join(RACINE, "MemoBook Generator/public", u.pathname === "/" ? "index.html" : decodeURIComponent(u.pathname))
          : u.host === "raw.githubusercontent.com"
            ? join(RACINE, decodeURIComponent(u.pathname.split("/main/")[1] ?? "absent"))
            : "";
      if (fichier && existsSync(fichier) && statSync(fichier).isFile()) return route.fulfill({ body: readFileSync(fichier), contentType: TYPES[extname(fichier)] ?? "application/octet-stream" });
      const entetes = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };
      if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: entetes });
      if (u.host === "api.anthropic.com") {
        const corps = route.request().postDataJSON() as { system?: unknown; stream?: boolean; messages: { content: unknown }[] };
        const texte = JSON.stringify(corps.messages);
        const repondreAvec = (r: Reponse) =>
          r.status === 200 && corps.stream && typeof r.body !== "string"
            ? route.fulfill({ status: 200, headers: { ...entetes, ...r.headers }, contentType: "text/event-stream", body: diffusee(r.body as Parameters<typeof diffusee>[0]) })
            : route.fulfill({ status: r.status, headers: { ...entetes, ...r.headers }, contentType: "application/json", body: typeof r.body === "string" ? r.body : JSON.stringify(r.body) });
        // La page d'une étape cite son texte brut ; l'intro et l'analyse, non.
        const lieu = LIEUX.filter((l) => texte.includes(`BRUT ${l}`)).at(-1);
        if (corps.system && lieu) {
          vu.redactions.push(lieu);
          return repondreAvec(repondre(lieu, vu.redactions.filter((x) => x === lieu).length));
        }
        vu.analyses += 1;
        return repondreAvec({ status: 200, body: { stop_reason: "end_turn", content: [{ type: "text", text: '{"photos":[],"paragraphes":["Intro."]}' }] } });
      }
      if (u.pathname.endsWith("/create-pdf")) vu.pdf += 1;
      if (u.host.endsWith("apitemplate.io")) return route.fulfill({ status: 200, headers: entetes, contentType: "application/json", body: JSON.stringify({ status: "success", download_url: "https://atelier.test/logo-memobook.svg" }) });
      return route.abort();
    });
    const page: Page = await context.newPage();
    await page.goto("https://atelier.test/");
    await page.setInputFiles("#fichier-avancement", { name: "carnet.json", mimeType: "application/json", buffer: Buffer.from(AVANCEMENT) });
    await page.waitForFunction("etat.etapes.length === 3");
    await page.evaluate(`(() => {
      Object.assign(etat.reglages, { redaction: true, fournisseurRedaction: "anthropic", modeleRedaction: "claude-opus-5-6", fournisseurDecoupage: "anthropic", cleAnthropic: "essai", cleApitemplate: "essai" });
      etat.mode = "navigateur";
      MoteurNavigateur.PATIENCE.delais = [0.01, 0.01, 0.01, 0.01, 0.01];
      MoteurNavigateur.PATIENCE.plafond = 0.02;
    })()`);
    return { page, vu, fermer: () => context.close() };
  }
  const generer = (page: Page) =>
    page.evaluate<{ type: string; texte: string }>(`(async () => { const b = document.getElementById("btn-carnet"); b.disabled = false; await genererCarnet(b); return etat.carnetStatut || { type: "", texte: "" }; })()`);
  const recits = (page: Page) => page.evaluate<string[]>("etat.etapes.map((e) => recitDe(e))");

  it("patiente et réessaie quand le modèle refuse : toutes les pages sont écrites, le PDF part", async () => {
    const a = await atelier((lieu, essai) => (lieu !== "Lisbonne" && essai <= 2 ? refus : ecrite(lieu)));
    await generer(a.page);
    expect(await recits(a.page)).toEqual(LIEUX.map((l) => `Une belle matinée à ${l}.`));
    expect(a.vu.redactions.filter((l) => l === "Cadix")).toHaveLength(3);
    expect(a.vu.pdf).toBe(1);
    await a.fermer();
  });

  it("réessaie une réponse illisible ou coupée en route", async () => {
    const a = await atelier((lieu, essai) => {
      if (essai > 1) return ecrite(lieu);
      if (lieu === "Cadix") return { status: 200, body: { stop_reason: "end_turn", content: [{ type: "text", text: '{"title":"À Cadix","text":"Une ph' }] } };
      if (lieu === "Malaga") return { status: 200, body: { stop_reason: "max_tokens", content: [{ type: "text", text: '{"text":"Coupé."}' }] } };
      return ecrite(lieu);
    });
    await generer(a.page);
    expect(await recits(a.page)).toEqual(LIEUX.map((l) => `Une belle matinée à ${l}.`));
    await a.fermer();
  });

  it("n'imprime rien s'il manque une page, dit laquelle et pourquoi ; relancer ne refait qu'elle", async () => {
    let enPanne = true;
    const a = await atelier((lieu) => (lieu === "Cadix" && enPanne ? refus : ecrite(lieu)));
    const statut = await generer(a.page);
    expect(a.vu.pdf, "aucun PDF avec du texte brut").toBe(0);
    expect(statut.type).toBe("erreur");
    expect(statut.texte).toContain("l'étape 2 n'est pas écrite");
    expect(statut.texte).toContain("per-minute rate limit");
    // Deux passes de six essais, et l'analyse n'a pas été payée pour rien.
    expect(a.vu.redactions.filter((l) => l === "Cadix")).toHaveLength(12);
    expect(a.vu.analyses).toBe(0);

    enPanne = false;
    a.vu.redactions.length = 0;
    await generer(a.page);
    expect(a.vu.redactions).toEqual(["Cadix"]);
    expect(await recits(a.page)).toEqual(LIEUX.map((l) => `Une belle matinée à ${l}.`));
    expect(a.vu.pdf).toBe(1);
    await a.fermer();
  });

  it("n'insiste pas sur un compte sans crédit", async () => {
    const a = await atelier(() => ({ status: 400, body: { error: { message: "Your credit balance is too low" } } }));
    const statut = await generer(a.page);
    expect(statut.texte).toContain("credit balance is too low");
    expect(a.vu.redactions).toHaveLength(6);
    expect(a.vu.pdf).toBe(0);
    await a.fermer();
  });

  it("rédaction coupée : le texte brut est un choix, le carnet se fait", async () => {
    const a = await atelier(ecrite);
    await a.page.evaluate("etat.reglages.redaction = false");
    await generer(a.page);
    expect(a.vu.redactions).toEqual([]);
    expect(a.vu.pdf).toBe(1);
    await a.fermer();
  });
});
