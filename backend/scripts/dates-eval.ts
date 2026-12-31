#!/usr/bin/env tsx
/**
 * Le banc des dates (T337-C) : « hier », « le lendemain », « mardi ».
 *
 *   npm run dates:eval                      montre les exemples, n'appelle personne
 *   npm run dates:eval -- --payer           lance le modèle, et note chaque date
 *   npm run dates:eval -- --payer --only lendemain
 *   npm run dates:eval -- --payer --model claude-opus-5-5
 *
 * Il ne lance que le **relevé**, le second appel de la rédaction : c'est lui
 * qui rend `livedFrom` et `livedTo`. Le texte n'est donc jamais rédigé, et un
 * passage coûte bien moins que `redaction:eval`. Il se paie quand même : sans
 * `--payer`, aucun appel ne part.
 *
 * Comme les autres bancs, **ce n'est pas un test** : le modèle n'entre pas en
 * CI. Rien n'est écrit en base ; le rapport va dans `.redaction-eval/`.
 */
import Anthropic from "@anthropic-ai/sdk";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import type { Logger } from "pino";
import type { ModelUsageLine } from "../src/services/modelUsage.js";
import { AnthropicRedactor } from "../src/services/redaction.js";
import {
  inputOf,
  verdictDeLaDate,
  type DateExample,
  type DateScene,
  type DateVerdict,
  type LivedPair,
} from "./datesDuBanc.js";

const here = dirname(fileURLToPath(import.meta.url));
const SCENE_PATH = resolve(here, "../test/fixtures/redaction/dates.json");
const OUT_DIR = resolve(here, "../.redaction-eval");
/** Le premier appel écrit le cache des règles ; les suivants, par paquets, le relisent. */
const AT_ONCE = 4;

const { values } = parseArgs({
  options: {
    payer: { type: "boolean", default: false },
    only: { type: "string" },
    model: { type: "string", default: process.env.ANTHROPIC_REDACTION_MODEL ?? "claude-opus-5-6" },
  },
});

interface Line {
  example: DateExample;
  got: LivedPair | null;
  verdict: DateVerdict | "échec";
  error: string | null;
}

const said = (days: LivedPair | null): string =>
  !days?.livedFrom ? "aucune" : days.livedTo ? `${days.livedFrom} → ${days.livedTo}` : days.livedFrom;

async function main(): Promise<void> {
  const scene = JSON.parse(await readFile(SCENE_PATH, "utf8")) as DateScene;
  const examples = scene.examples.filter((example) => !values.only || example.id.includes(values.only));
  if (examples.length === 0) throw new Error(`Aucun exemple ne contient « ${values.only} ».`);

  if (!values.payer) {
    for (const example of examples) console.log(`${example.id} — attendu : ${said(example.expected)}\n  ${example.why}`);
    console.log(`\n${examples.length} exemples. Rien n'a été envoyé : ajoute --payer pour lancer ${values.model}.`);
    return;
  }
  if (!process.env.ANTHROPIC_API_KEY) throw new Error("ANTHROPIC_API_KEY est vide : le banc a besoin du vrai modèle.");

  const usages: ModelUsageLine[] = [];
  const compteur = { info: (line: ModelUsageLine) => usages.push(line), warn: () => {} } as unknown as Logger;
  const redactor = new AnthropicRedactor(new Anthropic(), values.model, compteur);

  const judge = async (example: DateExample): Promise<Line> => {
    try {
      const { livedFrom, livedTo } = await redactor.relever(inputOf(scene, example), example.transcript);
      const got = { livedFrom, livedTo };
      return { example, got, verdict: verdictDeLaDate(example.expected, got), error: null };
    } catch (cause) {
      return { example, got: null, verdict: "échec", error: cause instanceof Error ? cause.message : String(cause) };
    }
  };

  const lines: Line[] = [await judge(examples[0]!)];
  for (let start = 1; start < examples.length; start += AT_ONCE) {
    lines.push(...(await Promise.all(examples.slice(start, start + AT_ONCE).map(judge))));
  }

  const count = (verdict: Line["verdict"]) => lines.filter((line) => line.verdict === verdict).length;
  const total = (key: "inputTokens" | "outputTokens" | "cacheReadTokens" | "cacheWriteTokens") =>
    usages.reduce((sum, usage) => sum + usage[key], 0);
  const report = [
    `# ${scene.name} — ${values.model}`,
    "",
    `**${count("juste")} justes sur ${lines.length}** · ${count("manquée")} manquées · ` +
      `${count("inventée")} inventées · ${count("fausse")} fausses · ${count("échec")} échecs`,
    "",
    "| Exemple | Attendu | Rendu | Verdict |",
    "|---|---|---|---|",
    ...lines.map(
      (line) =>
        `| ${line.example.id} | ${said(line.example.expected)} | ${line.error ?? said(line.got)} | ${line.verdict} |`,
    ),
    "",
    `Jetons : ${total("inputTokens")} lus, ${total("cacheReadTokens")} relus du cache, ` +
      `${total("cacheWriteTokens")} mis en cache, ${total("outputTokens")} écrits.`,
  ].join("\n");

  await mkdir(OUT_DIR, { recursive: true });
  const path = resolve(OUT_DIR, `dates-${new Date().toISOString().replace(/[:.]/g, "-")}.md`);
  await writeFile(path, `${report}\n`);
  console.log(`${report}\n\nRapport : ${path}`);
}

main().catch((cause: unknown) => {
  console.error(cause instanceof Error ? cause.message : cause);
  process.exitCode = 1;
});
