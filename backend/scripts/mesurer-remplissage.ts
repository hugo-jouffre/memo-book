#!/usr/bin/env tsx
/**
 * Mesure le remplissage de chaque page d'un carnet composé, et applique le
 * plancher.
 *
 *   npm run plancher                       sur l'échantillon du gabarit
 *   npm run plancher -- --data c.json      sur un payload
 *   npm run plancher -- --profile preview  fond crème au lieu du blanc
 *   npm run plancher -- --rapport          mesure et affiche, sans échouer
 *
 * Code de retour 1 si une page enfreint une borne, pour l'enchaîner dans un
 * `make` ou une CI.
 *
 * ## Pourquoi un contrôle de plus
 *
 * `payloadValidator.ts` compte des signes **avant** composition, et il a
 * raison de le faire : c'est rapide et ça bloque l'essentiel. Mais il ne voit
 * pas la page. Les douze pages du carnet de Gaëlle qui occupent moins de 22 %
 * de leur surface passent toutes son barème sans un mot : elles sont conformes
 * au compte et vides à l'œil (`docs/revue-carnet-gaelle.md`, contrôle B1).
 *
 * ## Pourquoi des captures de `.page`, pas une rastérisation du PDF
 *
 * Le même choix que `test/visual` : c'est le chemin de peinture de
 * l'impression, sans faire entrer poppler dans l'équation — `pdftoppm` est
 * absent de beaucoup de postes, et `render-local.ts` le contourne déjà.
 */
import { existsSync, readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { resolve } from "node:path";
import { PNG } from "pngjs";
import { loadNamedPayload, loadSamplePayload } from "../src/lib/templates.js";
import { installOfflineRouting, renderTemplateToHtml, settle } from "../src/services/bookPdf.js";
import {
  mesurerGeometrie,
  mesurerPage,
  SEUILS,
  verifierPlancher,
  type MesurePage,
  type Rect,
} from "../src/services/remplissage.js";

const { values } = parseArgs({
  options: {
    data: { type: "string" },
    payload: { type: "string" },
    profile: { type: "string", default: "print" },
    rapport: { type: "boolean", default: false },
    strict: { type: "boolean", default: false },
    help: { type: "boolean", default: false },
  },
});

if (values.help) {
  console.log(
    [
      "Mesure le remplissage page par page et applique le plancher.",
      "",
      "  --data <fichier>   payload JSON (défaut : l'échantillon du gabarit)",
      "  --payload <nom>    un échantillon nommé de samples/ (ex. showcase)",
      "  --profile <p>      print (défaut) ou preview",
      "  --rapport          affiche sans jamais faire échouer",
      "  --strict           fait échouer aussi sur les signaux",
      "",
      `Bornes : plancher ${SEUILS.plancherPct} %, vide intérieur ${SEUILS.videInterieurMaxPct} %,`,
      `bas de page vide ${SEUILS.basDePageVideMaxPct} %,`,
      `double page ${SEUILS.doubleMinPct} à ${SEUILS.doubleMaxPct} %.`,
    ].join("\n"),
  );
  process.exit(0);
}

const { chromium } = await import("playwright-core");
const ARGS = ["--font-render-hinting=none", "--force-color-profile=srgb", "--hide-scrollbars"];

/**
 * Le Chromium de Playwright s'il est installé, le Chrome du poste sinon.
 *
 * Le repli est volontaire : `test/visual` a besoin du Chromium exact, parce
 * qu'il compare des pixels à des références. Ici on mesure une **surface**, et
 * deux versions de moteur ne la déplacent pas d'un point. Exiger
 * `playwright install` pour ça ferait sauter le contrôle sur la moitié des
 * postes — un contrôle qu'on saute ne sert à rien.
 */
async function lancerNavigateur() {
  if (existsSync(chromium.executablePath())) return chromium.launch({ args: ARGS });
  try {
    return await chromium.launch({ args: ARGS, channel: "chrome" });
  } catch {
    console.error(
      "Aucun navigateur : ni le Chromium de Playwright (`npx playwright install chromium`),\n" +
        "ni un Chrome installé sur le poste. Sans rendu, il n'y a pas de page à mesurer.",
    );
    process.exit(1);
  }
}

const payload = values.data
  ? (JSON.parse(readFileSync(resolve(values.data), "utf8")) as Record<string, unknown>)
  : values.payload
    ? loadNamedPayload(values.payload)
    : loadSamplePayload();

const browser = await lancerNavigateur();
const context = await browser.newContext({
  deviceScaleFactor: 1,
  locale: "fr-FR",
  timezoneId: "UTC",
  colorScheme: "light",
  reducedMotion: "reduce",
});
// Sans routage hors ligne, une machine qui atteint le CDN et une machine qui
// ne l'atteint pas ne mesurent pas la même page.
await installOfflineRouting(context);
const page = await context.newPage();
await page.emulateMedia({ media: "print" });
await page.setContent(
  renderTemplateToHtml({ payload, profile: values.profile as "print" | "preview" }),
  { waitUntil: "load" },
);
await settle(page);

const nombre = await page.locator(".page").count();
// Les classes disent le rôle de chaque page : seules les pages d'étape sont
// jugées. Le colophon est vide par construction.
const classes: string[] = await page
  .locator(".page")
  .evaluateAll((elements: Element[]) => elements.map((e) => (e as HTMLElement).className));
/**
 * Les rectangles qui portent le contenu d'une planche, relevés dans le DOM.
 *
 * `.mb-photo` est l'emplacement d'une photo — et aussi celui du post-it de fun
 * fact, qui prend la place d'une photo et porte la même classe
 * (`mb-photo--fun-fact`). `.mb-photowall__header` est le bandeau jour · lieu ·
 * date de la planche qui ouvre une étape. Les stickers et le tracé pointillé
 * n'en sont pas : ils se posent **dans** le blanc que laissent les photos, les
 * compter reviendrait à dire qu'une page décorée est une page pleine.
 */
const GEOMETRIE_PLANCHE = ".mb-photo, .mb-photowall__header";

const boites: { page: Rect; elements: Rect[] }[] = await page
  .locator(".page")
  .evaluateAll(
    (elements: Element[], selecteur: string) =>
      elements.map((e) => {
        const r = e.getBoundingClientRect();
        return {
          page: { x: r.x, y: r.y, largeur: r.width, hauteur: r.height },
          elements: [...e.querySelectorAll(selecteur)].map((c) => {
            const b = c.getBoundingClientRect();
            return { x: b.x, y: b.y, largeur: b.width, hauteur: b.height };
          }),
        };
      }),
    GEOMETRIE_PLANCHE,
  );

/**
 * Le décor : les autocollants et le tracé pointillé qui les relie.
 *
 * Ils se posent **dans** le blanc que laissent le texte et les photos — c'est
 * leur rôle. Mais ils ne continuent pas le récit, et une page qui s'arrête à
 * mi-hauteur ne s'arrête pas moins parce qu'une rose des vents occupe le bas.
 * Les deux mesures de vide se lisent donc sur la page sans eux.
 */
const DECOR = ".mb-sticker, .mb-path";

const aDuDecor: boolean[] = await page
  .locator(".page")
  .evaluateAll((elements: Element[], sel: string) => elements.map((e) => e.querySelector(sel) !== null), DECOR);

const captures: Buffer[] = [];
for (let i = 0; i < nombre; i += 1) {
  captures.push(await page.locator(".page").nth(i).screenshot({ animations: "disabled" }));
}

// `visibility` et non `display` : le décor disparaît sans que rien ne bouge.
// Avec `display: none`, la page se recomposerait et on mesurerait une autre
// page que celle qui s'imprime.
await page.addStyleTag({ content: `${DECOR} { visibility: hidden !important; }` });
const sansDecor: (Buffer | null)[] = [];
for (let i = 0; i < nombre; i += 1) {
  sansDecor.push(
    aDuDecor[i] ? await page.locator(".page").nth(i).screenshot({ animations: "disabled" }) : null,
  );
}

const mesures: MesurePage[] = [];
for (let i = 0; i < nombre; i += 1) {
  const png = PNG.sync.read(captures[i]!);
  const nu = sansDecor[i] ? PNG.sync.read(sansDecor[i]!) : null;
  const encre = mesurerPage(
    { width: png.width, height: png.height, data: png.data },
    i + 1,
    classes[i],
    nu ? { width: nu.width, height: nu.height, data: nu.data } : undefined,
  );
  // Sur une planche, la luminance ment : une photo lisse ne se distingue pas
  // du papier, et la page mesure 0 % alors qu'elle est pleine. La géométrie
  // des photos répond à la même question, exactement. Sans rectangle à
  // mesurer, on garde l'encre plutôt que de prétendre que la page est vide.
  const geo = boites[i];
  mesures.push(
    encre.planche && geo && geo.elements.length > 0
      ? { ...encre, ...mesurerGeometrie(geo.page, geo.elements), mesurePar: "geometrie" }
      : encre,
  );
}
await browser.close();

const anomalies = verifierPlancher(mesures);
const fautives = new Set(anomalies.map((a) => a.page));

console.log(`\n${nombre} pages mesurées, profil ${values.profile}.\n`);
console.log("  page  rôle        remplissage   vide int.   bas vide   encre G");
for (const m of mesures) {
  const marque = fautives.has(m.page) ? "✗" : m.role === "etape" ? " " : "·";
  const source = m.mesurePar === "geometrie" ? "▣" : " ";
  console.log(
    `${marque} ${String(m.page).padStart(4)}  ${m.role.padEnd(10)} ${`${m.remplissagePct} %`.padStart(11)}${source}` +
      `${`${m.videInterieurPct} %`.padStart(10)} ${`${m.basDePageVidePct} %`.padStart(10)} ` +
      `${`${m.encreGauchePct} %`.padStart(9)}`,
  );
}

const etapes = mesures.filter((m) => m.role === "etape");
const moyenne = etapes.reduce((s, m) => s + m.remplissagePct, 0) / (etapes.length || 1);
console.log(
  `\n  ${etapes.length} pages d'étape jugées sur ${mesures.length} — remplissage moyen ${moyenne.toFixed(1)} %`,
);
console.log("  (· = page de structure, hors des bornes par nature)");
if (mesures.some((m) => m.mesurePar === "geometrie")) {
  console.log(
    "  (▣ = planche de photos, mesurée à la géométrie : sur une photo lisse,\n" +
      "   la luminance ne distingue pas l'image du papier)",
  );
}

if (anomalies.length === 0) {
  console.log("  Aucune page hors des bornes.\n");
  process.exit(0);
}

const bloquants = anomalies.filter((a) => a.gravite === "bloquant");
const signaux = anomalies.filter((a) => a.gravite === "signal");

for (const [titre, lot] of [
  ["bloquant", bloquants],
  ["signal", signaux],
] as const) {
  if (lot.length === 0) continue;
  console.log(`\n${lot.length} ${titre}${lot.length > 1 ? "s" : ""} :\n`);
  for (const a of lot) {
    console.log(`  ${a.page ? `p.${a.page}` : "—"} [${a.regle}] ${a.message}`);
  }
}

if (bloquants.length === 0 && !values.strict) {
  console.log(
    "\n  Rien de bloquant. Les signaux sont des pages maigres, pas cassées :\n" +
      "  `--strict` les fait échouer aussi.\n",
  );
}
console.log("");
process.exit(values.rapport ? 0 : bloquants.length > 0 || values.strict ? 1 : 0);
