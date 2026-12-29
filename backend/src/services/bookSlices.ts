import { pagesAvantEtapes } from "./payloadValidator.js";

/**
 * **Un gros carnet se compose en morceaux** (29/12/2026). APITemplate coupe un
 * appel synchrone à 100 secondes, et rend « Internal error unable to generate
 * PDF » vers 91. Un carnet de 98 pages d'étapes passait de justesse (99 s de
 * composition le 23/11/2026) ; le même, à 174 pages puis au-delà, a été refusé
 * sept fois sur sept.
 *
 * Quarante pages, c'est environ 40 s à ce rythme : moins de la moitié de la
 * limite, pour qu'un jour lent chez APITemplate ne suffise pas à la dépasser.
 */
export const PAGES_PAR_MORCEAU = 40;

/**
 * Le poids maximal d'un morceau. APITemplate annonce 4 Mo par requête sur
 * l'hôte régional ; les cartes, dépliées en SVG, sont ce qui pèse ici (les
 * photos partent en URL). La marge couvre ce que le rendu ajoute autour.
 */
export const OCTETS_PAR_MORCEAU = 3.5 * 1024 * 1024;

/** Ce que le gabarit lit pour ne rendre qu'une partie du carnet. */
export interface Tranche {
  /** Le rang, dans les `days` du carnet entier, de sa première page de journée. */
  debut: number;
  /** Porte-t-il la couverture, le colophon et l'introduction ? */
  tete: boolean;
  /** Porte-t-il la page blanche finale et la quatrième ? */
  fin: boolean;
}

export type Morceau = Record<string, unknown> & { tranche?: Tranche };

const poids = (valeur: unknown): number => Buffer.byteLength(JSON.stringify(valeur) ?? "");

/**
 * Coupe un payload **déjà préparé** (`preparePayload`) dans l'ordre des pages.
 * Chaque morceau garde tout le reste du payload — les réglages, et
 * l'introduction qui sert à compter les pages de gauche —, et `tranche` dit au
 * gabarit ce qu'il imprime. Mis bout à bout, ils font exactement les pages du
 * carnet entier (`test/trancheDuCarnet.test.ts`).
 *
 * Un carnet qui tient en une fois ressort **tel quel**, sans `tranche`.
 *
 * Les morceaux sont de tailles voisines : 41 pages font 21 + 20, pas 40 + 1.
 */
export function decouperCarnet(
  payload: Record<string, unknown>,
  { pagesMax = PAGES_PAR_MORCEAU, octetsMax = OCTETS_PAR_MORCEAU } = {},
): Morceau[] {
  const days = payload["days"];
  if (!Array.isArray(days) || days.length === 0) return [payload];
  if (days.length <= pagesMax && poids(payload) <= octetsMax) return [payload];

  const parMorceau = Math.ceil(days.length / Math.ceil(days.length / pagesMax));
  // Tout sauf les journées, plus la tranche elle-même : ce que chacun répète.
  const socle = poids({ ...payload, days: [] }) + 100;

  const bornes = [0];
  let octets = socle;
  days.forEach((day, rang) => {
    const page = poids(day) + 1;
    const debut = bornes.at(-1)!;
    // Une page trop lourde à elle seule part quand même, seule : c'est à
    // APITemplate de la refuser, avec son message.
    if (rang > debut && (rang - debut >= parMorceau || octets + page > octetsMax)) {
      bornes.push(rang);
      octets = socle;
    }
    octets += page;
  });
  if (bornes.length === 1) return [payload];

  return bornes.map((debut, k) => ({
    ...payload,
    days: days.slice(debut, bornes[k + 1] ?? days.length),
    tranche: { debut, tete: k === 0, fin: k === bornes.length - 1 },
  }));
}

/**
 * **Le gabarit en ligne a-t-il ignoré `tranche` ?** Il se pousse à part du
 * serveur (`sync-apitemplate.yml`, ou l'atelier) et peut donc être plus ancien
 * que lui. Il rendrait alors la couverture, le colophon et l'introduction dans
 * **chaque** morceau, et le carnet recollé les répéterait au milieu du récit,
 * sans la moindre erreur.
 *
 * On le lit au nombre de pages d'un morceau qui ne porte pas la tête : s'il en
 * a de trop au moins autant que la tête en compte, elle y est. Un simple
 * débordement d'une page ne suffit pas, il n'empêchait pas un carnet de sortir.
 */
export function teteRepetee(morceau: Morceau, pagesRendues: number | undefined): boolean {
  if (!morceau.tranche || morceau.tranche.tete || pagesRendues === undefined) return false;
  const couvertures = !morceau["sans_couvertures"];
  const fin = morceau.tranche.fin
    ? (morceau["page_blanche_finale"] ? 1 : 0) +
      (couvertures && morceau["back_cover"] ? 1 : 0) +
      (couvertures && morceau["cover"] ? 1 : 0)
    : 0;
  const attendues = (morceau["days"] as unknown[]).length + fin;
  const tete = pagesAvantEtapes(morceau) + (couvertures ? 1 : 0);
  return pagesRendues >= attendues + tete;
}
