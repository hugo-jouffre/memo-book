import sharp from "sharp";
import type { AppContext } from "../context.js";
import { BEAUTY_BATCH, BEAUTY_SIDE, type BeautyCandidate } from "./photoBeauty.js";
import { groupSteps } from "./payloadValidator.js";
import { empreinteDuRecit } from "./photoRelevanceKey.js";
import { lisiblePourLaVision } from "./photoStickers.js";
import { photosQueLaPageMontre } from "./structuring.js";

type Deps = Pick<AppContext, "prisma" | "storage" | "logger" | "relevanceJudge">;

/** Où trouver les octets d'une photo du payload, par son adresse. */
export interface PhotoSource {
  entryId: string;
  storageKey: string;
  /**
   * La vignette de l'écran, quand elle existe : c'est elle qu'on montre au
   * juge (29/11/2026), pas l'originale — voir ``lisiblePourLaVision``.
   */
  thumbStorageKey?: string | null;
}

/**
 * Le texte d'une page, tel qu'on le montre au juge : son titre, son lieu, et
 * son récit débarrassé de ses balises.
 *
 * Borné à quelques milliers de caractères par le juge lui-même — une page de
 * carnet en fait mille au plus, et un payload tordu ne doit pas faire gonfler
 * l'appel.
 */
export function texteDeLaPage(day: Record<string, unknown>): string {
  const intro = (day["day_intro"] ?? {}) as Record<string, unknown>;
  const morceaux = [day["title"], intro["location"], day["city"], day["body_html"]]
    .map((valeur) => (typeof valeur === "string" ? valeur : ""))
    .map((texte) => texte.replace(/<[^>]*>/g, " "))
    .map((texte) => texte.replace(/\s+/g, " ").trim())
    .filter((texte) => texte.length > 0);
  // Les doublons sautent : le lieu est souvent déjà dans le titre, et le
  // répéter n'apprend rien au juge.
  return [...new Set(morceaux)].join("\n");
}

/**
 * **Les étapes qui ont un choix à faire**, et elles seules.
 *
 * Une page qui montre trois photos et n'en porte que trois les montrera
 * toutes : les classer ne changerait rien, et les faire juger serait payer
 * pour rien. C'est le garde-fou qui rend la pertinence abordable.
 */
export function etapesQuiDebordent(days: readonly Record<string, unknown>[]): Record<string, unknown>[] {
  return days.filter((day) => {
    const photos = day["photos"];
    return Array.isArray(photos) && photos.length > photosQueLaPageMontre(day);
  });
}

/**
 * **Note chaque photo des étapes qui débordent, contre le texte de leur
 * page** (T265, 23/11/2026). Rend les notes par adresse de photo.
 *
 * **La note se garde** depuis T322 (02/12/2026), sous l'empreinte du récit
 * contre lequel elle a été rendue (`entries.photoRelevance`,
 * `photoRelevanceKey`). Une photo déjà jugée sous le récit courant n'est ni
 * retéléchargée, ni réduite, ni remontrée au juge : c'est ce qui fait passer la
 * pertinence de 1,69 $ à 6 ¢ par carnet.
 *
 * ⚠️ **Le juge voit toujours le texte de la page, mais la clé porte sur le
 * récit de l'étape** — voir `services/photoRelevanceKey.ts`, qui explique
 * pourquoi les deux diffèrent et pourquoi c'est juste.
 *
 * **Ne lève jamais.** Sans notes, le carnet choisit sur la beauté et la
 * netteté, comme avant ce fichier.
 */
export async function noterLaPertinence(
  deps: Deps,
  days: readonly Record<string, unknown>[],
  sources: ReadonlyMap<string, PhotoSource>,
  recits: readonly string[] = [],
): Promise<Map<string, number>> {
  const notes = new Map<string, number>();
  const aJuger = etapesQuiDebordent(days);
  if (aJuger.length === 0 || sources.size === 0) return notes;

  const empreintes = empreintesParJour(days, recits);
  // Debug : d'où viennent les réductions de cette composition, et combien de
  // jugements la base a épargnés.
  const octets = { memoire: 0, vignettes: 0, originales: 0 };
  let reutilisees = 0;
  let jugees = 0;

  try {
    for (const day of aJuger) {
      const texte = texteDeLaPage(day);
      if (!texte) continue;

      const empreinte = empreintes.get(day) ?? null;
      const urls = (day["photos"] as unknown[]).filter((url): url is string => typeof url === "string");
      const parUrl = new Map<string, PhotoSource>();
      for (const url of urls) {
        const source = sources.get(url);
        if (source) parUrl.set(url, source);
      }

      // **Ce que la base sait déjà sous ce récit-là** (T322). C'est tout le
      // ticket : une photo déjà jugée ne redescend pas du stockage, ne se
      // réduit pas, et ne repart pas au modèle.
      const gardees = await notesGardees(deps, [...parUrl.values()], empreinte);

      const vues: BeautyCandidate[] = [];
      const parId = new Map<string, string>();
      for (const [url, source] of parUrl) {
        const gardee = gardees.get(source.entryId);
        if (gardee !== undefined) {
          notes.set(url, gardee);
          reutilisees += 1;
          continue;
        }
        try {
          const jpeg = await reductionPourLeJuge(deps, source, octets);
          vues.push({ id: source.entryId, jpeg });
          parId.set(source.entryId, url);
        } catch (cause) {
          deps.logger.debug({ err: cause, url }, "Photo illisible pour la pertinence.");
        }
      }

      for (let i = 0; i < vues.length; i += BEAUTY_BATCH) {
        const rendues = await deps.relevanceJudge.score(texte, vues.slice(i, i + BEAUTY_BATCH));
        for (const note of rendues) {
          const url = parId.get(note.id);
          if (url) notes.set(url, note.score);
        }
        jugees += rendues.length;
        // **Rangé paquet par paquet**, comme la beauté depuis le 29/11 : un
        // paquet suivant qui échoue ne doit pas faire perdre ce qui vient
        // d'être payé.
        await garderLesNotes(deps, rendues, empreinte);
      }
    }
  } catch (cause) {
    deps.logger.warn({ err: cause }, "Pertinence abandonnée, le carnet garde la beauté et la netteté");
  }

  deps.logger.info(
    { ...octets, enMemoire: reductions.size, notees: notes.size, reutilisees, jugees },
    "Pertinence : source des photos montrées au juge",
  );

  return notes;
}

/**
 * **L'empreinte du récit à employer pour chaque page**, ou rien.
 *
 * Les pages se groupent en étapes par leurs `day_intro` (`groupSteps`), et le
 * n-ième groupe raconte la n-ième journée du carnet : c'est ce qui permet de
 * donner à chaque page le récit de son étape.
 *
 * 🔴 **Sans alignement, aucune clé.** Si le nombre de groupes ne correspond
 * pas au nombre de récits — un composeur qui fusionne deux étapes, un carnet
 * dont une étape n'a aucune page —, on rend une table vide : tout se fait
 * rejuger, et rien ne se garde. C'est le seul sens dans lequel se tromper est
 * acceptable : on paie, on ne ment pas. L'inverse, garder une note sous le
 * récit d'une autre étape, ferait choisir une photo contre un texte qui n'est
 * pas le sien.
 */
export function empreintesParJour(
  days: readonly Record<string, unknown>[],
  recits: readonly string[],
): Map<Record<string, unknown>, string | null> {
  const empreintes = new Map<Record<string, unknown>, string | null>();
  if (recits.length === 0) return empreintes;

  const groupes = groupSteps(days as Record<string, unknown>[]);
  if (groupes.length !== recits.length) return empreintes;

  for (const [index, groupe] of groupes.entries()) {
    const empreinte = empreinteDuRecit(recits[index] ?? "");
    if (empreinte === null) continue;
    for (const day of groupe.days) empreintes.set(day, empreinte);
  }
  return empreintes;
}

/**
 * Les notes que la base garde pour ces photos **sous cette empreinte**.
 *
 * ⚠️ **Les deux colonnes se lisent ensemble, toujours.** Une note dont
 * l'empreinte ne correspond plus est l'avis d'un juge sur un récit corrigé
 * depuis : elle ne se lit pas, elle se refait.
 *
 * Ne lève pas : une base qui bronche fait rejuger, elle ne fait pas perdre la
 * composition.
 */
async function notesGardees(
  deps: Pick<Deps, "prisma" | "logger">,
  sources: readonly PhotoSource[],
  empreinte: string | null,
): Promise<Map<string, number>> {
  const gardees = new Map<string, number>();
  if (empreinte === null || sources.length === 0) return gardees;

  try {
    const lignes = await deps.prisma.entry.findMany({
      where: {
        id: { in: sources.map((source) => source.entryId) },
        photoRelevanceKey: empreinte,
        photoRelevance: { not: null },
      },
      select: { id: true, photoRelevance: true },
    });
    for (const ligne of lignes) {
      if (ligne.photoRelevance !== null) gardees.set(ligne.id, ligne.photoRelevance);
    }
  } catch (cause) {
    deps.logger.debug({ err: cause }, "Pertinence : notes gardées illisibles, on rejuge.");
  }
  return gardees;
}

/**
 * Range les notes qu'on vient de payer, avec le récit contre lequel elles ont
 * été rendues.
 *
 * ⚠️ **Rien n'est rangé sans empreinte** : une note sans clé serait relue un
 * jour comme si elle valait pour n'importe quel récit.
 *
 * Ne lève pas : les notes sont déjà dans la composition en cours, et ne pas
 * savoir les garder coûte un rejugement, pas un carnet.
 */
async function garderLesNotes(
  deps: Pick<Deps, "prisma" | "logger">,
  notes: readonly { id: string; score: number }[],
  empreinte: string | null,
): Promise<void> {
  if (empreinte === null || notes.length === 0) return;
  try {
    for (const note of notes) {
      await deps.prisma.entry.update({
        where: { id: note.id },
        data: { photoRelevance: note.score, photoRelevanceKey: empreinte },
      });
    }
  } catch (cause) {
    deps.logger.debug({ err: cause }, "Pertinence : notes non gardées, elles se refont.");
  }
}

/**
 * **Les réductions déjà faites, gardées en mémoire du worker** (29/11/2026).
 *
 * La pertinence se refait à chaque composition — c'est voulu, le texte change.
 * Les photos, elles, ne changent jamais sous leur clé. Une réduction de 512 px
 * pèse 30 à 60 Ko : en garder quelques centaines coûte une dizaine de
 * mégaoctets de mémoire, et épargne un aller-retour au stockage par photo et
 * par recomposition.
 *
 * Un `Map` suffit comme LRU : l'ordre d'insertion est l'ordre d'usage dès
 * qu'on réinsère à chaque lecture. Perdu au redémarrage, et c'est très bien :
 * on retombe sur la vignette, pas sur une panne.
 */
const REDUCTIONS_EN_MEMOIRE = 400;
const reductions = new Map<string, Buffer>();

async function reductionPourLeJuge(
  deps: Pick<AppContext, "storage">,
  source: PhotoSource,
  octets: { memoire: number; vignettes: number; originales: number },
): Promise<Buffer> {
  const cle = source.thumbStorageKey ?? source.storageKey;

  const connue = reductions.get(cle);
  if (connue) {
    reductions.delete(cle);
    reductions.set(cle, connue);
    octets.memoire += 1;
    return connue;
  }

  const { buffer, depuisLaVignette } = await lisiblePourLaVision(deps, source);
  octets[depuisLaVignette ? "vignettes" : "originales"] += 1;

  const jpeg = await sharp(buffer)
    .rotate()
    .resize({ width: BEAUTY_SIDE, height: BEAUTY_SIDE, fit: "inside" })
    .jpeg({ quality: 70 })
    .toBuffer();

  reductions.set(cle, jpeg);
  if (reductions.size > REDUCTIONS_EN_MEMOIRE) {
    const plusAncienne = reductions.keys().next().value;
    if (plusAncienne !== undefined) reductions.delete(plusAncienne);
  }

  return jpeg;
}

/** Vide la mémoire des réductions. Pour les tests seulement. */
export function oublierLesReductions(): void {
  reductions.clear();
}
