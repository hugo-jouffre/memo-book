import { describe, expect, it } from "vitest";
import type { Env } from "../env.js";
import { finalTextOf, parseCoherenceSheet, quizHistoryOf } from "../jobs/redact.js";
import { loadWritingRules } from "../lib/templates.js";
import {
  DOUBT_MAX_CHARS,
  EMPTY_COHERENCE_SHEET,
  FakeRedactor,
  MAX_MOMENTS,
  buildRedactionPrompt,
  firstUnwrittenName,
  createRedactor,
  parseDoubts,
  parseMoments,
  parseNamesToConfirm,
  withinFunFactLimit,
  withinQuizLimits,
  type RedactionInput,
} from "./redaction.js";
import { STEP_SIZES } from "./payloadValidator.js";
import pino from "pino";

/**
 * Le prompt système de la rédaction est le fichier de règles du dépôt. Si le
 * chemin casse — dossier déplacé, back-end lancé hors du monorepo — l'agent
 * rédigerait sans aucune consigne, et personne ne s'en apercevrait avant de
 * lire le carnet imprimé.
 */

/**
 * Un logger qui n'écrit rien : le compteur de jetons (`logModelUsage`) est
 * obligatoire dans le constructeur, et ce qu'il écrit n'est pas l'objet de ces
 * tests.
 */
const muet = pino({ level: "silent" });

describe("loadWritingRules", () => {
  it("charge agents/agent-transcription.md", () => {
    const rules = loadWritingRules();

    expect(rules).toContain("Agent Transcription");
    expect(rules.length).toBeGreaterThan(2000);
  });

  it("porte les règles sur lesquelles le carnet est jugé", () => {
    const rules = loadWritingRules();

    // Une par grande section : leur disparition silencieuse est exactement ce
    // qu'on veut voir échouer ici.
    expect(rules).toContain("Comprendre avant d'écrire");
    expect(rules).toContain("Les erreurs de transcription");
    expect(rules).toContain("fiche de cohérence");
    expect(rules).toContain("en revanche");
    expect(rules).toContain("`doubts`");
  });

  it("tient le même plafond de paragraphe que la validation du carnet", () => {
    // 420 dans le prompt, 379 à la validation : c'est ce désaccord qui coupait
    // des paragraphes au milieu d'une phrase (02/10/2026).
    expect(loadWritingRules()).toContain(`${STEP_SIZES.S.max} caractères`);
  });
});

describe("FakeRedactor", () => {
  const baseInput = {
    memo: {
      title: "Colombie",
      subtitle: null,
      authors: "Claire et Augustin",
      theme: "voyage",
      styleKey: null,
    },
    entry: {
      transcript: "",
      capturedAt: new Date("2026-04-12T09:00:00Z"),
      placeLabel: "Bogotá",
    },
    coherenceSheet: EMPTY_COHERENCE_SHEET,
    previous: [],
  };

  it("retire les tics d'oral sans toucher au reste", async () => {
    const result = await new FakeRedactor().redact({
      ...baseInput,
      entry: {
        ...baseInput.entry,
        transcript: "euh du coup on est arrivés à Bogotá, en fait la ville est perchée.",
      },
    });

    expect(result.text).toBe("On est arrivés à Bogotá, la ville est perchée.");
  });

  it("ne perd pas la fiche de cohérence qu'on lui confie", async () => {
    const sheet = {
      ...EMPTY_COHERENCE_SHEET,
      people: [{ canonicalName: "Maÿlis", notes: "sa sœur" }],
    };

    const result = await new FakeRedactor().redact({
      ...baseInput,
      entry: { ...baseInput.entry, transcript: "Une journée tranquille." },
      coherenceSheet: sheet,
    });

    expect(result.coherenceSheet).toEqual(sheet);
  });

  it("respecte la limite de 420 caractères par paragraphe", async () => {
    const result = await new FakeRedactor().redact({
      ...baseInput,
      entry: { ...baseInput.entry, transcript: "Bogotá, ".repeat(200) },
    });

    expect(result.text.length).toBeLessThanOrEqual(420);
  });
});

/**
 * La hiérarchie des textes est la règle produit la plus importante du
 * pipeline : ce que l'utilisateur a corrigé au clavier gagne toujours.
 */
describe("finalTextOf", () => {
  /** Un souvenir rédigé, non corrigé, qui garde le texte du modèle. */
  const entry = {
    editedText: null as string | null,
    redactedText: "La version du modèle." as string | null,
    transcript: "euh la version brute" as string | null,
    prefersTranscript: false,
  };

  it("préfère la correction manuelle au texte rédigé", () => {
    expect(finalTextOf({ ...entry, editedText: "Ma version." })).toBe("Ma version.");
  });

  it("retombe sur le texte rédigé sans correction", () => {
    expect(finalTextOf(entry)).toBe("La version du modèle.");
  });

  it("retombe sur la transcription quand la rédaction a échoué", () => {
    expect(finalTextOf({ ...entry, redactedText: null })).toBe("euh la version brute");
  });

  it("renvoie null pour une entrée sans aucun texte", () => {
    expect(
      finalTextOf({ ...entry, redactedText: null, transcript: null }),
    ).toBeNull();
  });

  // **Garder la littérale** (Hugo, 28/10/2026) : c'est elle qui part au
  // carnet, et c'est `finalTextOf` qui le dit à toute la chaîne.
  it("garde la transcription littérale quand on l'a choisie", () => {
    expect(finalTextOf({ ...entry, prefersTranscript: true })).toBe("euh la version brute");
  });

  it("mais la correction au clavier passe devant le choix", () => {
    expect(
      finalTextOf({ ...entry, prefersTranscript: true, editedText: "Ma version." }),
    ).toBe("Ma version.");
  });

  it("et le choix ne vaut rien sans transcription à garder", () => {
    expect(finalTextOf({ ...entry, prefersTranscript: true, transcript: null })).toBe(
      "La version du modèle.",
    );
  });
});

/**
 * **Les moments d'un récit**, relus de façon défensive (Hugo, 28/10/2026).
 * Un modèle peut rendre n'importe quoi, et une proposition douteuse
 * découperait un souvenir sur des mots que personne n'a dits.
 */
describe("parseMoments", () => {
  const transcript =
    "Jeudi on a marché jusqu'au Colisée, il y avait un monde fou. " +
    "Le lendemain on a pris la route du sud, direction Naples.";

  const moments = [
    { title: "Le Colisée bondé", transcript: "Jeudi on a marché jusqu'au Colisée, il y avait un monde fou." },
    { title: "La route du sud", transcript: "Le lendemain on a pris la route du sud, direction Naples." },
  ];

  /** Ce que `parseMoments` rend d'une part qui ne se situe pas dans le temps. */
  const sansDate = (moment: { title: string; transcript: string }) => ({
    ...moment,
    day: null,
    partOfDay: null,
  });

  it("garde une proposition qui cite la transcription", () => {
    expect(parseMoments(moments, transcript)).toEqual(moments.map(sansDate));
  });

  it("refuse une part que personne n'a dite", () => {
    const invented = [moments[0], { title: "Inventé", transcript: "On a dormi sur la plage de Positano." }];
    expect(parseMoments(invented, transcript)).toEqual([]);
  });

  it("garde le jour et le moment de journée que chaque part porte", () => {
    const situes = [
      { ...moments[0]!, day: "2026-04-09", partOfDay: "matin" },
      { ...moments[1]!, day: "2026-04-10", partOfDay: "apres-midi" },
    ];
    expect(parseMoments(situes, transcript)).toEqual(situes);
  });

  it("efface un jour hors du voyage sans jeter le découpage", () => {
    const trip = { startDate: new Date("2026-04-08T00:00:00Z"), endDate: new Date("2026-04-12T00:00:00Z") };
    // L'erreur classique du modèle : l'année en cours pour un voyage passé.
    const derive = [{ ...moments[0]!, day: "2027-04-09" }, { ...moments[1]!, day: "2026-04-10" }];
    const lus = parseMoments(derive, transcript, trip);
    expect(lus).toHaveLength(2);
    expect(lus[0]!.day).toBeNull();
    expect(lus[1]!.day).toBe("2026-04-10");
  });

  it("efface un jour mal formé et un moment de journée inconnu", () => {
    const bancal = [
      { ...moments[0]!, day: "9 avril", partOfDay: "au réveil" },
      { ...moments[1]!, day: 20_260_410, partOfDay: null },
    ];
    expect(parseMoments(bancal, transcript)).toEqual(moments.map(sansDate));
  });

  it("tolère la ponctuation et les espaces d'une citation recollée", () => {
    const requoted = [
      { title: moments[0]!.title, transcript: "jeudi on a marché jusqu'au colisée il y avait un monde fou" },
      { title: moments[1]!.title, transcript: moments[1]!.transcript },
    ];
    expect(parseMoments(requoted, transcript)).toHaveLength(2);
  });

  it("refuse une seule part : découper en un, c'est ne pas découper", () => {
    expect(parseMoments([moments[0]], transcript)).toEqual([]);
  });

  it("refuse au-delà du maximum", () => {
    const tooMany = Array.from({ length: MAX_MOMENTS + 1 }, () => moments[0]);
    expect(parseMoments(tooMany, transcript)).toEqual([]);
  });

  it("refuse une part sans titre ou sans texte", () => {
    expect(parseMoments([{ title: "", transcript: moments[0]!.transcript }, moments[1]], transcript)).toEqual([]);
    expect(parseMoments([{ title: "Un titre", transcript: "  " }, moments[1]], transcript)).toEqual([]);
  });

  it("refuse tout sans transcription à vérifier", () => {
    expect(parseMoments(moments, null)).toEqual([]);
    expect(parseMoments(moments, "")).toEqual([]);
  });

  it("refuse ce qui n'est pas une liste d'objets", () => {
    expect(parseMoments(null, transcript)).toEqual([]);
    expect(parseMoments("deux moments", transcript)).toEqual([]);
    expect(parseMoments([moments[0], "le second"], transcript)).toEqual([]);
  });
});

describe("parseCoherenceSheet", () => {
  it("repart d'une fiche vide plutôt que de faire échouer un souvenir", () => {
    expect(parseCoherenceSheet(null)).toEqual(EMPTY_COHERENCE_SHEET);
    expect(parseCoherenceSheet("pas un objet")).toEqual(EMPTY_COHERENCE_SHEET);
    expect(parseCoherenceSheet({ people: "cassé" })).toEqual(EMPTY_COHERENCE_SHEET);
  });

  it("conserve une fiche valide", () => {
    const sheet = {
      people: [{ canonicalName: "Paul", notes: "notre hôte" }],
      places: [],
      lexicon: [{ term: "le van", notes: "toujours « le van »" }],
      narration: { person: "on", tense: "passé composé" },
      figures: [{ label: "distance", value: "environ 12 500 km" }],
      voice: ["Phrases courtes, autodérision."],
    };

    expect(parseCoherenceSheet(sheet)).toEqual(sheet);
  });

  it("relit une fiche écrite avant le portrait du narrateur", () => {
    const { voice: _voice, ...older } = { ...EMPTY_COHERENCE_SHEET, people: [{ canonicalName: "Max", notes: "" }] };

    expect(parseCoherenceSheet(older).voice).toEqual([]);
    expect(parseCoherenceSheet({ ...older, voice: ["drôle", 42] }).voice).toEqual(["drôle"]);
  });
});

describe("parseDoubts", () => {
  it("garde les passages tels que transcrits, sans les guillemets du modèle", () => {
    expect(parseDoubts(["« je tarbé »", "  Famine ", "Famine", 3, ""])).toEqual(["je tarbé", "Famine"]);
  });

  it("coupe un passage trop long pour une bulle", () => {
    const [doubt] = parseDoubts(["x".repeat(80)]);

    expect(doubt).toHaveLength(DOUBT_MAX_CHARS);
    expect(doubt?.endsWith("…")).toBe(true);
  });

  it("rend une liste vide pour tout ce qui n'en est pas une", () => {
    expect(parseDoubts(undefined)).toEqual([]);
    expect(parseDoubts("je tarbé")).toEqual([]);
  });
});

/**
 * Le message de la rédaction. Une ligne de contexte qui disparaît ne fait
 * échouer aucun appel : elle fait seulement écrire plus mal. C'est ici qu'on
 * la voit partir.
 */
describe("buildRedactionPrompt", () => {
  const input: RedactionInput = {
    memo: {
      title: "Grèce 2026",
      subtitle: null,
      authors: null,
      theme: null,
      styleKey: null,
      tripContext: [],
      // Le 26 août et le 5 septembre à minuit, heure de Paris.
      startDate: new Date("2026-08-25T22:00:00Z"),
      endDate: new Date("2026-09-04T22:00:00Z"),
      destination: "Naxos",
      narrationPace: "daily",
    },
    narrator: { firstName: "Max", companions: ["Fanny"] },
    entry: {
      transcript: "On a fait la sortie en kayak.",
      capturedAt: new Date("2026-10-01T07:44:53Z"),
      placeLabel: null,
      precisions: [],
      step: { number: 3, placeName: "Naxos", livedFrom: null, livedTo: null },
    },
    coherenceSheet: EMPTY_COHERENCE_SHEET,
    previous: [],
    earlier: { titles: ["Dernier brunch à Paros"], funFacts: ["La Portara est une porte de marbre."] },
  };

  it("dit qui raconte, pour qu'il ne devienne pas son propre compagnon", () => {
    const prompt = buildRedactionPrompt(input);

    expect(prompt).toContain("Le narrateur : Max.");
    expect(prompt).toContain("« Max » à la troisième personne, c'est de lui-même");
    expect(prompt).toContain("Avec lui sur le carnet : Fanny");
  });

  it("règle la densité du récit sur le nombre de pages cible", () => {
    // 26 août – 5 septembre : 11 jours, donc un palier « Par défaut » à 10
    // pages, borné à 30 ; 20 pages, c'est un récit compact.
    const compact = buildRedactionPrompt({ ...input, memo: { ...input.memo, targetPageCount: 20 } });
    expect(compact).toContain("Nombre de pages cible du carnet : 20 (entre 16 et 25)");
    expect(compact).toContain("récit **compact**");

    const detailed = buildRedactionPrompt({ ...input, memo: { ...input.memo, targetPageCount: 40 } });
    expect(detailed).toContain("récit **détaillé**");
    expect(buildRedactionPrompt(input)).not.toContain("Nombre de pages cible");
  });

  it("donne la date d'envoi pour ce qu'elle est, pas pour le jour raconté", () => {
    const prompt = buildRedactionPrompt(input);

    expect(prompt).toContain("Vocal envoyé le jeudi 1er octobre 2026.");
    expect(prompt).not.toMatch(/^Date : /m);
  });

  it("écrit les jours du voyage comme l'app, pas la veille", () => {
    const prompt = buildRedactionPrompt(input);

    expect(prompt).toContain("Dates du voyage : du 26 août 2026 au 5 septembre 2026");
    expect(prompt).toContain("Rythme de récit choisi : un récit par jour");
    expect(prompt).toContain("Étape n°3 du voyage — Naxos");
  });

  it("montre tout ce que le carnet a déjà employé", () => {
    const prompt = buildRedactionPrompt(input);

    expect(prompt).toContain("« Dernier brunch à Paros »");
    expect(prompt).toContain("- La Portara est une porte de marbre.");
  });

  it("rappelle le plafond de paragraphe de la validation", () => {
    expect(buildRedactionPrompt(input)).toContain(`**${STEP_SIZES.S.max} caractères au plus`);
  });

  it("ne prête pas de prénom à un narrateur inconnu", () => {
    const prompt = buildRedactionPrompt({ ...input, narrator: { firstName: null, companions: [] } });

    expect(prompt).toContain("Le narrateur : prénom inconnu.");
    expect(prompt).not.toContain("Avec lui sur le carnet");
  });

  it("ne dit pas à l'écrivain qu'une machine a mal entendu un texte tapé (T334)", () => {
    const typed = buildRedactionPrompt({ ...input, entry: { ...input.entry, typed: true } });
    expect(typed).toContain("Texte tapé par le voyageur lui-même : ses noms propres font foi");
    expect(typed).not.toContain("une machine qui entend mal");
    expect(buildRedactionPrompt(input)).toContain("une machine qui entend mal");
  });

  it("compte « hier » depuis le jour où l'on a parlé, et dit le jour déjà connu (T337-A)", () => {
    const place = buildRedactionPrompt({
      ...input,
      entry: {
        ...input.entry,
        capturedAt: new Date("2026-04-08T10:00:00Z"),
        spokenAt: new Date("2026-04-12T12:30:00Z"),
        knownDay: "2026-04-08",
      },
    });
    expect(place).toContain("envoyé le dimanche 12 avril 2026");
    expect(place).toContain("Jour raconté, déjà connu : mercredi 8 avril 2026 (2026-04-08)");
    // Et rien de plus pour un vocal ordinaire.
    expect(buildRedactionPrompt(input)).not.toContain("déjà connu");
  });

  it("dit quel jour racontait chaque étape précédente, d'où part « le lendemain » (T337-C)", () => {
    const etape = { capturedAt: new Date("2026-10-01T07:00:00Z"), placeLabel: "Naxos", text: "On a marché." };
    const prompt = buildRedactionPrompt({
      ...input,
      previous: [
        { ...etape, title: "Un jour", livedFrom: new Date("2026-08-28T00:00:00Z"), livedTo: null },
        { ...etape, title: "Deux jours", livedFrom: new Date("2026-08-29T00:00:00Z"), livedTo: new Date("2026-08-30T00:00:00Z") },
        { ...etape, title: "Sans date" },
      ],
    });
    expect(prompt).toContain("### Un jour — Naxos\nJour raconté : vendredi 28 août 2026 (2026-08-28)\nOn a marché.");
    expect(prompt).toContain("Jour raconté : du samedi 29 août 2026 (2026-08-29) au dimanche 30 août 2026 (2026-08-30)");
    // Sa date d'envoi ne la remplace pas : elle n'a rien dit.
    expect(prompt).toContain("### Sans date — Naxos\nJour raconté : inconnu");
  });

  it("dit une journée comme une journée, pas « à partir du » (T337-C)", () => {
    const step = { number: 3, placeName: "Naxos", livedFrom: new Date("2026-08-28T00:00:00Z"), livedTo: null };
    expect(buildRedactionPrompt({ ...input, entry: { ...input.entry, step } })).toContain(
      "Étape n°3 du voyage — Naxos, vendredi 28 août 2026 (2026-08-28)",
    );
  });
});

describe("withinFunFactLimit", () => {
  it("garde un encart qui tient", () => {
    expect(withinFunFactLimit({ funFact: "Ios revendique la tombe d'Homère.", funFactTitle: "Culture générale" })).toEqual({
      funFact: "Ios revendique la tombe d'Homère.",
      funFactTitle: "Culture générale",
    });
  });

  it("fait sauter un encart trop long plutôt que de casser le carnet", () => {
    expect(withinFunFactLimit({ funFact: "x".repeat(141), funFactTitle: "Fun fact" })).toEqual({
      funFact: null,
      funFactTitle: null,
    });
  });
});

describe("quiz", () => {
  const quiz = { question: "Qui a renversé le café ?", choices: ["Clara", "Hugo", "Le serveur"], answerIndex: 1 };

  it("garde un quiz bien formé", () => {
    expect(withinQuizLimits({ ...quiz, question: "  Qui a renversé   le café ? " })).toEqual(quiz);
  });

  it("fait sauter un quiz mal formé plutôt que de le réparer", () => {
    expect(withinQuizLimits(null)).toBeNull();
    expect(withinQuizLimits({ ...quiz, answerIndex: 3 })).toBeNull();
    expect(withinQuizLimits({ ...quiz, answerIndex: 0.5 })).toBeNull();
    expect(withinQuizLimits({ ...quiz, choices: ["Hugo"], answerIndex: 0 })).toBeNull();
    expect(withinQuizLimits({ ...quiz, choices: ["Hugo", "hugo", "Clara"] })).toBeNull();
    expect(withinQuizLimits({ ...quiz, choices: ["a", "b", "c", "d", "e"] })).toBeNull();
    expect(withinQuizLimits({ ...quiz, question: "x".repeat(121) })).toBeNull();
    expect(withinQuizLimits({ ...quiz, choices: ["x".repeat(41), "b", "c"] })).toBeNull();
  });

  it("compte les étapes depuis le dernier quiz, et n'en veut qu'un par étape", () => {
    const row = (id: string, stepId: string | null, quizQuestion: string | null = null) => ({ id, stepId, quizQuestion });
    expect(quizHistoryOf([], row("e1", "s1"))).toEqual({ asked: [], stepsSinceLast: null, thisStepHasOne: false });

    const earlier = [row("e1", "s1", "Q1 ?"), row("e2", "s1"), row("e3", "s2"), row("e4", null)];
    expect(quizHistoryOf(earlier, row("e5", "s3"))).toEqual({ asked: ["Q1 ?"], stepsSinceLast: 3, thisStepHasOne: false });
    expect(quizHistoryOf(earlier, row("e5", "s1"))).toMatchObject({ stepsSinceLast: 0, thisStepHasOne: true });
  });

  it("dit à l'écrivain où en est le carnet de ses quiz", () => {
    const base: RedactionInput = {
      memo: { title: "Carnet", subtitle: null, authors: null, theme: null, styleKey: null, tripContext: [], startDate: null, endDate: null, destination: null, narrationPace: null },
      entry: { transcript: "On a fait du kayak.", capturedAt: new Date("2026-10-01T07:44:53Z"), placeLabel: null, precisions: [], step: null },
      coherenceSheet: EMPTY_COHERENCE_SHEET,
      previous: [],
    };
    expect(buildRedactionPrompt(base)).toContain("Aucun quiz encore dans le carnet.");
    const proche = buildRedactionPrompt({ ...base, quizzes: { asked: ["Q1 ?"], stepsSinceLast: 1, thisStepHasOne: false } });
    expect(proche).toContain("trop près, `quiz` est `null`");
    expect(proche).toContain("- Q1 ?");
    expect(buildRedactionPrompt({ ...base, quizzes: { asked: [], stepsSinceLast: 3, thisStepHasOne: false } })).toContain(
      "Le dernier quiz remonte à 3 étapes.",
    );
    expect(buildRedactionPrompt({ ...base, quizzes: { asked: ["Q1 ?"], stepsSinceLast: 0, thisStepHasOne: true } })).toContain(
      "porte déjà son quiz",
    );
  });

  it("le faux rédacteur n'en pose pas", async () => {
    const result = await new FakeRedactor().redact({
      memo: { title: "Carnet", subtitle: null, authors: null, theme: null, styleKey: null, tripContext: [], startDate: null, endDate: null, destination: null, narrationPace: null },
      entry: { transcript: "On a fait du kayak.", capturedAt: new Date(), placeLabel: null, precisions: [], step: null },
      coherenceSheet: EMPTY_COHERENCE_SHEET,
      previous: [],
    });
    expect(result.quiz).toBeNull();
  });
});

describe("createRedactor", () => {
  it("choisit qui rédige selon sa propre clé", () => {
    const env = (mode: string, live: boolean, key: string) =>
      ({
        PIPELINE_MODE: mode,
        live,
        ANTHROPIC_API_KEY: key,
        ANTHROPIC_REDACTION_MODEL: "claude-opus-5-6",
      }) as Env;

    // « Personne n'appelle personne » : la seule chose qui coupe Claude.
    expect(createRedactor(env("fake", false, "sk-test"), muet).constructor.name).toBe("FakeRedactor");
    expect(createRedactor(env("auto", true, ""), muet).constructor.name).toBe("FakeRedactor");
    expect(createRedactor(env("auto", true, "sk-test"), muet).constructor.name).toBe("AnthropicRedactor");

    // Le piège de `docs/modeles-ia.md` § 5 : une clé Anthropic valide, mais
    // pas de clé OpenAI, donc `live` faux. La rédaction comprend quand même.
    expect(createRedactor(env("auto", false, "sk-test"), muet).constructor.name).toBe("AnthropicRedactor");
  });
});


/**
 * **T282** (Hugo, 05/11/2026) : « faire valider les noms propres, surtout ceux
 * des amis : “Kom” au lieu de “Come” ».
 *
 * Un prénom imprimé au jugé entre dans la fiche de cohérence, et le carnet le
 * répète sur soixante pages. L'écrivain peut maintenant dire qu'il n'est pas
 * sûr ; MEMO en fait une question. Encore faut-il que la question porte sur
 * un nom qui a été prononcé, et pas sur un qui est déjà réglé.
 */
describe("firstUnwrittenName", () => {
  it("laisse passer un nom que personne n'a tapé", () => {
    expect(firstUnwrittenName(["Kom"], [])).toBe("Kom");
    expect(firstUnwrittenName(["Kom"], ["On était au port."])).toBe("Kom");
  });

  it("ne redemande pas un nom tapé, où qu'il soit dans la phrase", () => {
    expect(firstUnwrittenName(["Kom"], ["Avec kom, au port."])).toBeNull();
    expect(firstUnwrittenName(["Aurore"], ["C’est l’anniversaire d’Aurore !"])).toBeNull();
    expect(firstUnwrittenName(["Jean-Loup"], ["jean-loup nous attendait"])).toBeNull();
  });

  it("cherche le nom entier, avec ses accents", () => {
    expect(firstUnwrittenName(["Tom"], ["Un bel automne."])).toBe("Tom");
    expect(firstUnwrittenName(["Come"], ["C’est Côme."])).toBe("Come");
  });

  it("passe au nom suivant quand le premier est réglé", () => {
    expect(firstUnwrittenName(["Kom", "Maïlis"], ["Kom est là."])).toBe("Maïlis");
  });
});

describe("parseNamesToConfirm", () => {
  const transcript = "On a retrouvé Kom et Clairette au port, ils nous attendaient depuis une heure.";

  it("garde un nom qu'on entend dans la transcription", () => {
    expect(parseNamesToConfirm(["Kom"], transcript)).toEqual(["Kom"]);
  });

  it("refuse un nom que personne n'a prononcé", () => {
    // Sinon MEMO demanderait comment s'écrit un prénom qu'il a inventé.
    expect(parseNamesToConfirm(["Bartholomé"], transcript)).toEqual([]);
  });

  it("laisse tomber un nom que la fiche de cohérence connaît déjà", () => {
    // Il est réglé depuis une étape : le reposer serait la question de trop.
    expect(parseNamesToConfirm(["Kom", "Clairette"], transcript, ["Clairette"])).toEqual(["Kom"]);
  });

  it("ne garde pas deux fois le même, ni une phrase entière", () => {
    expect(parseNamesToConfirm(["Kom", "kom", " « Kom » "], transcript)).toEqual(["Kom"]);
    expect(parseNamesToConfirm([transcript], transcript)).toEqual([]);
  });

  it("rend vide sans transcription à vérifier, et sur n'importe quoi", () => {
    expect(parseNamesToConfirm(["Kom"], null)).toEqual([]);
    expect(parseNamesToConfirm("Kom", transcript)).toEqual([]);
    expect(parseNamesToConfirm([42, null], transcript)).toEqual([]);
  });
});
