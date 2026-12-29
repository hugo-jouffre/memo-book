import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiTemplateRenderer } from "./apitemplate.js";
import { renderTemplateToHtml } from "./bookPdf.js";
import { decouperCarnet, teteRepetee, type Morceau } from "./bookSlices.js";

/**
 * **Un gros carnet se compose en morceaux** (29/12/2026) : APITemplate coupe
 * un appel à 100 secondes, et un carnet de 174 pages n'y tenait plus.
 */
const jour = (n: number) => ({
  title: `Jour ${n}`,
  day_intro: { day_number: String(n), location: `Escale ${n}` },
  body_html: `<p>Récit du jour ${n}.</p>`,
  photos: [`https://exemple.test/${n}.jpg`],
  layout_hero_top: true,
});
const carnet = (pages: number, plus: Record<string, unknown> = {}) => ({
  book_title: "Grand voyage",
  cover_photo: "https://exemple.test/0.jpg",
  intro_text: "<p>Il était une fois.</p>",
  pages_libres_avant: 1,
  page_blanche_finale: true,
  back_cover: { closing_text: "Fin." },
  days: Array.from({ length: pages }, (_, i) => jour(i + 1)),
  ...plus,
});
const tailles = (morceaux: Morceau[]) => morceaux.map((m) => (m["days"] as unknown[]).length);

describe("decouperCarnet", () => {
  it("laisse tel quel un carnet qui tient en un appel", () => {
    const petit = carnet(40);
    expect(decouperCarnet(petit)).toEqual([petit]);
    expect(decouperCarnet(petit)[0]).toBe(petit);
    expect(decouperCarnet({ book_title: "Vide", days: [] })).toHaveLength(1);
    expect(decouperCarnet({ book_title: "Sans journée" })).toHaveLength(1);
  });

  it("coupe le grand carnet en morceaux voisins, sans perdre ni déplacer une page", () => {
    const grand = carnet(239);
    const morceaux = decouperCarnet(grand);
    expect(tailles(morceaux)).toEqual([40, 40, 40, 40, 40, 39]);
    expect(morceaux.flatMap((m) => m["days"])).toEqual(grand.days);
    expect(morceaux.map((m) => m.tranche)).toEqual([
      { debut: 0, tete: true, fin: false },
      { debut: 40, tete: false, fin: false },
      { debut: 80, tete: false, fin: false },
      { debut: 120, tete: false, fin: false },
      { debut: 160, tete: false, fin: false },
      { debut: 200, tete: false, fin: true },
    ]);
    expect(tailles(decouperCarnet(carnet(41)))).toEqual([21, 20]);
  });

  it("coupe aussi au poids : les cartes dépliées peuvent dépasser une requête à elles seules", () => {
    const lourd = carnet(12);
    lourd.days = lourd.days.map((d) => ({ ...d, map_svg: "x".repeat(10_000) }));
    const octetsMax = 45_000;
    const morceaux = decouperCarnet(lourd, { octetsMax });
    expect(morceaux.length).toBeGreaterThan(1);
    for (const m of morceaux) expect(Buffer.byteLength(JSON.stringify(m))).toBeLessThanOrEqual(octetsMax);
    expect(morceaux.flatMap((m) => m["days"])).toEqual(lourd.days);
  });
});

/** Les pages que le gabarit imprime vraiment, une classe par page. */
const pagesDuGabarit = (payload: Record<string, unknown>) =>
  [...renderTemplateToHtml({ payload }).matchAll(/<div class="page[ "]/g)].length;

describe("teteRepetee", () => {
  for (const plus of [{}, { sans_couvertures: true }, { intro_text: "", pages_libres_avant: 0 }]) {
    it(`laisse passer un gabarit à jour, reconnaît un gabarit plus ancien (${JSON.stringify(plus)})`, () => {
      for (const morceau of decouperCarnet(carnet(9, plus), { pagesMax: 3 })) {
        expect(teteRepetee(morceau, pagesDuGabarit(morceau))).toBe(false);
        // Un gabarit d'avant `tranche` rend le même morceau comme un carnet entier.
        const ancien = pagesDuGabarit({ ...morceau, tranche: undefined });
        expect(teteRepetee(morceau, ancien)).toBe(!morceau.tranche!.tete);
      }
    });
  }

  it("ne dit rien quand APITemplate ne donne pas le nombre de pages", () => {
    expect(teteRepetee(decouperCarnet(carnet(41))[1]!, undefined)).toBe(false);
  });
});

interface Appel {
  route: string;
  query: Record<string, string>;
  body: Record<string, unknown> | null;
}

/** Un faux APITemplate qui note ce qu'il reçoit. `repond` peut remplacer une réponse. */
function fauxApiTemplate(repond: (appel: Appel, rang: number) => object | undefined = () => undefined) {
  const appels: Appel[] = [];
  let rendus = 0;
  vi.stubGlobal("fetch", async (entree: URL, init?: { body?: string }) => {
    const url = new URL(entree);
    const appel: Appel = {
      route: url.pathname.split("/").at(-1)!,
      query: Object.fromEntries(url.searchParams),
      body: init?.body ? (JSON.parse(init.body) as Record<string, unknown>) : null,
    };
    appels.push(appel);
    if (appel.route === "create-pdf") rendus += 1;
    const force = repond(appel, rendus);
    if (force) return Response.json(force, { status: "status" in force && force.status === "error" ? 400 : 200 });
    if (appel.route === "create-pdf") {
      return Response.json({
        status: "success",
        download_url: `https://cdn.test/${rendus}.pdf`,
        transaction_ref: `tx_${rendus}`,
        total_pages: (appel.body!["days"] as unknown[]).length,
      });
    }
    if (appel.route === "merge-pdfs") {
      return Response.json({ status: "success", primary_url: "https://cdn.test/carnet.pdf", transaction_ref: "tx_carnet" });
    }
    return Response.json({ status: "success" });
  });
  return {
    appels,
    de: (route: string) => appels.filter((a) => a.route === route),
    effaces: () => appels.filter((a) => a.route === "delete-object").map((a) => a.query["transaction_ref"]),
  };
}

const composer = (pages: number) =>
  new ApiTemplateRenderer("cle", "modele").render(carnet(pages));

describe("ApiTemplateRenderer, un gros carnet", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("envoie un petit carnet en une fois, comme avant", async () => {
    const api = fauxApiTemplate();
    await expect(composer(30)).resolves.toEqual({ transactionId: "tx_1", pdfUrl: "https://cdn.test/1.pdf" });
    expect(api.appels.map((a) => a.route)).toEqual(["create-pdf"]);
    expect(api.appels[0]!.query).toEqual({ template_id: "modele" });
    expect(api.appels[0]!.body).not.toHaveProperty("tranche");
  });

  it("compose les morceaux dans l'ordre, les recolle, et n'en laisse aucun en ligne", async () => {
    const api = fauxApiTemplate();
    await expect(composer(90)).resolves.toEqual({
      transactionId: "tx_carnet",
      pdfUrl: "https://cdn.test/carnet.pdf",
    });
    expect(api.appels.map((a) => a.route)).toEqual([
      "create-pdf", "create-pdf", "create-pdf", "merge-pdfs", "delete-object", "delete-object", "delete-object",
    ]);
    for (const { query, body } of api.de("create-pdf")) {
      expect(query["expiration"]).toBe("120");
      expect(body!["render_profile"]).toBe("preview");
    }
    expect(api.de("merge-pdfs")[0]!.body).toEqual({
      urls: ["https://cdn.test/1.pdf", "https://cdn.test/2.pdf", "https://cdn.test/3.pdf"],
    });
    // Jamais le carnet recollé : c'est lui qu'on garde.
    expect(api.effaces()).toEqual(["tx_1", "tx_2", "tx_3"]);
  });

  it("s'arrête au morceau refusé, dit lequel, et efface ceux d'avant", async () => {
    const api = fauxApiTemplate((a, rang) =>
      a.route === "create-pdf" && rang === 2 ? { status: "error", message: "Internal error" } : undefined,
    );
    await expect(composer(90)).rejects.toThrow(/HTTP 400.*Internal error \(morceau 2 sur 3\)/);
    expect(api.de("create-pdf")).toHaveLength(2);
    expect(api.de("merge-pdfs")).toHaveLength(0);
    expect(api.effaces()).toEqual(["tx_1"]);
  });

  it("efface les morceaux quand l'assemblage échoue", async () => {
    const api = fauxApiTemplate((a) =>
      a.route === "merge-pdfs" ? { status: "error", message: "trop gros" } : undefined,
    );
    await expect(composer(90)).rejects.toThrow("APITemplate a refusé l'assemblage (HTTP 400) : trop gros");
    expect(api.effaces()).toEqual(["tx_1", "tx_2", "tx_3"]);
  });

  it("rend le carnet même si un morceau ne s'efface pas : son lien expire", async () => {
    fauxApiTemplate((a) => (a.route === "delete-object" ? { status: "error", message: "non" } : undefined));
    await expect(composer(90)).resolves.toMatchObject({ pdfUrl: "https://cdn.test/carnet.pdf" });
  });

  it("refuse de recoller un carnet dont le gabarit en ligne répète la couverture", async () => {
    const api = fauxApiTemplate((a, rang) =>
      a.route === "create-pdf"
        ? { status: "success", download_url: "https://cdn.test/x.pdf", transaction_ref: `tx_${rang}`, total_pages: 36 }
        : undefined,
    );
    await expect(composer(90)).rejects.toThrow(/ne connaît pas `tranche`.*morceau 2 sur 3/);
    expect(api.de("create-pdf")).toHaveLength(2);
    expect(api.effaces()).toEqual(["tx_1", "tx_2"]);
  });
});
