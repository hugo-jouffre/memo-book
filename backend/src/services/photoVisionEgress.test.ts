import sharp from "sharp";
import { beforeEach, describe, expect, it } from "vitest";
import type { AppContext } from "../context.js";
import { noterLaPertinence, oublierLesReductions } from "./photoRelevancePass.js";
import { lisiblePourLaVision } from "./photoStickers.js";
import { InMemoryMediaStorage } from "./storage.js";
import { displayablePhotoUrl } from "../routes/tripPhotos.js";

/**
 * **La sortie du stockage** (Hugo, 29/11/2026 — 11,8 Go de « Sortie » sur un
 * quota Supabase de 5 Go).
 *
 * Ce qui se vérifie ici, c'est le nombre d'octets qu'on fait sortir du
 * stockage, pas le contenu des notes : les passes de vision lisent la
 * vignette, la pertinence ne relit pas deux fois la même photo, et l'app
 * reçoit l'adresse de la vignette.
 */

/** Un stockage en mémoire qui compte ce qu'on lui demande. */
class StockageQuiCompte extends InMemoryMediaStorage {
  readonly lectures: string[] = [];

  override async get(storageKey: string): Promise<Buffer> {
    this.lectures.push(storageKey);
    return super.get(storageKey);
  }
}

async function jpeg(cote: number): Promise<Buffer> {
  return sharp({
    create: { width: cote, height: Math.round(cote * 0.75), channels: 3, background: "#8ac" },
  })
    .jpeg()
    .toBuffer();
}

const silencieux = {
  info: () => undefined,
  warn: () => undefined,
  debug: () => undefined,
  error: () => undefined,
} as unknown as AppContext["logger"];

let stockage: StockageQuiCompte;
let originale: string;
let vignette: string;

beforeEach(async () => {
  oublierLesReductions();
  stockage = new StockageQuiCompte();
  originale = (await stockage.put("photo", "o.jpg", await jpeg(4000), "image/jpeg")).storageKey;
  vignette = (await stockage.put("photo", "v.jpg", await jpeg(900), "image/jpeg")).storageKey;
});

describe("les passes de vision lisent la vignette", () => {
  it("lit la vignette quand elle existe, et le dit", async () => {
    const lu = await lisiblePourLaVision({ storage: stockage }, {
      storageKey: originale,
      thumbStorageKey: vignette,
    });

    // Debug : ce qui a été lu, si le test casse.
    console.log("[test] lectures :", stockage.lectures);

    expect(lu.depuisLaVignette).toBe(true);
    expect(stockage.lectures).toEqual([vignette]);
  });

  it("retombe sur l'originale sans vignette, comme avant", async () => {
    const lu = await lisiblePourLaVision({ storage: stockage }, { storageKey: originale });

    expect(lu.depuisLaVignette).toBe(false);
    expect(stockage.lectures).toEqual([originale]);
  });
});

describe("la pertinence garde ses réductions en mémoire", () => {
  it("ne relit pas le stockage à la recomposition suivante", async () => {
    // `layout_hero_top` n'en montre qu'une : deux photos débordent.
    const jours = [{ layout_hero_top: true, title: "Naxos", photos: ["a", "b"] }];
    const sources = new Map([
      ["a", { entryId: "ea", storageKey: originale, thumbStorageKey: vignette }],
      ["b", { entryId: "eb", storageKey: originale, thumbStorageKey: vignette }],
    ]);
    const deps = {
      storage: stockage,
      logger: silencieux,
      relevanceJudge: {
        score: async (_texte: string, vues: { id: string }[]) =>
          vues.map((vue) => ({ id: vue.id, score: 50 })),
      },
    } as unknown as Parameters<typeof noterLaPertinence>[0];

    await noterLaPertinence(deps, jours, sources);
    const apresLaPremiere = stockage.lectures.length;
    await noterLaPertinence(deps, jours, sources);

    console.log("[test] lectures après 1re et 2e composition :", apresLaPremiere, stockage.lectures.length);

    // Les deux photos partagent la même vignette : une seule lecture en tout.
    expect(apresLaPremiere).toBe(1);
    expect(stockage.lectures.length).toBe(1);
    expect(stockage.lectures).not.toContain(originale);
  });
});

describe("l'app reçoit l'adresse de la vignette", () => {
  it("sert la vignette plutôt que l'originale", () => {
    const url = displayablePhotoUrl("https://api.test", {
      storageKey: originale,
      thumbStorageKey: vignette,
      cdnUrl: null,
    });
    expect(url).toBe(`https://api.test/v1/trip-photos/${vignette.slice("photo/".length)}`);
  });

  it("sert l'originale quand il n'y a pas de vignette", () => {
    const url = displayablePhotoUrl("https://api.test", { storageKey: originale, cdnUrl: null });
    expect(url).toBe(`https://api.test/v1/trip-photos/${originale.slice("photo/".length)}`);
  });
});
