import { describe, expect, it } from "vitest";
import { groupIntoSteps, type StepPins } from "./tripFacts.js";
import { EMPTY_INSIGHTS } from "./redaction.js";
import { serializeTripStep } from "../routes/appSerializers.js";

/**
 * **La vignette d'une étape** : à quelle étape une photo se range, et comment
 * son adresse se sert. Logique pure — le jumeau qui passe par la base est
 * `test/tripFacts.test.ts`.
 *
 * Écrit le 04/11/2026 pour trancher « les photos ne s'affichent pas dans la
 * liste des étapes » : la chaîne est saine de bout en bout, sauf le cas de la
 * date EXIF, plus bas.
 */

const BASE = "https://api.memo-book.com";
const UUID = "0b3f7c2e-9a41-4d8b-bc10-5e6f7a8b9c0d";

/** Un souvenir, daté à la minute près pour que l'ordre se lise d'un coup d'œil. */
function entry(
  id: string,
  kind: "audio" | "text" | "photo",
  minute: number,
  stepId: string | null = null,
  pinnedStepId: string | null = null,
) {
  const at = new Date(Date.UTC(2026, 9, 29, 10, minute));
  return {
    id,
    kind,
    capturedAt: at,
    createdAt: at,
    stepId,
    insights: EMPTY_INSIGHTS,
    cdnUrl: null,
    continuesPrevious: false,
    completesEntryId: null,
    pinnedStepId,
    capturedPlaceName: null,
    pinnedPlaceName: null,
    // Aucun récit situé ici : ces tests ne parlent que du rangement des
    // photos, et une étape sans jour raconté se range comme avant (T308).
    livedFromDay: null,
    livedToDay: null,
  };
}

/** Une étape telle que `GET /v1/trips/:id` la charge, avec ses souvenirs. */
function stepCarrying(entries: { id: string; kind: string; storageKey?: string }[]) {
  return {
    id: "etape-8",
    number: 8,
    memoId: "voyage",
    placeName: "Nikko",
    destinationName: null,
    destinationCountryCode: null,
    startDate: new Date(),
    endDate: new Date(),
    transport: null,
    validatedAt: null,
    photoUrl: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    entries: entries.map((one) => ({
      id: one.id,
      kind: one.kind,
      media: one.storageKey ? { storageKey: one.storageKey, cdnUrl: null } : null,
    })),
  } as never;
}

describe("à quelle étape une photo se range", () => {
  it("une photo envoyée après un récit rejoint son étape", () => {
    const groups = groupIntoSteps([entry("recit", "audio", 0), entry("photo", "photo", 5)]);
    expect(groups).toHaveLength(1);
    expect(groups[0]!.entries.map((one) => one.id)).toEqual(["recit", "photo"]);
  });

  it("une photo épinglée sur une étape choisie la rejoint", () => {
    const pins: StepPins = { stepOf: new Map([["photo", "etape-8"]]), illustrates: new Map() };
    const groups = groupIntoSteps([entry("recit", "audio", 0, "etape-8"), entry("photo", "photo", 5)], pins);
    expect(groups[0]!.entries.map((one) => one.id)).toContain("photo");
  });

  it("des photos sans aucun récit font quand même un groupe", () => {
    const groups = groupIntoSteps([entry("p1", "photo", 0), entry("p2", "photo", 1)]);
    expect(groups).toHaveLength(1);
    expect(groups[0]!.entries).toHaveLength(2);
  });

  /**
   * **La date de prise de vue commande** (Hugo, 04/11/2026). Une photo
   * choisie dans la photothèque porte sa date EXIF : elle va à l'étape qui
   * couvre ce jour-là, pas au dernier récit **enregistré** avant elle.
   *
   * C'est la règle qui a changé ce jour-là : l'ancienne comparait la date
   * EXIF d'une photo à la date d'enregistrement des récits, et la photo
   * partait systématiquement dans une étape d'avant.
   */
  /**
   * **Et quand le récit dit ce qu'il raconte, c'est ça qui compte** (T308).
   *
   * Une journée racontée deux jours plus tard n'attirait aucune de ses
   * photos : la photo porte le jour de la prise de vue, le récit le jour de
   * l'envoi, et la plus proche des étapes était celle qu'on enregistrait ce
   * jour-là. Les jours **racontés** mettent les deux sur la même échelle.
   */
  it("une photo rejoint le récit qui raconte son jour, même raconté plus tard", () => {
    const jour = (iso: string) => new Date(`${iso}T00:00:00Z`);
    const groups = groupIntoSteps([
      // Raconté le 29 octobre, mais il raconte le 26.
      { ...entry("recit-du-26", "audio", 0), livedFromDay: jour("2026-10-26") },
      // Raconté juste après, et il raconte le jour même.
      { ...entry("recit-du-29", "audio", 10), livedFromDay: jour("2026-10-29") },
      // Prise le 26 à seize heures : dans la journée du premier récit.
      { ...entry("photo-du-26", "photo", 30), capturedAt: new Date("2026-10-26T16:00:00Z") },
    ]);

    const raconte = groups.find((group) => group.entries[0]!.id === "recit-du-26")!;
    expect(raconte.entries.map((one) => one.id)).toContain("photo-du-26");
  });

  it("une photo tombe dans l'étape dont les dates couvrent son jour", () => {
    const groups = groupIntoSteps([
      // Une étape de deux jours : le second récit prolonge le premier.
      entry("recit-nikko", "audio", 0),
      { ...entry("recit-nikko-suite", "audio", 40), continuesPrevious: true },
      // Racontée plus tard, mais vécue après : elle ne couvre pas la photo.
      entry("recit-tokyo", "audio", 90),
      entry("photo-prise-a-nikko", "photo", 20),
    ]);
    const nikko = groups.find((group) => group.entries[0]!.id === "recit-nikko")!;
    expect(nikko.entries.map((one) => one.id)).toContain("photo-prise-a-nikko");
  });

  it("la plus courte des étapes qui la couvrent l'emporte — c'est la plus précise", () => {
    const groups = groupIntoSteps([
      // Une étape large, du début à la fin du séjour.
      entry("recit-sejour", "audio", 0),
      { ...entry("recit-sejour-fin", "audio", 100), continuesPrevious: true },
      // Une étape d'un jour, dedans.
      entry("recit-nikko", "audio", 48),
      { ...entry("recit-nikko-soir", "audio", 52), continuesPrevious: true },
      entry("photo", "photo", 50),
    ]);
    const nikko = groups.find((group) => group.entries[0]!.id === "recit-nikko")!;
    expect(nikko.entries.map((one) => one.id)).toContain("photo");
  });

  it("aucune étape ne couvre son jour : la plus proche la prend", () => {
    const groups = groupIntoSteps([
      entry("recit-nikko", "audio", 0),
      entry("recit-tokyo", "audio", 30),
      entry("photo", "photo", 25),
    ]);
    const tokyo = groups.find((group) => group.entries[0]!.id === "recit-tokyo")!;
    expect(tokyo.entries.map((one) => one.id)).toContain("photo");
  });

  it("une photo déjà rangée n'élargit pas les dates de son étape", () => {
    // La première photo tombe à Nikko (la plus proche). Si elle élargissait
    // l'étape jusqu'à elle, la seconde, prise juste après, la suivrait au
    // lieu d’aller à Tokyo, pourtant plus proche de son jour (10 contre 20).
    const groups = groupIntoSteps([
      entry("recit-nikko", "audio", 0),
      entry("recit-tokyo", "audio", 30),
      entry("photo-1", "photo", 14),
      entry("photo-2", "photo", 20),
    ]);
    const nikko = groups.find((group) => group.entries[0]!.id === "recit-nikko")!;
    const tokyo = groups.find((group) => group.entries[0]!.id === "recit-tokyo")!;
    expect(nikko.entries.map((one) => one.id)).toEqual(["recit-nikko", "photo-1"]);
    expect(tokyo.entries.map((one) => one.id)).toEqual(["recit-tokyo", "photo-2"]);
  });

  it("…sauf épinglée sur le récit que MEMO venait d'illustrer", () => {
    const pins: StepPins = { stepOf: new Map(), illustrates: new Map([["photo-prise-a-nikko", "recit-tokyo"]]) };
    const groups = groupIntoSteps(
      [
        entry("recit-nikko", "audio", 0),
        entry("recit-tokyo", "audio", 30),
        entry("photo-prise-a-nikko", "photo", 10),
      ],
      pins,
    );
    const tokyo = groups.find((group) => group.entries[0]!.id === "recit-tokyo")!;
    expect(tokyo.entries.map((one) => one.id)).toContain("photo-prise-a-nikko");
  });
});

describe("l'adresse de la vignette", () => {
  it("se sert sans CDN, par la route publique des photos du chat", () => {
    const step = stepCarrying([
      { id: "recit", kind: "audio" },
      { id: "photo", kind: "photo", storageKey: `photo/${UUID}.jpg` },
    ]);
    expect(serializeTripStep(step, [], BASE).photoUrl).toBe(`${BASE}/v1/trip-photos/${UUID}.jpg`);
  });

  it("une étape sans entrée photo n'a pas de vignette", () => {
    expect(serializeTripStep(stepCarrying([{ id: "recit", kind: "audio" }]), [], BASE).photoUrl).toBeNull();
  });

  it("sans racine publique, aucune vignette", () => {
    const step = stepCarrying([{ id: "photo", kind: "photo", storageKey: `photo/${UUID}.jpg` }]);
    expect(serializeTripStep(step, []).photoUrl).toBeNull();
  });
});
