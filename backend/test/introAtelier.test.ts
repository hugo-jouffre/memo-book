import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { renderTemplateToHtml } from "../src/services/bookPdf.js";
import { validatePayload } from "../src/services/payloadValidator.js";

/**
 * **La page d'intro, à chaque carnet** (Hugo, 10/12/2026 — retour de Gaëlle :
 * « On lui ferait pas une intro ? L'outil devrait le faire systématiquement »).
 *
 * L'atelier n'en écrivait aucune (`const intro = ""`), alors que le gabarit la
 * rend depuis toujours et que le carnet de Maÿlis l'ouvre ainsi (p.4 : deux
 * photos en hauteur, une vingtaine de lignes). Le texte vient du modèle
 * (`consigneIntro`) ; sa longueur et ses photos se décident sans modèle, ici.
 */
const require = createRequire(import.meta.url);
type Photo = { id: string; largeur: number; hauteur: number; etape?: number; analyse?: { couverture?: number; personnes?: number } };
const M = require("../../MemoBook Generator/public/mise-en-page.js") as {
  LIGNES_INTRO: number;
  SIGNES_PAR_LIGNE_INTRO: number;
  lignesIntro: (p: string[]) => number;
  ajusterIntro: (p: unknown) => string[];
  choisirPhotosIntro: (photos: Photo[], o?: { exclure?: unknown[] }) => { photos: Photo[]; disposition: string | null };
  paragraphesEnHtml: (p: string[]) => string;
};
const P = require("../../MemoBook Generator/public/partage.js") as {
  consigneIntro: (o: Record<string, unknown>) => { systeme: string; message: string };
  reglesPourIntro: (regles: string) => string;
};
const REGLES = readFileSync(resolve(import.meta.dirname, "../../agents/agent-transcription.md"), "utf8");

const phrase = "On a pris le bateau au petit matin, les valises encore pleines de sable de la veille. ";
const texteDe = (signes: number) => phrase.repeat(Math.ceil(signes / phrase.length)).slice(0, signes).trim();

describe("la longueur de l'intro", () => {
  it("tient dans la page : trois paragraphes et 18 lignes au plus, 700 signes par paragraphe", () => {
    for (const longueurs of [[1200], [900, 900], [500, 500, 500, 500], [700, 80, 40], [300, 300, 300]]) {
      const intro = M.ajusterIntro(longueurs.map(texteDe));
      expect(intro.length, String(longueurs)).toBeGreaterThan(0);
      expect(intro.length).toBeLessThanOrEqual(3);
      expect(M.lignesIntro(intro), String(longueurs)).toBeLessThanOrEqual(M.LIGNES_INTRO);
      for (const p of intro) expect(p.length).toBeLessThanOrEqual(700);
    }
  });

  it("raccourcit phrase par phrase, jamais au milieu d'une phrase", () => {
    const intro = M.ajusterIntro([texteDe(1400), "Alors, carnet ouvert."]);
    expect(intro.at(-1)).toBe("Alors, carnet ouvert.");
    for (const p of intro) expect(p).toMatch(/[.!?…]$/);
    // Ce qui tient déjà ne bouge pas.
    const court = ["On part demain.", "Cap au sud."];
    expect(M.ajusterIntro(court)).toEqual(court);
  });

  it("garde l'envoi, la dernière phrase, quand le dernier paragraphe est trop long", () => {
    const envoi = "Alors, carnet ouvert.";
    const long = `${phrase.repeat(11).trim()} ${envoi}`;
    const intro = M.ajusterIntro([texteDe(200), long]);
    expect(intro.at(-1)!.length).toBeLessThan(long.length);
    expect(intro.at(-1)!.endsWith(` ${envoi}`)).toBe(true);
    expect(M.lignesIntro(intro)).toBeLessThanOrEqual(M.LIGNES_INTRO);
  });

  it("coupe au mot, avec des points de suspension, une phrase qui ne tiendrait pas seule", () => {
    const [p] = M.ajusterIntro(["mot ".repeat(400)]);
    expect(p!.length).toBeLessThanOrEqual(700);
    expect(p).toMatch(/mot…$/);
  });

  it("nettoie ce que le modèle renvoie, et ne garde rien d'une réponse vide", () => {
    expect(M.ajusterIntro(["  Un   texte\n court.  ", "", null])).toEqual(["Un texte court."]);
    expect(M.ajusterIntro(undefined)).toEqual([]);
    expect(M.ajusterIntro("pas une liste")).toEqual([]);
  });

  it("passe le barème du back-end", () => {
    const intro = M.ajusterIntro([texteDe(800), texteDe(500), texteDe(300)]);
    const { errors } = validatePayload({ book_title: "Méditerranée", intro_text: M.paragraphesEnHtml(intro), days: [] });
    expect(errors.filter((e) => e.path.startsWith("intro_text"))).toEqual([]);
  });
});

describe("les photos de l'intro", () => {
  const photo = (id: string, format: "paysage" | "portrait", couverture: number, etape: number, personnes = 0): Photo => ({
    id,
    largeur: format === "paysage" ? 4000 : 3000,
    hauteur: format === "paysage" ? 3000 : 4000,
    etape,
    analyse: { couverture, personnes },
  });

  it("prend une photo en largeur et une en hauteur, de deux étapes différentes", () => {
    const choix = M.choisirPhotosIntro([
      photo("a", "paysage", 9, 0),
      photo("b", "portrait", 8, 0),
      photo("c", "portrait", 7, 2),
    ]);
    expect(choix.disposition).toBe("paysage-portrait");
    // La meilleure photo en hauteur est de la même étape que la première : c'est la suivante qui va.
    expect(choix.photos.map((p) => p.id)).toEqual(["a", "c"]);
  });

  it("met deux photos en hauteur côte à côte quand elles valent mieux, les voyageurs à gauche", () => {
    const choix = M.choisirPhotosIntro([
      photo("paysage", "paysage", 6, 0),
      photo("mer", "portrait", 9, 1),
      photo("nous", "portrait", 9, 3, 2),
      photo("port", "portrait", 7, 4),
    ]);
    expect(choix.disposition).toBe("portraits");
    expect(choix.photos.map((p) => p.id)).toEqual(["nous", "mer"]);
  });

  it("préfère pour la seconde un autre regard : des voyageurs d'un côté, un paysage de l'autre", () => {
    const choix = M.choisirPhotosIntro([
      photo("nous-1", "portrait", 9, 0, 2),
      photo("nous-2", "portrait", 9, 1, 2),
      photo("mer", "portrait", 9, 2),
    ]);
    expect(choix.photos.map((p) => p.id)).toEqual(["nous-1", "mer"]);
  });

  it("ne reprend jamais la photo de la couverture, ni une photo sous la note", () => {
    const photos = [photo("couv", "paysage", 10, 0), photo("faible", "portrait", 5, 1), photo("b", "portrait", 7, 2)];
    const choix = M.choisirPhotosIntro(photos, { exclure: ["couv"] });
    expect(choix).toEqual({ photos: [photos[2]], disposition: "portraits" });
    expect(M.choisirPhotosIntro([photo("x", "paysage", 4, 0)])).toEqual({ photos: [], disposition: null });
    // Sans analyse ni dimensions, rien.
    expect(M.choisirPhotosIntro([{ id: "y", largeur: 0, hauteur: 0 }]).photos).toEqual([]);
  });

  it("garde une photo seule dans la case qui lui va", () => {
    expect(M.choisirPhotosIntro([photo("a", "paysage", 8, 0)]).disposition).toBe("paysage-portrait");
    expect(M.choisirPhotosIntro([photo("a", "portrait", 8, 0), photo("b", "portrait", 8, 0)]).photos).toHaveLength(1);
  });
});

describe("la consigne de l'intro", () => {
  const consigne = () =>
    P.consigneIntro({
      regles: REGLES,
      carnet: { titre: "Méditerranée", destination: "Méditerranée", dateDebut: "2026-11-15", dateFin: "2026-11-26", jours: 12, voyageurs: ["Gaëlle", "Séb"] },
      sejours: ["Marseille", "Savone", "Barcelone"],
      pages: [
        { titre: "Le grand départ", lieu: "Marseille", texte: "On embarque à seize heures." },
        { titre: "Savone sous la pluie", lieu: "Savone", texte: "Première escale." },
      ],
      signes: (M.LIGNES_INTRO - 2) * M.SIGNES_PAR_LIGNE_INTRO,
    });

  it("donne au modèle le carnet, sa voix et toutes ses pages, dans l'ordre", () => {
    const { message } = consigne();
    expect(message).toContain("Voyageurs : Gaëlle, Séb");
    expect(message).toContain("Durée : 12 jours");
    expect(message).toContain("Itinéraire : Marseille → Savone → Barcelone");
    expect(message).toContain("## Fiche de cohérence");
    expect(message.indexOf("### 1. Le grand départ — Marseille")).toBeLessThan(message.indexOf("### 2. Savone sous la pluie — Savone"));
    expect(message).toContain("On embarque à seize heures.");
  });

  it("dit la longueur que la page tient, et la forme de la réponse", () => {
    const { message } = consigne();
    expect(message).toContain("576 à 768 signes en tout");
    expect(message.trim().endsWith('{"paragraphes":["",""]}')).toBe(true);
  });

  it("finit sur un envoi au lecteur, pas sur un détail pratique de la première page", () => {
    const { message } = consigne();
    expect(message).toContain("l'envoi, seul dans le dernier paragraphe");
    expect(message).toContain("adressées au lecteur qui ouvre le carnet");
    expect(message).toContain("l'heure du réveil");
    expect(message).not.toContain("qui ouvre sur la première étape");
  });

  it("garde des règles d'écriture ce qui vaut pour toute prose, sans le format de réponse des pages", () => {
    const { systeme } = consigne();
    const titres = systeme.split("\n").filter((l) => l.startsWith("## "));
    expect(titres.map((t) => t.slice(0, 5))).toEqual(["## 2.", "## 3.", "## 4.", "## 8."]);
    expect(systeme).toContain("ne rien inventer");
    expect(systeme).not.toMatch(/understanding|coherenceSheet/);
    expect(P.reglesPourIntro("")).toBe("");
  });
});

describe("la disposition des photos de l'intro", () => {
  const intro = (disposition?: string) =>
    renderTemplateToHtml({
      payload: {
        book_title: "Méditerranée",
        sans_couvertures: true,
        intro_text: "<p>On part.</p>",
        intro_photos: ["https://exemple.test/a.jpg", "https://exemple.test/b.jpg"],
        ...(disposition ? { intro_disposition: disposition } : {}),
        days: [],
      },
      profile: "print",
    });

  it("pose les deux photos en hauteur côte à côte sur demande, et garde sinon la disposition d'avant", () => {
    expect(intro("portraits")).toContain('class="mb-intro__photos mb-intro__photos--portraits"');
    expect(intro("paysage-portrait")).toContain('class="mb-intro__photos"');
    expect(intro()).toContain('class="mb-intro__photos"');
  });

  it("n'accepte que les deux dispositions du gabarit", () => {
    const erreurs = (d: string) =>
      validatePayload({ book_title: "x", intro_text: "<p>a</p>", intro_disposition: d, days: [] }).errors.filter((e) => e.path === "intro_disposition");
    expect(erreurs("portraits")).toEqual([]);
    expect(erreurs("paysage-portrait")).toEqual([]);
    expect(erreurs("en vrac")).toHaveLength(1);
  });
});
