import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { photosLesPlusNettes, type PhotoQuality } from "./photoPicking.js";
import { empreinteDuRecit } from "./photoRelevanceKey.js";
import { empreintesParJour, etapesQuiDebordent, noterLaPertinence, texteDeLaPage } from "./photoRelevancePass.js";

/**
 * **La pertinence** (T265, le dernier tiers) : ce qu'on fait juger, et ce que
 * la note change au moment de choisir.
 *
 * Ce qui se teste ici est le **garde-fou** autant que la règle. La pertinence
 * se recalcule à chaque composition : en demander une de trop, c'est payer
 * pour rien, et ça se répète trente fois sur un carnet.
 */

type Photo = { nom: string } & PhotoQuality;

const choisir = (photos: Photo[], combien: number) =>
  photosLesPlusNettes(photos, combien, (photo) => photo).map((photo) => photo.nom);

const jour = (photos: string[], layout = "layout_collage") => ({
  [layout]: true,
  photos,
});

describe("n'interroger que les étapes qui débordent", () => {
  it("laisse de côté une page dont toutes les photos tiennent", () => {
    // `layout_collage` en dessine trois.
    expect(etapesQuiDebordent([jour(["a.jpg", "b.jpg", "c.jpg"])])).toEqual([]);
  });

  it("retient une page qui en porte plus qu'elle n'en montre", () => {
    const debordante = jour(["a.jpg", "b.jpg", "c.jpg", "d.jpg"]);
    expect(etapesQuiDebordent([debordante])).toEqual([debordante]);
  });

  it("compte selon le gabarit, pas selon un nombre fixe", () => {
    // `layout_hero_top` n'en montre qu'une : deux photos débordent déjà.
    expect(etapesQuiDebordent([jour(["a.jpg", "b.jpg"], "layout_hero_top")])).toHaveLength(1);
    // `layout_photo_page` en montre cinq : trois tiennent.
    expect(etapesQuiDebordent([jour(["a.jpg", "b.jpg", "c.jpg"], "layout_photo_page")])).toEqual([]);
  });

  it("ignore une page sans photo, ou dont les photos ne sont pas une liste", () => {
    expect(etapesQuiDebordent([{ layout_collage: true }])).toEqual([]);
    expect(etapesQuiDebordent([{ layout_collage: true, photos: "a.jpg" }])).toEqual([]);
  });
});

describe("le texte qu'on montre au juge", () => {
  it("assemble le titre, le lieu et le récit, sans balises", () => {
    const texte = texteDeLaPage({
      title: "Adieu Kane, cap sur Naxos",
      day_intro: { location: "Paros" },
      body_html: "<p>On a rendu le scooter,<br>puis pris le ferry.</p>",
    });
    expect(texte).toBe("Adieu Kane, cap sur Naxos\nParos\nOn a rendu le scooter, puis pris le ferry.");
  });

  /** Le lieu est souvent déjà dans le titre : le répéter n'apprend rien. */
  it("ne répète pas deux fois la même chose", () => {
    expect(texteDeLaPage({ title: "Paros", city: "Paros" })).toBe("Paros");
  });

  it("rend une chaîne vide quand la page n'a rien à dire", () => {
    expect(texteDeLaPage({})).toBe("");
  });
});

/**
 * **Les deux notes pèsent autant.** Une belle photo qui ne raconte pas la
 * page n'a pas sa place ; une photo juste mais ratée non plus. Les
 * hiérarchiser reviendrait à décréter laquelle des deux fautes est la pire.
 */
describe("mêler la beauté et la pertinence", () => {
  it("préfère la photo qui raconte la page à la plus jolie", () => {
    const photos: Photo[] = [
      { nom: "jolie-hors-sujet", beauty: 90, relevance: 10 },
      { nom: "juste-et-correcte", beauty: 60, relevance: 80 },
    ];
    expect(choisir(photos, 1)[0]).toBe("juste-et-correcte");
  });

  it("n'écarte pas une photo juste parce qu'elle est moyennement belle", () => {
    const photos: Photo[] = [
      { nom: "tres-belle-hors-sujet", beauty: 100, relevance: 0 },
      { nom: "moyenne-mais-juste", beauty: 50, relevance: 90 },
    ];
    expect(choisir(photos, 1)[0]).toBe("moyenne-mais-juste");
  });

  /**
   * Le cas courant : la pertinence n'est calculée que sur les étapes qui
   * débordent, donc la plupart des photos n'en ont pas. La beauté décide
   * alors seule.
   */
  it("laisse la beauté décider seule quand la pertinence manque", () => {
    const photos: Photo[] = [
      { nom: "belle", beauty: 80 },
      { nom: "fade", beauty: 20 },
    ];
    expect(choisir(photos, 1)[0]).toBe("belle");
  });

  it("laisse la pertinence décider seule quand la beauté manque", () => {
    const photos: Photo[] = [
      { nom: "juste", relevance: 85 },
      { nom: "hors-sujet", relevance: 15 },
    ];
    expect(choisir(photos, 1)[0]).toBe("juste");
  });

  /**
   * 🔴 **Ce test exigeait l'inverse jusqu'au 28/11/2026** (T310) : qu'un
   * verdict `reject` passe au-dessus de la beauté et de la pertinence. Ce
   * verdict mesure le **contraste**, pas le flou — il tombait donc sur les
   * photos unies, pas sur les floues. Une photo belle *et* juste n'a plus à
   * être écartée pour ça.
   *
   * La beauté reste au-dessus du flou : une photo nette d'un mur ne vaut pas
   * une photo un peu molle d'un visage (T265). C'est le test voisin, dans
   * ``photoBeauty.test.ts``.
   */
  it("ne sacrifie plus une photo juste et belle à un verdict de contraste", () => {
    const photos: Photo[] = [
      { nom: "belle-et-juste", beauty: 95, relevance: 95, verdict: "reject" },
      { nom: "ordinaire", beauty: 40, relevance: 40 },
    ];
    expect(choisir(photos, 1)[0]).toBe("belle-et-juste");
  });
});

/**
 * **La note se garde, sous l'empreinte du récit** (T322, 02/12/2026).
 *
 * C'est ici que se prouve l'économie du ticket : une photo déjà jugée sous le
 * récit courant ne redescend pas du stockage, ne se réduit pas, et ne repart
 * pas au modèle. D'où le faux stockage qui **lève** dès qu'on le touche — un
 * test qui compterait les appels au juge laisserait passer une réduction
 * inutile, qui est une sortie de stockage payée pour rien.
 */
describe("la pertinence gardée", () => {
  /** Une vraie photo minuscule : la réduction passe par `sharp`, pas par un double. */
  const jpegMinuscule = async () =>
    sharp({ create: { width: 8, height: 8, channels: 3, background: { r: 10, g: 20, b: 30 } } })
      .jpeg()
      .toBuffer();

  type Gardee = { id: string; photoRelevance: number; photoRelevanceKey: string };

  function atelier(options: { gardees?: Gardee[]; jpeg?: Buffer } = {}) {
    const rangees: { id: string; score: number; cle: string }[] = [];
    const montrees: string[] = [];
    let lecturesDuStockage = 0;

    const deps = {
      prisma: {
        entry: {
          findMany: async ({ where }: { where: { id: { in: string[] }; photoRelevanceKey: string } }) =>
            (options.gardees ?? [])
              .filter(
                (gardee) =>
                  where.id.in.includes(gardee.id) && gardee.photoRelevanceKey === where.photoRelevanceKey,
              )
              .map((gardee) => ({ id: gardee.id, photoRelevance: gardee.photoRelevance })),
          update: async ({
            where,
            data,
          }: {
            where: { id: string };
            data: { photoRelevance: number; photoRelevanceKey: string };
          }) => {
            rangees.push({ id: where.id, score: data.photoRelevance, cle: data.photoRelevanceKey });
          },
        },
      },
      storage: {
        get: async () => {
          lecturesDuStockage += 1;
          if (!options.jpeg) throw new Error("le stockage ne devait pas être touché");
          return options.jpeg;
        },
      },
      logger: { info: () => {}, warn: () => {}, debug: () => {} },
      relevanceJudge: {
        score: async (_texte: string, photos: readonly { id: string }[]) => {
          montrees.push(...photos.map((photo) => photo.id));
          return photos.map((photo) => ({ id: photo.id, score: 42 }));
        },
      },
    };

    return { deps, rangees, montrees, lectures: () => lecturesDuStockage };
  }

  const page = (photos: string[]) => ({
    day_intro: { location: "Paros" },
    title: "Adieu Paros",
    // `layout_hero_top` n'en montre qu'une : deux photos débordent.
    layout_hero_top: true,
    photos,
  });

  const sources = (urls: string[]) =>
    new Map(urls.map((url) => [url, { entryId: url.replace(".jpg", ""), storageKey: `s3/${url}` }]));

  const RECIT = "Le ferry partait à 7 h.";
  const CLE = empreinteDuRecit(RECIT)!;

  /**
   * 🔴 **Le test qui porte le ticket.** Deux photos déjà jugées sous ce
   * récit-là : rien ne descend du stockage, rien ne monte au modèle, et les
   * notes gardées sortent quand même.
   */
  it("ne rejuge rien, et ne lit même pas le stockage", async () => {
    const { deps, montrees, lectures } = atelier({
      gardees: [
        { id: "a", photoRelevance: 90, photoRelevanceKey: CLE },
        { id: "b", photoRelevance: 20, photoRelevanceKey: CLE },
      ],
    });

    const notes = await noterLaPertinence(
      deps as never,
      [page(["a.jpg", "b.jpg"])],
      sources(["a.jpg", "b.jpg"]),
      [RECIT],
    );

    expect(notes.get("a.jpg")).toBe(90);
    expect(notes.get("b.jpg")).toBe(20);
    expect(montrees).toEqual([]);
    expect(lectures()).toBe(0);
  });

  /**
   * ⚠️ **Une note dont l'empreinte ne correspond plus ne se lit pas.** C'est
   * le voyageur qui a corrigé son récit : l'avis rendu sur l'ancien serait une
   * photo mal choisie que plus rien ne signale.
   */
  it("rejuge la seule photo dont le récit a changé", async () => {
    const { deps, rangees, montrees } = atelier({
      jpeg: await jpegMinuscule(),
      gardees: [
        { id: "a", photoRelevance: 90, photoRelevanceKey: CLE },
        { id: "b", photoRelevance: 20, photoRelevanceKey: "une-autre-cle" },
      ],
    });

    const notes = await noterLaPertinence(
      deps as never,
      [page(["a.jpg", "b.jpg"])],
      sources(["a.jpg", "b.jpg"]),
      [RECIT],
    );

    expect(montrees).toEqual(["b"]);
    expect(notes.get("a.jpg")).toBe(90);
    expect(notes.get("b.jpg")).toBe(42);
    // Rangée sous le récit courant, et sous lui seul.
    expect(rangees).toEqual([{ id: "b", score: 42, cle: CLE }]);
  });

  /**
   * Sans récit — un carnet dont la composition ne s'aligne pas, voir
   * ``empreintesParJour`` —, on retombe exactement sur ce que faisait le code
   * avant T322 : tout se juge, rien ne se garde. On paie, on ne ment pas.
   */
  it("juge tout et ne garde rien quand il n'y a pas de clé", async () => {
    const { deps, rangees, montrees } = atelier({
      jpeg: await jpegMinuscule(),
      gardees: [{ id: "a", photoRelevance: 90, photoRelevanceKey: CLE }],
    });

    await noterLaPertinence(deps as never, [page(["a.jpg", "b.jpg"])], sources(["a.jpg", "b.jpg"]), []);

    expect(montrees.sort()).toEqual(["a", "b"]);
    expect(rangees).toEqual([]);
  });
});

describe("l'empreinte que chaque page emploie", () => {
  const ouverture = (photos: string[]) => ({ day_intro: { location: "x" }, layout_hero_top: true, photos });
  const suite = (photos: string[]) => ({ layout_hero_top: true, photos });

  it("donne à chaque page le récit de son étape", () => {
    const pages = [ouverture(["a.jpg"]), suite(["b.jpg"]), ouverture(["c.jpg"])];
    const empreintes = empreintesParJour(pages, ["Paros", "Naxos"]);

    expect(empreintes.get(pages[0]!)).toBe(empreinteDuRecit("Paros"));
    // La page de suite appartient à la même étape que son ouverture.
    expect(empreintes.get(pages[1]!)).toBe(empreinteDuRecit("Paros"));
    expect(empreintes.get(pages[2]!)).toBe(empreinteDuRecit("Naxos"));
  });

  /**
   * ⚠️ **Le cas que la fiche demandait de vérifier** : une photo déplacée
   * d'une étape à l'autre par le metteur en page doit changer d'empreinte,
   * sinon elle garde la note d'un récit qui n'est plus le sien.
   */
  it("change d'empreinte quand la photo passe à l'étape suivante", () => {
    const avant = [ouverture(["a.jpg", "x.jpg"]), ouverture(["b.jpg"])];
    const apres = [ouverture(["a.jpg"]), ouverture(["b.jpg", "x.jpg"])];
    const recits = ["Paros", "Naxos"];

    const cleAvant = empreintesParJour(avant, recits).get(avant[0]!);
    const cleApres = empreintesParJour(apres, recits).get(apres[1]!);

    expect(cleAvant).not.toBe(cleApres);
  });

  /**
   * 🔴 **Sans alignement, aucune clé.** Deux groupes de pages pour trois
   * récits : on ne sait pas qui raconte quoi, donc on rejuge tout plutôt que
   * de garder une note sous le récit d'une autre étape.
   */
  it("ne donne aucune clé quand les étapes ne s'alignent pas", () => {
    const pages = [ouverture(["a.jpg"]), ouverture(["b.jpg"])];

    expect(empreintesParJour(pages, ["Paros", "Naxos", "Santorin"]).size).toBe(0);
  });

  it("n'en donne pas non plus à une étape muette", () => {
    const pages = [ouverture(["a.jpg"]), ouverture(["b.jpg"])];
    const empreintes = empreintesParJour(pages, ["", "Naxos"]);

    expect(empreintes.has(pages[0]!)).toBe(false);
    expect(empreintes.get(pages[1]!)).toBe(empreinteDuRecit("Naxos"));
  });
});
