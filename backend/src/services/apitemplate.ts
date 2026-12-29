import { createHash } from "node:crypto";
import type { Env } from "../env.js";
import { preparePayload, type RenderProfile } from "./bookPdf.js";
import { decouperCarnet, teteRepetee, type Morceau } from "./bookSlices.js";
import { LocalChromiumRenderer } from "./localRenderer.js";
import { createCityStreetSource, type CityStreetSource } from "./osmCity.js";
import type { BookPayload } from "./structuring.js";

export interface RenderedBook {
  transactionId: string;
  pdfUrl: string;
}

export interface BookRenderer {
  render(payload: BookPayload): Promise<RenderedBook>;
  /**
   * Efface le PDF d'un rendu chez celui qui l'héberge — son voyage ou son
   * compte est parti. Se rejoue sans risque (`jobs/eraseTrace.ts`).
   */
  discard(transactionId: string): Promise<void>;
}

/** Où le rendu simulé fait semblant de poser ses PDF. Rien n'y est hébergé. */
export const FAKE_PDF_BASE_URL = "https://pdf.example.test/memobook/";

/** Ce qu'APITemplate répond, les champs qu'on lit. */
interface ApiTemplateAnswer {
  status?: string;
  message?: string;
  transaction_ref?: string;
  download_url?: string;
  /** Le lien de `merge-pdfs`, qui ne s'appelle pas comme celui de `create-pdf`. */
  primary_url?: string;
  total_pages?: number;
}

/**
 * Combien de minutes vit le lien d'un morceau : largement de quoi composer les
 * autres et les recoller. Le carnet recollé, lui, garde le réglage du compte,
 * comme un carnet composé en une fois.
 */
const EXPIRATION_MORCEAU_MIN = 120;

/**
 * Rendu du PDF par APITemplate.io, sur le template alimenté par
 * `MemoBook Generator/templates/travel-journal/` (voir .github/workflows/sync-apitemplate.yml).
 * Le contrat est celui de `MemoBook Generator/templates/travel-journal/gpt_image_schema.yaml`.
 */
export class ApiTemplateRenderer implements BookRenderer {
  constructor(
    private readonly apiKey: string,
    private readonly templateId: string,
    private readonly baseUrl = "https://rest-de.apitemplate.io/v2",
    private readonly profile: RenderProfile = "preview",
    private readonly streets: CityStreetSource | null = null,
  ) {}

  async render(payload: BookPayload): Promise<RenderedBook> {
    // Exactement la même préparation que le rendu local : validation des nulls
    // et dépliage des cartes de chapitre. Ce que l'aperçu montre est ce que
    // l'imprimeur recevra. Les rues des cartes de ville se demandent avant :
    // APITemplate ne reçoit que des SVG finis.
    const rues = await this.streets?.forPayload(payload);
    const prepared = preparePayload(payload, rues);

    // Un carnet qui tient en un appel part comme avant. Au-delà, APITemplate
    // n'a pas le temps de le composer : il part en morceaux, recollés ensuite.
    const morceaux = decouperCarnet(prepared);
    if (morceaux.length === 1) {
      const { transactionId, pdfUrl } = await this.createPdf(morceaux[0]!);
      return { transactionId, pdfUrl };
    }
    return this.renderSliced(morceaux);
  }

  /**
   * Compose les morceaux **l'un après l'autre** — APITemplate refuse les
   * rafales (HTTP 429) —, puis les fait recoller par `merge-pdfs`.
   *
   * Un morceau est une partie du récit de quelqu'un, hébergée à une URL : il ne
   * doit pas survivre au carnet recollé, que l'assemblage aboutisse ou non. On
   * l'efface donc toujours à la fin, et son lien expire de toute façon
   * (`EXPIRATION_MORCEAU_MIN`) si cet effacement échoue.
   */
  private async renderSliced(morceaux: Morceau[]): Promise<RenderedBook> {
    const faits: RenderedBook[] = [];
    try {
      for (const [k, morceau] of morceaux.entries()) {
        const nom = `morceau ${k + 1} sur ${morceaux.length}`;
        const fait = await this.createPdf(morceau, EXPIRATION_MORCEAU_MIN).catch((cause: unknown) => {
          const message = cause instanceof Error ? cause.message : String(cause);
          throw new Error(`${message} (${nom})`, { cause });
        });
        faits.push(fait);
        if (teteRepetee(morceau, fait.pages)) {
          throw new Error(
            `Le gabarit en ligne chez APITemplate ne connaît pas \`tranche\` : le ${nom} répète la ` +
              "couverture. Il faut le synchroniser (docs/apitemplate.md) avant de composer un gros carnet.",
          );
        }
      }

      const body = await this.post("merge-pdfs", {}, { urls: faits.map((f) => f.pdfUrl) }, "l'assemblage");
      const pdfUrl = body.primary_url ?? body.download_url;
      if (!pdfUrl) throw new Error("APITemplate a assemblé le carnet sans renvoyer de lien.");
      return { transactionId: body.transaction_ref ?? "", pdfUrl };
    } finally {
      await Promise.allSettled(
        faits.filter((f) => f.transactionId !== "").map((f) => this.discard(f.transactionId)),
      );
    }
  }

  /** `POST /v2/create-pdf` : un PDF, pour le carnet entier ou un morceau. */
  private async createPdf(
    payload: Record<string, unknown>,
    expirationMin?: number,
  ): Promise<RenderedBook & { pages: number | undefined }> {
    const body = await this.post(
      "create-pdf",
      {
        template_id: this.templateId,
        ...(expirationMin === undefined ? {} : { expiration: String(expirationMin) }),
      },
      // `render_profile` décide du fond (blanc imprimeur / crème aperçu).
      { render_profile: this.profile, ...payload },
      "le rendu",
    );
    if (!body.download_url) {
      throw new Error("APITemplate a répondu `success` sans `download_url`.");
    }
    return {
      transactionId: body.transaction_ref ?? "",
      pdfUrl: body.download_url,
      pages: body.total_pages,
    };
  }

  private async post(
    route: string,
    query: Record<string, string>,
    payload: unknown,
    quoi: string,
  ): Promise<ApiTemplateAnswer> {
    const url = new URL(`${this.baseUrl}/${route}`);
    for (const [cle, valeur] of Object.entries(query)) url.searchParams.set(cle, valeur);

    const response = await fetch(url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "X-API-KEY": this.apiKey,
      },
      body: JSON.stringify(payload),
    });

    const body = (await response.json().catch(() => null)) as ApiTemplateAnswer | null;

    if (!response.ok || body?.status !== "success") {
      throw new Error(
        `APITemplate a refusé ${quoi} (HTTP ${response.status}) : ${
          body?.message ?? "réponse illisible"
        }`,
      );
    }
    return body;
  }

  /**
   * `GET /v2/delete-object` : retire le PDF du CDN d'APITemplate et marque la
   * transaction comme supprimée (https://apitemplate.io/apiv2/, lu le
   * 23/10/2026). Sans cet appel, le PDF reste en ligne à son URL — un carnet
   * entier, photos et récit, lisible par qui la connaît.
   */
  async discard(transactionId: string): Promise<void> {
    const url = new URL(`${this.baseUrl}/delete-object`);
    url.searchParams.set("transaction_ref", transactionId);

    const response = await fetch(url, { headers: { "X-API-KEY": this.apiKey } });
    const body = (await response.json().catch(() => null)) as {
      status?: string;
      message?: string;
    } | null;

    if (!response.ok || body?.status !== "success") {
      throw new Error(
        `APITemplate a refusé la suppression de ${transactionId} (HTTP ${response.status}) : ${
          body?.message ?? "réponse illisible"
        }`,
      );
    }
  }
}

/** Rendu simulé : ne produit pas de PDF, mais valide le reste de la chaîne. */
export class FakeBookRenderer implements BookRenderer {
  async render(payload: BookPayload): Promise<RenderedBook> {
    const transactionId = createHash("sha256")
      .update(JSON.stringify(payload))
      .digest("hex")
      .slice(0, 24);

    return {
      transactionId,
      pdfUrl: `${FAKE_PDF_BASE_URL}${transactionId}.pdf`,
    };
  }

  /** Aucun PDF n'existe : rien à effacer. */
  async discard(): Promise<void> {}
}

function apiTemplateRenderer(env: Env): ApiTemplateRenderer {
  return new ApiTemplateRenderer(
    env.APITEMPLATE_API_KEY,
    env.APITEMPLATE_TEMPLATE_ID,
    env.APITEMPLATE_BASE_URL,
    env.RENDER_PROFILE,
    createCityStreetSource(env),
  );
}

/** Le moteur qu'on obtiendra, sans le construire. */
export type RendererKind = "apitemplate" | "local" | "fake";

/**
 * Lequel des trois moteurs `createBookRenderer` rendra.
 *
 * Séparé de la construction parce qu'on a besoin de **le dire** sans rien
 * monter : au démarrage du worker et dans `/health`. Le cas `auto` est le
 * piège — sans `APITEMPLATE_API_KEY`, le pipeline se déclare `live` et sort
 * pourtant un PDF simulé, sans mise en page ni photos.
 */
export function selectedRenderer(
  env: Pick<Env, "RENDERER" | "APITEMPLATE_API_KEY" | "live">,
): RendererKind {
  switch (env.RENDERER) {
    case "fake":
      return "fake";
    case "apitemplate":
      return "apitemplate";
    case "local":
      return "local";
    default:
      // `auto` : APITemplate quand le pipeline est réel et que sa clé est là,
      // sinon un rendu simulé — le reste du pipeline n'en dépend pas.
      return env.live && env.APITEMPLATE_API_KEY !== "" ? "apitemplate" : "fake";
  }
}

export function createBookRenderer(env: Env): BookRenderer {
  switch (selectedRenderer(env)) {
    case "apitemplate":
      return apiTemplateRenderer(env);
    case "local":
      return new LocalChromiumRenderer(
        env.RENDER_OUTPUT_DIR,
        env.RENDER_PUBLIC_BASE_URL || `http://localhost:${env.PORT}/v1/local-renders`,
        env.RENDER_PROFILE,
        createCityStreetSource(env),
      );
    case "fake":
      return new FakeBookRenderer();
  }
}
