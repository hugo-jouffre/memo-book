import { describe, expect, it } from "vitest";
import { printedDaysOf, type PrintedSource } from "./printedDays.js";
import { groupEntriesByDay, paysParJournee, type StructuringEntry } from "./structuring.js";

/**
 * **Chaque récit s'imprime à son jour** (T337-D1). Le carnet prenait le premier
 * jour de l'étape pour tout le monde, et le jour d'envoi quand elle n'en avait
 * pas.
 */
const day = (iso: string) => new Date(`${iso}T00:00:00Z`);

const story = (id: string, stepId: string | null, sentAt: string, from?: string, to?: string): PrintedSource => ({
  id,
  kind: "audio",
  stepId,
  capturedAt: new Date(sentAt),
  livedFromDay: from ? day(from) : null,
  livedToDay: to ? day(to) : null,
});

const photo = (id: string, stepId: string | null, takenAt: string): PrintedSource => ({
  id,
  kind: "photo",
  stepId,
  capturedAt: new Date(takenAt),
  livedFromDay: null,
  livedToDay: null,
});

const printed = (entries: PrintedSource[], illustrates?: Map<string, string>, timeZone = "Europe/Paris") =>
  Object.fromEntries(printedDaysOf(entries, illustrates, timeZone));

describe("la journée sous laquelle un récit s'imprime", () => {
  it("est la sienne, même dans une étape commencée plus tôt", () => {
    expect(
      printed([
        story("le-12", "e1", "2026-11-20T10:00:00Z", "2026-11-12"),
        story("le-14", "e1", "2026-11-20T11:00:00Z", "2026-11-14"),
      ]),
    ).toEqual({ "le-12": "2026-11-12", "le-14": "2026-11-14" });
  });

  it("est la première d'une période", () => {
    expect(printed([story("periode", "e1", "2026-11-20T10:00:00Z", "2026-11-12", "2026-11-15")])).toEqual({
      periode: "2026-11-12",
    });
  });

  it("lit la date corrigée à la main avant celle du modèle", () => {
    const corrige = { ...story("a", "e1", "2026-11-20T10:00:00Z", "2026-11-12"), pinnedLivedFromDay: day("2026-11-13") };
    expect(printed([corrige])).toEqual({ a: "2026-11-13" });
  });

  it("ne sépare pas un récit sans date de son étape", () => {
    expect(
      printed([
        story("avant", "e1", "2026-11-20T10:00:00Z"),
        story("date", "e1", "2026-11-21T10:00:00Z", "2026-11-12"),
        story("apres", "e1", "2026-11-22T10:00:00Z"),
      ]),
    ).toEqual({ avant: "2026-11-12", date: "2026-11-12", apres: "2026-11-12" });
  });

  /** Le même rangement que `sortSteps` : le carnet et l'app disent le même ordre. */
  it("met une étape sans date là où l'app la range", () => {
    expect(
      printed([
        story("date", "e1", "2026-11-20T10:00:00Z", "2026-11-12"),
        story("rattrape", "e2", "2026-11-20T10:05:00Z"),
        story("seul", "e3", "2026-11-25T10:00:00Z"),
      ]),
    ).toEqual({ date: "2026-11-12", rattrape: "2026-11-12", seul: "2026-11-25" });
  });

  it("garde d'un bloc une étape sans date racontée sur deux jours", () => {
    expect(
      printed([story("soir", "e1", "2026-11-20T20:00:00Z"), story("suite", "e1", "2026-11-21T09:00:00Z")]),
    ).toEqual({ soir: "2026-11-20", suite: "2026-11-20" });
  });

  /** 7 h à Tokyo, c'est encore la veille en heure universelle. */
  it("lit le jour d'envoi dans le fuseau du voyageur", () => {
    expect(printed([story("matin", null, "2026-11-19T22:00:00Z")], undefined, "Asia/Tokyo")).toEqual({
      matin: "2026-11-20",
    });
  });
});

describe("la journée sous laquelle une photo s'imprime", () => {
  const deuxJours = [
    story("le-12", "e1", "2026-11-20T10:00:00Z", "2026-11-12"),
    story("le-14", "e1", "2026-11-20T11:00:00Z", "2026-11-14"),
  ];

  /** Les réunir au récit en ferait disparaître : une journée n'en montre qu'un nombre limité. */
  it("garde le jour de sa prise dans une étape sans date, même en réponse à MEMO", () => {
    const lien = new Map([["p", "recit"]]);
    expect(
      printed([story("recit", "e1", "2026-11-20T10:00:00Z"), photo("p", "e1", "2026-11-03T10:00:00Z")], lien)["p"],
    ).toBe("2026-11-03");
  });

  it("va au récit du jour de sa prise, sinon au plus proche", () => {
    const jours = printed([
      ...deuxJours,
      photo("du-14", "e1", "2026-11-14T10:00:00Z"),
      photo("du-20", "e1", "2026-11-20T10:00:00Z"),
      photo("du-10", "e1", "2026-11-10T10:00:00Z"),
    ]);
    expect([jours["du-14"], jours["du-20"], jours["du-10"]]).toEqual(["2026-11-14", "2026-11-14", "2026-11-12"]);
  });

  it("suit d'abord le récit qu'elle illustre", () => {
    const lien = new Map([["p", "le-12"]]);
    expect(printed([...deuxJours, photo("p", "e1", "2026-11-14T10:00:00Z")], lien)["p"]).toBe("2026-11-12");
  });

  /** Déplacée à la main dans une autre étape, elle y reste. */
  it("oublie le récit illustré quand il est dans une autre étape", () => {
    const lien = new Map([["p", "ailleurs"]]);
    const jours = printed(
      [...deuxJours, story("ailleurs", "e2", "2026-11-20T12:00:00Z", "2026-11-18"), photo("p", "e1", "2026-11-14T10:00:00Z")],
      lien,
    );
    expect(jours["p"]).toBe("2026-11-14");
  });

  it("garde son propre jour dans une étape sans récit", () => {
    expect(printed([photo("p", "e9", "2026-11-14T10:00:00Z")])).toEqual({ p: "2026-11-14" });
  });
});

describe("les journées du carnet", () => {
  const entry = (over: Partial<StructuringEntry>): StructuringEntry => ({
    kind: "text",
    transcript: "On a marché.",
    editedByUser: false,
    title: null,
    funFact: null,
    funFactTitle: null,
    weatherKey: null,
    capturedAt: new Date("2026-11-20T09:30:00Z"),
    photoUrl: null,
    ...over,
  });

  it("s'ouvrent sur le pays de leur récit, une fois par journée", () => {
    const entries = [
      entry({ printedDay: "2026-11-12", kind: "photo", transcript: null, stepCountryCode: "KR", capturedAt: new Date("2026-11-01T00:00:00Z") }),
      entry({ printedDay: "2026-11-12", stepCountryCode: "JP" }),
      entry({ printedDay: "2026-11-12", stepCountryCode: "JP" }),
      entry({ printedDay: "2026-11-14" }),
    ];
    expect(groupEntriesByDay(entries)).toHaveLength(2);
    expect(paysParJournee(entries)).toEqual(["JP", null]);
  });
});
