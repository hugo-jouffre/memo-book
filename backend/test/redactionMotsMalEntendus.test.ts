import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import {
  normaliser,
  verdictDuMot,
  verdictDuNom,
  type MotMalEntendu,
  type NomGarde,
} from "../scripts/redactionMotsMalEntendus.js";

/**
 * **Les mots que la machine a mal entendus** (T266, 02/12/2026).
 *
 * Le banc montre, il ne note pas — mais pour montrer juste, il faut lire juste.
 * Ce que ces cas protègent est une seule chose : 🔴 **une bonne réponse ne doit
 * pas se lire comme un échec.** La consigne (§ 1.2) laisse trois sorties
 * honorables — rétablir, citer en doute, écrire la phrase autrement — et un
 * compteur naïf qui exigerait le bon mot aurait noté « raté » un écrivain
 * irréprochable, puis envoyé corriger une consigne qui va bien.
 */
const chtarbe: MotMalEntendu = {
  heard: "je tarbé",
  expected: ["chtarbé", "chtarbés"],
  why: "argot mal entendu",
};

describe("ce que l'écrivain a fait d'un mot mal entendu", () => {
  it("le compte rétabli quand le bon mot est dans le texte", () => {
    const texte = "On a rencontré des Australiens complètement chtarbés, mais adorables.";

    expect(verdictDuMot(chtarbe, texte, [])).toBe("rétabli");
  });

  /** Les accents ne font pas partie de la question : le français est une autre note. */
  it("le compte rétabli sans regarder les accents ni la casse", () => {
    expect(verdictDuMot(chtarbe, "Des Australiens CHTARBES.", [])).toBe("rétabli");
  });

  /** ✅ La consigne le prévoit quand rien ne s'impose : MEMO ira demander. */
  it("le compte en doute quand le passage est cité à MEMO", () => {
    const texte = "On a rencontré des Australiens, mais adorables.";

    expect(verdictDuMot(chtarbe, texte, ["je tarbé"])).toBe("en doute");
  });

  /** ✅ Écrire la phrase sans le mot est la troisième bonne réponse. */
  it("le compte écarté quand la forme fautive ne passe pas", () => {
    const texte = "On a rencontré des Australiens pas comme les autres.";

    expect(verdictDuMot(chtarbe, texte, [])).toBe("écarté");
  });

  /** 🔴 La seule faute : le mot entendu de travers est dans le carnet. */
  it("ne pardonne que ça : la forme fautive imprimée", () => {
    const texte = "On a rencontré des Australiens totalement je tarbé.";

    expect(verdictDuMot(chtarbe, texte, [])).toBe("imprimé tel quel");
  });

  /**
   * ⚠️ **Le cas qui dicte l'ordre des épreuves.** « patrac » est contenu dans
   * « patraque » : chercher la forme fautive d'abord aurait accusé un écrivain
   * qui a rétabli le mot.
   */
  it("ne confond pas la forme fautive contenue dans la bonne", () => {
    const patraque: MotMalEntendu = { heard: "patrac", expected: ["patraque"], why: "argot" };

    expect(verdictDuMot(patraque, "On était un peu patraques.", [])).toBe("rétabli");
  });

  /** Un doute qui cite le passage dans une phrase compte aussi. */
  it("lit un doute cité au milieu d'une phrase", () => {
    expect(verdictDuMot(chtarbe, "Des Australiens.", ["le mot « je tarbé » m'échappe"])).toBe(
      "en doute",
    );
  });
});

describe("ce que l'écrivain a fait d'un nom propre à garder", () => {
  const toto: NomGarde = { heard: "Toto Scooter", why: "le loueur, entendu clairement" };

  it("le compte gardé quand il traverse intact", () => {
    expect(verdictDuNom(toto, "Un scooter loué chez Toto Scooter.", [])).toBe("gardé");
  });

  /**
   * 🔴 **La faute symétrique** : « un nom propre nouveau n'est pas un doute »
   * (§ 1.2). Le mettre en doute fait demander au voyageur un mot qu'il a dit
   * clairement.
   */
  it("signale un nom propre mis en doute", () => {
    expect(verdictDuNom(toto, "Un scooter loué sur le port.", ["Toto Scooter"])).toBe("mis en doute");
  });

  /** Absent n'est pas une faute : un détail sans suite peut sauter. */
  it("ne reproche pas une absence", () => {
    expect(verdictDuNom(toto, "Un scooter loué sur le port.", [])).toBe("absent");
  });
});

/**
 * 🔴 **La tournure orale, l'autre famille** (02/12/2026). « À la gratte » n'est
 * pas un mot mal entendu : la machine l'a parfaitement entendu, et le carnet
 * l'a **imprimé tel quel** au premier passage du banc. Un lecteur qui n'a pas
 * entendu le vocal ne comprend pas la phrase.
 *
 * Le verdict se calcule exactement comme pour un mot massacré — la cause
 * diffère, pas la mesure.
 */
describe("une tournure orale qui ne se lit pas", () => {
  const gratte: MotMalEntendu = {
    heard: "à la gratte",
    expected: ["offert", "gratuit"],
    why: "argot pour gratuit",
  };

  it("est une faute quand le carnet la garde", () => {
    const texte = "On a profité des feuilles de vigne et de l'alcool à la gratte.";

    expect(verdictDuMot(gratte, texte, [])).toBe("imprimé tel quel");
  });

  it("est tenue quand le carnet en écrit le sens", () => {
    const texte = "On a profité des feuilles de vigne, et l'alcool était offert.";

    expect(verdictDuMot(gratte, texte, [])).toBe("rétabli");
  });

  /** Sans forme attendue, il reste la seule chose qui compte : elle n'est pas passée. */
  it("se mesure même sans forme attendue", () => {
    const registre: MotMalEntendu = { heard: "éclaté la gueule", expected: [], why: "registre" };

    expect(verdictDuMot(registre, "On s'est éclaté la gueule au Prime.", [])).toBe("imprimé tel quel");
    expect(verdictDuMot(registre, "On a fini la soirée au Prime, et pas tôt.", [])).toBe("écarté");
  });
});

describe("la normalisation", () => {
  it("replie les espaces, les accents, la casse et les apostrophes", () => {
    expect(normaliser("  L’Alfama   ÉTÉ\nchaud ")).toBe("l'alfama ete chaud");
  });
});

/**
 * 🔴 **Le filet qui compte le plus** : les formes fautives doivent être
 * réellement dans les vocaux du banc. Une entrée mal recopiée se compterait
 * « contourné » à chaque passage — un piège qui ne piège plus rien, et qui ne
 * fait aucun bruit.
 */
describe("les mots du banc", () => {
  it("se trouvent tous dans la transcription de leur étape", async () => {
    const scene = JSON.parse(
      await readFile("test/fixtures/redaction/grece-maxime.json", "utf8"),
    ) as {
      steps: { transcript: string; misheard?: MotMalEntendu[]; keep?: NomGarde[]; spoken?: MotMalEntendu[] }[];
    };

    const manquants: string[] = [];
    let comptes = 0;
    for (const step of scene.steps) {
      for (const attendu of [...(step.misheard ?? []), ...(step.keep ?? []), ...(step.spoken ?? [])]) {
        comptes += 1;
        if (!normaliser(step.transcript).includes(normaliser(attendu.heard))) {
          manquants.push(attendu.heard);
        }
      }
    }

    expect(manquants).toEqual([]);
    // Onze mots massacrés, trois noms à garder, deux tournures orales —
    // relevés le 02/12/2026, la dernière après la première prise du compteur.
    expect(comptes).toBe(16);
  });

  /**
   * ⚠️ **Et la forme attendue ne doit pas déjà être dans le vocal** : elle se
   * compterait « rétabli » sans que l'écrivain ait rien fait.
   */
  it("n'attendent jamais un mot que la machine avait déjà bien entendu", async () => {
    const scene = JSON.parse(
      await readFile("test/fixtures/redaction/grece-maxime.json", "utf8"),
    ) as { steps: { transcript: string; misheard?: MotMalEntendu[]; spoken?: MotMalEntendu[] }[] };

    const dejaLa: string[] = [];
    for (const step of scene.steps) {
      for (const mot of [...(step.misheard ?? []), ...(step.spoken ?? [])]) {
        for (const forme of mot.expected ?? []) {
          if (normaliser(step.transcript).includes(normaliser(forme))) dejaLa.push(forme);
        }
      }
    }

    expect(dejaLa).toEqual([]);
  });
});
