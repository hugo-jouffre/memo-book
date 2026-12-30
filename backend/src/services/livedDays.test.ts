import { describe, expect, it } from "vitest";
import { rangedDaysOf, toldDaysOf } from "./livedDays.js";

/** T337-B : le jour qu'un récit raconte, et la place qu'il prend quand il ne le dit pas. */

const column = (day: string) => new Date(`${day}T00:00:00Z`);

const story = (sentAt: string, livedFrom?: string, livedTo?: string) => ({
  capturedAt: new Date(sentAt),
  livedFromDay: livedFrom ? column(livedFrom) : null,
  livedToDay: livedTo ? column(livedTo) : null,
});

describe("les journées qu'un récit raconte", () => {
  it("sont celles qu'il dit, pas celle de l'envoi", () => {
    expect(toldDaysOf(story("2026-12-04T18:00:00Z", "2026-11-12"))).toEqual(["2026-11-12"]);
  });

  it("couvrent toute une période", () => {
    expect(toldDaysOf(story("2026-12-04T18:00:00Z", "2026-11-29", "2026-12-01"))).toEqual([
      "2026-11-29",
      "2026-11-30",
      "2026-12-01",
    ]);
  });

  it("retombent sur le jour de l'envoi, dans le fuseau du voyageur", () => {
    const tard = story("2026-12-04T23:30:00Z");
    expect(toldDaysOf(tard, "Europe/Paris")).toEqual(["2026-12-05"]);
    expect(toldDaysOf(tard, "America/New_York")).toEqual(["2026-12-04"]);
  });
});

describe("le jour où un récit se range", () => {
  it("sans date, il suit le récit daté envoyé juste avant lui le même jour", () => {
    const quatorze = story("2026-12-04T18:00:00Z", "2026-11-14");
    const muet = story("2026-12-04T18:05:00Z");
    const encore = story("2026-12-04T18:06:00Z");
    const dixSept = story("2026-12-04T18:10:00Z", "2026-11-17");
    const ranged = rangedDaysOf([dixSept, encore, muet, quatorze]);
    expect([quatorze, muet, encore, dixSept].map((one) => ranged.get(one))).toEqual([
      "2026-11-14",
      "2026-11-14",
      "2026-11-14",
      "2026-11-17",
    ]);
  });

  it("reste à son jour d'envoi sans récit daté avant lui, ou si celui-ci date d'un autre jour", () => {
    const premier = story("2026-12-04T08:00:00Z");
    const date = story("2026-12-04T18:00:00Z", "2026-11-14");
    const lendemain = story("2026-12-05T09:00:00Z");
    const ranged = rangedDaysOf([premier, date, lendemain]);
    expect(ranged.get(premier)).toBe("2026-12-04");
    expect(ranged.get(lendemain)).toBe("2026-12-05");
  });
});
