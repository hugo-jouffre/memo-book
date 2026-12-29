import { describe, expect, it } from "vitest";
import { serializeTrip } from "./appSerializers.js";

/** Un compte réduit à ce que la pastille lit. */
const account = (id: string, firstName: string, avatarUrl: string | null = null) => ({
  id,
  firstName,
  lastName: null,
  email: `${id}@memobook.app`,
  avatarStorageKey: null,
  avatarUrl,
});

const member = (person: ReturnType<typeof account>, status = "active") => ({
  id: `membre-${person.id}`,
  accountId: person.id,
  displayName: null,
  invitedEmail: null,
  role: null,
  status,
  account: person,
});

const camille = account("camille", "Camille", "https://photos.test/camille.jpg");
const lea = account("lea", "Léa", "https://photos.test/lea.jpg");
const tom = account("tom", "Tom");

const memo = {
  id: "voyage",
  title: "Rome",
  ownerAccountId: camille.id,
  owner: camille,
  members: [member(lea), member(tom), member(account("max", "Max"), "removed")],
  startDate: null,
  endDate: null,
  stage: "ongoing",
} as unknown as Parameters<typeof serializeTrip>[0];

const seenBy = (viewerAccountId: string) =>
  serializeTrip(memo, { viewerAccountId }).companions.map(({ name, avatarUrl }) => [name, avatarUrl]);

describe("les visages d'un voyage (T344)", () => {
  it("montre au propriétaire ses co-voyageurs, sans lui ni les retirés", () => {
    expect(seenBy("camille")).toEqual([
      ["Léa", "https://photos.test/lea.jpg"],
      ["Tom", null],
    ]);
  });

  it("montre à un invité le propriétaire d'abord, et jamais sa propre pastille", () => {
    expect(seenBy("lea")).toEqual([
      ["Camille", "https://photos.test/camille.jpg"],
      ["Tom", null],
    ]);
  });
});
