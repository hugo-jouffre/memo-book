import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { currentBookFingerprint } from "../src/services/bookFingerprint.js";
import { sniffImageFormat } from "../src/services/photoFormat.js";
import { FakeTranscriber } from "../src/services/transcription.js";
import { validatePayload } from "../src/services/payloadValidator.js";
import { forgetPipelineDiagnostic } from "../src/services/renderDiagnostics.js";
import {
  createHarness,
  multipartBody,
  VOICE_FIXTURES,
  registerAccount,
  resetDatabase,
  type TestHarness,
} from "./helpers.js";

/**
 * Le parcours complet du cœur produit : je raconte, ça se transcrit, ça se
 * structure, je reçois mon carnet. Avec la file en ligne, chaque étape se
 * termine avant que la requête ne réponde — l'assertion porte donc sur l'état
 * final, pas sur un délai.
 */

const TRANSCRIPTS = [
  "On est arrivés à Bogotá ce matin, la ville est perchée dans les nuages et on manque d'air à chaque marche.",
  "Deuxième journée : montée à Monserrate en funiculaire, la vue sur la ville est immense.",
  "Aujourd'hui Guatapé, les façades sont peintes comme une boîte de crayons renversée.",
];

let harness: TestHarness;
let authorization: string;

beforeAll(async () => {
  harness = await createHarness({
    transcriber: new FakeTranscriber(TRANSCRIPTS),
  });
});

afterAll(async () => {
  await harness.close();
});

beforeEach(async () => {
  await resetDatabase(harness.prisma);
  ({ authorization } = await registerAccount(harness.app));
});

async function createMemo(title = "Claire et Gus en Colombie"): Promise<string> {
  const response = await harness.app.inject({
    method: "POST",
    url: "/v1/memos",
    headers: { authorization },
    payload: { title, authors: "Claire et Augustin", theme: "voyage" },
  });

  expect(response.statusCode).toBe(201);
  return response.json<{ id: string }>().id;
}

async function postAudio(memoId: string, capturedAt: string, place: string) {
  const { payload, contentType } = multipartBody(
    { capturedAt, placeLabel: place },
    {
      field: "file",
      filename: "memo.m4a",
      contentType: "audio/mp4",
      // Un vrai `.m4a` : le serveur mesure la durée dans le fichier.
      content: VOICE_FIXTURES.short,
    },
  );

  return harness.app.inject({
    method: "POST",
    url: `/v1/memos/${memoId}/entries`,
    headers: { authorization, "content-type": contentType },
    payload,
  });
}

describe("parcours complet : raconter → transcrire → générer", () => {
  it("produit un carnet imprimable à partir de trois vocaux", async () => {
    const memoId = await createMemo();

    const days = [
      ["2026-01-03T09:00:00.000Z", "Bogotá, Colombie"],
      ["2026-01-04T09:00:00.000Z", "Monserrate"],
      ["2026-01-05T09:00:00.000Z", "Guatapé"],
    ] as const;

    for (const [capturedAt, place] of days) {
      const response = await postAudio(memoId, capturedAt, place);
      expect(response.statusCode).toBe(201);
    }

    // Les vocaux sont transcrits : le job a tourné à la publication.
    const memo = await harness.app.inject({
      method: "GET",
      url: `/v1/memos/${memoId}`,
      headers: { authorization },
    });

    const entries = memo.json<{ entries: { status: string; transcript: string }[] }>()
      .entries;
    expect(entries).toHaveLength(3);
    expect(entries.map((entry) => entry.status)).toEqual(["ready", "ready", "ready"]);
    expect(entries[0]?.transcript).toBe(TRANSCRIPTS[0]);

    // Génération du carnet.
    const render = await harness.app.inject({
      method: "POST",
      url: `/v1/memos/${memoId}/renders`,
      headers: { authorization },
    });

    expect(render.statusCode).toBe(202);
    const renderBody = render.json<{ id: string; status: string; pdfUrl: string | null }>();
    expect(renderBody.status).toBe("ready");
    expect(renderBody.pdfUrl).toMatch(/^https:\/\//);

    // Le payload stocké est conforme au schéma du dépôt, et il porte bien les
    // trois journées transcrites.
    const stored = await harness.prisma.render.findUniqueOrThrow({
      where: { id: renderBody.id },
    });

    expect(validatePayload(stored.payload)).toMatchObject({ valid: true, errors: [] });

    const payload = stored.payload as { days: { body_html: string }[] };
    expect(payload.days).toHaveLength(3);
    expect(payload.days[0]?.body_html).toContain("Bogotá");
  });

  it("intègre une photo au bon jour, à une adresse que le moteur de PDF peut lire", async () => {
    const memoId = await createMemo();
    await postAudio(memoId, "2026-01-03T09:00:00.000Z", "Bogotá, Colombie");

    const photo = multipartBody(
      { capturedAt: "2026-01-03T12:00:00.000Z" },
      {
        field: "file",
        filename: "candelaria.jpg",
        contentType: "image/jpeg",
        content: Buffer.from("photo-binaire"),
      },
    );

    const uploaded = await harness.app.inject({
      method: "POST",
      url: `/v1/memos/${memoId}/entries`,
      headers: { authorization, "content-type": photo.contentType },
      payload: photo.payload,
    });

    expect(uploaded.statusCode).toBe(201);
    // Une photo n'a rien à transcrire : elle est exploitable immédiatement.
    expect(uploaded.json<{ status: string }>().status).toBe("ready");

    const render = await harness.app.inject({
      method: "POST",
      url: `/v1/memos/${memoId}/renders`,
      headers: { authorization },
    });

    const stored = await harness.prisma.render.findUniqueOrThrow({
      where: { id: render.json<{ id: string }>().id },
    });

    // Une seule étape, et la photo y est une fois — habillée par le composeur
    // (scotch, contour). L'étape peut tenir sur une page, photo comprise : le
    // nombre pair ne vaut plus que pour une étape sans photo (21/12/2026).
    const payload = stored.payload as { days: { photos?: (string | { url: string })[] }[] };
    expect(payload.days.length).toBeGreaterThanOrEqual(1);
    const photos = payload.days.flatMap((day) => day.photos ?? []).map((p) => (typeof p === "string" ? p : p.url));
    expect(photos).toHaveLength(1);
    // **L'adresse doit être servie pour de vrai** : sans CDN configuré, c'est
    // l'API qui sert la photo, et non plus l'adresse `cdn.example.test` du
    // publicateur simulé, que le moteur de PDF ne pouvait pas télécharger
    // (11/11/2026, `services/renderPhotos.ts`).
    expect(photos[0]).toMatch(/^http:\/\/localhost:3000\/v1\/trip-photos\/.+\.jpg$/);
  });

  /**
   * **Le HEIC de la photothèque n'arrive jamais au carnet** (Hugo,
   * 11/11/2026). L'app envoie les octets du fichier sous un nom en `.jpg` et
   * un type `image/jpeg` ; iOS les décode, le Chromium qui compose le PDF non,
   * et la photo manquait au livre sans que rien ne le dise.
   */
  it("convertit en JPEG une photo HEIC avant de composer le carnet", async () => {
    const memoId = await createMemo();
    await postAudio(memoId, "2026-01-03T09:00:00.000Z", "Bogotá, Colombie");

    const heic = readFileSync(
      resolve(new URL("./fixtures/photos/heic-iphone.heic", import.meta.url).pathname),
    );
    const photo = multipartBody(
      { capturedAt: "2026-01-03T12:00:00.000Z" },
      { field: "file", filename: "IMG_4242.jpg", contentType: "image/jpeg", content: heic },
    );

    const uploaded = await harness.app.inject({
      method: "POST",
      url: `/v1/memos/${memoId}/entries`,
      headers: { authorization, "content-type": photo.contentType },
      payload: photo.payload,
    });
    expect(uploaded.statusCode).toBe(201);

    // Converti **à l'arrivée** : le stockage ne garde pas d'octets que le
    // moteur de PDF ne saura pas peindre.
    const media = await harness.prisma.mediaAsset.findFirstOrThrow({
      where: { entries: { some: { memoId, kind: "photo" } } },
    });
    expect(media.mimeType).toBe("image/jpeg");
    const stored = await harness.context.storage.get(media.storageKey);
    expect(sniffImageFormat(stored)).toBe("image/jpeg");

    const render = await harness.app.inject({
      method: "POST",
      url: `/v1/memos/${memoId}/renders`,
      headers: { authorization },
    });

    const row = await harness.prisma.render.findUniqueOrThrow({
      where: { id: render.json<{ id: string }>().id },
    });
    const payload = row.payload as { days: { photos?: (string | { url: string })[] }[] };
    const photos = payload.days
      .flatMap((day) => day.photos ?? [])
      .map((entry) => (typeof entry === "string" ? entry : entry.url));
    expect(photos).toHaveLength(1);
    expect(photos[0]).toMatch(/^http:\/\/localhost:3000\/v1\/trip-photos\/.+\.jpg$/);
  });

  it("accepte une note écrite sans passer par la transcription", async () => {
    const memoId = await createMemo();

    const response = await harness.app.inject({
      method: "POST",
      url: `/v1/memos/${memoId}/entries`,
      headers: { authorization },
      payload: {
        kind: "text",
        transcript: "Petit mot écrit depuis le bus.",
        capturedAt: "2026-01-06T09:00:00.000Z",
      },
    });

    expect(response.statusCode).toBe(201);
    expect(response.json<{ status: string; transcript: string }>()).toMatchObject({
      status: "ready",
      transcript: "Petit mot écrit depuis le bus.",
    });

    // ... et le carnet doit pouvoir sortir. Le test s'arrêtait à la création de
    // l'entrée, ce qui laissait passer un cul-de-sac : une note écrite ne
    // passait pas par le job de transcription, donc personne n'enfilait sa
    // rédaction, donc elle restait `pending` et la génération était refusée
    // pour toujours. Créer l'entrée n'est pas le résultat attendu — le carnet
    // l'est. Plusieurs testeurs préfèrent écrire plutôt que dicter : ce chemin
    // doit rester praticable de bout en bout.
    const render = await harness.app.inject({
      method: "POST",
      url: `/v1/memos/${memoId}/renders`,
      headers: { authorization },
    });

    expect(render.statusCode).toBe(202);
    expect(render.json<{ status: string; error: string | null }>()).toMatchObject({
      status: "ready",
      error: null,
    });
  });

  it("n'imprime les fun facts que si le réglage de personnalisation est allumé", async () => {
    const encart = "Le nom de Guatapé vient d'une langue indigène et désigne des eaux agitées.";

    const carnet = async (funFactsEnabled: boolean) => {
      const memoId = await createMemo();
      await postAudio(memoId, "2026-01-05T09:00:00.000Z", "Guatapé");
      await harness.prisma.entry.updateMany({
        where: { memoId },
        data: { funFact: encart, funFactTitle: "Fun fact" },
      });
      await harness.prisma.memo.update({ where: { id: memoId }, data: { funFactsEnabled } });

      const render = await harness.app.inject({
        method: "POST",
        url: `/v1/memos/${memoId}/renders`,
        headers: { authorization },
      });
      const stored = await harness.prisma.render.findUniqueOrThrow({
        where: { id: render.json<{ id: string }>().id },
      });
      return stored.payload as { days: { fun_facts?: string[] }[] };
    };

    expect((await carnet(true)).days.flatMap((day) => day.fun_facts ?? [])).toEqual([encart]);
    expect((await carnet(false)).days.flatMap((day) => day.fun_facts ?? [])).toEqual([]);
  });

  it("dit au gabarit les réglages « Pointillés », « Contours des photos » et « Décorations & stickers »", async () => {
    const memoId = await createMemo();
    await postAudio(memoId, "2026-01-05T09:00:00.000Z", "Guatapé");
    await harness.prisma.memo.update({
      where: { id: memoId },
      data: { rulesEnabled: false, photoFramesEnabled: false, decorationQuota: 0 },
    });

    const render = await harness.app.inject({
      method: "POST",
      url: `/v1/memos/${memoId}/renders`,
      headers: { authorization },
    });
    const stored = await harness.prisma.render.findUniqueOrThrow({
      where: { id: render.json<{ id: string }>().id },
    });
    expect(stored.payload).toMatchObject({
      rules_enabled: false,
      photo_frames_enabled: false,
      decoration_quota: 0,
    });
  });
});

describe("garde-fous de l'API", () => {
  it("refuse une génération sur un carnet vide", async () => {
    const memoId = await createMemo();

    const response = await harness.app.inject({
      method: "POST",
      url: `/v1/memos/${memoId}/renders`,
      headers: { authorization },
    });

    expect(response.statusCode).toBe(400);
    expect(response.json<{ error: string }>().error).toBe("empty_memo");
  });

  it("rend le dernier carnet quand rien n'a changé, et recompose après un souvenir (T224)", async () => {
    const memoId = await createMemo();
    await postAudio(memoId, "2026-01-03T09:00:00.000Z", "Bogotá");

    const compose = () =>
      harness.app.inject({ method: "POST", url: `/v1/memos/${memoId}/renders`, headers: { authorization } });

    // La première ouverture de l'aperçu compose (file en ligne : c'est fini).
    const first = await compose();
    expect(first.statusCode).toBe(202);
    expect(first.json<{ status: string; phase: string }>()).toMatchObject({ status: "ready", phase: "ready" });

    // La seconde, sans rien de neuf : le même rendu, pas un PDF de plus.
    const second = await compose();
    expect(second.statusCode).toBe(200);
    expect(second.json<{ id: string }>().id).toBe(first.json<{ id: string }>().id);
    expect(await harness.prisma.render.count({ where: { memoId } })).toBe(1);

    // Un souvenir de plus : le carnet n'est plus à jour, il se recompose.
    await postAudio(memoId, "2026-01-04T09:00:00.000Z", "Monserrate");
    const third = await compose();
    expect(third.statusCode).toBe(202);
    expect(third.json<{ id: string }>().id).not.toBe(first.json<{ id: string }>().id);

    // Une personnalisation aussi.
    await harness.app.inject({
      method: "PATCH",
      url: `/v1/trips/${memoId}/settings`,
      headers: { authorization },
      payload: { quizEnabled: false },
    });
    expect((await compose()).statusCode).toBe(202);

    // Un réglage qui ne touche pas au livre, non.
    await harness.app.inject({
      method: "PATCH",
      url: `/v1/trips/${memoId}/settings`,
      headers: { authorization },
      payload: { notificationsEnabled: false },
    });
    expect((await compose()).statusCode).toBe(200);
    expect(await harness.prisma.render.count({ where: { memoId } })).toBe(3);
  });

  it("pose l'empreinte sur ce qui a été composé, et ne recompose plus un carnet intact (T258)", async () => {
    const memoId = await createMemo();
    await postAudio(memoId, "2026-01-03T09:00:00.000Z", "Bogotá");

    const compose = () =>
      harness.app.inject({ method: "POST", url: `/v1/memos/${memoId}/renders`, headers: { authorization } });

    // **La composition écrit dans le carnet avant de le lire** : son premier
    // geste est `refreshTripFactsQuietly`, qui arrange les étapes et y
    // rattache les souvenirs. On efface donc les étapes pour qu'elle ait
    // quelque chose à refaire — c'est ce qui arrive en production quand une
    // étape se répare, ou qu'une rédaction tombe pendant les trois minutes
    // d'attente et réécrit son souvenir.
    //
    // L'empreinte était posée *avant* ce job : le rendu naissait donc périmé.
    await harness.prisma.memoStep.deleteMany({ where: { memoId } });

    const first = await compose();
    expect(first.statusCode).toBe(202);
    const renderId = first.json<{ id: string }>().id;

    // Les étapes ont bien été refaites par la composition elle-même.
    expect(await harness.prisma.memoStep.count({ where: { memoId } })).toBeGreaterThan(0);

    // L'invariant : le rendu porte l'empreinte du carnet **tel qu'il est
    // maintenant**, et non celle d'avant sa propre exécution.
    const row = await harness.prisma.render.findUniqueOrThrow({ where: { id: renderId } });
    expect(row.inputFingerprint).toBe(await currentBookFingerprint(harness.prisma, memoId));

    // La conséquence, celle que Hugo voyait : la seconde ouverture ne
    // recompose pas.
    const second = await compose();
    expect(second.statusCode).toBe(200);
    expect(second.json<{ id: string }>().id).toBe(renderId);
    expect(await harness.prisma.render.count({ where: { memoId } })).toBe(1);
  });

  it("compose le carnet avec les plats choisis dans la personnalisation (T259)", async () => {
    const memoId = await createMemo();
    await postAudio(memoId, "2026-01-03T09:00:00.000Z", "Bogotá");

    // Ce que le voyageur règle sur l'écran des couvertures : un gabarit par
    // plat, ses mots, et les chiffres qu'il veut au dos.
    const regler = (body: Record<string, unknown>) =>
      harness.app.inject({
        method: "PATCH",
        url: `/v1/trips/${memoId}/covers`,
        headers: { authorization },
        payload: body,
      });
    expect((await regler({ face: "front", styleId: "front-assouline" })).statusCode).toBe(200);
    expect((await regler({ face: "front", title: "Colombie" })).statusCode).toBe(200);
    expect((await regler({ face: "front", subtitle: "Claire et Gus\nJanvier 2026" })).statusCode).toBe(200);
    expect((await regler({ face: "back", styleId: "back-assouline" })).statusCode).toBe(200);
    expect((await regler({ face: "back", subtitle: "Trois semaines de routes." })).statusCode).toBe(200);
    expect((await regler({ face: "back", statIds: ["stat-days", "stat-memories"] })).statusCode).toBe(200);

    const lance = await harness.app.inject({
      method: "POST",
      url: `/v1/memos/${memoId}/renders`,
      headers: { authorization },
    });
    expect(lance.statusCode).toBe(202);

    const render = await harness.prisma.render.findUniqueOrThrow({
      where: { id: lance.json<{ id: string }>().id },
    });
    const payload = render.payload as { cover?: Record<string, Record<string, unknown>> };

    // **Le chaînon qui manquait** : les choix arrivent jusqu'au payload, donc
    // jusqu'au gabarit. Ils se rangeaient en base et personne ne venait les y
    // lire — le carnet sortait avec la couverture générique.
    expect(payload.cover?.["front"]).toMatchObject({ family: "assouline", title: "Colombie" });
    expect(payload.cover?.["front"]).toMatchObject({ authors: "Claire et Gus", when: "Janvier 2026" });
    expect(payload.cover?.["back"]).toMatchObject({ family: "assouline", text: "Trois semaines de routes." });
    expect(payload.cover?.["back"]?.["stats"]).toHaveLength(2);
  });

  it("rend la composition en cours, et remplace celle qui ne finira jamais", async () => {
    const memoId = await createMemo();
    await postAudio(memoId, "2026-01-03T09:00:00.000Z", "Bogotá");
    const running = await harness.prisma.render.create({ data: { memoId, status: "processing" } });

    const reused = await harness.app.inject({
      method: "POST",
      url: `/v1/memos/${memoId}/renders`,
      headers: { authorization },
    });
    expect(reused.statusCode).toBe(200);
    expect(reused.json<{ id: string; phase: string }>()).toMatchObject({ id: running.id, phase: "writing" });

    // Vingt minutes sans nouvelles : le worker est tombé.
    //
    // Par Prisma, et non par `now() - interval` en SQL (04/11/2026) : la
    // colonne est **sans fuseau**, et `now()` y arrive converti dans celui de
    // la session Postgres. Sur une machine à l'heure de Paris, « il y a 21
    // minutes » s'écrivait 39 minutes dans le futur, le rendu n'était jamais
    // périmé et ce test échouait — en local seulement, la CI tournant en UTC.
    await harness.prisma.render.update({
      where: { id: running.id },
      data: { updatedAt: new Date(Date.now() - 21 * 60 * 1000) },
    });
    const replaced = await harness.app.inject({
      method: "POST",
      url: `/v1/memos/${memoId}/renders`,
      headers: { authorization },
    });
    expect(replaced.statusCode).toBe(202);
    expect(replaced.json<{ id: string; status: string }>().status).toBe("ready");
    const stale = await harness.prisma.render.findUniqueOrThrow({ where: { id: running.id } });
    expect(stale.status).toBe("failed");
  });

  it("donne à l'aperçu de quoi suivre la composition, et rend le carnet imprimable (T224, T228)", async () => {
    const memoId = await createMemo();
    await postAudio(memoId, "2026-01-03T09:00:00.000Z", "Bogotá");

    type Preview = {
      render: { id: string; phase: string } | null;
      readyRenderId: string | null;
      isUpToDate: boolean;
      pendingMemoryCount: number;
      pdfUrl: string | null;
      pageCount: number;
      compositionCount: number;
    };
    const preview = async () =>
      (
        await harness.app.inject({ method: "GET", url: `/v1/memos/${memoId}/preview`, headers: { authorization } })
      ).json<Preview>();

    const before = await preview();
    expect(before).toMatchObject({ render: null, readyRenderId: null, isUpToDate: false, pdfUrl: null });
    // **Aucune composition encore** (T262) : le compteur part de zéro, et
    // l'écran ne dit donc rien.
    expect(before.compositionCount).toBe(0);
    expect((await harness.prisma.memo.findUniqueOrThrow({ where: { id: memoId } })).isPrintable).toBe(false);

    const composed = await harness.app.inject({
      method: "POST",
      url: `/v1/memos/${memoId}/renders`,
      headers: { authorization },
    });
    const renderId = composed.json<{ id: string }>().id;

    const after = await preview();
    expect(after.render).toMatchObject({ id: renderId, phase: "ready" });
    expect(after).toMatchObject({ readyRenderId: renderId, isUpToDate: true, pendingMemoryCount: 0 });
    // Une composition aboutie, une de comptée — c'est ce que l'écran montre
    // sous l'indicateur de pages, et jamais le livre (T262).
    expect(after.compositionCount).toBe(1);
    expect(after.pdfUrl).toMatch(/^https:\/\//);

    // Le carnet existe : l'imprimante de l'accueil peut paraître, et ses pages
    // sont celles qui ont été composées.
    const memo = await harness.prisma.memo.findUniqueOrThrow({ where: { id: memoId } });
    const render = await harness.prisma.render.findUniqueOrThrow({ where: { id: renderId } });
    expect(memo.isPrintable).toBe(true);
    expect(render.pageCount).toBeGreaterThan(0);
    expect(memo.pageCount).toBe(render.pageCount);
    expect(after.pageCount).toBe(render.pageCount);

    // Un souvenir de plus : le PDF montré n'est plus celui d'aujourd'hui.
    await postAudio(memoId, "2026-01-04T09:00:00.000Z", "Monserrate");
    expect((await preview()).isUpToDate).toBe(false);
  });

  it("rejette un média qui n'est ni audio ni image", async () => {
    const memoId = await createMemo();
    const { payload, contentType } = multipartBody(
      {},
      {
        field: "file",
        filename: "notes.pdf",
        contentType: "application/pdf",
        content: Buffer.from("%PDF-1.4"),
      },
    );

    const response = await harness.app.inject({
      method: "POST",
      url: `/v1/memos/${memoId}/entries`,
      headers: { authorization, "content-type": contentType },
      payload,
    });

    expect(response.statusCode).toBe(400);
    expect(response.json<{ message: string }>().message).toContain("non supporté");
  });

  it("rejette une date de capture invalide", async () => {
    const memoId = await createMemo();
    const response = await postAudio(memoId, "pas-une-date", "Bogotá");

    expect(response.statusCode).toBe(400);
    expect(response.json<{ message: string }>().message).toContain("ISO 8601");
  });
});

describe("cloisonnement entre comptes", () => {
  it("cache les carnets d'un autre compte", async () => {
    const memoId = await createMemo();
    const other = await registerAccount(harness.app, "quelquun.dautre@memobook.app");

    const read = await harness.app.inject({
      method: "GET",
      url: `/v1/memos/${memoId}`,
      headers: { authorization: other.authorization },
    });
    expect(read.statusCode).toBe(404);

    const list = await harness.app.inject({
      method: "GET",
      url: "/v1/memos",
      headers: { authorization: other.authorization },
    });
    expect(list.json<{ memos: unknown[] }>().memos).toEqual([]);
  });

  it("refuse un token absent ou inconnu", async () => {
    expect(
      (await harness.app.inject({ method: "GET", url: "/v1/memos" })).statusCode,
    ).toBe(401);

    expect(
      (
        await harness.app.inject({
          method: "GET",
          url: "/v1/memos",
          headers: { authorization: "Bearer inexistant" },
        })
      ).statusCode,
    ).toBe(401);
  });
});

describe("santé du service", () => {
  it("rapporte la base, la file, le schéma et le mode du pipeline", async () => {
    const response = await harness.app.inject({ method: "GET", url: "/health" });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      status: "ok",
      checks: { database: "ok", queue: "ok", schema: "ok" },
      pipelineMode: "fake",
    });
  });

  /**
   * ⚠️ **Deux fois en un mois, la chaîne s'est arrêtée sans que rien ne le
   * dise** — crédit épuisé chez un fournisseur, `/health` toujours `ok`
   * (T274). La sonde regarde désormais aussi ce que le service **produit**.
   */
  it("dit ce qui casse en silence : rendus ratés et récits en attente", async () => {
    const me = await registerAccount(harness.app, "sante@memobook.app");
    const memo = await harness.prisma.memo.create({
      data: { ownerAccountId: me.accountId, title: "Rome", accessCode: "SAN001" },
    });
    await harness.prisma.render.create({
      data: {
        memoId: memo.id,
        status: "failed",
        error: "429 You have no credits remaining.",
      },
    });
    // Un récit qui attend depuis deux heures : celui d'il y a cinq minutes
    // est normal, et ne doit pas compter.
    await harness.prisma.entry.create({
      data: {
        memoId: memo.id,
        kind: "text",
        transcript: "Une journée entière à marcher.",
        capturedAt: new Date(),
        redactionStatus: "pending",
        createdAt: new Date(Date.now() - 2 * 60 * 60 * 1000),
      },
    });
    await harness.prisma.entry.create({
      data: {
        memoId: memo.id,
        kind: "text",
        transcript: "Et le soir, une terrasse.",
        capturedAt: new Date(),
        redactionStatus: "pending",
      },
    });
    // Une photo n'a rien à rédiger : elle ne compte jamais.
    await harness.prisma.entry.create({
      data: {
        memoId: memo.id,
        kind: "photo",
        capturedAt: new Date(),
        redactionStatus: "pending",
        createdAt: new Date(Date.now() - 2 * 60 * 60 * 1000),
      },
    });
    forgetPipelineDiagnostic();

    const response = await harness.app.inject({ method: "GET", url: "/health" });

    // Un rendu raté ne fait pas tomber la sonde.
    expect(response.statusCode).toBe(200);
    const body = response.json<{
      status: string;
      pipeline: {
        rendersFailedLastDay: number;
        lastRenderError: { message: string } | null;
        memoriesAwaitingRedaction: number;
      };
    }>();
    expect(body.status).toBe("ok");
    expect(body.pipeline.rendersFailedLastDay).toBe(1);
    expect(body.pipeline.lastRenderError?.message).toContain("no credits remaining");
    expect(body.pipeline.memoriesAwaitingRedaction).toBe(1);
  });

  it("refuse le trafic quand la base n'a pas le schéma du code", async () => {
    const behind = await createHarness({
      schema: { pending: async () => ["20991231000000_pas_encore_appliquee"] } as never,
    });

    try {
      const response = await behind.app.inject({ method: "GET", url: "/health" });

      expect(response.statusCode).toBe(503);
      expect(response.json()).toMatchObject({
        status: "degraded",
        checks: { database: "ok", schema: "behind" },
        pendingMigrations: ["20991231000000_pas_encore_appliquee"],
      });
    } finally {
      await behind.close();
    }
  });
});
