import type { Prisma } from "@prisma/client";
import type { FastifyInstance } from "fastify";
import type { AppContext } from "../context.js";
import { HttpError } from "../lib/httpError.js";
import { screenPhotoKey } from "../services/photoThumbnails.js";
import { isSimulatedCdnUrl } from "../services/webflow.js";

/**
 * **Les photos envoyées dans la conversation, en HTTP simple** (Hugo,
 * 12/10/2026 — « le chat doit mieux alimenter la photo du voyage et les
 * étapes »).
 *
 * Dans le fil, une photo se télécharge avec la session
 * (`GET /v1/entries/:id/media`). Mais la photo du voyage et la vignette d'une
 * étape se dessinent par `AsyncImage`, qui n'en envoie pas : jusqu'ici, elles
 * attendaient que la composition du carnet ait publié la photo sur le CDN
 * (`cdnUrl`), et l'accueil du voyage restait sans image. Elles se servent donc
 * ici, comme les photos de profil et de couverture : le nom est un UUID —
 * rien à deviner —, seules les photos y passent, jamais un vocal, et la mise
 * en cache est longue — une photo ne change jamais sous sa clé.
 */

/** Le préfixe de stockage des photos de la conversation (`chat.ts`). */
export const TRIP_PHOTO_PREFIX = "photo";

/**
 * **La photo qui illustre un voyage quand aucune n'a été choisie** : la plus
 * récente de ses photos **paysage**, et faute de paysage, la plus récente de
 * ses photos tout court (Hugo, 15 et 18/10/2026 — « il faut que les photos
 * envoyées dans le chat alimentent la photo qui illustre le voyage »).
 *
 * ⚠️ **Une seule règle, lue par toutes les routes** (Hugo, 28/10/2026 — « les
 * photos du chat sont parfois automatiquement ajoutées dans la photo
 * d'accueil, mais ce n'est pas toujours le cas »). Elle ne vivait que dans
 * `home.ts` : l'accueil et l'écran du voyage élisaient une photo, la
 * conversation n'en élisait aucune et montrait sa montagne. Le « parfois »
 * était là — pas dans l'élection, mais dans les routes qui ne la faisaient
 * pas. Toute route qui sérialise un voyage ou son fil charge donc ceci, et
 * passe son `publicBaseUrl` au sérialiseur.
 *
 * **Les trois tris, et pas seulement le premier** : six photos envoyées dans
 * un même message partagent leur `capturedAt` à la milliseconde, et
 * `ORDER BY capturedAt DESC LIMIT 1` laissait Postgres trancher — la
 * couverture changeait d'une requête à l'autre. `createdAt` puis `id` rendent
 * le choix stable.
 *
 * `photoIsLandscape` plutôt qu'une comparaison de deux colonnes, que Prisma ne
 * sait pas faire ; il est écrit à l'arrivée de la photo, avec ses dimensions
 * (`services/photoOrientation.ts`).
 */
export const coverPhotoOrder: Prisma.EntryOrderByWithRelationInput[] = [
  // Les paysages d'abord (`true` avant `false` et `null`), puis la plus récente.
  { photoIsLandscape: { sort: "desc", nulls: "last" } },
  { capturedAt: "desc" },
  { createdAt: "desc" },
  { id: "desc" },
];

/**
 * **L'image qu'on peut montrer à quelqu'un qui n'a pas de compte** : une
 * adresse `https` déjà publiée, et rien d'autre.
 *
 * La règle vient de la page d'un carnet partagé (`routes/sharePage.ts`, Hugo
 * 06/10/2026) : un lecteur sans compte voit la couverture et les photos
 * d'étape **publiées au CDN**, jamais une photo servie par notre seau — d'où
 * l'exclusion de `tripPhotoUrl`, qui fabrique une adresse sur notre API.
 *
 * Elle vit ici, à côté de ``displayablePhotoUrl``, parce que les deux répondent
 * à la même question pour deux lecteurs différents : celui qui est entré, et
 * celui qui passe. La galerie de la communauté lit la seconde — ses cartes
 * s'affichent sans compte (T43).
 */
export function publiclyServableImageUrl(url: string | null | undefined): string | null {
  return url && /^https:\/\//.test(url) ? url : null;
}

/**
 * À inclure dans la requête d'un voyage pour que `serializeTrip` et
 * `serializeChatThread` aient la photo élue sous la main — voir
 * ``coverPhotoOrder``. Une seule photo remonte : celle qui gagne.
 */
export const coverPhotoInclude = {
  entries: {
    where: { kind: "photo" as const, media: { isNot: null } },
    orderBy: coverPhotoOrder,
    take: 1,
    select: { media: { select: { storageKey: true, thumbStorageKey: true, cdnUrl: true } } },
  },
  /**
   * **La photo que le voyageur a élue** (T270, l'étoile lime). Elle passe
   * devant l'élection automatique ci-dessus — mais derrière
   * `memos.coverPhotoUrl`, la couverture composée dans l'atelier.
   */
  coverEntry: {
    select: { id: true, media: { select: { storageKey: true, thumbStorageKey: true, cdnUrl: true } } },
  },
} as const;

const TRIP_PHOTO_FILENAME = /^[0-9a-f-]{36}\.(jpg|jpeg|png|heic|heif|webp)$/i;

const MIME_TYPES: Readonly<Record<string, string>> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  heic: "image/heic",
  heif: "image/heif",
  webp: "image/webp",
};

/** L'adresse publique d'une photo de la conversation, ou `null` pour un autre média. */
export function tripPhotoUrl(publicBaseUrl: string, storageKey: string): string | null {
  const prefix = `${TRIP_PHOTO_PREFIX}/`;
  if (!storageKey.startsWith(prefix)) return null;
  const file = storageKey.slice(prefix.length);
  return TRIP_PHOTO_FILENAME.test(file) ? `${publicBaseUrl}/v1/trip-photos/${file}` : null;
}

/**
 * La photo à montrer pour un média : celle du CDN si elle est publiée, sinon
 * la nôtre.
 *
 * ⚠️ **Publiée ne veut pas dire servie.** Une adresse simulée écrite en base
 * avant le 11/11/2026 y est restée, et l'app la donnait telle quelle à
 * `AsyncImage` : vignette grise, sans un mot (Hugo, 14/11/2026). Une adresse
 * qui ne mène nulle part ne vaut pas mieux que pas d'adresse du tout — on
 * retombe sur la nôtre, qui sert les mêmes octets.
 */
export function displayablePhotoUrl(
  publicBaseUrl: string,
  media: { storageKey: string; thumbStorageKey?: string | null; cdnUrl: string | null } | null | undefined,
): string | null {
  if (!media) return null;
  const cdnUrl = isSimulatedCdnUrl(media.cdnUrl) ? null : media.cdnUrl;
  // **La vignette, pas l'originale** (29/11/2026). L'app dessine ces photos
  // en vignette d'étape et en photo du voyage : 900 px suffisent, et une
  // originale d'iPhone pèse 4,5 Mo — trop gros, en plus, pour le cache
  // d'`AsyncImage`, qui la retéléchargeait à chaque ouverture d'écran. Sans
  // vignette, on sert l'originale comme avant.
  return cdnUrl ?? tripPhotoUrl(publicBaseUrl, screenPhotoKey(media));
}

export function registerTripPhotoRoutes(app: FastifyInstance, context: AppContext): void {
  app.get("/v1/trip-photos/:file", async (request, reply) => {
    const { file } = request.params as { file: string };
    if (!TRIP_PHOTO_FILENAME.test(file)) throw HttpError.notFound("Photo introuvable.");

    let body: Buffer;
    try {
      body = await context.storage.get(`${TRIP_PHOTO_PREFIX}/${file}`);
    } catch {
      throw HttpError.notFound("Photo introuvable.");
    }

    const extension = file.split(".").pop()!.toLowerCase();
    return reply
      .header("Cache-Control", "public, max-age=2592000, immutable")
      .type(MIME_TYPES[extension] ?? "application/octet-stream")
      .send(body);
  });
}
