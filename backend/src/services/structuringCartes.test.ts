import { describe, expect, it } from "vitest";
import { ouvrirLesChapitresSurUneCarte } from "./structuring.js";

/**
 * **T284** (Hugo, 05/11/2026) : « aucune carte n'est générée dans le PDF
 * d'aperçu ».
 *
 * Tout était en place — le layout, la géométrie, les contours de Natural
 * Earth. Il manquait le champ `map` sur une journée, qu'aucun des deux
 * structureurs n'écrivait.
 */
describe("ouvrir un chapitre sur la carte de son pays", () => {
  /** Une journée ; `intro` en fait le début d'un chapitre. */
  const jour = (id: string, intro = false) => ({
    id,
    ...(intro ? { day_intro: { day_number: id } } : {}),
  });

  const cartesDe = (payload: Record<string, unknown>) =>
    (payload["days"] as Record<string, unknown>[]).map((day) => (day["map"] as { regions: string[] })?.regions[0] ?? null);

  it("pose une carte sur le premier chapitre de chaque pays", () => {
    const payload = {
      days: [jour("a"), jour("a2"), jour("b", true), jour("c", true)],
    };

    const sortie = ouvrirLesChapitresSurUneCarte(payload, ["CN", "JP", "JP"], "JP");

    // Chine au premier chapitre, Japon au deuxième — et rien au troisième,
    // qui est déjà au Japon.
    expect(cartesDe(sortie)).toEqual(["CN", null, "JP", null]);
  });

  it("n'en pose pas deux pour le même pays : sans points, elles seraient identiques", () => {
    const payload = { days: [jour("a"), jour("b", true), jour("c", true)] };

    const sortie = ouvrirLesChapitresSurUneCarte(payload, ["JP", "JP", "JP"], "JP");

    expect(cartesDe(sortie)).toEqual(["JP", null, null]);
  });

  it("ne devine pas quand les étapes et les chapitres ne se correspondent plus", () => {
    // Le metteur en page a regroupé : deux chapitres pour trois étapes. On ne
    // redistribue pas au jugé — une seule carte, celle du pays du voyage.
    const payload = { days: [jour("a"), jour("b", true)] };

    const sortie = ouvrirLesChapitresSurUneCarte(payload, ["CN", "JP", "JP"], "JP");

    expect(cartesDe(sortie)).toEqual(["JP", null]);
  });

  it("ne pose rien sans pays : un carnet sans carte vaut mieux qu'une carte fausse", () => {
    const payload = { days: [jour("a"), jour("b", true)] };

    expect(cartesDe(ouvrirLesChapitresSurUneCarte(payload, [null, null], null))).toEqual([null, null]);
  });

  it("ne remplace pas une carte déjà écrite : elle en sait plus, elle a ses points", () => {
    const main = { regions: ["PH"], points: [{ label: "Manille", lat: 14.6, lon: 121 }] };
    const payload = { days: [{ ...jour("a"), map: main }, jour("b", true)] };

    const sortie = ouvrirLesChapitresSurUneCarte(payload, ["PH", "PH"], "PH");

    expect((sortie["days"] as Record<string, unknown>[])[0]?.["map"]).toEqual(main);
  });

  it("laisse un carnet sans journée tranquille", () => {
    expect(ouvrirLesChapitresSurUneCarte({ days: [] }, ["JP"], "JP")).toEqual({ days: [] });
  });
});

/**
 * 🔴 **La page d'ouverture d'un chapitre est une copie, et c'est un piège**
 * (trouvé le 02/12/2026 en posant T322).
 *
 * `ouvrirLesChapitresSurUneCarte` rend un **nouveau** payload, et recopie à
 * plat (`{...day, map}`) les seules pages qui reçoivent une carte. Toute passe
 * qui remplace un champ de la page d'origine après coup — c'est ce que fait
 * `withBestPhotosFirst` avec `day["photos"]` — n'atteint donc plus la copie,
 * et son travail est jeté sans un bruit.
 *
 * Ce test fige la raison. Le job, lui, réordonne maintenant les photos du
 * payload **qui continue**, et non de celui d'avant les cartes.
 */
describe("ce que la copie des pages d'ouverture implique", () => {
  it("ne voit pas un champ remplacé sur la page d'origine", () => {
    const origine = { id: "j1", day_intro: { day_number: "1" }, photos: ["a.jpg", "b.jpg"] };
    const avecCartes = ouvrirLesChapitresSurUneCarte({ days: [origine] }, ["FR"], "FR");

    // La page d'ouverture a bien reçu sa carte, donc elle a été recopiée.
    const copie = (avecCartes["days"] as Record<string, unknown>[])[0]!;
    expect(copie["map"]).toEqual({ regions: ["FR"] });
    expect(copie).not.toBe(origine);

    // Et c'est là que ça se joue : remplacer le champ sur l'origine ne
    // l'atteint pas.
    origine.photos = ["b.jpg", "a.jpg"];
    expect(copie["photos"]).toEqual(["a.jpg", "b.jpg"]);
  });

  /** Une page sans carte, elle, n'est pas recopiée : les deux la partagent. */
  it("partage les pages qui n'ont pas reçu de carte", () => {
    const ouverture = { id: "j1", day_intro: { day_number: "1" } };
    const suite = { id: "j2", photos: ["a.jpg"] };
    const avecCartes = ouvrirLesChapitresSurUneCarte({ days: [ouverture, suite] }, ["FR"], "FR");

    expect((avecCartes["days"] as Record<string, unknown>[])[1]).toBe(suite);
  });
});
