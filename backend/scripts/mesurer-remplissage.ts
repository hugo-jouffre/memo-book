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
  mesurerPage,
  SEUILS,
  verifierPlancher,
  type MesurePage,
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
const mesures: MesurePage[] = [];
for (let i = 0; i < nombre; i += 1) {
  const capture = await page.locator(".page").nth(i).screenshot({ animations: "disabled" });
  const png = PNG.sync.read(capture);
  mesures.push(
    mesurerPage({ width: png.width, height: png.height, data: png.data }, i + 1, classes[i]),
  );
}
await browser.close();

const anomalies = verifierPlancher(mesures);
const fautives = new Set(anomalies.map((a) => a.page));

console.log(`\n${nombre} pages mesurées, profil ${values.profile}.\n`);
console.log("  page  rôle        remplissage   vide int.   bas vide   encre G");
for (const m of mesures) {
  const marque = fautives.has(m.page) ? "✗" : m.role === "etape" ? " " : "·";
  console.log(
    `${marque} ${String(m.page).padStart(4)}  ${m.role.padEnd(10)} ${`${m.remplissagePct} %`.padStart(11)} ` +
      `${`${m.videInterieurPct} %`.padStart(11)} ${`${m.basDePageVidePct} %`.padStart(10)} ` +
      `${`${m.encreGauchePct} %`.padStart(9)}`,
  );
}

const etapes = mesures.filter((m) => m.role === "etape");
const moyenne = etapes.reduce((s, m) => s + m.remplissagePct, 0) / (etapes.length || 1);
console.log(
  `\n  ${etapes.length} pages d'étape jugées sur ${mesures.length} — remplissage moyen ${moyenne.toFixed(1)} %`,
);
console.log("  (· = page de structure, hors des bornes par nature)");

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
