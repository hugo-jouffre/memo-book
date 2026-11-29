import sharp from "sharp";
import type { AppContext } from "../context.js";
import { publicApiBaseUrl } from "./avatars.js";
import { toRenderablePhoto } from "./photoFormat.js";
import { screenPhotoKey, type ThumbnailableMedia } from "./photoThumbnails.js";
import { cutSticker, StickerCutError } from "./stickerCut.js";
import { refineCorners } from "./stickerEdges.js";
import { STICKER_BATCH, STICKER_VISION_SIDE, type StickerCandidatePhoto } from "./stickerVision.js";

/**
 * **Les stickers découpés dans les vraies photos du voyage** (Hugo,
 * 10/11/2026 — « stickers découpés depuis tes vraies photos de billets et
 * tampons »).
 *
 * Ce fichier tient la chaîne, et rien d'autre : il va chercher les photos,
 * montre les réductions à l'œil (`stickerVision.ts`), passe les ciseaux
 * (`stickerCut.ts`), range le PNG, et écrit la ligne. L'œil ne connaît pas la
 * base, les ciseaux ne connaissent pas le réseau, et le composeur ne connaît
 * que des URL.
 *
 * ### Une fois, et pas à chaque carnet
 *
 * Un carnet se recompose souvent — une étape validée, un réglage changé. Le
 * découpage, lui, ne se refait pas : la photo porte la date où on l'a
 * regardée (`entries.stickerCheckedAt`), et le sticker reste
 * (`photo_stickers`). Sans ces deux marques, chaque composition rappellerait
 * le modèle sur les mêmes paysages pour s'entendre répondre « rien à
 * découper ».
 *
 * ### Rien de tout ça n'a le droit de faire échouer un carnet
 *
 * C'est de la décoration. Une photo illisible, un modèle en panne, un
 * stockage qui refuse : on range l'échec dans le journal et la composition
 * continue — avec les stickers de la bibliothèque, comme avant.
 */

/** Le préfixe de stockage des stickers découpés. */
export const STICKER_PREFIX = "sticker";

/** Un nom de fichier de sticker : un UUID, rien à deviner. */
export const STICKER_FILENAME = /^[0-9a-f-]{36}\.png$/;

/**
 * Combien de stickers découpés au plus dans un carnet. Quatre : c'est déjà le
 * maximum de décorations par étape, et au-delà le carnet ressemblerait à un
 * album de brocante. C'est aussi ce qui borne la dépense.
 */
export const STICKERS_PER_TRIP = 4;

/**
 * Combien de photos au plus on montre au modèle à chaque composition. Un
 * voyage de deux semaines en compte deux cents ; les regarder toutes d'un coup
 * coûterait cher pour rien, et celles qu'on n'a pas vues cette fois seront
 * vues à la composition suivante — elles ne sont jamais perdues.
 */
export const STICKER_PHOTOS_EXAMINED = 20;

/** Ce que le composeur reçoit : un sticker, et où le trouver. */
export interface PhotoStickerForBook {
  /** L'identifiant du souvenir photo d'où il sort. */
  entryId: string;
  label: string;
  url: string;
  width: number;
  height: number;
}

/** L'adresse publique d'un sticker découpé. */
export function photoStickerUrl(publicBaseUrl: string, storageKey: string): string | null {
  const prefix = `${STICKER_PREFIX}/`;
  if (!storageKey.startsWith(prefix)) return null;
  const file = storageKey.slice(prefix.length);
  return STICKER_FILENAME.test(file) ? `${publicBaseUrl}/v1/trip-stickers/${file}` : null;
}

type Deps = Pick<AppContext, "prisma" | "storage" | "env" | "logger" | "stickerSpotter">;

/**
 * Les octets d'une photo, **dans un format que `sharp` sait lire**.
 *
 * ⚠️ `sharp` lit les *métadonnées* d'un HEIC mais ne le **décode pas** : ses
 * binaires précompilés n'ont pas HEVC (`libde265`). Or le HEIC est le format
 * par défaut d'un iPhone — sans cette conversion, les stickers ne marchaient
 * tout simplement pas sur la plupart des vraies photos, en silence, et chaque
 * photo était marquée « regardée, rien à découper » (trouvé le 12/11/2026 sur
 * une carte d'embarquement de Hugo, à la première vraie photo essayée).
 *
 * `toRenderablePhoto` rend un JPEG déjà décodé et laisse passer tel quel ce
 * qui est déjà lisible : la conversion ne coûte rien quand elle est inutile.
 */
export async function lisible(
  deps: Pick<AppContext, "storage">,
  storageKey: string,
): Promise<Buffer> {
  const brut = await deps.storage.get(storageKey);
  const { buffer } = await toRenderablePhoto(brut, "photo.jpg", "image/jpeg");
  return buffer;
}

/**
 * **Les octets d'une photo à montrer à un modèle de vision** : la vignette
 * de l'écran (900 px, une centaine de kilo-octets) quand elle existe,
 * l'originale sinon.
 *
 * ⚠️ **La sortie du stockage se paie** (Hugo, 29/11/2026 — 11,8 Go de
 * « Sortie » sur un quota Supabase de 5 Go). La notation de beauté, la
 * pertinence et le repérage des stickers rapatriaient chacun l'**originale**
 * d'iPhone (4,5 Mo en moyenne) pour la réduire aussitôt à 512 px. Le
 * 23/11/2026, jour de leur arrivée : 222 originales téléchargées, 976 Mo,
 * 97 % de la sortie de la journée. La vignette contient déjà plus de pixels
 * que ce que le modèle regarde : partir d'elle ne change aucune note.
 *
 * Rend aussi d'où viennent les octets, pour que la passe le journalise :
 * un compteur d'originales qui monte, c'est des vignettes qui manquent
 * (`npm run photos:vignettes` les rattrape).
 */
export async function lisiblePourLaVision(
  deps: Pick<AppContext, "storage">,
  media: ThumbnailableMedia,
): Promise<{ buffer: Buffer; depuisLaVignette: boolean }> {
  const depuisLaVignette = Boolean(media.thumbStorageKey);
  const buffer = await lisible(deps, screenPhotoKey(media));
  return { buffer, depuisLaVignette };
}

/**
 * **Découpe ce qui peut l'être dans les photos qu'on n'a pas encore
 * regardées.** Rend le nombre de stickers nouvellement découpés.
 *
 * Ne lève jamais : tout échec est journalisé et la composition continue.
 */
export async function settlePhotoStickers(deps: Deps, memoId: string): Promise<number> {
  const { prisma, logger } = deps;

  try {
    const dejaDecoupes = await prisma.photoSticker.count({ where: { memoId } });
    const place = STICKERS_PER_TRIP - dejaDecoupes;
    if (place <= 0) return 0;

    const photos = await prisma.entry.findMany({
      where: { memoId, kind: "photo", stickerCheckedAt: null, media: { isNot: null } },
      orderBy: { capturedAt: "asc" },
      take: STICKER_PHOTOS_EXAMINED,
      select: {
        id: true,
        placeLabel: true,
        media: { select: { storageKey: true, thumbStorageKey: true } },
      },
    });
    if (photos.length === 0) return 0;

    // Les réductions : c'est ce qu'on montre au modèle. Une photo illisible ne
    // part pas — mais elle est quand même marquée vue, sinon on la relirait à
    // chaque carnet pour échouer pareil.
    //
    // **Depuis la vignette** (29/11/2026) : le modèle voit 512 px, la vignette
    // en a 900. L'originale ne se télécharge plus que pour les ciseaux, plus
    // bas — quatre photos au plus par voyage, pas vingt à chaque carnet.
    const vues: StickerCandidatePhoto[] = [];
    const source = { vignettes: 0, originales: 0 };
    for (const photo of photos) {
      if (!photo.media) continue;
      try {
        const { buffer: reduite, depuisLaVignette } = await lisiblePourLaVision(deps, photo.media);
        source[depuisLaVignette ? "vignettes" : "originales"] += 1;
        const jpeg = await sharp(reduite)
          .rotate()
          .resize({ width: STICKER_VISION_SIDE, height: STICKER_VISION_SIDE, fit: "inside" })
          .jpeg({ quality: 70 })
          .toBuffer();
        vues.push({ id: photo.id, jpeg, placeLabel: photo.placeLabel });
      } catch (cause) {
        logger.debug({ err: cause, entryId: photo.id }, "Photo illisible pour un sticker.");
      }
    }

    // Debug : d'où sont partis les octets montrés au modèle. Des originales ici
    // veulent dire des vignettes manquantes, et de la sortie payée pour rien.
    logger.info({ memoId, ...source }, "Stickers : photos regardées (source des octets)");

    const reperes = [];
    for (let i = 0; i < vues.length; i += STICKER_BATCH) {
      reperes.push(...(await deps.stickerSpotter.spot(vues.slice(i, i + STICKER_BATCH))));
    }

    // **Toutes** les photos de cette passe sont marquées vues, repérées ou
    // non : c'est la marque qui dit « on a regardé », pas « on a trouvé ».
    const vuesMaintenant = new Date();
    await prisma.entry.updateMany({
      where: { id: { in: photos.map((photo) => photo.id) } },
      data: { stickerCheckedAt: vuesMaintenant },
    });

    // Le meilleur d'abord : si le voyage n'a plus la place que pour deux
    // stickers, autant que ce soient les deux plus beaux.
    const retenus = reperes.sort((a, b) => b.score - a.score).slice(0, place);
    const parEntree = new Map(photos.map((photo) => [photo.id, photo]));

    let decoupes = 0;
    for (const repere of retenus) {
      const cle = parEntree.get(repere.photoId)?.media?.storageKey;
      if (!cle) continue;
      try {
        const original = await lisible(deps, cle);
        // **Le modèle reconnaît, les pixels cadrent.** Ses coins sont une
        // indication — à la première vraie photo essayée il a rendu une boîte
        // ronde et centrée, qui laissait la table autour. Voir
        // `services/stickerEdges.ts`. Faute de mesure concluante, on garde ce
        // qu'il a dit.
        const corners = (await refineCorners(original, repere.corners)) ?? repere.corners;
        const sticker = await cutSticker(original, corners);
        // `put` tire lui-même l'UUID du fichier : `sticker/<uuid>.png`.
        const { storageKey } = await deps.storage.put(
          STICKER_PREFIX,
          "sticker.png",
          sticker.png,
          "image/png",
        );
        await prisma.photoSticker.create({
          data: {
            memoId,
            entryId: repere.photoId,
            storageKey,
            label: repere.label,
            score: repere.score,
            widthPx: sticker.width,
            heightPx: sticker.height,
          },
        });
        decoupes += 1;
        logger.info({ memoId, entryId: repere.photoId, label: repere.label }, "Sticker découpé.");
      } catch (cause) {
        // Un découpage raté ne se réessaie pas : la photo est marquée vue, et
        // les mêmes coins donneraient le même échec.
        const attendu = cause instanceof StickerCutError;
        logger[attendu ? "debug" : "warn"](
          { err: cause, memoId, entryId: repere.photoId },
          "Découpage du sticker impossible.",
        );
      }
    }
    return decoupes;
  } catch (cause) {
    logger.warn({ err: cause, memoId }, "Les stickers découpés n'ont pas pu être préparés.");
    return 0;
  }
}

/** Les stickers découpés d'un voyage, prêts pour le composeur. */
export async function photoStickersOf(deps: Deps, memoId: string): Promise<PhotoStickerForBook[]> {
  const base = publicApiBaseUrl(deps.env);
  const lignes = await deps.prisma.photoSticker.findMany({
    where: { memoId },
    orderBy: [{ score: "desc" }, { createdAt: "asc" }],
    take: STICKERS_PER_TRIP,
  });

  const stickers: PhotoStickerForBook[] = [];
  for (const ligne of lignes) {
    const url = photoStickerUrl(base, ligne.storageKey);
    if (!url) continue;
    stickers.push({
      entryId: ligne.entryId,
      label: ligne.label,
      url,
      width: ligne.widthPx,
      height: ligne.heightPx,
    });
  }
  return stickers;
}
