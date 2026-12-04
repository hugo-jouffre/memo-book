#!/usr/bin/env tsx
/**
 * Fabrique `MemoBook Generator/public/validateur-payload.js` depuis
 * `src/services/payloadValidator.ts`.
 *
 *   npm run validateur:build            régénère le fichier
 *   npm run validateur:build -- --check vérifie seulement qu'il est à jour
 *
 * ## Pourquoi
 *
 * Le carnet se compose **aux deux bouts** : le back-end (`jobs/structure.ts`)
 * appelle `validatePayload` et refuse un payload hors barème ; l'atelier, lui,
 * compose et envoie à APITemplate **sans aucune validation**. Les deux
 * composeurs n'avaient donc pas les mêmes règles, et ça s'est vu : le carnet
 * de Gaëlle porte une étape de 2 826 signes — au-dessus du plafond absolu de
 * 2 300 — qui a produit trois pages de fourre-tout hors chronologie, plus
 * quatre étapes de taille S ou M étalées sur deux pages. Le relevé est dans
 * `docs/revue-carnet-gaelle.md`.
 *
 * Même raisonnement et même forme que `build-ratio-photos.ts` : la source est
 * unique, la copie n'est pas éditable à la main, et
 * `test/validateurPayloadAtelier.test.ts` vérifie qu'elle est à jour.
 *
 * ## Le schéma est inliné
 *
 * `payloadValidator.ts` charge le JSON Schema depuis
 * `gpt_image_schema.yaml`, lu sur le disque par `lib/templates.ts`. Le
 * navigateur n'a pas de disque : le schéma est donc résolu **ici**, à la
 * génération, et injecté dans le bundle à la place du module de chargement.
 * Régénérer après toute modification du YAML — le test le rappelle.
 *
 * ## Minifié, contrairement à `ratio-photos.js`
 *
 * Le fichier du ratio est gardé lisible parce qu'on le relit quand une mise en
 * page surprend. Celui-ci embarque Ajv : il est illisible de toute façon, et le
 * garder en clair quadruplerait le poids d'un fichier publié sur GitHub Pages.
 * La source se lit dans `payloadValidator.ts`.
 */
import { build } from "esbuild";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { loadPayloadSchema } from "../src/lib/templates.js";

const SOURCE = resolve(import.meta.dirname, "../src/services/payloadValidator.ts");
const CIBLE = resolve(
  import.meta.dirname,
  "../../MemoBook Generator/public/validateur-payload.js",
);

const EN_TETE = `/*
 * Validation du payload de carnet — le barème des tailles d'étape, les
 * capacités par layout, et les règles éditoriales de LAYOUT_KB.
 *
 * ⚠️ FICHIER GÉNÉRÉ. Ne pas éditer à la main : il est fabriqué depuis
 * \`backend/src/services/payloadValidator.ts\` par \`npm run validateur:build\`,
 * et \`backend/test/validateurPayloadAtelier.test.ts\` échoue s'il n'est pas à
 * jour. Le JSON Schema y est inliné depuis \`gpt_image_schema.yaml\` :
 * régénérer aussi après une modification du YAML.
 *
 * L'atelier est publié seul sur GitHub Pages : il ne peut pas importer le
 * back-end, et il n'a pas d'étape de construction. Mais il compose le même
 * carnet, et doit donc refuser exactement ce que le back-end refuse — sans
 * quoi une étape hors barème part à l'impression par un chemin et pas par
 * l'autre.
 *
 * Le barème, les capacités mesurées et les règles sont documentés dans le
 * fichier source et dans
 * \`MemoBook Generator/templates/travel-journal/LAYOUT_KB.md\`.
 */
`;

const PIED = `
// UMD : \`require()\` sous Node (tests du back-end), \`window.ValidateurPayload\`
// dans l'atelier. Même forme que \`ratio-photos.js\` et \`partage.js\`.
if (typeof module !== "undefined" && module.exports) module.exports = ValidateurPayload;
else if (typeof window !== "undefined") window.ValidateurPayload = ValidateurPayload;
`;

/** Le module compilé, en IIFE UMD attachée à `ValidateurPayload`. */
export async function construire(): Promise<string> {
  // Résolu ici, pendant que le disque est encore accessible.
  const schema = loadPayloadSchema();

  const { outputFiles } = await build({
    entryPoints: [SOURCE],
    bundle: true,
    write: false,
    format: "iife",
    globalName: "ValidateurPayload",
    platform: "browser",
    target: "es2020",
    charset: "utf8",
    legalComments: "none",
    minify: true,
    plugins: [
      {
        name: "schema-inline",
        setup(build) {
          // `lib/templates.ts` lit le YAML sur le disque : on le remplace par
          // le schéma déjà résolu. Rien d'autre de ce module n'est importé par
          // le validateur — si ça change, la compilation le dira.
          build.onResolve({ filter: /lib\/templates(\.js)?$/ }, () => ({
            path: "schema-inline:templates",
            namespace: "schema-inline",
          }));
          build.onLoad({ filter: /.*/, namespace: "schema-inline" }, () => ({
            contents: `export const SCHEMA_INLINE = ${JSON.stringify(schema)};
export function loadPayloadSchema() { return SCHEMA_INLINE; }`,
            loader: "js",
          }));
        },
      },
    ],
  });

  return `${EN_TETE}${outputFiles[0]!.text}${PIED}`;
}

// Le test importe `construire` : sans cette garde, le corps du module
// s'exécuterait à l'import et réécrirait la cible, si bien que le test de
// péremption se comparerait à un fichier qu'il vient d'écrire — il ne pourrait
// jamais échouer. (`build-ratio-photos.ts` a ce défaut.)
const lanceEnScript =
  process.argv[1] !== undefined &&
  resolve(process.argv[1]).endsWith("build-payload-validator.ts");

if (!lanceEnScript) {
  // Importé : on n'expose que `construire`.
} else {
const attendu = await construire();
if (process.argv.includes("--check")) {
  let actuel = "";
  try {
    actuel = readFileSync(CIBLE, "utf8");
  } catch {
    console.error(`${CIBLE} est absent. Lance : npm run validateur:build`);
    process.exit(1);
  }
  if (actuel !== attendu) {
    console.error(
      `${CIBLE} n'est pas à jour avec payloadValidator.ts. Lance : npm run validateur:build`,
    );
    process.exit(1);
  }
  console.log("validateur-payload.js est à jour.");
} else {
  writeFileSync(CIBLE, attendu);
  console.log(`${CIBLE} régénéré (${attendu.length} octets).`);
}
}
