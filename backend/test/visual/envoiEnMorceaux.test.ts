import { existsSync, mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { extname, join, resolve } from "node:path";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Browser, Page } from "playwright-core";

/**
 * **Des photos en qualité d'impression** (Paul, 21/12/2026 — « leur qualité est
 * très dégradée dans l'export de Gaëlle »).
 *
 * Les photos du fichier de Gaëlle sont ses originaux, octet pour octet. Elles
 * se dégradaient à l'envoi : l'atelier faisait tenir tout le carnet dans une
 * requête de 6 Mo, et pour 59 photos descendait jusqu'à 500 px en JPEG 0,55.
 * Il envoie maintenant les photos en 1600 px, coupe le carnet en morceaux
 * s'il le faut, et fait recoller les morceaux par `merge-pdfs`.
 *
 * L'atelier tourne ici en entier, sans réseau, devant un faux APITemplate qui
 * note tout ce qu'il reçoit.
 */
const RACINE = resolve(import.meta.dirname, "../../..");
const TYPES: Record<string, string> = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".json": "application/json", ".woff2": "font/woff2", ".md": "text/plain", ".png": "image/png" };
const PLAFOND_MORCEAU = 4.5 * 1024 * 1024;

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

/** Une photo d'appareil, 2000 × 1500, qui ne se compresse pas à rien : du grain, flouté. */
async function photo(graine: number): Promise<string> {
  const l = 600, h = 450;
  const brut = Buffer.alloc(l * h * 3);
  let x = graine * 2654435761;
  for (let i = 0; i < brut.length; i++) {
    x = (x * 1103515245 + 12345) >>> 0;
    brut[i] = x >>> 24;
  }
  const jpeg = await sharp(brut, { raw: { width: l, height: h, channels: 3 } }).resize(2000, 1500).blur(0.8).jpeg({ quality: 85 }).toBuffer();
  return `data:image/jpeg;base64,${jpeg.toString("base64")}`;
}

async function avancement(etapes: number, photosParEtape: number, carnet: Record<string, unknown> = {}): Promise<string> {
  const jours = await Promise.all(
    Array.from({ length: etapes }, async (_, i) => ({
      id: `e${i}`,
      titre: `Jour ${i + 1}`,
      lieu: `Escale ${i + 1}`,
      dateDebut: `2026-11-${10 + i}`,
      dateFin: `2026-11-${10 + i}`,
      manuel: {},
      souvenirs: [{ id: `s${i}`, texte: `Une journée à l'escale ${i + 1}, sous le soleil, et le soir sur le pont.`, date: `2026-11-${10 + i}`, heure: "10:00" }],
      photos: await Promise.all(
        Array.from({ length: photosParEtape }, async (_, k) => ({
          id: `p${i}-${k}`,
          nomFichier: `2026-11-${10 + i} 1${k}.00.00.jpg`,
          legende: "",
          date: `2026-11-${10 + i}`,
          heure: `1${k}:00`,
          data: await photo(i * 10 + k + 1),
          largeur: 2000,
          hauteur: 1500,
          orientation: "paysage",
        })),
      ),
    })),
  );
  return JSON.stringify({
    format: "memobook-generator",
    version: 1,
    carnet: { titre: "Croisière", destination: "Méditerranée", voyageurs: "Gaëlle, Séb", funFacts: false, quiz: false, ...carnet },
    etapes: jours,
  });
}

type Envoi = { taille: number; tranche?: { debut: number; tete: boolean; fin: boolean }; pages: number; photos: string[]; tete: string[]; parPage: string[][]; intercalees: boolean };

describe.runIf(disponible)("l'envoi du carnet à APITemplate", () => {
  let browser: Browser;
  beforeAll(async () => {
    browser = (await lancer())!;
  });
  afterAll(async () => browser?.close());

  async function atelier(fichier: string, { fusion = "ok" }: { fusion?: "ok" | "panne" } = {}) {
    const context = await browser.newContext({ locale: "fr-FR" });
    const vu = { envois: [] as Envoi[], fusions: [] as string[][] };
    await context.route("**/*", async (route) => {
      const u = new URL(route.request().url());
      const local =
        u.host === "atelier.test"
          ? join(RACINE, "MemoBook Generator/public", u.pathname === "/" ? "index.html" : decodeURIComponent(u.pathname))
          : u.host === "raw.githubusercontent.com"
            ? join(RACINE, decodeURIComponent(u.pathname.split("/main/")[1] ?? "absent"))
            : "";
      if (local && existsSync(local) && statSync(local).isFile()) return route.fulfill({ body: readFileSync(local), contentType: TYPES[extname(local)] ?? "application/octet-stream" });
      const entetes = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };
      if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: entetes });
      const repondre = (status: number, corps: unknown) => route.fulfill({ status, headers: entetes, contentType: "application/json", body: JSON.stringify(corps) });
      if (u.host.endsWith("apitemplate.io") && u.pathname.endsWith("/create-pdf")) {
        const brut = route.request().postData() ?? "";
        const corps = JSON.parse(brut) as { days: { photos?: (string | { url: string })[] }[]; tranche?: Envoi["tranche"] };
        const photos = corps.days.flatMap((d) => (d.photos ?? []).map((p) => (typeof p === "string" ? p : p.url)));
        vu.envois.push({
          taille: Buffer.byteLength(brut),
          tranche: corps.tranche,
          pages: corps.days.length,
          photos,
          tete: ["cover_photo", "intro_photos", "back_cover"].filter((c) => c in corps),
          parPage: corps.days.map((d) => (d.photos ?? []).map((p) => (typeof p === "string" ? p : p.url))),
          intercalees: (corps as { photos_intercalees?: boolean }).photos_intercalees === true,
        });
        return repondre(200, { status: "success", download_url: `https://pdf.test/morceau-${vu.envois.length}.pdf` });
      }
      if (u.host.endsWith("apitemplate.io") && u.pathname.endsWith("/merge-pdfs")) {
        vu.fusions.push((route.request().postDataJSON() as { urls: string[] }).urls);
        return fusion === "ok" ? repondre(200, { status: "success", primary_url: "https://pdf.test/carnet.pdf", total_pages: 12 }) : repondre(500, { status: "error", message: "merge indisponible" });
      }
      // La synchronisation du gabarit.
      if (u.host.endsWith("apitemplate.io")) return repondre(200, { status: "success" });
      return route.abort();
    });
    const page: Page = await context.newPage();
    await page.goto("https://atelier.test/");
    // Par un fichier : Playwright refuse un tampon de plus de 50 Mo.
    const chemin = join(mkdtempSync(join(tmpdir(), "atelier-")), "carnet.memobook.json");
    writeFileSync(chemin, fichier);
    await page.setInputFiles("#fichier-avancement", chemin);
    await page.waitForFunction("etat.etapes.length > 0");
    await page.evaluate(`(() => { Object.assign(etat.reglages, { redaction: false, cleApitemplate: "essai" }); })()`);
    return { page, vu, fermer: () => context.close() };
  }
  const generer = (page: Page) =>
    page.evaluate<{ statut: { type: string; texte: string }; pdf: string | null; journal: string }>(
      `(async () => { const b = document.getElementById("btn-carnet"); b.disabled = false; window.open = () => null; await genererCarnet(b); return { statut: etat.carnetStatut || { type: "", texte: "" }, pdf: etat.pdf?.url ?? null, journal: document.body.innerText }; })()`,
    );
  const coteDe = async (dataUrl: string) => {
    const m = await sharp(Buffer.from(dataUrl.split(",")[1]!, "base64")).metadata();
    return Math.max(m.width ?? 0, m.height ?? 0);
  };

  it("un carnet trop lourd pour une requête part en morceaux, photos en 1600 px, recollés dans l'ordre", async () => {
    const { page, vu, fermer } = await atelier(await avancement(6, 4));
    try {
      const { statut, pdf } = await generer(page);
      expect(statut.type, statut.texte).not.toBe("erreur");
      expect(vu.envois.length).toBeGreaterThan(1);

      // Chaque morceau tient sous le plafond, et ils couvrent les pages du carnet, une fois chacune, dans l'ordre.
      for (const e of vu.envois) expect(e.taille).toBeLessThanOrEqual(PLAFOND_MORCEAU);
      let rang = 0;
      for (const [k, e] of vu.envois.entries()) {
        expect(e.tranche).toEqual({ debut: rang, tete: k === 0, fin: k === vu.envois.length - 1 });
        rang += e.pages;
      }
      // La couverture et l'introduction ne voyagent qu'avec le premier, la quatrième qu'avec le dernier.
      for (const e of vu.envois.slice(1)) expect(e.tete).not.toContain("intro_photos");
      for (const e of vu.envois.slice(0, -1)) expect(e.tete).not.toContain("back_cover");

      // Toutes les photos, en qualité d'impression : 1600 px de grand côté, plus 500.
      const photos = vu.envois.flatMap((e) => e.photos).filter((p) => p.startsWith("data:image/jpeg"));
      expect(photos.length).toBe(24);
      for (const p of photos) expect(await coteDe(p)).toBe(1600);

      expect(vu.fusions).toEqual([vu.envois.map((_, k) => `https://pdf.test/morceau-${k + 1}.pdf`)]);
      expect(pdf).toBe("https://pdf.test/carnet.pdf");
    } finally {
      await fermer();
    }
  });

  it("un carnet qui tient dans une requête part entier, sans tranche ni assemblage", async () => {
    const { page, vu, fermer } = await atelier(await avancement(2, 1));
    try {
      const { statut, pdf } = await generer(page);
      expect(statut.type, statut.texte).not.toBe("erreur");
      expect(vu.envois).toHaveLength(1);
      expect(vu.envois[0]!.tranche).toBeUndefined();
      expect(vu.fusions).toEqual([]);
      expect(pdf).toBe("https://pdf.test/morceau-1.pdf");
      for (const p of vu.envois[0]!.photos.filter((x) => x.startsWith("data:image/jpeg"))) expect(await coteDe(p)).toBe(1600);
    } finally {
      await fermer();
    }
  });

  it("si l'assemblage échoue, le dit et garde les liens des morceaux", async () => {
    const { page, vu, fermer } = await atelier(await avancement(6, 4), { fusion: "panne" });
    try {
      const { statut, pdf, journal } = await generer(page);
      expect(statut.type).toBe("erreur");
      expect(statut.texte).toMatch(/morceaux du carnet sont prêts, mais leur assemblage a échoué/);
      expect(pdf).toBeNull();
      for (const k of vu.envois.keys()) expect(journal).toContain(`https://pdf.test/morceau-${k + 1}.pdf`);
    } finally {
      await fermer();
    }
  });

  it("toutes les photos au fil du récit : aucune écartée, chacune à la taille de sa case (30/12/2026)", async () => {
    const { page, vu, fermer } = await atelier(await avancement(1, 12, { photos: "intercalees" }));
    try {
      const { statut } = await generer(page);
      expect(statut.type, statut.texte).not.toBe("erreur");
      const pages = vu.envois.flatMap((e) => e.parPage);
      expect(pages.flat().filter((p) => p.startsWith("data:image/jpeg"))).toHaveLength(12);
      expect(vu.envois.every((e) => e.intercalees)).toBe(true);
      // 1600 px seule sur sa page, 1500 à deux, 1300 à trois, 1100 à partir de quatre.
      const attendu = (n: number) => (n >= 4 ? 1100 : n === 3 ? 1300 : n === 2 ? 1500 : 1600);
      for (const photos of pages) for (const p of photos) expect(await coteDe(p)).toBe(attendu(photos.length));
      expect(pages.some((photos) => photos.length >= 4)).toBe(true);
    } finally {
      await fermer();
    }
  });
});
