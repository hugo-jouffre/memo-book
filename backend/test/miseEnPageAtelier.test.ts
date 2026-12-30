import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { validatePayload } from "../src/services/payloadValidator.js";
import { croisiere, etapeA, trajet as trajetDe, villes } from "./croisiereDeGaelle.js";

/**
 * La mise en page de l'atelier (`MemoBook Generator/public/mise-en-page.js`) :
 * l'équivalent, en code, des règles que l'Agent Mise en page de l'app lit dans
 * LAYOUT_KB. Ces tests en gardent les règles qui se vérifient sans navigateur.
 */
const require = createRequire(import.meta.url);
type Jour = Record<string, unknown> & { photos: (string | { url: string })[]; body_html: string };
const M = require("../../MemoBook Generator/public/mise-en-page.js") as {
  composerJours: (etapes: unknown[], options?: Record<string, unknown>) => Jour[];
  encartDejaDit: (texte: string, recit: string) => boolean;
  paragraphesDansLOrdre: (photos: { paragraphe?: number | null }[], n: number) => number[];
  famillesDeLaPage: (page: string, enFace: string, etape: unknown, bibliotheque: unknown[]) => Map<string, { force: number }>;
  passagesEnMer: (de: unknown, vers: unknown, terres: unknown) => [number, number][] | null;
  cadreDuVoyage: (lieux: unknown[], pays: string, contours: unknown) => [number, number, number, number] | null;
  composition: (plan: unknown) => string;
  layoutAvecEncart: (plan: unknown) => string | null;
  bandeAjustee: (
    photos: unknown[],
    hauteurMax?: number,
  ) => { poids: number[]; bandeMax: number; entieres: ({ format: number; hauteur: number } | null)[] } | null;
  typographie: (texte: string) => string;
  couperEnDeux: (texte: string[]) => [string[], string[]];
  inclinerPhotos: (jours: Jour[], pagesAvant: number, graines?: (photo: unknown) => number | null) => Jour[];
  angleSticker: (famille: string | undefined, fichier: string, place: string, tour?: number) => number | null;
};
const V = require("../../MemoBook Generator/public/voyage.js") as {
  lieuxDeSejour: (etapes: unknown[]) => { nom: string; lat: number; lon: number; pays: string }[];
  distanceKm: (a: { lat: number; lon: number }, b: { lat: number; lon: number }) => number;
};
const carte = require("../../MemoBook Generator/public/carte.js") as {
  renderMapDataUri: (contours: unknown, requete: unknown) => string;
};
const contours = JSON.parse(
  readFileSync(resolve(import.meta.dirname, "../../assets/maps/countries.json"), "utf8"),
) as Record<string, unknown>;

const phrase = (sujet: string) =>
  `Le matin nous sommes allés voir ${sujet} et nous y sommes restés longtemps, ravis de la journée. `;
const paragrapheDe = (sujet: string, n = 3) => Array.from({ length: n }, () => phrase(sujet)).join("");

/** Le payload compose ses espaces insécables (`typographie`) ; les données du test, non. */
const sansInsecables = <T>(x: T): T => JSON.parse(JSON.stringify(x).replaceAll("\u00a0", " ")) as T;

const photo = (id: string, format = 0.75) => ({ id, src: `https://exemple.test/${id}.jpg`, format, groupe: false });
const url = (p: string | { url: string }) => (typeof p === "string" ? p : p.url);

function etape(recit: string, photos: ReturnType<typeof photo>[], analyse: unknown = null, lieu = "Paros") {
  return {
    titre: `Étape ${lieu}`,
    lieu,
    destination: "Grèce",
    numero: "01",
    lieuComplet: `${lieu}, Grèce`,
    dateLongue: "22 août 2026",
    recit,
    photos,
    analyse,
  };
}

const texteDes = (jours: Jour[]) => jours.map((j) => j.body_html.replace(/<\/p><p>/g, " ").replace(/<[^>]+>/g, "")).join(" ");
const normal = (t: string) => t.replace(/\s+/g, " ").trim();

describe("mise en page de l'atelier", () => {
  it("met chaque photo sur la page du passage qu'elle illustre", () => {
    // Trois passages longs : la plage, puis le musée, puis le restaurant — trois pages.
    const recit = [paragrapheDe("la plage"), paragrapheDe("le musée"), paragrapheDe("le restaurant"), paragrapheDe("le port")].join(" ");
    const photos = [photo("resto"), photo("plage"), photo("musee")];
    const analyse = {
      photos: [
        { id: "resto", paragraphe: null, scene: "terrasse du port" },
        { id: "plage", paragraphe: 0, scene: "plage" },
        { id: "musee", paragraphe: 1, scene: "musée" },
      ],
    };
    // Sans paragraphe, la photo du restaurant suit son rang ; on la rattache au restaurant.
    analyse.photos[0]!.paragraphe = 2;
    const jours = M.composerJours([etape(recit, photos, analyse)]);
    const pageDe = (id: string) => jours.findIndex((j) => j.photos.some((p) => url(p).includes(`/${id}.`)));
    const texteDeLaPage = (i: number) => jours[i]!.body_html;
    expect(texteDeLaPage(pageDe("plage"))).toContain("la plage");
    expect(texteDeLaPage(pageDe("musee"))).toContain("le musée");
    expect(texteDeLaPage(pageDe("resto"))).toContain("le restaurant");
  });

  it("garde ensemble les photos prises au même endroit", () => {
    const recit = [paragrapheDe("la plage"), paragrapheDe("le musée"), paragrapheDe("le port")].join(" ");
    const photos = [photo("a"), photo("b"), photo("c")];
    const analyse = {
      photos: [
        { id: "a", paragraphe: 0, scene: "plage de sable" },
        { id: "b", paragraphe: 2, scene: "Plage de sable" },
        { id: "c", paragraphe: 1, scene: "musée" },
      ],
    };
    const jours = M.composerJours([etape(recit, photos, analyse)]);
    const pageDe = (id: string) => jours.findIndex((j) => j.photos.some((p) => url(p).includes(`/${id}.`)));
    // Sur la même page, ou en face : une page de suite a toujours ses deux
    // photos (Paul, 19/12/2026), quitte à en prendre une à sa voisine.
    expect(Math.floor(pageDe("a") / 2)).toBe(Math.floor(pageDe("b") / 2));
  });

  it("ne perd aucun mot du récit", () => {
    const recit = Array.from({ length: 9 }, (_, i) => paragrapheDe(`le lieu ${i}`)).join(" ");
    const jours = M.composerJours([etape(recit, [photo("a"), photo("b"), photo("c"), photo("d")])]);
    expect(normal(texteDes(jours))).toBe(normal(recit));
  });

  it("ouvre un chapitre sur une carte à l'arrivée dans un nouveau lieu", () => {
    const situe = (nom: string, lat: number, lon: number) => ({ lieu: { nom, pays: "GR", lat, lon }, photos: [] });
    const options = {
      contours,
      dessinerCarte: (r: unknown) => carte.renderMapDataUri(contours, r),
    };
    const jours = M.composerJours(
      [
        etape(paragrapheDe("Paros", 2), [], situe("Paros", 37.08, 25.15), "Paros"),
        etape(paragrapheDe("Paros encore", 2), [], situe("Paros", 37.08, 25.15), "Paros"),
        etape(paragrapheDe("Naxos", 2), [], situe("Naxos", 37.1, 25.38), "Naxos"),
      ],
      options,
    );
    // La carte ouvre la première page de l'étape (celle qui porte le bandeau).
    const ouvertures = jours.filter((j) => j["day_intro"]);
    expect(ouvertures.map((j) => Boolean(j["layout_chapter_map"]))).toEqual([true, false, true]);
    expect(String(ouvertures[2]!["map_svg"])).toMatch(/^data:image\/svg\+xml;base64,/);
  });

  it("garde la carte du chapitre quand le récit dépasse ce que tient la page à carte", () => {
    // La page à bandeau tient 540 signes, la page à carte 500 : un récit long
    // se redécoupe pour l'ouverture au lieu de perdre sa carte.
    const situe = (nom: string, lat: number, lon: number) => ({ lieu: { nom, pays: "GR", lat, lon }, photos: [] });
    // Un vocal d'un seul tenant : coupé en paragraphes de 379 signes au plus,
    // la page à bandeau en prend deux, au-delà des 500 de la page à carte.
    const long = (sujet: string) =>
      Array.from({ length: 12 }, (_, i) => `Phrase ${i} sur ${sujet}, avec un peu de matière pour remplir la page du récit.`).join(" ");
    const jours = M.composerJours(
      [
        etape(long("Paros"), [], situe("Paros", 37.08, 25.15), "Paros"),
        etape(long("Naxos"), [], situe("Naxos", 37.1, 25.38), "Naxos"),
      ],
      { contours, dessinerCarte: (r: unknown) => carte.renderMapDataUri(contours, r) },
    );
    const ouvertures = jours.filter((j) => j["day_intro"]);
    expect(ouvertures.map((j) => Boolean(j["layout_chapter_map"]))).toEqual([true, true]);
    expect(normal(texteDes(jours))).toContain("Phrase 11 sur Naxos");
  });

  it("n'ouvre pas de chapitre sans lieu situé avec certitude", () => {
    const jours = M.composerJours([etape(paragrapheDe("quelque part", 2), [], { lieu: null, photos: [] })], {
      contours,
      dessinerCarte: (r: unknown) => carte.renderMapDataUri(contours, r),
    });
    expect(jours[0]!["layout_chapter_map"]).toBe(false);
  });

  it("ne laisse pas deux pages en vis-à-vis avec la même composition quand une alternative existe", () => {
    // Deux pages d'une même étape, deux photos chacune : bande de deux photos des deux côtés.
    const recit = Array.from({ length: 4 }, (_, i) => paragrapheDe(`le lieu ${i}`, 2)).join(" ");
    const photos = ["a", "b", "c", "d"].map((id) => photo(id));
    const sans = M.composerJours([etape(recit, photos)], { pagesAvant: 1 });
    // Les gabarits à deux photos des maquettes du 15/10/2026 (photo contournée,
    // photos en tête) ne sont pas une bande : ils varient la double page.
    const comp = (j: Jour) =>
      j["layout_hero_top"]
        ? "hero"
        : j["layout_recit_deux_photos"]
          ? "recit+deux-photos"
          : j["layout_photos_en_tete"]
            ? "photos-en-tete"
            : j["layout_recit_photo"]
              ? "recit+photos"
              : j.photos.length === 0
              ? "texte"
              : j.photos.length === 1
                ? "texte+photo"
                : `bande${j.photos.length}`;
    // Page 0 à gauche (pagesAvant = 1 : le colophon est la page 1), page 1 à droite.
    expect(comp(sans[0]!)).not.toBe(comp(sans[1]!));
    expect(sans.reduce((n, j) => n + j.photos.length, 0)).toBe(4);
  });

  describe("structure d'une étape", () => {
    // Les pages d'une étape : de sa page à bandeau à la suivante.
    const etapesDe = (jours: Jour[]) =>
      jours.reduce<Jour[][]>((liste, j) => {
        if (j["day_intro"] || !liste.length) liste.push([j]);
        else liste[liste.length - 1]!.push(j);
        return liste;
      }, []);
    const estPlanche = (j: Jour) => Boolean(j["layout_photo_page"]);
    const toutesLesPhotos = (jours: Jour[]) => jours.flatMap((j) => j.photos.map(url));

    it("ne coupe jamais le récit par une page de photos, et regroupe celles de fin d'étape en album", () => {
      // L'étape 1 de Paros : ouverture sur la carte, ~770 signes, six photos.
      const recit = [paragrapheDe("le port", 2), paragrapheDe("la plage", 2), paragrapheDe("la ville", 2), paragrapheDe("le soir", 2)].join(" ");
      const photos = ["a", "b", "c", "d", "e", "f"].map((id) => photo(id));
      const jours = M.composerJours([etape(recit, photos, { lieu: { nom: "Paros", pays: "GR", lat: 37.08, lon: 25.15 }, photos: [] })], {
        contours,
        dessinerCarte: (r: unknown) => carte.renderMapDataUri(contours, r),
      });
      expect(jours[0]!["layout_chapter_map"]).toBe(true);
      // Une page de photos en porte deux au moins : sans note, aucune n'est
      // assez belle pour tenir la sienne seule (Paul, 21/12/2026). L'étape
      // peut être impaire.
      for (const j of jours.filter(estPlanche)) expect(j.photos.length).toBeGreaterThanOrEqual(2);
      const premiere = jours.findIndex(estPlanche);
      if (premiere >= 0) expect(jours.slice(premiere).every(estPlanche)).toBe(true);
      expect(toutesLesPhotos(jours).sort()).toEqual(photos.map((p) => p.src).sort());
      expect(normal(texteDes(jours))).toBe(normal(recit));
    });

    it("alterne les deux scénarios d'une étape courte : récit sur deux pages, puis texte et page de photos", () => {
      const courte = (lieu: string) => etape(paragrapheDe(lieu, 3), ["1", "2", "3"].map((id) => photo(`${lieu}-${id}`)), null, lieu);
      const etapes = etapesDe(M.composerJours([courte("Paros"), courte("Naxos"), courte("Ios")]));
      expect(etapes.map((e) => e.length)).toEqual([2, 2, 2]);
      // A : deux pages de récit ; B : une page de récit, puis une page de photos ; puis A.
      expect(etapes.map((e) => e.map((j) => (estPlanche(j) ? "photos" : "récit")).join("+"))).toEqual([
        "récit+récit",
        "récit+photos",
        "récit+récit",
      ]);
      // Dans B, la page de récit garde une ou deux photos.
      expect(etapes[1]![0]!.photos.length).toBeGreaterThanOrEqual(1);
      expect(etapes[1]![0]!.photos.length).toBeLessThanOrEqual(2);
    });

    /**
     * **Le récit porte ses photos** (Hugo, 07/12/2026) : « il ne faut pas
     * hésiter à couper les étapes et les paragraphes en deux ou en trois pour
     * que ça fasse trois pages avec textes et photos, et non pas une page que
     * du texte suivie de trois pages de photos ».
     *
     * Le barème faisait l'inverse : il pénalisait d'étaler le récit sans rien
     * reprocher aux photos mises de côté. Sur huit photos et un récit court,
     * il sortait deux pages à une photo puis deux planches de trois.
     */
    it("pose les photos dans le récit plutôt qu'en planches de fin", () => {
      const photos = Array.from({ length: 8 }, (_, k) => photo(`p${k}`));
      const jours = M.composerJours(
        [etape(paragrapheDe("le port", 4), photos, { photos: photos.map((p, i) => ({ id: p.id, paragraphe: i % 3, scene: `s${i}` })) })],
        {},
      );
      const texteDe = (j: Jour) => j.body_html.replace(/<[^>]+>/g, "").trim().length;
      const avecRecit = jours.filter((j) => texteDe(j) > 60);
      const surLeRecit = avecRecit.reduce((n, j) => n + j.photos.length, 0);
      // Cinq des huit photos tiennent compagnie au texte, contre deux avant
      // que les photos reléguées aient un prix.
      expect(surLeRecit).toBeGreaterThanOrEqual(5);
      // Et aucune page de récit ne reste sans image : donner un prix aux photos
      // reléguées resserre les coûts, et l'alternance A/B redevenait libre de
      // choisir une structure à page vide — le défaut de la p.25 de la V3.
      for (const j of avecRecit) expect(j.photos.length).toBeGreaterThan(0);
      // Aucune photo perdue, et les trois qui restent font un album : trois
      // pages, là où elles se partageaient deux planches pour rendre l'étape
      // paire (Paul, 21/12/2026).
      expect(jours.flatMap((j) => j.photos)).toHaveLength(8);
      expect(jours).toHaveLength(3);
      expect(jours.filter(estPlanche).map((j) => j.photos.length)).toEqual([3]);
    });

    it("ne paie pas la variété d'une page de récit sans photo", () => {
      // « La vieille Lisbonne à pied », jour 08 du carnet de Gaëlle (V3 du
      // 06/12/2026) : 1750 signes en neuf paragraphes, quatre photos dont
      // trois d'une même scène. L'alternance A/B passait avant le coût et
      // étalait le récit sur quatre pages — la dernière sans image, à 8,8 % de
      // remplissage. Trois pages pleines et une planche coûtent cinq fois
      // moins.
      const recit = [
        "Réveil à 7h15. J'ai dormi d'un trait ! Séb n'a pas trop bien dormi par contre. Ce matin, on a la suite de notre excursion à Lisbonne, tout à pieds dans la vieille ville. Pasteis de Belém achetés hier en guise de petit déjeuner ! On commence par le quartier Alfama.",
        "On marche, on monte, on monte... Pas mal d'escaliers !",
        "Et on arrive au belvédère de Santa Luzia pour une belle vue sur la ville et notre navire. On continue vers l'église de Santo António. Puis la cathédrale de Lisbonne. Place du commerce, puis on prend la rue Augusta en passant sous l'arc de triomphe.",
        "On arrive à l'ascenseur de Santa Justa, actuellement fermé car exploité par la même société que le funiculaire, à l'arrêt depuis l'accident de septembre 2025.",
        "Place du Largo do Carmo, avec la fontaine Chafariz do Carmo. Continuation vers le Miradouro de Sao Pedro de Alcantara.",
        "On descend par la Calçada da Gloria, rue où le funiculaire a été accidenté en septembre 2025. On passe devant un olivier et un monument hommage aux 16 victimes de l'accident. Et on arrive Place des Restaurateurs, fin de notre excursion. On y prend le bus, 25 minutes pour retourner au port. Arrivée au bateau à 12h30, pile pour l'heure du tous à bord.",
        "Un verre avant d'aller manger au self, tout en quittant Lisbonne.",
        "Café, casino, et reste de l'après-midi en cabine, une bonne sieste pour moi ! Dress code pour la soirée : total black. Pour cette soirée dark night, le menu était tenu secret jusqu'à ce que nous arrivions au restaurant. On le découvre donc à table.",
        "Cette nuit, on change d'heure, on revient à l'heure française, donc on ne traîne pas ce soir. On rentre à la cabine. Bonne nuit !",
      ].join("\n\n");
      const photos = ["ruelle", "palmier", "facade", "gloria"].map((id) => photo(id));
      const analyse = {
        photos: [
          { id: "ruelle", paragraphe: 2, scene: "vieille ville" },
          { id: "palmier", paragraphe: 2, scene: "vieille ville" },
          { id: "facade", paragraphe: 2, scene: "vieille ville" },
          { id: "gloria", paragraphe: 5, scene: "calçada da gloria" },
        ],
      };
      const jours = M.composerJours([etape(recit, photos, analyse, "Lisbonne")]);
      // Trois pages de récit, et la quatrième photo sur l'une d'elles plutôt
      // que seule sur une planche pour rendre l'étape paire (Paul, 21/12/2026).
      expect(jours).toHaveLength(3);
      // Aucune page de récit sans image.
      const recitPages = jours.filter((j) => !estPlanche(j));
      expect(recitPages.map((j) => j.photos.length).every((n) => n > 0)).toBe(true);
      // Et aucune page de récit maigre : le texte se serre sur trois pages.
      const signes = recitPages.map((j) => j.body_html.replace(/<[^>]+>/g, "").length);
      expect(recitPages).toHaveLength(3);
      expect(Math.min(...signes)).toBeGreaterThan(400);
      expect(normal(texteDes(jours))).toBe(normal(recit.replace(/\n\n/g, " ")));
    });

    it("tient par la grande photo en tête la page d'une étape sous la taille S, que le barème accepte", () => {
      // Le parcours complet de la CI : un vocal de 106 signes et une photo
      // sans dimensions. L'étape tient sur une page depuis le 21/12/2026 ; sa
      // photo, petite et flottante sous deux lignes, laissait la page aux
      // trois quarts vide, et le barème refusait le carnet.
      const recit = "On est arrivés à Bogotá ce matin, la ville est perchée dans les nuages et on manque d'air à chaque marche.";
      for (const ratio of [25, 50, 75]) {
        const jours = M.composerJours(
          [etape(recit, [{ id: "candelaria", src: "https://exemple.test/candelaria.jpg", groupe: false } as unknown as ReturnType<typeof photo>])],
          { ratio, funFacts: true },
        );
        expect(jours, `ratio ${ratio}`).toHaveLength(1);
        expect(jours[0]!["layout_hero_top"], `ratio ${ratio}`).toBe(true);
        expect(validatePayload({ book_title: "Carnet", days: jours }).errors, `ratio ${ratio}`).toEqual([]);
      }
    });

    it("répartit le récit d'une étape courte sans photo sur deux pages", () => {
      const recit = paragrapheDe("la plage", 3);
      const jours = M.composerJours([etape(recit, [])]);
      expect(jours).toHaveLength(2);
      expect(normal(texteDes(jours))).toBe(normal(recit));
      const longueurs = jours.map((j) => j.body_html.replace(/<[^>]+>/g, "").length);
      expect(Math.abs(longueurs[0]! - longueurs[1]!)).toBeLessThan(120);
    });

    it("garde les photos en fin d'étape, en album, et un nombre de pages pair sans photo, quelle que soit la matière", () => {
      for (let n = 1; n <= 10; n += 1) {
        for (const nbPhotos of [0, 1, 2, 3, 5, 7, 9]) {
          const recit = Array.from({ length: n }, (_, i) => paragrapheDe(`le lieu ${i}`, 2)).join(" ");
          const photos = Array.from({ length: nbPhotos }, (_, i) => photo(`p${n}-${i}`, i % 3 ? 0.75 : 1.4));
          const jours = M.composerJours([etape(recit, photos)]);
          const cas = `${n} paragraphe(s), ${nbPhotos} photo(s)`;
          if (!nbPhotos) expect(jours.length % 2, cas).toBe(0);
          for (const j of jours.filter(estPlanche)) expect(j.photos.length, cas).toBeGreaterThanOrEqual(2);
          const premiere = jours.findIndex(estPlanche);
          if (premiere >= 0) expect(jours.slice(premiere).every(estPlanche), cas).toBe(true);
          expect(toutesLesPhotos(jours).sort(), cas).toEqual(photos.map((p) => p.src).sort());
          expect(normal(texteDes(jours)), cas).toBe(normal(recit));
        }
      }
    });
  });

  describe("plafonds d'une étape et photos écartées (décisions du 12/10/2026)", () => {
    const nette = { nettete: 600, luminance: 128, ecretage: 0.02 };

    it("ne dépasse jamais six pages, dont deux de photos, et écarte d'abord la floue, puis le doublon, puis la moins bien notée", () => {
      const recit = Array.from({ length: 4 }, (_, i) => paragrapheDe(`le lieu ${i}`, 2)).join(" ");
      const photos = Array.from({ length: 24 }, (_, i) => ({ ...photo(`p${i}`), mesure: nette }));
      photos[3] = { ...photos[3]!, mesure: { ...nette, nettete: 10 } }; // floue
      const analyse = {
        photos: photos.map((p, i) => ({
          id: p.id,
          paragraphe: null,
          // p5 et p6 : même scène, p6 mieux notée ; les autres, une scène chacune.
          scene: i === 5 || i === 6 ? "port" : `scène ${i}`,
          couverture: i === 6 ? 9 : i === 7 ? 1 : 6,
        })),
      };
      const lignes: string[] = [];
      const jours = M.composerJours([etape(recit, photos, analyse)], { journal: (t: string) => lignes.push(t) });
      expect(jours.length).toBeLessThanOrEqual(6);
      expect(jours.filter((j) => j["layout_photo_page"]).length).toBeLessThanOrEqual(2);
      const imprimees = new Set(jours.flatMap((j) => j.photos.map(url)));
      const ecartees = photos.filter((p) => !imprimees.has(p.src)).map((p) => p.id);
      expect(ecartees.length).toBeGreaterThanOrEqual(3);
      // Dans l'ordre : la floue, le doublon moins bien noté, la plus mal notée.
      expect(ecartees.slice(0, 3).sort()).toEqual(["p3", "p5", "p7"]);
      expect(lignes.some((l) => l.startsWith("photo(s) écartée(s)"))).toBe(true);
    });

    it("n'écrit plus de légende sur les pages de photos", () => {
      const jours = M.composerJours([etape(paragrapheDe("la plage", 2), ["a", "b", "c", "d", "e", "f", "g"].map((id) => photo(id)))]);
      for (const j of jours.filter((x) => x["layout_photo_page"])) expect(j["title"]).toBe("");
    });

    it("imprime une photo exceptionnelle en pleine page, une fois par chapitre au plus", () => {
      const grande = (id: string) => ({ ...photo(id, 0.75), largeur: 3000, hauteur: 4000, mesure: nette });
      // Trois photos par étape : le récit en porte deux, la troisième reste
      // seule en fin d'étape — assez belle pour sa page (`belleSeule`).
      const etapePleine = (lieu: string) =>
        etape(paragrapheDe(lieu, 2), [grande(`${lieu}-a`), grande(`${lieu}-b`), grande(`${lieu}-c`)], {
          photos: ["a", "b", "c"].map((x) => ({ id: `${lieu}-${x}`, paragraphe: null, couverture: 10 })),
        }, lieu);
      const pleines = (jours: Jour[]) => jours.filter((j) => j["pleine_page"]).length;
      // Quatre étapes courtes au même lieu (A, B, A, B) : des pages de photos
      // à une photo, mais un seul chapitre, donc une seule pleine page.
      const memeLieu = M.composerJours(["Paros", "Paros", "Paros", "Paros"].map(etapePleine));
      expect(pleines(memeLieu)).toBe(1);
      // Un nouveau lieu ouvre un nouveau chapitre, qui a droit à la sienne.
      const deuxLieux = M.composerJours(["Paros", "Paros", "Naxos", "Naxos"].map(etapePleine));
      expect(pleines(deuxLieux)).toBe(2);
      for (const j of memeLieu.filter((x) => x["pleine_page"])) expect(j.photos).toHaveLength(1);
    });

    /**
     * **Le curseur commande la fréquence** (Hugo, 25/10/2026 — « lorsque le
     * ratio de photos est plus important, on doit vraiment avoir des pages
     * entières dédiées à des photos »).
     *
     * La photo garde son droit de veto : ces quatre cas partent des mêmes
     * images, dignes d'une pleine page à tous les paliers. Seul le réglage
     * change, et c'est lui qu'on mesure.
     */
    it("ouvre d'autant plus de pleines pages que le ratio est haut", () => {
      const grande = (id: string) => ({ ...photo(id, 0.75), largeur: 3000, hauteur: 4000, mesure: nette });
      const etapePleine = (lieu: string, index: number) =>
        etape(paragrapheDe(lieu, 2), ["a", "b", "c"].map((x) => grande(`${lieu}${index}-${x}`)), {
          photos: ["a", "b", "c"].map((x) => ({ id: `${lieu}${index}-${x}`, paragraphe: null, couverture: 10 })),
        }, lieu);
      // Quatre étapes au même lieu : un seul chapitre, quatre étapes.
      const quatre = ["Paros", "Paros", "Paros", "Paros"].map(etapePleine);
      const pleines = (ratio: number) =>
        M.composerJours(quatre, { ratio }).filter((j) => j["pleine_page"]).length;

      expect(pleines(30), "sous 50 %, le récit tient la feuille").toBe(0);
      expect(pleines(50), "le palier d'avant : une par chapitre").toBe(1);
      expect(pleines(75), "au-dessus de la moyenne : une par étape").toBeGreaterThan(1);
      expect(pleines(100), "au maximum, plus rien ne les borde").toBeGreaterThanOrEqual(pleines(75));
    });

    /**
     * Le palier ne force rien : une photo trop petite, trop rognée ou prise en
     * groupe ne passe pas en pleine page, même à 100 %. Sans ce cas, « monter
     * le ratio » finirait par agrandir n'importe quoi.
     */
    it("ne passe jamais une photo indigne en pleine page, même à 100 %", () => {
      const petite = (id: string) => ({ ...photo(id, 0.75), largeur: 400, hauteur: 533, mesure: nette });
      const quatre = ["Paros", "Paros", "Paros", "Paros"].map((lieu, index) =>
        etape(paragrapheDe(lieu, 2), [petite(`p${index}-a`), petite(`p${index}-b`)], {
          photos: ["a", "b"].map((x) => ({ id: `p${index}-${x}`, paragraphe: null, couverture: 10 })),
        }, lieu),
      );
      expect(M.composerJours(quatre, { ratio: 100 }).filter((j) => j["pleine_page"]).length).toBe(0);
    });
  });

  describe("retouches du 13/10/2026", () => {
    const options = { contours, dessinerCarte: (r: unknown) => carte.renderMapDataUri(contours, r) };
    const situe = (ids: string[]) => ({
      lieu: { nom: "Paros", pays: "GR", lat: 37.08, lon: 25.15 },
      photos: ids.map((id) => ({ id, paragraphe: 0 })),
    });

    it("pose une photo au-dessus de la carte de chapitre", () => {
      // Un récit trop long pour la bande de deux photos (plus de 300 signes) :
      // la page de chapitre garde une photo, au-dessus de sa carte.
      const ids = ["a", "b", "c"];
      const jours = M.composerJours([etape(paragrapheDe("le port", 4), ids.map((id) => photo(id)), situe(ids))], options);
      const chapitre = jours.find((j) => j["layout_chapter_map"]);
      expect(chapitre).toBeDefined();
      expect(chapitre!.photos).toHaveLength(1);
      // Les autres photos de l'étape ne sont pas perdues.
      expect(jours.flatMap((j) => j.photos)).toHaveLength(ids.length);
    });

    it("alterne les planches de cinq photos entre colonnes et rangées", () => {
      const photos = Array.from({ length: 16 }, (_, i) => photo(`p${i}`));
      const jours = M.composerJours([etape(paragrapheDe("la plage", 2), photos)]);
      const planches = jours.filter((j) => j["layout_photo_page"] && j.photos.length === 5);
      expect(planches.map((j) => Boolean(j["planche_colonnes"]))).toEqual([true, false]);
    });

    it("donne à une photo de groupe seule une case à son format : ni rognée, ni réduite", () => {
      // Jusqu'au 19/12/2026, elle était réduite dans une case de forme fixe.
      const groupe = { ...photo("groupe", 1.5), groupe: true };
      const jours = M.composerJours([etape(paragrapheDe("le marché", 2), [groupe])]);
      const [seule] = jours.flatMap((j) => j.photos) as unknown as {
        cadre?: { l: number; h: number };
        fit?: string;
        tirage?: [number, number];
      }[];
      if (seule!.cadre) {
        expect(seule!.fit).toBeUndefined();
        expect(seule!.cadre.l / seule!.cadre.h).toBeCloseTo(1.5, 1);
        expect(seule!.cadre.l).toBeGreaterThan(200);
      } else {
        // L'étape tient sur une page depuis le 21/12/2026 : la photo y est en
        // tête, sur toute la largeur, dans un tirage à son format.
        expect(jours).toHaveLength(1);
        expect(jours[0]!["layout_hero_top"]).toBe(true);
        expect(seule!.fit).toBe("contain");
        expect(seule!.tirage![0]).toBe(100);
        expect(seule!.tirage![0] / seule!.tirage![1]).toBeCloseTo(1.5 / 1.31, 1);
      }
    });
  });

  describe("corps du récit ajusté d'un point (décisions du 12/10/2026)", () => {
    // Quatorze phrases en paragraphes de trois : un peu plus que deux pages en
    // 12 pt une fois les coupes faites sur des fins de phrase.
    const recitDe = (phrases: number) => {
      const liste = Array.from({ length: phrases }, (_, i) => phrase(`le lieu ${i}`));
      const paragraphes: string[] = [];
      for (let i = 0; i < liste.length; i += 3) paragraphes.push(liste.slice(i, i + 3).join(""));
      return paragraphes.join("\n\n");
    };

    it("serre le récit en 11 pt plutôt que de lui ajouter des pages", () => {
      const recit = recitDe(14);
      const jours = M.composerJours([etape(recit, [])]);
      expect(jours).toHaveLength(2);
      expect(jours.map((j) => j["taille_texte"])).toEqual(["serre", "serre"]);
      expect(normal(texteDes(jours))).toBe(normal(recit));
    });

    it("ne serre pas un récit qui tient déjà, ni un qui dépasse de plus de 8 %", () => {
      for (const phrases of [12, 17]) {
        const jours = M.composerJours([etape(recitDe(phrases), [])]);
        expect(jours.every((j) => j["taille_texte"] === undefined)).toBe(true);
      }
    });

    it("passe en 13 pt une étape trop courte pour remplir ses pages, sans photo pour combler", () => {
      const court = M.composerJours([etape(paragrapheDe("la plage", 2), [])]);
      expect(court.every((j) => j["taille_texte"] === "ample")).toBe(true);
      // Une photo remplit la page : le corps ne bouge pas.
      const illustre = M.composerJours([etape(paragrapheDe("la plage", 2), [photo("a")])]);
      expect(illustre.every((j) => j["taille_texte"] === undefined)).toBe(true);
    });
  });

  describe("habillage et décors (décisions du 12/10/2026)", () => {
    const doubles = (jours: Jour[], pagesAvant = 1) => {
      const liste: Jour[][] = [];
      jours.forEach((j, i) => {
        if ((pagesAvant + 1 + i) % 2 === 0 || !liste.length) liste.push([j]);
        else liste[liste.length - 1]!.push(j);
      });
      return liste;
    };
    const objets = (j: Jour) => j.photos as unknown as Record<string, unknown>[];
    const carnet = (stickers: unknown[] = [], decorations = 2) => {
      const etapes = ["Paros", "Naxos", "Ios", "Mykonos"].map((lieu, n) =>
        etape(
          `${paragrapheDe(`le jeepney de ${lieu}`, 3)} ${paragrapheDe(`le ferry de ${lieu}`, 3)}`,
          ["a", "b", "c", "d", "e"].map((x) => photo(`${lieu}-${x}`)),
          { photos: ["a", "b", "c", "d", "e"].map((x, i) => ({ id: `${lieu}-${x}`, paragraphe: null, legende: `Vue ${n}${i}`, couverture: 5 + i })) },
          lieu,
        ),
      );
      return M.composerJours(etapes, { stickers, decorations });
    };

    it("habille chaque photo de son scotch, sauf la pleine page", () => {
      for (const j of carnet()) {
        if (j["pleine_page"]) continue;
        for (const p of objets(j)) if (p["fit"] !== "contain") expect(p["tape_corner"]).toBeTruthy();
      }
    });

    it("pose au plus une étiquette par double page", () => {
      // Le tracé, lui, n'est plus borné à un par double page : la règle du
      // 12/10/2026 est rouverte (Hugo, 09/12/2026) — voir « le fil pointillé ».
      const jours = carnet();
      expect(jours.some((j) => objets(j).some((p) => p["label"]))).toBe(true);
      for (const d of doubles(jours)) {
        expect(d.flatMap(objets).filter((p) => p["label"]).length).toBeLessThanOrEqual(1);
      }
    });

    it("préfère l'étiquette du voyageur à celle de l'IA", () => {
      const p = { ...photo("riz"), etiquette: "Nos rizières" };
      const jours = M.composerJours([etape(paragrapheDe("les rizières", 4), [p], { photos: [{ id: "riz", legende: "Rizières de Banaue", couverture: 9 }] })]);
      expect(jours.flatMap(objets).find((x) => x["label"])?.["label"]).toBe("Nos rizières");
    });

    it("pose au plus autant de stickers par étape que le réglage, de 1 à 4, aucun à 0 (14/10/2026, 13/12/2026)", () => {
      const bibliotheque = [
        { fichier: "jeep.png", famille: "jeep", url: "https://exemple.test/jeep.png", mots: ["jeep"] },
        { fichier: "ferry.png", famille: "ferry", url: "https://exemple.test/ferry.png", mots: ["ferry"] },
        { fichier: "chameau.png", famille: "chameau", url: "https://exemple.test/chameau.png", mots: ["chameau"] },
        // Des familles de voyage, en trois variantes chacune : elles ne
        // complètent plus rien (13/12/2026), il faut que la page les appelle.
        ...["appareil-photo", "carte-postale", "boussole", "globe"].flatMap((famille) =>
          [1, 2, 3].map((v) => ({ fichier: `${famille}-${v}.png`, famille, url: `https://exemple.test/${famille}-${v}.png`, mots: [famille] })),
        ),
      ];
      const voyage = (decorations: number) =>
        M.composerJours(
          ["Paros", "Naxos", "Ios", "Mykonos"].map((lieu) =>
            etape(
              `${paragrapheDe(`la jeep et le ferry de ${lieu}`, 2)} ${paragrapheDe(`le port de ${lieu}, l'appareil photo, la boussole et le globe`, 3)}`,
              ["a", "b", "c", "d", "e"].map((x) => photo(`${lieu}-${x}`)),
              null,
              lieu,
            ),
          ),
          { stickers: bibliotheque, decorations },
        );
      /** Les pages de chaque étape : de sa page à bandeau à la suivante. */
      const pagesParEtape = (jours: Jour[]) =>
        jours.reduce<Jour[][]>((t, j) => (j["day_intro"] ? [...t, [j]] : [...t.slice(0, -1), [...(t.at(-1) ?? []), j]]), []);
      const stickersDe = (j: Jour) => (j["stickers"] as { url: string }[] | undefined) ?? [];
      const parEtape = (jours: Jour[]) => pagesParEtape(jours).map((pages) => pages.flatMap(stickersDe).length);
      const totaux = [0, 1, 2, 3, 4].map((d) => parEtape(voyage(d)).reduce((a, b) => a + b, 0));
      // Chaque cran en pose autant ou davantage, et « 1 » et « 4 » ne donnent
      // pas le même carnet. Pas forcément davantage à chaque cran : une
      // famille ne revient pas deux étapes de suite (13/12/2026), et le récit
      // n'en appelle que cinq.
      expect(totaux[0]).toBe(0);
      expect(totaux[1]).toBeGreaterThan(0);
      for (let d = 2; d <= 4; d += 1) expect(totaux[d]!, `réglage ${d} : ${totaux.join(", ")}`).toBeGreaterThanOrEqual(totaux[d - 1]!);
      expect(totaux[4]!).toBeGreaterThan(totaux[1]!);
      // Le réglage est un plafond : jamais plus de stickers qu'il n'en demande.
      for (let d = 1; d <= 4; d += 1) for (const n of parEtape(voyage(d))) expect(n, `réglage ${d}`).toBeLessThanOrEqual(d);
      // Deux stickers sur une étape de plusieurs pages ne se serrent pas sur la même.
      for (const [e, pages] of pagesParEtape(voyage(2)).entries()) {
        expect(pages.filter((j) => stickersDe(j).length).length, `étape ${e}`).toBe(Math.min(2, pages.length));
      }
      // Jamais deux fois la même famille dans une étape.
      for (const pages of pagesParEtape(voyage(4))) {
        const familles = pages.flatMap(stickersDe).map((s) => s.url.replace(/-\d+\.png$/, ""));
        expect(new Set(familles).size).toBe(familles.length);
      }

      const jours = voyage(4);
      const poses = jours.flatMap((j) => (j["stickers"] as { url: string }[] | undefined) ?? []);
      // Le récit ne parle jamais de chameau.
      expect(poses.map((s) => s.url)).not.toContain("https://exemple.test/chameau.png");
      // Le récit d'abord : la jeep et le ferry sont posés.
      expect(poses.map((s) => s.url)).toContain("https://exemple.test/jeep.png");
      expect(poses.map((s) => s.url)).toContain("https://exemple.test/ferry.png");
      for (const [k, d] of doubles(jours).entries()) {
        const urls = d.flatMap((j) => ((j["stickers"] as { url: string }[] | undefined) ?? []).map((s) => s.url));
        // Jamais deux fois le même sur une double page…
        expect(new Set(urls).size).toBe(urls.length);
        // … ni d'une double page à la suivante.
        const suivante = doubles(jours)[k + 1];
        const urlsSuivantes = (suivante ?? []).flatMap((j) => ((j["stickers"] as { url: string }[] | undefined) ?? []).map((s) => s.url));
        for (const u of urls) expect(urlsSuivantes).not.toContain(u);
        // Deux par page au plus.
        for (const j of d) expect(((j["stickers"] as unknown[]) ?? []).length).toBeLessThanOrEqual(2);
      }
    });

    it("n'imprime plus la mention « Fun fact rédigé par IA » (15/10/2026), et les stickers reprennent son coin", () => {
      const bibliotheque = ["appareil-photo", "carte-postale", "boussole", "globe"].map((famille) => ({
        fichier: `${famille}.png`,
        famille,
        url: `https://exemple.test/${famille}.png`,
        mots: [famille],
      }));
      const jours = M.composerJours(
        ["Paros", "Naxos", "Ios"].map((lieu, n) =>
          etape(
            paragrapheDe(`le port de ${lieu}`, 4),
            ["a", "b", "c", "d"].map((x) => photo(`${lieu}-${x}`)),
            { photos: [], funFacts: [{ texte: `Fait ${n}.`, registre: "histoire", paragraphe: 0, pertinence: 9 }] },
            lieu,
          ),
        ),
        { stickers: bibliotheque, decorations: 4, funFacts: true },
      );
      const avecEncart = jours.filter((j) => (j["fun_facts"] as string[]).length);
      expect(avecEncart.length).toBeGreaterThan(0);
      for (const j of jours) expect(j["ai_note"] ?? "").not.toMatch(/fun fact/i);
    });

    describe("bibliothèque de stickers (Notion, 12/10/2026)", () => {
      const index = JSON.parse(
        readFileSync(resolve(import.meta.dirname, "../../assets/stickers/stickers.json"), "utf8"),
      ) as { stickers: { fichier: string; famille: string; style: string; mots: string[]; maxPt: number; reserve?: string }[] };
      const bibliotheque = index.stickers.map((s) => ({ ...s, url: `https://exemple.test/${s.fichier}` }));
      const posesDe = (jours: Jour[]) =>
        jours.flatMap((j) => (j["stickers"] as { url: string; largeur: number }[] | undefined) ?? []);
      const familleDe = (url: string) => bibliotheque.find((s) => s.url === url)?.famille;
      const voyage = (recits: string[]) =>
        M.composerJours(
          recits.map((recit, n) => etape(recit, [photo(`e${n}-a`), photo(`e${n}-b`)], null, `Lieu ${n}`)),
          { stickers: bibliotheque, decorations: 4 },
        );

      it("pose le sticker dont le récit parle, une famille une fois par double page, jamais un personnage", () => {
        const jours = voyage([
          paragrapheDe("la ville en scooter", 2),
          paragrapheDe("l'aéroport avant notre avion", 2),
          paragrapheDe("la plage de sable blanc", 2),
          paragrapheDe("le marché du matin", 2),
        ]);
        const familles = posesDe(jours).map((s) => familleDe(s.url));
        expect(familles).toContain("scooter");
        expect(familles).toContain("avion");
        expect(familles).not.toContain("personnage");
        for (const d of doubles(jours)) {
          const sur = posesDe(d).map((s) => familleDe(s.url));
          expect(new Set(sur).size).toBe(sur.length);
          expect(sur.length).toBeLessThanOrEqual(4);
        }
      });

      /**
       * **Pas d'avion sur une croisière** (Hugo, 07/12/2026). « Escale » et
       * « embarquement » sont des mots de mer autant que des mots d'avion.
       * Dans le carnet de Gaëlle, « Escale à Savone » et « Embarquement sur
       * le Costa Fascinosa » les portaient dans leur titre : l'avion et les
       * billets d'avion y gagnaient le lien fort (force 2), celui qui passe
       * devant tous les autres, et le Costa partait en avion. Les deux mots
       * ambigus sont sortis des familles d'aviation (`source.json`) ; il
       * reste ceux qui ne parlent que d'avion — « aeroport », « en vol »,
       * « carte d embarquement ».
       */
      it("ne pose pas d'avion sur l'escale ou l'embarquement d'une croisière", () => {
        const escales = ["Escale à Savone", "Embarquement sur le Costa Fascinosa", "Journée en mer"];
        const jours = M.composerJours(
          escales.map((lieu, n) =>
            etape(paragrapheDe(`le pont du navire, à ${lieu}`, 2), [photo(`e${n}-a`), photo(`e${n}-b`)], null, lieu),
          ),
          { stickers: bibliotheque, decorations: 4 },
        );
        const familles = posesDe(jours).map((s) => familleDe(s.url));
        expect(familles.length).toBeGreaterThan(0);
        expect(familles).not.toContain("avion");
        expect(familles).not.toContain("billet-avion");
      });

      /**
       * **Les stickers découpés dans les vraies photos** (Hugo, 10/11/2026).
       * Ils ne se cherchent pas par mots déclencheurs : chacun n'a qu'une
       * place juste, l'étape de la photo dont il sort.
       */
      describe("stickers découpés dans les photos (10/11/2026)", () => {
        const billet = (source: string) => ({
          fichier: "https://exemple.test/billet.png",
          url: "https://exemple.test/billet.png",
          nom: "billet de train",
          famille: "photo-1",
          style: "sticker",
          mots: [],
          largeur: 600,
          hauteur: 300,
          maxPt: 288,
          source,
        });

        /**
         * Quatre étapes, deux photos chacune, et le billet vient de la
         * troisième. Deux paragraphes chacune : l'étape tient sur deux pages,
         * dont une sans la photo du billet — une étape d'une page n'a nulle part
         * où le poser (21/12/2026).
         */
        const voyageAvecBillet = (source: string, decorations = 2) =>
          M.composerJours(
            [0, 1, 2, 3].map((n) =>
              etape(
                [paragrapheDe(`la plage de sable ${n}`, 3), paragrapheDe(`le port ${n}`, 3)].join("\n\n"),
                [photo(`e${n}-a`), photo(`e${n}-b`)],
                null,
                `Lieu ${n}`,
              ),
            ),
            { stickers: [billet(source), ...bibliotheque], decorations },
          );

        const etapeDuSticker = (jours: Jour[], url: string) => {
          let etapeCourante = -1;
          const etapes: number[] = [];
          for (const jour of jours) {
            if (jour["day_intro"]) etapeCourante += 1;
            if (((jour["stickers"] as { url: string }[] | undefined) ?? []).some((s) => s.url === url)) {
              etapes.push(etapeCourante);
            }
          }
          return etapes;
        };

        it("se pose sur l'étape de sa photo, et sur aucune autre", () => {
          const jours = voyageAvecBillet("https://exemple.test/e2-a.jpg");
          // Une seule pose, sur la troisième étape : son billet de Rome n'a
          // rien à faire sur la page de Naples.
          expect(etapeDuSticker(jours, "https://exemple.test/billet.png")).toEqual([2]);
        });

        it("ne se pose jamais sur la page qui montre déjà sa photo", () => {
          const jours = voyageAvecBillet("https://exemple.test/e2-a.jpg");
          for (const jour of jours) {
            const poses = ((jour["stickers"] as { url: string }[] | undefined) ?? []).map((s) => s.url);
            if (!poses.includes("https://exemple.test/billet.png")) continue;
            const sources = ((jour["photos"] ?? []) as unknown as { src: string }[]).map((p) => p.src);
            expect(sources).not.toContain("https://exemple.test/e2-a.jpg");
          }
        });

        it("reste au placard si sa photo n'est dans aucune étape", () => {
          const jours = voyageAvecBillet("https://exemple.test/photo-ecartee.jpg");
          expect(etapeDuSticker(jours, "https://exemple.test/billet.png")).toEqual([]);
        });

        it("disparaît comme les autres quand les décorations sont coupées", () => {
          const jours = voyageAvecBillet("https://exemple.test/e2-a.jpg", 0);
          expect(posesDe(jours)).toEqual([]);
        });
      });

      it("lit tout le récit, pas seulement sa première proposition", () => {
        // Le scooter n'arrive qu'après une virgule : on ne lisait que le début.
        const jours = voyage([paragrapheDe("la ville, puis le port en scooter", 2)]);
        expect(posesDe(jours).map((s) => familleDe(s.url))).toContain("scooter");
      });

      it("ne pose aucun sticker quand aucun mot entier de la double page n'en appelle un (13/12/2026)", () => {
        // « vanille » ne déclenche pas « van », « visage » pas « visa ». Les
        // familles de voyage complétaient ici avant le 13/12/2026 : un appareil
        // photo ou un globe sans rapport avec la page.
        expect(posesDe(voyage([paragrapheDe("un visage, une glace à la vanille", 2)]))).toEqual([]);
      });

      it("ne dépasse jamais la définition du dessin", () => {
        const jours = voyage([paragrapheDe("la ville en scooter", 2), paragrapheDe("la randonnée avec boussole", 2)]);
        for (const s of posesDe(jours)) {
          const sticker = bibliotheque.find((b) => b.url === s.url)!;
          expect(s.largeur).toBeGreaterThan(0);
          expect(s.largeur).toBeLessThanOrEqual(sticker.maxPt);
        }
      });
    });

    it("garde le titre proposé pour le fun fact, et ne répète jamais le même titre deux encarts de suite", () => {
      const analyse = { photos: [], funFact: { texte: "Un fait.", titre: "Culture générale", registre: "histoire", paragraphe: 0, pertinence: 9 } };
      const jours = M.composerJours([etape(paragrapheDe("la plage", 1), [], analyse)], { funFacts: true });
      expect(jours.find((j) => (j["fun_facts"] as string[]).length)?.["fun_facts_title"]).toBe("Culture générale");

      // Six étapes aux fun facts du même registre, sans titre : « Infos »,
      // « Le saviez-vous ? »… varient.
      const tous = M.composerJours(
        ["Paros", "Naxos", "Ios", "Milos", "Sifnos", "Syros"].map((lieu) =>
          etape(paragrapheDe(`le port de ${lieu}`, 2), [], { photos: [], funFact: { texte: `Le port de ${lieu}.`, registre: "cuisine", paragraphe: 0, pertinence: 9 } }, lieu),
        ),
        { funFacts: true },
      );
      const titres = tous.filter((j) => (j["fun_facts"] as string[]).length).map((j) => j["fun_facts_title"] as string);
      expect(titres.length).toBeGreaterThan(1);
      for (const t of titres) expect(["Infos", "Le saviez-vous ?", "Fun fact", "Culture générale"]).toContain(t);
      titres.slice(1).forEach((t, k) => expect(t).not.toBe(titres[k]));
    });
  });

  describe("récit qui contourne une grande photo (maquette faite à la main)", () => {
    /**
     * « Trop de vide ici, dans ce cas de figure je veux toujours deux photos »
     * (Paul, 19/12/2026, devant la page de Gibraltar du carnet de Gaëlle).
     */
    const suite = [paragrapheDe("Gibraltar", 4), paragrapheDe("le rocher", 4), paragrapheDe("les tunnels", 3)].join("\n\n");
    it("a toujours deux photos quand le récit en contourne une et laisse la place", () => {
      const ids = ["a", "b", "c", "d", "e"];
      const analyse = { photos: ids.map((id, i) => ({ id, paragraphe: Math.min(2, i), legende: id === "c" ? "Vue des tunnels" : "" })) };
      const jours = M.composerJours([etape(suite, ids.map((id) => photo(id)), analyse, "Gibraltar")], { pagesAvant: 1 });
      // Les pages de suite : sous un bandeau, une seule photo remplit la page.
      const recits = jours.filter((j) => (j["layout_recit_photo"] || j["layout_split_left"]) && !j["day_intro"]);
      expect(recits.length).toBeGreaterThan(0);
      // Contournées, ou côte à côte quand elles y sont plus grandes (21/12/2026) : deux photos.
      for (const page of recits) expect(page.photos).toHaveLength(2);
      const court = [paragrapheDe("Gibraltar", 2), paragrapheDe("le rocher", 2), paragrapheDe("les tunnels", 2)].join("\n\n");
      const pages = [suite, court]
        .flatMap((r) => M.composerJours([etape(r, ids.map((id, i) => photo(id, i === 2 ? 4 / 3 : 0.75)), analyse, "Gibraltar")], { pagesAvant: 1 }))
        .filter((j) => j["layout_recit_photo"] && !j["day_intro"]);
      expect(pages.length).toBeGreaterThan(0);
      for (const page of pages) {
        expect(page.photos).toHaveLength(2);
        const [a, b] = page.photos as unknown as { cadre: { l: number; h: number }; angle: number }[];
        // Chacune à sa taille, en diagonale, penchées en sens opposés.
        for (const { cadre } of [a!, b!]) expect((cadre.l * cadre.h) / (419.5 * 595.3)).toBeGreaterThanOrEqual(0.08);
        expect(a!.angle * b!.angle).toBeLessThan(0);
        expect(page["contourne_cale"]).toBeGreaterThan(0);
        // Le bas est pris par la seconde photo : pas de post-it par-dessus.
        expect(page["fun_facts"]).toEqual([]);
      }
    });

    it("ne contourne pas une photo seule quand le bas de la page resterait blanc : elle grandit sous le récit", () => {
      const analyse = { photos: [{ id: "riz", paragraphe: 0, scene: "rizières en terrasses", legende: "Rizières de Banaue" }] };
      // Deux phrases, la moitié de ce que chacune des deux pages portait quand
      // l'étape devait être paire : elle tient maintenant sur une page
      // (21/12/2026), où ce récit court laisse toujours le bas libre.
      const jours = M.composerJours([etape(paragrapheDe("les rizières", 2), [photo("riz", 0.75)], analyse, "Banaue")]);
      expect(jours.some((j) => j["layout_recit_photo"])).toBe(false);
      const page = jours.find((j) => j.photos.length)!;
      expect(page.photos[0]).toMatchObject({ label: "Rizières de Banaue" });
      const { l, h } = (page.photos[0] as unknown as { cadre: { l: number; h: number } }).cadre;
      // 165 × 162 pt avant, au milieu d'un blanc.
      expect(l * h).toBeGreaterThan(1.5 * 165 * 162);
    });

    it("garde la grande photo en tête pour une photo en largeur", () => {
      const jours = M.composerJours([etape(paragrapheDe("la baie", 2), [photo("baie", 1.5)])]);
      expect(jours.some((j) => j["layout_recit_photo"])).toBe(false);
    });

    it("pose le fun fact à côté de la photo, sous le récit, plutôt que sous une photo contournée", () => {
      const analyse = {
        photos: [{ id: "riz", paragraphe: 0, scene: "rizières" }],
        funFact: { texte: "Les rizières de Banaue ont deux mille ans.", titre: "Infos", registre: "histoire", paragraphe: 0, pertinence: 9 },
      };
      const jours = M.composerJours([etape(paragrapheDe("les rizières", 4), [photo("riz", 0.75)], analyse, "Banaue")], { funFacts: true });
      const page = jours.find((j) => (j["fun_facts"] as string[]).length)!;
      expect(page["layout_recit_photo"]).toBe(false);
      expect(page.photos).toHaveLength(1);
      expect(page["fun_facts_title"]).toBe("Infos");
    });
  });

  describe("trios (une photo en haut, deux en bas)", () => {
    // Deux paragraphes courts sur la page à bandeau, un troisième sur la page de suite.
    const recit = [paragrapheDe("la plage", 2), paragrapheDe("le port", 2), paragrapheDe("la ville", 2)].join(" ");
    const layoutDe = (j: Jour) =>
      j["layout_trio_portrait"] ? "trio_portrait" : j["layout_trio_landscape"] ? "trio_landscape" : j["layout_collage"] ? "collage" : "autre";

    it("ne met que deux photos dans une bande de récit, pour qu'elles soient grandes", () => {
      // Trois colonnes ramènent chaque photo à 156 pt de large, deux à 217 pt
      // (`photosParPageDeRecit`). Le trio, lui, garde ses trois images.
      const photos = ["a", "b", "c", "d", "e", "f", "g", "h"].map((id) => photo(id));
      const jours = M.composerJours([etape(recit, photos)]);
      const bandes = jours.filter(
        (j) => !j["layout_photo_page"] && !j["layout_trio_portrait"] && !j["layout_trio_landscape"],
      );
      expect(bandes.length).toBeGreaterThan(0);
      expect(Math.max(...bandes.map((j) => j.photos.length))).toBeLessThanOrEqual(2);
      // Et aucune photo n'est perdue en route.
      expect(jours.flatMap((j) => j.photos.map(url)).sort()).toEqual(photos.map((p) => p.src).sort());
    });

    // Cinq photos, pas six : une bande de récit n'en porte plus que deux
    // (`PHOTOS_PAR_BANDE`), le trio garde ses trois.
    it("pose trois portraits d'une page de suite courte en trio portrait", () => {
      const jours = M.composerJours([etape(recit, ["a", "b", "c", "d", "e"].map((id) => photo(id)))]);
      expect(jours).toHaveLength(2);
      expect(jours[0]!["day_intro"]).toBeTruthy();
      expect(jours[0]!.photos).toHaveLength(2);
      expect(layoutDe(jours[1]!)).toBe("trio_portrait");
    });

    it("met la photo paysage en bas d'un trio paysage, sous la grande photo (maquettes du 15/10/2026)", () => {
      const photos = ["a", "b", "c", "d"].map((id) => photo(id)).concat(photo("large", 1.5));
      const jours = M.composerJours([etape(recit, photos)]);
      expect(layoutDe(jours[1]!)).toBe("trio_landscape");
      expect(url(jours[1]!.photos[2]!)).toContain("/large.");
      expect(jours[1]!["trio_cote"]).toBe("gauche");
    });

    it("n'en fait jamais sur la première page d'une étape", () => {
      const jours = M.composerJours([etape(paragrapheDe("la plage", 2), ["a", "b", "c"].map((id) => photo(id)))]);
      expect(jours.length % 2).toBe(0);
      expect(jours[0]!["day_intro"]).toBeTruthy();
      expect(layoutDe(jours[0]!)).not.toMatch(/^trio/);
    });

    it("garde le collage quand une photo y serait trop rognée", () => {
      // Deux paysages sur trois : l'une irait dans un emplacement portrait du bas.
      const photos = ["a", "b", "c", "d"].map((id) => photo(id)).concat(photo("l1", 1.5), photo("l2", 1.5));
      const jours = M.composerJours([etape(recit, photos)]);
      expect(jours.map(layoutDe)).not.toContain("trio_landscape");
      expect(jours.map(layoutDe)).not.toContain("trio_portrait");
    });
  });

  describe("cadre des cartes de chapitre", () => {
    const lieu = (nom: string, lat: number, lon: number, pays = "GR") => ({ nom, pays, lat, lon });

    it("se cadre sur les lieux du voyage, pas sur le pays entier", () => {
      const cyclades = [lieu("Paros", 37.08, 25.15), lieu("Naxos", 37.1, 25.38), lieu("Ios", 36.73, 25.28), lieu("Mykonos", 37.45, 25.33)];
      const [o, s, e, n] = M.cadreDuVoyage(cyclades, "GR", contours)!;
      for (const l of cyclades) {
        expect(l.lon).toBeGreaterThan(o);
        expect(l.lon).toBeLessThan(e);
        expect(l.lat).toBeGreaterThan(s);
        expect(l.lat).toBeLessThan(n);
      }
      // Ni Athènes ni la Crète.
      expect(o).toBeGreaterThan(24);
      expect(s).toBeGreaterThan(35.5);
    });

    it("garde au moins un degré de côté autour d'un lieu unique", () => {
      const [o, s, e, n] = M.cadreDuVoyage([lieu("Ios", 36.73, 25.28)], "GR", contours)!;
      expect(n - s).toBeCloseTo(1, 2);
      expect(e - o).toBeGreaterThan(1);
    });

    it("ne dépasse pas le pays quand le voyage le parcourt en entier", () => {
      const tour = [lieu("Thessalonique", 40.64, 22.94), lieu("Héraklion", 35.34, 25.13), lieu("Rhodes", 36.43, 28.22), lieu("Corfou", 39.62, 19.92)];
      const [o, s, e, n] = M.cadreDuVoyage(tour, "GR", contours)!;
      expect(o).toBeGreaterThanOrEqual(19);
      expect(e).toBeLessThanOrEqual(29);
      expect(s).toBeGreaterThanOrEqual(34);
      expect(n).toBeLessThanOrEqual(42.2);
    });

    /**
     * **La carte ne relie plus que des étapes qui se suivent** (Hugo,
     * 08/12/2026). Elle ne retenait que les étapes précédentes du même pays :
     * sur la V3, Barcelone était reliée à Cadix en droite ligne à travers
     * l'Espagne, alors que le bateau était passé par Lisbonne entre les deux.
     * Une escale seule dans son pays n'est pas un séjour non plus : elle
     * recevait une carte du pays, jamais le trajet.
     */
    it("trace le trajet réellement parcouru, sans sauter les étapes des autres pays", () => {
      const port = (nom: string, pays: string, lat: number, lon: number) => ({ nom, pays, lat, lon });
      const escale = (nom: string, pays: string, lat: number, lon: number) =>
        etape(paragrapheDe("le port", 1), [], { lieu: port(nom, pays, lat, lon), lieux: [], photos: [] }, nom);
      const requetes: { points: { label: string }[]; ville?: boolean }[] = [];
      M.composerJours(
        [
          escale("Marseille", "FR", 43.3, 5.37),
          escale("Barcelone", "ES", 41.39, 2.17),
          escale("Lisbonne", "PT", 38.72, -9.14),
          escale("Cadix", "ES", 36.53, -6.29),
        ],
        { contours, dessinerCarte: (r: { points: { label: string }[] }) => (requetes.push(r), "data:image/svg+xml;base64,") },
      );
      expect(requetes).toHaveLength(4);
      const noms = (n: number) => requetes[n]!.points.map((p) => p.label);
      // Lisbonne est une escale unique au Portugal : elle a droit au trajet,
      // pas à une carte du pays.
      expect(noms(2)).toEqual(["Marseille", "Barcelone", "Lisbonne"]);
      // Cadix passe par Lisbonne au lieu de sauter depuis Barcelone — et le
      // trajet ne remonte que trois étapes, sinon le détour en mer force la
      // carte à dézoomer jusqu'à toute la Méditerranée.
      expect(noms(3)).toEqual(["Barcelone", "Lisbonne", "Cadix"]);
      expect(requetes.some((r) => r.ville)).toBe(false);
    });

    /**
     * **Le cadre suit le trajet, et grandit avec lui** (Hugo, 08/12/2026).
     * Il était figé sur tout ce que le voyage parcourt dans un pays, le même
     * d'un chapitre à l'autre. Depuis que la carte montre le chemin réellement
     * parcouru, chaque chapitre se cadre sur ce qu'il a derrière lui — plus les
     * lieux que son propre récit nomme, sans quoi une escale isolée se cadrerait
     * sur son seul point.
     */
    it("cadre chaque chapitre sur le chemin parcouru et les lieux qu'il nomme", () => {
      const analyse = (nom: string, lat: number, lon: number, lieux: unknown[] = []) => ({ lieu: lieu(nom, lat, lon), lieux, photos: [] });
      const requetes: { cadre: number[] }[] = [];
      M.composerJours(
        [
          etape(paragrapheDe("le port", 1), [], analyse("Paros", 37.08, 25.15, [lieu("Antiparos", 37.04, 25.08)]), "Paros"),
          etape(paragrapheDe("la plage", 1), [], analyse("Amorgos", 36.83, 25.9), "Amorgos"),
        ],
        { contours, dessinerCarte: (r: { cadre: number[] }) => (requetes.push(r), "data:image/svg+xml;base64,") },
      );
      expect(requetes).toHaveLength(2);
      // Le premier chapitre : Paros et l'Antiparos de son récit, pas Amorgos,
      // où le voyage n'est pas encore allé.
      const [o1, , e1] = requetes[0]!.cadre;
      expect(o1).toBeLessThan(25.08);
      expect(e1).toBeLessThan(25.9);
      // Le second : le chemin Paros → Amorgos.
      const [, , e2] = requetes[1]!.cadre;
      expect(e2).toBeGreaterThan(25.9);
      expect(requetes[1]!.cadre).not.toEqual(requetes[0]!.cadre);
    });
  });

  /**
   * La croisière de Gaëlle (Hugo, 09/12/2026) : le récit ne raconte que deux
   * traversées sur huit, et les cartes traçaient les six autres en ligne
   * droite par-dessus l'Espagne — l'une au pointillé de la marche.
   */
  describe("une croisière qui ne raconte pas chaque traversée", () => {
    type Point = { label: string; mode: string | null; via?: [number, number][]; secondaire?: boolean; etat?: string; lat: number; lon: number };
    type Requete = { points: Point[]; cadre: number[]; courbes?: boolean; regions: string[] };
    const cartesDe = (etapes: typeof croisiere) => {
      const requetes: Requete[] = [];
      M.composerJours(
        etapes.map((e) => etape(paragrapheDe("le port", 1), [], { ...e.analyse, photos: [] }, e.analyse.lieu.nom)),
        { contours, dessinerCarte: (r: Requete) => (requetes.push(r), "data:image/svg+xml;base64,") },
      );
      return requetes;
    };

    it("trace en bateau, par la mer, les traversées que le récit tait", () => {
      const cartes = cartesDe(croisiere);
      // L'escale de chaque carte : la seule qui ne soit pas en retrait.
      const arrivee = (nom: string) => cartes.map((c) => c.points.find((p) => !p.secondaire)!).find((p) => p.label === nom)!;
      // (Gibraltar n'a pas de carte ici : les contours du monde ne le situent pas.)
      for (const nom of ["Lisbonne", "Malaga", "Ibiza"]) {
        expect(arrivee(nom).mode, nom).toBe("bateau");
        expect(arrivee(nom).via!.length, nom).toBeGreaterThan(0);
      }
      // Du port au centre de Cadix à pied : ce n'est pas ainsi qu'on est venu de Lisbonne.
      expect(arrivee("Cadix").mode).toBe("bateau");
    });

    it("laisse inconnue une jambe dès que le voyage ne se fait plus qu'en bateau", () => {
      const { barcelone, cadix } = villes;
      const cartes = cartesDe([
        ...croisiere.slice(0, 3),
        etapeA(cadix, [trajetDe(barcelone, cadix, "voiture")]),
        ...croisiere.slice(6),
      ]);
      const malaga = cartes.map((c) => c.points.find((p) => !p.secondaire) ?? c.points[c.points.length - 1]!).find((p) => p.label === "Malaga")!;
      expect(malaga.mode).toBeNull();
      expect(malaga.via).toBeUndefined();
    });

    /**
     * **Une croisière, une seule carte** (Hugo, 10/12/2026 — retour de
     * Gaëlle : « des courbes allant de ville en ville, de manière cohérente
     * tout au long du voyage »). Les cartes se cadraient sur l'escale et les
     * deux d'avant : de 4,4° à 25,1° de large d'une page à l'autre, et le
     * port de départ, revenu en fin de voyage, avait une carte de la France.
     */
    it("montre toute la croisière, dans le même cadre, sur chaque carte de chapitre", () => {
      const cartes = cartesDe(croisiere);
      const escales = V.lieuxDeSejour(croisiere).map((l) => l.nom);
      expect(cartes.length).toBeGreaterThanOrEqual(5);
      for (const carte of cartes) {
        expect(carte.cadre).toEqual(cartes[0]!.cadre);
        expect(carte.courbes).toBe(true);
        expect(carte.points.map((p) => p.lat)).toEqual(V.lieuxDeSejour(croisiere).map((l) => l.lat));
        // Une seule escale mise en avant, celle du chapitre ; avant elle le chemin fait, après lui le reste.
        const k = carte.points.findIndex((p) => !p.secondaire);
        expect(carte.points.filter((p) => !p.secondaire)).toHaveLength(1);
        expect(carte.points.map((p) => p.etat)).toEqual(carte.points.map((_, i) => (i < k ? "passe" : i === k ? "courant" : "avenir")));
        expect(carte.regions).toEqual([V.lieuxDeSejour(croisiere)[k]!.pays]);
      }
      // Le chapitre avance d'une escale à l'autre, du départ au retour.
      expect(cartes.map((c) => c.points.find((p) => !p.secondaire)!.label)).toEqual(
        escales.filter((nom) => nom !== "Gibraltar"),
      );
      // Le cadre contient toute la croisière, détours en mer compris.
      const [o, s, e, n] = cartes[0]!.cadre as [number, number, number, number];
      for (const p of cartes[0]!.points.flatMap((x) => [[x.lon, x.lat], ...(x.via || [])])) {
        expect(p[0]).toBeGreaterThanOrEqual(o);
        expect(p[0]).toBeLessThanOrEqual(e);
        expect(p[1]).toBeGreaterThanOrEqual(s);
        expect(p[1]).toBeLessThanOrEqual(n);
      }
    });

    it("garde les cartes d'avant pour un voyage qui n'est pas une croisière", () => {
      const { barcelone, cadix } = villes;
      const cartes = cartesDe([...croisiere.slice(0, 3), etapeA(cadix, [trajetDe(barcelone, cadix, "voiture")]), ...croisiere.slice(6)]);
      expect(cartes.some((c) => c.courbes)).toBe(false);
      expect(new Set(cartes.map((c) => JSON.stringify(c.cadre))).size).toBeGreaterThan(1);
    });

    /**
     * Avec les contours détaillés que l'atelier charge, la mer la plus proche
     * de Lisbonne est l'estuaire du Tage, fermé dans la grille, et l'écart
     * d'une case au rivage referme le détroit de Gibraltar : deux jambes sur
     * huit n'avaient pas de route.
     */
    it("trouve la route en mer de chaque jambe avec les contours détaillés, sans toucher terre", () => {
      const detail = ["FR", "IT", "ES", "PT", "GI", "MA", "DZ", "MC"].map(
        (code) =>
          JSON.parse(readFileSync(resolve(import.meta.dirname, `../../assets/maps/detail/${code}.json`), "utf8")) as {
            rings: [number, number][][];
          },
      );
      const terres = detail.flatMap((p) => p.rings);
      const boites = terres.map((r) => [
        Math.min(...r.map((p) => p[0])),
        Math.min(...r.map((p) => p[1])),
        Math.max(...r.map((p) => p[0])),
        Math.max(...r.map((p) => p[1])),
      ]);
      const surTerre = ([x, y]: [number, number]) =>
        terres.some((r, k) => {
          const [o, s, e, n] = boites[k] as [number, number, number, number];
          if (x < o || x > e || y < s || y > n) return false;
          let dedans = false;
          for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
            const [xi, yi] = r[i]!;
            const [xj, yj] = r[j]!;
            if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) dedans = !dedans;
          }
          return dedans;
        });
      const km = (a: [number, number], b: [number, number]) =>
        V.distanceKm({ lon: a[0], lat: a[1] }, { lon: b[0], lat: b[1] });
      const sejours = V.lieuxDeSejour(croisiere);
      for (let i = 1; i < sejours.length; i += 1) {
        const [de, vers] = [sejours[i - 1]!, sejours[i]!];
        const jambe = `${de.nom} → ${vers.nom}`;
        const passages = M.passagesEnMer(de, vers, terres);
        expect(passages, jambe).not.toBeNull();
        const [a, b] = [[de.lon, de.lat], [vers.lon, vers.lat]] as [number, number][];
        const ligne = [a!, ...passages!, b!];
        // Tous les trois kilomètres, hors de l'approche des ports : un port est enclavé dans la grille.
        let aTerre = 0;
        for (let s = 1; s < ligne.length; s += 1) {
          const n = Math.max(2, Math.ceil(km(ligne[s - 1]!, ligne[s]!) / 3));
          for (let k = 0; k < n; k += 1) {
            const u = (k + 0.5) / n;
            const p: [number, number] = [
              ligne[s - 1]![0] + u * (ligne[s]![0] - ligne[s - 1]![0]),
              ligne[s - 1]![1] + u * (ligne[s]![1] - ligne[s - 1]![1]),
            ];
            if (km(p, a!) > 30 && km(p, b!) > 30 && surTerre(p)) aTerre += 1;
          }
        }
        expect(aTerre, jambe).toBe(0);
      }
    });
  });

  describe("séjour dans une seule ville", () => {
    const lieu = (nom: string, lat: number, lon: number) => ({ nom, pays: "FR", lat, lon });
    const paris = lieu("Paris", 48.8566, 2.3522);
    const jour = (lieux: ReturnType<typeof lieu>[], sujet: string) =>
      etape(paragrapheDe(sujet, 1), [], { lieu: paris, lieux, photos: [] }, "Paris");
    type Requete = {
      cadre: [number, number, number, number];
      points: { label: string; secondaire?: boolean }[];
      ville?: boolean;
      titre?: string;
    };
    const requetes = (etapes: unknown[]) => {
      const liste: Requete[] = [];
      M.composerJours(etapes, { contours, dessinerCarte: (r: Requete) => (liste.push(r), "data:image/svg+xml;base64,") });
      return liste;
    };

    it("ouvre sur le pays avec la ville située, puis zoome sur la ville et trace les déplacements", () => {
      const cartes = requetes([
        jour([lieu("Tour Eiffel", 48.8584, 2.2945)], "la tour"),
        jour([lieu("Louvre", 48.8606, 2.3376), lieu("Tuileries", 48.8635, 2.327)], "le musée"),
        jour([], "un jour au lit"),
        jour([lieu("Montmartre", 48.8867, 2.3431)], "la butte"),
      ]);
      expect(cartes).toHaveLength(3);

      // Le pays entier, la ville seule.
      const [o, s, e, n] = cartes[0]!.cadre;
      expect(e - o).toBeGreaterThan(8);
      expect(n - s).toBeGreaterThan(8);
      expect(cartes[0]!.points.map((p) => p.label)).toEqual(["Paris"]);

      // La ville : les lieux du jour nommés, la tour Eiffel déjà passée en petit point, le trajet.
      const ville = cartes[1]!;
      expect(ville.cadre[3] - ville.cadre[1]).toBeLessThan(0.3);
      expect(ville.points.map((p) => [p.label, Boolean(p.secondaire)])).toEqual([
        ["Tour Eiffel", true],
        ["Louvre", false],
        ["Tuileries", false],
      ]);
      expect(ville.ville).toBe(true);
      expect(ville.titre).toBe("Paris");

      // Le jour sans nouveau lieu n'ouvre pas de chapitre ; le suivant prolonge le parcours.
      expect(cartes[2]!.points.map((p) => p.label)).toEqual(["Tour Eiffel", "Louvre", "Tuileries", "Montmartre"]);
      expect(cartes[2]!.cadre).toEqual(ville.cadre);
    });

    it("ne prend pas un voyage de plusieurs villes pour un séjour", () => {
      const cartes = requetes([
        etape(paragrapheDe("le port", 1), [], { lieu: lieu("Marseille", 43.2965, 5.3698), photos: [] }, "Marseille"),
        etape(paragrapheDe("la place", 1), [], { lieu: lieu("Lyon", 45.764, 4.8357), photos: [] }, "Lyon"),
      ]);
      expect(cartes[0]!.points.map((p) => p.label)).toEqual(["Marseille"]);
      expect(cartes[0]!.cadre[2] - cartes[0]!.cadre[0]).toBeLessThan(5);
      expect(cartes[1]!.ville).toBeUndefined();
    });
  });

  describe("fun facts", () => {
    const encart = (texte: string, pertinence: number, registre = "histoire") => ({
      photos: [],
      funFact: { texte, titre: "Fun fact", registre, paragraphe: 0, pertinence },
    });
    // Une page par étape : un paragraphe court, sans photo.
    const etapes = (notes: [number, string?][]) =>
      notes.map(([note, registre], i) => etape(paragrapheDe(`le lieu ${i}`, 1), [], encart(`Fait n° ${i}.`, note, registre), `Lieu ${i}`));
    const encarts = (jours: Jour[]) => jours.map((j) => (j["fun_facts"] as string[])[0] ?? null);

    it("n'en met aucun quand le réglage du carnet est coupé", () => {
      expect(encarts(M.composerJours(etapes([[9], [9]]), { funFacts: false }))).toEqual([null, null]);
    });

    it("n'imprime ni un encart sous le seuil de pertinence, ni un encart trop long", () => {
      const jours = M.composerJours(
        [
          etape(paragrapheDe("la plage", 1), [], encart("Un fait sans intérêt.", 4)),
          etape(paragrapheDe("le port", 1), [], encart("x".repeat(141), 9)),
        ],
        { funFacts: true },
      );
      expect(encarts(jours)).toEqual([null, null]);
    });

    it("dit au journal pourquoi un fun fact n'est pas imprimé", () => {
      const lignes: string[] = [];
      M.composerJours(
        [
          etape(paragrapheDe("la plage", 1), [], encart("Un fait sans intérêt.", 4)),
          etape(paragrapheDe("le port", 1), [], { photos: [] }),
          // Deux pages de récit chargées, trois photos sur chacune : pas de place.
          etape(
            Array.from({ length: 4 }, (_, i) => paragrapheDe(`la ville ${i}`, 2)).join(" "),
            ["a", "b", "c", "d", "e", "f"].map((id) => photo(id)),
            encart("Un fait remarquable.", 9),
          ),
        ],
        { funFacts: true, journal: (t: string) => lignes.push(t) },
      );
      const rapport = lignes.find((l) => l.startsWith("fun facts non imprimés")) ?? "";
      expect(rapport).toContain("étape 1 : fun fact(s) noté(s) sous 5/10");
      expect(rapport).toContain("étape 2 : l'analyse n'a proposé aucun fun fact");
      // Les pages de récit de l'étape 3 sont pleines, mais une de ses planches
      // a un emplacement libre (14/10/2026) : son fun fact s'imprime.
      expect(rapport).not.toContain("étape 3");
    });

    it("en met un toutes les trois pages, pile à sa place quand un fun fact y tient", () => {
      const jours = M.composerJours(
        etapes([[7, "histoire"], [9, "echelle"], [7, "cuisine"], [7, "record"], [8, "usage-local"]]),
        { funFacts: true },
      );
      // La promesse est une fréquence : le 7 de la page visée passe devant le
      // 9 ou le 8 d'une page voisine.
      expect(encarts(jours)).toEqual(["Fait n° 0.", null, null, "Fait n° 3.", null]);
      expect(["Infos", "Le saviez-vous ?", "Fun fact", "Culture générale"]).toContain(jours[0]?.["fun_facts_title"]);
      expect(jours[0]?.["ai_note"]).toBeUndefined();
    });

    it("évite deux encarts du même registre à la suite quand il y a mieux", () => {
      const jours = M.composerJours(etapes([[8, "histoire"], [7, "echelle"], [7, "cuisine"], [7, "histoire"]]), {
        funFacts: true,
      });
      // À la page visée, un fun fact du même registre que le précédent ; une
      // page avant, un autre registre : il passe devant.
      expect(encarts(jours)).toEqual(["Fait n° 0.", null, "Fait n° 2.", null]);
    });

    it("tient la promesse d'environ un toutes les trois pages, même dans un carnet chargé en photos", () => {
      // Dix étapes, trois photos par page de récit (comme le carnet de Hugo du
      // 13/10/2026), trois fun facts proposés par étape, notés 5 à 9.
      const lourdes = Array.from({ length: 10 }, (_, e) =>
        etape(
          [paragrapheDe(`la ville ${e}`, 3), paragrapheDe(`le port ${e}`, 3)].join(" "),
          Array.from({ length: 9 }, (_, k) => photo(`${e}-${k}`)),
          {
            photos: [],
            funFacts: [9, 7, 5].map((note, k) => ({ texte: `Fait ${e}.${k}.`, registre: ["record", "histoire", "cuisine"][k], paragraphe: 0, pertinence: note })),
          },
          `Lieu ${e}`,
        ),
      );
      const jours = M.composerJours(lourdes, { funFacts: true });
      const poses = jours.map((j, i) => ((j["fun_facts"] as string[]).length ? i : -1)).filter((i) => i >= 0);
      // **Une toutes les trois à quatre pages** (Hugo, 08/12/2026). La promesse
      // disait trois. Depuis que le récit porte ses photos au lieu de les
      // reléguer en planche (`COUT_PHOTO_EN_FIN`), les places se raréfient, et
      // ce n'est pas un défaut de code : une page à deux photos ne tient que
      // 120 signes avec un fun fact, contre 320 sans, et les planches qui en
      // portaient sont moins nombreuses. Hugo a tranché pour le rythme
      // texte-photos en connaissance de ce prix.
      expect(poses.length, `${poses.length} encarts pour ${jours.length} pages`).toBeGreaterThanOrEqual(
        Math.floor(jours.length / 4),
      );
      expect(poses.length, `${poses.length} encarts pour ${jours.length} pages`).toBeLessThanOrEqual(
        Math.ceil(jours.length / 3),
      );
      // La cadence s'est décalée, elle ne s'est pas défaite : les écarts restent
      // réguliers — jamais plus près que deux pages, jamais au-delà de cinq.
      for (let k = 1; k < poses.length; k += 1) {
        expect(poses[k]! - poses[k - 1]!).toBeGreaterThanOrEqual(2);
        expect(poses[k]! - poses[k - 1]!).toBeLessThanOrEqual(5);
      }
      // L'encart posé dans une case de planche se vérifie au-dessus
      // (« des photos seules peuvent porter un encart ») : dans un carnet aussi
      // chargé, les planches sont devenues trop rares pour qu'on l'exige ici.
      // Aucune photo perdue. Les étapes peuvent être impaires : leurs photos
      // de fin font un album (Paul, 21/12/2026).
      expect(jours.flatMap((j) => j.photos)).toHaveLength(90);
    });

    it("met le fun fact d'une page de photos à la place d'une photo, ou dans le coin d'un album de deux (21/12/2026)", () => {
      // Six photos par étape : les deux pages de récit en portent quatre, les
      // deux autres font un album (Paul, 21/12/2026). Sa diagonale laisse un
      // coin libre au post-it : aucune photo ne lui cède sa place ni ne
      // rétrécit — dans une case, à deux photos et plus, il les réduisait à
      // 137 pt (19/12/2026).
      const etapes = Array.from({ length: 6 }, (_, e) =>
        etape(
          [paragrapheDe(`la ville ${e}`, 3), paragrapheDe(`le port ${e}`, 3)].join(" "),
          Array.from({ length: 6 }, (_, k) => photo(`${e}-${k}`)),
          { photos: [], funFacts: [9, 8, 7].map((note, k) => ({ texte: `Fait ${e}.${k}.`, registre: ["record", "histoire", "cuisine"][k], paragraphe: 0, pertinence: note })) },
          `Lieu ${e}`,
        ),
      );
      const jours = M.composerJours(etapes, { funFacts: true });
      const planches = jours.filter((j) => j["layout_photo_page"] && (j["fun_facts"] as string[]).length);
      expect(planches.length).toBeGreaterThan(0);
      for (const j of planches) {
        if (j.photos.length === 1) {
          // Une photo et le fun fact : il prend la seconde case de l'album.
          expect(j["case_fun_fact"]).toBeGreaterThanOrEqual(0);
        } else {
          expect(j.photos).toHaveLength(2);
          expect(j["case_fun_fact"]).toBeUndefined();
        }
        expect(j["planche_colonnes"] || j["pleine_page"]).toBeFalsy();
      }
      // Plus de post-it posé sur une bande de photos.
      expect(jours.some((j) => j["postit_bande"])).toBe(false);
      // Aucune photo perdue.
      expect(jours.flatMap((j) => j.photos)).toHaveLength(36);
    });

    it("ne prend plus la place d'une photo dans une bande : à trois, elles ne font que 7 % de la page", () => {
      // Jusqu'au 19/12/2026, le fun fact entrait dans la bande en troisième
      // case, et ses deux voisines tombaient à 103 pt de large (Paul).
      const recit = Array.from({ length: 4 }, (_, i) => paragrapheDe(`la ville ${i}`, 2)).join(" ");
      const jours = M.composerJours(
        [etape(recit, Array.from({ length: 5 }, (_, k) => photo(`p${k}`)), encart("Un fait.", 9))],
        { funFacts: true },
      );
      expect(jours.some((x) => x["layout_collage"] || x["layout_split_left"])).toBe(true);
      for (const j of jours.filter((x) => x["layout_collage"] || x["layout_split_left"])) expect(j["case_fun_fact"]).toBeUndefined();
    });

    it("pose l'encart à côté de la photo flottante plutôt que sous une grande photo en tête", () => {
      // Un récit court, réparti sur deux pages ; la photo et l'encart sur la première.
      const jours = M.composerJours([etape(paragrapheDe("la plage", 4), [photo("p", 1.4)], encart("Fait.", 9))], {
        funFacts: true,
      });
      const hote = jours.find((j) => (j["fun_facts"] as string[]).length)!;
      expect(hote["layout_hero_top"]).toBe(false);
      expect(hote["layout_story_opener"]).toBe(true);
      expect(hote.photos).toHaveLength(1);
      expect(encarts(jours).filter(Boolean)).toEqual(["Fait."]);
    });
  });

  describe("quiz (Hugo, 15/10/2026)", () => {
    const quizSur = (i: number, reponse = `Réponse ${i}`) => ({
      question: `Question n° ${i} ?`,
      choix: [reponse, `Leurre ${i}a`, `Leurre ${i}b`],
      reponse,
    });
    // Une étape d'un paragraphe court, sans photo : ses pages peuvent porter un quiz.
    const etapes = (n: number, analyse = (i: number): unknown => ({ photos: [], quiz: quizSur(i) })) =>
      Array.from({ length: n }, (_, i) => etape(paragrapheDe(`le lieu ${i}`, 1), [], analyse(i), `Lieu ${i}`));
    const etapeDe = (jours: Jour[]) =>
      jours.reduce<number[]>((rangs, j) => [...rangs, (rangs.at(-1) ?? -1) + (j["day_intro"] ? 1 : 0)], []);
    const quizPoses = (jours: Jour[]) => {
      const rangs = etapeDe(jours);
      return jours.flatMap((j, i) => (j["quiz"] ? [{ etape: rangs[i]!, page: i, quiz: sansInsecables(j["quiz"]) as Record<string, unknown> }] : []));
    };

    it("n'en met aucun quand le réglage du carnet est coupé", () => {
      expect(quizPoses(M.composerJours(etapes(4), { quiz: false }))).toEqual([]);
      expect(quizPoses(M.composerJours(etapes(4)))).toEqual([]);
    });

    it("en pose environ un toutes les trois étapes, un par étape au plus, sur sa première page", () => {
      const jours = M.composerJours(etapes(10), { quiz: true });
      const poses = quizPoses(jours);
      expect(poses.map((q) => q.etape)).toEqual([0, 3, 6, 9]);
      for (const { etape: e, page, quiz } of poses) {
        // La première page de l'étape, dans la forme du gabarit.
        expect(jours[page]!["day_intro"]).toBeTruthy();
        expect(quiz).toEqual({ question: `Question n° ${e} ?`, choices: [`Réponse ${e}`, `Leurre ${e}a`, `Leurre ${e}b`], answer: `Réponse ${e}` });
        expect(jours[page]!["ai_note"]).toBe("Quiz rédigé par IA");
      }
    });

    it("reprend tel quel le quiz déjà rédigé que l'app apporte", () => {
      const quiz = { question: "Qui a renversé le café ?", choices: ["Clara", "Hugo", "Le serveur"], answer: "Hugo" };
      const [premiere] = M.composerJours([{ ...etape(paragrapheDe("le port", 1), []), quiz }], { quiz: true });
      expect(sansInsecables(premiere!["quiz"])).toEqual(quiz);
    });

    it("ne prend jamais la place d'une photo, d'un fun fact ni d'une carte", () => {
      // Une étape sur deux sans photo : c'est elle qui a une page libre. Une
      // étape à une photo tient maintenant sur sa page (21/12/2026), photo
      // comprise, et n'en a plus.
      const lourdes = Array.from({ length: 6 }, (_, e) =>
        etape(
          [paragrapheDe(`la ville ${e}`, 2), paragrapheDe(`le port ${e}`, 2)].join(" "),
          Array.from({ length: e % 2 ? 6 : 0 }, (_, k) => photo(`${e}-${k}`)),
          {
            photos: [],
            quiz: quizSur(e),
            funFacts: [{ texte: `Fait ${e}.`, registre: "histoire", paragraphe: 0, pertinence: 9 }],
          },
          `Lieu ${e}`,
        ),
      );
      const jours = M.composerJours(lourdes, { quiz: true, funFacts: true });
      expect(jours.some((jour) => jour["quiz"])).toBe(true);
      for (const j of jours.filter((jour) => jour["quiz"])) {
        expect(j.photos).toHaveLength(0);
        expect(j["fun_facts"]).toEqual([]);
        expect(j["map"] ?? j["map_svg"]).toBeUndefined();
        expect(j["layout_story_opener"] || j["layout_story_facts"] || j["layout_story_full"]).toBe(true);
      }
      expect(jours.flatMap((j) => j.photos)).toHaveLength(3 * 6);
    });

    it("ne se pose pas sur la page dont le récit donne la réponse", () => {
      // Le récit se répartit sur deux pages ; la réponse n'est que sur la première.
      const recit = [paragrapheDe("la crique", 2), paragrapheDe("le port", 2)].join(" ");
      const jours = M.composerJours([etape(recit, [], { photos: [], quiz: quizSur(0, "la crique") })], { quiz: true });
      expect(jours).toHaveLength(2);
      const poses = quizPoses(jours);
      expect(poses.map((q) => q.page)).toEqual([1]);
      expect(texteDes([jours[1]!])).not.toContain("la crique");
    });

    it("n'imprime pas un quiz mal formé", () => {
      const malFormes = [
        { question: "", choix: ["a", "b"], reponse: "a" },
        { question: "Une seule proposition ?", choix: ["a"], reponse: "a" },
        { question: "La réponse manque ?", choix: ["a", "b", "c"], reponse: "d" },
        { question: "Deux fois la même ?", choix: ["a", "A", "b"], reponse: "b" },
        { question: "x".repeat(121), choix: ["a", "b"], reponse: "a" },
      ];
      const jours = M.composerJours(
        malFormes.map((quiz, i) => etape(paragrapheDe(`le lieu ${i}`, 1), [], { photos: [], quiz }, `Lieu ${i}`)),
        { quiz: true },
      );
      expect(quizPoses(jours)).toEqual([]);
    });
  });

  describe("nombre de pages cible (Hugo, 15/10/2026)", () => {
    // Dix étapes d'un paragraphe, six photos chacune : le récit en fait peu,
    // les photos de quoi allonger. Avec le colophon et les pages libres
    // (`pagesFixes`), le carnet composé seul fait 25 pages.
    const voyage = (photos = 6) =>
      Array.from({ length: 10 }, (_, e) =>
        etape(paragrapheDe(`le lieu ${e}`, 2), Array.from({ length: photos }, (_, k) => photo(`${e}-${k}`)), null, `Lieu ${e}`),
      );
    const photosDe = (jours: Jour[]) => jours.flatMap((j) => j.photos.map(url)).sort();
    const recalage = (jours: string[]) => jours.filter((t) => t.startsWith("pages cible"));

    it("fait tenir un carnet à cible 40 entre 35 et 45 pages, par ses seules planches", () => {
      const sans = M.composerJours(voyage(), { ratio: 50, pagesFixes: 5 });
      expect(sans.length + 5).toBeLessThan(35);
      const journal: string[] = [];
      const jours = M.composerJours(voyage(), { ratio: 50, pagesFixes: 5, pagesCible: 40, journal: (t: string) => journal.push(t) });
      expect(jours.length + 5).toBeGreaterThanOrEqual(35);
      expect(jours.length + 5).toBeLessThanOrEqual(45);
      // Le récit n'a pas bougé d'un mot, et aucune page de récit n'est apparue.
      expect(normal(texteDes(jours))).toBe(normal(texteDes(sans)));
      expect(jours.filter((j) => j.body_html).length).toBe(sans.filter((j) => j.body_html).length);
      // Les mêmes photos, ni plus ni moins : le ratio en a dit le nombre.
      expect(photosDe(jours)).toEqual(photosDe(sans));
      // Ce qui s'ajoute, ce sont des planches, en fin d'étape, une à la fois,
      // et jamais d'une seule photo (Paul, 21/12/2026).
      const ajoutees = jours.filter((j) => j["layout_photo_page"]).length - sans.filter((j) => j["layout_photo_page"]).length;
      expect(ajoutees).toBe(jours.length - sans.length);
      for (const j of jours.filter((x) => x["layout_photo_page"])) expect(j.photos.length).toBeGreaterThanOrEqual(2);
      expect(recalage(journal)).toEqual([expect.stringContaining("35 après 10 page(s) de photos ajoutée(s)")]);
    });

    it("compte les pages libres de fin dans le carnet", () => {
      // Huit photos par étape : de quoi trois pages de plus encore, à deux
      // photos par planche au moins.
      const avecLibres = M.composerJours(voyage(8), { ratio: 50, pagesFixes: 5, pagesCible: 40 });
      const sansLibres = M.composerJours(voyage(8), { ratio: 50, pagesFixes: 2, pagesCible: 40 });
      expect(sansLibres.length).toBeGreaterThan(avecLibres.length);
      expect(sansLibres.length + 2).toBeGreaterThanOrEqual(35);
    });

    it("allonge d'abord par des albums, et ne passe à une photo par page que si la cible l'exige, en le disant", () => {
      const pagesAUnePhoto = (jours: Jour[]) => jours.filter((j) => j["layout_photo_page"] && j.photos.length === 1).length;
      // Huit photos par étape : des planches de deux suffisent.
      const albums: string[] = [];
      const assez = M.composerJours(voyage(8), { ratio: 50, pagesFixes: 2, pagesCible: 40, journal: (t: string) => albums.push(t) });
      expect(assez.length + 2).toBeGreaterThanOrEqual(35);
      expect(pagesAUnePhoto(assez)).toBe(0);
      expect(recalage(albums).join(" ")).not.toContain("une seule photo");
      // Six : les albums s'arrêtent à 32 pages. La cible fait le format choisi,
      // et son prix : le carnet finit comme avant, une photo par page.
      const journal: string[] = [];
      const juste = M.composerJours(voyage(), { ratio: 50, pagesFixes: 2, pagesCible: 40, journal: (t: string) => journal.push(t) });
      expect(juste.length + 2).toBeGreaterThanOrEqual(35);
      expect(pagesAUnePhoto(juste)).toBeGreaterThan(0);
      expect(recalage(journal)).toEqual([expect.stringContaining("dont des pages à une seule photo")]);
    });

    it("ne touche à rien quand le carnet est déjà dans sa fourchette", () => {
      const sans = M.composerJours(voyage(), { ratio: 50, pagesFixes: 5 });
      const journal: string[] = [];
      const avec = M.composerJours(voyage(), { ratio: 50, pagesFixes: 5, pagesCible: 28, journal: (t: string) => journal.push(t) });
      expect(avec).toEqual(sans);
      expect(recalage(journal)).toEqual([]);
    });

    it("raccourcit en resserrant les planches, sans perdre une photo", () => {
      // À 100 %, des étapes de trois planches de trois photos : 35 pages. Elles
      // en faisaient quatre, à deux ou trois photos, pour rester paires (avant
      // le 21/12/2026).
      const sans = M.composerJours(voyage(9), { ratio: 100, pagesFixes: 5 });
      expect(sans.length + 5).toBe(35);
      const jours = M.composerJours(voyage(9), { ratio: 100, pagesFixes: 5, pagesCible: 25 });
      expect(jours.length + 5).toBe(30);
      expect(photosDe(jours)).toEqual(photosDe(sans));
      // La planche qui ouvre l'étape garde son bandeau et quatre photos au plus.
      for (const j of jours.filter((jour) => jour["day_intro"])) {
        expect(j["layout_photo_wall_intro"]).toBe(true);
        expect(j.photos.length).toBeLessThanOrEqual(4);
      }
      for (const j of jours) expect(j.photos.length).toBeLessThanOrEqual(5);
    });

    it("ne force rien quand les photos manquent, et le dit", () => {
      const sans = M.composerJours(voyage(0), { ratio: 50, pagesFixes: 5 });
      const journal: string[] = [];
      const jours = M.composerJours(voyage(0), { ratio: 50, pagesFixes: 5, pagesCible: 40, journal: (t: string) => journal.push(t) });
      expect(jours).toEqual(sans);
      expect(recalage(journal)).toEqual([expect.stringMatching(/hors d'atteinte, 25 pages .*pas assez de photos/)]);
    });

    it("ne force rien quand le récit seul dépasse la cible, et le dit", () => {
      const long = Array.from({ length: 6 }, (_, e) =>
        etape([0, 1, 2, 3].map((k) => paragrapheDe(`le lieu ${e}-${k}`)).join(" "), [photo(`${e}`)], null, `Lieu ${e}`),
      );
      const sans = M.composerJours(long, { ratio: 25, pagesFixes: 5 });
      const journal: string[] = [];
      const jours = M.composerJours(long, { ratio: 25, pagesFixes: 5, pagesCible: 10, journal: (t: string) => journal.push(t) });
      expect(normal(texteDes(jours))).toBe(normal(texteDes(sans)));
      expect(jours.length).toBe(sans.length);
      expect(recalage(journal)).toEqual([expect.stringMatching(/hors d'atteinte.*le récit seul en fait/)]);
    });
  });

  describe("lot 12 : layouts du 15/10/2026, fun facts, bandes ajustées", () => {
    const plan = (sorte: "bandeau" | "suite", texte: string[], photos: ReturnType<typeof photo>[]) => ({
      genre: "recit",
      sorte,
      texte,
      photos,
      layout: photos.length === 2 ? "layout_split_left" : "layout_story_facts",
    });
    const court = [paragrapheDe("le port", 2).trim()];

    it("met en scène le fun fact d'une page à deux photos : photo contournée à l'ouverture, photos en tête ensuite", () => {
      expect(M.layoutAvecEncart(plan("bandeau", court, [photo("a"), photo("b")]))).toBe("layout_recit_deux_photos");
      expect(M.layoutAvecEncart(plan("suite", court, [photo("a"), photo("b")]))).toBe("layout_photos_en_tete");
      // Un récit trop long pour la maquette garde son gabarit.
      const long = [paragrapheDe("le port", 4).trim()];
      expect(M.layoutAvecEncart(plan("bandeau", long, [photo("a"), photo("b")]))).toBeNull();
      // Une photo en largeur ne tient pas dans un emplacement en hauteur.
      expect(M.layoutAvecEncart(plan("suite", court, [photo("a", 1.6), photo("b", 1.6)]))).toBeNull();
    });

    it("coupe le récit d'une page de suite à une photo par la photo et le post-it", () => {
      const texte = [paragrapheDe("le port", 2).trim(), paragrapheDe("la plage", 2).trim()];
      expect(M.layoutAvecEncart(plan("suite", texte, [photo("a")]))).toBe("layout_recit_encart_milieu");
      // Trop court pour être coupé en deux : la zone flottante suffit.
      expect(M.layoutAvecEncart(plan("suite", [phrase("le port").trim()], [photo("a")]))).toBeNull();
      const [avant, apres] = M.couperEnDeux(texte);
      expect(avant).toEqual([texte[0]]);
      expect(apres).toEqual([texte[1]]);
      // Un seul paragraphe se coupe sur une fin de phrase, sans perdre un mot.
      const seul = paragrapheDe("le marché", 4).trim();
      const [a1, a2] = M.couperEnDeux([seul]);
      expect(a1).toHaveLength(1);
      expect(a2).toHaveLength(1);
      expect(`${a1[0]} ${a2[0]}`).toBe(seul);
      expect(a1[0]).toMatch(/\.$/);
    });

    it("pose le fun fact sur une page de texte seul plutôt que sur une page de photos", () => {
      const jours = M.composerJours(
        [
          etape([paragrapheDe("le port", 3), paragrapheDe("la plage", 3), paragrapheDe("la ville", 3)].join(" "), [], {
            photos: [],
            funFacts: [{ texte: "Un fait.", registre: "histoire", paragraphe: 0, pertinence: 7 }],
          }),
          etape(paragrapheDe("Naxos", 2), [photo("n1"), photo("n2")], {
            photos: [],
            funFacts: [{ texte: "Un autre.", registre: "litterature-cinema", paragraphe: 0, pertinence: 9 }],
          }, "Naxos"),
        ],
        { funFacts: true, pagesAvant: 1 },
      );
      const premier = jours.find((j) => (j["fun_facts"] as string[]).length)!;
      expect(premier.photos).toHaveLength(0);
      expect(premier["fun_facts"]).toEqual(["Un fait."]);
    });

    it("ajuste la bande de photos au format de chacune, sans timbre-poste", () => {
      const bande = M.bandeAjustee([photo("a"), photo("b", 1.5), photo("c")])!;
      // Deux fois plus large que ses voisines, comme son format.
      expect(bande.poids[1]! / bande.poids[0]!).toBeCloseTo(2, 1);
      expect(bande.poids[2]).toBe(bande.poids[0]);
      // Elle ne grandit pas au point de rogner ses photos de plus d'un quart.
      expect(bande.bandeMax).toBeLessThanOrEqual(322);
      expect(bande.bandeMax).toBeGreaterThanOrEqual(160);
      // Une photo de groupe s'y imprime entière : à la largeur de son poids, sa
      // hauteur est celle où rien ne se rogne (Paul, 19/12/2026).
      const groupe = M.bandeAjustee([{ ...photo("a", 4 / 3), groupe: true }, photo("b")])!;
      expect(groupe.entieres[1]).toBeNull();
      expect(groupe.entieres[0]!.format).toBeCloseTo(4 / 3, 2);
      expect(groupe.entieres[0]!.format * groupe.entieres[0]!.hauteur).toBeGreaterThan(200);
      expect(groupe.bandeMax).toBeLessThan(M.bandeAjustee([photo("a", 4 / 3), photo("b")])!.bandeMax);

      const jours = M.composerJours(
        [etape([4, 4, 4, 3].map((n) => paragrapheDe("le port", n)).join("\n\n"), [photo("a", 1), photo("b", 1.5), photo("c", 1), photo("d", 1)])],
        { pagesAvant: 1 },
      );
      const page = jours.find((j) => j["bande_max"])!;
      expect(page, "une page garde sa rangée de photos").toBeDefined();
      const poids = page.photos.map((p) => (p as { poids?: number }).poids);
      expect(poids.every((x) => x !== undefined && x >= 0.5 && x <= 2)).toBe(true);
    });

    /**
     * Le jour 2 du carnet de Gaëlle (Paul, 19/12/2026) : quatre visages sur
     * 107 × 76 pt, entre un verre de 107 × 184 et un post-it, un bateau
     * possible sur leur coin.
     */
    it("ne met ni post-it ni sticker dans une bande qui a une photo de groupe à son bord", () => {
      const recit = [3, 2, 3, 3].map((n) => paragrapheDe("le bateau", n)).join("\n\n");
      const stickers = [{ fichier: "bateau.png", famille: "bateau", url: "https://exemple.test/bateau.png", mots: ["bateau"], largeur: 400, hauteur: 300, maxPt: 200 }];
      // La page à deux photos dont l'une est « g », selon le nombre de ses visages.
      const pageDe = (personnes: number) => {
        const photos = [photo("g", 4 / 3), photo("v"), photo("w"), photo("x")];
        const analyse = {
          photos: photos.map((p) => ({ id: p.id, paragraphe: p.id < "w" ? 0 : 2, personnes: p.id === "g" ? personnes : 1 })),
          funFacts: [0, 2].map((paragraphe) => ({ texte: `Le port compte ${paragraphe + 2} phares.`, registre: "record", paragraphe, pertinence: 9 })),
        };
        const jours = M.composerJours([etape(recit, photos, analyse)], { funFacts: true, stickers, decorations: 4, pagesAvant: 1 });
        return jours.find((j) => j.photos.length >= 2 && j.photos.some((p) => url(p).includes("/g.jpg")) && (j["layout_split_left"] || j["layout_collage"]));
      };
      const avecGroupe = pageDe(4)!;
      expect(avecGroupe, "la photo de groupe est dans une bande").toBeDefined();
      expect(avecGroupe["case_fun_fact"]).toBeUndefined();
      const k = avecGroupe.photos.findIndex((p) => url(p).includes("/g.jpg"));
      expect((avecGroupe.photos[k] as { entiere?: unknown }).entiere).toBeDefined();
      const coin = k === 0 ? "left" : "right";
      expect(((avecGroupe["stickers"] as { place: string }[] | undefined) ?? []).filter((x) => x.place.startsWith("band-") && x.place.endsWith(coin))).toEqual([]);
    });

    it("colle la ponctuation double au mot qui la précède, partout où l'on lit", () => {
      const n = "\u00a0";
      expect(M.typographie("première partie à bord : sept à trois !")).toBe(`première partie à bord${n}: sept à trois${n}!`);
      expect(M.typographie("au « marché », 1,7 m de vagues, 1 250 km")).toBe(`au «${n}marché${n}», 1,7${n}m de vagues, 1${n}250${n}km`);
      // Rien d'autre ne bouge : ni les heures, ni un nombre devant un mot.
      for (const intact of ["10:30, on part.", "3 marches", "pont 3, 12 jours", ""]) expect(M.typographie(intact)).toBe(intact);

      const jours = M.composerJours([etape("On embarque : enfin ! Le « pont » est mouillé.", [])], { pagesAvant: 1 });
      expect(String(jours[0]!["body_html"])).toContain(`embarque${n}: enfin${n}! Le «${n}pont${n}»`);
      expect(JSON.stringify(jours)).not.toMatch(/ [:;!?»]|« /);
    });

    it("alterne le côté du récit d'un trio à l'autre", () => {
      const recit = [paragrapheDe("la plage", 2), paragrapheDe("le port", 2), paragrapheDe("la ville", 2)].join(" ");
      const jours = M.composerJours(
        ["Paros", "Naxos"].map((lieu) => etape(recit, ["a", "b", "c", "d", "e"].map((id) => photo(`${lieu}-${id}`)), null, lieu)),
      );
      const trios = jours.filter((j) => j["layout_trio_portrait"] || j["layout_trio_landscape"]);
      expect(trios.map((j) => j["trio_cote"])).toEqual(["gauche", "droite"]);
    });
  });
});

/**
 * Un encart qui redit la page qu'il surplombe ne la rejoint pas.
 *
 * Le validateur refuse un payload où plus de quatre mots consécutifs d'un
 * encart se retrouvent dans le récit de sa page, et l'atelier n'envoie rien
 * d'invalide : un seul encart redondant arrêtait tout le carnet. LAYOUT_KB
 * tranche dans l'autre sens — « omettre est toujours préférable ». Les deux
 * vrais carnets du dépôt en portaient un chacun : « Un chaton de deux mois
 * s'était installé dans le sac des voyageurs » pour un récit qui disait « Un
 * chaton de deux mois, littéralement, qui s'était installé dans notre sac ».
 *
 * L'écart se fait **avant** le placement : retirer l'encart ensuite laisserait
 * sa case vide sur une planche, et le gabarit compose la grille à partir de ce
 * compte (`{% set cases = (day.photos | length) + (1 if day.case_fun_fact …) %}`).
 */
describe("un encart ne redit pas le récit de sa page", () => {
  const RECIT = paragrapheDe("le port de Naoussa", 6);
  const composer = (texte: string, journal: (t: string) => void = () => {}) =>
    M.composerJours(
      [
        etape(RECIT, [photo("a"), photo("b")], {
          photos: [],
          funFacts: [{ texte, registre: "histoire", paragraphe: 0, pertinence: 9 }],
        }),
      ],
      { funFacts: true, journal },
    );
  const encarts = (jours: Jour[]) => jours.filter((j) => ((j["fun_facts"] as string[]) || []).length);

  it("garde l'encart qui apporte un fait", () => {
    expect(encarts(composer("Naoussa comptait trois cents habitants en 1900."))).not.toHaveLength(0);
  });

  it("écarte celui qui reprend plus de quatre mots d'affilée", () => {
    // Six mots du récit, mot pour mot.
    expect(encarts(composer("Le matin nous sommes allés voir, dit la légende locale."))).toHaveLength(0);
  });

  it("ne laisse pas de case vide derrière lui", () => {
    // Une case d'encart abandonnée décalerait la grille de photos : le gabarit
    // compte les emplacements à partir de `case_fun_fact`.
    const jours = composer("Le matin nous sommes allés voir, dit la légende locale.");
    for (const j of jours) {
      expect(j["case_fun_fact"]).toBeUndefined();
      expect(j["fun_facts_title"]).toBeUndefined();
    }
  });

  it("ne le déplace pas sur la page d'en face", () => {
    // Avec un contrôle page par page — celui du validateur — l'encart du
    // carnet de Gaëlle ne disparaissait pas : il glissait sur l'autre page de
    // la même double. Le payload passait, et le lecteur voyait toujours la
    // répétition d'un seul coup d'œil.
    const long = `${paragrapheDe("le port de Naoussa", 5)}${paragrapheDe("la plage de Kolymbithres", 5)}`;
    const jours = M.composerJours(
      [
        etape(long, [photo("a"), photo("b"), photo("c"), photo("d")], {
          photos: [],
          funFacts: [
            { texte: "Le matin nous sommes allés voir, dit-on.", registre: "histoire", paragraphe: 0, pertinence: 9 },
          ],
        }),
      ],
      { funFacts: true },
    );
    expect(jours.length).toBeGreaterThan(1);
    expect(encarts(jours)).toHaveLength(0);
  });

  it("le dit dans le journal plutôt que de le taire", () => {
    const lignes: string[] = [];
    composer("Le matin nous sommes allés voir, dit la légende locale.", (t) => lignes.push(t));
    expect(lignes.join(" ")).toMatch(/1 encart\(s\) écarté\(s\)/);
  });

  /**
   * **Ni en d'autres mots** (Gaëlle, 21/12/2026 : « le "Le saviez-vous" de la
   * page 35 répète un élément déjà dit dans le texte, cela ne doit jamais
   * arriver »). Les quatre mots consécutifs ne voient pas la paraphrase : sur
   * son carnet, « Le code vestimentaire était rouge et noir lors du dîner du C
   * Club show » passait sous un récit qui le disait déjà.
   */
  describe("ni en d'autres mots", () => {
    const SOIREE =
      "Le soir, dîner au restaurant du bord, puis le C Club show : un spectacle de tubes. " +
      "Le code vestimentaire de la soirée : rouge et noir, et tout le monde a joué le jeu. " +
      "Au belvédère de Santa Luzia, la vue est belle sur la ville et sur notre navire, qui nous offre un dernier regard. " +
      "On salue les macaques de Gibraltar, puis on prend le dessert après la Torre Tavira.";
    const composerSoiree = (texte: string, registre = "usage-local") =>
      M.composerJours(
        [
          etape(SOIREE, [], {
            photos: [],
            funFacts: [{ texte, registre, paragraphe: 0, pertinence: 9 }],
          }),
        ],
        { funFacts: true },
      );

    it.each([
      "Le code vestimentaire était rouge et noir lors du dîner du C Club show.",
      "Le belvédère de Santa Luzia offre une vue imprenable.",
    ])("écarte « %s »", (texte) => {
      expect(M.encartDejaDit(texte, SOIREE)).toBe(true);
      expect(encarts(composerSoiree(texte))).toHaveLength(0);
    });

    it.each([
      "Gibraltar abrite la seule population sauvage de macaques en Europe.",
      "La Torre Tavira est la tour la plus haute de Cadix.",
    ])("garde « %s » : il parle de ce que le récit nomme, et apprend quelque chose", (texte) => {
      expect(M.encartDejaDit(texte, SOIREE)).toBe(false);
      expect(encarts(composerSoiree(texte, "histoire"))).not.toHaveLength(0);
    });

    it("écarte le registre « vécu » : un épisode du récit résumé, c'est le récit redit", () => {
      expect(encarts(composerSoiree("Un fait que le récit ne dit nulle part, sur un sujet lointain.", "vecu"))).toHaveLength(0);
      expect(encarts(composerSoiree("Un fait que le récit ne dit nulle part, sur un sujet lointain.", "histoire"))).not.toHaveLength(0);
    });
  });
});

/**
 * Un sticker ne se pose pas sur l'encart.
 *
 * `placesSticker` écarte déjà les coins du bas quand la page porte un encart
 * — cinq branches sur six le disaient. La sixième, celle des pages à bande de
 * photos, ne le disait pas. Or c'est précisément là que l'encart prend un
 * emplacement **dans la bande** : le sticker `band-right` se pose à 12 pt du
 * bas et 10 pt du bord, en `z-index: 3`, pile sur la carte.
 *
 * Relevé sur la page 31 du carnet de Gaëlle imprimé : « Le C Club organise
 * des spectacles avec des tubes célèbres, créant une ambiance festive
 * chaqu… » — la fin de la phrase disparaît sous un appareil photo. Aucune des
 * bornes de remplissage ne peut voir ça : un sticker posé sur du texte
 * *ajoute* de l'encre.
 */
describe("un sticker ne couvre pas un encart", () => {
  const bibliotheque = ["appareil-photo", "carte-postale", "boussole", "globe", "avion"].map(
    (famille) => ({
      fichier: `${famille}.png`,
      famille,
      url: `https://exemple.test/${famille}.png`,
      mots: [famille],
    }),
  );
  const composer = (funFacts: boolean) =>
    M.composerJours(
      ["Paros", "Naxos", "Ios", "Milos"].map((lieu, n) =>
        etape(
          // Le récit nomme les stickers : depuis le 13/12/2026, une page n'a que ceux qu'elle appelle.
          paragrapheDe(`le port de ${lieu}, l'appareil photo, la boussole, le globe et la carte postale`, 4),
          ["a", "b", "c", "d"].map((x) => photo(`${lieu}-${x}`)),
          {
            photos: [],
            funFacts: [
              { texte: `En ${1900 + n}, le port comptait trois cents habitants.`, registre: "histoire", paragraphe: 0, pertinence: 9 },
            ],
          },
          lieu,
        ),
      ),
      { stickers: bibliotheque, decorations: 4, funFacts },
    );
  const places = (j: Jour) => ((j["stickers"] as { place: string }[] | undefined) ?? []).map((s) => s.place);

  it("aucune page d'encart ne porte de sticker de bande", () => {
    const jours = composer(true);
    const avecEncart = jours.filter((j) => ((j["fun_facts"] as string[]) || []).length);
    expect(avecEncart.length).toBeGreaterThan(0);
    for (const j of avecEncart) {
      expect(places(j).filter((p) => p.startsWith("band"))).toEqual([]);
    }
  });

  it("mais les coins de bande restent utilisés quand il n'y a pas d'encart", () => {
    // Sans ce contre-exemple, le test du dessus passerait aussi si plus aucun
    // sticker de bande n'était jamais posé.
    const jours = composer(false);
    expect(jours.flatMap(places).filter((p) => p.startsWith("band")).length).toBeGreaterThan(0);
  });
});

/**
 * **L'inclinaison des photos** (Hugo, 09/12/2026 : des mises en page
 * « correctes mais mécaniques »).
 *
 * Le gabarit n'avait que trois angles pour ses bandes — −6,5°, +5°, −2° — et
 * un angle fixe par maquette. Mesuré sur un carnet rendu : 58 % des photos
 * penchaient de −6,5° ou de +5°. Le carnet composé à la main qui sert de
 * référence (`docs/direction-artistique/`) ne répète presque rien : un angle
 * entier de 2° à 8° par photo, deux photos d'une page toujours en sens opposés
 * (9 pages sur 9), en éventail quand elles sont côte à côte (6 sur 6).
 */
describe("l'inclinaison des photos", () => {
  type Photo = { url: string; angle?: number };
  const photosDe = (j: Jour) => j.photos as unknown as Photo[];
  const inclinees = (j: Jour) => photosDe(j).filter((p) => typeof p.angle === "number") as Required<Photo>[];
  const long = (n: number) => Array.from({ length: n }, (_, i) => paragrapheDe(`le marché ${i}`, 2)).join(" ");
  const FORMATS = [0.75, 0.75, 1.33, 0.75, 0.56, 1, 0.75, 1.5];
  /** Un carnet varié : six longueurs de récit, de 0 à 8 photos de tous formats. */
  const carnet = (options: Record<string, unknown> = {}): Jour[] => {
    const etapes: ReturnType<typeof etape>[] = [];
    for (const paragraphes of [1, 2, 3, 4, 5, 6]) {
      for (let nb = 0; nb <= 8; nb += 1) {
        const i = etapes.length;
        const photos = Array.from({ length: nb }, (_, k) => photo(`e${i}-${k}`, FORMATS[(i + k * 3) % FORMATS.length]));
        etapes.push(
          etape(long(paragraphes), photos, {
            photos: photos.map((ph, k) => ({ id: ph.id, paragraphe: k % paragraphes, scene: `s${k}` })),
            funFacts: [{ texte: "Paros a donné son marbre à la Vénus de Milo.", pertinence: 8, registre: "culture", paragraphe: 0 }],
          }),
        );
      }
    }
    return M.composerJours(etapes, { pagesAvant: 2, funFacts: true, ...options });
  };
  const jours = carnet();
  const toutes = jours.flatMap(inclinees);

  it("donne à chaque photo un angle entier de 2° à 7°, jamais droit", () => {
    expect(toutes.length).toBeGreaterThan(100);
    for (const p of toutes) {
      expect(Number.isInteger(p.angle)).toBe(true);
      expect(Math.abs(p.angle)).toBeGreaterThanOrEqual(2);
      expect(Math.abs(p.angle)).toBeLessThanOrEqual(7);
    }
  });

  it("ne laisse plus deux angles porter la moitié du carnet", () => {
    // Avant : −6,5° et +5° sur 46 % des photos de ce carnet, 58 % sur celui de
    // Gaëlle. La référence a sept amplitudes, la plus fréquente sur un quart
    // de ses photos.
    const compte = new Map<number, number>();
    for (const p of toutes) compte.set(p.angle, (compte.get(p.angle) ?? 0) + 1);
    const tries = [...compte.values()].sort((a, b) => b - a);
    expect(compte.size).toBeGreaterThanOrEqual(8);
    expect(((tries[0] ?? 0) + (tries[1] ?? 0)) / toutes.length).toBeLessThan(0.4);
  });

  it("ouvre en éventail deux photos côte à côte : celle de gauche vers la gauche", () => {
    // Les deux photos en tête faisaient l'inverse (+2° et −5°), et le trio en
    // portrait aussi (+3° et −4°).
    const paires = jours.flatMap((j) => {
      const p = photosDe(j);
      if ((j["layout_split_left"] || j["layout_photos_en_tete"] || j["layout_chapter_map"]) && p.length === 2) return [p];
      if (j["layout_trio_portrait"] || j["layout_trio_landscape"]) return [p.slice(1)];
      return [];
    });
    expect(paires.length).toBeGreaterThan(20);
    expect(jours.some((j) => j["layout_photos_en_tete"])).toBe(true);
    expect(jours.some((j) => j["layout_trio_portrait"])).toBe(true);
    for (const [g, d] of paires) {
      expect(g?.angle).toBeLessThan(0);
      expect(d?.angle).toBeGreaterThan(0);
    }
  });

  it("penche en sens opposés les deux photos d'une page, à 2° l'une de l'autre", () => {
    const deux = jours.map(inclinees).filter((l) => l.length === 2);
    expect(deux.length).toBeGreaterThan(30);
    for (const [a, b] of deux) {
      expect(a!.angle * b!.angle).toBeLessThan(0);
      expect(Math.abs(Math.abs(a!.angle) - Math.abs(b!.angle))).toBeLessThanOrEqual(2);
    }
  });

  it("garde la photo à contre-pente du post-it posé contre elle", () => {
    // Le post-it flottant penche à droite (+6,5°), celui du bas de l'ouverture à
    // deux photos à droite (+5°). Le récit contourné n'a plus de post-it : il a
    // une seconde photo (19/12/2026).
    const avecEncart = (j: Jour) => ((j["fun_facts"] as string[]) || []).length > 0 && j["case_fun_fact"] === undefined;
    const flottantes = jours.filter((j) => (j["layout_story_facts"] || j["layout_story_opener"]) && avecEncart(j) && photosDe(j).length === 1);
    expect(jours.some((j) => j["layout_recit_photo"] && avecEncart(j))).toBe(false);
    const ouvertures = jours.filter((j) => j["layout_recit_deux_photos"] && avecEncart(j));
    expect(flottantes.length * ouvertures.length).toBeGreaterThan(0);
    for (const j of flottantes) expect(photosDe(j)[0]?.angle).toBeLessThan(0);
    for (const j of ouvertures) expect(photosDe(j)[1]?.angle).toBeLessThan(0);
  });

  it("ne penche que de 2° la photo que le récit contourne", () => {
    // Mesuré sur page rendue : à 3°, son contour dessiné mord sur la colonne
    // de texte qui la longe sur 300 pt.
    const contournees = jours.filter((j) => j["layout_recit_photo"]);
    expect(contournees.length).toBeGreaterThan(5);
    for (const j of contournees) expect(Math.abs(photosDe(j)[0]?.angle ?? 0)).toBe(2);
    // Elle varie de sens, elle : une sans post-it penche vers le pli.
    expect(new Set(contournees.map((j) => Math.sign(photosDe(j)[0]?.angle ?? 0))).size).toBe(2);
  });

  it("laisse leur angle de gabarit aux planches, à la pleine page et à la grande photo en tête", () => {
    const planches = jours.filter((j) => j["layout_photo_page"] && photosDe(j).length + (j["case_fun_fact"] === undefined ? 0 : 1) >= 3);
    expect(planches.length).toBeGreaterThan(0);
    for (const j of planches) expect(inclinees(j)).toEqual([]);
    const fixes = M.inclinerPhotos(
      [
        { layout_hero_top: true, body_html: "", photos: [{ url: "a" }] },
        { layout_photo_page: true, pleine_page: true, body_html: "", photos: [{ url: "b" }] },
      ],
      2,
    );
    expect(fixes.flatMap(inclinees)).toEqual([]);
  });

  it("ne répète pas un angle sur une double page tant qu'il en reste", () => {
    // Quatre photos qui tirent toutes la même amplitude : deux bandes en vis-à-vis.
    const bande = (): Jour => ({ layout_split_left: true, body_html: "", photos: [{ url: "a" }, { url: "b" }] });
    // `pagesAvant` 1 : la première page est à gauche, la suivante lui fait face.
    const [g, d, seule] = M.inclinerPhotos([bande(), bande(), bande()], 1, () => 0);
    const amplitudes = [...inclinees(g!), ...inclinees(d!)].map((p) => Math.abs(p.angle));
    expect(new Set(amplitudes).size).toBe(4);
    // La double page suivante repart de l'amplitude tirée.
    expect(Math.abs(inclinees(seule!)[0]!.angle)).toBe(Math.abs(inclinees(g!)[0]!.angle));
  });

  it("penche une photo seule vers le pli, trois fois sur quatre", () => {
    // Dans la référence, 21 photos seules sur 29 regardent la page d'en face.
    const page = (): Jour => ({ layout_story_facts: true, body_html: "", fun_facts: [], photos: [{ url: "a" }] });
    const vers = (graine: number) => M.inclinerPhotos([page(), page()], 1, () => graine).map((j) => Math.sign(inclinees(j)[0]!.angle));
    // Page de gauche : le pli est à droite. Page de droite : à gauche.
    expect(vers(1 << 8)).toEqual([1, -1]);
    expect(vers(2 << 8)).toEqual([1, -1]);
    expect(vers(3 << 8)).toEqual([1, -1]);
    expect(vers(0)).toEqual([-1, 1]);
  });

  it("rend le même carnet deux fois de la même façon", () => {
    expect(carnet().flatMap(inclinees).map((p) => p.angle)).toEqual(toutes.map((p) => p.angle));
  });
});

/**
 * **L'inclinaison des stickers** (Hugo, 09/12/2026, d'après le carnet de
 * Maÿlis). Tous penchaient, de −4°, +5° ou +6° selon leur place — le phare
 * comme la boussole. Dans la référence, mesurée sticker par sticker, 15 sur 26
 * sont droits : tout ce qui tient debout. Les 11 autres sont des objets qu'on
 * pose à plat (de 3° à 12°), ou un avion qui lève le nez (2,7°).
 */
describe("l'inclinaison des stickers", () => {
  const index = JSON.parse(readFileSync(resolve(import.meta.dirname, "../../assets/stickers/stickers.json"), "utf8")) as {
    stickers: { fichier: string; famille: string; style: string; mots: string[]; maxPt: number }[];
  };
  const bibliotheque = index.stickers.map((s) => ({ ...s, url: `https://exemple.test/${s.fichier}` }));
  type Pose = { url: string; place: string; angle?: number };
  const jours = M.composerJours(
    [
      "le phare au bout du quai, puis le ferry",
      "la carte et la boussole sorties du sac à dos",
      "l'avion du retour, les passeports à la main",
      "un cocktail sous le palmier, les tongs dans le sable",
      "le taxi jusqu'à la plage, l'appareil photo en bandoulière",
      "le scooter loué pour la journée, une bière au retour",
    ].map((sujet, n) => etape(`${paragrapheDe(sujet, 2)} ${paragrapheDe(sujet, 2)}`, [photo(`s${n}-a`), photo(`s${n}-b`), photo(`s${n}-c`)], null, `Lieu ${n}`)),
    { stickers: bibliotheque, decorations: 4 },
  );
  const poses = jours.flatMap((j) => (j["stickers"] as Pose[] | undefined) ?? []);
  const familleDe = (s: Pose) => bibliotheque.find((b) => b.url === s.url)?.famille ?? "";
  const DEBOUT = ["bateau", "biere", "cocktail", "globe", "palmier", "phare", "plage", "repere", "scooter", "taxi", "carte-postale"];
  const A_PLAT = ["appareil-photo", "billet-avion", "boussole", "carte", "passeport", "sac-a-dos", "tongs", "bouee", "ancre"];

  it("tient droit ce qui tient debout", () => {
    const debout = poses.filter((s) => DEBOUT.includes(familleDe(s)));
    expect(new Set(debout.map(familleDe)).size).toBeGreaterThanOrEqual(4);
    for (const s of debout) expect(s.angle, familleDe(s)).toBe(0);
  });

  it("penche de 4° à 8° un objet posé à plat, du côté de sa place", () => {
    const aPlat = poses.filter((s) => A_PLAT.includes(familleDe(s)));
    expect(new Set(aPlat.map(familleDe)).size).toBeGreaterThanOrEqual(3);
    for (const s of aPlat) {
      expect(Math.abs(s.angle ?? 0), familleDe(s)).toBeGreaterThanOrEqual(4);
      expect(Math.abs(s.angle ?? 0), familleDe(s)).toBeLessThanOrEqual(8);
      // À droite de la page il penche à droite, à gauche à gauche : comme avant.
      expect(Math.sign(s.angle ?? 0), s.place).toBe(/right|title/.test(s.place) ? 1 : -1);
    }
  });

  it("laisse l'avion lever le nez, sans plus", () => {
    for (const tour of [0, 1, 2, 3, 4, 5]) {
      expect([2, 3]).toContain(Math.abs(M.angleSticker("avion", "avion-1.png", "top-left", tour) ?? 0));
      expect([2, 3]).toContain(Math.abs(M.angleSticker("drone", "drone-1.png", "top-right", tour) ?? 0));
    }
  });

  it("ne redonne pas le même angle au même dessin d'une double page à l'autre", () => {
    const angles = Array.from({ length: 12 }, (_, tour) => M.angleSticker("boussole", "boussole-1.png", "bottom-left", tour));
    expect(new Set(angles).size).toBeGreaterThanOrEqual(3);
  });

  it("classe chaque famille de la bibliothèque", () => {
    // Une famille ajoutée sans être classée garderait l'angle de sa place
    // sans que personne le voie : ce test le dit.
    for (const famille of new Set(index.stickers.map((s) => s.famille))) {
      expect(M.angleSticker(famille, `${famille}-1.png`, "top-left"), famille).not.toBeNull();
    }
  });

  it("laisse l'angle de sa place à un sticker découpé dans une photo", () => {
    // Il n'a pas de famille de la bibliothèque : on ne sait pas ce qu'il montre.
    expect(M.angleSticker(undefined, "billet-de-train.png", "top-left")).toBeNull();
    expect(M.angleSticker("billet-de-train.png", "billet-de-train.png", "top-left")).toBeNull();
  });
});

/**
 * **Le fil pointillé, rouvert** (Hugo, 09/12/2026 : « Rouvre le fil »).
 *
 * La règle du 12/10/2026 — un tracé par double page au plus — le posait sur
 * une page sur trois (37 % du carnet d'essai, 30 et 34 % de deux vrais
 * carnets). Le carnet composé à la main l'a sur 35 pages sur 45.
 *
 * Mesuré dans son PDF, tiret par tiret : **il passe derrière les blocs, pas
 * dans les blancs**. 38 % de ses tirets sont sous une photo, une carte ou un
 * sticker, 38 % à côté d'eux à leur hauteur, 23 % dans une rangée vide, 2 % à
 * la hauteur d'une ligne de récit. Notre place — derrière la bande — était
 * donc la bonne ; il manquait des pages.
 */
/**
 * **Les stickers suivent le texte d'à côté** (Paul, 13/12/2026 — retour de
 * Gaëlle : « certaines icônes et illustrations […] pas toujours en lien
 * parfaitement avec le texte à côté »).
 *
 * Le lien se cherchait sur toute l'étape, puis sur tout le voyage, et six
 * familles de voyage complétaient. Recomposé d'après la V6 de Gaëlle : 15
 * stickers sur 24 sans lien avec ce qui était écrit, 4 seulement liés à leur
 * page. Un sticker ne va plus qu'avec ce que sa double page montre.
 */
describe("les stickers suivent le texte d'à côté", () => {
  const bibliotheque = ["ferry", "jeep", "chameau", "appareil-photo", "globe"].map((famille) => ({
    fichier: `${famille}.png`,
    famille,
    url: `https://exemple.test/${famille}.png`,
    mots: [famille.replace("-", " ")],
  }));
  const familleDe = (url: string) => url.replace(/^.*\//, "").replace(/\.png$/, "");
  const doubles = (jours: Jour[], pagesAvant: number) => {
    const liste: Jour[][] = [];
    jours.forEach((j, i) => {
      if ((pagesAvant + 1 + i) % 2 === 0 || !liste.length) liste.push([j]);
      else liste[liste.length - 1]!.push(j);
    });
    return liste;
  };
  const texteDe = (j: Jour) =>
    [j["title"], (j["day_intro"] as { location?: string } | undefined)?.location, j.body_html, j["body_html_apres"], ...((j["fun_facts"] as string[]) ?? [])]
      .join(" ")
      .toLowerCase();

  it("ne pose un sticker que si sa page ou celle d'en face le nomme", () => {
    // Une étape longue : le ferry au début, la jeep à la fin, entre les deux
    // trois doubles pages qui n'en parlent pas — et l'appareil photo nulle part.
    const recit = [paragrapheDe("le ferry du matin", 2), paragrapheDe("la plage et le marché", 16), paragrapheDe("la jeep dans les collines", 2)].join(" ");
    const jours = M.composerJours(
      [etape(recit, ["a", "b", "c", "d", "e", "f", "g", "h"].map((x) => photo(x)), null, "Paros")],
      { stickers: bibliotheque, decorations: 4, pagesAvant: 2 },
    );
    const poses = doubles(jours, 2).flatMap((d) =>
      d.flatMap((j) => ((j["stickers"] as { url: string }[] | undefined) ?? []).map((s) => ({ famille: familleDe(s.url), double: d }))),
    );
    expect(poses.length).toBeGreaterThan(0);
    for (const { famille, double } of poses) {
      expect(double.map(texteDe).join(" "), famille).toContain(famille.replace("-", " "));
    }
    // Ni l'appareil photo, ni le globe, que rien n'appelle : plus de familles de voyage en bouche-trou.
    expect(poses.map((p) => p.famille)).not.toContain("appareil-photo");
    expect(poses.map((p) => p.famille)).not.toContain("globe");
  });

  it("ne pose pas la même famille deux étapes de suite", () => {
    const jours = M.composerJours(
      // Des étapes de plusieurs doubles pages : deux étapes qui se suivent ne
      // sont pas deux doubles pages voisines, la règle des dessins n'y suffit pas.
      ["Paros", "Naxos", "Ios", "Milos", "Sifnos"].map((lieu) =>
        etape(paragrapheDe(`le ferry de ${lieu}`, 10), ["a", "b", "c", "d", "e", "f"].map((x) => photo(`${lieu}-${x}`)), null, lieu),
      ),
      { stickers: bibliotheque, decorations: 2 },
    );
    const etapes = jours.reduce<Jour[][]>((t, j) => (j["day_intro"] ? [...t, [j]] : [...t.slice(0, -1), [...(t.at(-1) ?? []), j]]), []);
    const avecFerry = etapes.map((pages) => pages.some((j) => ((j["stickers"] as { url: string }[] | undefined) ?? []).some((s) => familleDe(s.url) === "ferry")));
    expect(avecFerry.filter(Boolean).length).toBeGreaterThanOrEqual(2);
    for (let e = 1; e < avecFerry.length; e += 1) expect(avecFerry[e] && avecFerry[e - 1], `étapes ${e} et ${e + 1}`).toBe(false);
  });

  it("donne la force 2 à ce que la page nomme, 1,5 à la page d'en face, rien au reste", () => {
    const familles = M.famillesDeLaPage("On a pris le ferry.", "La jeep nous attendait.", { photos: [] }, bibliotheque);
    expect(familles.get("ferry")?.force).toBe(2);
    expect(familles.get("jeep")?.force).toBe(1.5);
    expect(familles.get("chameau")?.force).toBe(0);
    // Un sticker découpé dans une photo de l'étape garde la priorité.
    const decoupe = { fichier: "billet.png", famille: "billet", url: "x", source: "photo-1", mots: [] };
    const avecPhoto = M.famillesDeLaPage("", "", { photos: [{ src: "photo-1" }] }, [...bibliotheque, decoupe]);
    expect(avecPhoto.get("billet")?.force).toBe(3);
  });
});

describe("le fil pointillé", () => {
  const long = (n: number) => Array.from({ length: n }, (_, i) => paragrapheDe(`le marché ${i}`, 2)).join(" ");
  const FORMATS = [0.75, 0.75, 1.33, 0.75, 0.56, 1, 0.75, 1.5];
  const etapes: ReturnType<typeof etape>[] = [];
  for (const paragraphes of [1, 2, 3, 4, 5, 6]) {
    for (let nb = 0; nb <= 8; nb += 1) {
      const i = etapes.length;
      const photos = Array.from({ length: nb }, (_, k) => photo(`f${i}-${k}`, FORMATS[(i + k * 3) % FORMATS.length]));
      etapes.push(
        etape(long(paragraphes), photos, {
          photos: photos.map((ph, k) => ({ id: ph.id, paragraphe: k % paragraphes, scene: `s${k}` })),
          funFacts: [{ texte: "Paros a donné son marbre à la Vénus de Milo.", pertinence: 8, registre: "culture", paragraphe: 0 }],
        }),
      );
    }
  }
  const jours = M.composerJours(etapes, { pagesAvant: 2, funFacts: true });
  const trace = (j: Jour) => ["a", "b", "c"].includes(String(j["trace"]));
  const photosDe = (j: Jour) => (j.photos as unknown[]).length;
  const encart = (j: Jour) => ((j["fun_facts"] as string[]) || []).length > 0;
  const cases = (j: Jour) => photosDe(j) + (j["case_fun_fact"] === undefined ? 0 : 1);
  /**
   * La page a-t-elle une photo ou un post-it derrière lesquels le fil passe ?
   * `null` quand cela dépend de la longueur du récit : le fil court alors en
   * bas de la feuille, si le récit la laisse libre.
   */
  const porte = (j: Jour): boolean | null => {
    if (j["pleine_page"]) return false;
    if (j["layout_photo_page"] || j["layout_photo_wall_intro"]) return cases(j) <= 2;
    if (j["layout_chapter_map"]) return photosDe(j) >= 2;
    if (j["layout_story_opener"] || j["layout_story_facts"]) return j["quiz"] ? false : photosDe(j) >= 1 || encart(j) ? true : null;
    if (j["layout_story_full"]) return encart(j) ? true : null;
    if (j["layout_recit_photo"]) return photosDe(j) === 2 || encart(j) ? true : null;
    if (j["layout_hero_top"]) return null;
    return Boolean(
      j["layout_split_left"] || j["layout_collage"] || j["layout_trio_portrait"] || j["layout_trio_landscape"] || j["layout_recit_deux_photos"] || j["layout_recit_encart_milieu"] || j["layout_photos_en_tete"],
    );
  };

  it("passe sur chaque page qui a une photo ou un post-it derrière lesquels passer", () => {
    const porteuses = jours.filter((j) => porte(j) === true);
    // Les cas ajoutés : la zone flottante du bas, les deux photos en tête sans
    // post-it, et le récit qui contourne une photo, derrière son post-it.
    expect(porteuses.some((j) => j["layout_recit_photo"])).toBe(true);
    expect(porteuses.some((j) => (j["layout_story_facts"] || j["layout_story_opener"]) && photosDe(j) === 1)).toBe(true);
    expect(porteuses.some((j) => (j["layout_story_facts"] || j["layout_story_opener"]) && photosDe(j) === 0 && encart(j))).toBe(true);
    expect(porteuses.some((j) => j["layout_photos_en_tete"] && !encart(j))).toBe(true);
    for (const j of porteuses) expect(trace(j), Object.keys(j).find((k) => k.startsWith("layout_") && j[k])).toBe(true);
  });

  it("ne se pose pas là où rien ne le porte", () => {
    // La planche de trois photos et plus, la pleine page, la carte de chapitre
    // à moins de deux photos (elle a déjà son trajet pointillé).
    const nues = jours.filter((j) => porte(j) === false);
    expect(nues.some((j) => j["layout_photo_page"] && cases(j) >= 3)).toBe(true);
    for (const j of nues) expect(trace(j)).toBe(false);
  });

  /**
   * **Le fil en bas de la feuille** (09/12/2026). Une page sans bande ni zone
   * flottante le porte quand son récit laisse le bas libre — la règle des
   * stickers : 60 % de la capacité de la page au plus. Dans la référence, 7
   * pages sur 35 ont ainsi le fil sous le récit, sans bloc à sa hauteur.
   */
  it("court en bas de la feuille sous un récit court, pas sous une page pleine", () => {
    const seul = (j: Jour) => (j["layout_story_opener"] || j["layout_story_facts"]) && photosDe(j) === 0 && !encart(j);
    const signesDe = (j: Jour) => j.body_html.replace(/<[^>]+>/g, "").length;
    // Un récit d'une phrase : la page d'ouverture a tout son bas libre.
    const court = M.composerJours([etape(phrase("le port"), [])]);
    expect(court).toHaveLength(1);
    expect(seul(court[0]!)).toBeTruthy();
    expect(trace(court[0]!)).toBe(true);
    // Un long récit sans photo : ses pages pleines n'ont pas de fil, et aucune
    // page qui en a un n'est plus remplie qu'une page qui n'en a pas.
    const plein = M.composerJours([etape(long(9), [])]).filter(seul);
    const sans = plein.filter((j) => !trace(j));
    expect(sans.length).toBeGreaterThan(0);
    for (const j of sans) expect(signesDe(j)).toBeGreaterThan(300);
    const suites = (l: Jour[]) => l.filter((j) => !j["day_intro"]);
    for (const a of suites(plein.filter(trace))) for (const b of suites(sans)) expect(signesDe(a)).toBeLessThan(signesDe(b));
  });

  it("est sur plus de la moitié des pages, au lieu d'une sur trois", () => {
    // Mesuré sur ce carnet : 37 % avant, 67 % après. La référence : 78 %.
    expect(jours.filter(trace).length / jours.length).toBeGreaterThan(0.55);
  });

  it("ne dessine jamais le même tracé sur les deux pages d'une double page", () => {
    let deux = 0;
    jours.forEach((j, i) => {
      // `pagesAvant` 2 : la page de rang impair est à gauche, la suivante lui fait face.
      if ((2 + 1 + i) % 2 !== 0 || !jours[i + 1]) return;
      const face = jours[i + 1]!;
      if (!trace(j) || !trace(face)) return;
      deux += 1;
      expect(j["trace"]).not.toBe(face["trace"]);
    });
    expect(deux).toBeGreaterThan(10);
  });
});

/**
 * **Rien sur le texte, l'étiquette sous la photo** (retours de Gaëlle,
 * 21/12/2026 : « le sticker bateau est sur le texte à la page 18 » ; « il y a
 * souvent trop d'éléments autour ou sur les photos. Les stickers des noms des
 * lieux pourraient être au dessus ou en dessous des photos plutôt que par
 * dessus »).
 *
 * Mesuré sur les pages rendues : sur son carnet, le bateau du jour 6 se posait
 * sur « notre bateau, le Costa Fascinosa » ; sur 20 carnets au hasard, sept
 * stickers touchaient du texte — un titre resserré par le post-it, une
 * colonne qui contourne sa photo, une photo de tête qui pousse le récit en bas,
 * une étiquette passée sous la photo. Après ces règles : aucun.
 */
describe("rien sur le texte, l'étiquette sous la photo", () => {
  const bibliotheque = ["bateau", "cocktail", "phare", "plage", "appareil-photo"].map((famille) => ({
    fichier: `${famille}.png`,
    famille,
    url: `https://exemple.test/${famille}.png`,
    mots: [famille],
  }));
  const places = (j: Jour) => ((j["stickers"] as { place: string }[] | undefined) ?? []).map((s) => s.place);
  const layout = (j: Jour) => Object.keys(j).find((k) => k.startsWith("layout_") && j[k]);
  const signesDe = (j: Jour) => String(j.body_html ?? "").replace(/<[^>]+>/g, "").length;
  const etiquetees = (j: Jour) => (j.photos as { label?: string }[]).filter((p) => typeof p === "object" && p.label);
  const nomme = "le bateau, le cocktail, le phare, la plage et l'appareil photo";

  it("une colonne qui contourne sa photo ne laisse le bas au sticker que sous un récit court", () => {
    // Le jour 6 de Gaëlle : une photo en hauteur, 477 signes — sous la capacité
    // du post-it (560), mais la colonne étroite descendait jusqu'au bateau.
    const jours = M.composerJours(
      Array.from({ length: 6 }, (_, e) =>
        etape(paragrapheDe(`${nomme} ${e}`, e % 2 ? 2 : 3), [{ ...photo(`h${e}`, 0.62) }], null, `Escale ${e}`),
      ),
      { stickers: bibliotheque, decorations: 4 },
    );
    const contournees = jours.filter((j) => layout(j) === "layout_recit_photo" && j.photos.length === 1);
    expect(contournees.length).toBeGreaterThan(0);
    for (const j of contournees) {
      if (places(j).includes("bottom-left")) expect(signesDe(j)).toBeLessThanOrEqual(560 * 0.6);
    }
  });

  it("pas de sticker à côté d'un titre quand la page porte un post-it", () => {
    const jours = M.composerJours(
      Array.from({ length: 6 }, (_, e) =>
        etape(paragrapheDe(`${nomme} ${e}`, 2), Array.from({ length: e % 3 }, (_, k) => photo(`a${e}-${k}`)), {
          photos: [],
          funFacts: [{ texte: `En ${1900 + e}, le port comptait trois cents habitants.`, registre: "histoire", paragraphe: 0, pertinence: 9 }],
        }, `Escale ${e}`),
      ),
      { stickers: bibliotheque, decorations: 4, funFacts: true },
    );
    const avecPostit = jours.filter((j) => ((j["fun_facts"] as string[]) || []).length);
    expect(avecPostit.length).toBeGreaterThan(0);
    for (const j of avecPostit) expect(places(j)).not.toContain("title");
  });

  it("l'étiquette va sur une page d'une ou deux photos sans post-it, et le coin du bas de la bande lui reste", () => {
    const jours = M.composerJours(
      Array.from({ length: 8 }, (_, e) =>
        etape(
          paragrapheDe(`${nomme} ${e}`, 1 + (e % 4)),
          Array.from({ length: 1 + (e % 5) }, (_, k) => ({ ...photo(`${e}-${k}`, [0.75, 1.33, 0.62][k % 3]), etiquette: "Vue sur le port" })),
          { photos: [], funFacts: e % 2 ? [{ texte: "Le port comptait trois cents habitants en 1900.", registre: "histoire", paragraphe: 0, pertinence: 9 }] : [] },
          `Escale ${e}`,
        ),
      ),
      { stickers: bibliotheque, decorations: 4, funFacts: true },
    );
    const avecEtiquette = jours.filter((j) => etiquetees(j).length);
    expect(avecEtiquette.length).toBeGreaterThan(0);
    for (const j of avecEtiquette) {
      expect(j.photos.length).toBeLessThanOrEqual(2);
      expect((j["fun_facts"] as string[]) || []).toEqual([]);
      expect(places(j).filter((p) => p.startsWith("band-bottom"))).toEqual([]);
    }
  });
});

/**
 * **Toutes les photos du voyageur, dans l'ordre** (Gaëlle, 29/12/2026 : « je
 * souhaite que toutes les photos transmises soient incluses chronologiquement
 * dans le carnet » ; Paul, 30/12/2026 : « intercaler »). Ses messages sont la
 * légende de ses photos — « Notre repas : », « Pour la digestion. » — : aucune
 * n'est écartée, chacune va près de son passage, dans l'ordre où elle a été
 * prise. `intercalees` : l'album d'un passage juste après sa page de récit ;
 * `apres` : les albums en fin d'étape, le récit d'un seul tenant.
 */
describe("toutes les photos, dans l'ordre", () => {
  const recit = ["le port", "la cathédrale", "le marché", "la plage"].map((s) => paragrapheDe(s, 3)).join("\n\n");
  const photos = Array.from({ length: 23 }, (_, i) => ({ ...photo(`p${String(i).padStart(2, "0")}`, [0.75, 1.33, 1.5, 0.6][i % 4]), quand: `2026-11-17 ${String(10 + i).padStart(2, "0")}.00.00` }));
  // L'analyse rattache les photos aux paragraphes dans l'ordre, une exception près : p06, vue au dernier.
  const analyse = { photos: photos.map((p, i) => ({ id: p.id, paragraphe: i === 6 ? 3 : Math.floor(i / 6), couverture: 5 })) };
  // Données dans le désordre : c'est l'heure de prise qui fait l'ordre.
  const etapeMelangee = etape(recit, [...photos].reverse(), analyse, "Cadix");
  const nom = (p: string | { url: string }) => url(p).split("/").pop()!.replace(".jpg", "");
  const composer = (mode: string | null) => M.composerJours([etapeMelangee], { toutesPhotos: mode, ratio: 50, budgetPhotos: () => 6 });

  for (const mode of ["intercalees", "apres"]) {
    it(`${mode} : n'écarte aucune photo, même au-delà du ratio`, () => {
      expect(composer(mode).flatMap((j) => j.photos.map(nom)).sort()).toEqual(photos.map((p) => p.id));
    });
  }

  it("intercalees : imprime les photos dans l'ordre où elles ont été prises, d'une page à l'autre", () => {
    // Dans une page, les photos se placent au mieux de leurs formats ; d'une page à l'autre, l'ordre est celui de la prise.
    const pages = composer("intercalees").map((j) => j.photos.map(nom).sort());
    for (let k = 1; k < pages.length; k += 1) expect(pages[k]![0]! > pages[k - 1]!.at(-1)!).toBe(true);
  });

  it("apres : les albums de fin d'étape gardent l'ordre de la prise", () => {
    const albums = composer("apres").filter((j) => !j.body_html).map((j) => j.photos.map(nom).sort());
    for (let k = 1; k < albums.length; k += 1) expect(albums[k]![0]! > albums[k - 1]!.at(-1)!).toBe(true);
  });

  it("intercalees : l'album d'un passage vient juste après sa page de récit, avant la suite", () => {
    const jours = composer("intercalees");
    const sortes = jours.map((j) => (j.body_html ? "T" : "A")).join("");
    expect(sortes).toMatch(/^T+A+T+A+/);
    // Pas d'album presque vide au milieu du récit : trois photos au moins, sauf le dernier.
    const albums = jours.filter((j) => !j.body_html);
    for (const a of albums.slice(0, -1)) expect(a.photos.length).toBeGreaterThanOrEqual(3);
    for (const a of albums) expect(a.photos.length).toBeLessThanOrEqual(5);
  });

  it("apres : le récit d'un seul tenant, les albums à la fin de l'étape", () => {
    const sortes = composer("apres").map((j) => (j.body_html ? "T" : "A")).join("");
    expect(sortes).toMatch(/^T+A+$/);
  });

  it("suit le temps même quand l'analyse rattache une photo plus loin", () => {
    // p06 vue au dernier paragraphe, entre deux photos du deuxième : elle reste avec elles.
    const par = M.paragraphesDansLOrdre(analyse.photos.map((a) => ({ paragraphe: a.paragraphe })), 4);
    expect(par).toEqual([...par].sort((a, b) => a - b));
    expect(par[6]).toBe(1);
    // Sans analyse, les photos se répartissent sur le récit dans l'ordre.
    expect(M.paragraphesDansLOrdre(Array.from({ length: 8 }, () => ({ paragraphe: null })), 4)).toEqual([0, 0, 1, 1, 2, 2, 3, 3]);
  });
});

/**
 * **Une photo rognée garde son JPEG dans le PDF** (30/12/2026). Le composeur
 * donne au gabarit le format de chaque photo qu'il rogne, et la partie
 * visible (`vue`) : le gabarit la dessine entière dans un SVG qui la rogne, et
 * le Chromium 97 d'APITemplate garde son JPEG au lieu de la réenregistrer en
 * pixels bruts (152 Mo pour le carnet de Gaëlle, 25 ensuite).
 */
describe("le cadre SVG des photos rognées", () => {
  type Photo = { url?: string; format?: number; vue?: string; haut?: boolean; fit?: string; focus?: string };
  const photosDes = (jours: Jour[]) => jours.flatMap((j) => j.photos as (string | Photo)[]).filter((p): p is Photo => typeof p === "object");

  it("donne le format et la vue de chaque photo rognée, au centre par défaut", () => {
    const jours = M.composerJours(
      [etape(paragrapheDe("le port", 4), [photo("a", 1.5), photo("b", 0.75), photo("c", 1.33)])],
      {},
    );
    const rognees = photosDes(jours).filter((p) => p.fit !== "contain");
    expect(rognees.length).toBeGreaterThan(0);
    for (const p of rognees) {
      expect(p.format).toBeGreaterThan(0);
      if (!p.haut) expect(p.vue).toBe(`0 0 ${p.format} 1`);
    }
  });

  it("cadre en haut une photo en hauteur dans une case en largeur, sur la partie visible", () => {
    // Six photos, en hauteur et en largeur : celles qui restent font un album, dont les cases ont leur forme.
    const jours = M.composerJours(
      [etape(paragrapheDe("la ville", 2), [0.5, 1.5, 0.5, 1.5, 0.6, 1.4].map((f, k) => photo(`p${k}`, f)))],
      {},
    );
    const enHaut = photosDes(jours).filter((p) => p.haut);
    expect(enHaut.length).toBeGreaterThan(0);
    for (const p of enHaut) {
      const [x, y, l, h] = p.vue!.split(" ").map(Number);
      expect(x).toBe(0);
      expect(l).toBe(p.format);
      // La fenêtre est dans l'image, et son haut à 30 % de ce qui dépasse.
      expect(h).toBeLessThan(1);
      expect(y).toBeCloseTo(0.3 * (1 - h!), 3);
    }
  });

  it("ne cadre pas une photo qu'on ne rogne pas", () => {
    const jours = M.composerJours([etape(paragrapheDe("le port", 2), [{ ...photo("g", 1.5), groupe: true }, photo("b", 0.75)])], {});
    for (const p of photosDes(jours).filter((x) => x.fit === "contain")) expect(p.vue).toBeUndefined();
  });
});
