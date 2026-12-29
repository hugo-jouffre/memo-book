import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { AppContext } from "../context.js";
import { normalizeAccessCode } from "../lib/accessCode.js";
import { HttpError } from "../lib/httpError.js";
import { accountIdOf } from "../plugins/auth.js";
import { publicApiBaseUrl } from "../services/avatars.js";
import { readDailyCredits, type DailyCredit } from "../services/dailyCredit.js";
import {
  createMemoFor,
  deletedForAccount,
  isTakenId,
  visibleToAccount,
} from "../services/memoOwnership.js";
import { normalizeNarrationPace } from "../services/narrationPace.js";
import { hasUnlimitedAccess } from "../services/subscriptions.js";
import { coverPhotoInclude } from "./tripPhotos.js";
import { effectiveStage, stageFromDates } from "../services/tripStage.js";
import { refreshTripFactsQuietly } from "../services/tripFacts.js";
import {
  serializeGalleryCategory,
  serializeGalleryTrip,
  serializeDeletedTrip,
  serializeShowcase,
  serializeTraveller,
  serializeTrip,
  serializeTripStep,
  serializeTripTheme,
} from "./appSerializers.js";

/**
 * Les trois écrans qui montrent des voyages : l'accueil, un voyage ouvert, et
 * la galerie des carnets de la communauté.
 *
 * Ils tiennent sur **une réponse chacun**. L'accueil de l'app est une seule
 * vue : la découper en trois appels ferait apparaître ses morceaux les uns
 * après les autres, et c'est exactement ce qu'on ne veut pas voir au
 * lancement.
 *
 * Ces routes exigent une **session de compte**, pas un token d'appareil : elles
 * parlent d'une personne, de ses voyages et de ceux où elle est invitée. La
 * galerie ne montre les voyages de personne en particulier, mais son appel à
 * l'action dépend de ce que *celui qui regarde* a déjà ouvert — elle a donc
 * besoin de savoir qui il est.
 */

/**
 * L'identifiant d'un voyage.
 *
 * Il n'est **pas** validé par Zod, et c'est voulu : une chaîne qui n'est pas un
 * UUID faisait remonter un 400 « Requête invalide. » jusqu'à l'écran du voyage,
 * qui l'affichait tel quel. Or du point de vue de l'appelant, un identifiant
 * mal formé et un identifiant inconnu disent la même chose — ce voyage n'existe
 * pas — et c'est déjà ce que cette route répond à quelqu'un qui n'y participe
 * pas. Un seul message, donc, et un seul code.
 */
const idParams = z.object({ id: z.string().min(1).max(64) });

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Ce dont `serializeTrip` a besoin, et rien de plus. */
const tripInclude = {
  members: {
    where: { status: { not: "removed" as const } },
    include: { account: true },
    orderBy: { invitedAt: "asc" as const },
  },
  // Un invité voit le visage du propriétaire (T344), qui n'est pas un membre.
  owner: true,
  // **La photo du voyage quand aucune n'a été choisie** : la règle vit dans
  // `tripPhotos.ts`, et toutes les routes la lisent là — la conversation
  // comprise, qui ne l'élisait pas (28/10/2026). ⚠️ À ne pas confondre avec la
  // couverture **imprimée** du carnet, verticale, qui suit son propre parcours
  // (`routes/covers.ts`).
  ...coverPhotoInclude,
} as const;

/**
 * Ce que les six étapes de la création remplissent, et rien d'autre.
 *
 * Une seule des six est obligatoire : le **titre**, parce qu'un carnet sans
 * titre n'existe pas. Toutes les autres portent un « Passer » dans la maquette,
 * et passer veut dire `null` — pas une valeur inventée. Le rapport image/texte
 * fait exception : il a une valeur d'équilibre en base (50), c'est elle qui
 * s'applique quand on saute l'étape.
 */
const tripDraft = z.object({
  // Le thème narratif, tel qu’il se lit : « Gastronomie », « Tour du monde »,
  // ou la phrase libre de « Autre ». Il part tel quel dans le contexte de
  // l’agent de rédaction, d’où du texte et non une clé.
  theme: z.string().trim().min(1).max(200).nullish(),
  title: z.string().trim().min(1, "le titre est requis").max(200),
  startDate: z.coerce.date().nullish(),
  endDate: z.coerce.date().nullish(),
  // Le rythme des relances. L'app envoie la clé (`daily`, `weekly`…) ; un
  // ancien client qui enverrait encore le libellé de son écran est ramené à la
  // clé à l'entrée — voir `services/narrationPace.ts`.
  narrationPace: z.string().trim().min(1).max(100).nullish(),
  photoTextRatio: z.number().int().min(0).max(100).optional(),
});

/**
 * La création, c'est le brouillon **et l'identifiant que l'app a choisi**.
 *
 * Un voyage se crée hors ligne de bout en bout (Hugo, 01/10/2026) : l'app
 * tire son UUID au moment où on valide, ouvre le voyage, y fait raconter, et
 * n'envoie le tout qu'au retour du réseau. L'identifiant doit donc être le
 * même avant et après — les vocaux en file le portent déjà. Il est optionnel :
 * un client d'avant le 01/10 n'en envoie pas, et le serveur en tire un.
 */
const newTrip = tripDraft.extend({
  id: z.string().regex(UUID_PATTERN, "identifiant de voyage invalide").optional(),
});

/**
 * **Un voyage a une date de départ** (T238, 06/10/2026) : l'app ne laisse plus
 * créer un voyage sans elle, et le serveur le refuse aussi — c'est d'elle que
 * dépendent l'état du voyage (à venir, en cours), le crédit du jour, les
 * notifications et les chiffres du carnet. Un code à lui, pour que l'app
 * pointe le champ au lieu d'afficher « Requête invalide ».
 */
export function startDateRequired(): HttpError {
  return HttpError.badRequest("Choisis la date de départ de ton voyage.", "start_date_required");
}

/** « Rejoins une aventure » : le code tel qu'il a été collé. */
const joinBody = z.object({ code: z.string().trim().min(1).max(40) });

// `stageFromDates` vit dans `services/tripStage.ts` : la colonne `memos.stage`
// est écrite à la création, mais c'est sur les **dates** que l'état se lit
// ensuite — un voyage se termine par le calendrier, pas par un geste.

/**
 * Un voyage ouvert, tel que `GET /v1/trips/:id` le répond.
 *
 * Extrait pour être réutilisé par la validation d'une étape
 * (`routes/steps.ts`) : on modifie une chose, on relit tout — même contrat que
 * `tripSettings.ts`'s `readSettings`.
 */
export async function loadTripDetail(context: AppContext, accountId: string, memoId: string) {
  // Postgres refuse de comparer une colonne `uuid` à une chaîne qui n'en est
  // pas une : sans ce garde-fou, la requête lève au lieu de ne rien trouver.
  if (!UUID_PATTERN.test(memoId)) throw HttpError.notFound("Voyage introuvable.");

  const memo = await context.prisma.memo.findFirst({
    where: { id: memoId, ...visibleToAccount(accountId) },
    include: {
      ...tripInclude,
      steps: {
        orderBy: { number: "asc" },
        include: {
          entries: {
            // `weatherKey` et `temperatureC` : le temps qu'il faisait, relevé
            // souvenir par souvenir, dont l'étape tire le sien (T263,
            // `services/stepWeather.ts`). Dans l'ordre du récit — c'est le
            // premier qui a parlé du temps qui l'emporte.
            select: {
              id: true,
              kind: true,
              // Ce qui nomme l'étape quand son lieu manque (T351).
              suggestedTitle: true,
              weatherKey: true,
              temperatureC: true,
              media: { select: { storageKey: true, thumbStorageKey: true, cdnUrl: true } },
            },
            orderBy: [{ capturedAt: "asc" }, { createdAt: "asc" }],
          },
        },
      },
    },
  });

  if (!memo) throw HttpError.notFound("Voyage introuvable.");

  // **Le crédit du jour d'un voyage en cours**, comme sur l'accueil
  // (03/10/2026) : l'app garde ce détail pour ouvrir la conversation hors
  // ligne, et le crédit qu'elle y lit doit être là — sans lui, ni
  // avertissement à 4:30 ni coupure à 5:00. Vu par celui qui lit : son fuseau,
  // et s'il raconte sans limite.
  const now = new Date();
  let dailyCredit: DailyCredit | undefined;
  if (effectiveStage(memo, now) === "ongoing") {
    const [viewer, isUnlimited] = await Promise.all([
      context.prisma.account.findUniqueOrThrow({ where: { id: accountId }, select: { id: true, timeZone: true } }),
      hasUnlimitedAccess(context.prisma, accountId, now),
    ]);
    const credits = await readDailyCredits(context.prisma, { memoIds: [memo.id], viewer, isUnlimited, now });
    dailyCredit = credits.get(memo.id);
  }

  const publicBaseUrl = publicApiBaseUrl(context.env);
  const trip = serializeTrip(memo, { viewerAccountId: accountId, dailyCredit, publicBaseUrl });

  return {
    trip,
    prompt: memo.prompt,
    steps: memo.steps.map((step) => serializeTripStep(step, trip.companions, publicBaseUrl)),
  };
}

export function registerHomeRoutes(app: FastifyInstance, context: AppContext): void {
  /**
   * Tout ce qu'il faut pour dessiner l'accueil.
   *
   * Les voyages arrivent dans **une** liste : c'est `stage` qui les range, pas
   * trois tableaux que le serveur devrait tenir cohérents entre eux. Le tri
   * final est fait côté app, une fois, à la réception.
   */
  app.get("/v1/home", async (request) => {
    const accountId = accountIdOf(request);
    const now = new Date();

    const [account, memos, deletedMemos, showcase] = await Promise.all([
      // Les abonnements viennent avec le compte : `serializeTraveller` en tire
      // l'accès illimité et la fin de la période payée, qui ouvre l'alerte
      // « ton abonnement s'est arrêté ». Un `include` et non un second appel —
      // c'est la même ligne.
      context.prisma.account.findUniqueOrThrow({
        where: { id: accountId },
        include: { subscriptions: { orderBy: { createdAt: "desc" } } },
      }),

      context.prisma.memo.findMany({
        where: visibleToAccount(accountId),
        orderBy: { createdAt: "desc" },
        include: tripInclude,
      }),

      // **La corbeille** — les voyages jetés, du plus récent au plus ancien.
      // Une requête à part et volontairement maigre : la section du bas de
      // l'accueil n'affiche qu'un titre et une date, et charger `tripInclude`
      // pour des voyages qu'on ne lit pas serait payer le prix d'un accueil
      // entier pour une ligne grise. Vide pour presque tout le monde, presque
      // tout le temps.
      context.prisma.memo.findMany({
        where: deletedForAccount(accountId),
        orderBy: { deletedAt: "desc" },
        select: {
          id: true,
          title: true,
          coverPhotoUrl: true,
          startDate: true,
          endDate: true,
          deletedAt: true,
        },
      }),

      // La carte de découverte : la première active dont la fenêtre est
      // ouverte. `position` tranche entre deux campagnes qui se chevauchent.
      context.prisma.showcase.findFirst({
        where: {
          isActive: true,
          AND: [
            { OR: [{ startsAt: null }, { startsAt: { lte: new Date() } }] },
            { OR: [{ endsAt: null }, { endsAt: { gte: new Date() } }] },
          ],
        },
        orderBy: { position: "asc" },
      }),
    ]);

    const traveller = serializeTraveller(account, memos, now);

    // Le crédit du jour de chaque voyage **en cours** : c'est lui que vise le
    // vocal de l'accueil, et sa feuille d'enregistrement prévient à 4:30 comme
    // celle du chat. Une requête pour tous, aucune s'il n'y en a pas.
    const ongoing = memos.filter((memo) => effectiveStage(memo, now) === "ongoing").map((memo) => memo.id);
    const credits = await readDailyCredits(context.prisma, {
      memoIds: ongoing,
      viewer: account,
      isUnlimited: traveller.isUnlimited,
      now,
    });

    return {
      traveller,
      trips: memos.map((memo) =>
        serializeTrip(memo, {
          viewerAccountId: accountId,
          dailyCredit: credits.get(memo.id),
          publicBaseUrl: publicApiBaseUrl(context.env),
        }),
      ),
      deletedTrips: deletedMemos.map(serializeDeletedTrip),
      showcase: showcase ? serializeShowcase(showcase) : null,
    };
  });

  /**
   * Un voyage ouvert : sa couverture, la relance de MemoBook, et ses étapes —
   * et, en cours, le crédit du jour (`trip.dailyCredit`, comme l'accueil).
   *
   * L'accès passe par `visibleToAccount` : un invité voit le voyage, quelqu'un
   * qui n'y participe pas reçoit un 404 — et non un 403, qui confirmerait
   * l'existence du carnet.
   */
  app.get("/v1/trips/:id", async (request) => {
    const accountId = accountIdOf(request);
    const { id } = idParams.parse(request.params);
    return loadTripDetail(context, accountId, id);
  });

  /**
   * Crée un voyage — la sortie des six étapes de « Créer un voyage ».
   *
   * Elle répond **le code d'accès en plus du voyage**, parce que la dernière
   * étape ne montre que lui : c'est la seule réponse de l'app qui l'expose, et
   * elle l'expose à celui qui vient de créer le carnet.
   *
   * La création se fait à la validation de l'avant-dernière étape, et non au
   * « Commencer ! » de la fin : le code se partage avant que le voyage ne
   * s'ouvre, donc le voyage doit exister avant l'écran qui le partage.
   *
   * **Elle se rejoue.** L'app crée hors ligne et envoie plus tard, depuis une
   * file : un envoi dont la réponse s'est perdue repart sous le même
   * identifiant. Le serveur reconnaît alors le voyage de ce compte, y pose le
   * dernier brouillon — on a pu corriger les dates entre-temps — et rend le
   * **même** code d'accès, en 200. Un identifiant qui désigne le voyage de
   * quelqu'un d'autre est refusé (409) sans rien dire de ce voyage.
   */
  app.post("/v1/trips", async (request, reply) => {
    const accountId = accountIdOf(request);
    const { id, ...draft } = newTrip.parse(request.body ?? {});

    if (draft.startDate && draft.endDate && draft.endDate < draft.startDate) {
      throw HttpError.badRequest("La date de fin précède la date de début.");
    }

    const fields = {
      title: draft.title,
      theme: draft.theme ?? null,
      startDate: draft.startDate ?? null,
      endDate: draft.endDate ?? null,
      narrationPace: normalizeNarrationPace(draft.narrationPace),
      ...(draft.photoTextRatio === undefined ? {} : { photoTextRatio: draft.photoTextRatio }),
      stage: stageFromDates(draft.startDate ?? null, draft.endDate ?? null),
    };

    const replay = async () => {
      if (!id) return null;
      const existing = await context.prisma.memo.findUnique({
        where: { id },
        select: { ownerAccountId: true, startDate: true },
      });
      if (!existing) return null;
      if (existing.ownerAccountId !== accountId) {
        throw HttpError.conflict("Ce voyage existe déjà.");
      }
      // Un renvoi d'un voyage **déjà créé** sans date de départ (une file d'un
      // build d'avant T238) ne l'efface pas : il garde celle qu'il a.
      const replayed = draft.startDate
        ? fields
        : {
            ...fields,
            startDate: existing.startDate,
            stage: stageFromDates(existing.startDate, draft.endDate ?? null),
          };
      const memo = await context.prisma.memo.update({
        where: { id },
        data: replayed,
        include: tripInclude,
      });
      return reply
        .code(200)
        .send({ trip: serializeTrip(memo, { viewerAccountId: accountId }), accessCode: memo.accessCode });
    };

    const replayed = await replay();
    if (replayed) return replayed;

    if (!draft.startDate) throw startDateRequired();

    try {
      const memo = await createMemoFor(context.prisma, accountId, { ...(id ? { id } : {}), ...fields });
      return reply.code(201).send({
        trip: serializeTrip({ ...memo, members: [] }, { viewerAccountId: accountId }),
        accessCode: memo.accessCode,
      });
    } catch (error) {
      // Deux envois du même voyage dans la même seconde — le retour du réseau
      // et le retour dans l'app : le second trouve la ligne du premier.
      if (id && isTakenId(error)) {
        const replayedLate = await replay();
        if (replayedLate) return replayedLate;
      }
      throw error;
    }
  });

  /**
   * Corrige un voyage avec les mêmes six champs.
   *
   * Elle existe pour la **flèche de retour** de la création : revenir sur les
   * dates après avoir vu le code d'accès ne doit pas créer un second voyage.
   * Le code, lui, ne bouge jamais — il a peut-être déjà été envoyé à quelqu'un.
   */
  app.patch("/v1/trips/:id", async (request) => {
    const accountId = accountIdOf(request);
    const { id } = idParams.parse(request.params);
    const draft = tripDraft.parse(request.body ?? {});

    if (!UUID_PATTERN.test(id)) throw HttpError.notFound("Voyage introuvable.");
    // Les six champs repartent ensemble : un brouillon sans date de départ
    // l'effacerait (T238).
    if (!draft.startDate) throw startDateRequired();

    if (draft.startDate && draft.endDate && draft.endDate < draft.startDate) {
      throw HttpError.badRequest("La date de fin précède la date de début.");
    }

    const existing = await context.prisma.memo.findFirst({
      where: { id, ...visibleToAccount(accountId) },
      select: { id: true },
    });
    if (!existing) throw HttpError.notFound("Voyage introuvable.");

    await context.prisma.memo.update({
      where: { id },
      data: {
        title: draft.title,
        theme: draft.theme ?? null,
        startDate: draft.startDate ?? null,
        endDate: draft.endDate ?? null,
        narrationPace: normalizeNarrationPace(draft.narrationPace),
        ...(draft.photoTextRatio === undefined ? {} : { photoTextRatio: draft.photoTextRatio }),
        stage: stageFromDates(draft.startDate ?? null, draft.endDate ?? null),
      },
    });
    // Les jours du voyage se comptent sur ses dates (T227) : on recompte, puis
    // on relit ce qu'on rend.
    await refreshTripFactsQuietly(context, id);
    const memo = await context.prisma.memo.findUniqueOrThrow({ where: { id }, include: tripInclude });

    return { trip: serializeTrip(memo, { viewerAccountId: accountId }), accessCode: memo.accessCode };
  });

  /**
   * Rejoindre le voyage de quelqu'un par son code d'accès — « Rejoins une
   * aventure », dans la feuille « Nouveau carnet ».
   *
   * **Le code est le droit d'entrer** : c'est pour ça qu'il se partage. Qui le
   * tient devient co-voyageur actif, sans que le propriétaire ait à l'accepter.
   * La route est rejouable — le propriétaire, ou un co-voyageur déjà entré,
   * retrouve simplement le voyage — et une invitation envoyée à l'adresse du
   * compte se referme sur lui au lieu d'ouvrir une seconde ligne.
   *
   * Deux refus. Un code qui ne correspond à rien répond 404
   * `trip_not_found` : l'app en fait l'alerte « Oups, voyage introuvable ».
   * Quelqu'un que le propriétaire a retiré ne rentre pas par la porte de
   * service : 403, et le retrait tient.
   *
   * Elle répond comme la création, voyage et code d'accès : l'app décode les
   * deux avec le même type.
   */
  app.post("/v1/trips/join", async (request) => {
    const accountId = accountIdOf(request);
    const { code } = joinBody.parse(request.body ?? {});
    const accessCode = normalizeAccessCode(code);

    const memo = accessCode
      ? await context.prisma.memo.findUnique({
          where: { accessCode },
          select: { id: true, ownerAccountId: true },
        })
      : null;
    if (!memo) {
      throw new HttpError(404, "Aucun voyage n’est associé à ce code.", "trip_not_found");
    }

    if (memo.ownerAccountId !== accountId) {
      const account = await context.prisma.account.findUniqueOrThrow({
        where: { id: accountId },
        select: { email: true },
      });
      const rows = await context.prisma.memoMember.findMany({
        where: {
          memoId: memo.id,
          OR: [
            { accountId },
            ...(account.email ? [{ accountId: null, invitedEmail: account.email }] : []),
          ],
        },
      });
      // La ligne du compte d'abord ; à défaut, l'invitation par adresse qui
      // l'attendait.
      const existing = rows.find((row) => row.accountId === accountId) ?? rows[0];

      if (existing?.status === "removed") {
        throw new HttpError(403, "Tu ne fais plus partie de ce voyage.", "member_removed");
      }

      if (!existing) {
        await context.prisma.memoMember.create({
          data: { memoId: memo.id, accountId, status: "active", acceptedAt: new Date() },
        });
      } else if (existing.status !== "active" || existing.accountId !== accountId) {
        await context.prisma.memoMember.update({
          where: { id: existing.id },
          data: { accountId, status: "active", acceptedAt: existing.acceptedAt ?? new Date() },
        });
      }
    }

    const joined = await context.prisma.memo.findUniqueOrThrow({
      where: { id: memo.id },
      include: tripInclude,
    });
    return { trip: serializeTrip(joined, { viewerAccountId: accountId }), accessCode: joined.accessCode };
  });

  /**
   * La galerie des carnets de la communauté — l'écran « Exemples de carnets ».
   *
   * **Un seul critère d'entrée** : `memos.isPublicGallery`. Ni le propriétaire,
   * ni le stade, ni la présence d'un rendu ne comptent — un carnet est dans la
   * galerie parce que quelqu'un a coché « Affiché sur la galerie de la
   * communauté », et pour aucune autre raison.
   *
   * Les catégories arrivent dans la même réponse que les carnets, et le
   * filtrage se fait dans l'app : la barre bascule d'une catégorie à l'autre
   * sans aller-retour réseau, et la liste ne peut pas se retrouver en avance
   * sur ses filtres.
   */
  /**
   * Les thèmes de la première étape de « Créer un voyage ».
   *
   * Rangés par la base, « Autre » **toujours en dernier** — c'est le tri qui le
   * garantit, pas la discipline de celui qui remplit la table : on préfère un
   * thème précis, le champ libre est la porte de sortie. Une session est
   * exigée comme pour tout le parcours de création, bien que la liste n'ait
   * rien de personnel : elle ne s'affiche qu'à quelqu'un qui est entré.
   */
  app.get("/v1/trip-themes", async () => {
    const themes = await context.prisma.tripTheme.findMany({
      where: { isActive: true },
      orderBy: [{ isOther: "asc" }, { position: "asc" }],
    });

    return { themes: themes.map(serializeTripTheme) };
  });

  app.get("/v1/gallery", async (request) => {
    const accountId = accountIdOf(request);

    const [categories, memos, resumable] = await Promise.all([
      context.prisma.galleryCategory.findMany({
        where: { isActive: true },
        orderBy: { position: "asc" },
      }),

      context.prisma.memo.findMany({
        // `deletedAt: null` s'est ajouté avec la route de lecture (T236,
        // 23/11/2026) : la liste ne l'exigeait pas, donc un carnet jeté restait
        // dans la vitrine — et il aurait désormais une carte qui s'ouvre sur
        // 404. Un carnet dans la corbeille sort de la galerie.
        where: { isPublicGallery: true, deletedAt: null },
        // Le voyage le plus récent d'abord. `createdAt` départage les carnets
        // sans date de départ, qui remonteraient sinon dans un ordre changeant.
        orderBy: [{ startDate: "desc" }, { createdAt: "desc" }],
        include: {
          // Les pays d'abord : c'est ce qui distingue un voyage dans un seul
          // pays (son drapeau) d'un tour du monde (le globe). Puis deux champs
          // que la carte déduit — le transport, qui dit sous quelle catégorie
          // ranger le carnet (`services/galleryFacts.ts`), et la photo de
          // l'étape, qui sert de couverture quand l'atelier n'en a pas composé
          // (T43).
          steps: {
            select: {
              destinationName: true,
              destinationCountryCode: true,
              transport: true,
              photoUrl: true,
            },
            orderBy: { number: "asc" },
          },
          categories: { select: { categoryId: true } },
        },
      }),

      // Le carnet que l'appel à l'action propose de reprendre : celui qui est
      // en cours, sinon le prochain voyage prévu. La même règle que
      // `HomeModel.resumableTrip` côté app — le libellé du bouton change avec
      // lui (« Continuer mon voyage » plutôt que « Créer mon voyage »), et deux
      // écrans qui répondraient différemment à la même question seraient un
      // bug qu'on ne verrait qu'en passant de l'un à l'autre.
      // Tous les voyages visibles, et non ceux dont la colonne dit « en
      // cours » : l'état se lit sur les dates (`effectiveStage`), et un voyage
      // fini hier n'a pas à être proposé.
      context.prisma.memo.findMany({
        where: visibleToAccount(accountId),
        select: { id: true, stage: true, startDate: true, endDate: true },
      }),
    ]);

    return {
      categories: categories.map(serializeGalleryCategory),
      // Les catégories descendent dans chaque carte : c'est par elles qu'un
      // slug déduit retrouve son identifiant, celui que la barre de filtres
      // compare — voir `serializeGalleryTrip`.
      trips: memos.map((memo) => serializeGalleryTrip(memo, categories)),
      resumableTripId: resumableTripId(resumable),
    };
  });
}

/**
 * Le voyage qu'on propose de reprendre : le voyage en cours commencé le plus
 * récemment, sinon le départ le plus proche.
 *
 * Le tri se fait ici et non en SQL parce qu'il change de sens d'un stade à
 * l'autre — le plus récent des voyages en cours, le plus proche des voyages à
 * venir. Une requête qui ferait les deux demanderait deux appels.
 */
function resumableTripId(
  memos: { id: string; stage: string; startDate: Date | null; endDate: Date | null }[],
): string | null {
  const now = new Date();
  const ongoing = memos
    .filter((memo) => effectiveStage(memo, now) === "ongoing")
    .sort((a, b) => (b.startDate?.getTime() ?? 0) - (a.startDate?.getTime() ?? 0));

  if (ongoing[0]) return ongoing[0].id;

  const upcoming = memos
    .filter((memo) => effectiveStage(memo, now) === "upcoming")
    .sort(
      (a, b) =>
        (a.startDate?.getTime() ?? Number.MAX_SAFE_INTEGER) -
        (b.startDate?.getTime() ?? Number.MAX_SAFE_INTEGER),
    );

  return upcoming[0]?.id ?? null;
}

/**
 * Les carnets montrés sur l'écran de bienvenue, celui qui n'apparaît qu'au
 * premier lancement.
 *
 * **Non authentifiée**, et enregistrée à part pour cette raison : elle
 * s'affiche avant l'entrée dans un compte. Elle ne sert que du contenu
 * éditorial choisi depuis la base, jamais celui d'un utilisateur.
 */
export function registerWelcomeRoutes(app: FastifyInstance, context: AppContext): void {
  app.get("/v1/showcases/welcome", async () => {
    const now = new Date();

    const showcases = await context.prisma.showcase.findMany({
      where: {
        showOnWelcomeScreen: true,
        AND: [
          { OR: [{ startsAt: null }, { startsAt: { lte: now } }] },
          { OR: [{ endsAt: null }, { endsAt: { gte: now } }] },
        ],
      },
      orderBy: { position: "asc" },
      take: 10,
    });

    return { showcases: showcases.map(serializeShowcase) };
  });
}
