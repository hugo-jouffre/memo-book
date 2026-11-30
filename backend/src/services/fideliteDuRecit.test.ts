import { describe, expect, it } from "vitest";

import {
  mesurerLaFidelite,
  normaliser,
  resumeDeFidelite,
  type SouvenirCompare,
} from "./fideliteDuRecit.js";
import { ATTRIBUTION_CLASS } from "./payloadValidator.js";
import { HeuristicStructurer, type StructuringEntry } from "./structuring.js";

/**
 * **Rien ne vérifiait que le metteur en page n'avait pas réécrit le texte du
 * voyageur** (T319). Son prompt le lui interdit en toutes lettres, et aucun
 * code ne le contrôlait — alors que tout le montage repose dessus, les
 * prénoms de T317 compris.
 *
 * Ce fichier fige ce que la mesure doit savoir distinguer : un découpage
 * (permis), une recomposition (permise, mais qui coûte les prénoms), et une
 * réécriture (interdite, et jusqu'ici invisible).
 */

const souvenir = (transcript: string): SouvenirCompare => ({ transcript });

const page = (bodyHtml: string, apres?: string) => ({
  days: [{ body_html: bodyHtml, ...(apres === undefined ? {} : { body_html_apres: apres }) }],
});

describe("mesurerLaFidelite", () => {
  it("compte fidèle un paragraphe repris au mot près", () => {
    const texte = "On est montés au temple avant le lever du jour, et la vallée était pleine de brume.";

    const mesure = mesurerLaFidelite(page(`<p>${texte}</p>`), [souvenir(texte)]);

    expect(mesure).toMatchObject({ paragraphes: 1, fideles: 1, recomposes: 0 });
    expect(mesure.introuvables).toEqual([]);
  });

  it("compte fidèle un souvenir découpé en plusieurs paragraphes", () => {
    // C'est le geste que le prompt autorise nommément : « découper n'est pas
    // réécrire ». Chaque morceau se retrouve dans le souvenir entier.
    const souvenirEntier =
      "On est montés au temple avant le lever du jour. La vallée était pleine de brume. " +
      "On est redescendus par le sentier des cèdres.";
    const payload = page(
      "<p>On est montés au temple avant le lever du jour.</p>" +
        "<p>La vallée était pleine de brume.</p>",
      "<p>On est redescendus par le sentier des cèdres.</p>",
    );

    const mesure = mesurerLaFidelite(payload, [souvenir(souvenirEntier)]);

    expect(mesure).toMatchObject({ paragraphes: 3, fideles: 3, recomposes: 0 });
  });

  it("signale une réécriture, même légère", () => {
    // Un seul mot remplacé : « pleine » devient « noyée ». C'est exactement ce
    // que personne ne voyait.
    const mesure = mesurerLaFidelite(
      page("<p>La vallée était noyée de brume, ce matin-là, et on n'entendait rien.</p>"),
      [souvenir("La vallée était pleine de brume, ce matin-là, et on n'entendait rien.")],
    );

    expect(mesure).toMatchObject({ paragraphes: 1, fideles: 0, recomposes: 0 });
    expect(mesure.introuvables).toHaveLength(1);
    expect(mesure.introuvables[0]).toMatchObject({ jour: 0, champ: "body_html", rang: 0 });
  });

  it("dit où le paragraphe décroche", () => {
    // « les trois premiers mots y sont, pas le quatrième » se lit ;
    // « introuvable » ne se lit pas.
    const mesure = mesurerLaFidelite(
      page("<p>La vallée était noyée de brume, ce matin-là, et on n'entendait rien.</p>"),
      [souvenir("La vallée était pleine de brume, ce matin-là, et on n'entendait rien.")],
    );

    expect(mesure.introuvables[0]!.motsRetrouves).toBe(3);
    expect(mesure.introuvables[0]!.mots).toBe(12);
  });

  it("compte recomposé un paragraphe qui réunit deux souvenirs", () => {
    // Le modèle n'a rien réécrit, mais T317 ne saura plus nommer ce
    // paragraphe : aucun prénom n'y est vrai de bout en bout. C'est un
    // avertissement, pas une faute — et surtout pas une paraphrase.
    const mesure = mesurerLaFidelite(
      page(
        "<p>On est montés au temple avant le lever du jour. " +
          "Moi je suis restée dormir, et je ne le regrette pas du tout.</p>",
      ),
      [
        souvenir("On est montés au temple avant le lever du jour."),
        souvenir("Moi je suis restée dormir, et je ne le regrette pas du tout."),
      ],
    );

    expect(mesure).toMatchObject({ paragraphes: 1, fideles: 0, recomposes: 1 });
    expect(mesure.introuvables).toEqual([]);
  });

  it("ne tient pas une phrase courte pour une preuve", () => {
    // ⚠️ « On repart. » se retrouve partout. Si on l'acceptait, le paragraphe
    // passerait pour recomposé alors que sa vraie phrase a été réécrite.
    const mesure = mesurerLaFidelite(
      page("<p>On repart. La vallée était noyée de brume ce matin-là.</p>"),
      [
        souvenir("On repart. Le train est à six heures."),
        souvenir("La vallée était pleine de brume ce matin-là."),
      ],
    );

    expect(mesure).toMatchObject({ fideles: 0, recomposes: 0 });
    expect(mesure.introuvables).toHaveLength(1);
  });

  it("ignore les attributions, qui ne sont pas du voyageur", () => {
    // `avecLesVoix` les écrit après le modèle (T317). Les compter ferait
    // passer chaque carnet à plusieurs voix pour réécrit.
    const texte = "On est montés au temple avant le lever du jour.";
    const payload = page(`<p class="${ATTRIBUTION_CLASS}">Maÿlis</p><p>${texte}</p>`);

    const mesure = mesurerLaFidelite(payload, [souvenir(texte)]);

    expect(mesure).toMatchObject({ paragraphes: 1, fideles: 1 });
  });

  it("ne mesure pas la page d'introduction, que le modèle a le droit d'écrire", () => {
    // `intro_text` est la seule prose du metteur en page, et le prompt l'y
    // autorise. Elle vit à la racine, pas dans `days[]`.
    const mesure = mesurerLaFidelite(
      {
        intro_title: "Deux semaines au Japon",
        intro_text: "<p>Un voyage écrit par le modèle, et c'est permis.</p>",
        days: [],
      },
      [souvenir("Rien à voir avec l'introduction.")],
    );

    expect(mesure.paragraphes).toBe(0);
  });

  it("ne se laisse pas arrêter par la typographie ni par le balisage", () => {
    // Apostrophe courbe contre droite, espace insécable, `<em>`, `&amp;` :
    // des variantes d'affichage, pas des mots changés.
    const mesure = mesurerLaFidelite(
      page("<p>L’hiver : <em>Chamonix</em> &amp; la mer de glace.</p>"),
      [souvenir("L'hiver : Chamonix & la mer de glace.")],
    );

    expect(mesure).toMatchObject({ paragraphes: 1, fideles: 1 });
  });

  it("ne compte rien quand il n'y a aucun souvenir à quoi comparer", () => {
    // Un carnet de photos seules : se taire vaut mieux que tout déclarer
    // réécrit.
    const mesure = mesurerLaFidelite(page("<p>Un texte quelconque.</p>"), [souvenir("")]);

    expect(mesure).toMatchObject({ paragraphes: 0, fideles: 0 });
    expect(mesure.introuvables).toEqual([]);
  });

  it("supporte un payload sans days", () => {
    expect(mesurerLaFidelite({}, [souvenir("Quelque chose.")]).paragraphes).toBe(0);
    expect(mesurerLaFidelite({ days: "pas un tableau" }, [souvenir("x")]).paragraphes).toBe(0);
  });
});

describe("normaliser", () => {
  it("laisse les mots intacts", () => {
    // La garantie qui rend la mesure utile : on lisse la typographie, jamais
    // le vocabulaire.
    expect(normaliser("<p>Pleine de brume</p>")).toBe("pleine de brume");
    expect(normaliser("Noyée de brume")).not.toBe(normaliser("Pleine de brume"));
  });
});

describe("resumeDeFidelite", () => {
  it("se tait sur un carnet sans récit", () => {
    expect(resumeDeFidelite({ paragraphes: 0, fideles: 0, recomposes: 0, introuvables: [] })).toBeNull();
  });

  it("donne la part des paragraphes introuvables", () => {
    const ligne = resumeDeFidelite({
      paragraphes: 4,
      fideles: 3,
      recomposes: 0,
      introuvables: [{ jour: 0, champ: "body_html", rang: 2, debut: "…", motsRetrouves: 3, mots: 12 }],
    });

    expect(ligne).toContain("3/4");
    expect(ligne).toContain("25 %");
  });
});

/**
 * **Le contre-épreuve qui vaut plus que les autres.** Le repli déterministe
 * ne fabrique aucun mot : il découpe les souvenirs et les pose dans des
 * gabarits. Il est donc fidèle **par construction**.
 *
 * Si la mesure le déclarait infidèle, ce serait la mesure qui aurait tort —
 * et c'est le seul test ici qui l'oppose à un vrai payload, de la vraie
 * forme, plutôt qu'à un HTML écrit à la main pour lui plaire.
 */
describe("le repli déterministe passe la mesure", () => {
  const entry = (overrides: Partial<StructuringEntry> = {}): StructuringEntry => ({
    kind: "audio",
    transcript: "On est arrivés ce matin.",
    editedByUser: false,
    title: null,
    funFact: null,
    funFactTitle: null,
    weatherKey: null,
    capturedAt: new Date("2026-04-12T09:00:00Z"),
    stepPlace: "Kyoto",
    photoUrl: null,
    ...overrides,
  });

  it("ne produit aucun paragraphe introuvable", async () => {
    const entries = [
      entry({
        transcript:
          "On est montés au temple avant le lever du jour, et la vallée était pleine de brume. " +
          "Le sentier grimpait entre les cèdres, raide, et personne ne parlait. " +
          "En haut, un moine balayait les marches sans nous regarder.",
        narrator: "Maÿlis",
      }),
      entry({
        transcript:
          "Moi je suis restée dormir, et je ne le regrette pas une seconde. " +
          "Le ryokan était silencieux, et j'ai pris mon thé devant le jardin.",
        narrator: "Paul",
        capturedAt: new Date("2026-04-13T09:00:00Z"),
      }),
    ];

    const payload = await new HeuristicStructurer().structure({
      title: "Carnet",
      subtitle: null,
      authors: null,
      theme: null,
      coverPhotoUrl: null,
      entries,
      tripContext: null,
    });

    const mesure = mesurerLaFidelite(payload, entries);

    expect(mesure.paragraphes).toBeGreaterThan(0);
    expect(mesure.introuvables).toEqual([]);
    expect(mesure.fideles + mesure.recomposes).toBe(mesure.paragraphes);
  });
});
