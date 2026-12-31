import { describe, expect, it } from "vitest";
import { empreinteDuRecit, recitDeLEtape, recitsParJournee } from "./photoRelevanceKey.js";

/**
 * **Contre quel récit une pertinence a été jugée** (T322, 02/12/2026).
 *
 * Ce qui se teste ici est la **clé**, et c'est tout le ticket : une note
 * gardée sous la mauvaise clé est soit jamais relue — on paie 33 fois pour
 * rien —, soit relue à tort — une photo choisie contre un texte qui n'est plus
 * le sien, et plus rien pour le signaler.
 */
const souvenir = (over: Partial<Parameters<typeof recitDeLEtape>[0][number]> = {}) => ({
  kind: "audio" as const,
  texte: "On a rendu le scooter, puis pris le ferry.",
  ...over,
});

describe("le récit d'une étape", () => {
  it("reprend le titre et le texte, dans l'ordre où c'est dit", () => {
    const recit = recitDeLEtape([
      souvenir({ titre: "Adieu Paros", texte: "On a rendu le scooter." }),
      souvenir({ texte: "Le ferry partait à 7 h." }),
    ]);

    expect(recit).toBe("Adieu Paros\nOn a rendu le scooter.\nLe ferry partait à 7 h.");
  });

  /**
   * ⚠️ **Une photo ne raconte rien.** La faire entrer mettrait son propre nom
   * dans la clé qui sert à la juger, et ajouter une photo à l'étape ferait
   * rejuger toutes les autres.
   */
  it("laisse les photos dehors", () => {
    const recit = recitDeLEtape([
      souvenir({ texte: "Le ferry partait à 7 h." }),
      souvenir({ kind: "photo", texte: null, titre: null }),
    ]);

    expect(recit).toBe("Le ferry partait à 7 h.");
  });

  it("replie les espaces, pour qu'une mise en forme ne fasse rien rejuger", () => {
    expect(recitDeLEtape([souvenir({ texte: "  On a   rendu\nle scooter. " })])).toBe(
      "On a rendu le scooter.",
    );
  });

  it("rend une chaîne vide quand l'étape n'a aucun mot", () => {
    expect(recitDeLEtape([])).toBe("");
    expect(recitDeLEtape([souvenir({ texte: null, titre: null })])).toBe("");
  });
});

describe("les récits du carnet", () => {
  const dit = (transcript: string) => ({ kind: "audio" as const, transcript, title: null });
  const photo = { kind: "photo" as const, transcript: null, title: null };

  /**
   * ⚠️ **Un récit par journée, dans l'ordre du carnet** (T337-D1). C'est lui
   * qui doit s'aligner sur les groupes de pages de la composition.
   */
  it("rend un récit par journée imprimée, et garde la place des journées muettes", () => {
    const recits = recitsParJournee([
      { entries: [dit("Le ferry partait à 7 h."), photo, dit("On a dormi à l'hôtel.")] },
      { entries: [photo] },
      { entries: [dit("La chambre donnait sur le port.")] },
    ]);

    expect(recits).toEqual([
      "Le ferry partait à 7 h.\nOn a dormi à l'hôtel.",
      "",
      "La chambre donnait sur le port.",
    ]);
  });
});

describe("l'empreinte d'un récit", () => {
  it("est la même pour le même récit", () => {
    expect(empreinteDuRecit("Le ferry partait à 7 h.")).toBe(empreinteDuRecit("Le ferry partait à 7 h."));
  });

  /**
   * ⚠️ **Le cas qui justifie les deux colonnes** : le voyageur corrige son
   * récit, l'empreinte change, et cette photo-là se fait rejuger — elle seule.
   */
  it("change dès qu'un mot du récit change", () => {
    expect(empreinteDuRecit("Le ferry partait à 7 h.")).not.toBe(
      empreinteDuRecit("Le ferry partait à 8 h."),
    );
  });

  it("ne change pas pour une espace de plus", () => {
    expect(empreinteDuRecit("Le ferry   partait\nà 7 h.")).toBe(empreinteDuRecit("Le ferry partait à 7 h."));
  });

  /**
   * 🔴 **Un récit vide n'a pas de clé.** Sinon toutes les étapes muettes de
   * tous les carnets partageraient la même, et une photo y garderait la note
   * d'une autre.
   */
  it("n'en donne aucune à un récit vide", () => {
    expect(empreinteDuRecit("")).toBeNull();
    expect(empreinteDuRecit("   \n ")).toBeNull();
  });

  it("tient dans seize caractères hexadécimaux", () => {
    expect(empreinteDuRecit("Le ferry partait à 7 h.")).toMatch(/^[0-9a-f]{16}$/);
  });
});
