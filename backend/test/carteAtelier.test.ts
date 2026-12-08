import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  CADRE_MIN_VILLE,
  expandMaps,
  renderFramedMapSvg,
  renderMapSvg,
  requeteOverpass,
  type TransportMode,
  voyageFrame,
} from "../src/services/mapSvg.js";

/**
 * L'atelier dessine ses cartes de chapitre lui-même (`MemoBook Generator/public/carte.js`),
 * parce qu'il envoie son payload à APITemplate sans passer par le back-end.
 * C'est une recopie de `mapSvg.ts` : ce test garde les deux identiques.
 */
const require = createRequire(import.meta.url);
const carte = require("../../MemoBook Generator/public/carte.js") as {
  renderMapSvg: (contours: unknown, request: unknown) => string;
  renderCarteCadree: (detail: unknown, request: unknown) => string;
  requeteOverpass: (vue: [number, number, number, number]) => string;
};
const detail = (code: string) =>
  JSON.parse(readFileSync(resolve(import.meta.dirname, `../../assets/maps/detail/${code}.json`), "utf8")) as {
    name: string;
    bbox: [number, number, number, number];
    rings: [number, number][][];
  };
const miseEnPage = require("../../MemoBook Generator/public/mise-en-page.js") as {
  cadreDuVoyage: (lieux: unknown[], pays: string, contours: unknown) => number[] | null;
};
const cyclades = [
  { label: "Paros", lat: 37.08, lon: 25.15 },
  { label: "Naxos", lat: 37.1, lon: 25.38 },
  { label: "Ios", lat: 36.73, lon: 25.28 },
  { label: "Mykonos", lat: 37.45, lon: 25.33 },
];
const contours = JSON.parse(
  readFileSync(resolve(import.meta.dirname, "../../assets/maps/countries.json"), "utf8"),
) as unknown;

describe("carte de chapitre de l'atelier", () => {
  it("dessine la même carte que le back-end", () => {
    const request = {
      regions: ["GR", "TR"],
      points: [
        { label: "Paros", lat: 37.08, lon: 25.15 },
        { label: "Athènes", lat: 37.98, lon: 23.73 },
      ],
    };
    expect(carte.renderMapSvg(contours, request)).toBe(renderMapSvg(request));
  });

  /**
   * **Chaque moyen de transport a son trait** (Hugo, 07/12/2026). À pied, en
   * train et en voiture, c'était la même droite pleine. Ce test fixe le trait
   * de chacun, et vérifie que les deux moteurs restent d'accord.
   */
  /**
   * **Le pays du chapitre se distingue de ses voisins** (Hugo, 07/12/2026).
   * `detail` porte les contours de tous les pays du voyage : sur la carte de
   * Lisbonne de la V3, l'Espagne était remplie du même gris que le Portugal
   * et coupée net par le cadre — les deux se lisaient comme une seule masse
   * terminée par un carré, et Hugo y a vu l'Espagne et le Maroc.
   */
  it("ne remplit que le pays du chapitre, et laisse ses voisins en trait léger", () => {
    const pays = { PT: detail("PT"), ES: detail("ES") };
    const points = [{ label: "Lisbonne", lat: 38.72, lon: -9.14 }];
    // Le cadre du Portugal entier, comme la première carte d'un séjour :
    // c'est là que l'Espagne entre dans la vue.
    const cadre: [number, number, number, number] = [-9.83, 36.54, -6.09, 42.58];
    const svg = carte.renderCarteCadree(pays, { cadre, points, regions: ["PT"] });
    expect(svg).toBe(renderFramedMapSvg(pays, { cadre, points, regions: ["PT"] }));

    const chemins = [...svg.matchAll(/<path d="M[^"]+" fill="([^"]*)"[^>]*stroke-opacity="([^"]*)"/g)];
    expect(chemins.length).toBeGreaterThan(1);
    const pleins = chemins.filter(([, fill]) => fill !== "none");
    const traits = chemins.filter(([, fill]) => fill === "none");
    expect(pleins.length, "le pays du chapitre est rempli").toBeGreaterThan(0);
    expect(traits.length, "le voisin ne l'est pas").toBeGreaterThan(0);
    for (const [, , opacite] of pleins) expect(opacite).toBe("1");
    for (const [, , opacite] of traits) expect(opacite).toBe("0.4");

    // Sans `regions`, rien ne dit quel pays est le sujet : tout reste rempli,
    // comme avant — une carte dessinée hors chapitre ne change pas d'allure.
    const sansSujet = carte.renderCarteCadree(pays, { cadre, points });
    expect(sansSujet).not.toContain('fill="none" stroke="#19532b"');
  });

  /**
   * **Les régions d'un pays** (Hugo, 07/12/2026) : « quand c'est un pays, il
   * faudrait qu'il y ait au moins les régions ». Elles viennent de
   * `assets/maps/regions/`, préparées par `build-map-regions.ts`, et ne se
   * posent que sur une carte de pays — à l'échelle d'une ville, une limite
   * administrative ne dit rien que les rues ne disent mieux.
   */
  it("pose les limites de région sur une carte de pays, jamais sur une carte de ville", () => {
    const limites = (
      JSON.parse(
        readFileSync(resolve(import.meta.dirname, "../../assets/maps/regions/PT.json"), "utf8"),
      ) as { rings: [number, number][][] }
    ).rings;
    expect(limites.length).toBeGreaterThan(1);
    const pays = { PT: detail("PT") };
    const points = [{ label: "Lisbonne", lat: 38.72, lon: -9.14 }];
    const cadre: [number, number, number, number] = [-9.83, 36.54, -6.09, 42.58];

    const compte = (svg: string) => (svg.match(/stroke-opacity="0\.22"/g) ?? []).length;
    const sans = carte.renderCarteCadree(pays, { cadre, points, regions: ["PT"] });
    const avec = carte.renderCarteCadree(pays, { cadre, points, regions: ["PT"], limites });
    expect(compte(sans)).toBe(0);
    expect(compte(avec)).toBeGreaterThan(5);
    expect(avec).toBe(renderFramedMapSvg(pays, { cadre, points, regions: ["PT"], limites }));

    // Une carte de ville garde ses rues et laisse les régions dehors.
    const enVille = carte.renderCarteCadree(pays, {
      cadre: [-9.17, 38.69, -9.11, 38.75],
      points,
      regions: ["PT"],
      limites,
      ville: true,
    });
    expect(compte(enVille)).toBe(0);
  });

  /**
   * **Les petites rues d'une ville** (Hugo, 07/12/2026). Elles ne manquaient
   * pas au dessin : la requête ne les demandait pas, et `RANGS_ROUTE` les
   * aurait écartées de toute façon. Mesuré sur Lisbonne, vue de 0,06° : tout
   * dessiner porte le SVG de 50 à 121 Ko, et le payload est plafonné à
   * 0,9 Mo — au-delà, l'atelier dégrade la compression des photos. D'où le
   * seuil de zoom et la longueur minimale.
   */
  describe("les rues de desserte (07/12/2026)", () => {
    it("ne les demande qu'une fois la vue assez serrée", () => {
      const large = carte.requeteOverpass([-9.5, 38.4, -8.7, 39.0]);
      const serree = carte.requeteOverpass([-9.16, 38.7, -9.12, 38.74]);
      expect(large).not.toContain("residential");
      expect(serree).toContain("residential");
      expect(serree).toContain("pedestrian");
      // Les deux moteurs posent la même question à OpenStreetMap.
      expect(serree).toBe(requeteOverpass([-9.16, 38.7, -9.12, 38.74]));
    });

    it("laisse de côté celles qui seraient plus courtes que trois millimètres", () => {
      const pays = { PT: detail("PT") };
      const points = [{ label: "Lisbonne", lat: 38.72, lon: -9.14 }];
      const cadre: [number, number, number, number] = [-9.17, 38.69, -9.11, 38.75];
      // Deux rues de desserte au même endroit : une longue, une minuscule.
      const rue = (lon2: number) => ({ rang: 4, trace: [[-9.14, 38.72], [lon2, 38.72]] as [number, number][] });
      const avec = (routes: unknown[]) =>
        carte.renderCarteCadree(pays, {
          cadre,
          points,
          regions: ["PT"],
          ville: true,
          rues: { routes, coursDEau: [], plansDEau: [] },
        });
      const longue = avec([rue(-9.125)]);
      const courte = avec([rue(-9.1398)]);
      expect(longue).toContain('stroke-opacity="0.16"');
      expect(courte).not.toContain('stroke-opacity="0.16"');
      expect(longue).toBe(
        renderFramedMapSvg(pays, {
          cadre,
          points,
          regions: ["PT"],
          ville: true,
          rues: { routes: [rue(-9.125)], coursDEau: [], plansDEau: [] },
        }),
      );
    });
  });

  /**
   * **Le petit bateau à mi-chemin** (Hugo, 07/12/2026). Posé à mi-*longueur*
   * de la jambe et non au milieu de ses extrémités : une traversée qui
   * contourne l'Ibérie n'a pas son milieu sur la corde. Rien sous 26 pt, où
   * le dessin cognerait les pastilles.
   */
  it("pose le dessin du moyen de transport au milieu de la jambe", () => {
    const pays = { PT: detail("PT") };
    const cadre: [number, number, number, number] = [-9.83, 36.54, -6.09, 42.58];
    const carteAvec = (mode: TransportMode, lat = 41.5) => {
      const points = [
        { label: "Lisbonne", lat: 38.72, lon: -9.14 },
        { label: "Porto", lat, lon: -8.61, mode },
      ];
      return carte.renderCarteCadree(pays, { cadre, points, regions: ["PT"] });
    };
    const bateau = carteAvec("bateau");
    expect(bateau).toContain('d="M2.4 9.6h11.2');
    expect(bateau).toContain('fill="#fbf8f4" stroke="#f86015" stroke-width="0.7"');
    expect(carteAvec("avion")).toContain('d="M8 1.6c.8 0');
    // La marche, le car et le métro n'ont pas de dessin : leur trait les dit.
    expect(carteAvec("pied")).not.toContain('fill-rule="evenodd"');
    // Une jambe trop courte n'en porte pas : le dessin cognerait les pastilles.
    expect(carteAvec("bateau", 38.85)).not.toContain('d="M2.4 9.6h11.2');
    // Et les deux moteurs posent le même dessin au même endroit.
    const points = [
      { label: "Lisbonne", lat: 38.72, lon: -9.14 },
      { label: "Porto", lat: 41.5, lon: -8.61, mode: "bateau" as TransportMode },
    ];
    expect(bateau).toBe(renderFramedMapSvg(pays, { cadre, points, regions: ["PT"] }));
  });

  it("donne son trait à chaque moyen de transport", () => {
    const pays = { FR: detail("FR") };
    const traitDe = (mode: TransportMode | null) => {
      const points = [
        { label: "Lyon", lat: 45.76, lon: 4.84 },
        { label: "Marseille", lat: 43.3, lon: 5.37, mode },
      ];
      const request = { cadre: voyageFrame(points, "FR")!, points };
      const svg = carte.renderCarteCadree(pays, request);
      expect(svg, String(mode)).toBe(renderFramedMapSvg(pays, request));
      // Le trajet est le seul chemin tracé à la couleur des pastilles.
      const chemin = [...svg.matchAll(/<path [^>]*stroke="#f86015"[^>]*\/>/g)].at(-1)?.[0] ?? "";
      return {
        tirets: chemin.match(/stroke-dasharray="([^"]+)"/)?.[1] ?? null,
        courbe: /d="M[^"]*Q/.test(chemin),
      };
    };
    expect(traitDe("avion")).toEqual({ tirets: "1.4 1.8", courbe: true });
    expect(traitDe("bateau")).toEqual({ tirets: "2 2", courbe: false });
    expect(traitDe("train")).toEqual({ tirets: "3.2 1.2", courbe: false });
    expect(traitDe("velo")).toEqual({ tirets: "1.6 1.4", courbe: false });
    expect(traitDe("pied")).toEqual({ tirets: "0.6 1.2", courbe: false });
    // La voiture, le car et le métro suivent une route qu'on ne sait pas
    // encore tracer : trait plein, comme « terre » avant eux.
    for (const mode of ["voiture", "bus", "metro", "terre"] as TransportMode[]) {
      expect(traitDe(mode), mode).toEqual({ tirets: null, courbe: false });
    }
  });

  it("dessine les étapes parcourues en petit, sans nom, reliées par le trajet", () => {
    const svg = carte.renderMapSvg(contours, {
      regions: ["GR"],
      points: [
        { label: "Paros", lat: 37.08, lon: 25.15, secondaire: true },
        { label: "Naxos", lat: 37.1, lon: 25.38 },
      ],
    });
    expect(svg).toContain("<polyline");
    expect(svg).not.toContain(">Paros<");
    expect(svg).toContain(">Naxos<");
  });

  it("cadre la carte sur la zone du voyage, avec les petites îles", () => {
    const request = {
      cadre: [24.9, 36.5, 25.7, 37.6],
      points: [
        { label: "Paros", lat: 37.08, lon: 25.15, secondaire: true },
        { label: "Ios", lat: 36.73, lon: 25.28 },
      ],
    };
    const svg = carte.renderCarteCadree({ GR: detail("GR"), TR: detail("TR") }, request);
    // Les Cyclades : une vingtaine d'îles là où la carte du pays n'en a aucune.
    expect((svg.match(/<path d=/g) ?? []).length).toBeGreaterThan(15);
    // L'épingle d'Ios tombe dans la carte, loin des bords.
    const [x, y] = svg.match(/<path d="M([\d.]+) ([\d.]+) c-3\.4/)!.slice(1).map(Number);
    expect(x).toBeGreaterThan(40);
    expect(x).toBeLessThan(160);
    expect(y).toBeGreaterThan(40);
    expect(y).toBeLessThan(220);
    expect(svg).toContain(">Ios<");
  });

  it("cadre et dessine la carte cadrée exactement comme le back-end", () => {
    const cadre = voyageFrame(cyclades, "GR")!;
    expect(miseEnPage.cadreDuVoyage(cyclades.map((l) => ({ ...l, pays: "GR" })), "GR", contours)).toEqual(cadre);
    const request = { cadre, points: [{ ...cyclades[0]!, secondaire: true }, cyclades[2]!] };
    const pays = { GR: detail("GR"), TR: detail("TR") };
    expect(carte.renderCarteCadree(pays, request)).toBe(renderFramedMapSvg(pays, request));
  });
});

describe("cartes de chapitre de l'app", () => {
  const svgDe = (day: Record<string, unknown>) =>
    Buffer.from(String(day["map_svg"]).split(",")[1]!, "base64").toString("utf8");

  it("se cadrent sur les lieux que le carnet pointe dans le pays, avec les petites îles", () => {
    const payload = expandMaps({
      days: [
        { layout_chapter_map: true, map: { regions: ["GR"], points: [cyclades[0], cyclades[1]] } },
        { layout_story_opener: true },
        { layout_chapter_map: true, map: { regions: ["GR"], points: [cyclades[2]] } },
      ],
    });
    const days = payload["days"] as Record<string, unknown>[];
    const premiere = svgDe(days[0]!);
    const seconde = svgDe(days[2]!);
    // Les Cyclades, pas le continent et la Crète en deux contours.
    expect((premiere.match(/<path d=/g) ?? []).length).toBeGreaterThan(15);
    expect(premiere).toContain("<mask");
    // Le même cadre d'un chapitre à l'autre : les îles sont aux mêmes endroits.
    const iles = (svg: string) => svg.split("</g></g>")[0];
    expect(iles(seconde)).toBe(iles(premiere));
    expect(days[1]?.["map_svg"]).toBeUndefined();
  });

  it("pour un séjour dans une seule ville : le pays d'abord, puis la ville et le parcours", () => {
    const point = (label: string, lat: number, lon: number) => ({ label, lat, lon });
    const payload = expandMaps({
      days: [
        { map: { regions: ["FR"], points: [point("Paris", 48.8566, 2.3522)] } },
        { map: { regions: ["FR"], points: [point("Louvre", 48.8606, 2.3376), point("Tuileries", 48.8635, 2.327)] } },
        { map: { regions: ["FR"], points: [point("Montmartre", 48.8867, 2.3431)] } },
      ],
    });
    const [pays, ville, suite] = (payload["days"] as Record<string, unknown>[]).map(svgDe);
    // Le pays : la France entière, une seule épingle, ni trajet ni échelle.
    expect(pays).toContain(">Paris<");
    expect(pays).not.toContain('fill="none" stroke="#f86015"');
    expect(pays).not.toMatch(/ km<| m</);
    // La ville : les lieux nommés, le trajet, l'échelle.
    expect(ville).toContain(">Louvre<");
    // En ville, le parcours se fait à pied ou en métro : des droites pleines.
    expect(ville).toMatch(/<path d="M[\d. ]+L[\d. ]+" fill="none" stroke="#f86015" stroke-width="0.9" stroke-linecap/);
    expect(ville).toMatch(/>\d+ (m|km)</);
    // La suite : le parcours précédent en petits points, nommés en petit.
    expect(ville).toContain(">PARIS<");
    expect(suite).toContain(">Montmartre<");
    expect(suite).toMatch(/font-size="5.5"[^>]*>Louvre</);
    expect((suite!.match(/<circle cx="[\d.]+" cy="[\d.]+" r="2.2"/g) ?? []).length).toBe(2);
  });

  it("dessine la carte de ville exactement comme l'atelier", () => {
    const request = {
      cadre: voyageFrame([{ lat: 48.8606, lon: 2.3376 }, { lat: 48.8867, lon: 2.3431 }], "FR", CADRE_MIN_VILLE)!,
      points: [
        { label: "Louvre", lat: 48.8606, lon: 2.3376, secondaire: true },
        { label: "Montmartre", lat: 48.8867, lon: 2.3431 },
      ],
      ville: true,
      titre: "Paris",
    };
    const pays = { FR: detail("FR") };
    expect(carte.renderCarteCadree(pays, request)).toBe(renderFramedMapSvg(pays, request));
  });

  it("dessine chaque trajet selon son moyen de transport, comme l'atelier", () => {
    const request = {
      cadre: voyageFrame(cyclades, "GR")!,
      points: [
        { ...cyclades[3]!, secondaire: true },
        { ...cyclades[0]!, mode: "avion" as const },
        { ...cyclades[1]!, mode: "bateau" as const },
        { ...cyclades[2]!, mode: "terre" as const },
      ],
    };
    const svg = renderFramedMapSvg({ GR: detail("GR") }, request);
    const traits = svg.match(/<path d="M[^"]+" fill="none" stroke="#f86015"[^>]*>/g) ?? [];
    expect(traits).toHaveLength(3);
    // Avion : une courbe en pointillés ; bateau : une droite en pointillés ; terre : une droite pleine.
    expect(traits[0]).toMatch(/d="M[\d. ]+Q[\d. ]+".*stroke-dasharray/);
    expect(traits[1]).toMatch(/d="M[\d. ]+L[\d. ]+".*stroke-dasharray/);
    expect(traits[2]).toMatch(/d="M[\d. ]+L[\d. ]+"/);
    expect(traits[2]).not.toContain("stroke-dasharray");
    expect(carte.renderCarteCadree({ GR: detail("GR") }, request)).toBe(svg);
  });

  it("refuse toujours une région inconnue", () => {
    expect(() => expandMaps({ days: [{ map: { regions: ["XX"], points: [cyclades[0]] } }] })).toThrow(/inconnue/);
  });
});
