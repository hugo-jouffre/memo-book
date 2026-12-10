import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Browser, Page } from "playwright-core";
import { croisiere } from "../croisiereDeGaelle.js";

/**
 * **La croisière en courbes** (Hugo, 10/12/2026 — retour de Gaëlle : « des
 * courbes allant de ville en ville, de manière cohérente tout au long du
 * voyage »).
 *
 * Les cartes de chapitre d'une croisière montrent toute la croisière dans le
 * même cadre, et chaque jambe y est une courbe au large — tirée de la route en
 * mer, simplifiée puis lissée. Une courbe peut couper un cap que la route
 * contournait : `courbeAuLarge` teste chaque point, et garde la ligne brisée
 * si la courbe toucherait une terre. « L'arc ne doit jamais passer à
 * l'intérieur des frontières terrestres » (Hugo, 08/12/2026).
 *
 * Ce test le vérifie sur le dessin rendu, dans le navigateur, avec les
 * contours détaillés que l'atelier charge : chaque jambe suivie point par
 * point, hors de l'approche des ports, ne tombe dans aucune terre dessinée.
 */
const require = createRequire(import.meta.url);
type Requete = { regions: string[]; cadre: number[]; points: { secondaire?: boolean }[]; courbes?: boolean };
const M = require("../../../MemoBook Generator/public/mise-en-page.js") as {
  composerJours: (etapes: unknown[], options: Record<string, unknown>) => unknown[];
};
const Carte = require("../../../MemoBook Generator/public/carte.js") as {
  renderCarteCadree: (detail: unknown, requete: unknown) => string;
};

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

const cartes = resolve(import.meta.dirname, "../../../assets/maps");
const monde = JSON.parse(readFileSync(`${cartes}/countries.json`, "utf8")) as Record<string, unknown>;
const detail = Object.fromEntries(
  ["FR", "IT", "ES", "PT", "GI", "MA", "DZ", "MC", "AD", "CH", "TN"].map((code) => [code, JSON.parse(readFileSync(`${cartes}/detail/${code}.json`, "utf8")) as unknown]),
);

/** Les cartes de chapitre de la croisière, telles que l'atelier les dessine. */
function cartesDeLaCroisiere(): { requete: Requete; svg: string }[] {
  const rendues: { requete: Requete; svg: string }[] = [];
  const recit = "Le matin nous sommes allés voir le port et nous y sommes restés longtemps, ravis de la journée. ".repeat(3);
  M.composerJours(
    croisiere.map((e, i) => ({
      titre: `Étape ${e.analyse.lieu.nom}`,
      lieu: e.analyse.lieu.nom,
      destination: "Méditerranée",
      numero: String(i + 1).padStart(2, "0"),
      lieuComplet: e.analyse.lieu.nom,
      dateLongue: "13 novembre 2026",
      recit,
      photos: [],
      analyse: { ...e.analyse, photos: [] },
    })),
    {
      contours: monde,
      dessinerCarte: (requete: Requete) => {
        rendues.push({ requete, svg: Carte.renderCarteCadree(detail, requete) });
        return "data:image/svg+xml;base64,";
      },
    },
  );
  return rendues;
}

type Jambe = { etat: string; courbe: boolean; points: number; surTerre: number };

describe.runIf(disponible)("la croisière en courbes", () => {
  let browser: Browser;
  let page: Page;
  const rendues = cartesDeLaCroisiere();

  beforeAll(async () => {
    browser = (await lancer())!;
    page = await browser.newPage({ viewport: { width: 400, height: 400 } });
  });
  afterAll(async () => {
    await browser?.close();
  });

  async function jambesDe(svg: string): Promise<{ jambes: Jambe[]; icones: number }> {
    await page.setContent(`<!doctype html><body style="margin:0">${svg}</body>`);
    await page.evaluate("globalThis.__name = (f) => f");
    return page.evaluate(() => {
      const terres = [...document.querySelectorAll<SVGPathElement>('path[stroke-dasharray="3.2 2.6"]')];
      const svgEl = document.querySelector("svg")!;
      const jambes = [...document.querySelectorAll<SVGPathElement>("path[data-jambe]")].map((p) => {
        const L = p.getTotalLength();
        const debut = p.getPointAtLength(0);
        const fin = p.getPointAtLength(L);
        let points = 0;
        let surTerre = 0;
        for (let l = 0; l <= L; l += 1) {
          const q = p.getPointAtLength(l);
          // L'approche d'un port : il est sur la côte, souvent au fond d'une baie.
          if (Math.hypot(q.x - debut.x, q.y - debut.y) < 7 || Math.hypot(q.x - fin.x, q.y - fin.y) < 7) continue;
          points += 1;
          const pt = svgEl.createSVGPoint();
          pt.x = q.x;
          pt.y = q.y;
          if (terres.some((t) => t.isPointInFill(pt))) surTerre += 1;
        }
        return { etat: p.dataset["etat"]!, courbe: /[CQ]/.test(p.getAttribute("d")!), points, surTerre };
      });
      return { jambes, icones: document.querySelectorAll("circle[r='6.20']").length };
    });
  }

  it("dessine chaque carte de chapitre en courbes, dans le même cadre", () => {
    expect(rendues.length).toBeGreaterThanOrEqual(5);
    for (const { requete } of rendues) {
      expect(requete.courbes).toBe(true);
      expect(requete.cadre).toEqual(rendues[0]!.requete.cadre);
    }
  });

  it("ne pose aucune jambe sur une terre dessinée, hors de l'approche des ports", async () => {
    for (const [i, { svg }] of rendues.entries()) {
      const { jambes } = await jambesDe(svg);
      expect(jambes.length, `carte ${i + 1}`).toBeGreaterThan(0);
      for (const [k, j] of jambes.entries()) expect(j.surTerre, `carte ${i + 1}, jambe ${k + 1}`).toBe(0);
    }
  });

  it("va d'une ville à l'autre en courbes, et ne met le bateau que sur la jambe du chapitre", async () => {
    const toutes: Jambe[] = [];
    let avecBateau = 0;
    for (const { svg, requete } of rendues) {
      const { jambes, icones } = await jambesDe(svg);
      toutes.push(...jambes);
      expect(jambes.filter((j) => j.etat === "courant").length).toBeLessThanOrEqual(1);
      // Un bateau au plus, sur la jambe qui arrive à l'escale — aucun au premier
      // chapitre, qui n'en a pas, ni sur une jambe trop courte pour le porter.
      const premier = requete.points.findIndex((p) => !p.secondaire) === 0;
      expect(icones).toBeLessThanOrEqual(premier ? 0 : 1);
      avecBateau += icones;
    }
    expect(avecBateau).toBeGreaterThanOrEqual(Math.floor((rendues.length - 1) / 2));
    // Rendu sur la croisière de Gaëlle : toutes les jambes en courbe. On tolère
    // qu'une sur dix garde sa ligne brisée, là où aucune courbe ne tiendrait.
    expect(toutes.filter((j) => j.courbe).length / toutes.length).toBeGreaterThan(0.9);
  });
});
