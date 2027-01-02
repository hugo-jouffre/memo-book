/**
 * Dessine l'image de l'écran « La carte sera bientôt disponible » (T343).
 *
 * Le fond est celui des cartes du carnet (`mapSvg.ts`), aux couleurs de l'app :
 * mer bleue, terres papier, côtes vertes. Le trajet et les épingles sont
 * redessinés par-dessus, plus gros : sur un téléphone, ceux du carnet imprimé
 * ne se liraient pas. **Aucun nom de lieu** : l'image est la même pour tous les
 * voyages, elle ne doit pas faire croire que c'est le leur.
 *
 * Depuis `backend/`, où vivent les dépendances :
 *
 *     npx tsx ../ios/Tools/make-map-teaser.mts
 *
 * puis `./gradlew :tools:importBrandAssets` dans `android/`.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";

const backend = process.cwd();
const repo = join(backend, "..");
const sharp = createRequire(join(backend, "package.json"))("sharp");
const { renderFramedMapSvg } = await import(join(backend, "src/services/mapSvg.ts"));

const MER = "#AFD2F0"; // MemoBookColor.outline
const TERRE = "#FFFCF8"; // MemoBookColor.surface
const VERT = "#28654B"; // MemoBookColor.action
const ENCRE = "#2D231A"; // MemoBookColor.ink

const LARGEUR = 300;
const HAUTEUR = 330;

const detail = JSON.parse(readFileSync(join(repo, "assets/maps/detail/GR.json"), "utf8"));
const iles = [
  { label: "", lat: 37.45, lon: 25.36 },
  { label: "", lat: 37.03, lon: 25.17 },
  { label: "", lat: 37.06, lon: 25.5 },
  { label: "", lat: 36.4, lon: 25.45 },
];

const svg: string = renderFramedMapSvg(
  { GR: detail },
  { cadre: [24.55, 36.35, 26.1, 37.6], regions: ["GR"], points: iles, widthPt: LARGEUR, heightPt: HAUTEUR },
);
const cotes = [...svg.matchAll(/<path d="([^"]+)" fill="rgba/g)].map((m) => m[1]!).join("");
const pointes = [...svg.matchAll(/<path d="M([\d.-]+) ([\d.-]+) c-3\.4/g)].map((m) => [Number(m[1]), Number(m[2])] as const);
if (!cotes || pointes.length !== iles.length) throw new Error("Le moteur de cartes a changé de dessin.");

// Une courbe par traversée, bombée du même côté : une route en mer, pas une règle.
const trajet = pointes
  .slice(1)
  .map(([x, y], i) => {
    const [a, b] = pointes[i]!;
    const [dx, dy] = [x - a, y - b];
    return `M${a} ${b}Q${(a + x) / 2 + dy * 0.28} ${(b + y) / 2 - dx * 0.28} ${x} ${y}`;
  })
  .join("");
const epingles = pointes
  .map(
    ([x, y]) =>
      `<g transform="translate(${x} ${y}) scale(2.1)"><path d="M0 0c-3.4-4.6-5.2-6.8-5.2-9.4a5.2 5.2 0 1 1 10.4 0c0 2.6-1.8 4.8-5.2 9.4Z" ` +
      `fill="${VERT}" stroke="${TERRE}" stroke-width="0.9"/><circle cy="-9.4" r="1.9" fill="${TERRE}"/></g>`,
  )
  .join("");

const dessin =
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${LARGEUR} ${HAUTEUR}" width="${LARGEUR}" height="${HAUTEUR}">` +
  `<rect width="${LARGEUR}" height="${HAUTEUR}" fill="${MER}"/>` +
  // Les hauts-fonds : deux halos clairs autour des côtes, comme sur une carte marine.
  `<path d="${cotes}" fill="none" stroke="${TERRE}" stroke-opacity="0.22" stroke-width="22" stroke-linejoin="round"/>` +
  `<path d="${cotes}" fill="none" stroke="${TERRE}" stroke-opacity="0.3" stroke-width="10" stroke-linejoin="round"/>` +
  `<path d="${cotes}" fill="${TERRE}" stroke="${VERT}" stroke-width="1.4" stroke-linejoin="round"/>` +
  `<path d="${trajet}" fill="none" stroke="${ENCRE}" stroke-width="2.2" stroke-dasharray="0.1 5.4" stroke-linecap="round"/>` +
  `${epingles}</svg>`;

const sortie = join(repo, "ios/Modules/Sources/MemoBookDesign/Resources/MemoBookAssets.xcassets/IllustrationMapTeaser.imageset");
mkdirSync(sortie, { recursive: true });
await sharp(Buffer.from(dessin), { density: 72 * 4 })
  .resize(LARGEUR * 4, HAUTEUR * 4)
  .flatten({ background: MER })
  .png({ palette: true, colours: 64 })
  .toFile(join(sortie, "IllustrationMapTeaser.png"));
writeFileSync(
  join(sortie, "Contents.json"),
  JSON.stringify({ images: [{ filename: "IllustrationMapTeaser.png", idiom: "universal" }], info: { author: "xcode", version: 1 } }, null, 2) + "\n",
);
console.log("IllustrationMapTeaser.png");
