import { readFileSync } from "node:fs";
import { resolve } from "node:path";

/**
 * Cartes de chapitre.
 *
 * Le carnet ouvre chaque chapitre sur une carte de la région traversée, avec un
 * point par étape. Trois contraintes commandent la conception :
 *
 * 1. **N'importe quelle région du monde.** Une illustration dessinée à la main
 *    ne couvre qu'un pays ; il en faudrait deux cents. On part donc d'un jeu de
 *    contours (Natural Earth 110 m, simplifié dans `assets/maps/countries.json`,
 *    et 10 m par pays dans `assets/maps/detail/` pour les cartes cadrées sur
 *    le voyage) et on projette.
 * 2. **Les points doivent tomber juste.** Placer une pastille « à peu près là »
 *    sur une image se voit immédiatement quand on connaît le pays. La même
 *    projection sert au tracé du pays et aux points : ils ne peuvent pas
 *    diverger.
 * 3. **Aucun appel réseau au rendu.** Le moteur PDF ne reçoit que deux chaînes.
 *    La carte est donc un SVG produit ici puis inséré en `data:` dans le
 *    payload, avant l'appel au rendu.
 */

export interface MapPoint {
  label: string;
  lat: number;
  lon: number;
  /** Une étape déjà parcourue : petit point sans nom, relié par le trajet. */
  secondaire?: boolean;
  /**
   * Comment le voyageur est arrivé à ce point depuis le précédent : avion
   * (courbe en pointillés), bateau (droite en pointillés), terre (droite
   * pleine). Sans lui, une droite en pointillés.
   */
  mode?: TransportMode | null;
  /**
   * Les points de passage de la jambe qui mène à ce point, en degrés. Une
   * traversée en mer contourne les terres (`routeMaritime`, côté composeur) :
   * le trait devient une polyligne. Un vol n'en a jamais — son arc passe
   * au-dessus de tout.
   */
  via?: [number, number][] | null;
}

export interface MapRequest {
  /**
   * Codes ISO 3166-1 alpha-2. Le premier est le pays du chapitre : la vue se
   * cadre sur les points de toutes les cartes du carnet dans ce pays
   * (`expandMaps`). Sans contour détaillé, il cadre le pays entier.
   */
  regions: string[];
  points?: MapPoint[];
  widthPt?: number;
  heightPt?: number;
}

interface Country {
  name: string;
  rings: [number, number][][];
}

const DATA = resolve(import.meta.dirname, "../../../assets/maps/countries.json");

let cache: Record<string, Country> | undefined;

function countries(): Record<string, Country> {
  cache ??= JSON.parse(readFileSync(DATA, "utf8")) as Record<string, Country>;
  return cache;
}

/**
 * Ce point est-il dans ce pays, à un demi-degré près ? Chaque morceau du pays
 * se lit par sa boîte : les contours sont trop simplifiés pour dire si un port
 * est à terre, et la question est de départager deux villes du même nom. Un
 * pays inconnu rend `false`.
 */
export function countryContains(code: string, latitude: number, longitude: number): boolean {
  const margin = 0.5;
  return (countries()[code.toUpperCase()]?.rings ?? []).some((ring) => {
    const longitudes = ring.map(([lon]) => lon);
    const latitudes = ring.map(([, lat]) => lat);
    return (
      longitude >= Math.min(...longitudes) - margin &&
      longitude <= Math.max(...longitudes) + margin &&
      latitude >= Math.min(...latitudes) - margin &&
      latitude <= Math.max(...latitudes) + margin
    );
  });
}

export function knownRegions(): string[] {
  return Object.keys(countries()).sort();
}

// ---------------------------------------------------------------------------
// Projection
// ---------------------------------------------------------------------------

/**
 * Mercator sphérique. C'est la projection que tout le monde a en tête quand il
 * regarde une carte, et elle reste honnête à l'échelle d'un pays. Elle diverge
 * près des pôles : au-delà de 84° de latitude on borne, faute de quoi la
 * projection part à l'infini et le tracé disparaît.
 */
const MAX_LAT = 84;

/**
 * Les deux axes doivent être dans la même unité, sinon le pays est aplati : la
 * longitude passe donc en radians, comme l'ordonnée.
 */
function mercatorX(lon: number): number {
  return (lon * Math.PI) / 180;
}

function mercatorY(lat: number): number {
  const clamped = Math.max(-MAX_LAT, Math.min(MAX_LAT, lat));
  const rad = (clamped * Math.PI) / 180;
  return Math.log(Math.tan(Math.PI / 4 + rad / 2));
}

interface Frame {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  scale: number;
  width: number;
  height: number;
  padding: number;
}

function buildFrame(rings: [number, number][][], width: number, height: number): Frame {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;

  for (const ring of rings) {
    for (const [lon, lat] of ring) {
      const x = mercatorX(lon);
      const y = mercatorY(lat);
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }

  const padding = 10;
  const usableW = width - padding * 2;
  const usableH = height - padding * 2;
  // Une seule échelle pour les deux axes : sinon le pays est étiré, et un pays
  // étiré se reconnaît au premier coup d'œil.
  const scale = Math.min(usableW / (maxX - minX || 1), usableH / (maxY - minY || 1));

  return { minX, maxX, minY, maxY, scale, width, height, padding };
}

function project(frame: Frame, lon: number, lat: number): [number, number] {
  const spanX = (frame.maxX - frame.minX) * frame.scale;
  const spanY = (frame.maxY - frame.minY) * frame.scale;
  const offsetX = (frame.width - spanX) / 2;
  const offsetY = (frame.height - spanY) / 2;

  const x = offsetX + (mercatorX(lon) - frame.minX) * frame.scale;
  // L'axe SVG descend, la latitude monte : on inverse.
  const y = offsetY + (frame.maxY - mercatorY(lat)) * frame.scale;
  return [Math.round(x * 10) / 10, Math.round(y * 10) / 10];
}

// ---------------------------------------------------------------------------
// Rendu
// ---------------------------------------------------------------------------

const OUTLINE = "#19532b"; // Forest Green, palette MemoBook
const FILL = "rgba(25, 83, 43, 0.05)"; // à peine posé, pour donner du corps
/** Le trait d'un pays voisin : présent pour situer, jamais au premier plan. */
const OPACITE_VOISIN = 0.4;
/** Le trait d'une limite de région : le plus discret de la carte. */
const OPACITE_REGION = 0.22;
/**
 * Un trait de région se simplifie bien plus fort que la côte (0,45 pt) :
 * il porte la structure du pays, et il est seul à peser douze fois dans
 * un carnet — le payload est plafonné à 0,9 Mo.
 */
const SIMPLIFICATION_REGION = 2;
const PIN = "#f86015"; // Carrot
/** Un halo couleur papier sous les noms : le trajet pointillé passe dessous sans les barrer. */
const HALO = 'stroke="#fbf8f4" stroke-width="2.2" stroke-opacity="0.9" stroke-linejoin="round" paint-order="stroke"';

/**
 * Adoucit le contour.
 *
 * Natural Earth est une polyligne : tracée telle quelle, elle donne des côtes
 * en dents de scie qui trahissent la donnée brute. On la relit en courbes de
 * Bézier (Catmull-Rom converti), ce qui rend le trait rond, proche d'un
 * contour tracé à la main — et ne déplace aucun sommet : les points d'origine
 * restent sur la courbe, donc les épingles restent justes.
 */
const TENSION = 0.22;

function smoothPath(points: [number, number][]): string {
  const n = points.length;
  const at = (i: number): [number, number] => points[((i % n) + n) % n]!;
  const round = (v: number): number => Math.round(v * 10) / 10;

  const start = at(0);
  let d = `M${start[0]} ${start[1]}`;

  for (let i = 0; i < n; i += 1) {
    const p0 = at(i - 1);
    const p1 = at(i);
    const p2 = at(i + 1);
    const p3 = at(i + 2);

    const c1x = p1[0] + (p2[0] - p0[0]) * TENSION;
    const c1y = p1[1] + (p2[1] - p0[1]) * TENSION;
    const c2x = p2[0] - (p3[0] - p1[0]) * TENSION;
    const c2y = p2[1] - (p3[1] - p1[1]) * TENSION;

    d += ` C${round(c1x)} ${round(c1y)} ${round(c2x)} ${round(c2y)} ${round(p2[0])} ${round(p2[1])}`;
  }
  return `${d}Z`;
}

/** Le moyen de transport qui mène à un point : il décide du trait du trajet. */
export type TransportMode =
  | "avion"
  | "bateau"
  | "train"
  | "voiture"
  | "bus"
  | "velo"
  | "pied"
  | "metro"
  | "terre";

/**
 * Les tirets du trait, par moyen de transport. Pas d'entrée = trait plein :
 * la voiture, le car et le métro suivent une route qu'on ne sait pas encore
 * tracer, et un trait plein ment moins qu'un pointillé inventé. Doit rester
 * en phase avec `TIRETS_DU_MODE` de `MemoBook Generator/public/carte.js`.
 */
const TIRETS_DU_MODE: Partial<Record<TransportMode, string>> = {
  avion: "1.4 1.8",
  bateau: "2 2",
  train: "3.2 1.2",
  velo: "1.6 1.4",
  pied: "0.6 1.2",
};

interface Segment {
  mode: TransportMode | null;
  /** La jambe du trajet : une traversée contournant les terres en compte plusieurs. */
  jambe: number;
  a: [number, number];
  b: [number, number];
  c: [number, number] | null;
}

/**
 * Les segments du trajet, chacun dessiné selon le moyen de transport qui mène
 * à son point d'arrivée (`mode`) : avion, une courbe en pointillés bombée vers
 * le haut ; bateau, une ligne droite en pointillés ; terre, une ligne droite
 * pleine ; inconnu, une ligne droite en pointillés (`defaut` le remplace —
 * terre sur une carte de ville). Recopie de `segmentsDuTrajet` (`carte.js`).
 */
function segmentsDuTrajet(
  points: { x: number; y: number; mode?: TransportMode | null; via?: [number, number][] }[],
  defaut: TransportMode | null = null,
): Segment[] {
  const r = (v: number): number => Math.round(v * 10) / 10;
  const segments: Segment[] = [];
  for (let i = 1; i < points.length; i += 1) {
    const a: [number, number] = [points[i - 1]!.x, points[i - 1]!.y];
    const b: [number, number] = [points[i]!.x, points[i]!.y];
    const mode = points[i]!.mode || defaut;
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (l < 0.5) continue;
    let c: [number, number] | null = null;
    if (mode === "avion") {
      let nx = -(b[1] - a[1]) / l;
      let ny = (b[0] - a[0]) / l;
      if (ny > 0 || (ny === 0 && nx > 0)) {
        nx = -nx;
        ny = -ny;
      }
      c = [r((a[0] + b[0]) / 2 + nx * l * 0.22), r((a[1] + b[1]) / 2 + ny * l * 0.22)];
    }
    // Une jambe en mer porte ses points de passage : elle se dessine en
    // polyligne, pas en un trait. L'arc d'un vol n'en a jamais.
    const via = points[i]!.via ?? [];
    if (via.length) {
      const suite: [number, number][] = [a, ...via.map((q: [number, number]) => [r(q[0]), r(q[1])] as [number, number]), b];
      for (let k = 1; k < suite.length; k += 1) segments.push({ mode, jambe: i, a: suite[k - 1]!, b: suite[k]!, c: null });
      continue;
    }
    segments.push({ mode, jambe: i, a, b, c });
  }
  return segments;
}

/**
 * Le dessin du moyen de transport, posé au milieu d'une jambe du trajet :
 * « le bateau doit avoir le petit bateau à mi-chemin » (Hugo, 07/12/2026).
 * Chaque glyphe tient dans une boîte de 16 × 16 et se remplit d'une seule
 * couleur — à 10 pt sur la page, un trait fin disparaîtrait. Le disque de
 * papier dessous masque le pointillé, qui sinon barrerait le dessin.
 *
 * Pas de glyphe pour la marche, le car ni le métro : à cette taille ils ne
 * se distinguent pas, et leur trait les dit déjà.
 */
const GLYPHE_DU_MODE: Record<string, string> = {
  bateau: "M2.4 9.6h11.2l-1.8 3.4a1.4 1.4 0 0 1-1.2.7H5.4a1.4 1.4 0 0 1-1.2-.7Z M8.6 2.2l4 6.2H8.6Z M7.4 4.6v3.8H4.2Z",
  avion: "M8 1.6c.8 0 1.2.9 1.2 2.1v2.1l5.2 3v1.6l-5.2-1.5v3l1.7 1.3v1.2L8 13.4l-2.9.9v-1.2l1.7-1.3v-3L1.6 10.3V8.7l5.2-3V3.7c0-1.2.4-2.1 1.2-2.1Z",
  train: "M4.6 2.4h6.8a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H4.6a2 2 0 0 1-2-2v-6a2 2 0 0 1 2-2Z M4.4 4.6h7.2v3.1H4.4Z M4.9 13.6l-1.4 1.8h2.2l1-1.8Z M11.1 13.6l1.4 1.8h-2.2l-1-1.8Z",
  voiture: "M3 9.1l1.3-3.3A2 2 0 0 1 6.2 4.5h3.6a2 2 0 0 1 1.9 1.3L13 9.1h.4a1 1 0 0 1 1 1v1.6a1 1 0 0 1-1 1h-.6v.6a1 1 0 0 1-1 1h-.6a1 1 0 0 1-1-1v-.6H5.8v.6a1 1 0 0 1-1 1h-.6a1 1 0 0 1-1-1v-.6H2.6a1 1 0 0 1-1-1v-1.6a1 1 0 0 1 1-1Z",
  velo: "M4.3 8.2a3.2 3.2 0 1 0 0 6.4 3.2 3.2 0 0 0 0-6.4Zm0 1.5a1.7 1.7 0 1 1 0 3.4 1.7 1.7 0 0 1 0-3.4Zm7.4-1.5a3.2 3.2 0 1 0 0 6.4 3.2 3.2 0 0 0 0-6.4Zm0 1.5a1.7 1.7 0 1 1 0 3.4 1.7 1.7 0 0 1 0-3.4Z M4 10.8l3.1-4.3h4.6l-.6 1.3H8.2l2.2 3.4-1.1.7-2.4-3.7-1.7 2.4Z M8.6 6.4l-.6-1.8H6.3V3.3h2.6l1 3.1Z",
};
/** Le diamètre du disque, en points, et la jambe la plus courte qui en porte un. */
const TAILLE_ICONE = 10;
const JAMBE_MIN_ICONE = 26;


/** Le point d'une courbe quadratique, et sa longueur, par échantillonnage. */
const pointQuad = (a: [number, number], c: [number, number], b: [number, number], t: number): [number, number] => {
  const u = 1 - t;
  return [u * u * a[0] + 2 * u * t * c[0] + t * t * b[0], u * u * a[1] + 2 * u * t * c[1] + t * t * b[1]];
};
const longueurDuSegment = ({ a, b, c }: Segment): number => {
  if (!c) return Math.hypot(b[0] - a[0], b[1] - a[1]);
  let l = 0;
  let p = a;
  for (let k = 1; k <= 8; k += 1) {
    const q = pointQuad(a, c, b, k / 8);
    l += Math.hypot(q[0] - p[0], q[1] - p[1]);
    p = q;
  }
  return l;
};

/**
 * Les dessins de moyen de transport, un par jambe, posés à mi-chemin —
 * à mi-**longueur**, pas au milieu des extrémités : une traversée qui
 * contourne l'Ibérie n'a pas son milieu sur la corde.
 */
function iconesDuTrajet(segments: Segment[], couleur: string, papier: string): string {
  const parJambe = new Map<number, Segment[]>();
  for (const s of segments) {
    if (!parJambe.has(s.jambe)) parJambe.set(s.jambe, []);
    parJambe.get(s.jambe)!.push(s);
  }
  let svg = "";
  for (const suite of parJambe.values()) {
    const dessin = GLYPHE_DU_MODE[suite[0]!.mode ?? ""];
    if (!dessin) continue;
    const longueurs = suite.map(longueurDuSegment);
    const total = longueurs.reduce((x, y) => x + y, 0);
    if (total < JAMBE_MIN_ICONE) continue;
    let reste = total / 2;
    for (let k = 0; k < suite.length; k += 1) {
      if (reste > longueurs[k]! && k < suite.length - 1) {
        reste -= longueurs[k]!;
        continue;
      }
      const t = longueurs[k] ? Math.min(1, reste / longueurs[k]!) : 0;
      const { a, b, c } = suite[k]!;
      const p: [number, number] = c ? pointQuad(a, c, b, t) : [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      const x = Math.round(p[0] * 10) / 10;
      const y = Math.round(p[1] * 10) / 10;
      const e = TAILLE_ICONE / 16;
      svg +=
        `<circle cx="${x}" cy="${y}" r="${(TAILLE_ICONE * 0.62).toFixed(2)}" fill="${papier}" ` +
        `stroke="${couleur}" stroke-width="0.7"/>` +
        `<g transform="translate(${(x - TAILLE_ICONE / 2).toFixed(2)} ${(y - TAILLE_ICONE / 2).toFixed(2)}) ` +
        `scale(${e.toFixed(4)})"><path d="${dessin}" fill="${couleur}" fill-rule="evenodd"/></g>`;
      break;
    }
  }
  return svg;
}

/** Le trajet en SVG : un `<path>` par segment, au style de son moyen de transport. */
function trajetSvg(segments: Segment[], couleur: string, epaisseur = 0.9): string {
  // **Une jambe, un chemin.** Un `<path>` par sous-segment faisait
  // redémarrer le pointillé à chaque point de passage : le long d'une côte,
  // où les segments sont courts, le trait redevenait plein.
  const parJambe = new Map<number, Segment[]>();
  for (const s of segments) {
    if (!parJambe.has(s.jambe)) parJambe.set(s.jambe, []);
    parJambe.get(s.jambe)!.push(s);
  }
  return [...parJambe.values()]
    .map((suite) => {
      const { mode, a, c } = suite[0]!;
      const d = c
        ? `M${a[0]} ${a[1]}Q${c[0]} ${c[1]} ${suite[0]!.b[0]} ${suite[0]!.b[1]}`
        : `M${a[0]} ${a[1]}` + suite.map((s) => `L${s.b[0]} ${s.b[1]}`).join("");
      const tirets = mode ? TIRETS_DU_MODE[mode] : undefined;
      const pointilles = tirets ? ` stroke-dasharray="${tirets}"` : "";
      return `<path d="${d}" fill="none" stroke="${couleur}" stroke-width="${epaisseur}"${pointilles} stroke-linecap="round" stroke-linejoin="round"/>`;
    })
    .join("");
}

const escapeXml = (value: string): string =>
  value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

export class UnknownRegionError extends Error {
  constructor(code: string) {
    super(
      `Région « ${code} » inconnue. Utilise un code ISO 3166-1 alpha-2 ` +
        `(FR, PH, CO…) présent dans assets/maps/countries.json.`,
    );
    this.name = "UnknownRegionError";
  }
}

/** Produit le SVG de la carte, prêt à être inséré en data URI. */
export function renderMapSvg(request: MapRequest): string {
  const { regions, points = [], widthPt = 200, heightPt = 260 } = request;

  if (regions.length === 0) throw new Error("Une carte demande au moins une région.");

  const all = countries();
  const shapes: { code: string; rings: [number, number][][] }[] = [];

  for (const code of regions) {
    const country = all[code.toUpperCase()];
    if (!country) throw new UnknownRegionError(code);
    shapes.push({ code, rings: country.rings });
  }

  // Le cadrage suit la première région : c'est elle le sujet du chapitre, les
  // suivantes ne sont là que pour le contexte.
  const first = shapes[0];
  if (!first) throw new Error("Une carte demande au moins une région.");
  const frame = buildFrame(first.rings, widthPt, heightPt);

  const paths = shapes
    .map(({ rings }) =>
      rings
        .map((ring) => {
          const points = ring.map(([lon, lat]) => project(frame, lon, lat));
          // Une île réduite à trois points après simplification ne se lisse pas.
          if (points.length < 4) return "";
          return (
            `<path d="${smoothPath(points)}" fill="${FILL}" stroke="${OUTLINE}" ` +
            `stroke-width="1.1" stroke-linejoin="round" stroke-linecap="round" ` +
            `stroke-dasharray="3.2 2.6"/>`
          );
        })
        .join(""),
    )
    .join("");

  const pins = points
    .map((point) => {
      const [x, y] = project(frame, point.lon, point.lat);
      // Goutte inversée : le sommet touche la coordonnée exacte, comme une
      // épingle plantée. Un cercle centré décalerait le point de son rayon.
      const pin =
        `<path d="M${x} ${y} c-3.4 -4.6 -5.2 -6.8 -5.2 -9.4 a5.2 5.2 0 1 1 10.4 0 ` +
        `c0 2.6 -1.8 4.8 -5.2 9.4Z" fill="${PIN}"/>` +
        `<circle cx="${x}" cy="${y - 9.4}" r="1.9" fill="#fff"/>`;
      const label =
        `<text x="${x}" y="${y + 9}" text-anchor="middle" fill="${PIN}" ` +
        `font-family="Playfair Display, serif" font-weight="900" font-size="7.5">` +
        `${escapeXml(point.label)}</text>`;
      return pin + label;
    })
    .join("");

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${widthPt} ${heightPt}" ` +
    `width="${widthPt}" height="${heightPt}">${paths}${pins}</svg>`
  );
}

const enDataUri = (svg: string): string =>
  `data:image/svg+xml;base64,${Buffer.from(svg, "utf8").toString("base64")}`;

/** Le SVG encodé en data URI, tel qu'il part dans le payload. */
export function renderMapDataUri(request: MapRequest): string {
  return enDataUri(renderMapSvg(request));
}

// ---------------------------------------------------------------------------
// Carte cadrée sur le voyage
// ---------------------------------------------------------------------------

/**
 * Cadrer sur le pays entier ne marche pas pour un voyage qui n'en parcourt
 * qu'un coin : un voyage aux Cyclades donnait le continent grec et la Crète,
 * avec les épingles en pleine mer — 110 m n'a même pas les Cyclades. La carte
 * se cadre donc sur la zone que le voyage parcourt (`voyageFrame`), et se
 * dessine avec les contours de Natural Earth 10 m (`assets/maps/detail/`, un
 * fichier par pays, `scripts/build-map-detail.ts`).
 *
 * **Recopie de `MemoBook Generator/public/carte.js`** (`renderCarteCadree`) et
 * de `mise-en-page.js` (`cadreDuVoyage`) : l'atelier dessine ses cartes
 * lui-même. `test/carteAtelier.test.ts` garde les deux identiques.
 */

/** `[ouest, sud, est, nord]`, en degrés. */
export type Cadre = [number, number, number, number];

interface DetailCountry {
  name: string;
  bbox: Cadre;
  rings: [number, number][][];
}

const DETAIL = resolve(import.meta.dirname, "../../../assets/maps/detail");
let detailIndexCache: Record<string, { name: string; bbox: Cadre }> | null | undefined;
const detailCache = new Map<string, DetailCountry>();

function detailIndex(): Record<string, { name: string; bbox: Cadre }> | null {
  if (detailIndexCache === undefined) {
    try {
      detailIndexCache = JSON.parse(readFileSync(resolve(DETAIL, "index.json"), "utf8")) as Record<
        string,
        { name: string; bbox: Cadre }
      >;
    } catch {
      detailIndexCache = null;
    }
  }
  return detailIndexCache;
}

function detailOf(code: string): DetailCountry {
  let country = detailCache.get(code);
  if (!country) {
    country = JSON.parse(readFileSync(resolve(DETAIL, `${code}.json`), "utf8")) as DetailCountry;
    detailCache.set(code, country);
  }
  return country;
}

/** Un degré au moins de côté (~110 km) : en deçà, la carte ne montre plus où l'on est. */
const CADRE_MIN_DEGRES = 1;
/** La marge autour des lieux, de part et d'autre : 20 % de leur étendue. */
const MARGE_CADRE = 0.2;

/**
 * La zone que le voyage parcourt dans un pays : tous ses lieux, 20 % de marge
 * de chaque côté, un degré de côté au moins, jamais plus grand que le pays (un
 * tour de la Grèce retrouve la carte de la Grèce). `null` sans lieu.
 */
export function voyageFrame(
  places: { lat: number; lon: number }[],
  region: string,
  minimum = CADRE_MIN_DEGRES,
): Cadre | null {
  if (!places.length) return null;
  let o = Math.min(...places.map((l) => l.lon));
  let e = Math.max(...places.map((l) => l.lon));
  let s = Math.min(...places.map((l) => l.lat));
  let n = Math.max(...places.map((l) => l.lat));
  // Un degré de longitude rétrécit avec la latitude : le minimum se compte en
  // distance, pas en degrés bruts.
  const cosLat = Math.max(0.2, Math.cos((((s + n) / 2) * Math.PI) / 180));
  const elargir = (a: number, b: number, min: number): [number, number] => {
    const c = (a + b) / 2;
    const demi = Math.max(((b - a) * (1 + 2 * MARGE_CADRE)) / 2, min / 2);
    return [c - demi, c + demi];
  };
  [s, n] = elargir(s, n, minimum);
  [o, e] = elargir(o, e, minimum / cosLat);

  const rings = countries()[region.toUpperCase()]?.rings;
  if (rings?.length) {
    const lons = rings.flat().map((p) => p[0]);
    const lats = rings.flat().map((p) => p[1]);
    const marge = 0.3;
    o = Math.max(o, Math.min(...lons) - marge);
    e = Math.min(e, Math.max(...lons) + marge);
    s = Math.max(s, Math.min(...lats) - marge);
    n = Math.min(n, Math.max(...lats) + marge);
  }
  const arrondi = (v: number): number => Math.round(v * 1000) / 1000;
  return [arrondi(o), arrondi(s), arrondi(e), arrondi(n)];
}

/**
 * Un séjour en un seul lieu — une ville, une île : tous les lieux du carnet
 * dans le pays tiennent dans ~30 km. Sa première carte montre le pays et y
 * situe la ville ; les suivantes zooment sur la ville et y tracent les
 * déplacements.
 */
const ETENDUE_SEJOUR = 0.3;
/** Trois kilomètres de côté au moins pour une carte de ville. */
export const CADRE_MIN_VILLE = 0.03;
/** Lieux nommés sur une carte de ville : au-delà, les noms se chevauchent. */
const MAX_NOUVEAUX_VILLE = 3;
/** Six points au plus sur une carte. */
const MAX_POINTS_CARTE = 6;

export function isSingleStay(places: { lat: number; lon: number }[]): boolean {
  if (!places.length) return false;
  const lats = places.map((l) => l.lat);
  const lons = places.map((l) => l.lon);
  const cosLat = Math.max(0.2, Math.cos((((Math.min(...lats) + Math.max(...lats)) / 2) * Math.PI) / 180));
  return (
    Math.max(...lats) - Math.min(...lats) <= ETENDUE_SEJOUR &&
    (Math.max(...lons) - Math.min(...lons)) * cosLat <= ETENDUE_SEJOUR
  );
}

/**
 * Le pays entier, avec la même marge que le plafond de `voyageFrame` — mais
 * le pays tel qu'on le reconnaît : son plus grand territoire et les terres à
 * moins de deux degrés (la Corse), pas l'outre-mer (la boîte de la France va
 * jusqu'à la Guyane). Le lieu du séjour y est toujours.
 */
export function countryFrame(region: string, place: { lat: number; lon: number } | null = null): Cadre | null {
  const tous = countries()[region.toUpperCase()]?.rings;
  if (!tous?.length) return null;
  const boite = (ring: [number, number][]): Cadre => [
    Math.min(...ring.map((p) => p[0])),
    Math.min(...ring.map((p) => p[1])),
    Math.max(...ring.map((p) => p[0])),
    Math.max(...ring.map((p) => p[1])),
  ];
  const aire = (b: Cadre): number => (b[2] - b[0]) * (b[3] - b[1]);
  const boites = tous.map(boite);
  const principal = boites.reduce((a, b) => (aire(b) > aire(a) ? b : a));
  const proches = boites.filter(
    (b) => b[0] <= principal[2] + 2 && principal[0] - 2 <= b[2] && b[1] <= principal[3] + 2 && principal[1] - 2 <= b[3],
  );
  const lons = proches.flatMap((b) => [b[0], b[2]]).concat(place ? [place.lon] : []);
  const lats = proches.flatMap((b) => [b[1], b[3]]).concat(place ? [place.lat] : []);
  const marge = 0.3;
  const arrondi = (v: number): number => Math.round(v * 1000) / 1000;
  return [
    arrondi(Math.min(...lons) - marge),
    arrondi(Math.min(...lats) - marge),
    arrondi(Math.max(...lons) + marge),
    arrondi(Math.max(...lats) + marge),
  ];
}

/** Simplification Douglas-Peucker, en points de page : le trait ne garde que ce qui se voit. */
function simplifier(points: [number, number][], tolerance: number): [number, number][] {
  if (points.length < 4) return points;
  const garder = new Uint8Array(points.length);
  garder[0] = 1;
  garder[points.length - 1] = 1;
  const pile: [number, number][] = [[0, points.length - 1]];
  while (pile.length) {
    const [a, b] = pile.pop()!;
    const [x1, y1] = points[a]!;
    const [x2, y2] = points[b]!;
    const dx = x2 - x1;
    const dy = y2 - y1;
    const l2 = dx * dx + dy * dy;
    let max = 0;
    let index = -1;
    for (let i = a + 1; i < b; i += 1) {
      const [x, y] = points[i]!;
      const t = l2 ? Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / l2)) : 0;
      const d = Math.hypot(x - (x1 + t * dx), y - (y1 + t * dy));
      if (d > max) {
        max = d;
        index = i;
      }
    }
    if (max > tolerance && index > 0) {
      garder[index] = 1;
      pile.push([a, index], [index, b]);
    }
  }
  return points.filter((_, i) => garder[i]);
}

/**
 * Coupe un contour au rectangle `[x0, y0, x1, y1]` (Sutherland-Hodgman). Ce
 * qui sort de la carte n'a pas à peser dans le payload.
 */
function couper(points: [number, number][], [x0, y0, x1, y1]: Cadre): [number, number][] {
  type Pt = [number, number];
  const bords: [(p: Pt) => boolean, (a: Pt, b: Pt) => Pt][] = [
    [(p) => p[0] >= x0, (a, b) => [x0, a[1] + ((b[1] - a[1]) * (x0 - a[0])) / (b[0] - a[0])]],
    [(p) => p[0] <= x1, (a, b) => [x1, a[1] + ((b[1] - a[1]) * (x1 - a[0])) / (b[0] - a[0])]],
    [(p) => p[1] >= y0, (a, b) => [a[0] + ((b[0] - a[0]) * (y0 - a[1])) / (b[1] - a[1]), y0]],
    [(p) => p[1] <= y1, (a, b) => [a[0] + ((b[0] - a[0]) * (y1 - a[1])) / (b[1] - a[1]), y1]],
  ];
  let sortie: Pt[] = points;
  for (const [dedans, croisement] of bords) {
    const entree = sortie;
    sortie = [];
    for (let i = 0; i < entree.length; i += 1) {
      const a = entree[(i + entree.length - 1) % entree.length]!;
      const b = entree[i]!;
      if (dedans(b)) {
        if (!dedans(a)) sortie.push(croisement(a, b));
        sortie.push(b);
      } else if (dedans(a)) sortie.push(croisement(a, b));
    }
    if (!sortie.length) break;
  }
  return sortie.map(([x, y]) => [Math.round(x * 10) / 10, Math.round(y * 10) / 10]);
}

const seCroisent = (a: Cadre, b: Cadre): boolean => a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3];
const boiteDe = (ring: [number, number][]): Cadre => {
  let o = Infinity;
  let s = Infinity;
  let e = -Infinity;
  let n = -Infinity;
  for (const [lon, lat] of ring) {
    if (lon < o) o = lon;
    if (lon > e) e = lon;
    if (lat < s) s = lat;
    if (lat > n) n = lat;
  }
  return [o, s, e, n];
};

// ---------------------------------------------------------------------------
// Rues et cours d'eau des cartes de ville (OpenStreetMap)
// ---------------------------------------------------------------------------

/**
 * À l'échelle d'une ville, Natural Earth ne suffit plus : son tracé de la
 * Seine passait du mauvais côté de la tour Eiffel. Les cartes de ville — et
 * elles seules — prennent donc leurs grands axes et leurs cours d'eau dans
 * OpenStreetMap. `services/osmCity.ts` les demande à Overpass avant le rendu
 * (le moteur PDF ne fait aucun appel réseau) et les garde en cache ; les
 * cartes de pays et de région restent sur Natural Earth.
 *
 * La licence ODbL oblige à créditer les contributeurs : toute carte qui
 * dessine une de ces données porte `MENTION_OSM`.
 *
 * **Recopie dans `carte.js`**, comme le reste : `test/carteAtelier.test.ts`
 * garde les deux identiques.
 */
export interface Rues {
  /** Rang 0 : autoroutes et voies rapides ; 1 : grands axes ; 2 : axes secondaires ; 3 : rues de quartier. */
  routes: { rang: number; trace: [number, number][] }[];
  /** Fleuves, rivières et canaux : leur ligne médiane, `[lon, lat]`. */
  coursDEau: { canal: boolean; trace: [number, number][] }[];
  /** Lacs, étangs, bassins : des contours fermés. */
  plansDEau: [number, number][][];
}

export const MENTION_OSM = "© les contributeurs d’OpenStreetMap";

const RANGS_ROUTE: Record<string, number> = {
  motorway: 0,
  trunk: 0,
  primary: 1,
  secondary: 2,
  tertiary: 3,
  residential: 4,
  unclassified: 4,
  living_street: 4,
  pedestrian: 4,
};
/** Épaisseur et opacité des routes, par rang : sous le trajet (0,9 pt, orange), jamais par-dessus. */
const STYLE_ROUTE: [number, number][] = [
  [1.1, 0.45],
  [0.9, 0.38],
  [0.6, 0.3],
  [0.45, 0.25],
  [0.3, 0.16],
];
/** Une rue de desserte est une texture : elle se simplifie plus fort qu'un axe. */
const SIMPLIFICATION_RUE = [0.3, 0.3, 0.3, 0.5, 1.2];
/**
 * La plus courte rue de desserte que la carte dessine, en points. Mesuré sur
 * Lisbonne, vue de 0,06° : tout dessiner porte le SVG de 50 à 121 Ko, ≥ 4 pt à
 * 71, ≥ 6 pt à 61. Or le payload est plafonné à 0,9 Mo et l'atelier dégrade la
 * compression des photos pour y tenir : un kilo-octet de carte se paie en
 * qualité d'image. À 6 pt — 3 mm sur la page — la trame de la ville est là, et
 * ce qui disparaît ne se voyait pas.
 */
const LONGUEUR_MIN_RUE = 6;
/** La couleur du papier : l'eau d'une ville s'y découpe comme la mer sur les autres cartes. */
const PAPIER = "#fbf8f4";

/** Le cadre en Mercator, élargi au format de la carte, centré. */
function cadreElargi(cadre: Cadre, widthPt: number, heightPt: number, padding: number): Frame {
  let minX = mercatorX(cadre[0]);
  let maxX = mercatorX(cadre[2]);
  let minY = mercatorY(cadre[1]);
  let maxY = mercatorY(cadre[3]);
  const largeurUtile = widthPt - padding * 2;
  const hauteurUtile = heightPt - padding * 2;
  const scale = Math.min(largeurUtile / (maxX - minX || 1e-6), hauteurUtile / (maxY - minY || 1e-6));
  const manqueX = (largeurUtile / scale - (maxX - minX)) / 2;
  const manqueY = (hauteurUtile / scale - (maxY - minY)) / 2;
  minX -= manqueX;
  maxX += manqueX;
  minY -= manqueY;
  maxY += manqueY;
  return { minX, maxX, minY, maxY, scale, width: widthPt, height: heightPt, padding };
}

/**
 * Ce qu'une carte de ville montre, arrondi au centième de degré vers
 * l'extérieur (~1 km) : la zone demandée à Overpass, et la clé de son cache —
 * deux carnets dans le même quartier partagent la même réponse.
 */
export function vueDeVille(cadre: Cadre, widthPt = 200, heightPt = 260): Cadre {
  const { minX, maxX, minY, maxY } = cadreElargi(cadre, widthPt, heightPt, 10);
  const lat = (y: number): number => ((2 * Math.atan(Math.exp(y)) - Math.PI / 2) * 180) / Math.PI;
  const bas = (v: number): number => Math.floor(v * 100) / 100;
  const haut = (v: number): number => Math.ceil(v * 100) / 100;
  return [bas((minX * 180) / Math.PI), bas(lat(minY)), haut((maxX * 180) / Math.PI), haut(lat(maxY))];
}

/**
 * La requête Overpass d'une vue : les grands axes, les fleuves et canaux, les
 * plans d'eau. Plus la vue est grande, moins on descend dans les rangs — une
 * agglomération entière en rues de quartier serait une tache grise, et une
 * réponse de plusieurs mégaoctets.
 */
export function requeteOverpass(vue: Cadre): string {
  const [o, s, e, n] = vue;
  const etendue = Math.max(e - o, n - s);
  const types = ["motorway", "trunk", "primary"];
  if (etendue <= 0.15) types.push("secondary");
  // Les rues de desserte ne manquaient pas au dessin : elles n'étaient pas
  // demandées (Hugo, 07/12/2026). Elles triplent le nombre de chemins, d'où le
  // seuil de zoom et `LONGUEUR_MIN_RUE`.
  if (etendue <= 0.06) types.push("tertiary", "residential", "unclassified", "living_street", "pedestrian");
  const bbox = [s, o, n, e].map((v) => v.toFixed(2)).join(",");
  return (
    `[out:json][timeout:50][bbox:${bbox}];` +
    `(way["highway"~"^(${types.join("|")})$"];way["waterway"~"^(river|canal)$"];way["natural"="water"];);` +
    `out geom qt;`
  );
}

/**
 * Les morceaux d'une ligne qui passent dans `boite`, avec un point de part et
 * d'autre : un boulevard qui traverse Paris n'a rien à faire dans le cache
 * d'une carte du Marais.
 */
function rogner(trace: [number, number][], b: Cadre): [number, number][][] {
  const dedans = (p: [number, number] | undefined): boolean =>
    Boolean(p) && p![0] >= b[0] && p![0] <= b[2] && p![1] >= b[1] && p![1] <= b[3];
  const morceaux: [number, number][][] = [];
  let morceau: [number, number][] = [];
  for (let i = 0; i < trace.length; i += 1) {
    if (dedans(trace[i]) || dedans(trace[i - 1]) || dedans(trace[i + 1])) morceau.push(trace[i]!);
    else {
      if (morceau.length > 1) morceaux.push(morceau);
      morceau = [];
    }
  }
  if (morceau.length > 1) morceaux.push(morceau);
  return morceaux;
}

/** La réponse d'Overpass (`out geom`), réduite à ce que la carte dessine. */
export function ruesDOverpass(reponse: unknown, vue: Cadre): Rues {
  const elements = (reponse as { elements?: unknown } | null)?.elements;
  const rues: Rues = { routes: [], coursDEau: [], plansDEau: [] };
  if (!Array.isArray(elements)) return rues;
  // Un dixième de marge : un axe qui sort du cadre passe encore sous le fondu.
  const mx = (vue[2] - vue[0]) * 0.1;
  const my = (vue[3] - vue[1]) * 0.1;
  const boite: Cadre = [vue[0] - mx, vue[1] - my, vue[2] + mx, vue[3] + my];
  const r5 = (v: number): number => Math.round(v * 1e5) / 1e5;
  for (const element of elements as { type?: string; tags?: Record<string, string>; geometry?: unknown }[]) {
    if (element?.type !== "way" || !Array.isArray(element.geometry)) continue;
    const tags = element.tags ?? {};
    const trace = (element.geometry as ({ lat?: number; lon?: number } | null)[])
      .filter((p): p is { lat: number; lon: number } => Number.isFinite(p?.lat) && Number.isFinite(p?.lon))
      .map((p): [number, number] => [r5(p.lon), r5(p.lat)]);
    if (trace.length < 2) continue;
    const rang = RANGS_ROUTE[tags["highway"] ?? ""];
    if (rang !== undefined) {
      for (const t of rogner(trace, boite)) rues.routes.push({ rang, trace: t });
    } else if (tags["waterway"] === "river" || tags["waterway"] === "canal") {
      for (const t of rogner(trace, boite)) rues.coursDEau.push({ canal: tags["waterway"] === "canal", trace: t });
    } else if (tags["natural"] === "water") {
      const [a, z] = [trace[0]!, trace[trace.length - 1]!];
      // Seuls les contours fermés : un bout de rive, membre d'un grand plan
      // d'eau, ne se remplit pas.
      if (trace.length >= 4 && a[0] === z[0] && a[1] === z[1] && seCroisent(boiteDe(trace), boite)) {
        rues.plansDEau.push(trace);
      }
    }
  }
  return rues;
}

const rueVide = (rues: Rues | null | undefined): boolean =>
  !rues || (!rues.routes.length && !rues.coursDEau.length && !rues.plansDEau.length);

/**
 * Les rues et l'eau en SVG, sous le trajet : les plans d'eau, puis les
 * fleuves — un ruban couleur papier entre deux rives vertes, de la largeur
 * d'un fleuve de ville (~120 m) à l'échelle —, puis les routes, des plus
 * petites aux plus grandes. Un trait par rang : un `<path>` par rue pèserait
 * des centaines de balises.
 */
function ruesSvg(rues: Rues, frame: Frame, ptParKm: number): string {
  const r = (v: number): number => Math.round(v * 10) / 10;
  const projeter = (trace: [number, number][], tolerance = 0.3): [number, number][] =>
    simplifier(
      trace.map(([lon, lat]) => project(frame, lon, lat)),
      tolerance,
    );
  const longueurDe = (p: [number, number][]): number =>
    p.reduce((s, q, i) => (i ? s + Math.hypot(q[0] - p[i - 1]![0], q[1] - p[i - 1]![1]) : 0), 0);
  const chemin = (pts: [number, number][]): string => pts.map(([x, y], i) => `${i ? "L" : "M"}${x} ${y}`).join("");
  const borne = (v: number, min: number, max: number): number => r(Math.min(max, Math.max(min, v)));
  let svg = "";

  const plans = rues.plansDEau.map(projeter).filter((pts) => {
    const [o, s, e, n] = boiteDe(pts);
    // Moins de 4 pt : une fontaine, un bassin — une tache, pas un repère.
    return pts.length >= 4 && (e - o >= 4 || n - s >= 4);
  });
  if (plans.length) {
    svg +=
      `<path d="${plans.map((p) => `${chemin(p)}Z`).join("")}" fill="${PAPIER}" stroke="${OUTLINE}" ` +
      `stroke-width="0.5" stroke-opacity="0.6" stroke-linejoin="round"/>`;
  }
  for (const canal of [false, true]) {
    const traces = rues.coursDEau.filter((c) => c.canal === canal).map((c) => projeter(c.trace));
    const d = traces.filter((p) => p.length > 1).map(chemin).join("");
    if (!d) continue;
    const largeur = canal ? borne(0.03 * ptParKm, 0.8, 2.5) : borne(0.12 * ptParKm, 1.6, 7);
    const trait = `fill="none" stroke-linecap="round" stroke-linejoin="round"`;
    svg +=
      `<path d="${d}" ${trait} stroke="${OUTLINE}" stroke-opacity="0.55" stroke-width="${r(largeur + 1)}"/>` +
      `<path d="${d}" ${trait} stroke="${PAPIER}" stroke-width="${largeur}"/>`;
  }
  for (let rang = STYLE_ROUTE.length - 1; rang >= 0; rang -= 1) {
    const d = rues.routes
      .filter((route) => route.rang === rang)
      .map((route) => projeter(route.trace, SIMPLIFICATION_RUE[rang] ?? 0.3))
      .filter((p) => p.length > 1 && (rang < 4 || longueurDe(p) >= LONGUEUR_MIN_RUE))
      .map(chemin)
      .join("");
    if (!d) continue;
    const [epaisseur, opacite] = STYLE_ROUTE[rang]!;
    svg +=
      `<path d="${d}" fill="none" stroke="${OUTLINE}" stroke-width="${epaisseur}" stroke-opacity="${opacite}" ` +
      `stroke-linecap="round" stroke-linejoin="round"/>`;
  }
  return svg;
}

export interface FramedMapRequest {
  cadre: Cadre;
  /**
   * Codes ISO des pays de la carte, le premier étant celui du chapitre : lui
   * seul est rempli, les autres ne gardent qu'un trait léger.
   */
  regions?: string[];
  /**
   * Les limites des régions du pays du chapitre
   * (`assets/maps/regions/<ISO2>.json`), dessinées en trait de fond sur une
   * carte de pays. Jamais sur une carte de ville.
   */
  limites?: [number, number][][] | null;
  points?: MapPoint[];
  widthPt?: number;
  heightPt?: number;
  /**
   * Carte de ville : le trajet relie les points dans l'ordre, une barre
   * d'échelle dit les distances, les lieux déjà passés gardent leur nom.
   */
  ville?: boolean;
  /** Le nom de la ville, écrit en tête. */
  titre?: string;
  /**
   * Carte de ville : ses grands axes et ses cours d'eau, tirés
   * d'OpenStreetMap (`ruesDOverpass`). Sans eux, la carte reste sobre : le
   * contour, les points et le trajet.
   */
  rues?: Rues | null;
}

/**
 * La carte cadrée sur `request.cadre`, élargi au format de la carte. Tous les
 * pays de `detail` se dessinent — une côte voisine aide à se situer —, coupés
 * au bord, et effacés en fondu sur les bords.
 */
export function renderFramedMapSvg(detail: Record<string, DetailCountry>, request: FramedMapRequest): string {
  const { cadre, points = [], widthPt = 200, heightPt = 260, ville = false, titre = "", rues = null } = request;
  const paysDuChapitre = String(request.regions?.[0] ?? "").toUpperCase();
  const limites = request.limites ?? null;
  const padding = 10;
  const frame = cadreElargi(cadre, widthPt, heightPt, padding);
  const { minX, maxX, minY, maxY, scale } = frame;
  const vue: Cadre = [
    (minX * 180) / Math.PI - 0.5,
    ((2 * Math.atan(Math.exp(minY)) - Math.PI / 2) * 180) / Math.PI - 0.5,
    (maxX * 180) / Math.PI + 0.5,
    ((2 * Math.atan(Math.exp(maxY)) - Math.PI / 2) * 180) / Math.PI + 0.5,
  ];

  // **Le pays du chapitre se distingue de ses voisins** (Hugo, 07/12/2026).
  // `detail` porte les contours de tous les pays du voyage, pas seulement
  // celui-ci : sur la carte de Lisbonne, l'Espagne était remplie du même gris
  // que le Portugal et coupée net par le cadre. Les deux se lisaient comme une
  // seule masse, terminée par un carré. Le voisin garde donc son trait, en
  // retrait, et perd son fond : le pays du chapitre est le seul objet plein.
  let paths = "";
  for (const [code, pays] of Object.entries(detail)) {
    if (!pays.rings || (pays.bbox && !seCroisent(pays.bbox, vue))) continue;
    const voisin = paysDuChapitre !== "" && code.toUpperCase() !== paysDuChapitre;
    for (const ring of pays.rings) {
      if (!seCroisent(boiteDe(ring), vue)) continue;
      // Coupé à 12 pt hors de la carte : le bord de coupe, droit, reste
      // invisible, et le lissage n'y fait pas de vague dans le cadre.
      const pts = simplifier(
        couper(
          ring.map(([lon, lat]) => project(frame, lon, lat)),
          [-12, -12, widthPt + 12, heightPt + 12],
        ),
        0.45,
      );
      // Un îlot de moins de deux points de large ne se lit pas.
      const [o, s, e, n] = boiteDe(pts);
      if (pts.length < 3 || (e - o < 2 && n - s < 2)) continue;
      paths +=
        `<path d="${smoothPath(pts)}" fill="${voisin ? "none" : FILL}" stroke="${OUTLINE}" ` +
        `stroke-width="1.1" stroke-linejoin="round" stroke-linecap="round" ` +
        `stroke-opacity="${voisin ? OPACITE_VOISIN : 1}" stroke-dasharray="3.2 2.6"/>`;
    }
  }


  // **Les régions du pays du chapitre** (Hugo, 07/12/2026) : « quand c'est
  // un pays, il faudrait qu'il y ait au moins les régions ». Un trait de
  // fond, sous tout le reste, et seulement sur une carte de pays : à
  // l'échelle d'une ville, une limite administrative ne dit rien que les
  // rues ne disent mieux.
  if (limites && !ville) {
    for (const ring of limites) {
      if (!seCroisent(boiteDe(ring), vue)) continue;
      const pts = simplifier(
        couper(
          ring.map(([lon, lat]) => project(frame, lon, lat)),
          [-12, -12, widthPt + 12, heightPt + 12],
        ),
        SIMPLIFICATION_REGION,
      );
      if (pts.length < 3) continue;
      paths +=
        `<path d="${smoothPath(pts)}" fill="none" stroke="${OUTLINE}" ` +
        `stroke-width="0.45" stroke-opacity="${OPACITE_REGION}" ` +
        `stroke-linejoin="round" stroke-linecap="round"/>`;
    }
  }

  // Un degré de longitude vaut R·cos(φ) : l'échelle se lit au centre du cadre.
  const latCentre = (((cadre[1] + cadre[3]) / 2) * Math.PI) / 180;
  const ptParKm = scale / (6371.0088 * Math.cos(latCentre));
  const osm = ville && !rueVide(rues) ? ruesSvg(rues!, frame, ptParKm) : "";

  // Les segments servent deux fois : le trait, et le dessin du moyen de
  // transport posé à mi-chemin.
  const jambes =
    ville || points.some((p) => p.secondaire || p.mode)
      ? segmentsDuTrajet(
          points.map((p) => {
            const [x, y] = project(frame, p.lon, p.lat);
            return { x, y, mode: p.mode, via: (p.via ?? []).map(([lon, lat]) => project(frame, lon, lat)) };
          }),
          ville ? "terre" : null,
        )
      : null;
  const trajet = jambes ? trajetSvg(jambes, PIN) : "";
  const icones = jambes ? iconesDuTrajet(jambes, PIN, PAPIER) : "";
  // Sur une carte de ville, les lieux déjà passés gardent leur nom, en petit :
  // à droite du point, à gauche s'il y chevauche un autre nom, sinon tu.
  const r = (v: number): number => Math.round(v * 10) / 10;
  const occupes: Cadre[] = points
    .filter((p) => !p.secondaire)
    .map((p) => {
      const [x, y] = project(frame, p.lon, p.lat);
      const l = String(p.label).length * 4.1;
      return [x - l / 2, y - 15, x + l / 2, y + 11];
    });
  if (titre) occupes.push([padding, padding, padding + 4 + String(titre).length * 7.5, padding + 12]);
  const libre = (b: Cadre): boolean => !occupes.some((o) => b[0] < o[2] && o[0] < b[2] && b[1] < o[3] && o[1] < b[3]);
  const pins = points
    .map((point) => {
      const [x, y] = project(frame, point.lon, point.lat);
      if (point.secondaire) {
        const rond = `<circle cx="${x}" cy="${y}" r="2.2" fill="#fff" stroke="${PIN}" stroke-width="1.1"/>`;
        if (!ville) return rond;
        const l = String(point.label).length * 2.9;
        const droite: Cadre = [x + 4, y - 4, x + 4 + l, y + 3];
        const gauche: Cadre = [x - 4 - l, y - 4, x - 4, y + 3];
        const place: [string, number, Cadre] | null = libre(droite)
          ? ["start", droite[0], droite]
          : libre(gauche)
            ? ["end", gauche[2], gauche]
            : null;
        if (!place) return rond;
        occupes.push(place[2]);
        return (
          rond +
          `<text x="${r(place[1])}" y="${r(y + 2)}" text-anchor="${place[0]}" fill="${OUTLINE}" ` +
          `font-family="Playfair Display, serif" font-size="5.5" ${HALO}>${escapeXml(point.label)}</text>`
        );
      }
      return (
        `<path d="M${x} ${y} c-3.4 -4.6 -5.2 -6.8 -5.2 -9.4 a5.2 5.2 0 1 1 10.4 0 ` +
        `c0 2.6 -1.8 4.8 -5.2 9.4Z" fill="${PIN}"/>` +
        `<circle cx="${x}" cy="${y - 9.4}" r="1.9" fill="#fff"/>` +
        `<text x="${x}" y="${y + 9}" text-anchor="middle" fill="${PIN}" ` +
        `font-family="Playfair Display, serif" font-weight="900" font-size="7.5" ${HALO}>` +
        `${escapeXml(point.label)}</text>`
      );
    })
    .join("");
  // Le nom de la ville, en tête : c'est lui qui dit où l'on est.
  const enTete = titre
    ? `<text x="${padding + 2}" y="${padding + 9}" fill="${OUTLINE}" font-family="Playfair Display, serif" ` +
      `font-weight="900" font-size="9" letter-spacing="1.6">${escapeXml(String(titre).toUpperCase())}</text>`
    : "";

  // Barre d'échelle, en bas à gauche : la plus longue longueur ronde qui
  // tienne dans 60 pt.
  let echelle = "";
  if (ville) {
    const km = [100, 50, 20, 10, 5, 2, 1, 0.5, 0.25, 0.2, 0.1].find((k) => k * ptParKm <= 60) ?? 0.1;
    const l = Math.round(km * ptParKm * 10) / 10;
    const x0 = padding + 2;
    const y0 = heightPt - padding - 4;
    const texte = km < 1 ? `${Math.round(km * 1000)} m` : `${km} km`;
    echelle =
      `<path d="M${x0} ${y0 - 3}v3h${l}v-3" fill="none" stroke="${OUTLINE}" stroke-width="0.9" stroke-linejoin="round"/>` +
      `<text x="${x0 + l / 2}" y="${y0 - 5}" text-anchor="middle" fill="${OUTLINE}" ` +
      `font-family="Playfair Display, serif" font-size="6.5">${texte}</text>`;
  }
  // La mention qu'exige la licence ODbL, en bas à droite, face à l'échelle.
  const mention = osm
    ? `<text x="${widthPt - padding - 2}" y="${heightPt - padding - 1}" text-anchor="end" fill="${OUTLINE}" ` +
      `fill-opacity="0.8" font-family="Playfair Display, serif" font-size="4.2">${escapeXml(MENTION_OSM)}</text>`
    : "";

  // Les côtes coupées par le cadre s'effacent en fondu sur les bords : un
  // trait tranché net au bord de la carte se lit comme une erreur.
  const fondu = (id: string, x2: number, y2: number): string =>
    `<linearGradient id="${id}" x1="0" y1="0" x2="${x2}" y2="${y2}">` +
    `<stop offset="0" stop-color="#000"/><stop offset="0.09" stop-color="#fff"/>` +
    `<stop offset="0.91" stop-color="#fff"/><stop offset="1" stop-color="#000"/></linearGradient>`;
  const defs =
    `<defs>${fondu("fh", 1, 0)}${fondu("fv", 0, 1)}` +
    `<mask id="mh"><rect width="${widthPt}" height="${heightPt}" fill="url(#fh)"/></mask>` +
    `<mask id="mv"><rect width="${widthPt}" height="${heightPt}" fill="url(#fv)"/></mask></defs>`;

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${widthPt} ${heightPt}" ` +
    `width="${widthPt}" height="${heightPt}">${defs}` +
    `<g mask="url(#mh)"><g mask="url(#mv)">${paths}${osm}</g></g>${enTete}${echelle}${mention}${trajet}${icones}${pins}</svg>`
  );
}

/**
 * Les contours détaillés des pays qui touchent un cadre (élargi d'un degré :
 * la carte s'élargit au format de la page). `null` si le pays du chapitre n'a
 * pas de contour détaillé : la carte retombe alors sur le pays entier.
 */
function detailAround(region: string, cadre: Cadre): Record<string, DetailCountry> | null {
  const index = detailIndex();
  if (!index?.[region]) return null;
  const elargi: Cadre = [cadre[0] - 1, cadre[1] - 1, cadre[2] + 1, cadre[3] + 1];
  const detail: Record<string, DetailCountry> = {};
  for (const [code, { bbox }] of Object.entries(index)) {
    if (seCroisent(bbox, elargi)) detail[code] = detailOf(code);
  }
  return detail;
}

interface CarteDuChapitre {
  map: MapRequest;
  region: string;
  /** La carte cadrée ; `null` : le pays entier (`renderMapSvg`). */
  request: FramedMapRequest | null;
}

/**
 * Complète le payload : chaque chapitre portant un objet `map` reçoit un
 * `map_svg` prêt à afficher.
 *
 * L'agent décrit la carte (« Philippines, avec Manille et les Visayas »), il ne
 * la dessine pas. La géométrie est un travail déterministe, elle n'a rien à
 * faire dans un prompt.
 *
 * `rues` : les rues et l'eau des cartes de ville, par clé de vue
 * (`cleDeVue(vueDeVille(…))`), récupérées avant (`osmCity.ts`). Une ville
 * absente garde sa carte sobre.
 */
export function expandMaps(
  payload: Record<string, unknown>,
  rues: ReadonlyMap<string, Rues> = new Map(),
): Record<string, unknown> {
  const days = payload["days"];
  if (!Array.isArray(days)) return payload;

  const cartes = planifierCartes(days);
  const expanded = (days as Record<string, unknown>[]).map((day, index) => {
    const carte = cartes[index];
    if (!carte) return day;
    const { map, region } = carte;
    let { request } = carte;
    if (request?.ville) {
      const trouvees = rues.get(cleDeVue(vueDeVille(request.cadre, request.widthPt, request.heightPt)));
      if (trouvees) request = { ...request, rues: trouvees };
    }
    const detail = request ? detailAround(region, request.cadre) : null;
    const svg = request && detail ? enDataUri(renderFramedMapSvg(detail, request)) : renderMapDataUri(map);
    return { ...day, map_svg: svg };
  });

  return { ...payload, days: expanded };
}

/** La clé d'une vue, pour le cache et pour `expandMaps` : `<sud>_<ouest>_<nord>_<est>`. */
export function cleDeVue(vue: Cadre): string {
  return [vue[1], vue[0], vue[3], vue[2]].map((v) => v.toFixed(2)).join("_");
}

/** Les vues des cartes de ville du carnet, sans doublon : ce qu'il faut demander à OpenStreetMap. */
export function vuesDesVilles(payload: Record<string, unknown>): Cadre[] {
  const days = payload["days"];
  if (!Array.isArray(days)) return [];
  const vues = new Map<string, Cadre>();
  for (const carte of planifierCartes(days)) {
    const request = carte?.request;
    if (!request?.ville) continue;
    const vue = vueDeVille(request.cadre, request.widthPt, request.heightPt);
    vues.set(cleDeVue(vue), vue);
  }
  return [...vues.values()];
}

/** Ce que chaque jour dessinera : sa carte cadrée, ou `null` sans carte. */
function planifierCartes(days: unknown[]): (CarteDuChapitre | null)[] {
  const maps = days
    .map((day) => (day as Record<string, unknown>)["map"] as MapRequest | undefined)
    .filter((map): map is MapRequest => Boolean(map && Array.isArray(map.regions) && map.regions.length > 0));

  // Le cadre d'un pays : tous les lieux que les cartes du carnet y pointent —
  // ceux où les récits emmènent le voyageur. Le même pour chaque chapitre du
  // pays : d'une carte à l'autre, on voit le trajet avancer.
  const cadres = new Map<string, Cadre | null>();
  const cadreDe = (region: string): Cadre | null => {
    if (!cadres.has(region)) {
      const places = maps
        .filter((map) => map.regions[0]!.toUpperCase() === region)
        .flatMap((map) => map.points ?? [])
        .filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lon));
      cadres.set(region, voyageFrame(places, region));
    }
    return cadres.get(region) ?? null;
  };

  // Séjour en un seul lieu (une ville, une île) : la première carte du pays
  // montre le pays et y situe la ville ; les suivantes zooment sur la ville,
  // nomment les lieux du chapitre, gardent ceux des chapitres précédents en
  // petits points et tracent le parcours qui les relie.
  const sejours = new Map<string, { ville: string; titre: string; parcours: MapPoint[]; passes: Set<string> }>();
  const pointsDe = (map: MapRequest) => (map.points ?? []).filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lon));
  const enSejour = (region: string) =>
    isSingleStay(maps.filter((m) => m.regions[0]!.toUpperCase() === region).flatMap(pointsDe));
  const cle = (p: MapPoint) => p.label.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

  return days.map((day): CarteDuChapitre | null => {
    const map = (day as Record<string, unknown>)["map"] as MapRequest | undefined;
    if (!map || !Array.isArray(map.regions) || map.regions.length === 0) return null;
    const region = map.regions[0]!.toUpperCase();
    const taille = { widthPt: map.widthPt, heightPt: map.heightPt };

    let request: FramedMapRequest | null = null;
    if (enSejour(region)) {
      const sejour = sejours.get(region);
      if (!sejour) {
        // La ville est le premier point de la première carte ; les autres
        // points de cette carte entrent dans le parcours.
        const [ville, ...autres] = pointsDe(map);
        const cadre = ville ? countryFrame(region, ville) : null;
        if (ville && cadre) request = { ...taille, cadre, points: [{ ...ville, secondaire: false }] };
        sejours.set(region, {
          ville: ville ? cle(ville) : "",
          titre: ville?.label ?? "",
          parcours: autres,
          passes: new Set(autres.map(cle)),
        });
      } else {
        const places = maps.filter((m) => m.regions[0]!.toUpperCase() === region).flatMap(pointsDe);
        const cadre = voyageFrame(places, region, CADRE_MIN_VILLE);
        const vus = new Set([sejour.ville]);
        const nouveaux = pointsDe(map).filter((p) => {
          const k = cle(p);
          if (!k || vus.has(k) || sejour.passes.has(k)) return false;
          vus.add(k);
          return true;
        });
        const montres = nouveaux.slice(0, MAX_NOUVEAUX_VILLE).map((p) => ({ ...p, secondaire: false }));
        const passes = sejour.parcours.slice(-(MAX_POINTS_CARTE - montres.length));
        if (cadre) {
          request = {
            ...taille,
            cadre,
            points: [...passes.map((p) => ({ ...p, secondaire: true })), ...montres],
            ville: true,
            titre: sejour.titre,
          };
        }
        for (const p of nouveaux) {
          sejour.parcours.push(p);
          sejour.passes.add(cle(p));
        }
      }
    } else {
      const cadre = cadreDe(region);
      if (cadre) request = { ...taille, cadre, points: map.points ?? [] };
    }

    return { map, region, request };
  });
}
