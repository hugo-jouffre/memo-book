import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";

/**
 * **Les heures et les quantités en chiffres** (Gaëlle, 21/12/2026 : « écrire la
 * plupart des chiffres en chiffres et non pas en lettres. Notamment très
 * important pour les horaires »).
 *
 * Elle note « 8h45 », « 14h35 » ; la page écrite imprimait « neuf heures moins
 * le quart », et sur douze heures : « À deux heures trente-cinq » pour 14h35,
 * « À huit heures, dîner-spectacle de fado » pour 20h. La règle d'écriture est
 * réécrite (`agents/agent-transcription.md` § 8.6) ; les pages déjà écrites,
 * gardées dans le fichier d'avancement, passent par `chiffresEnChiffres` avant
 * la mise en page, avec les notes du voyageur pour retrouver l'après-midi.
 */
const require = createRequire(import.meta.url);
const { chiffresEnChiffres } = require("../../MemoBook Generator/public/mise-en-page.js") as {
  chiffresEnChiffres: (texte: string, brut?: string) => string;
};

describe("les heures en chiffres", () => {
  it.each([
    ["Je me lève vers neuf heures moins le quart.", "Je me lève vers 8h45."],
    ["À dix heures et demie, cocktail au salon.", "À 10h30, cocktail au salon."],
    ["Réveil à sept heures et quart.", "Réveil à 7h15."],
    ["On monte à onze heures trente-cinq.", "On monte à 11h35."],
    ["Quinze heures quarante : on est arrivés.", "15h40 : on est arrivés."],
    ["Le spectacle commence à vingt et une heures.", "Le spectacle commence à 21h."],
    ["La réunion d'accueil de seize heures quinze.", "La réunion d'accueil de 16h15."],
    ["On arrive à huit heures moins dix.", "On arrive à 7h50."],
    ["Nous voilà à bord à midi et demi.", "Nous voilà à bord à 12h30."],
    ["Rendez-vous à dix heures.", "Rendez-vous à 10h."],
    ["Vers une heure du matin, au lit.", "Vers 1h du matin, au lit."],
  ])("%s", (texte, attendu) => {
    expect(chiffresEnChiffres(texte)).toBe(attendu);
  });

  it("reprend l'après-midi des notes du voyageur : la page écrite comptait sur douze heures", () => {
    const brut = "Réveil 8h. Rdv 10h00 pour l'excursion, 16h00 départ pour Cascais, retour 19h15, 20h00 dîner fado, retour 22h30.";
    const page =
      "Il est presque huit heures quand on arrive. Rendez-vous à dix heures. À quatre heures, on part pour Cascais. " +
      "On rentre à sept heures et quart. À huit heures, dîner-spectacle de fado. On rentre vers dix heures et demie.";
    expect(chiffresEnChiffres(page, brut)).toBe(
      "Il est presque 8 heures quand on arrive. Rendez-vous à 10h. À 16h, on part pour Cascais. " +
        "On rentre à 19h15. À 20h, dîner-spectacle de fado. On rentre vers 22h30.",
    );
  });

  it("garde des minutes inhabituelles quand le voyageur les a notées", () => {
    expect(chiffresEnChiffres("À trois heures vingt-six, notre train part.", "train 15h26")).toBe("À 15h26, notre train part.");
    // Sans note, « trois » commence plutôt la suite de la phrase.
    expect(chiffresEnChiffres("À huit heures trois amis nous rejoignent.")).toBe("À 8h trois amis nous rejoignent.");
  });

  it("une durée reste une durée, et « une heure » reste en lettres", () => {
    expect(chiffresEnChiffres("Trois heures de bus dans la poussière.")).toBe("3 heures de bus dans la poussière.");
    expect(chiffresEnChiffres("Nous voilà avec une heure et demie à attendre.")).toBe("Nous voilà avec 1h30 à attendre.");
    expect(chiffresEnChiffres("On a eu une heure vingt de retard.", "13h20 au port, 1h20 de retard")).toBe("On a eu 1h20 de retard.");
    expect(chiffresEnChiffres("Ça a duré une heure.")).toBe("Ça a duré une heure.");
  });
});

describe("les quantités en chiffres", () => {
  it.each([
    ["Le train annonce quinze minutes de retard.", "Le train annonce 15 minutes de retard."],
    ["Après leurs dix jours de croisière.", "Après leurs 10 jours de croisière."],
    ["Deux semaines plus tard, on y était depuis dix-sept jours.", "2 semaines plus tard, on y était depuis 17 jours."],
    ["On est restés deux ou trois jours, de deux à trois nuits.", "On est restés 2 ou 3 jours, de 2 à 3 nuits."],
    ["Il reste quatre-vingt-dix kilomètres, soit soixante et onze euros.", "Il reste 90 kilomètres, soit 71 euros."],
    ["Entre deux et trois heures de marche.", "Entre 2 et 3 heures de marche."],
  ])("%s", (texte, attendu) => {
    expect(chiffresEnChiffres(texte)).toBe(attendu);
  });

  it.each([
    "On était quatre, et les deux enfants dormaient.",
    "C'est la galère pour caser nos quatre valises.",
    "En deux temps trois mouvements.",
    "Clara nous a fait tourner en rond trois fois.",
    "Un jour de mer, une semaine de soleil.",
    "Deux trois jours plus tard.",
  ])("laisse « %s » tel quel", (texte) => {
    expect(chiffresEnChiffres(texte)).toBe(texte);
  });
});
