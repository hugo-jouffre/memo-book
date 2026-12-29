import type {
  Account,
  AccountConnector,
  GalleryCategory,
  Memo,
  MemoMember,
  MemoStep,
  PaymentCard,
  PrintOrder,
  Render,
  Showcase,
  Subscription,
  TripTheme,
  TripTransport,
} from "@prisma/client";
import { PAGE_TARGET_CHANGE_LIMIT, PAGE_TARGET_TOLERANCE, pageTargetChangesLeft } from "../services/pageTarget.js";
import { CONNECTOR_CATALOG } from "../services/connectorCatalog.js";
import { serializeDailyCredit, type DailyCredit } from "../services/dailyCredit.js";
import {
  FREE_ZONES_CENTS,
  maxBillablePages,
  MINIMUM_BILLABLE_PAGES,
  PRINT_PRICE_TIERS,
  unitPriceCents,
} from "../services/printPricing.js";
import { findShippingCountry, SHIPPING_COUNTRIES } from "../services/shippingCountries.js";
import { storeManageUrl, SUBSCRIPTION_MONTHLY_CENTS } from "../services/subscriptionCatalog.js";
import { finalTextOf } from "../jobs/redact.js";
import { displayablePhotoUrl, publiclyServableImageUrl } from "./tripPhotos.js";
import { tripDates } from "./sharePage.js";
import {
  derivedGalleryCategorySlugs,
  derivedGallerySummary,
} from "../services/galleryFacts.js";
import {
  accountSubscriptionOf,
  grantsUnlimitedAccess,
  STORE_PROVIDERS,
  storeOf,
  subscriptionStateOf,
} from "../services/subscriptions.js";
import { avatarUrlOf } from "../services/avatars.js";
import { renderPhase } from "./serializers.js";
import { effectiveGender } from "../services/genderInference.js";
import { effectiveStage } from "../services/tripStage.js";
import {
  serializeAccountNotificationPreferences,
  type TripNotificationPreferences,
} from "../services/notificationPreferences.js";
import { stepWeatherOf } from "../services/stepWeather.js";
import { purgeDateOf } from "../services/trash.js";

/**
 * Ce que les trois écrans « produit » reçoivent : l'accueil, un voyage, le
 * profil.
 *
 * Séparé de `serializers.ts`, qui sert les objets du pipeline (carnet, souvenir,
 * rendu). Ici, la forme suit **les modèles Swift** de `MemoBookCore` au champ
 * près : `HomeFeed`, `TripDetail`, `TravellerProfile`. Un champ renommé d'un
 * côté casse le décodage de l'autre, et c'est ce fichier qui les tient
 * ensemble.
 *
 * Deux règles apprises du décodeur Swift :
 *
 *  - **Un champ non optionnel doit toujours être présent.** `stats`,
 *    `companions`, `progress`, `address`, `subscription` n'ont pas de valeur
 *    par défaut au décodage : les omettre fait échouer tout l'écran, pas
 *    seulement la ligne concernée.
 *  - **`TripTransport` refuse une valeur inconnue**, contrairement à
 *    `TripStage` qui la tolère. On ne sérialise donc que les sept modes de
 *    l'énumération, ce que le type Prisma garantit déjà.
 */

/** Les montants voyagent en euros, arrondis au centime. La base, elle, ne connaît que des centimes entiers. */
function euros(cents: number): number {
  return Number((cents / 100).toFixed(2));
}

function iso(date: Date | null): string | null {
  return date?.toISOString() ?? null;
}

// ---------------------------------------------------------------------------
// Accueil
// ---------------------------------------------------------------------------

type MemoForTrip = Memo & {
  members?: (MemoMember & { account?: Account | null })[];
  /** Le propriétaire — sans lui, un invité ne verrait pas son visage (T344). */
  owner?: Account | null;
  /** La dernière photo racontée — la photo du voyage à défaut d'une photo choisie. */
  entries?: { media: { storageKey: string; cdnUrl: string | null } | null }[];
  /** **La photo élue** par le voyageur (T270) — `coverPhotoInclude`. */
  coverEntry?: { id: string; media: { storageKey: string; cdnUrl: string | null } | null } | null;
};

/** Le nom affiché prime sur celui du compte : quelqu'un peut vouloir apparaître autrement sur un voyage donné. */
function companionName(member: MemoMember & { account?: Account | null }) {
  const account = member.account;
  const fromAccount = [account?.firstName, account?.lastName]
    .filter((part): part is string => Boolean(part?.trim()))
    .join(" ");

  return member.displayName?.trim() || fromAccount || member.invitedEmail || "Co-voyageur";
}

/**
 * Une pastille de co-voyageur.
 *
 * `role`, `isOwner` et `isPending` sont arrivés avec la feuille « Inviter un
 * proche » : elle liste le voyage entier, propriétaire compris, et ses deux
 * actions au balayage dépendent de l'état — on ne retire pas le propriétaire, on
 * ne renvoie pas de lien à quelqu'un qui raconte déjà.
 */
function serializeCompanion(member: MemoMember & { account?: Account | null }, viewerAccountId: string | null = null) {
  return {
    id: member.id,
    name: companionName(member),
    avatarUrl: member.account ? avatarUrlOf(member.account) : null,
    role: member.role ?? null,
    isOwner: false,
    // **La ligne de celui qui lit** (Hugo, 18/10/2026) : c'est sous elle que
    // la feuille écrit « Moi », et non sous le propriétaire. Dérivé — rien
    // n'est stocké.
    isViewer: viewerAccountId !== null && member.accountId === viewerAccountId,
    // `invited` : le lien est parti, personne n'est entré. `active` veut dire
    // que le compte a rejoint le voyage.
    isPending: member.status === "invited",
  };
}

/**
 * La ligne du propriétaire, en tête de la liste des co-voyageurs.
 *
 * **Il n'a pas de ligne dans `memo_members`** — cette table ne porte que les
 * autres —, donc il se fabrique ici. La feuille le montre parce que c'est ce
 * qui fait lire la liste comme celle du voyage entier ; l'app le retire là où
 * elle compte les invités (`TripSettings.guests`).
 */
function serializeOwner(owner: Account, viewerAccountId: string | null = null) {
  const fullName = [owner.firstName, owner.lastName]
    .filter((part): part is string => Boolean(part?.trim()))
    .join(" ");

  return {
    id: owner.id,
    name: fullName || owner.email || "Moi",
    avatarUrl: avatarUrlOf(owner),
    role: null,
    isOwner: true,
    isViewer: owner.id === viewerAccountId,
    isPending: false,
  };
}

/**
 * Une carte de voyage, **vue par quelqu'un**.
 *
 * `viewerAccountId` : celui qui lit. Il décide de `canDelete` (T233, Hugo
 * 06/10/2026) — supprimer un voyage n'appartient qu'à son propriétaire, et un
 * co-voyageur ne doit même pas voir l'option : il la voyait, et le serveur lui
 * répondait 404.
 *
 * `dailyCredit` n'est passé que pour un voyage **en cours** de l'accueil :
 * c'est le crédit que vise le vocal de l'accueil, et la carte le porte pour
 * que la feuille d'enregistrement sache où elle en est sans un appel de plus
 * (03/10/2026).
 */
export function serializeTrip(
  memo: MemoForTrip,
  options: { viewerAccountId: string; dailyCredit?: DailyCredit; publicBaseUrl?: string },
) {
  const { dailyCredit } = options;
  // **Les co-voyageurs sont les autres que celui qui lit** (T344) : sa propre
  // pastille n'apprend rien à personne. On servait « tous sauf le
  // propriétaire », ce qui n'est juste que quand c'est lui qui regarde — un
  // invité voyait la sienne, et jamais le visage de qui l'avait invité. Le
  // propriétaire n'a pas de ligne dans `memo_members` : il se pose en tête,
  // comme dans les réglages du voyage.
  const { viewerAccountId } = options;
  const companions = [
    ...(memo.owner && memo.owner.id !== viewerAccountId ? [serializeOwner(memo.owner, viewerAccountId)] : []),
    ...(memo.members ?? [])
      .filter((member) => member.status !== "removed" && member.accountId !== viewerAccountId)
      .map((member) => serializeCompanion(member, viewerAccountId)),
  ];

  // **L'état se lit sur les dates, pas sur la colonne** : un voyage fini hier
  // restait « en cours » tant que personne ne le rouvrait. Voir
  // `services/tripStage.ts`.
  const stage = effectiveStage(memo);

  return {
    id: memo.id,
    title: memo.title,
    destination: memo.destinationName
      ? {
          name: memo.destinationName,
          countryCode: memo.destinationCountryCode,
          city: memo.destinationCity ?? null,
        }
      : null,
    stage,
    startDate: iso(memo.startDate),
    endDate: iso(memo.endDate),
    // **La photo du voyage** : celle qu'on a choisie, sinon la plus récente
    // des photos **paysage** de la conversation (Hugo, 12/10/2026, restreint
    // aux paysages le 15/10). Un voyage qu'on raconte en photos ne garde le
    // motif de repli que s'il n'a aucune photo paysage — cette couverture est
    // la carte du voyage, large, où un portrait se recadre en bande.
    //
    // C'est la requête qui porte la règle (`tripInclude`, `home.ts`) : elle ne
    // passe ici qu'une photo, déjà élue. Sans `publicBaseUrl` — les routes de
    // création et de commande — il n'y a pas d'adresse à fabriquer, et seule
    // la photo choisie répond ; ces écrans-là n'ont de toute façon pas encore
    // de photo.
    //
    // Déduite, pas stockée : `coverPhotoUrl` reste la photo choisie, celle
    // que le carnet imprime.
    // La couverture composée dans l'atelier d'abord ; **la photo élue**
    // ensuite (T270, l'étoile lime) ; l'élection automatique en dernier.
    coverPhotoUrl:
      memo.coverPhotoUrl ??
      (options.publicBaseUrl
        ? (displayablePhotoUrl(options.publicBaseUrl, memo.coverEntry?.media) ??
          displayablePhotoUrl(options.publicBaseUrl, memo.entries?.[0]?.media))
        : null),
    stats: {
      dayCount: memo.dayCount,
      distanceKilometres: memo.distanceKilometres,
      photoCount: memo.photoCount,
    },
    companions,
    // Un voyage à venir n'a rien à remplir encore : une barre à zéro dirait le
    // contraire de ce qui est vrai.
    progress:
      stage === "upcoming"
        ? null
        : {
            memoryCount: memo.memoryCount,
            pageCount: memo.pageCount,
            targetPageCount: memo.targetPageCount,
          },
    isPrintable: memo.isPrintable,
    // Le propriétaire seul supprime un voyage — `DELETE /v1/memos/:id` répond
    // 404 à tout autre. Même règle que `canClearConversation`.
    canDelete: memo.ownerAccountId === options.viewerAccountId,
    ...(dailyCredit ? { dailyCredit: serializeDailyCredit(dailyCredit) } : {}),
  };
}

// ---------------------------------------------------------------------------
// La galerie de la communauté
// ---------------------------------------------------------------------------

type MemoForGallery = Memo & {
  steps?: Pick<
    MemoStep,
    "destinationName" | "destinationCountryCode" | "transport" | "photoUrl"
  >[];
  categories?: { categoryId: string }[];
};

/**
 * Les pays d'un voyage, sans doublon, celui du carnet d'abord puis ceux de ses
 * étapes dans l'ordre.
 *
 * **Rien n'est stocké** : c'est `memos.destination*` et `memo_steps.destination*`
 * relus ensemble, donc une vérité de moins à tenir d'accord. C'est cette liste
 * qui décide du pictogramme de la carte — un seul pays donne son drapeau,
 * plusieurs donnent le globe.
 */
function galleryDestinations(memo: {
  destinationName: string | null;
  destinationCountryCode: string | null;
  steps?: Pick<MemoStep, "destinationName" | "destinationCountryCode">[];
}) {
  const all = [
    { name: memo.destinationName, countryCode: memo.destinationCountryCode },
    ...(memo.steps ?? []).map((step) => ({
      name: step.destinationName,
      countryCode: step.destinationCountryCode,
    })),
  ];

  const seen = new Set<string>();
  const destinations: { name: string; countryCode: string | null }[] = [];

  for (const place of all) {
    if (!place.name) continue;
    // Le code pays fait foi quand il existe : « Italie » et « Italy » sont le
    // même pays, `IT` et `IT` aussi.
    const key = place.countryCode?.toUpperCase() ?? place.name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    destinations.push({ name: place.name, countryCode: place.countryCode });
  }

  return destinations;
}

/**
 * Une carte de l'écran « Exemples de carnets ».
 *
 * Volontairement **plus maigre** que `serializeTrip` : la galerie ne montre ni
 * compteurs, ni progression, ni co-voyageurs. Servir un `Trip` complet
 * exposerait le contenu de carnets qui ne sont pas à celui qui regarde, pour
 * des champs que l'écran n'affiche pas.
 *
 * `categories` est la table des catégories actives, telle que la route vient de
 * la lire : elle sert à retrouver l'identifiant d'un slug déduit. Sans elle, les
 * rangs déduits sont tus — un sérialiseur ne va pas chercher une table.
 */
export function serializeGalleryTrip(
  memo: MemoForGallery,
  categories: Pick<GalleryCategory, "id" | "slug">[] = [],
) {
  const steps = memo.steps ?? [];
  const destinations = galleryDestinations(memo);

  const facts = {
    dayCount: memo.dayCount,
    distanceKilometres: memo.distanceKilometres,
    countryCount: destinations.length,
    stepTransports: steps.map((step) => step.transport),
  };

  // Les rangs écrits en base d'abord — ils ont été choisis, pas devinés —, puis
  // ceux que les faits prouvent, sans doublon.
  const idBySlug = new Map(categories.map((category) => [category.slug, category.id]));
  const categoryIds = [...new Set((memo.categories ?? []).map((link) => link.categoryId))];
  for (const slug of derivedGalleryCategorySlugs(facts)) {
    const id = idBySlug.get(slug);
    if (id && !categoryIds.includes(id)) categoryIds.push(id);
  }

  return {
    id: memo.id,
    title: memo.title,
    // La phrase sous le titre : celle qu'on a écrite si elle existe, sinon celle
    // que les chiffres du voyage disent — voir `services/galleryFacts.ts`. `null`
    // quand le carnet ne sait encore rien de lui-même, et la carte n'affiche
    // alors que son titre.
    subtitle: memo.gallerySummary ?? derivedGallerySummary(facts),
    destinations,
    // ⚠️ **Pas le repli de `serializeTrip`**, et c'est tout l'objet de T43. Celui
    // du haut de ce fichier élit une photo de **souvenir** et la sert depuis
    // notre seau ; une carte de la galerie se regarde sans compte, et la page
    // publique d'un carnet partagé refuse exprès ce chemin (`sharePage.ts`,
    // Hugo 06/10/2026 : « ni les photos des souvenirs — le seau est privé »).
    // Donc la couverture composée dans l'atelier, sinon une photo d'étape, les
    // deux seulement si elles sont publiées au CDN. Rien de plus que ce que
    // `GET /c/:jeton` montre déjà du même carnet.
    coverPhotoUrl:
      publiclyServableImageUrl(memo.coverPhotoUrl) ??
      publiclyServableImageUrl(steps.find((step) => step.photoUrl)?.photoUrl),
    categoryIds,
  };
}

/** Un souvenir tel que `publicBookSelect` le charge — voir `routes/publicBook.ts`. */
interface EntryForPublicBook {
  id: string;
  kind: string;
  editedText: string | null;
  redactedText: string | null;
  transcript: string | null;
  prefersTranscript: boolean;
  media: { cdnUrl: string | null } | null;
}

/** Une étape telle que `publicBookSelect` la charge. */
interface StepForPublicBook {
  id: string;
  number: number;
  placeName: string | null;
  destinationName: string | null;
  destinationCountryCode: string | null;
  livedFromDay: Date | null;
  livedToDay: Date | null;
  photoUrl: string | null;
  transport: TripTransport | null;
  entries: EntryForPublicBook[];
}

/** Un carnet tel que `publicBookSelect` le charge. */
interface MemoForPublicBook {
  id: string;
  title: string;
  bookTitle: string | null;
  startDate: Date | null;
  endDate: Date | null;
  coverPhotoUrl: string | null;
  destinationName: string | null;
  destinationCountryCode: string | null;
  gallerySummary: string | null;
  dayCount: number | null;
  distanceKilometres: number | null;
  pageCount: number;
  memoryCount: number;
  steps: StepForPublicBook[];
}

/**
 * **Un carnet de la galerie, ouvert** (T236) — au nom près de `PublicBook` côté
 * Swift.
 *
 * Il ne décide rien de ce qu'il montre : c'est `publicBookSelect`
 * (`routes/publicBook.ts`) qui porte la décision, et ce sérialiseur ne peut
 * mettre dans la réponse que ce que la requête a chargé. Il **met en forme** :
 * le titre que le récit s'est donné s'il en a un, les dates en français, et le
 * récit d'une étape ramené à une suite de paragraphes.
 *
 * `finalText` est passé en paramètre plutôt qu'importé : `jobs/redact.js` tire
 * la moitié du pipeline derrière lui, et ce fichier est chargé par toutes les
 * routes de l'app.
 */
export function serializePublicBook(
  memo: MemoForPublicBook,
  finalText: (entry: EntryForPublicBook) => string | null,
) {
  const destinations = galleryDestinations({
    destinationName: memo.destinationName,
    destinationCountryCode: memo.destinationCountryCode,
    steps: memo.steps,
  });

  return {
    id: memo.id,
    // Le titre que le récit s'est donné passe devant celui du voyage : c'est
    // celui qui est imprimé en couverture.
    title: memo.bookTitle?.trim() || memo.title,
    dates: tripDates(memo.startDate, memo.endDate),
    // La même phrase que sur la carte, pour que l'écran s'ouvre sur ce qu'on
    // venait de lire — écrite si elle existe, déduite sinon.
    summary:
      memo.gallerySummary ??
      derivedGallerySummary({
        dayCount: memo.dayCount,
        distanceKilometres: memo.distanceKilometres,
        countryCount: destinations.length,
        stepTransports: memo.steps.map((step) => step.transport),
      }),
    coverPhotoUrl: publiclyServableImageUrl(memo.coverPhotoUrl),
    destinations,
    pageCount: memo.pageCount,
    memoryCount: memo.memoryCount,
    steps: memo.steps.map((step) => ({
      id: step.id,
      number: step.number,
      // Le lieu précis s'il est connu, sinon le pays. `null` n'arrive que pour
      // une étape qu'aucun récit n'a su nommer.
      place: step.placeName?.trim() || step.destinationName?.trim() || null,
      countryCode: step.destinationCountryCode,
      // Les jours **racontés**, ou aucune date : la page publique ne date pas
      // une étape d'après le moment où le voyageur en a parlé (T308).
      dates: tripDates(step.livedFromDay, step.livedToDay ?? step.livedFromDay),
      photoUrl: publiclyServableImageUrl(step.photoUrl),
      transport: step.transport,
      // Le récit de l'étape, un paragraphe par souvenir, dans l'ordre vécu. Les
      // souvenirs encore en rédaction n'ont pas de texte : ils ne laissent pas
      // de trou, ils ne sont simplement pas là.
      story: step.entries
        .filter((entry) => entry.kind !== "photo")
        .map((entry) => finalText(entry)?.trim())
        .filter((text): text is string => Boolean(text)),
      // Les photos des souvenirs de l'étape, celles qui sont publiées. Une
      // photo de notre seau n'en est pas (`publiclyServableImageUrl`).
      photoUrls: step.entries
        .filter((entry) => entry.kind === "photo")
        .map((entry) => publiclyServableImageUrl(entry.media?.cdnUrl))
        .filter((url): url is string => Boolean(url)),
    })),
  };
}

export function serializeGalleryCategory(category: GalleryCategory) {
  return {
    id: category.id,
    slug: category.slug,
    name: category.name,
    iconKey: category.iconKey,
  };
}

/** Un thème de « Contexte de ton voyage » — au nom près de `TripTheme` côté Swift. */
export function serializeTripTheme(theme: TripTheme) {
  return {
    id: theme.id,
    slug: theme.slug,
    emoji: theme.emoji,
    name: theme.name,
    isOther: theme.isOther,
  };
}

export function serializeShowcase(showcase: Showcase) {
  return {
    title: showcase.title,
    subtitle: showcase.subtitle ?? "",
    imageUrl: showcase.imageUrl,
    destinationUrl: showcase.destinationUrl,
  };
}

/**
 * **Un voyage dans la corbeille**, tel que la section du bas de l'accueil le
 * montre : son titre, ses dates, sa photo s'il en a une, le jour où il a été
 * jeté et celui où il s'effacera.
 *
 * Volontairement maigre, et ce n'est pas le même objet qu'un `trip` : un
 * voyage jeté ne se lit pas, ne se raconte pas, n'a ni crédit du jour ni
 * co-voyageurs à afficher. Lui servir la forme complète donnerait à l'app des
 * champs qu'elle ne doit surtout pas employer — et la tenterait de l'ouvrir.
 *
 * `purgeAt` est calculé, pas stocké : une seconde vérité de moins à tenir
 * d'accord avec `TRASH_RETENTION_DAYS`.
 */
export function serializeDeletedTrip(memo: {
  id: string;
  title: string;
  coverPhotoUrl: string | null;
  startDate: Date | null;
  endDate: Date | null;
  deletedAt: Date | null;
}) {
  const deletedAt = memo.deletedAt ?? new Date();
  return {
    id: memo.id,
    title: memo.title,
    coverPhotoUrl: memo.coverPhotoUrl,
    startDate: memo.startDate?.toISOString() ?? null,
    endDate: memo.endDate?.toISOString() ?? null,
    deletedAt: deletedAt.toISOString(),
    purgeAt: purgeDateOf(deletedAt).toISOString(),
  };
}

type AccountWithSubscriptions = Account & { subscriptions?: Subscription[] };

/**
 * `trips` : les voyages que l'accueil montre. Ils disent s'il en reste un en
 * cours — ce qui décide du rappel `subscriptionOutlivesTrip`.
 *
 * **Plus de pastille d'étapes** (Hugo, 03/10/2026) : `offeredSteps` et
 * `remainingSteps` sont **omis**, jamais rendus à 3 ou à 0 — une app installée
 * lit un champ nul comme « abonné », et c'est la lecture la plus juste de ce
 * qui est devenu un crédit du jour par voyage.
 */
export function serializeTraveller(
  account: AccountWithSubscriptions,
  trips: { endDate: Date | null }[] = [],
  now: Date = new Date(),
) {
  const subscriptions = account.subscriptions ?? [];
  const current = accountSubscriptionOf(subscriptions, now);
  return {
    id: account.id,
    // Le prénom porte la salutation de l'accueil. À défaut, la partie locale de
    // l'adresse vaut mieux qu'un « Bonjour  » avec un trou dedans.
    firstName: account.firstName?.trim() || account.email?.split("@")[0] || "voyageur",
    avatarUrl: avatarUrlOf(account),
    // **Déduit, pas stocké** : la période payée du dernier abonnement, si elle
    // vient de s'achever. C'est ce qui permet à l'accueil d'ouvrir l'alerte
    // système « ton abonnement s'est arrêté » — voir `justEndedSubscription`.
    subscriptionEndedOn: iso(justEndedSubscription(subscriptions, now)),
    // **Le rappel de fin de voyage** (01/10/2026) : l'abonnement App Store (ou
    // Google Play, depuis le lot B4) se renouvelle encore alors qu'aucun
    // voyage ne court. Apple ne laisse pas
    // l'app le couper à la place de la personne ; l'accueil le lui propose,
    // en un geste. L'abonnement ne s'arrête jamais de lui-même.
    subscriptionOutlivesTrip: outlivesEveryTrip(subscriptions, trips, now),
    // Le store qui tient l'abonnement en cours — `app_store`, `google_play`,
    // ou nul (lot B4, 22/10/2026). Le rappel s'ouvre vers **ce** store : un
    // iPhone ne coupe pas un abonnement pris sur Android, ni l'inverse.
    subscriptionStore: current.subscription ? storeOf(current.subscription.provider) : null,
    // Raconte-t-il sans limite ? La même règle que le crédit du jour
    // (`grantsUnlimitedAccess`) : le verrou du micro et le paywall de l'accueil
    // en dépendent.
    isUnlimited: subscriptions.some((entry) => grantsUnlimitedAccess(entry, now)),
    // A-t-il déjà été abonné ? C'est ce qui choisit la version « retour » du
    // paywall, d'où qu'on l'ouvre.
    hasSubscribedBefore: subscriptions.length > 0,
    // **L'état de l'abonnement, en un mot** (07/10/2026) — `active`, `grace`,
    // `ending`, `ended` ou `none` : voir `subscriptionStateOf`. « Abonné » ne
    // se dit que pour `active` et `grace` ; `ending` raconte encore sans
    // limite, jusqu'à `subscriptionEndsAt`.
    subscriptionState: current.state,
    subscriptionEndsAt: current.state === "ending" ? iso(current.endsAt) : null,
  };
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Un abonnement App Store ou Google Play **qui va se renouveler**, et plus aucun voyage en
 * cours. Un voyage sans date de fin compte comme en cours : on ne pousse pas
 * à résilier quelqu'un qui n'a pas dit quand il rentrait.
 */
function outlivesEveryTrip(
  subscriptions: Subscription[],
  trips: { endDate: Date | null }[],
  now: Date,
): boolean {
  // Armé **et vivant** : un `EXPIRED` perdu en route laisse la ligne `active`,
  // et il n'y a rien à couper (`subscriptionStateOf`).
  const renews = subscriptions.some(
    (entry) =>
      (STORE_PROVIDERS as readonly string[]).includes(entry.provider) && subscriptionStateOf(entry, now) === "active",
  );
  if (!renews) return false;

  // `endDate` est le minuit local du dernier jour : le voyage court encore
  // tout ce jour-là, d'où le jour ajouté.
  return !trips.some((trip) => trip.endDate === null || trip.endDate.getTime() + DAY_MS >= now.getTime());
}

/**
 * Le jour où la période payée du dernier abonnement s'est achevée, quand c'est
 * **récent**.
 *
 * `null` le reste du temps, et c'est tout l'intérêt : ce champ sert à ouvrir une
 * alerte, et une alerte annonce une nouvelle. Quelqu'un qui n'a pas ouvert l'app
 * depuis trois mois n'a pas besoin d'apprendre en sursaut qu'un abonnement s'est
 * arrêté au printemps — il le sait. L'app se souvient par ailleurs de l'avoir
 * montrée, donc ce champ ne fait que **cesser de proposer** au bout du délai.
 *
 * On lit `renewsAt` — la fin de la période réglée — et non `cancelledAt` : c'est
 * la date jusqu'à laquelle l'accès a duré, pas celle du geste de résiliation.
 * Un abonnement résilié le 3 avec un mois payé jusqu'au 31 s'arrête *pour de
 * bon* le 31, et c'est ce jour-là qui s'annonce.
 */
const RECENTLY_ENDED_DAYS = 14;

function justEndedSubscription(subscriptions: Subscription[], at: Date): Date | null {
  // Un abonnement qui ouvre encore l'illimité — armé, en délai de grâce, ou
  // dans sa dernière période payée — n'a rien à annoncer, quoi qu'en disent les
  // lignes plus anciennes de l'historique.
  if (subscriptions.some((entry) => subscriptionStateOf(entry, at) !== "ended")) return null;

  const now = at.getTime();
  const floor = now - RECENTLY_ENDED_DAYS * 24 * 60 * 60 * 1000;

  // Tous les abonnements finis, y compris une ligne restée `active` dont Apple
  // n'a plus rien dit depuis l'échéance (un `EXPIRED` perdu) : elle s'est
  // arrêtée à sa date de renouvellement.
  const ended = subscriptions
    .map((entry) => entry.renewsAt)
    .filter((date): date is Date => date !== null && date.getTime() <= now && date.getTime() >= floor)
    .sort((a, b) => b.getTime() - a.getTime());

  return ended[0] ?? null;
}

// ---------------------------------------------------------------------------
// Un voyage
// ---------------------------------------------------------------------------

type StepWithMembers = MemoStep & {
  entries?: {
    id: string;
    kind?: string;
    media?: { storageKey: string; cdnUrl: string | null } | null;
    // Le titre que la rédaction a donné au récit : il nomme l'étape sans lieu.
    suggestedTitle?: string | null;
    // Le temps qu'il faisait, relevé souvenir par souvenir par la rédaction :
    // l'étape le déduit des siens (T263, `services/stepWeather.ts`).
    weatherKey?: string | null;
    temperatureC?: number | null;
  }[];
};

/**
 * **Les deux dates qu'une étape montre** — le jour raconté, jamais celui de
 * l'enregistrement (T308).
 *
 * Une seule journée rend deux fois le même jour : les clients en font une date
 * précise, une période en fait une tranche, et c'est exactement la règle
 * demandée. Aucun jour raconté rend `null` deux fois, et l'écran n'affiche
 * alors pas de ligne de dates — ce qu'il sait déjà faire pour un voyage sans
 * dates.
 */
export function displayedStepDates(step: { livedFromDay: Date | null; livedToDay: Date | null }): {
  startDate: Date | null;
  endDate: Date | null;
} {
  return { startDate: step.livedFromDay, endDate: step.livedToDay ?? step.livedFromDay };
}

/**
 * **Le nom d'une étape qui n'a pas de lieu** (T351) : le titre de son premier
 * récit titré, sinon son pays, sinon `null` — l'app écrit alors son numéro.
 *
 * Tous les récits ne disent pas où ils se passent, et l'accueil du voyage
 * affichait « Etape n°4 » pour chacun d'eux. Servi **à part** de `placeName`,
 * et jamais écrit dedans : le lieu nourrit la relance (« Comment ça se passe à
 * … ? ») et la météo, qu'un titre ferait dérailler.
 */
export function fallbackStepTitle(
  step: Pick<StepWithMembers, "placeName" | "destinationName"> & {
    entries?: { kind?: string; suggestedTitle?: string | null }[];
  },
): string | null {
  if (step.placeName?.trim()) return null;
  const titled = (step.entries ?? []).find((entry) => entry.kind !== "photo" && entry.suggestedTitle?.trim());
  return titled?.suggestedTitle?.trim() || step.destinationName?.trim() || null;
}

export function serializeTripStep(
  step: StepWithMembers,
  companions: ReturnType<typeof serializeCompanion>[],
  publicBaseUrl?: string,
) {
  // La vignette : la photo publiée de l'étape, sinon sa première photo
  // racontée — servie sans session (`routes/tripPhotos.ts`). Avant la
  // composition du carnet, une étape illustrée n'avait pas d'image.
  const firstPhoto = (step.entries ?? []).find((entry) => entry.kind === "photo" && entry.media);
  const shown = displayedStepDates(step);
  return {
    id: step.id,
    number: step.number,
    placeName: step.placeName,
    fallbackTitle: fallbackStepTitle(step),
    destination: step.destinationName
      ? { name: step.destinationName, countryCode: step.destinationCountryCode }
      : null,
    // **Les dates que l'étape affiche** : celles que ses récits ont dites
    // (T308), et nulles tant qu'aucun ne s'est situé. Ce ne sont plus celles
    // des enregistrements (`memo_steps.startDate`), qui disaient le jour où
    // l'on en a parlé — un dimanche pour une journée de vendredi.
    startDate: iso(shown.startDate),
    endDate: iso(shown.endDate),
    // Les compagnons d'une étape sont ceux du voyage tant que la présence n'est
    // pas suivie étape par étape. Mieux vaut la liste du voyage qu'une liste
    // vide, qui ferait croire que personne n'y était.
    companions,
    photoUrl:
      step.photoUrl ?? (publicBaseUrl ? displayablePhotoUrl(publicBaseUrl, firstPhoto?.media) : null),
    transport: step.transport,
    validatedAt: iso(step.validatedAt),
    // **Le temps qu'il faisait** (T263). L'icône se déduit des souvenirs de
    // l'étape, comme le fait déjà la mise en page du carnet ; la température
    // est celle qu'on a dite, sinon celle qu'on a cherchée. Les trois peuvent
    // être nulles, et la carte n'affiche alors rien de plus.
    ...stepWeatherOf(step),
    // Les souvenirs que porte l'étape (T235) : un vocal, un texte, des photos.
    // La croix du tiroir de l'étape les efface un à un
    // (`DELETE /v1/entries/:id`) ; sans eux, elle ne paraît pas. Le dernier
    // parti, l'étape disparaît (`services/tripFacts.ts`).
    entryIds: (step.entries ?? []).map((entry) => entry.id),
    // **Combien de récits l'étape réunit** (28/10/2026). Un, le cas courant.
    // Plusieurs : la rédaction a jugé qu'ils se prolongeaient, et la carte
    // propose alors de les séparer
    // (`POST /v1/trips/:id/steps/:stepId/separate`).
    storyCount: (step.entries ?? []).filter((entry) => entry.kind !== "photo").length,
  };
}

// ---------------------------------------------------------------------------
// Profil
// ---------------------------------------------------------------------------

type AccountForProfile = Account & {
  cards?: PaymentCard[];
  connectors?: AccountConnector[];
  subscriptions?: (Subscription & {
    memo?: { title: string; destinationCity: string | null } | null;
  })[];
  identities?: { provider: string }[];
};

type OrderForTracking = PrintOrder & { memo?: { coverPhotoUrl: string | null; title?: string } | null };

/**
 * Les voyages du compte, réduits à ce que la carte de chiffres du profil
 * regarde. Le profil n'a pas besoin des couvertures ni des compagnons.
 */
export type TripForProfileStats = {
  id: string;
  stage: string;
  startDate: Date | null;
  endDate: Date | null;
};

/**
 * Combien de voyages, et lequel est en cours.
 *
 * **Rien de tout ça n'est stocké** : les deux se déduisent des carnets visibles
 * par le compte, à chaque lecture du profil. Une colonne `tripCount` serait une
 * seconde vérité à tenir d'accord avec `memos` à chaque création, suppression
 * ou invitation — pour un chiffre que seul cet écran affiche.
 *
 * Le voyage « en cours » est le plus récemment commencé de ceux qui le sont :
 * la même règle que l'accueil, qui met ce voyage-là en tête.
 */
function serializeProfileStats(trips: TripForProfileStats[]) {
  const ongoing = trips
    .filter((trip) => effectiveStage(trip) === "ongoing")
    .sort((a, b) => (b.startDate?.getTime() ?? 0) - (a.startDate?.getTime() ?? 0))[0];

  return {
    tripCount: trips.length,
    currentTrip: ongoing
      ? { id: ongoing.id, startDate: iso(ongoing.startDate), endDate: iso(ongoing.endDate) }
      : null,
  };
}

/** Fourchette de livraison par défaut, quand l'imprimeur n'a rien annoncé. */
const DEFAULT_DELIVERY_DAYS = { min: 5, max: 10 } as const;

/**
 * Une ligne du suivi des commandes. `status` dit laquelle des deux (T232) :
 * `in_progress`, payée et en route ; `payment_abandoned`, jamais payée — « Paiement
 * abandonné, commande non finalisée », et le CTA « Finaliser ma commande »
 * (`POST /v1/orders/:id/payment`). Le profil ne sert que ces deux-là.
 */
function serializeOrderTracking(order: OrderForTracking) {
  const paymentAbandoned =
    order.status === "draft" || (order.status === "cancelled" && order.submittedAt === null);
  return {
    id: order.id,
    status: paymentAbandoned ? ("payment_abandoned" as const) : ("in_progress" as const),
    memoId: order.memoId,
    tripTitle: order.memo?.title ?? null,
    // Le net à payer, en euros — `null` sur une commande d'avant la tarification.
    total: order.amountCents === null ? null : euros(order.amountCents),
    createdAt: order.createdAt.toISOString(),
    minimumDays: order.estimatedMinDays ?? DEFAULT_DELIVERY_DAYS.min,
    maximumDays: order.estimatedMaxDays ?? DEFAULT_DELIVERY_DAYS.max,
    copies: order.copies,
    pageCount: order.pageCount ?? 0,
    coverImageUrl: order.coverImageUrl ?? order.memo?.coverPhotoUrl ?? null,
  };
}

function serializeCard(card: PaymentCard) {
  return {
    id: card.id,
    // La ligne du profil affiche ce libellé : à défaut du nom donné par
    // l'utilisateur, la marque de la carte reste reconnaissable.
    label: card.label?.trim() || card.brand || "Carte",
    last4: card.last4,
  };
}

/**
 * Les connecteurs sont **le catalogue**, pas seulement ceux déjà branchés :
 * l'écran doit proposer les six, en montrant lesquels sont actifs.
 */
function serializeConnectors(linked: AccountConnector[]) {
  const byKey = new Map(linked.map((connector) => [connector.connectorKey, connector]));

  return CONNECTOR_CATALOG.map((definition) => ({
    id: definition.key,
    name: definition.name,
    promise: definition.promise,
    isEnabled: byKey.get(definition.key)?.isEnabled ?? false,
    logoAssetName: definition.logoAssetName,
  }));
}

/**
 * L'adresse du profil, telle que `PostalAddress` la lit.
 *
 * `country` est le **code** ISO — la forme que la commande exige et que l'app
 * envoie depuis le 18/09/2026 — et `countryName` se **dérive** de la liste de
 * l'imprimeur : rien n'est stocké, c'est la ligne du profil qui l'affiche.
 * `addressCountry` est une colonne de texte libre et ancienne : « France »,
 * « FRANCE », parfois déjà « FR ». Ce qui s'y reconnaît devient un code ; ce
 * qui ne s'y reconnaît pas est rendu tel quel, pour les deux champs — l'écran
 * montre alors ce que la personne avait écrit, et le menu l'invite à choisir
 * un pays livrable. Inventer « FR » à sa place serait une adresse qui ment.
 */
function serializePostalAddress(account: Account) {
  const country = findShippingCountry(account.addressCountry);
  const raw = account.addressCountry?.trim() ?? "";

  return {
    street: account.addressLine1 ?? "",
    postalCode: account.addressPostalCode ?? "",
    city: account.addressCity ?? "",
    country: country?.code ?? raw,
    countryName: country?.name ?? raw,
  };
}

export function serializeProfile(
  account: AccountForProfile,
  orders: OrderForTracking[],
  trips: TripForProfileStats[] = [],
  now: Date = new Date(),
) {
  const fullName =
    [account.firstName, account.lastName]
      .filter((part): part is string => Boolean(part?.trim()))
      .join(" ") ||
    account.email ||
    "Voyageur";

  // L'abonnement en cours s'il y en a un, le plus récent sinon : c'est lui qui
  // porte le prix affiché, et un ancien abonné doit revoir le sien.
  const subscriptions = account.subscriptions ?? [];
  // `past_due` compris : pendant le délai de grâce, Apple garde l'accès ouvert
  // et retente le prélèvement — la feuille ne dit pas « résilié » à un abonné
  // dont la carte a seulement expiré.
  //
  // **Un seul état pour tout le profil** (07/10/2026, `accountSubscriptionOf`) :
  // « abonné » (`isActive`) seulement quand le renouvellement est armé ou en
  // délai de grâce. Un renouvellement coupé ne l'est plus, même s'il raconte
  // encore sans limite jusqu'au bout du mois ; une ligne `active` dont Apple
  // n'a rien dit trois jours après l'échéance non plus.
  const current = accountSubscriptionOf(subscriptions, now);
  const subscription = current.subscription ?? undefined;
  const isSubscribed = current.state === "active" || current.state === "grace";
  const store = subscription ? storeOf(subscription.provider) : null;
  // L'abonnement qui ouvre l'illimité aujourd'hui — vivant, ou résilié avec
  // un mois encore payé. C'est **lui seul** qui porte un prix à afficher :
  // un ancien abonné de la semaine revoit l'offre du mois, pas l'ancien tarif.
  const granting = subscriptions.find((entry) => grantsUnlimitedAccess(entry, now));
  const priceCents = granting?.priceCents ?? SUBSCRIPTION_MONTHLY_CENTS;
  const interval = granting?.interval === "week" ? "week" : "month";
  const defaultCard = account.cards?.find((card) => card.isDefault);

  return {
    fullName,
    email: account.email,
    // Décide d'une chose et d'une seule côté app : l'adresse ne se corrige pas.
    // Elle appartient au compte Apple ou Google.
    signInProvider: account.identities?.[0]?.provider ?? null,
    // Le compte a un mot de passe à lui : c'est ce qui fait exister la ligne
    // « Mot de passe » du profil (Hugo, 29/09/2026). `signInProvider` ne
    // suffisait pas — un compte entré par e-mail puis rattaché à Apple a les
    // deux.
    hasPassword: account.passwordHash !== null,
    phoneNumber: account.phoneNumber,
    // Le jour, `AAAA-MM-JJ` — pas un instant, qui se relirait dans le fuseau de
    // l'appareil et pourrait reculer d'un jour.
    birthDate: account.birthDate ? account.birthDate.toISOString().slice(0, 10) : null,
    // Ce que la personne a dit, sinon ce que son prénom laisse deviner : c'est
    // ce que la ligne « Genre » du profil affiche, et ce sur quoi la feuille
    // d'abonnement accorde « Abonné(e) » (T76).
    gender: effectiveGender(account.gender, account.firstName),
    avatarUrl: avatarUrlOf(account),
    address: serializePostalAddress(account),
    // La liste de l'imprimeur, avec le profil : la feuille « Adresse postale »
    // y choisit le pays, et un second appel ferait attendre un menu.
    shippingCountries: SHIPPING_COUNTRIES,
    wantsNewsletter: account.wantsNewsletter,
    // Les notifications du compte, celles qui ne parlent d'aucun voyage — la
    // feuille « Notifications » du profil (D13, 19/10/2026).
    notifications: serializeAccountNotificationPreferences(account),
    // **Gelé à zéro** (06/10/2026) : la cagnotte est retirée du produit. Les
    // builds installés décodent ce champ comme obligatoire ; à retirer quand
    // plus aucun ne le lit.
    walletBalance: 0,
    cards: (account.cards ?? []).map(serializeCard),
    selectedCardId: defaultCard?.id ?? account.cards?.[0]?.id ?? null,
    connectors: serializeConnectors(account.connectors ?? []),
    subscription: {
      // **Le tarif du catalogue quand rien n'est en cours.** Un compte sans
      // abonnement n'a pas un abonnement à zéro euro : il n'en a pas. Rendre 0
      // faisait écrire « 0,00 € » à la feuille d'offre et au paywall — voir
      // `subscriptionCatalog.ts`. Le paywall lit d'abord le prix de StoreKit ;
      // celui-ci est son repli.
      price: euros(priceCents),
      interval,
      // **Le même prix, sous l'ancien nom** : les apps installées décodent
      // `weeklyPrice` comme obligatoire. Elles écriront « /semaine » derrière
      // 4,99 € jusqu'à leur mise à jour — mieux qu'un profil qui ne s'ouvre
      // plus (Hugo, 03/10/2026).
      weeklyPrice: euros(priceCents),
      isActive: isSubscribed,
      // Raconte-t-il sans limite aujourd'hui ? Plus large qu'`isActive` : un
      // abonnement résilié reste illimité jusqu'au bout du mois payé, et un
      // prélèvement en retard aussi, le temps qu'Apple tranche.
      isUnlimited: granting !== undefined,
      cancelledAt: iso(subscription?.cancelledAt ?? null),
      // **Jusqu'où la période payée porte.** `renewsAt` est la fin de la
      // période déjà réglée : c'est elle qui donne son sursis à une résiliation
      // — l'app comme le serveur laissent raconter sans limite jusque-là
      // (Hugo, 16/09/2026). Nul quand rien n'a été payé.
      paidThrough: iso(subscription?.renewsAt ?? null),
      // Le voyage qu'il finance (T71) : la ville pour « ton carnet de Rome »,
      // le titre pour le reste. Nuls tant que rien n'est rattaché.
      tripTitle: subscription?.memo?.title ?? null,
      tripDestination: subscription?.memo?.destinationCity ?? null,
      // **Déduit, pas stocké** : un abonnement terminé dans l'historique du
      // compte, et aucun en cours. C'est ce qui fait voir le paywall de retour
      // — deux écrans au lieu de trois — à quelqu'un qui repart en voyage.
      // **Apple tient l'abonnement** : la résiliation passe par la feuille
      // d'abonnements d'iOS, pas par une route d'ici — voir
      // `POST /v1/profile/subscription/cancel`.
      managedByAppStore: subscription?.provider === "storekit",
      // **Le store qui le tient** (lot B4, 22/10/2026) : `app_store`,
      // `google_play`, ou nul — un abonnement Stripe, ou rien. À côté de
      // `managedByAppStore`, que les builds iOS lisent tel quel. Un abonnement
      // Google Play ne se résilie pas plus d'ici qu'un abonnement Apple : la
      // route n'enregistre que la raison, et l'app ouvre `manageUrl`.
      store,
      manageUrl: store ? storeManageUrl(store, subscription?.productId) : null,
      hasEndedBefore:
        !isSubscribed &&
        subscriptions.some((entry) => {
          const state = subscriptionStateOf(entry, now);
          return state === "ending" || state === "ended";
        }),
      // **L'état, en un mot** (07/10/2026) : `none`, `active`, `grace`,
      // `ending`, `ended` — voir `subscriptionStateOf`. Avec lui, de quoi
      // écrire « se renouvelle le 12 novembre » ou « illimité jusqu'au 12
      // novembre, puis plus rien ».
      state: current.state,
      autoRenews: current.autoRenews,
      renewsAt: iso(current.renewsAt),
      endsAt: iso(current.endsAt),
    },
    orders: orders.map(serializeOrderTracking),
    ...serializeProfileStats(trips),
  };
}

// ---------------------------------------------------------------------------
// Paramètres du voyage, aperçu du carnet
// ---------------------------------------------------------------------------
//
// Même règle que ci-dessus : la forme suit `TripSettings`, `Wallet` (gelé) et
// `BookPreview` de `MemoBookCore` au champ près.

type MemoForSettings = Memo & {
  members?: (MemoMember & { account?: Account | null })[];
  renders?: { id: string; pdfUrl?: string | null }[];
  owner?: Account | null;
};

/**
 * Ce que l'écran des réglages d'un voyage montre, **vu par quelqu'un** :
 * `viewerAccountId` décide de ce que seul le propriétaire peut faire.
 */
export function serializeTripSettings(
  memo: MemoForSettings,
  dailyCredit: DailyCredit,
  viewerAccountId: string,
  /**
   * Les alertes du voyage **de qui lit** — chacun a les siennes (D13,
   * 19/10/2026), `readTripNotificationPreferences`.
   */
  notifications: TripNotificationPreferences,
  /** Une étape au moins est écrite : un changement de cible compte (`services/pageTarget.ts`). */
  storyStarted = false,
  /** Ce que le carnet peut atteindre, ratio par ratio (`reachablePageRangeByRatio`). */
  reachable: Record<number, { min: number; max: number }> | null = null,
  /**
   * Le droit de choisir sa manière d'être rédigé (T292, `mannerAccess`) —
   * calculé par la route, qui seule connaît l'abonnement et le nombre
   * d'étapes. Faux par défaut : un appelant qui ne le passe pas sert un
   * réglage fermé, ce qui est le refus sûr.
   */
  mannerAccess: { allowed: boolean; reason: string } = { allowed: false, reason: "needs_unlimited" },
) {
  const isOwner = memo.ownerAccountId === viewerAccountId;
  return {
    tripId: memo.id,
    name: memo.title,
    // **Gelé à zéro** (06/10/2026) : la cagnotte est retirée du produit. Les
    // builds installés décodent ce champ comme obligatoire ; à retirer quand
    // plus aucun ne le lit.
    walletBalance: 0,
    // **Le crédit du jour du voyage**, vu par celui qui lit (Hugo,
    // 03/10/2026) — la ligne « Crédit du jour » des réglages. Il remplace la
    // clé `memory` des limites de souvenirs, qui disparaît : une app installée
    // la lisait en optionnel, la ligne s'efface proprement.
    dailyCredit: serializeDailyCredit(dailyCredit),
    startDate: iso(memo.startDate),
    endDate: iso(memo.endDate),
    narrationPace: memo.narrationPace,
    // Les noms d'avant, les valeurs de qui lit : l'app décode la même chose,
    // et ce qu'elle montre n'est plus le réglage d'un autre.
    wantsNotifications: notifications.notificationsEnabled,
    notifications: {
      writingReminder: notifications.notifyWritingReminder,
      newStory: notifications.notifyNewStory,
      weeklyDigest: notifications.notifyWeeklyDigest,
      tripEndReminder: notifications.notifyTripEnd,
    },
    // Le propriétaire **d'abord**, puis les invités dans l'ordre où ils ont été
    // conviés. C'est l'ordre de la feuille, et il n'est pas décoratif : la
    // première ligne dit qui tient le voyage.
    companions: [
      ...(memo.owner ? [serializeOwner(memo.owner, viewerAccountId)] : []),
      ...(memo.members ?? []).map((member) => serializeCompanion(member, viewerAccountId)),
    ],
    // Le code qu'on colle dans un message pour faire entrer quelqu'un.
    accessCode: memo.accessCode,
    theme: memo.theme,
    isPublicGallery: memo.isPublicGallery,
    // Le style se **résume** plutôt qu'il ne se détaille : la ligne dit
    // « Pointillés, cadres, etc. », l'écran de personnalisation dira le reste.
    // Rien n'est stocké — c'est une phrase déduite des réglages qui existent,
    // et une seconde vérité de moins à tenir d'accord.
    styleSummary: styleSummaryOf(memo),
    // Le connecteur Tricount pend du **compte**, pas du voyage : il n'y a rien
    // à lire ici tant que la liaison n'existe pas. `null` fait afficher
    // l'invitation à le relier, ce qui est l'état de tout le monde aujourd'hui.
    tricountLabel: null,
    // La couverture du voyage, pas une vignette du rendu : `renders` ne porte
    // qu'un PDF, et fabriquer une image de sa première page côté serveur
    // coûterait un rendu de plus pour une vignette de 56 pt.
    previewCoverUrl: memo.coverPhotoUrl,
    // Le PDF du dernier rendu prêt — celui que `settingsInclude` va déjà
    // chercher. C'est lui que les feuilles de personnalisation feuillettent
    // au-dessus d'elles ; nul tant qu'aucun carnet n'a été composé.
    bookPdfUrl: memo.renders?.[0]?.pdfUrl ?? null,
    isPrintable: memo.isPrintable,
    customisation: serializeBookCustomisation(memo),
    // Le nombre de pages cible se change deux fois une fois le récit commencé.
    // L'app le dit **avant** le changement, et propose ensuite de réécrire les
    // étapes déjà écrites — une fois par changement.
    pageTarget: {
      changesLeft: pageTargetChangesLeft(memo.pageTargetChanges),
      changeLimit: PAGE_TARGET_CHANGE_LIMIT,
      changesCount: storyStarted,
      rewriteAvailable: memo.pageTargetRewriteAvailable,
      // **Ce que le carnet peut atteindre** avec les réglages du moment, pour
      // chacun des cinq ratios (Hugo, 18/10/2026) : la feuille d'une cible
      // personnalisée irréalisable dit la fourchette, et le ratio qui
      // ouvrirait la cible voulue. Clés « 0 » à « 100 ».
      ...(reachable ? { reachableByRatio: reachable } : {}),
    },
    // **Le prix du carnet, servi avec les réglages** : l'onglet « Nmb de
    // pages » annonce ce que chaque option coûtera, et le fait sans recopier
    // la grille. Le serveur reste la seule source de vérité du tarif — l'app
    // ne garde aucune copie et, servie par un serveur plus ancien qui ne
    // l'envoie pas, elle se tait au lieu d'inventer un prix.
    printPricing: serializePrintPricing(),
    // **La manière d'être rédigé** (T292). `manner` est la clé telle qu'elle
    // est en base : `null` veut dire « personne n'a choisi », et l'app affiche
    // alors « Comme je parle » avec sa pastille « par défaut » — les deux ne se
    // distinguent qu'ici, le serveur les traite pareil (`mannerOf`).
    //
    // `isAvailable` dit si le réglage est ouvert, et `reason` pourquoi : l'app
    // pâlit le réglage et mène au paywall sur `needs_unlimited`, sans
    // recalculer la règle de son côté.
    redaction: {
      manner: memo.redactionManner,
      notes: memo.redactionNotes,
      isAvailable: mannerAccess.allowed,
      reason: mannerAccess.reason,
    },
    // « Supprimer la conversation » n'appartient qu'au propriétaire, comme
    // supprimer le voyage (`docs/conversation.md` § 7). L'app pâlit le lien et
    // explique ; le serveur refuse quand même (`DELETE /v1/trips/:id/chat`).
    canClearConversation: isOwner,
    // « Supprimer le voyage » aussi (T233, 06/10/2026) : un co-voyageur ne
    // doit même pas voir l'option — `DELETE /v1/memos/:id` lui répond 404.
    canDelete: isOwner,
  };
}

/**
 * **La grille des prix du carnet**, telle que l'app la reçoit — voir
 * `services/printPricing.ts`, qui en est la source.
 *
 * L'app en a besoin de bout en bout, et pas d'un prix à la fois : le curseur
 * de « Personnalisé » change le nombre de pages à chaque cran, et un
 * aller-retour par cran ferait clignoter le prix. Elle reçoit donc les
 * paliers et fait la lecture ; **elle ne les garde pas** — rien n'est écrit
 * en dur côté Swift, et le jour où un palier change, il change ici seul.
 *
 * `tolerancePages` : l'écart toléré entre le carnet composé et sa cible
 * (`PAGE_TARGET_TOLERANCE`). L'app annonce le prix du palier de **cible +
 * tolérance**, pour que le prix facturé ne dépasse jamais le prix affiché.
 *
 * Les paliers au-delà de 300 pages n'y figurent que si `ALLOW_OVER_300_PAGES`
 * les ouvre : ce que l'app propose et ce que le serveur accepte de facturer
 * ne doivent pas diverger.
 */
export function serializePrintPricing() {
  const maxPages = maxBillablePages();
  return {
    tiers: PRINT_PRICE_TIERS.filter((tier) => tier.to <= maxPages).map((tier) => ({
      id: tier.id,
      from: tier.from,
      to: tier.to,
      price: euros(tier.cents),
    })),
    minPages: MINIMUM_BILLABLE_PAGES,
    maxPages,
    tolerancePages: PAGE_TARGET_TOLERANCE,
    // Le seul extra qui se facture (maquette `3909:27845`), pour la ligne
    // « Zones libres » de l'onglet « Extras ».
    freeZonesPrice: euros(FREE_ZONES_CENTS),
  };
}

/**
 * Les personnalisations du carnet — l'écran « Style du carnet ».
 *
 * Elles voyagent **avec les réglages** et non sur une route à elles : il y en a
 * un jeu par voyage, elles se lisent toujours avec lui, et un second appel ne
 * ferait qu'afficher l'écran en deux temps.
 */
export function serializeBookCustomisation(memo: Memo) {
  return {
    photoTextRatio: memo.photoTextRatio,
    targetPageCount: memo.targetPageCount,
    funFactsEnabled: memo.funFactsEnabled,
    rulesEnabled: memo.rulesEnabled,
    photoFramesEnabled: memo.photoFramesEnabled,
    decorationQuota: memo.decorationQuota,
    fontTitle: memo.fontTitle,
    fontDisplay: memo.fontDisplay,
    fontHand: memo.fontHand,
    fontFacts: memo.fontFacts,
    quizEnabled: memo.quizEnabled,
    freeZonesEnabled: memo.freeZonesEnabled,
    crosswordEnabled: memo.crosswordEnabled,
    // Dérivé plutôt que stocké : une troisième vérité à tenir d'accord avec
    // `coverFront` et `coverBack` finirait par diverger.
    hasConfiguredCovers: memo.coverFront !== null && memo.coverBack !== null,
  };
}

/**
 * « Pointillés, cadres, etc. » — ce que les personnalisations donnent, en une
 * ligne.
 *
 * Les trois premiers réglages actifs, et « etc. » s'il en reste. Une phrase
 * complète serait illisible en bout de ligne, et une liste vide ne dirait pas
 * qu'il y a quelque chose à régler — d'où le repli.
 */
function styleSummaryOf(memo: Memo): string {
  // Les pointillés sont `rulesEnabled`, les lignes sous le texte ; les cadres,
  // les zones libres pour écrire à la main. Les deux étaient croisés : depuis
  // le verrou des pointillés, un carnet *Manuscrit* — sans pointillés —
  // s'annonçait « Pointillés, … » sur la ligne « Style du carnet ».
  // Les contours des photos ne sont pas les cadres non plus : c'est le trait
  // autour de chaque photo, allumé par défaut comme il l'a toujours été — il
  // n'est pas un décor qu'on ajoute, la ligne ne le dit pas.
  const active = [
    memo.rulesEnabled ? "Pointillés" : null,
    memo.freeZonesEnabled ? "cadres" : null,
    memo.funFactsEnabled ? "anecdotes" : null,
    memo.quizEnabled ? "quiz" : null,
    memo.crosswordEnabled ? "mots croisés" : null,
  ].filter((label): label is string => label !== null);

  if (active.length === 0) return "Aucun décor";
  return active.length > 3 ? `${active.slice(0, 3).join(", ")}, etc.` : active.join(", ");
}

/**
 * Les états du texte d'un souvenir — voir `finalTextOf`, qui porte la règle :
 * le corrigé à la main d'abord, puis ce que le voyageur a choisi de garder,
 * puis le rédigé, la transcription brute en dernier.
 *
 * La hiérarchie était recopiée ici ; elle ne l'est plus, pour qu'une fiche
 * qui garde sa transcription littérale la garde **partout** (28/10/2026).
 */
type EntryTextRow = {
  editedText?: string | null;
  redactedText?: string | null;
  transcript?: string | null;
  prefersTranscript?: boolean;
};

function textOf(entry: EntryTextRow): string | undefined {
  return finalTextOf({
    editedText: entry.editedText ?? null,
    redactedText: entry.redactedText ?? null,
    transcript: entry.transcript ?? null,
    prefersTranscript: entry.prefersTranscript ?? false,
  })?.trim() || undefined;
}

type WalletEntryRow = {
  id: string;
  amountCents: number;
  kind: string;
  label: string | null;
  createdAt: Date;
};

/**
 * **La cagnotte gelée** (06/10/2026 — « on supprime la cagnotte ») : un solde
 * à zéro, sans historique, pour le seul champ `wallet` d'`order-context` que
 * les builds installés décodent encore comme obligatoire. Plus aucune route
 * ne sert de cagnotte ; à retirer quand plus aucun build ne le lit.
 */
export function frozenWallet(
  trip: Pick<Memo, "id" | "title" | "destinationCity" | "targetPageCount" | "pageCount">,
) {
  return serializeWallet(0, [], trip);
}

/**
 * La forme d'une cagnotte, telle que ``Wallet`` la décode côté Swift. Ne sert
 * plus qu'à `frozenWallet`.
 */
function serializeWallet(
  balanceCents: number,
  entries: WalletEntryRow[],
  trip: Pick<Memo, "id" | "title" | "destinationCity" | "targetPageCount" | "pageCount"> | null,
) {
  return {
    // Le carnet que cette cagnotte finance — celui qu'on a demandé, ou celui
    // que la route a choisi quand on arrive du profil. C'est lui que « Prévisualiser
    // mon carnet » ouvre et que « Partager » met dans le message.
    tripId: trip?.id ?? null,
    balance: euros(balanceCents),
    // L'historique va du plus récent au plus ancien, et c'est **le serveur**
    // qui ordonne : l'app ne retrie pas, sinon deux écritures du même jour
    // changeraient de place d'un affichage à l'autre.
    entries: entries.map((entry) => ({
      id: entry.id,
      amount: euros(entry.amountCents),
      kind: entry.kind,
      label: entry.label,
      date: entry.createdAt.toISOString(),
    })),
    // La ville plutôt que le titre : « Finance ton carnet de Rome » se lit,
    // « Finance ton carnet de Rome entre amis » non.
    tripTitle: trip?.destinationCity ?? trip?.title ?? null,
    estimate: trip ? serializeWalletEstimate(trip) : null,
  };
}

/**
 * Ce que le carnet pèsera et ce qu'il coûtera, au rythme actuel.
 *
 * Une **estimation** et non un prix : le carnet n'est pas fini, et son nombre
 * de pages bouge à chaque souvenir raconté. Elle vise le nombre de pages
 * demandé par le voyageur (`targetPageCount`), pas ce qui est déjà composé —
 * annoncer le coût des deux pages actuelles ferait une promesse qu'on ne
 * tiendra pas.
 */
function serializeWalletEstimate(trip: Pick<Memo, "targetPageCount" | "pageCount">) {
  const pages = Math.max(trip.targetPageCount, trip.pageCount);
  return {
    pageCount: pages,
    cost: euros(unitPriceCents(pages)),
    // Plus de dates ni de semaines ici : elles servaient la feuille
    // « Estimation » du paywall, qui déduisait les abonnements du carnet. Il
    // n'y a plus rien à déduire (Hugo, 03/10/2026) ; les trois champs sont
    // optionnels côté Swift.
  };
}

type MemoForPreview = Memo & {
  renders?: Pick<Render, "id" | "status" | "pdfUrl" | "error" | "createdAt" | "updatedAt" | "composingStartedAt">[];
  entries?: EntryTextRow[];
};

/** Ce que l'aperçu sait de la composition, au-delà du dernier rendu. */
export interface PreviewComposition {
  /** Le dernier rendu **prêt** : son PDF, et ce qu'il a composé. */
  lastReady: {
    id: string;
    pdfUrl: string | null;
    inputFingerprint: string | null;
    /** Les chapitres de ce PDF et leurs pages (T285) — `renders.chapters`. */
    chapters?: unknown;
  } | null;
  /** L'empreinte du carnet aujourd'hui — voir `services/bookFingerprint.ts`. */
  currentFingerprint: string | null;
  /** Les souvenirs que MEMO n'a pas fini d'écrire. */
  pendingMemoryCount: number;
  /**
   * **Combien de fois ce carnet a été composé** (T262, Hugo, 24/11/2026 —
   * « savoir combien de carnets ont été générés »).
   *
   * Les compositions **abouties**, pas les tentatives : une composition qui
   * échoue n'a rien fabriqué, et la compter ferait d'une panne une édition.
   *
   * ⚠️ **Ce nombre monte tout seul.** L'aperçu se recompose à chaque
   * changement du carnet — un souvenir, une photo, un réglage —, et un carnet
   * de la production en est à trente et une compositions sans que personne
   * ne l'ait demandé. C'est le chiffre que Hugo a choisi en connaissance de
   * cause : il dit ce que la machine a fabriqué, pas ce qui a été imprimé.
   * Le nombre d'exemplaires commandés, lui, vit dans `print_orders`.
   */
  compositionCount: number;
}

/**
 * Les chapitres d'un rendu, relus **défensivement** : la colonne est du JSON
 * libre, et un rendu d'avant T285 n'en a pas. Une entrée bancale se jette
 * plutôt que de faire découper le PDF au mauvais endroit.
 */
function serializeChapters(value: unknown): { title: string; firstPage: number; pageCount: number }[] {
  if (!Array.isArray(value)) return [];
  const chapters: { title: string; firstPage: number; pageCount: number }[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const { title, firstPage, pageCount } = item as Record<string, unknown>;
    if (typeof title !== "string" || !title.trim()) continue;
    if (!Number.isInteger(firstPage) || !Number.isInteger(pageCount)) continue;
    if ((firstPage as number) < 1 || (pageCount as number) < 1) continue;
    chapters.push({ title: title.trim(), firstPage: firstPage as number, pageCount: pageCount as number });
  }
  return chapters;
}

/** L'aperçu du carnet : le PDF composé, et de quoi le partager. */
export function serializeBookPreview(
  memo: MemoForPreview,
  composition: PreviewComposition,
  publicBaseUrl: string,
) {
  const render = memo.renders?.[0];
  const excerpt = serializeExcerpt(memo.entries ?? []);
  const { lastReady } = composition;

  return {
    memoId: memo.id,
    // Le titre du récit s'il s'en est donné un, celui du voyage sinon.
    title: memo.bookTitle?.trim() || memo.title,
    // Le statut vient du dernier rendu, même en cours — c'est lui qui annonce
    // une régénération. Le PDF, lui, vient du dernier rendu **prêt** : sans
    // ça, une régénération en fond ferait disparaître le carnet déjà affiché
    // (`renders.take: 1` ne voit que le rendu en cours, `pdfUrl: null`) le
    // temps qu'elle aboutisse.
    status: serializeRenderStatus(render?.status, render?.error),
    pdfUrl: lastReady?.pdfUrl ?? null,
    pageCount: memo.pageCount,
    // **De quoi suivre une composition** (T224, 07/10/2026) : la dernière,
    // quel que soit son état — `null` si le carnet n'a jamais été composé.
    // L'app lance `POST /v1/memos/:id/renders` à chaque ouverture de l'aperçu,
    // puis relit cette route jusqu'à `ready` ou `failed`.
    render: render
      ? {
          id: render.id,
          status: render.status,
          phase: renderPhase(render),
          startedAt: render.createdAt.toISOString(),
          updatedAt: render.updatedAt.toISOString(),
          error: render.error,
        }
      : null,
    // Le rendu derrière `pdfUrl` : c'est lui qu'on commande.
    readyRenderId: lastReady?.id ?? null,
    // Combien de fois ce carnet a été composé (T262) — voir
    // ``PreviewComposition/compositionCount``.
    compositionCount: composition.compositionCount,
    // **Les chapitres de ce PDF-là**, pour n'en partager que quelques-uns
    // (T285). Vides pour un rendu d'avant le 21/11/2026 : l'app propose alors
    // le carnet entier, comme elle le faisait.
    chapters: serializeChapters(lastReady?.chapters),
    // Le PDF montre-t-il le carnet d'aujourd'hui ? Faux sans PDF, ou quand un
    // souvenir, une étape, une personnalisation ou une couverture a changé
    // depuis — la prochaine ouverture recomposera.
    isUpToDate:
      lastReady !== null &&
      composition.currentFingerprint !== null &&
      lastReady.inputFingerprint === composition.currentFingerprint,
    // Ceux que la composition en cours attend avant de mettre en page.
    pendingMemoryCount: composition.pendingMemoryCount,
    // Nul tant que personne n'a demandé à partager : c'est un lien public.
    shareUrl: memo.shareSlug ? `${publicBaseUrl}/c/${memo.shareSlug}` : null,
    coverPhotoUrl: memo.coverPhotoUrl,
    tripDate: iso(memo.startDate),
    excerpt,
    // Les deux couvertures sont choisies quand les deux existent. Dérivé plutôt
    // que stocké : une troisième vérité à tenir d'accord avec `coverFront` et
    // `coverBack` finirait forcément par diverger.
    hasConfiguredCovers: memo.coverFront !== null && memo.coverBack !== null,
  };
}

/**
 * L'état du rendu, traduit pour l'app.
 *
 * Trois états seulement là où le pipeline en a plus : l'écran ne sait faire que
 * « ça compose », « c'est prêt », « ça a raté ». Tout ce qui n'est ni prêt ni
 * en échec est une attente — c'est le repli sûr, et il est aussi celui du
 * décodeur Swift.
 *
 * **Le motif de l'échec part avec lui** (02/11/2026) : il était remplacé par
 * une phrase générique, si bien qu'une composition refusée parce que des
 * souvenirs s'écrivaient encore — la seule chose dont on puisse faire quelque
 * chose, attendre une minute et réessayer — se lisait comme une panne. Les
 * messages de `renders.error` sont écrits pour le voyageur, en français ; la
 * phrase générale reste le repli d'un échec qui n'en a pas.
 */
function serializeRenderStatus(status: string | undefined, error?: string | null) {
  if (status === "ready") return { status: "ready" };
  if (status === "failed") {
    return { status: "failed", message: error?.trim() || "La composition n’a pas abouti." };
  }
  return { status: "composing" };
}

/**
 * Les deux phrases de la carte de partage, prises **dans le récit**.
 *
 * Elles ne se saisissent pas et ne se stockent pas : ce sont les premières
 * lignes de ce qui a été rédigé. Le jour où un agent écrit un vrai chapeau, il
 * remplacera cette fonction sans toucher au contrat.
 */
function serializeExcerpt(entries: EntryTextRow[]) {
  const sentences = entries
    .map((entry) => textOf(entry))
    .filter((text): text is string => Boolean(text))
    .flatMap((text) => text.split(/(?<=[.!?…])\s+/))
    .map((sentence) => sentence.trim())
    .filter((sentence) => sentence.length > 20);

  if (sentences.length === 0) return null;
  return { quote: truncate(sentences[0]!, 90), detail: sentences[1] ? truncate(sentences[1], 120) : null };
}

/** Coupe sur un mot entier et pose une ellipse — jamais au milieu d'une syllabe. */
function truncate(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const lastSpace = cut.lastIndexOf(" ");
  return `${(lastSpace > max / 2 ? cut.slice(0, lastSpace) : cut).trimEnd()}…`;
}
