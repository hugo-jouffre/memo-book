import { describe, expect, it, vi } from "vitest";
import type { AppContext } from "../context.js";
import { countryContains } from "./mapSvg.js";
import { sightReminderText } from "./notificationCopy.js";
import type { PlannedNotification } from "./notificationPlanner.js";
import { withSight } from "./notifications.js";
import { alreadyTold, plainWords, SightGuide, sightsOf, type Sight } from "./sightsToSee.js";
import type { PublicAssetStore } from "./storage.js";

/** T333-B : « tu as vu telle chose ? », d'après Wikivoyage, sans rien inventer. */

const fiche = (fields: Record<string, string | number>) =>
  `* {{voir\n${Object.entries(fields)
    .map(([key, value]) => `| ${key}=${value}`)
    .join(" ")}\n}}\n`;
const page = (...fiches: string[]) => `== Aller ==\nEn train.\n== Voir ==\n=== Centre ===\n${fiches.join("")}== Manger ==\n`;
const at = { latitude: 35.01, longitude: 135.75 };
const noms = (wikitext: string) => sightsOf(wikitext).map((sight) => sight.name);

describe("lire la section « Voir »", () => {
  it("reprend les noms tels quels, les plus connus d'abord", () => {
    expect(
      noms(
        page(
          fiche({ nom: "Parc du quartier", ...at }),
          fiche({ nom: "Château de Nijō", alt: "{{Lang|ja|二条城}}", ...at, wikipédia: "Château de Nijō" }),
        ),
      ),
    ).toEqual(["Château de Nijō", "Parc du quartier"]);
  });

  it("lit une fiche dont la description contient liens et modèles", () => {
    expect(
      noms(page(fiche({ nom: "Kinkaku-ji", ...at, description: "Voir [[Kyoto|la ville]], {{Prix|400|¥}} | entrée" }))),
    ).toEqual(["Kinkaku-ji"]);
  });

  it("ne prend ni ce qui est hors de la section, ni une fiche sans position", () => {
    expect(noms(`{{voir| nom=Borobudur | latitude=-7.6 | longitude=110.2}}\n${page(fiche({ nom: "Musée Sonobudoyo", latitude: "", longitude: "" }))}`)).toEqual([]);
  });

  it.each([
    ["Dôme de Genbaku", "le symbole de la bombe atomique"],
    ["Musée de l'école élémentaire", "restée debout après l'explosion, les survivants y ont écrit"],
    ["Monument de la paix des enfants", ""],
    ["Cimetière américain", ""],
    ["Gare centrale", ""],
    ["Centre de conférence international", ""],
    ["Musée du jouet", "définitivement fermé"],
  ])("écarte %s", (nom, description) => {
    expect(noms(page(fiche({ nom, ...at, description })))).toEqual([]);
  });
});

/** Un seau en mémoire, et une réponse de Wikivoyage réglable. */
function guide(reply: () => Response | Promise<Response>, now = () => new Date("2027-01-01T18:00:00Z")) {
  const files = new Map<string, Buffer>();
  const store: PublicAssetStore = {
    read: (key) => Promise.resolve(files.get(key) ?? null),
    write: (key, body) => {
      files.set(key, body);
      return Promise.resolve();
    },
  };
  const fetcher = vi.fn((_url: string, _init?: RequestInit) => Promise.resolve(reply()));
  return { files, fetcher, source: new SightGuide({ store, fetcher: fetcher as unknown as typeof fetch, now, warn: () => {} }) };
}
const answer = (content: string, over: Record<string, unknown> = {}) =>
  Response.json({
    query: { pages: [{ coordinates: [{ lat: 35.01, lon: 135.75 }], revisions: [{ slots: { main: { content } } }], ...over }] },
  });

describe("le guide d'un lieu", () => {
  const kyoto = page(fiche({ nom: "Kinkaku-ji", ...at }), fiche({ nom: "Himeji", latitude: 34.83, longitude: 134.69 }));

  it("ne garde que ce qui est à moins de dix kilomètres", async () => {
    const { source } = guide(() => answer(kyoto));
    expect((await source.around("Kyoto", "JP")).map((sight) => sight.name)).toEqual(["Kinkaku-ji"]);
  });

  it("se tait quand le pays ne correspond pas, ou n'est pas connu", async () => {
    const { source, fetcher } = guide(() => answer(kyoto));
    expect(await source.around("Kyoto", "FR")).toEqual([]);
    fetcher.mockClear();
    expect(await source.around("Kyoto", null)).toEqual([]);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("n'envoie que le nom du lieu, et ne relit pas une page gardée", async () => {
    const { source, fetcher } = guide(() => answer(kyoto));
    await source.around("Kyoto", "JP");
    await source.around("Kyoto", "JP");
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(new URL(fetcher.mock.calls[0]![0]).searchParams.get("titles")).toBe("Kyoto");
  });

  it("ne garde rien d'un lieu sans page, ni d'une page d'homonymie", async () => {
    for (const over of [{ missing: true, revisions: undefined }, { pageprops: { disambiguation: "" } }]) {
      const { source, files } = guide(() => answer(kyoto, over));
      expect(await source.around("Chez Mamie", "FR")).toEqual([]);
      expect(files.size).toBe(0);
    }
  });

  it("se tait quand Wikivoyage est en panne, et sert une vieille page s'il en a une", async () => {
    let down = false;
    let today = new Date("2027-01-01T18:00:00Z");
    const { source } = guide(() => (down ? new Response("", { status: 429 }) : answer(kyoto)), () => today);
    expect(await source.around("Kyoto", "JP")).toHaveLength(1);
    down = true;
    today = new Date("2027-12-01T18:00:00Z");
    expect(await source.around("Kyoto", "JP")).toHaveLength(1);
    expect(await source.around("Osaka", "JP")).toEqual([]);
  });

  it("reconnaît le pays d'un point", () => {
    expect(countryContains("JP", 35.01, 135.75)).toBe(true);
    expect(countryContains("IT", 41.9, 12.5)).toBe(true);
    expect(countryContains("JP", 41.9, 12.5)).toBe(false);
    expect(countryContains("??", 41.9, 12.5)).toBe(false);
  });
});

describe("ce qui est déjà raconté", () => {
  const told = (name: string, text: string) => alreadyTold({ name, ...at }, "Kyoto", new Set(plainWords(text)));

  it("se reconnaît à un seul mot propre, sans accent ni majuscule", () => {
    expect(told("Château de Nijō", "On a visité le nijo ce matin")).toBe(true);
    expect(told("Château de Nijō", "On a vu un château à Kyoto")).toBe(false);
  });

  it("et au mot commun quand le nom n'a que celui-là", () => {
    expect(told("Jardin botanique de Kyoto", "le jardin botanique")).toBe(true);
    expect(told("Musée national de Kyoto", "une journée au musée")).toBe(true);
  });
});

describe("la question", () => {
  it("nomme le lieu dans le titre, sauf si la chose le nomme déjà", () => {
    expect(sightReminderText({ place: "Kyoto", sight: "Kinkaku-ji" })).toEqual({
      title: "Tu as vu ça, à Kyoto ?",
      body: "Kinkaku-ji : si oui, raconte-le à MEMO. Sinon, dis-lui ce que tu as vu à la place.",
    });
    expect(sightReminderText({ place: "Matsumoto", sight: "Château de Matsumoto" }).title).toBe("Tu as vu ça ?");
  });

  const relance: PlannedNotification = {
    kind: "writing_reminder",
    family: "engagement",
    dedupeKey: "camille:writing_reminder:japon:2026-10-03:2",
    memoId: "japon",
    link: "memobook://trips/japon/chat",
    priority: 50,
    earliestHour: 19,
    title: "Et la suite, à Kyoto ?",
    body: "Texte habituel.",
    sightAt: { place: "Kyoto", countryCode: "JP" },
  };
  const sights: Sight[] = ["Kinkaku-ji", "Ryoan-ji", "Ginkaku-ji"].map((name) => ({ name, ...at }));
  const contexte = (over: {
    deliveries?: { dedupeKey: string; body: string }[];
    stories?: string[];
    turns?: string[];
    around?: () => Promise<Sight[]>;
  }) => {
    const around = vi.fn(over.around ?? (() => Promise.resolve(sights)));
    const context = {
      sights: { around },
      logger: { warn: () => {} },
      prisma: {
        notificationDelivery: { findMany: () => Promise.resolve(over.deliveries ?? []) },
        entry: {
          findMany: () =>
            Promise.resolve((over.stories ?? []).map((transcript) => ({ transcript, redactedText: null, editedText: null }))),
        },
        chatMessage: { findMany: () => Promise.resolve((over.turns ?? []).map((text) => ({ text }))) },
      },
    } as unknown as AppContext;
    return { context, around };
  };

  it("prend la première chose ni racontée, ni dite dans le fil, ni déjà demandée", async () => {
    const { context } = contexte({
      stories: ["Le Kinkaku était couvert de neige."],
      deliveries: [{ dedupeKey: "autre", body: "Ryoan-ji : si oui, raconte-le à MEMO." }],
    });
    expect((await withSight(context, "camille", relance)).body).toContain("Ginkaku-ji :");
    const dit = contexte({ turns: ["demain le kinkaku"] });
    expect((await withSight(dit.context, "camille", relance)).body).toContain("Ryoan-ji :");
  });

  it("garde le texte habituel quand il n'y a rien à demander ou que tout casse", async () => {
    const tout = contexte({ stories: ["Kinkaku, Ryoan, Ginkaku : tout vu."] });
    expect(await withSight(tout.context, "camille", relance)).toEqual(relance);
    const vide = contexte({ around: () => Promise.resolve([]) });
    expect(await withSight(vide.context, "camille", relance)).toEqual(relance);
    const panne = contexte({ around: () => Promise.reject(new Error("panne")) });
    expect(await withSight(panne.context, "camille", relance)).toEqual(relance);
  });

  it("ne cherche rien pour une relance déjà partie, ni pour les autres notifications", async () => {
    const partie = contexte({ deliveries: [{ dedupeKey: relance.dedupeKey, body: "" }] });
    await withSight(partie.context, "camille", relance);
    const { sightAt: _, ...autre } = relance;
    await withSight(partie.context, "camille", autre);
    expect(partie.around).not.toHaveBeenCalled();
  });
});
