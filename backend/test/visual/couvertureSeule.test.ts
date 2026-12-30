import { existsSync, readFileSync, statSync } from "node:fs";
import { extname, join, resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Browser, Page } from "playwright-core";

/**
 * **Une photo pour la couverture seulement** (30/12/2026). Pour la couverture
 * du carnet de Gaëlle, la photo de l'embarquement a son ciel prolongé : le titre
 * y passe au-dessus des visages. Cette version retouchée se choisit pour la
 * couverture, mais ne s'imprime pas dans les pages et n'entre pas dans
 * l'analyse ; la photo d'origine, elle, reste une photo du jour.
 */
const RACINE = resolve(import.meta.dirname, "../../..");
const TYPES: Record<string, string> = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".json": "application/json", ".woff2": "font/woff2", ".md": "text/plain", ".png": "image/png" };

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

/** Une petite image de 3 × 4 px, assez pour une photo du fichier. */
const PIXEL = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAMAAAAECAIAAADETxJQAAAAEElEQVR4nGP4z8AAQkwwBgAzWwP8bA9UQAAAAABJRU5ErkJggg==";
const photo = (id: string, extra: Record<string, unknown> = {}) => ({ id, nomFichier: `${id}.jpg`, legende: "", date: "2026-11-24", heure: "19:31", data: PIXEL, largeur: 300, hauteur: 400, orientation: "portrait", ...extra });
const AVANCEMENT = JSON.stringify({
  format: "memobook-generator",
  version: 1,
  carnet: { titre: "Croisière", destination: "Méditerranée", voyageurs: "Gaëlle, Séb", funFacts: false, quiz: false },
  etapes: [
    {
      id: "e1",
      titre: "Retour",
      lieu: "Marseille",
      dateDebut: "2026-11-24",
      dateFin: "2026-11-24",
      manuel: {},
      souvenirs: [{ id: "s1", texte: "On débarque à Marseille, puis le train jusqu'à Carcassonne.", date: "2026-11-24", heure: "10:00" }],
      photos: [photo("originale"), photo("ciel-prolonge", { couverture: true, couvertureSeule: true })],
    },
  ],
});

describe.runIf(disponible)("une photo pour la couverture seulement", () => {
  let browser: Browser;
  let page: Page;
  beforeAll(async () => {
    browser = (await lancer())!;
    const context = await browser.newContext({ locale: "fr-FR" });
    await context.route("**/*", async (route) => {
      const u = new URL(route.request().url());
      const local =
        u.host === "atelier.test"
          ? join(RACINE, "MemoBook Generator/public", u.pathname === "/" ? "index.html" : decodeURIComponent(u.pathname))
          : u.host === "raw.githubusercontent.com"
            ? join(RACINE, decodeURIComponent(u.pathname.split("/main/")[1] ?? "absent"))
            : "";
      if (local && existsSync(local) && statSync(local).isFile()) return route.fulfill({ body: readFileSync(local), contentType: TYPES[extname(local)] ?? "application/octet-stream" });
      return route.abort();
    });
    page = await context.newPage();
    await page.goto("https://atelier.test/");
    await page.setInputFiles("#fichier-avancement", { name: "carnet.json", mimeType: "application/json", buffer: Buffer.from(AVANCEMENT) });
    await page.waitForFunction("etat.etapes.length === 1");
  });
  afterAll(async () => browser?.close());

  it("se choisit pour la couverture", async () => {
    expect(await page.evaluate<string>("photoDuPlat('recto').id")).toBe("ciel-prolonge");
  });

  it("ne s'imprime pas dans les pages, ni dans l'introduction, et n'entre pas dans l'analyse", async () => {
    const r = await page.evaluate<{ pages: string[]; analyse: string }>(`(() => ({
      pages: etapesPourMiseEnPage((d) => d).flatMap((e) => e.photos.map((p) => p.id)),
      analyse: cleAnalyse(etat.etapes[0]),
    }))()`);
    expect(r.pages).toEqual(["originale"]);
    // La clé d'analyse ne bouge pas quand on ajoute ou retire la photo de couverture.
    const sans = await page.evaluate<string>(`(() => { const e = etat.etapes[0]; const garde = e.photos; e.photos = garde.filter((p) => !p.couvertureSeule); const cle = cleAnalyse(e); e.photos = garde; return cle; })()`);
    expect(r.analyse).toBe(sans);
  });
});
