#!/usr/bin/env tsx
/**
 * Régions administratives, pour donner du grain aux cartes de pays
 * (`MemoBook Generator/public/carte.js`).
 *
 * Une carte de pays ne montrait que son contour : « quand c'est un pays, il
 * faudrait qu'il y ait au moins les régions » (Hugo, 07/12/2026). Les villes
 * ont déjà leurs rues, tirées d'OpenStreetMap au moment de la composition ;
 * les régions, elles, se préparent ici, comme les contours de pays, et se
 * chargent pays par pays quand une carte en a besoin :
 *
 * - `assets/maps/regions/<ISO2>.json` : `{ rings }`, les limites de chaque
 *   région du pays ;
 * - `assets/maps/regions/index.json` : `{ <ISO2>: { n } }`, le nombre de
 *   régions, pour savoir s'il y a quelque chose à charger.
 *
 * La source est Natural Earth 10 m (domaine public), comme les contours. Un
 * trait de région est un trait de fond : il se simplifie trois fois plus fort
 * que la côte d'un pays (~800 m contre ~250 m), et les régions de moins de
 * ~100 km² sont écartées — à l'échelle d'une carte de 200 pt, elles ne font
 * pas un point.
 *
 *   curl -L -o /tmp/ne-admin1/admin1.geojson \
 *     https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_admin_1_states_provinces.geojson
 *   npx tsx scripts/build-map-regions.ts /tmp/ne-admin1/admin1.geojson
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

type Point = [number, number];
interface Feature {
  properties: Record<string, unknown>;
  geometry: { type: "Polygon" | "MultiPolygon"; coordinates: Point[][] | Point[][][] } | null;
}

/** ~800 m : un trait de région porte la structure du pays, pas sa dentelle. */
const TOLERANCE = 0.008;
/** ~100 km² en degrés carrés : en dessous, la région ne fait pas un point sur la carte. */
const AIRE_MIN = 0.01;
const SORTIE = resolve(import.meta.dirname, "../../assets/maps/regions");

function distanceAuSegment([x, y]: Point, [x1, y1]: Point, [x2, y2]: Point): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / l2)) : 0;
  return Math.hypot(x - (x1 + t * dx), y - (y1 + t * dy));
}

/** Douglas-Peucker, le même que `build-map-detail.ts`, à sa propre tolérance. */
function simplifier(points: Point[]): Point[] {
  if (points.length < 3) return points;
  const garder = new Uint8Array(points.length);
  garder[0] = 1;
  garder[points.length - 1] = 1;
  const pile: [number, number][] = [[0, points.length - 1]];
  while (pile.length) {
    const [a, b] = pile.pop()!;
    let max = 0;
    let index = -1;
    for (let i = a + 1; i < b; i += 1) {
      const d = distanceAuSegment(points[i]!, points[a]!, points[b]!);
      if (d > max) {
        max = d;
        index = i;
      }
    }
    if (max > TOLERANCE && index > 0) {
      garder[index] = 1;
      pile.push([a, index], [index, b]);
    }
  }
  return points.filter((_, i) => garder[i]);
}

const aire = (ring: Point[]) =>
  Math.abs(
    ring.reduce((s, [x, y], i) => {
      const [x2, y2] = ring[(i + 1) % ring.length]!;
      return s + x * y2 - x2 * y;
    }, 0),
  ) / 2;

const arrondi = (v: number) => Math.round(v * 1000) / 1000;

const source = process.argv[2];
if (!source) throw new Error("Usage : build-map-regions.ts <ne_10m_admin_1_states_provinces.geojson>");
const { features } = JSON.parse(readFileSync(source, "utf8")) as { features: Feature[] };

mkdirSync(SORTIE, { recursive: true });
const parPays = new Map<string, Point[][]>();

for (const feature of features) {
  const props = feature.properties;
  const code = [props["iso_a2"], props["ISO_A2"]].find((c) => typeof c === "string" && /^[A-Z]{2}$/.test(c)) as
    | string
    | undefined;
  if (!code || !feature.geometry) continue;
  const polygones = (
    feature.geometry.type === "Polygon" ? [feature.geometry.coordinates] : feature.geometry.coordinates
  ) as Point[][][];

  for (const polygone of polygones) {
    const exterieur = polygone[0];
    if (!exterieur || aire(exterieur) < AIRE_MIN) continue;
    const ring = simplifier(exterieur).map(([lon, lat]) => [arrondi(lon), arrondi(lat)] as Point);
    if (ring.length > 1 && ring[0]![0] === ring.at(-1)![0] && ring[0]![1] === ring.at(-1)![1]) ring.pop();
    if (ring.length < 4) continue;
    if (!parPays.has(code)) parPays.set(code, []);
    parPays.get(code)!.push(ring);
  }
}

const index: Record<string, { n: number }> = {};
let total = 0;
for (const [code, rings] of [...parPays].sort(([a], [b]) => a.localeCompare(b))) {
  // Un pays d'une seule région n'apprend rien : son contour le dit déjà.
  if (rings.length < 2) continue;
  const contenu = JSON.stringify({ rings });
  writeFileSync(resolve(SORTIE, `${code}.json`), contenu);
  index[code] = { n: rings.length };
  total += contenu.length;
}

writeFileSync(resolve(SORTIE, "index.json"), JSON.stringify(index));
console.log(`${Object.keys(index).length} pays, ${(total / 1024 / 1024).toFixed(1)} Mo`);
