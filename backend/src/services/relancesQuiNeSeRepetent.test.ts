import { describe, expect, it } from "vitest";
import { writingReminderText } from "./notificationCopy.js";

/**
 * **Les relances ne se répètent pas** (T325, Hugo, 08/11/2026 — « ajouter plus
 * de variantes dans les notifications iOS de relance, pour qu'elles ne se
 * répètent pas et qu'elles suivent notre flow de relance. Et il faut vraiment
 * éviter de se répéter entre le titre et la description »).
 *
 * Trois reproches, trois familles de cas : le même texte deux fois dans un
 * silence, le lieu dit deux fois dans la même notification, et le rang qui
 * doit porter un ton et non un tirage au sort.
 */
interface Voyage {
  city: string | null;
  title: string;
}

const rome: Voyage = { city: "Rome", title: "Notre tour du monde" };
const sansVille: Voyage = { city: null, title: "Notre tour du monde" };

const relance = (rank: number, hasStories: boolean, trip: Voyage = rome) =>
  writingReminderText({ trip, prompt: null, hasStories, rank });

describe("les relances d'écriture", () => {
  it("disent trois choses différentes dans un même silence", () => {
    for (const hasStories of [true, false]) {
      const textes = [1, 2, 3].map((rank) => relance(rank, hasStories));
      const titres = new Set(textes.map((t) => t.title));
      const corps = new Set(textes.map((t) => t.body));

      expect(titres.size, `titres, hasStories=${hasStories}`).toBe(3);
      expect(corps.size, `corps, hasStories=${hasStories}`).toBe(3);
    }
  });

  /**
   * ⚠️ **Le reproche nommé par le ticket.** Avant T325, le titre disait « ton
   * carnet **à Rome** t'attend » et le texte « … pour ne rien oublier de
   * **Rome** » : le lieu, deux fois, dans deux secondes de lecture.
   */
  it("ne redisent pas le lieu sous le titre", () => {
    for (const hasStories of [true, false]) {
      for (const rank of [1, 2, 3]) {
        const { title, body } = relance(rank, hasStories);

        expect(title, `rang ${rank}`).toContain("Rome");
        expect(body, `rang ${rank}, hasStories=${hasStories}`).not.toContain("Rome");
      }
    }
  });

  /**
   * ⚠️ **Un voyage sans ville** porte son titre entre guillemets, et chaque
   * tournure doit se lire ainsi : « Il manque une voix « Notre tour du monde » »
   * ne se dit pas, « Ton carnet « Notre tour du monde » t'attend » si.
   */
  it("se lisent aussi quand le voyage n'a qu'un titre", () => {
    for (const hasStories of [true, false]) {
      for (const rank of [1, 2, 3]) {
        const { title } = relance(rank, hasStories, sansVille);

        expect(title).toContain("« Notre tour du monde »");
        expect(title).not.toContain("à «");
      }
    }
  });

  /** Le rang porte le ton : la première relance est la même d'un silence à l'autre. */
  it("rendent le même texte pour le même rang", () => {
    expect(relance(1, true)).toEqual(relance(1, true));
    expect(relance(1, true).title).not.toBe(relance(1, false).title);
  });

  /**
   * Le planificateur n'envoie jamais plus de trois relances par silence, mais
   * la copie ne doit pas se casser si on l'appelle autrement : hors bornes,
   * c'est la première qui sort — celle qui ne suppose rien.
   */
  it("retombent sur la première hors des bornes", () => {
    expect(relance(0, true)).toEqual(relance(1, true));
    expect(relance(9, true)).toEqual(relance(3, true));
    expect(writingReminderText({ trip: rome, prompt: null, hasStories: true })).toEqual(relance(1, true));
  });

  /**
   * ⚠️ **La relance du voyage passe devant** : écrite à partir de ce qui a
   * déjà été raconté, elle est plus juste que n'importe quelle variante. Mais
   * une seule fois (T333-A) : servie aux trois rangs, c'était trois fois le
   * même texte.
   */
  const accroche = (prompt: string, over: Partial<Parameters<typeof writingReminderText>[0]> = {}) =>
    writingReminderText({ trip: rome, prompt, hasStories: true, rank: 1, ...over });

  it("ouvrent sur la relance du voyage, puis passent aux autres textes", () => {
    const prompt = "Comment ça se passe à Trastevere ?";

    expect(accroche(prompt)).toEqual({ title: "Ton carnet à Rome t’attend", body: prompt });
    expect(accroche(prompt, { rank: 2 })).toEqual(relance(2, true));
    expect(accroche(prompt, { rank: 3 })).toEqual(relance(3, true));
  });

  it("ne redisent pas une relance du voyage déjà lue", () => {
    const prompt = "Comment ça se passe à Trastevere ?";

    expect(accroche(prompt, { alreadyRead: [prompt] })).toEqual(relance(1, true));
    expect(accroche(prompt, { alreadyRead: ["Et après Ostie, quelle est la suite ?"] }).body).toBe(prompt);
  });

  it("taisent le lieu dans le titre quand la relance du voyage le dit", () => {
    expect(accroche("Comment ça se passe à ROME ?").title).toBe("Ton carnet t’attend");
    expect(
      accroche("Et après Saint Étienne, quelle est la suite ?", {
        trip: { ...rome, currentPlace: "Saint-Etienne" },
      }).title,
    ).toBe("Ton carnet t’attend");
    // « Aix » n'est pas dans « Aixois » : on cherche le mot entier.
    expect(accroche("Un café aixois ?", { trip: { city: "Aix", title: "Sud" } }).title).toBe(
      "Ton carnet à Aix t’attend",
    );
  });
});
