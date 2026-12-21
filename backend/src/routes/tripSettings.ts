import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { AppContext } from "../context.js";
import { finalTextOf } from "../jobs/redact.js";
import { HttpError } from "../lib/httpError.js";
import { accountIdOf } from "../plugins/auth.js";
import { readDailyCredit } from "../services/dailyCredit.js";
import { visibleToAccount } from "../services/memoOwnership.js";
import { normalizeNarrationPace } from "../services/narrationPace.js";
import {
  readTripNotificationPreferences,
  writeTripNotificationPreferences,
} from "../services/notificationPreferences.js";
import type { Memo } from "@prisma/client";
import {
  hasWrittenStory,
  pageDensity,
  pageTargetChangesLeft,
  pageTargetTierOf,
  pageTargetTiers,
  reachablePageRange,
  tripDays,
} from "../services/pageTarget.js";
import { photoBudgetFor } from "../services/photoBudget.js";
import { PHOTO_RATIOS } from "../services/photoRatio.js";
import { stageFromDates } from "../services/tripStage.js";
import { refreshTripFactsQuietly } from "../services/tripFacts.js";
import { JOB_NAMES, type RewriteTripJob } from "../jobs/index.js";
import { hasUnlimitedAccess } from "../services/subscriptions.js";
import { mannerAccess } from "../services/redactionMannerAccess.js";
import {
  cleanNotes,
  mannerOf,
  REDACTION_MANNER_KEYS,
  REDACTION_NOTES_MAX,
} from "../services/redactionManners.js";
import { serializeTripSettings } from "./appSerializers.js";
import { startDateRequired } from "./home.js";

/**
 * Les réglages d'un voyage : ce qui se règle sur le carnet sans quitter le
 * voyage.
 *
 * Tout arrive en une réponse — nom, dates, rythme, co-voyageurs, crédit du
 * jour, style, aperçu — parce que l'écran les affiche ensemble. Sept
 * appels feraient apparaître ses lignes une à une, ce qui est exactement ce
 * que `BrandSkeleton` cherche à éviter côté app.
 *
 * **Un réglage part seul.** Le `PATCH` n'accepte qu'une poignée de champs
 * optionnels, et l'app n'en envoie qu'un à la fois : la ligne s'enregistre en
 * perdant le focus, sans bouton pour valider. Envoyer l'objet entier
 * écraserait ce qu'un co-voyageur aurait changé entre-temps.
 *
 * **Un co-voyageur règle comme le propriétaire** : `visibleToAccount` et non
 * `ownedByAccount`. C'est la règle de tout le voyage — seule la suppression
 * reste au propriétaire (voir `ios/CLAUDE.md`).
 */

const params = z.object({ id: z.string().uuid() });

/**
 * Un champ absent n'est pas touché ; un champ à `null` est effacé. « Pas de
 * date de fin » et « une date de fin vide » ne sont pas la même chose — même
 * sémantique que `PATCH /v1/profile`.
 */
const updateBody = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  startDate: z.coerce.date().nullable().optional(),
  endDate: z.coerce.date().nullable().optional(),
  narrationPace: z.string().trim().max(40).nullable().optional(),
  /**
   * L'interrupteur « Notifications » du voyage — **celui de qui écrit**, et de
   * lui seul (D13, 19/10/2026) : ses co-voyageurs gardent le leur.
   */
  notificationsEnabled: z.boolean().optional(),
  /**
   * Les quatre alertes, d'un bloc — la seule exception à la règle du réglage
   * unique, et elle se justifie : elles vivent sur la même feuille, personne
   * d'autre ne les touche — elles n'appartiennent qu'à qui écrit —, et les
   * envoyer une par une ferait quatre requêtes pour quatre bascules qu'on
   * enchaîne au doigt.
   */
  notifications: z
    .object({
      writingReminder: z.boolean(),
      newStory: z.boolean(),
      weeklyDigest: z.boolean(),
      tripEndReminder: z.boolean(),
    })
    .optional(),
  theme: z.string().trim().max(120).nullable().optional(),
  isPublicGallery: z.boolean().optional(),

  /**
   * Les personnalisations du carnet passent par **la même route**, et c'est le
   * corollaire de leur lecture : elles voyagent avec les réglages parce qu'il y
   * en a un jeu par voyage. Une seconde route aurait doublé le contrôle
   * d'appartenance pour écrire dans la même ligne.
   *
   * Les bornes ne sont pas décoratives : un ratio hors 0–100 ou un carnet de
   * 4 000 pages n'a pas de sens pour le gabarit, et c'est ici qu'on le refuse —
   * pas dans l'app, qui n'est qu'un client parmi d'autres.
   */
  photoTextRatio: z.number().int().min(0).max(100).optional(),
  targetPageCount: z.number().int().min(10).max(400).optional(),
  funFactsEnabled: z.boolean().optional(),
  rulesEnabled: z.boolean().optional(),
  photoFramesEnabled: z.boolean().optional(),
  decorationQuota: z.number().int().min(0).max(4).optional(),
  // Les quatre typographies : des noms de famille, que le gabarit résout.
  // « Titres » écrit `fontDisplay` et « sous-titres » `fontTitle` — c'est le
  // croisement des tokens du gabarit, voir `LAYOUT_KB.md`.
  fontDisplay: z.string().trim().min(1).max(60).optional(),
  fontTitle: z.string().trim().min(1).max(60).optional(),
  fontHand: z.string().trim().min(1).max(60).optional(),
  fontFacts: z.string().trim().min(1).max(60).optional(),
  quizEnabled: z.boolean().optional(),
  freeZonesEnabled: z.boolean().optional(),
  crosswordEnabled: z.boolean().optional(),

  /**
   * **La manière d'être rédigé**, et les indications libres du voyageur
   * (T292). Les deux sont gardées par `mannerAccess` : abonné illimité, ou
   * carnet d'une seule étape.
   *
   * `null` remet la manière par défaut (« Comme je parle ») et efface les
   * indications. L'énumération est close ici et non dans l'app : une clé
   * inconnue est un refus, pas un silence.
   */
  redactionManner: z.enum(REDACTION_MANNER_KEYS as [string, ...string[]]).nullable().optional(),
  redactionNotes: z.string().trim().max(REDACTION_NOTES_MAX).nullable().optional(),
});

/** Ce que `serializeTripSettings` attend du carnet, et rien de plus. */
const settingsInclude = {
  members: {
    // **Les invitations en attente aussi**, désormais : la feuille « Inviter un
    // proche » les montre — c'est à elles que s'adresse l'action « Renvoyer » —
    // et les cacher faisait disparaître quelqu'un qu'on venait d'inviter.
    // Seuls les retirés restent hors de la liste.
    where: { status: { in: ["active" as const, "invited" as const] } },
    orderBy: { invitedAt: "asc" as const },
    include: { account: true },
  },
  // Le propriétaire n'a pas de ligne dans `memo_members` : il se lit ici, et le
  // sérialiseur le pose en tête de la liste.
  owner: true,
  renders: {
    where: { status: "ready" as const },
    orderBy: { createdAt: "desc" as const },
    take: 1,
  },
};

async function readSettings(context: AppContext, accountId: string, memoId: string) {
  const [memo, account] = await Promise.all([
    context.prisma.memo.findFirst({
      where: { id: memoId, ...visibleToAccount(accountId) },
      include: settingsInclude,
    }),
    // Le fuseau du lecteur : le crédit du jour se lit à la minuit de celui qui
    // lit.
    context.prisma.account.findUniqueOrThrow({
      where: { id: accountId },
      select: { id: true, timeZone: true },
    }),
  ]);

  if (!memo) throw new HttpError(404, "Ce voyage n’existe pas.");

  // Le crédit du jour **du voyage** — partagé entre ses co-voyageurs —, vu par
  // celui qui lit : illimité s'il est abonné.
  const [dailyCredit, storyStarted, reachable, notifications, stepCount, isUnlimited] =
    await Promise.all([
      readDailyCredit(context.prisma, { memoId: memo.id, viewer: account }),
      hasWrittenStory(context.prisma, memo.id),
      reachablePagesOf(context, memo),
      // Les alertes **de qui lit** : chacun a les siennes (D13, 19/10/2026).
      readTripNotificationPreferences(context.prisma, memo.id, accountId),
      // Le droit de choisir sa manière d'être rédigé se lit ici (T292) : l'app
      // ne recalcule pas la règle, elle lit `redaction.isAvailable`.
      context.prisma.memoStep.count({ where: { memoId: memo.id } }),
      hasUnlimitedAccess(context.prisma, accountId),
    ]);

  return serializeTripSettings(
    memo,
    dailyCredit,
    accountId,
    notifications,
    storyStarted,
    reachable,
    mannerAccess({ isUnlimited, stepCount }),
  );
}

/**
 * Ce que le carnet peut atteindre, pour chacun des cinq ratios : les étapes
 * écrites à leurs vraies pages de récit (`photoBudgetFor` au ratio essayé),
 * celles qui restent à raconter estimées sur la durée et le rythme
 * (`reachablePageRange`).
 */
async function reachablePagesOf(
  context: AppContext,
  memo: Pick<
    Memo,
    "id" | "targetPageCount" | "photoTextRatio" | "startDate" | "endDate" | "narrationPace" | "funFactsEnabled" | "decorationQuota"
  >,
) {
  const days = tripDays(memo.startDate, memo.endDate);
  // Sans date de fin, le nombre d'étapes à venir est inconnu : l'app ne juge
  // aucune cible plutôt que d'en refuser une sur une supposition.
  if (!days) return null;
  const written = await context.prisma.entry.findMany({
    where: { memoId: memo.id, kind: { not: "photo" }, OR: [{ editedText: { not: null } }, { redactedText: { not: null } }] },
    select: { editedText: true, redactedText: true, transcript: true, prefersTranscript: true },
  });
  // Le texte **qui sera imprimé** (`finalTextOf`) : une fiche qui garde sa
  // transcription littérale ne fait pas le même nombre de signes, donc pas le
  // même nombre de pages.
  const texts = written.map((entry) => (finalTextOf(entry) ?? "").trim()).filter(Boolean);
  const density = pageDensity(memo.targetPageCount, days, memo.photoTextRatio);
  return Object.fromEntries(
    PHOTO_RATIOS.map((ratio) => {
      const writtenStepPages = texts.map(
        (text) => photoBudgetFor(text, { photoTextRatio: ratio, funFactsEnabled: memo.funFactsEnabled, decorationQuota: memo.decorationQuota }).pages,
      );
      const { min, max } = reachablePageRange({ ratio, density, days, pace: memo.narrationPace, writtenStepPages });
      return [ratio, { min, max }];
    }),
  );
}

export function registerTripSettingsRoutes(app: FastifyInstance, context: AppContext) {
  app.get("/v1/trips/:id/settings", async (request) => {
    const { id } = params.parse(request.params);
    return readSettings(context, accountIdOf(request), id);
  });

  app.patch("/v1/trips/:id/settings", async (request) => {
    const { id } = params.parse(request.params);
    const body = updateBody.parse(request.body);
    const accountId = accountIdOf(request);

    // Une date de départ se corrige, elle ne s'efface pas (T238) : absente,
    // elle n'est pas touchée ; `null`, c'est un refus.
    if (body.startDate === null) throw startDateRequired();

    // L'appartenance se vérifie **avant** l'écriture, et pas seulement par le
    // `where` de l'update : un `updateMany` qui ne touche aucune ligne réussit
    // silencieusement, et l'app croirait son réglage enregistré.
    const visible = await context.prisma.memo.findFirst({
      where: { id, ...visibleToAccount(accountId) },
      select: { id: true },
    });
    if (!visible) throw new HttpError(404, "Ce voyage n’existe pas.");

    // Les dates qui bougent réécrivent la colonne `stage`, pour qu'elle ne
    // contredise pas ce que l'app lit — l'état se lit sur les dates
    // (`services/tripStage.ts`), la colonne n'est qu'un repli sans date.
    const datesChanged = body.startDate !== undefined || body.endDate !== undefined;
    const current = datesChanged
      ? await context.prisma.memo.findUniqueOrThrow({
          where: { id },
          select: { startDate: true, endDate: true },
        })
      : null;
    const nextStart = body.startDate !== undefined ? body.startDate : current?.startDate;
    const nextEnd = body.endDate !== undefined ? body.endDate : current?.endDate;

    // La cible ne change que deux fois une fois le récit commencé
    // (`services/pageTarget.ts`). L'app prévient avant ; le serveur tranche.
    const pageTarget = body.targetPageCount !== undefined
      ? await countPageTargetChange(context, id, body.targetPageCount)
      : null;

    // **Le ratio change, le palier suit** (Hugo, 18/10/2026) : les paliers
    // dépendent du ratio. Une cible posée sur un palier (« Compact »…) passe
    // au même palier du nouveau ratio, sans compter comme un changement de
    // cible — le voyageur n'a pas changé d'avis sur la longueur. Une cible
    // personnalisée ne bouge pas : l'app vérifie qu'elle reste atteignable.
    const retargeted =
      body.photoTextRatio !== undefined && body.targetPageCount === undefined
        ? await presetTargetForRatio(context, id, body.photoTextRatio, nextStart, nextEnd)
        : null;

    // **La manière d'être rédigé est gardée** (T292) : abonné illimité, ou
    // carnet d'une seule étape, où la reprise ne coûte qu'un appel. Le refus
    // est un 402 et non un 403 : ce n'est pas un droit qui manque, c'est un
    // abonnement, et l'app sait ouvrir le paywall sur ce code.
    //
    // ⚠️ `mannerChanged` compare à ce qui est en base, pas à `undefined` :
    // réécrire la même manière ne doit pas lancer une reprise payée.
    const touchesManner =
      body.redactionManner !== undefined || body.redactionNotes !== undefined;
    let mannerChanged = false;
    if (touchesManner) {
      const [before, stepCount, isUnlimited] = await Promise.all([
        context.prisma.memo.findUniqueOrThrow({
          where: { id },
          select: { redactionManner: true, redactionNotes: true },
        }),
        context.prisma.memoStep.count({ where: { memoId: id } }),
        hasUnlimitedAccess(context.prisma, accountId),
      ]);
      const access = mannerAccess({ isUnlimited, stepCount });
      if (!access.allowed) {
        throw new HttpError(
          402,
          "Choisir sa manière d'être rédigé demande l'abonnement illimité : " +
            "changer de manière fait reprendre tout le carnet.",
          "redaction_manner_needs_unlimited",
        );
      }
      const nextManner =
        body.redactionManner !== undefined ? body.redactionManner : before.redactionManner;
      const nextNotes =
        body.redactionNotes !== undefined
          ? cleanNotes(body.redactionNotes)
          : before.redactionNotes;
      mannerChanged =
        mannerOf(nextManner) !== mannerOf(before.redactionManner) ||
        nextNotes !== before.redactionNotes;
    }

    await context.prisma.memo.update({
      where: { id },
      data: {
        ...(body.name !== undefined ? { title: body.name } : {}),
        ...(body.startDate !== undefined ? { startDate: body.startDate } : {}),
        ...(body.endDate !== undefined ? { endDate: body.endDate } : {}),
        ...(datesChanged ? { stage: stageFromDates(nextStart, nextEnd) } : {}),
        ...(body.narrationPace !== undefined
          ? { narrationPace: normalizeNarrationPace(body.narrationPace) }
          : {}),
        ...(body.theme !== undefined ? { theme: body.theme } : {}),
        ...(body.isPublicGallery !== undefined ? { isPublicGallery: body.isPublicGallery } : {}),
        ...(body.photoTextRatio !== undefined ? { photoTextRatio: body.photoTextRatio } : {}),
        ...(body.targetPageCount !== undefined ? { targetPageCount: body.targetPageCount } : {}),
        ...(retargeted !== null ? { targetPageCount: retargeted } : {}),
        ...(pageTarget?.counts
          ? { pageTargetChanges: { increment: 1 }, pageTargetRewriteAvailable: true }
          : {}),
        ...(body.funFactsEnabled !== undefined ? { funFactsEnabled: body.funFactsEnabled } : {}),
        ...(body.rulesEnabled !== undefined ? { rulesEnabled: body.rulesEnabled } : {}),
        ...(body.photoFramesEnabled !== undefined
          ? { photoFramesEnabled: body.photoFramesEnabled }
          : {}),
        ...(body.decorationQuota !== undefined ? { decorationQuota: body.decorationQuota } : {}),
        ...(body.fontDisplay !== undefined ? { fontDisplay: body.fontDisplay } : {}),
        ...(body.fontTitle !== undefined ? { fontTitle: body.fontTitle } : {}),
        ...(body.fontHand !== undefined ? { fontHand: body.fontHand } : {}),
        ...(body.fontFacts !== undefined ? { fontFacts: body.fontFacts } : {}),
        ...(body.quizEnabled !== undefined ? { quizEnabled: body.quizEnabled } : {}),
        ...(body.freeZonesEnabled !== undefined ? { freeZonesEnabled: body.freeZonesEnabled } : {}),
        ...(body.crosswordEnabled !== undefined
          ? { crosswordEnabled: body.crosswordEnabled }
          : {}),
        ...(body.redactionManner !== undefined ? { redactionManner: body.redactionManner } : {}),
        ...(body.redactionNotes !== undefined
          ? { redactionNotes: cleanNotes(body.redactionNotes) }
          : {}),
      },
    });

    // **Changer de manière reprend tout le carnet**, et l'app l'a annoncé
    // avant d'envoyer (T292) : le consentement est déjà donné, on ne le
    // redemande pas par un drapeau à un coup comme le fait la cible de pages.
    // Les étapes corrigées à la main ne sont pas touchées — `rewriteTrip` ne
    // les sélectionne pas.
    //
    // ⚠️ Une manière réécrite **à l'identique** ne reprend rien : toucher le
    // réglage pour revenir à ce qu'il était ne doit pas coûter un passage.
    if (mannerChanged) {
      await context.queue.publish<RewriteTripJob>(JOB_NAMES.rewriteTrip, { memoId: id });
    }

    // Les alertes ne vont pas sur le voyage : elles sont **à qui écrit**, et
    // celles de ses co-voyageurs ne bougent pas (D13, 19/10/2026).
    await writeTripNotificationPreferences(context.prisma, id, accountId, {
      notificationsEnabled: body.notificationsEnabled,
      notifyWritingReminder: body.notifications?.writingReminder,
      notifyNewStory: body.notifications?.newStory,
      notifyWeeklyDigest: body.notifications?.weeklyDigest,
      notifyTripEnd: body.notifications?.tripEndReminder,
    });

    // Une date de fin qui recule dans le passé ferme le voyage, mais
    // **n'arrête aucun abonnement** (Hugo, 03/10/2026) : l'illimité court
    // jusqu'à ce qu'on le résilie. L'accueil rappelle qu'on peut le couper
    // (`subscriptionOutlivesTrip`).

    // Les jours du voyage se comptent sur ses dates (T227).
    if (datesChanged) await refreshTripFactsQuietly(context, id);

    // On relit tout plutôt que de rendre ce qu'on vient d'écrire : la réponse
    // est ce que l'app garde à l'écran, et une réponse partielle effacerait le
    // reste de la page. Même règle que `PATCH /v1/profile`.
    return readSettings(context, accountId, id);
  });

  /**
   * Réécrit les étapes déjà écrites à la cible en cours : « Étoffer » ou
   * « Condenser » le début du carnet après un changement de cible.
   *
   * **Une fois par changement** : le drapeau tombe avant l'envoi, pour que deux
   * touches ne lancent pas deux passages payés. Les souvenirs corrigés à la
   * main ne sont pas touchés — `redactEntry` les laisse, comme toujours.
   */
  app.post("/v1/trips/:id/page-target/rewrite", async (request, reply) => {
    const { id } = params.parse(request.params);
    const accountId = accountIdOf(request);
    await assertVisible(context, accountId, id);

    const claimed = await context.prisma.memo.updateMany({
      where: { id, pageTargetRewriteAvailable: true },
      data: { pageTargetRewriteAvailable: false },
    });
    if (claimed.count === 0) {
      throw new HttpError(
        409,
        "Les étapes déjà écrites ont déjà été réécrites pour ce changement de cible.",
        "page_target_rewrite_unavailable",
      );
    }

    await context.queue.publish<RewriteTripJob>(JOB_NAMES.rewriteTrip, { memoId: id });
    return reply.code(202).send(await readSettings(context, accountId, id));
  });

  /**
   * **Tout faire reprendre, sans rien changer** (T292) : le bouton de l'abonné
   * qui veut repasser son carnet dans la manière en cours — après une
   * correction de ses indications, ou simplement parce que le modèle a
   * progressé.
   *
   * Pas de drapeau à un coup, contrairement à la cible de pages : ici le geste
   * **est** la demande, il n'est pas la conséquence d'un réglage touché. Il est
   * donc rejouable, et c'est voulu.
   *
   * Même garde que l'écriture de la manière : abonné illimité, ou carnet d'une
   * seule étape. Les souvenirs corrigés à la main ne sont pas touchés.
   */
  app.post("/v1/trips/:id/redaction/rewrite", async (request, reply) => {
    const { id } = params.parse(request.params);
    const accountId = accountIdOf(request);
    await assertVisible(context, accountId, id);

    const [stepCount, isUnlimited] = await Promise.all([
      context.prisma.memoStep.count({ where: { memoId: id } }),
      hasUnlimitedAccess(context.prisma, accountId),
    ]);
    if (!mannerAccess({ isUnlimited, stepCount }).allowed) {
      throw new HttpError(
        402,
        "Faire reprendre tout le carnet demande l'abonnement illimité.",
        "redaction_manner_needs_unlimited",
      );
    }

    await context.queue.publish<RewriteTripJob>(JOB_NAMES.rewriteTrip, { memoId: id });
    return reply.code(202).send(await readSettings(context, accountId, id));
  });

  /**
   * Retire un co-voyageur du voyage.
   *
   * **Ses souvenirs restent.** Ils appartiennent au récit, pas à la personne —
   * c'est déjà pour ça qu'`entries` n'a pas de colonne d'auteur. On ne retire
   * qu'un droit d'écrire, jamais du texte écrit.
   *
   * `status: "removed"` plutôt qu'une suppression de ligne : la contrainte
   * d'unicité `(memoId, invitedEmail)` doit continuer d'empêcher qu'on réinvite
   * deux fois la même adresse, et l'historique d'un voyage partagé se lit.
   */
  app.delete("/v1/trips/:id/members/:memberId", async (request) => {
    const { id, memberId } = memberParams.parse(request.params);
    const accountId = accountIdOf(request);

    await assertVisible(context, accountId, id);

    const member = await context.prisma.memoMember.findFirst({
      where: { id: memberId, memoId: id },
      select: { id: true },
    });
    if (!member) throw new HttpError(404, "Ce co-voyageur n’est pas sur ce voyage.");

    // Le propriétaire n'a pas de ligne dans `memo_members` : il ne peut donc
    // pas être visé ici, et c'est le garde-fou le plus sûr qui soit — il n'y a
    // rien à supprimer, pas même par erreur.
    await context.prisma.memoMember.update({
      where: { id: memberId },
      data: { status: "removed" },
    });

    return readSettings(context, accountId, id);
  });

  /**
   * Renvoie son lien d'invitation à quelqu'un qui n'est jamais entré.
   *
   * ⚠️ **Rien ne part encore.** `services/mailer.ts` ne sait écrire qu'un seul
   * message, celui du mot de passe oublié : la route vérifie l'appartenance,
   * repousse la
   * date d'invitation — ce qui fait repartir tout compteur d'expiration qu'on
   * posera dessus — et rend 204. C'est volontairement peu : mieux vaut une
   * route honnête qu'un bouton qui prétend avoir envoyé.
   */
  app.post("/v1/trips/:id/members/:memberId/invitation", async (request, reply) => {
    const { id, memberId } = memberParams.parse(request.params);
    const accountId = accountIdOf(request);

    await assertVisible(context, accountId, id);

    const member = await context.prisma.memoMember.findFirst({
      where: { id: memberId, memoId: id, status: "invited" },
      select: { id: true },
    });
    if (!member) {
      throw new HttpError(404, "Cette invitation n’existe pas, ou elle a déjà été acceptée.");
    }

    await context.prisma.memoMember.update({
      where: { id: memberId },
      data: { invitedAt: new Date() },
    });

    return reply.code(204).send();
  });
}

const memberParams = z.object({ id: z.string().uuid(), memberId: z.string().uuid() });

/**
 * Le voyage existe et ce compte y a sa place.
 *
 * Vérifié **avant** l'écriture, et pas seulement par le `where` de l'update :
 * un `updateMany` qui ne touche aucune ligne réussit silencieusement, et l'app
 * croirait son geste enregistré.
 */
async function assertVisible(context: AppContext, accountId: string, memoId: string) {
  const visible = await context.prisma.memo.findFirst({
    where: { id: memoId, ...visibleToAccount(accountId) },
    select: { id: true },
  });
  if (!visible) throw new HttpError(404, "Ce voyage n’existe pas.");
}

/**
 * La cible d'un palier, recalculée pour un nouveau ratio ; `null` pour une
 * cible personnalisée, ou un ratio qui ne change pas.
 */
async function presetTargetForRatio(
  context: AppContext,
  memoId: string,
  nextRatio: number,
  nextStart: Date | null | undefined,
  nextEnd: Date | null | undefined,
): Promise<number | null> {
  const memo = await context.prisma.memo.findUniqueOrThrow({
    where: { id: memoId },
    select: { targetPageCount: true, photoTextRatio: true, startDate: true, endDate: true },
  });
  if (memo.photoTextRatio === nextRatio) return null;
  const before = tripDays(memo.startDate, memo.endDate);
  const tier = pageTargetTierOf(memo.targetPageCount, before, memo.photoTextRatio);
  if (!tier) return null;
  const days = tripDays(nextStart === undefined ? memo.startDate : nextStart, nextEnd === undefined ? memo.endDate : nextEnd);
  return pageTargetTiers(days, nextRatio)[tier];
}

/**
 * Un changement de cible : compte-t-il, et reste-t-il de quoi le faire ?
 *
 * La même valeur renvoyée n'est pas un changement (un `PATCH` rejoué), et un
 * changement avant la première étape écrite ne compte pas. Au-delà de la
 * limite, 409 `page_target_limit_reached` — l'app l'a déjà dit en orange.
 */
async function countPageTargetChange(context: AppContext, memoId: string, next: number) {
  const memo = await context.prisma.memo.findUniqueOrThrow({
    where: { id: memoId },
    select: { targetPageCount: true, pageTargetChanges: true },
  });
  if (memo.targetPageCount === next) return { counts: false };
  if (!(await hasWrittenStory(context.prisma, memoId))) return { counts: false };
  if (pageTargetChangesLeft(memo.pageTargetChanges) === 0) {
    throw new HttpError(
      409,
      "Tu as déjà changé deux fois le nombre de pages cible de ce voyage.",
      "page_target_limit_reached",
      { pageTargetChangesLeft: 0 },
    );
  }
  return { counts: true };
}
