import { describe, expect, it } from "vitest";
import { groupIntoSteps, sortSteps, stepFields } from "./tripFacts.js";
import { EMPTY_INSIGHTS } from "./redaction.js";

/**
 * **Le découpage des souvenirs en étapes** — ce que l'accueil du voyage
 * montre en cartes, et ce que le fil compte quand MEMO dit « ton carnet
 * compte une étape de plus ».
 *
 * La règle de base est **un récit, une étape** (Hugo, 12/10/2026). Celle du
 * 28/10/2026 la nuance : un récit qui en prolonge un autre le rejoint au lieu
 * d'ouvrir une étape — « 1 message n'est pas toujours égal à 1 étape ».
 *
 * Fonction pure : ces tests ne touchent pas la base.
 */

let clock = 0;

/** Un souvenir raconté, dans l'ordre où il a été vécu. */
function story(
  id: string,
  options: {
    continues?: boolean;
    /** Le récit dont il complète l'étape (T337-D2). */
    completes?: string;
    place?: string;
    pinnedStepId?: string;
    stepId?: string;
    /** Le jour que le récit raconte, et le dernier d'une période (T308). */
    livedFrom?: string;
    livedTo?: string;
  } = {},
) {
  clock += 1;
  const at = new Date(Date.UTC(2026, 0, 1, clock));
  return {
    id,
    kind: "audio" as const,
    capturedAt: at,
    createdAt: at,
    stepId: options.stepId ?? null,
    insights: { ...EMPTY_INSIGHTS, ...(options.place ? { currentPlace: options.place } : {}) },
    cdnUrl: null,
    continuesPrevious: options.continues ?? false,
    completesEntryId: options.completes ?? null,
    pinnedStepId: options.pinnedStepId ?? null,
    capturedPlaceName: null,
    pinnedPlaceName: null,
    livedFromDay: options.livedFrom ? new Date(`${options.livedFrom}T00:00:00Z`) : null,
    livedToDay: options.livedTo ? new Date(`${options.livedTo}T00:00:00Z`) : null,
  };
}

/**
 * Une photo, prise après les récits déjà posés.
 *
 * `place` est ce que la photo sait d'elle-même (`PHAsset.location`, géocodé
 * sur le téléphone) : nul pour une photo sans position, et c'était le cas de
 * **toutes** avant le 20/11/2026.
 */
function photo(id: string, place?: string) {
  clock += 1;
  const at = new Date(Date.UTC(2026, 0, 1, clock));
  return {
    id,
    kind: "photo" as const,
    capturedAt: at,
    createdAt: at,
    stepId: null,
    insights: EMPTY_INSIGHTS,
    cdnUrl: null,
    continuesPrevious: false,
    completesEntryId: null,
    pinnedStepId: null,
    capturedPlaceName: place ?? null,
    pinnedPlaceName: null,
    // Une photo ne raconte rien : elle ne date aucune étape (T308).
    livedFromDay: null,
    livedToDay: null,
  };
}

/** Les identifiants, étape par étape. */
const shape = (groups: ReturnType<typeof groupIntoSteps>) =>
  groups.map((group) => group.entries.map((entry) => entry.id));

describe("un récit, une étape", () => {
  it("chaque récit ouvre la sienne", () => {
    expect(shape(groupIntoSteps([story("a"), story("b"), story("c")]))).toEqual([["a"], ["b"], ["c"]]);
  });

  it("la photo rejoint le dernier récit vécu avant elle", () => {
    expect(shape(groupIntoSteps([story("a"), story("b"), photo("p")]))).toEqual([["a"], ["b", "p"]]);
  });
});

describe("sauf quand un récit prolonge le précédent (28/10/2026)", () => {
  it("il le rejoint au lieu d'ouvrir une étape", () => {
    const groups = groupIntoSteps([story("matin"), story("soir", { continues: true })]);
    expect(shape(groups)).toEqual([["matin", "soir"]]);
  });

  it("trois récits qui se suivent ne font qu'une étape", () => {
    const groups = groupIntoSteps([
      story("un"),
      story("deux", { continues: true }),
      story("trois", { continues: true }),
    ]);
    expect(shape(groups)).toEqual([["un", "deux", "trois"]]);
  });

  it("et le suivant, qui ne prolonge rien, en rouvre une", () => {
    const groups = groupIntoSteps([
      story("un"),
      story("deux", { continues: true }),
      story("lendemain"),
    ]);
    expect(shape(groups)).toEqual([["un", "deux"], ["lendemain"]]);
  });

  /** Un premier récit n'a rien à prolonger : il ouvre, quoi qu'il dise. */
  it("le premier récit ouvre l'étape, même marqué comme une suite", () => {
    expect(shape(groupIntoSteps([story("seul", { continues: true })]))).toEqual([["seul"]]);
  });

  it("l'étape garde le lieu du récit qui l'a ouverte", () => {
    const groups = groupIntoSteps([
      story("un", { place: "Trastevere" }),
      story("deux", { continues: true, place: "Monti" }),
    ]);
    expect(groups[0]?.place).toBe("Trastevere");
  });

  it("une photo rejoint l'étape réunie, pas une étape à elle", () => {
    const groups = groupIntoSteps([story("un"), story("deux", { continues: true }), photo("p")]);
    expect(shape(groups)).toEqual([["un", "deux", "p"]]);
  });
});

describe("et quand un récit complète une étape ancienne (T337-D2)", () => {
  it("il la rejoint, même trois étapes plus tard", () => {
    const groups = groupIntoSteps([story("nikko"), story("kyoto"), story("osaka"), story("oubli", { completes: "nikko" })]);
    expect(shape(groups)).toEqual([["nikko", "oubli"], ["kyoto"], ["osaka"]]);
  });

  it("il suit celui qu'il complète quand celui-ci en complétait déjà un", () => {
    const groups = groupIntoSteps([
      story("nikko"),
      story("kyoto"),
      story("oubli", { completes: "nikko" }),
      story("encore", { completes: "oubli" }),
    ]);
    expect(shape(groups)).toEqual([["nikko", "oubli", "encore"], ["kyoto"]]);
  });

  /** Un récit posé sur une journée passée se lit avant celui qu'il complète. */
  it("l'ordre des dates ne compte pas", () => {
    expect(shape(groupIntoSteps([story("oubli", { completes: "nikko" }), story("nikko")]))).toEqual([["nikko", "oubli"]]);
  });

  it("si ce récit est effacé, ceux qui le complétaient restent ensemble", () => {
    const groups = groupIntoSteps([
      story("un", { completes: "efface" }),
      story("autre"),
      story("deux", { completes: "efface" }),
    ]);
    expect(shape(groups)).toEqual([["autre"], ["un", "deux"]]);
  });

  /** « Déplacer » ne déplace que le récit choisi. */
  it("si ce récit est déplacé à la main, il n'emmène pas les autres", () => {
    const groups = groupIntoSteps([
      story("ailleurs", { stepId: "e2" }),
      story("parti", { stepId: "e1", pinnedStepId: "e2" }),
      story("reste", { stepId: "e1", completes: "parti" }),
    ]);
    expect(shape(groups)).toEqual([["ailleurs", "parti"], ["reste"]]);
  });

  it("deux récits qui se désignent l'un l'autre ne bloquent rien", () => {
    expect(shape(groupIntoSteps([story("a", { completes: "b" }), story("b", { completes: "a" })]))).toEqual([["a", "b"]]);
  });

  it("une photo qui l'illustre rejoint l'étape complétée", () => {
    const groups = groupIntoSteps([story("nikko"), story("kyoto"), story("oubli", { completes: "nikko" }), photo("p")], {
      stepOf: new Map(),
      illustrates: new Map([["p", "oubli"]]),
    });
    expect(shape(groups)).toEqual([["nikko", "oubli", "p"], ["kyoto"]]);
  });
});

/**
 * **Un récit déplacé à la main** — « Déplacer dans une autre étape » (T270).
 *
 * `entries.pinnedStepId` passe devant tout le reste : la date, le lieu, et
 * « ça prolonge le précédent ». Sans ça, le découpage rendrait le récit à son
 * étape d'origine au premier recalcul, **sans rien dire** — c'est pour ça que
 * la première moitié de T270 ne déplaçait que des photos.
 */
describe("un récit déplacé à la main", () => {
  it("rejoint le groupe de l'étape où on l'a mis", () => {
    const cible = story("cible", { stepId: "etape-2" });
    const groups = groupIntoSteps([story("un"), cible, story("venu", { pinnedStepId: "etape-2" })]);

    expect(shape(groups)).toEqual([["un"], ["cible", "venu"]]);
  });

  it("n'ouvre pas son étape à lui, même s'il a été vécu ailleurs", () => {
    const cible = story("cible", { stepId: "etape-2" });
    // Le récit déplacé est le **premier** vécu : sans l'épingle, il ouvrirait
    // la première étape.
    const groups = groupIntoSteps([story("venu", { pinnedStepId: "etape-2" }), cible]);

    expect(shape(groups)).toEqual([["cible", "venu"]]);
  });

  it("ouvre l'étape visée quand plus aucun récit ne la porte", () => {
    // L'étape d'arrivée n'a que des photos : le récit qui arrive l'ouvre au
    // lieu de disparaître.
    const groups = groupIntoSteps([story("ailleurs"), story("venu", { pinnedStepId: "etape-photos" })]);

    expect(shape(groups)).toEqual([["ailleurs"], ["venu"]]);
    expect(groups[1]?.stepId).toBe("etape-photos");
  });

  it("l'épingle passe devant « ça prolonge le précédent »", () => {
    const cible = story("cible", { stepId: "etape-2" });
    const groups = groupIntoSteps([
      story("un"),
      cible,
      story("venu", { continues: true, pinnedStepId: "etape-2" }),
    ]);

    expect(shape(groups)).toEqual([["un"], ["cible", "venu"]]);
  });
});

/**
 * **Ce qu'une photo sait d'elle-même** (T280, 20/11/2026).
 *
 * Avant, une photo ne disait rien : sur un vrai carnet, 88 souvenirs sur 108
 * étaient muets, et le lieu d'une étape ne tenait qu'à **un seul** récit.
 * Elle porte maintenant l'endroit où elle a été prise, lu sur elle et géocodé
 * sur le téléphone.
 */
describe("le lieu que la photo connaît", () => {
  it("range la photo du jour d'entre-deux là où elle a été prise", () => {
    // Le cas du ticket, exactement : « Shanghai alors qu'on est à Tokyo ».
    // Étape Shanghai, puis la photo, puis étape Tokyo — la photo est à un
    // cheveu des deux, et l'ancienne règle gardait la première.
    const depart = story("shanghai", { place: "Shanghai" });
    const vol = photo("photo-du-vol", "Tokyo");
    const arrivee = story("tokyo", { place: "Tokyo" });

    expect(shape(groupIntoSteps([depart, vol, arrivee]))).toEqual([["shanghai"], ["tokyo", "photo-du-vol"]]);
  });

  it("sans rien savoir, la photo retombe sur la plus proche, comme avant", () => {
    const depart = story("shanghai", { place: "Shanghai" });
    const muette = photo("photo-muette");
    const arrivee = story("tokyo", { place: "Tokyo" });

    expect(shape(groupIntoSteps([depart, muette, arrivee]))).toEqual([["shanghai", "photo-muette"], ["tokyo"]]);
  });

  it("ne déménage pas l'excursion : une étape qui couvre le jour garde ses photos", () => {
    // Journée à Nikko, photographiée au passage depuis le train à Tokyo. La
    // date couvre, donc elle reste avec son récit : éparpiller une journée
    // vaudrait moins qu'un nom de ville exact sur une photo.
    const matin = story("nikko-matin", { place: "Nikko" });
    const soir = story("nikko-soir", { place: "Nikko", continues: true });
    const train = photo("photo-du-train", "Tokyo");

    const groupes = groupIntoSteps([matin, soir, train]);
    expect(shape(groupes)).toEqual([["nikko-matin", "nikko-soir", "photo-du-train"]]);
  });
});

describe("qui nomme une étape", () => {
  const nomme = (entries: Parameters<typeof groupIntoSteps>[0]) =>
    groupIntoSteps(entries).map((group) => stepFields(group, undefined).placeName);

  it("le récit l'emporte sur les photos, toujours", () => {
    const recit = story("nikko", { place: "Nikko" });
    const une = photo("une", "Tokyo");
    const deux = photo("deux", "Tokyo");
    const trois = photo("trois", "Tokyo");

    expect(nomme([recit, une, deux, trois])).toEqual(["Nikko"]);
  });

  it("les photos nomment l'étape qu'aucun récit ne nomme", () => {
    // Trois étapes sur vingt s'affichaient « sans lieu » sur le carnet réel.
    const muet = story("recit-sans-lieu");
    const une = photo("une", "Kanazawa");
    const deux = photo("deux", "Kanazawa");

    expect(nomme([muet, une, deux])).toEqual(["Kanazawa"]);
  });

  it("sans photo qui sache, l'étape reste sans lieu — on n'invente pas", () => {
    expect(nomme([story("muet"), photo("photo-muette")])).toEqual([null]);
  });
});

/** T350 : le numéro d'une étape est son rang ici. */
describe("l'ordre des étapes", () => {
  const le = <T extends { capturedAt: Date }>(entry: T, day: string): T => ({
    ...entry,
    capturedAt: new Date(`${day}T10:00:00Z`),
  });

  it("suit les récits : une vieille photo ne fait pas remonter son étape", () => {
    const novembre = le(story("novembre", { stepId: "a" }), "2026-12-04");
    const noel = le(story("noel", { stepId: "b" }), "2026-12-25");
    const vieille = le(photo("vieille"), "2026-11-25");
    const groupes = groupIntoSteps([vieille, novembre, noel], {
      stepOf: new Map([["vieille", "b"]]),
      illustrates: new Map(),
    });
    expect(shape(sortSteps(groupes))).toEqual([["novembre"], ["noel", "vieille"]]);
  });

  it("garde la date de ses photos à une étape sans récit", () => {
    const recit = le(story("recit", { stepId: "a" }), "2026-12-04");
    const seule = le(photo("seule"), "2026-11-25");
    const groupes = groupIntoSteps([recit, seule], {
      stepOf: new Map([["seule", "photos"]]),
      illustrates: new Map(),
    });
    expect(shape(sortSteps(groupes))).toEqual([["seule"], ["recit"]]);
  });

  /** T337-B : trois récits rattrapés le même soir, dans le désordre. */
  it("suit le jour vécu, pas celui de l'envoi", () => {
    const recits = [
      le(story("envoye-le-24"), "2026-11-24"),
      le(story("vecu-le-17", { livedFrom: "2026-11-17" }), "2026-12-04"),
      le(story("vecu-le-12", { livedFrom: "2026-11-12" }), "2026-12-05"),
    ];
    const groupes = groupIntoSteps(recits, { stepOf: new Map(), illustrates: new Map() });
    expect(shape(sortSteps(groupes))).toEqual([["vecu-le-12"], ["vecu-le-17"], ["envoye-le-24"]]);
  });

  it("range un récit sans date derrière le récit daté qui le précède, sans lui donner de date", () => {
    const a = (entry: ReturnType<typeof story>, hour: number) => ({
      ...entry,
      capturedAt: new Date(Date.UTC(2026, 11, 4, hour)),
    });
    const recits = [
      a(story("le-14", { livedFrom: "2026-11-14" }), 9),
      a(story("muet"), 10),
      a(story("le-17", { livedFrom: "2026-11-17" }), 11),
      a(story("le-3", { livedFrom: "2026-12-03" }), 12),
    ];
    const groupes = sortSteps(groupIntoSteps(recits, { stepOf: new Map(), illustrates: new Map() }));
    expect(shape(groupes)).toEqual([["le-14"], ["muet"], ["le-17"], ["le-3"]]);
    expect(stepFields(groupes[1]!, undefined).livedFromDay).toBeNull();
  });
});
