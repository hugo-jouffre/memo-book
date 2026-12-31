#!/usr/bin/env tsx
/**
 * Le banc des étapes (T337-D2) : ce récit ouvre-t-il une étape, ou en
 * complète-t-il une — et laquelle ?
 *
 *   npm run etapes:eval                     montre les exemples, n'appelle personne
 *   npm run etapes:eval -- --payer          lance le modèle, et note chaque réponse
 *   npm run etapes:eval -- --payer --only oubli
 *
 * ⚠️ Il lance la **rédaction du récit**, le plus cher des deux appels : c'est
 * elle qui rend `completesStep`. Sans `--payer`, aucun appel ne part. Il dit
 * aussi si Anthropic accepte encore le format de réponse, qui a déjà mis toutes
 * les rédactions à terre (`RECIT_KEYS`).
 *
 * Rien n'est écrit en base ; le rapport va dans `.redaction-eval/`.
 */
import Anthropic from "@anthropic-ai/sdk";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import type { Logger } from "pino";
import type { ModelUsageLine } from "../src/services/modelUsage.js";
import { AnthropicRedactor, type RedactionEffort } from "../src/services/redaction.js";
import { stepInputOf, verdictDeLEtape, type StepExample, type StepScene, type StepVerdict } from "./etapesDuBanc.js";

const here = dirname(fileURLToPath(import.meta.url));
const SCENE_PATH = resolve(here, "../test/fixtures/redaction/etapes.json");
const OUT_DIR = resolve(here, "../.redaction-eval");
/** Le premier appel écrit le cache des règles ; les suivants, par paquets, le relisent. */
const AT_ONCE = 4;

const { values } = parseArgs({
  options: {
    payer: { type: "boolean", default: false },
    only: { type: "string" },
    model: { type: "string", default: process.env.ANTHROPIC_REDACTION_MODEL ?? "claude-opus-5" },
    // Celui du serveur par défaut (`src/env.ts`), pas celui de la classe : on juge ce qui tourne.
    effort: { type: "string", default: process.env.ANTHROPIC_REDACTION_EFFORT ?? "medium" },
  },
});

interface Line {
  example: StepExample;
  got: number | null;
  verdict: StepVerdict | "échec";
  error: string | null;
}

const said = (step: number | null) => (step ? `étape ${step}` : "nouvelle étape");

async function main(): Promise<void> {
  const scene = JSON.parse(await readFile(SCENE_PATH, "utf8")) as StepScene;
  const examples = scene.examples.filter((example) => !values.only || example.id.includes(values.only));
  if (examples.length === 0) throw new Error(`Aucun exemple ne contient « ${values.only} ».`);

  if (!values.payer) {
    for (const example of examples) console.log(`${example.id} — attendu : ${said(example.expected)}\n  ${example.why}`);
    console.log(`\n${examples.length} exemples. Rien n'a été envoyé : ajoute --payer pour lancer ${values.model}, effort ${values.effort}.`);
    return;
  }
  if (!process.env.ANTHROPIC_API_KEY) throw new Error("ANTHROPIC_API_KEY est vide : le banc a besoin du vrai modèle.");

  const usages: ModelUsageLine[] = [];
  const compteur = { info: (line: ModelUsageLine) => usages.push(line), warn: () => {} } as unknown as Logger;
  const redactor = new AnthropicRedactor(new Anthropic(), values.model, compteur, values.effort as RedactionEffort);

  const judge = async (example: StepExample): Promise<Line> => {
    try {
      const { completesStep: got } = await redactor.raconter(stepInputOf(scene, example));
      return { example, got, verdict: verdictDeLEtape(example.expected, got), error: null };
    } catch (cause) {
      return { example, got: null, verdict: "échec", error: cause instanceof Error ? cause.message : String(cause) };
    }
  };

  // Le premier seul : si le format est refusé, on s'arrête là sans payer la suite.
  const lines: Line[] = [await judge(examples[0]!)];
  if (lines[0]!.error) throw new Error(lines[0]!.error);
  for (let start = 1; start < examples.length; start += AT_ONCE) {
    lines.push(...(await Promise.all(examples.slice(start, start + AT_ONCE).map(judge))));
  }

  const count = (verdict: Line["verdict"]) => lines.filter((line) => line.verdict === verdict).length;
  const total = (key: "inputTokens" | "outputTokens" | "cacheReadTokens" | "cacheWriteTokens") =>
    usages.reduce((sum, usage) => sum + usage[key], 0);
  const report = [
    `# ${scene.name} — ${values.model}, effort ${values.effort}`,
    "",
    `**${count("juste")} justes sur ${lines.length}** · ${count("manquée")} manquées · ` +
      `${count("à tort")} à tort · ${count("mauvaise étape")} mauvaises étapes · ${count("échec")} échecs`,
    "",
    "| Exemple | Attendu | Rendu | Verdict |",
    "|---|---|---|---|",
    ...lines.map(
      (line) => `| ${line.example.id} | ${said(line.example.expected)} | ${line.error ?? said(line.got)} | ${line.verdict} |`,
    ),
    "",
    `Jetons : ${total("inputTokens")} lus, ${total("cacheReadTokens")} relus du cache, ` +
      `${total("cacheWriteTokens")} mis en cache, ${total("outputTokens")} écrits.`,
  ].join("\n");

  await mkdir(OUT_DIR, { recursive: true });
  const path = resolve(OUT_DIR, `etapes-${new Date().toISOString().replace(/[:.]/g, "-")}.md`);
  await writeFile(path, `${report}\n`);
  console.log(`${report}\n\nRapport : ${path}`);
}

main().catch((cause: unknown) => {
  console.error(cause instanceof Error ? cause.message : cause);
  process.exitCode = 1;
});
