import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import { croisiere, etapeA, portDeCadix, trajet as trajetDeCroisiere, villes } from "./croisiereDeGaelle.js";

/**
 * Le voyage tel que les récits le racontent (`MemoBook Generator/public/voyage.js`) :
 * l'itinéraire, les moyens de transport, et les chiffres de la quatrième de
 * couverture — kilomètres, pays, villes.
 */
const require = createRequire(import.meta.url);
type Lieu = { nom: string; pays: string; lat: number; lon: number; genre?: string };
const V = require("../../MemoBook Generator/public/voyage.js") as {
  modeDe: (v: unknown) => string | null;
  familleDe: (mode: string | null) => string | null;
  distanceKm: (a: Lieu, b: Lieu) => number;
  itineraire: (etapes: unknown[]) => (Lieu & { mode: string | null; revisite: boolean })[];
  lieuxDeSejour: (etapes: unknown[]) => (Lieu & { mode: string | null; raconte: boolean; deduit?: boolean; etape: number })[];
  chiffresDuVoyage: (etapes: unknown[]) => { km: number | null; pays: string[]; villes: string[]; jambesTues: number };
  estUneCroisiere: (sejours: unknown[]) => boolean;
  nombreCourt: (n: number | null) => string;
  lieuAnnule: (nom: string, texte: string) => boolean;
  sansLieuxAnnules: <T>(analyse: T, texte: string) => T;
};

const lieu = (nom: string, pays: string, lat: number, lon: number, genre?: string): Lieu => ({
  nom,
  pays,
  lat,
  lon,
  ...(genre ? { genre } : {}),
});
const geneve = lieu("Genève", "CH", 46.2, 6.14);
const mykonos = lieu("Mykonos", "GR", 37.45, 25.33);
const paros = lieu("Paros", "GR", 37.08, 25.15);
const naoussa = lieu("Naoussa", "GR", 37.123, 25.238, "ville");
const naxos = lieu("Naxos", "GR", 37.1, 25.38);
const trajet = (depart: Lieu, arrivee: Lieu, mode: string) => ({ depart, arrivee, mode });
const trajetDe = trajetDeCroisiere as (depart: Lieu, arrivee: Lieu, mode: string) => unknown;

const etapes = [
  {
    analyse: {
      lieu: { ...paros, genre: "site" },
      lieux: [naoussa],
      trajets: [trajet(geneve, mykonos, "avion"), trajet(mykonos, paros, "ferry")],
    },
  },
  { analyse: { lieu: { ...naxos, genre: "site" }, lieux: [], trajets: [trajet(paros, naxos, "bateau")] } },
  {
    analyse: {
      lieu: { ...mykonos, genre: "site" },
      lieux: [lieu("Chora", "GR", 37.446, 25.328, "ville")],
      trajets: [trajet(naxos, mykonos, "bateau"), trajet(mykonos, geneve, "avion")],
    },
  },
];

describe("le voyage raconté", () => {
  /**
   * **Le mode est plus précis que sa famille** (Hugo, 07/12/2026). À pied, en
   * train et en voiture, c'était la même droite pleine ; la carte sait
   * maintenant les distinguer. La famille, elle, reste à trois valeurs : elle
   * commande le trait de repli et le détour des kilomètres.
   */
  it("nomme le moyen de transport, et lui donne sa famille de tracé", () => {
    const attendu: [string, string | null, string | null][] = [
      ["Vol", "avion", "avion"],
      ["ferry", "bateau", "bateau"],
      ["croisière", "bateau", "bateau"],
      ["navette maritime", "bateau", "bateau"],
      ["TGV", "train", "terre"],
      ["scooter", "voiture", "terre"],
      ["camping-car", "voiture", "terre"],
      ["autocar", "bus", "terre"],
      ["navette", "bus", "terre"],
      ["vélo", "velo", "terre"],
      ["à pied", "pied", "terre"],
      ["randonnée", "pied", "terre"],
      ["tram", "metro", "terre"],
      ["terre", "terre", "terre"],
      ["téléportation", null, null],
    ];
    for (const [dit, mode, famille] of attendu) {
      expect(V.modeDe(dit), dit).toBe(mode);
      expect(V.familleDe(V.modeDe(dit)), dit).toBe(famille);
    }
  });

  it("mesure les distances à vol d'oiseau", () => {
    // Paris – Londres : 344 km.
    expect(V.distanceKm(lieu("Paris", "FR", 48.8566, 2.3522), lieu("Londres", "GB", 51.5074, -0.1278))).toBeCloseTo(344, -1);
  });

  it("met les lieux dans l'ordre de visite, sans la maison, avec le moyen d'y arriver", () => {
    const ordre = V.itineraire(etapes);
    expect(ordre.map((l) => l.nom)).toEqual(["Mykonos", "Paros", "Naoussa", "Naxos", "Mykonos", "Chora"]);
    expect(ordre.map((l) => l.mode)).toEqual(["avion", "bateau", null, "bateau", "bateau", null]);
    expect(ordre[4]!.revisite).toBe(true);
  });

  it("ne garde, pour la carte de quatrième, que les villes ou les îles où le voyage a séjourné", () => {
    const sejours = V.lieuxDeSejour(etapes);
    // Ni Naoussa ni Chora (visités en chemin), ni la maison.
    expect(sejours.map((l) => l.nom)).toEqual(["Paros", "Naxos", "Mykonos"]);
    expect(sejours.map((l) => l.mode)).toEqual(["bateau", "bateau", "bateau"]);
  });

  it("compte les kilomètres des trajets racontés, et distingue pays et villes", () => {
    const c = V.chiffresDuVoyage(etapes);
    // Deux vols Genève – Mykonos (~1 840 km chacun) et trois traversées (~100 km).
    expect(c.km).toBeGreaterThan(3750);
    expect(c.km).toBeLessThan(3900);
    // La Suisse est la maison, pas un pays visité ; une île n'est pas une ville.
    expect(c.pays).toEqual(["GR"]);
    expect(c.villes).toEqual(["Naoussa", "Chora"]);
  });

  /**
   * Relevé sur la croisière de Gaëlle (Paul, 19/12/2026) : l'escale finit par
   * « Casa Milà → Barcelone, en bus ». L'arrivée d'un trajet n'a pas de
   * `genre` ; le lieu principal de l'étape, qui l'a, venait juste après et
   * s'écartait comme un doublon. Barcelone sortait du compte des villes.
   */
  it("compte la ville de l'étape quand son dernier trajet y revient", () => {
    const barcelone = lieu("Barcelone", "ES", 41.38, 2.17);
    const casaMila = lieu("Casa Milà", "ES", 41.395, 2.162);
    const escale = [
      { analyse: { lieu: { ...paros, genre: "site" }, lieux: [naoussa], trajets: [] } },
      { analyse: { lieu: { ...barcelone, genre: "ville" }, lieux: [{ ...casaMila, genre: "site" }], trajets: [trajet(paros, barcelone, "bateau"), trajet(casaMila, barcelone, "bus")] } },
    ];
    expect(V.chiffresDuVoyage(escale).villes).toEqual(["Naoussa", "Barcelone"]);
    // Toujours un seul passage : le lieu complété, pas répété.
    const noms = V.itineraire(escale).map((l) => l.nom);
    noms.slice(1).forEach((nom, i) => expect(nom).not.toBe(noms[i]));
  });

  it("compte la route 1,3 fois le vol d'oiseau", () => {
    const a = lieu("Lyon", "FR", 45.764, 4.8357, "ville");
    const b = lieu("Marseille", "FR", 43.2965, 5.3698, "ville");
    const c = V.chiffresDuVoyage([{ analyse: { lieu: b, lieux: [], trajets: [trajet(a, b, "train")] } }]);
    expect(c.km).toBe(Math.round(V.distanceKm(a, b) * 1.3));
  });

  /**
   * Le détour suit la **famille**, pas le mot : élargir les modes ne devait
   * pas rendre au vol d'oiseau tout ce qui n'est plus écrit « terre ».
   */
  it("applique le détour à tout ce qui va par terre, quel que soit le mode", () => {
    const a = lieu("Lyon", "FR", 45.764, 4.8357, "ville");
    const b = lieu("Marseille", "FR", 43.2965, 5.3698, "ville");
    const attendu = Math.round(V.distanceKm(a, b) * 1.3);
    for (const mode of ["train", "voiture", "bus", "velo", "pied", "metro", "terre"]) {
      const c = V.chiffresDuVoyage([{ analyse: { lieu: b, lieux: [], trajets: [trajet(a, b, mode)] } }]);
      expect(c.km, mode).toBe(attendu);
    }
    const vol = V.chiffresDuVoyage([{ analyse: { lieu: b, lieux: [], trajets: [trajet(a, b, "avion")] } }]);
    expect(vol.km).toBe(Math.round(V.distanceKm(a, b)));
  });

  it("ne compte pas de kilomètres quand le récit ne raconte aucun trajet et ne quitte pas son lieu", () => {
    expect(V.chiffresDuVoyage([{ analyse: { lieu: paros, lieux: [] } }]).km).toBeNull();
  });

  /**
   * Le dos du carnet de Gaëlle (Hugo, 09/12/2026) : deux traversées racontées
   * sur huit, et 350 km tracés « à pied » parce que le récit dit qu'on a
   * marché du port au centre de Cadix.
   */
  describe("les jambes que le récit tait", () => {
    const { lisbonne, cadix, barcelone, savone, marseille } = villes;

    it("ne prend pas le chemin du port au centre pour le trajet qui a mené à la ville", () => {
      // Le premier trajet raconté part de la maison : sans lui, Lisbonne passerait pour elle.
      const aLisbonne = etapeA(lisbonne, [trajetDe(villes.limoux, lisbonne, "avion")]);
      const sejours = V.lieuxDeSejour([aLisbonne, etapeA(cadix, [trajetDe(portDeCadix, cadix, "pied")])]);
      expect(sejours.map((l) => [l.nom, l.mode, l.raconte])).toEqual([
        ["Lisbonne", "avion", true],
        ["Cadix", null, false],
      ]);
      // Le trajet qui vient d'aussi loin que la jambe l'explique, quel que soit son rang dans le récit.
      for (const trajets of [
        [trajetDe(portDeCadix, cadix, "pied"), trajetDe(lisbonne, cadix, "bateau")],
        [trajetDe(lisbonne, cadix, "bateau"), trajetDe(portDeCadix, cadix, "pied")],
      ]) {
        const [, arrivee] = V.lieuxDeSejour([aLisbonne, etapeA(cadix, trajets)]);
        expect([arrivee!.mode, arrivee!.raconte]).toEqual(["bateau", true]);
      }
    });

    it("garde le bateau pour les traversées qu'une croisière ne raconte pas", () => {
      const sejours = V.lieuxDeSejour(croisiere);
      expect(sejours.map((l) => l.nom)).toEqual([
        "Marseille", "Savone", "Barcelone", "Gibraltar", "Lisbonne", "Cadix", "Malaga", "Ibiza", "Marseille",
      ]);
      // La première arrivée vient de la maison ; ensuite tout se fait à bord.
      expect(sejours.map((l) => l.mode)).toEqual(["voiture", ...Array<string>(8).fill("bateau")]);
      expect(sejours.map((l) => Boolean(l.deduit))).toEqual([false, false, false, true, true, true, true, true, true]);
      // Chaque séjour dit quelle étape l'ouvre : les cartes de chapitre s'y retrouvent.
      expect(sejours.map((l) => l.etape)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
    });

    it("ne déduit rien d'une seule traversée, ni dès qu'une jambe se raconte autrement", () => {
      const depart = etapeA(marseille, [trajetDe(villes.limoux, marseille, "voiture")]);
      const uneSeule = V.lieuxDeSejour([
        depart,
        etapeA(savone, [trajetDe(marseille, savone, "bateau")]),
        etapeA(barcelone),
      ]);
      expect(uneSeule.map((l) => l.mode)).toEqual(["voiture", "bateau", null]);
      const parLaRoute = V.lieuxDeSejour([
        depart,
        etapeA(savone, [trajetDe(marseille, savone, "bateau")]),
        etapeA(barcelone, [trajetDe(savone, barcelone, "bateau")]),
        etapeA(cadix, [trajetDe(barcelone, cadix, "voiture")]),
        etapeA(lisbonne),
      ]);
      expect(parLaRoute.map((l) => l.mode)).toEqual(["voiture", "bateau", "bateau", "voiture", null]);
    });

    it("compte à vol d'oiseau les jambes que le récit tait, une fois chacune", () => {
      const c = V.chiffresDuVoyage(croisiere);
      const s = V.lieuxDeSejour(croisiere);
      const racontes = V.distanceKm(villes.limoux, marseille) * 1.3 + V.distanceKm(marseille, savone) + V.distanceKm(savone, barcelone);
      // Du port au centre de Cadix : raconté, donc compté — mais pas la jambe depuis Lisbonne.
      const local = V.distanceKm(portDeCadix, cadix) * 1.3;
      const tues = [3, 4, 5, 6, 7, 8].reduce((km, i) => km + V.distanceKm(s[i - 1]!, s[i]!), 0);
      expect(c.jambesTues).toBe(6);
      expect(c.km).toBe(Math.round(racontes + local + tues));
      // 1 217 km avec les seuls trajets racontés : la croisière en fait plus de 4 000.
      expect(c.km).toBeGreaterThan(4000);
    });

    it("reconnaît une croisière : au moins trois séjours, et rien que le bateau d'un séjour à l'autre", () => {
      expect(V.estUneCroisiere(V.lieuxDeSejour(croisiere))).toBe(true);
      // Une voiture louée entre deux escales : ce n'est plus une croisière.
      const parLaRoute = [...croisiere.slice(0, 3), etapeA(cadix, [trajetDe(barcelone, cadix, "voiture")]), ...croisiere.slice(6)];
      expect(V.estUneCroisiere(V.lieuxDeSejour(parLaRoute))).toBe(false);
      // Deux séjours ne font pas une croisière, un aller-retour en ferry non plus.
      expect(V.estUneCroisiere(V.lieuxDeSejour(croisiere.slice(0, 2)))).toBe(false);
      expect(V.estUneCroisiere([])).toBe(false);
    });

    it("compte la distance entre deux séjours même quand le récit ne raconte aucun trajet", () => {
      const c = V.chiffresDuVoyage([etapeA(lisbonne), etapeA(cadix)]);
      expect(c.km).toBe(Math.round(V.distanceKm(lisbonne, cadix)));
    });
  });

  describe("un déplacement annulé (Paul, 20/12/2026)", () => {
    const marseille = lieu("Marseille", "FR", 43.3, 5.37, "ville");
    const savone = lieu("Savone", "IT", 44.31, 8.48, "ville");
    const monaco = lieu("Monaco", "MC", 43.73, 7.42);
    // Le jour 3 du carnet de Gaëlle, tel qu'il est écrit et tel que l'analyse
    // gardée dans son fichier le lisait.
    const recit = "Réveil vers huit heures dix, et on prend la matinée cool : notre excursion à Monaco a été annulée, alors plus rien ne presse. Le Costa Pacifica est à quai à côté de nous.";
    // Comme l'atelier (`etapesPourMiseEnPage`) : l'analyse passe par le filtre
    // avec le récit de son étape.
    const etapesDe = (texte: string) => [
      { analyse: { lieu: marseille, lieux: [], trajets: [trajet(marseille, savone, "bateau")] } },
      { analyse: V.sansLieuxAnnules({ lieu: savone, lieux: [monaco], trajets: [trajet(savone, monaco, "bateau")] }, texte) },
    ];

    it("ne compte ni les kilomètres ni le pays d'une excursion que le récit dit annulée", () => {
      const avec = V.chiffresDuVoyage(etapesDe(""));
      const sans = V.chiffresDuVoyage(etapesDe(recit));
      expect(avec.pays).toContain("MC");
      expect(sans.pays).not.toContain("MC");
      // Les 107 km de Savone à Monaco ne comptent plus.
      expect(Math.round(V.distanceKm(savone, monaco))).toBe(107);
      expect(avec.km).toBeGreaterThan(sans.km! + 100);
      expect(sans.km).toBe(Math.round(V.distanceKm(marseille, savone)));
      expect(V.itineraire(etapesDe(recit)).map((l) => l.nom)).not.toContain("Monaco");
    });

    it("ne retire un lieu que s'il n'est nommé qu'avec son annulation", () => {
      expect(V.lieuAnnule("Monaco", recit)).toBe(true);
      expect(V.lieuAnnule("Gibraltar", "On n'a pas pu débarquer à Gibraltar à cause du vent.")).toBe(true);
      expect(V.lieuAnnule("Monaco", "Le spectacle a été annulé, mais on a vu Monaco depuis le pont.")).toBe(false);
      expect(V.lieuAnnule("Monaco", "On prend le bateau pour Monaco, quelle journée !")).toBe(false);
      expect(V.lieuAnnule("Nice", "Le vol pour Nice a été annulé ; on a pris le train pour Nice le lendemain.")).toBe(false);
      // Le lieu de l'étape ne sort jamais, même nommé avec une annulation.
      const analyse = { lieu: savone, lieux: [], trajets: [trajet(marseille, savone, "bateau")] };
      expect(V.sansLieuxAnnules(analyse, "La visite de Savone a été annulée.")).toBe(analyse);
    });
  });

  it("écrit les grands nombres comme la quatrième", () => {
    expect(V.nombreCourt(22340)).toBe("22k");
    expect(V.nombreCourt(3900).replace(/\s/g, " ")).toBe("3 900");
    expect(V.nombreCourt(null)).toBe("—");
  });
});
