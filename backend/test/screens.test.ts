import { afterAll, beforeEach, describe, expect, it } from "vitest";
import {
  createHarness,
  multipartBody,
  registerAccount,
  registerDevice,
  resetDatabase,
  type TestHarness,
} from "./helpers.js";
import { hasUnlimitedAccess } from "../src/services/subscriptions.js";

/**
 * Les trois écrans « produit » : l'accueil, un voyage, le profil.
 *
 * Ce qui est vérifié ici n'est pas la mise en forme mais **ce dont l'app iOS
 * dépend pour décoder**. Un champ non optionnel de `MemoBookCore` qui manque
 * fait échouer tout l'écran, pas seulement sa ligne : ces tests sont ce qui
 * empêche de le découvrir dans Xcode.
 *
 * Et la règle qui compte plus que les autres : **on ne voit que ses voyages, et
 * ceux où l'on est invité.**
 */

/**
 * Les formes lues par les tests, réduites à ce qu'ils vérifient. Elles ne
 * redécrivent pas les modèles Swift : ce sont les mêmes clés, et c'est
 * précisément ce que ces tests protègent.
 */
interface TripBody {
  id: string;
  title: string;
  stage: string;
  isPrintable: boolean;
  destination: { name: string; countryCode: string | null } | null;
  stats: Record<string, number | null>;
  companions: { id: string; name: string }[];
  progress: { memoryCount: number; pageCount: number; targetPageCount: number } | null;
}

interface HomeBody {
  traveller: { id: string; firstName: string };
  trips: TripBody[];
}

interface StepBody {
  placeName: string | null;
  transport: string | null;
  companions: { id: string }[];
}

interface TripDetailBody {
  trip: TripBody;
  prompt: string | null;
  steps: StepBody[];
}

interface ProfileBody {
  phoneNumber: string | null;
  birthDate: string | null;
  gender: "female" | "male" | "undisclosed";
  avatarUrl: string | null;
  wantsNewsletter: boolean;
  walletBalance: number;
  address: {
    street: string;
    postalCode: string;
    city: string;
    country: string;
    countryName: string;
  };
  shippingCountries: { code: string; name: string }[];
  connectors: { id: string; isEnabled: boolean }[];
  subscription: {
    price: number;
    interval: "month" | "week";
    weeklyPrice: number;
    isActive: boolean;
    isUnlimited: boolean;
    hasEndedBefore: boolean;
  };
  orders: unknown[];
}

/** Ce que les tests des réglages d'un voyage lisent de la réponse. */
interface TripSettingsBody {
  accessCode: string;
  styleSummary: string;
  notifications: {
    writingReminder: boolean;
    newStory: boolean;
    weeklyDigest: boolean;
    tripEndReminder: boolean;
  };
  companions: { id: string; name: string; isOwner: boolean; isPending: boolean }[];
  customisation: {
    photoTextRatio: number;
    photoFramesEnabled: boolean;
    decorationQuota: number;
    fontDisplay: string;
    fontTitle: string;
    fontHand: string;
    fontFacts: string;
  };
}

interface LinkBody {
  deviceId: string;
}

interface WelcomeBody {
  showcases: { title: string }[];
}

interface GalleryBody {
  categories: { id: string; slug: string; name: string; iconKey: string }[];
  trips: {
    id: string;
    title: string;
    subtitle: string | null;
    destinations: { name: string; countryCode: string | null }[];
    coverPhotoUrl: string | null;
    categoryIds: string[];
  }[];
  resumableTripId: string | null;
}

let harness: TestHarness;

beforeEach(async () => {
  harness ??= await createHarness();
  await resetDatabase(harness.prisma);
});

afterAll(async () => {
  await harness?.close();
});

/**
 * Un voyage complet, tel que l'accueil doit le montrer.
 *
 * Un compte suffit à en créer un : la propriété tient dans `ownerAccountId`,
 * sans appareil ni ligne de participant pour le propriétaire.
 */
let accessCodeCounter = 0;

/**
 * Dans `jours` jours, à `heure` UTC. Une date écrite en dur finit par arriver :
 * un voyage « à venir » au 1er janvier 2027 a rougi la CI le 1er janvier 2027.
 */
function dansJours(jours: number, heure = 0): Date {
  const jour = new Date();
  return new Date(Date.UTC(jour.getUTCFullYear(), jour.getUTCMonth(), jour.getUTCDate() + jours, heure));
}

async function seedTrip(accountId: string, overrides = {}) {
  accessCodeCounter += 1;
  return harness.prisma.memo.create({
    data: {
      ownerAccountId: accountId,
      title: "Rome 2026",
      accessCode: `TST${String(accessCodeCounter).padStart(3, "0")}`,
      stage: "ongoing",
      destinationName: "Italie",
      destinationCountryCode: "IT",
      memoryCount: 4,
      pageCount: 9,
      ...overrides,
    },
  });
}

describe("l'accueil", () => {
  it("rend le voyageur, ses voyages et rien d'autre", async () => {
    const account = await registerAccount(harness.app);
    await seedTrip(account.accountId);

    const response = await harness.app.inject({
      method: "GET",
      url: "/v1/home",
      headers: { authorization: account.authorization },
    });

    expect(response.statusCode).toBe(200);
    const body = response.json<HomeBody>();

    expect(body.traveller.firstName).toBe("Hugo");
    expect(body.trips).toHaveLength(1);

    const trip = body.trips[0];
    if (!trip) throw new Error("l'accueil n'a rendu aucun voyage");

    // Les champs que Swift exige : les omettre casse l'écran entier.
    expect(trip).toMatchObject({
      title: "Rome 2026",
      stage: "ongoing",
      isPrintable: false,
      destination: { name: "Italie", countryCode: "IT" },
    });
    expect(trip.stats).toBeDefined();
    expect(trip.companions).toEqual([]);
    expect(trip.progress).toEqual({ memoryCount: 4, pageCount: 9, targetPageCount: 60 });
  });

  it("ne donne pas de progression à un voyage qui n'a pas commencé", async () => {
    const account = await registerAccount(harness.app);
    await seedTrip(account.accountId, { stage: "upcoming" });

    const response = await harness.app.inject({
      method: "GET",
      url: "/v1/home",
      headers: { authorization: account.authorization },
    });

    // Une barre à zéro dirait le contraire de ce qui est vrai : un voyage à
    // venir n'a rien à remplir encore.
    expect(response.json<HomeBody>().trips[0]?.progress).toBeNull();
  });

  it("ne montre pas les voyages des autres", async () => {
    const owner = await registerAccount(harness.app, "proprietaire@memobook.app");
    const stranger = await registerAccount(harness.app, "inconnu@memobook.app");
    const memo = await seedTrip(owner.accountId);

    const home = await harness.app.inject({
      method: "GET",
      url: "/v1/home",
      headers: { authorization: stranger.authorization },
    });
    expect(home.json<HomeBody>().trips).toEqual([]);

    // 404 et non 403 : un 403 confirmerait que le carnet existe.
    const direct = await harness.app.inject({
      method: "GET",
      url: `/v1/trips/${memo.id}`,
      headers: { authorization: stranger.authorization },
    });
    expect(direct.statusCode).toBe(404);
  });

  it("montre à un invité le voyage où il est invité", async () => {
    const owner = await registerAccount(harness.app, "proprietaire@memobook.app");
    const guest = await registerAccount(harness.app, "invitee@memobook.app");
    const memo = await seedTrip(owner.accountId);

    await harness.prisma.memoMember.create({
      data: {
        memoId: memo.id,
        accountId: guest.accountId,
        status: "active",
        acceptedAt: new Date(),
      },
    });

    const home = await harness.app.inject({
      method: "GET",
      url: "/v1/home",
      headers: { authorization: guest.authorization },
    });

    expect(home.json<HomeBody>().trips).toHaveLength(1);

    // Et le propriétaire voit maintenant une pastille de compagnon : le
    // propriétaire lui-même n'en est jamais une sur sa propre couverture.
    const ownerHome = await harness.app.inject({
      method: "GET",
      url: "/v1/home",
      headers: { authorization: owner.authorization },
    });
    expect(ownerHome.json<HomeBody>().trips[0]?.companions).toHaveLength(1);
  });

  it("montre à chacun les autres, jamais lui-même — le propriétaire en tête pour un invité", async () => {
    const owner = await registerAccount(harness.app, "proprietaire@memobook.app");
    const guest = await registerAccount(harness.app, "invitee@memobook.app");
    const other = await registerAccount(harness.app, "autre@memobook.app");
    const memo = await seedTrip(owner.accountId);
    const photo = "avatars/0b7f7a52-3f0e-4c0e-9d53-6f0f6a1c2d3e.jpg";
    await harness.prisma.account.update({
      where: { id: owner.accountId },
      data: { avatarStorageKey: photo },
    });
    for (const [index, account] of [guest, other].entries()) {
      await harness.prisma.memoMember.create({
        data: {
          memoId: memo.id,
          accountId: account.accountId,
          displayName: index === 0 ? "Invitée" : "Autre",
          status: "active",
          acceptedAt: new Date(),
        },
      });
    }

    type Face = { name: string; isOwner: boolean; avatarUrl: string | null };
    const facesSeenBy = async (authorization: string) => {
      const home = await harness.app.inject({ method: "GET", url: "/v1/home", headers: { authorization } });
      const trip = await harness.app.inject({
        method: "GET",
        url: `/v1/trips/${memo.id}`,
        headers: { authorization },
      });
      const onHome = home.json<{ trips: { companions: Face[] }[] }>().trips[0]?.companions ?? [];
      // L'accueil et le voyage disent la même chose.
      expect(trip.json<{ trip: { companions: Face[] } }>().trip.companions).toEqual(onHome);
      return onHome;
    };

    const seenByGuest = await facesSeenBy(guest.authorization);
    expect(seenByGuest).toHaveLength(2);
    expect(seenByGuest[0]).toMatchObject({ isOwner: true });
    expect(seenByGuest[0]?.avatarUrl).toMatch(/\/v1\/avatars\/0b7f7a52-3f0e-4c0e-9d53-6f0f6a1c2d3e\.jpg$/);
    expect(seenByGuest[1]).toMatchObject({ name: "Autre", isOwner: false });

    const seenByOwner = await facesSeenBy(owner.authorization);
    expect(seenByOwner.map((face) => face.name).sort()).toEqual(["Autre", "Invitée"]);
  });

  it("retire ses voyages à un invité qu'on a sorti", async () => {
    const owner = await registerAccount(harness.app, "proprietaire@memobook.app");
    const guest = await registerAccount(harness.app, "invitee@memobook.app");
    const memo = await seedTrip(owner.accountId);

    await harness.prisma.memoMember.create({
      data: { memoId: memo.id, accountId: guest.accountId, status: "removed" },
    });

    const home = await harness.app.inject({
      method: "GET",
      url: "/v1/home",
      headers: { authorization: guest.authorization },
    });
    expect(home.json<HomeBody>().trips).toEqual([]);
  });
});

describe("un voyage", () => {
  it("rend ses étapes dans l'ordre, avec un transport que Swift sait décoder", async () => {
    const account = await registerAccount(harness.app);
    const memo = await seedTrip(account.accountId, {
      prompt: "Comment ça se passe à Trastevere ?",
    });

    await harness.prisma.memoStep.createMany({
      data: [
        { memoId: memo.id, number: 2, placeName: "Le Colisée", transport: "walk" },
        { memoId: memo.id, number: 1, placeName: "Trastevere", transport: "plane" },
      ],
    });

    const response = await harness.app.inject({
      method: "GET",
      url: `/v1/trips/${memo.id}`,
      headers: { authorization: account.authorization },
    });

    const body = response.json<TripDetailBody>();
    expect(body.prompt).toBe("Comment ça se passe à Trastevere ?");
    expect(body.steps.map((step) => step.placeName)).toEqual([
      "Trastevere",
      "Le Colisée",
    ]);

    // `TripTransport` **refuse** une valeur inconnue au décodage, contrairement
    // à `TripStage`. Une valeur hors énumération ferait disparaître l'écran.
    const transports = ["walk", "bike", "car", "bus", "train", "boat", "plane"];
    for (const step of body.steps) {
      expect(transports).toContain(step.transport);
      expect(step.companions).toBeDefined();
    }
  });
});

describe("le profil", () => {
  it("rend tout ce que l'écran affiche, en une réponse", async () => {
    const account = await registerAccount(harness.app);

    await harness.prisma.account.update({
      where: { id: account.accountId },
      data: { walletBalanceCents: 6788, addressCity: "Lyon" },
    });

    const response = await harness.app.inject({
      method: "GET",
      url: "/v1/profile",
      headers: { authorization: account.authorization },
    });

    const body = response.json<ProfileBody>();
    // **Gelé à zéro** (06/10/2026) : la cagnotte est retirée, et un ancien
    // solde ne s'affiche plus — le champ ne reste que pour les builds
    // installés qui le décodent.
    expect(body.walletBalance).toBe(0);
    expect(body.address).toEqual({
      street: "",
      postalCode: "",
      city: "Lyon",
      country: "",
      countryName: "",
    });
    // La liste de l'imprimeur voyage avec le profil : c'est dans elle que la
    // feuille « Adresse postale » choisit le pays, sans second appel.
    expect(body.shippingCountries[0]).toEqual({ code: "FR", name: "France" });
    expect(body.shippingCountries.length).toBeGreaterThan(1);
    // Le catalogue complet, pas seulement ce qui est branché : l'écran doit
    // pouvoir proposer les six.
    expect(body.connectors.length).toBeGreaterThan(0);
    expect(body.connectors.every((connector) => !connector.isEnabled)).toBe(true);
    // `hasEndedBefore` dit que le compte a **déjà** été abonné : il décide de la
    // version du paywall — deux écrans au lieu de trois. Faux ici, ce compte
    // vient d'être créé.
    //
    // **Le prix est celui du catalogue, pas zéro.** Un compte sans ligne
    // `subscriptions` n'a pas un abonnement à zéro euro : il n'en a pas. Rendre
    // 0 faisait écrire « 0,00 € » à la feuille d'offre (Hugo, 16/09/2026) —
    // voir `services/subscriptionCatalog.ts`. 4,99 € par mois depuis le
    // 03/10/2026 ; `weeklyPrice` porte le même prix pour les apps installées.
    expect(body.subscription).toEqual({
      price: 4.99,
      interval: "month",
      weeklyPrice: 4.99,
      isActive: false,
      isUnlimited: false,
      cancelledAt: null,
      // Rien n'a été payé, donc aucune période ne court : c'est le cas où la
      // résiliation garde sa phrase d'avant, « l'abonnement s'arrête
      // aujourd'hui ».
      paidThrough: null,
      hasEndedBefore: false,
      // Rien de souscrit : ni Apple ni personne ne tient l'abonnement.
      managedByAppStore: false,
      // Ni store, ni page où le gérer (lot B4).
      store: null,
      manageUrl: null,
      // Aucun abonnement, donc aucun voyage rattaché (T71).
      tripTitle: null,
      tripDestination: null,
      // L'état en un mot (07/10/2026) : `none`, rien qui se renouvelle ni qui
      // s'arrête — voir `accountSubscriptionOf`.
      state: "none",
      autoRenews: false,
      renewsAt: null,
      endsAt: null,
    });
    expect(body.orders).toEqual([]);
  });

  /**
   * La feuille « Statistiques » : additionnée à la lecture depuis les relevés
   * de la rédaction, **au champ près** de `TravelStatistics` côté Swift. Ce
   * que le voyage déclare sert de plancher, ce que la rédaction relève
   * s'ajoute, et le compte des souvenirs en attente pilote le rafraîchissement
   * de l'app.
   */
  it("additionne les statistiques depuis les relevés de la rédaction", async () => {
    const account = await registerAccount(harness.app);
    const trip = await seedTrip(account.accountId, {
      destinationCity: "Rome",
      // 24 jours, en cours quel que soit le jour où le test tourne.
      startDate: dansJours(-10),
      endDate: dansJours(13),
      distanceKilometres: 87.4,
    });

    await harness.prisma.entry.createMany({
      data: [
        {
          memoId: trip.id,
          kind: "audio",
          status: "ready",
          redactionStatus: "ready",
          transcript: "Une demi-heure de train et plus personne.",
          capturedAt: dansJours(-9, 10),
          insights: {
            countries: [{ code: "IT", name: "Italie" }],
            regions: ["Latium"],
            cities: ["Rome", "Ostie"],
            peopleMet: 6,
            distanceKilometres: 30,
            transports: [{ kind: "train", count: 1 }],
            currentPlace: "Ostie",
          },
        },
        {
          memoId: trip.id,
          kind: "audio",
          status: "ready",
          redactionStatus: "pending",
          transcript: "Pas encore rédigé.",
          capturedAt: dansJours(-8, 10),
        },
      ],
    });

    // Un voyage passé compte dans le total, pas dans le voyage en cours.
    await seedTrip(account.accountId, {
      stage: "past",
      destinationCountryCode: "PT",
      destinationCity: "Lisbonne",
      distanceKilometres: 41.2,
    });

    const response = await harness.app.inject({
      method: "GET",
      url: "/v1/profile/statistics",
      headers: { authorization: account.authorization },
    });

    expect(response.statusCode).toBe(200);
    const body = response.json<{
      tripCount: number;
      overall: Record<string, number>;
      currentTrip: {
        id: string;
        currentPlace: string | null;
        dayCount: number;
        validatedDays: number;
        recordings: number;
        figures: Record<string, number>;
        transports: { kind: string; count: number | null }[];
      } | null;
      pendingDetections: number;
      updatedAt: string;
    }>();

    expect(body.tripCount).toBe(2);
    expect(body.overall).toEqual({
      countries: 2,
      regions: 1,
      cities: 3,
      encounters: 6,
      // 30 relevés à Rome (qui priment sur les 87,4 de la fiche) + 41,2 à
      // Lisbonne, arrondis sur le total.
      distanceKilometres: 71,
    });
    expect(body.currentTrip).toMatchObject({
      id: trip.id,
      currentPlace: "Ostie",
      dayCount: 24,
      validatedDays: 1,
      recordings: 2,
      figures: { countries: 1, regions: 1, cities: 2, encounters: 6, distanceKilometres: 30 },
      transports: [{ kind: "train", count: 1 }],
    });
    expect(body.pendingDetections).toBe(1);
    expect(typeof body.updatedAt).toBe("string");
  });

  it("ne montre pas les statistiques des voyages d'un autre compte", async () => {
    const owner = await registerAccount(harness.app);
    const stranger = await registerAccount(harness.app, "inconnu@memobook.app");
    await seedTrip(owner.accountId, { destinationCity: "Rome" });

    const response = await harness.app.inject({
      method: "GET",
      url: "/v1/profile/statistics",
      headers: { authorization: stranger.authorization },
    });

    const body = response.json<{ tripCount: number; currentTrip: unknown }>();
    expect(body.tripCount).toBe(0);
    expect(body.currentTrip).toBeNull();
  });

  it("distingue « effacer » de « ne pas toucher »", async () => {
    const account = await registerAccount(harness.app);

    await harness.app.inject({
      method: "PATCH",
      url: "/v1/profile",
      headers: { authorization: account.authorization },
      payload: { phoneNumber: "+33 6 12 34 56 78" },
    });

    // Champ absent : le téléphone ne bouge pas.
    const untouched = await harness.app.inject({
      method: "PATCH",
      url: "/v1/profile",
      headers: { authorization: account.authorization },
      payload: { wantsNewsletter: true },
    });
    expect(untouched.json<ProfileBody>().phoneNumber).toBe("+33 6 12 34 56 78");
    expect(untouched.json<ProfileBody>().wantsNewsletter).toBe(true);

    // `null` explicite : le téléphone est effacé.
    const cleared = await harness.app.inject({
      method: "PATCH",
      url: "/v1/profile",
      headers: { authorization: account.authorization },
      payload: { phoneNumber: null },
    });
    expect(cleared.json<ProfileBody>().phoneNumber).toBeNull();
  });

  it("retient la date de naissance comme un jour, et refuse une date qui n'existe pas", async () => {
    const account = await registerAccount(harness.app);
    const patch = (payload: Record<string, unknown>) =>
      harness.app.inject({
        method: "PATCH",
        url: "/v1/profile",
        headers: { authorization: account.authorization },
        payload,
      });

    // Un jour, relu tel quel : pas d'heure qui ferait reculer d'un jour dans
    // un autre fuseau.
    const saved = await patch({ birthDate: "1994-05-12" });
    expect(saved.statusCode).toBe(200);
    expect(saved.json<ProfileBody>().birthDate).toBe("1994-05-12");

    // Le 30 février, le futur et le format de l'écran sont refusés.
    for (const birthDate of ["1994-02-30", "2999-01-01", "12/05/1994"]) {
      expect((await patch({ birthDate })).statusCode).toBe(400);
    }
    const reread = await harness.app.inject({
      method: "GET",
      url: "/v1/profile",
      headers: { authorization: account.authorization },
    });
    expect(reread.json<ProfileBody>().birthDate).toBe("1994-05-12");

    // `null` l'efface, comme le téléphone.
    expect((await patch({ birthDate: null })).json<ProfileBody>().birthDate).toBeNull();
  });

  it("devine le genre sur le prénom, et s'efface devant ce que la personne dit", async () => {
    const account = await registerAccount(harness.app);

    // « Hugo » : le prénom du compte de test suffit à accorder au masculin,
    // sans que personne n'ait rien déclaré.
    const guessed = await harness.app.inject({
      method: "GET",
      url: "/v1/profile",
      headers: { authorization: account.authorization },
    });
    expect(guessed.json<ProfileBody>().gender).toBe("male");

    // Ce que la personne choisit l'emporte, y compris « je ne préfère pas
    // répondre » — c'est une réponse, pas une absence de réponse.
    const declared = await harness.app.inject({
      method: "PATCH",
      url: "/v1/profile",
      headers: { authorization: account.authorization },
      payload: { gender: "undisclosed" },
    });
    expect(declared.json<ProfileBody>().gender).toBe("undisclosed");

    // Et un prénom qui change ne revient pas sur ce qui a été dit.
    const renamed = await harness.app.inject({
      method: "PATCH",
      url: "/v1/profile",
      headers: { authorization: account.authorization },
      payload: { firstName: "Clara" },
    });
    expect(renamed.json<ProfileBody>().gender).toBe("undisclosed");
  });

  it("garde la photo de profil, et la sert sans session", async () => {
    const account = await registerAccount(harness.app);
    const bytes = Buffer.from("fausse-image-jpeg");
    const { payload, contentType } = multipartBody(
      {},
      { field: "file", filename: "moi.jpg", contentType: "image/jpeg", content: bytes },
    );

    const uploaded = await harness.app.inject({
      method: "POST",
      url: "/v1/profile/avatar",
      headers: { authorization: account.authorization, "content-type": contentType },
      payload,
    });
    expect(uploaded.statusCode).toBe(200);

    // L'adresse est calculée à la lecture, sur la racine de l'API, et mène à
    // la route publique.
    const url = uploaded.json<ProfileBody>().avatarUrl;
    expect(url).toMatch(/^http:\/\/localhost:3000\/v1\/avatars\/[0-9a-f-]{36}\.jpg$/);

    const read = await harness.app.inject({
      method: "GET",
      url: new URL(url!).pathname,
    });
    expect(read.statusCode).toBe(200);
    expect(read.headers["content-type"]).toContain("image/jpeg");
    expect(read.rawPayload.equals(bytes)).toBe(true);

    // Un type qui n'est pas une image est refusé avant d'être stocké.
    const pdf = multipartBody(
      {},
      { field: "file", filename: "moi.pdf", contentType: "application/pdf", content: bytes },
    );
    const refused = await harness.app.inject({
      method: "POST",
      url: "/v1/profile/avatar",
      headers: { authorization: account.authorization, "content-type": pdf.contentType },
      payload: pdf.payload,
    });
    expect(refused.statusCode).toBe(400);

    // Un nom qui n'est pas une clé d'avatar ne mène nulle part.
    const missing = await harness.app.inject({ method: "GET", url: "/v1/avatars/../etc/passwd" });
    expect([400, 404]).toContain(missing.statusCode);
  });

  it("enregistre l'adresse postale avec un pays livrable, et la relit", async () => {
    const account = await registerAccount(harness.app);

    const saved = await harness.app.inject({
      method: "PATCH",
      url: "/v1/profile",
      headers: { authorization: account.authorization },
      payload: {
        address: { street: "7 rue Simon Fryd", postalCode: "69007", city: "Lyon", country: "FR" },
      },
    });
    expect(saved.statusCode).toBe(200);
    // Le code est gardé, le nom se dérive : rien de plus n'est stocké.
    expect(saved.json<ProfileBody>().address).toEqual({
      street: "7 rue Simon Fryd",
      postalCode: "69007",
      city: "Lyon",
      country: "FR",
      countryName: "France",
    });

    // Corriger l'adresse remplace ce qu'il y avait — c'est ce que fait la
    // feuille, qui renvoie toujours les quatre champs.
    const corrected = await harness.app.inject({
      method: "PATCH",
      url: "/v1/profile",
      headers: { authorization: account.authorization },
      payload: {
        address: { street: "12 rue Neuve", postalCode: "1000", city: "Bruxelles", country: "BE" },
      },
    });
    expect(corrected.json<ProfileBody>().address).toMatchObject({
      street: "12 rue Neuve",
      city: "Bruxelles",
      country: "BE",
      countryName: "Belgique",
    });
  });

  it("ramène un nom de pays au code, et rend tel quel ce qu'il ne reconnaît pas", async () => {
    const account = await registerAccount(harness.app);

    // Une app d'avant la liste envoyait le pays en texte libre.
    const named = await harness.app.inject({
      method: "PATCH",
      url: "/v1/profile",
      headers: { authorization: account.authorization },
      payload: { address: { street: "1 rue", postalCode: "75001", city: "Paris", country: "FRANCE" } },
    });
    expect(named.json<ProfileBody>().address).toMatchObject({ country: "FR", countryName: "France" });

    // Ce qui dort en base sans correspondre à la liste n'est pas maquillé en
    // « FR » : l'écran montre ce que la personne avait écrit, et son menu
    // l'invite à choisir.
    await harness.prisma.account.update({
      where: { id: account.accountId },
      data: { addressCountry: "Monaco" },
    });
    const legacy = await harness.app.inject({
      method: "GET",
      url: "/v1/profile",
      headers: { authorization: account.authorization },
    });
    expect(legacy.json<ProfileBody>().address).toMatchObject({
      country: "Monaco",
      countryName: "Monaco",
    });
  });

  it("refuse un pays où l'imprimeur ne livre pas, avec une phrase pour l'écran", async () => {
    const account = await registerAccount(harness.app);

    const response = await harness.app.inject({
      method: "PATCH",
      url: "/v1/profile",
      headers: { authorization: account.authorization },
      payload: { address: { street: "1 rue", postalCode: "98000", city: "Monaco", country: "MC" } },
    });
    expect(response.statusCode).toBe(400);
    expect(response.json<{ message: string }>().message).toMatch(/pas encore livré/);

    // Rien n'a été écrit : l'adresse reste vide.
    const profile = await harness.app.inject({
      method: "GET",
      url: "/v1/profile",
      headers: { authorization: account.authorization },
    });
    expect(profile.json<ProfileBody>().address.street).toBe("");
  });

  it("refuse un connecteur qui n'est pas au catalogue", async () => {
    const account = await registerAccount(harness.app);

    const response = await harness.app.inject({
      method: "PUT",
      url: "/v1/profile/connectors/nimporte-quoi",
      headers: { authorization: account.authorization },
      payload: { isEnabled: true },
    });

    expect(response.statusCode).toBe(400);
  });
});

describe("le rattachement d'un appareil", () => {
  it("rattache l'appareil au compte, sans lui transférer quoi que ce soit", async () => {
    const device = await registerDevice(harness.app);
    const account = await registerAccount(harness.app);

    const link = await harness.app.inject({
      method: "POST",
      url: "/v1/profile/link-device",
      headers: { authorization: account.authorization },
      payload: { deviceToken: device.authorization.replace("Bearer ", "") },
    });

    expect(link.statusCode).toBe(200);
    expect(link.json<LinkBody>().deviceId).toBe(device.deviceId);
    expect(
      (await harness.prisma.device.findUniqueOrThrow({ where: { id: device.deviceId } }))
        .accountId,
    ).toBe(account.accountId);
  });

  it("est rejouable", async () => {
    const device = await registerDevice(harness.app);
    const account = await registerAccount(harness.app);
    const token = device.authorization.replace("Bearer ", "");

    for (const _ of [1, 2]) {
      const link = await harness.app.inject({
        method: "POST",
        url: "/v1/profile/link-device",
        headers: { authorization: account.authorization },
        payload: { deviceToken: token },
      });
      expect(link.statusCode).toBe(200);
    }
  });

  it("refuse de reprendre l'appareil de quelqu'un d'autre", async () => {
    const device = await registerDevice(harness.app);
    const first = await registerAccount(harness.app, "premier@memobook.app");
    const token = device.authorization.replace("Bearer ", "");

    await harness.app.inject({
      method: "POST",
      url: "/v1/profile/link-device",
      headers: { authorization: first.authorization },
      payload: { deviceToken: token },
    });

    // Sans ce refus, emprunter le téléphone de quelqu'un suffirait à se
    // rattacher à son installation.
    const second = await registerAccount(harness.app, "second@memobook.app");
    const stolen = await harness.app.inject({
      method: "POST",
      url: "/v1/profile/link-device",
      headers: { authorization: second.authorization },
      payload: { deviceToken: token },
    });

    expect(stolen.statusCode).toBe(409);
  });

  it("ne donne plus accès aux carnets : un token d'appareil n'ouvre rien", async () => {
    const device = await registerDevice(harness.app);

    // Un carnet a toujours un propriétaire, et un propriétaire est un compte :
    // il n'existe plus de chemin pour en créer un sans session.
    const created = await harness.app.inject({
      method: "POST",
      url: "/v1/memos",
      headers: { authorization: device.authorization },
      payload: { title: "Week-end improvisé" },
    });

    expect(created.statusCode).toBe(401);
  });
});

describe("un co-voyageur", () => {
  /** Le voyage de quelqu'un d'autre, sur lequel on est co-voyageur actif. */
  async function sharedTrip(ownerId: string, coTravellerId: string) {
    const memo = await seedTrip(ownerId);
    await harness.prisma.memoMember.create({
      data: {
        memoId: memo.id,
        accountId: coTravellerId,
        status: "active",
        acceptedAt: new Date(),
      },
    });
    return memo;
  }

  it("raconte, génère et commande comme le propriétaire", async () => {
    const owner = await registerAccount(harness.app, "proprietaire@memobook.app");
    const coTraveller = await registerAccount(harness.app, "covoyageur@memobook.app");
    const memo = await sharedTrip(owner.accountId, coTraveller.accountId);

    // Raconter.
    const told = await harness.app.inject({
      method: "POST",
      url: `/v1/memos/${memo.id}/entries`,
      headers: { authorization: coTraveller.authorization },
      payload: { kind: "text", transcript: "On est montés au Colisée à l'aube." },
    });
    expect(told.statusCode).toBe(201);

    // Générer.
    const generated = await harness.app.inject({
      method: "POST",
      url: `/v1/memos/${memo.id}/renders`,
      headers: { authorization: coTraveller.authorization },
    });
    expect([200, 202]).toContain(generated.statusCode);

    // Commander — et la commande retient que c'est lui, pas le propriétaire :
    // c'est dans son suivi à lui qu'elle se montre.
    const render = await harness.prisma.render.create({
      data: { memoId: memo.id, status: "ready", pdfUrl: "https://pdf.test/rome.pdf" },
    });
    const ordered = await harness.app.inject({
      method: "POST",
      url: `/v1/memos/${memo.id}/orders`,
      headers: { authorization: coTraveller.authorization },
      payload: {
        renderId: render.id,
        shipping: {
          name: "Clara",
          line1: "2 rue des Voyages",
          postalCode: "75011",
          city: "Paris",
          country: "FR",
        },
      },
    });

    expect(ordered.statusCode).toBe(201);
    expect(
      (
        await harness.prisma.printOrder.findFirstOrThrow({ where: { memoId: memo.id } })
      ).orderedByAccountId,
    ).toBe(coTraveller.accountId);
  });

  it("ne peut pas supprimer le voyage : c'est le seul geste du propriétaire", async () => {
    const owner = await registerAccount(harness.app, "proprietaire@memobook.app");
    const coTraveller = await registerAccount(harness.app, "covoyageur@memobook.app");
    const memo = await sharedTrip(owner.accountId, coTraveller.accountId);

    const refused = await harness.app.inject({
      method: "DELETE",
      url: `/v1/memos/${memo.id}`,
      headers: { authorization: coTraveller.authorization },
    });

    expect(refused.statusCode).toBe(404);
    expect(await harness.prisma.memo.findUnique({ where: { id: memo.id } })).not.toBeNull();
  });
  it("ne se voit même pas proposer de le supprimer (`canDelete`, T233)", async () => {
    const owner = await registerAccount(harness.app, "proprietaire@memobook.app");
    const coTraveller = await registerAccount(harness.app, "covoyageur@memobook.app");
    const memo = await sharedTrip(owner.accountId, coTraveller.accountId);

    const read = async (url: string, authorization: string) =>
      (await harness.app.inject({ method: "GET", url, headers: { authorization } })).json<
        Record<string, unknown> & { trip?: { canDelete: boolean }; trips?: { id: string; canDelete: boolean }[] }
      >();

    for (const [who, authorization, expected] of [
      ["propriétaire", owner.authorization, true],
      ["co-voyageur", coTraveller.authorization, false],
    ] as const) {
      const home = await read("/v1/home", authorization);
      expect(home.trips?.find((trip) => trip.id === memo.id)?.canDelete, `accueil, ${who}`).toBe(expected);

      const detail = await read(`/v1/trips/${memo.id}`, authorization);
      expect(detail.trip?.canDelete, `voyage, ${who}`).toBe(expected);

      const settings = await read(`/v1/trips/${memo.id}/settings`, authorization);
      expect(settings["canDelete"], `réglages, ${who}`).toBe(expected);
      // Même règle que « Supprimer la conversation ».
      expect(settings["canClearConversation"], `réglages, ${who}`).toBe(expected);

      const order = await read(`/v1/memos/${memo.id}/order-context`, authorization);
      expect(order.trip?.canDelete, `commande, ${who}`).toBe(expected);
    }
  });
});

describe("créer un voyage", () => {
  const create = (authorization: string, payload: Record<string, unknown>) =>
    harness.app.inject({ method: "POST", url: "/v1/trips", headers: { authorization }, payload });

  it("garde l'identifiant que l'app a choisi hors ligne", async () => {
    const account = await registerAccount(harness.app);
    const id = "5b0f7c1e-2a4d-4c7e-9f3a-1d2e3f4a5b6c";

    const response = await create(account.authorization, { id, title: "Lisbonne", startDate: "2026-11-02" });

    expect(response.statusCode).toBe(201);
    const body = response.json<{ trip: TripBody; accessCode: string }>();
    expect(body.trip.id).toBe(id);
    expect(body.accessCode).toMatch(/^[A-Z0-9]{6}$/);
  });

  it("se rejoue : même voyage, même code, et le dernier brouillon", async () => {
    const account = await registerAccount(harness.app);
    const id = "6c1a8d2f-3b5e-4d8f-8a4b-2e3f4a5b6c7d";

    const first = await create(account.authorization, { id, title: "Lisbonne", startDate: "2026-11-02" });
    // La réponse s'est perdue, et on a corrigé le titre avant le retour du réseau.
    const replayed = await create(account.authorization, {
      id,
      title: "Lisbonne et Porto",
      startDate: "2026-11-02",
    });

    expect(replayed.statusCode).toBe(200);
    const body = replayed.json<{ trip: TripBody; accessCode: string }>();
    expect(body.trip.title).toBe("Lisbonne et Porto");
    expect(body.accessCode).toBe(first.json<{ accessCode: string }>().accessCode);
    expect(await harness.prisma.memo.count({ where: { ownerAccountId: account.accountId } })).toBe(1);
  });

  it("refuse l'identifiant du voyage de quelqu'un d'autre, sans y toucher", async () => {
    const owner = await registerAccount(harness.app, "proprietaire@memobook.app");
    const stranger = await registerAccount(harness.app, "inconnu@memobook.app");
    const memo = await seedTrip(owner.accountId);

    const response = await create(stranger.authorization, { id: memo.id, title: "Pris", startDate: "2026-11-02" });

    expect(response.statusCode).toBe(409);
    expect(response.json<{ accessCode?: string }>().accessCode).toBeUndefined();
    const untouched = await harness.prisma.memo.findUniqueOrThrow({ where: { id: memo.id } });
    expect(untouched.title).toBe("Rome 2026");
  });

  it("tire un identifiant quand l'app n'en donne pas, et refuse un identifiant mal formé", async () => {
    const account = await registerAccount(harness.app);

    expect(
      (await create(account.authorization, { title: "Sans identifiant", startDate: "2026-11-02" })).statusCode,
    ).toBe(201);
    expect(
      (await create(account.authorization, { id: "pas-un-uuid", title: "Rome", startDate: "2026-11-02" })).statusCode,
    ).toBe(400);
  });

  it("exige une date de départ (T238), sans effacer celle d'un voyage déjà créé", async () => {
    const account = await registerAccount(harness.app);
    const id = "7d2b9e3a-4c6f-4e9a-9b5c-3f4a5b6c7d8e";

    const refused = await create(account.authorization, { id, title: "Sans date" });
    expect(refused.statusCode).toBe(400);
    expect(refused.json<{ error: string }>().error).toBe("start_date_required");
    expect(await harness.prisma.memo.count({ where: { ownerAccountId: account.accountId } })).toBe(0);

    // Créé avec sa date, puis rejoué par une ancienne file qui ne l'envoie pas.
    expect((await create(account.authorization, { id, title: "Rome", startDate: "2026-11-02" })).statusCode).toBe(201);
    const replayed = await create(account.authorization, { id, title: "Rome !" });
    expect(replayed.statusCode).toBe(200);
    const stored = await harness.prisma.memo.findUniqueOrThrow({ where: { id } });
    expect(stored.startDate?.toISOString().slice(0, 10)).toBe("2026-11-02");
    expect(stored.title).toBe("Rome !");

    // Les réglages la corrigent, ils ne l'effacent pas.
    const cleared = await harness.app.inject({
      method: "PATCH",
      url: `/v1/trips/${id}/settings`,
      headers: { authorization: account.authorization },
      payload: { startDate: null },
    });
    expect(cleared.statusCode).toBe(400);
    expect(cleared.json<{ error: string }>().error).toBe("start_date_required");

    const corrected = await harness.app.inject({
      method: "PATCH",
      url: `/v1/trips/${id}`,
      headers: { authorization: account.authorization },
      payload: { title: "Rome", startDate: null },
    });
    expect(corrected.statusCode).toBe(400);
  });
});

describe("rejoindre un voyage par son code", () => {
  const join = (authorization: string, code: string) =>
    harness.app.inject({
      method: "POST",
      url: "/v1/trips/join",
      headers: { authorization },
      payload: { code },
    });

  it("fait entrer qui a le code, et le voyage apparaît sur son accueil", async () => {
    const owner = await registerAccount(harness.app, "proprietaire@memobook.app");
    const guest = await registerAccount(harness.app, "covoyageur@memobook.app");
    const memo = await seedTrip(owner.accountId);

    // Collé d'un message : en minuscules, avec un tiret et des espaces.
    const pasted = ` ${memo.accessCode.slice(0, 3).toLowerCase()}-${memo.accessCode.slice(3).toLowerCase()} `;
    const joined = await join(guest.authorization, pasted);
    expect(joined.statusCode).toBe(200);
    const body = joined.json<{ trip: TripBody; accessCode: string }>();
    expect(body.trip.id).toBe(memo.id);
    expect(body.accessCode).toBe(memo.accessCode);

    const home = await harness.app.inject({
      method: "GET",
      url: "/v1/home",
      headers: { authorization: guest.authorization },
    });
    expect(home.json<HomeBody>().trips.map((trip) => trip.id)).toContain(memo.id);

    // Rejouable : la même ligne, pas une seconde.
    expect((await join(guest.authorization, memo.accessCode)).statusCode).toBe(200);
    expect(await harness.prisma.memoMember.count({ where: { memoId: memo.id } })).toBe(1);
  });

  it("répond 404 trip_not_found à un code qui ne mène nulle part", async () => {
    const guest = await registerAccount(harness.app, "covoyageur@memobook.app");

    for (const code of ["ZZZZZZ", "--"]) {
      const response = await join(guest.authorization, code);
      expect(response.statusCode).toBe(404);
      expect(response.json<{ error: string }>().error).toBe("trip_not_found");
    }
  });

  it("laisse le propriétaire retrouver son voyage sans lui ouvrir de ligne", async () => {
    const owner = await registerAccount(harness.app, "proprietaire@memobook.app");
    const memo = await seedTrip(owner.accountId);

    expect((await join(owner.authorization, memo.accessCode)).statusCode).toBe(200);
    expect(await harness.prisma.memoMember.count({ where: { memoId: memo.id } })).toBe(0);
  });

  it("referme sur le compte l'invitation qui attendait son adresse", async () => {
    const owner = await registerAccount(harness.app, "proprietaire@memobook.app");
    const memo = await seedTrip(owner.accountId);
    await harness.prisma.memoMember.create({
      data: { memoId: memo.id, invitedEmail: "clara@memobook.app", status: "invited" },
    });
    const guest = await registerAccount(harness.app, "clara@memobook.app");

    expect((await join(guest.authorization, memo.accessCode)).statusCode).toBe(200);
    const rows = await harness.prisma.memoMember.findMany({ where: { memoId: memo.id } });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ accountId: guest.accountId, status: "active" });
  });

  it("ne rouvre pas la porte à quelqu'un que le propriétaire a retiré", async () => {
    const owner = await registerAccount(harness.app, "proprietaire@memobook.app");
    const guest = await registerAccount(harness.app, "covoyageur@memobook.app");
    const memo = await seedTrip(owner.accountId);
    await harness.prisma.memoMember.create({
      data: { memoId: memo.id, accountId: guest.accountId, status: "removed" },
    });

    const refused = await join(guest.authorization, memo.accessCode);
    expect(refused.statusCode).toBe(403);
    const row = await harness.prisma.memoMember.findFirstOrThrow({ where: { memoId: memo.id } });
    expect(row.status).toBe("removed");
  });
});

describe("les réglages d'un voyage", () => {
  it("rend les alertes, le code d'accès et le propriétaire en tête de liste", async () => {
    const owner = await registerAccount(harness.app, "reglages@memobook.app");
    const memo = await seedTrip(owner.accountId);
    await harness.prisma.memoMember.create({
      data: {
        memoId: memo.id,
        invitedEmail: "tom@memobook.app",
        displayName: "Tom John",
        status: "invited",
      },
    });

    const response = await harness.app.inject({
      method: "GET",
      url: `/v1/trips/${memo.id}/settings`,
      headers: { authorization: owner.authorization },
    });

    expect(response.statusCode).toBe(200);
    const body = response.json<TripSettingsBody>();

    // Les quatre alertes arrivent **toujours**, et toutes vraies par défaut :
    // un champ non optionnel absent ferait échouer tout l'écran côté app, pas
    // seulement la feuille.
    expect(body.notifications).toEqual({
      writingReminder: true,
      newStory: true,
      weeklyDigest: true,
      tripEndReminder: true,
    });

    expect(body.accessCode).toBe(memo.accessCode);

    // Le propriétaire ouvre la liste, l'invité suit. Et l'invitation en attente
    // se voit : c'est à elle que s'adresse « Renvoyer ».
    expect(body.companions).toHaveLength(2);
    expect(body.companions[0]).toMatchObject({ isOwner: true, isPending: false });
    expect(body.companions[1]).toMatchObject({
      name: "Tom John",
      isOwner: false,
      isPending: true,
    });
  });

  it("enregistre les alertes et les personnalisations par la même route", async () => {
    const owner = await registerAccount(harness.app, "perso@memobook.app");
    const memo = await seedTrip(owner.accountId);

    const alerts = await harness.app.inject({
      method: "PATCH",
      url: `/v1/trips/${memo.id}/settings`,
      headers: { authorization: owner.authorization },
      payload: {
        notifications: {
          writingReminder: false,
          newStory: true,
          weeklyDigest: false,
          tripEndReminder: true,
        },
      },
    });
    expect(alerts.statusCode).toBe(200);
    expect(alerts.json<TripSettingsBody>().notifications).toEqual({
      writingReminder: false,
      newStory: true,
      weeklyDigest: false,
      tripEndReminder: true,
    });
    // Les contours des photos sont allumés sur un carnet neuf (21/12/2026), comme
    // ils l'ont toujours été, et la ligne « Style du carnet » ne les dit pas.
    expect(alerts.json<TripSettingsBody>().customisation.photoFramesEnabled).toBe(true);
    expect(alerts.json<TripSettingsBody>().styleSummary).toBe("Pointillés, cadres, anecdotes, etc.");

    const style = await harness.app.inject({
      method: "PATCH",
      url: `/v1/trips/${memo.id}/settings`,
      headers: { authorization: owner.authorization },
      payload: { photoTextRatio: 75, decorationQuota: 0, fontDisplay: "Montserrat", photoFramesEnabled: false },
    });
    expect(style.statusCode).toBe(200);
    expect(style.json<TripSettingsBody>().customisation).toMatchObject({
      photoTextRatio: 75,
      photoFramesEnabled: false,
      decorationQuota: 0,
      fontDisplay: "Montserrat",
    });
    // Retirés, ils ne changent pas la ligne non plus : elle dit ce qui s'ajoute.
    expect(style.json<TripSettingsBody>().styleSummary).toBe("Pointillés, cadres, anecdotes, etc.");

    // Les trois autres typographies s'écrivent de la même façon, chacune dans
    // sa colonne — et « des titres » n'a pas touché `fontTitle`.
    const fonts = await harness.app.inject({
      method: "PATCH",
      url: `/v1/trips/${memo.id}/settings`,
      headers: { authorization: owner.authorization },
      payload: { fontTitle: "Alegreya", fontHand: "Montserrat", fontFacts: "Alegreya" },
    });
    expect(fonts.statusCode).toBe(200);
    expect(fonts.json<TripSettingsBody>().customisation).toMatchObject({
      fontDisplay: "Montserrat",
      fontTitle: "Alegreya",
      fontHand: "Montserrat",
      fontFacts: "Alegreya",
    });

    // Et un réglage envoyé seul ne touche pas les autres : c'est toute la
    // raison d'un `PATCH` à un champ.
    expect(style.json<TripSettingsBody>().notifications.writingReminder).toBe(false);
  });

  it("refuse un réglage hors des bornes du gabarit", async () => {
    const owner = await registerAccount(harness.app, "bornes@memobook.app");
    const memo = await seedTrip(owner.accountId);

    const response = await harness.app.inject({
      method: "PATCH",
      url: `/v1/trips/${memo.id}/settings`,
      headers: { authorization: owner.authorization },
      payload: { decorationQuota: 9 },
    });

    expect(response.statusCode).toBe(400);
  });

  it("retire un co-voyageur sans effacer ses souvenirs, et renvoie une invitation", async () => {
    const owner = await registerAccount(harness.app, "hote@memobook.app");
    const memo = await seedTrip(owner.accountId);
    const member = await harness.prisma.memoMember.create({
      data: {
        memoId: memo.id,
        invitedEmail: "parti@memobook.app",
        displayName: "Ana",
        status: "invited",
      },
    });

    const resent = await harness.app.inject({
      method: "POST",
      url: `/v1/trips/${memo.id}/members/${member.id}/invitation`,
      headers: { authorization: owner.authorization },
    });
    expect(resent.statusCode).toBe(204);

    const removed = await harness.app.inject({
      method: "DELETE",
      url: `/v1/trips/${memo.id}/members/${member.id}`,
      headers: { authorization: owner.authorization },
    });
    expect(removed.statusCode).toBe(200);
    // La réponse est le voyage relu : plus que le propriétaire dans la liste.
    expect(removed.json<TripSettingsBody>().companions).toHaveLength(1);

    // La ligne existe encore, marquée retirée : la contrainte d'unicité sur
    // l'adresse doit continuer d'empêcher qu'on réinvite deux fois la même.
    const kept = await harness.prisma.memoMember.findUnique({ where: { id: member.id } });
    expect(kept?.status).toBe("removed");

    // Et renvoyer une invitation déjà retirée n'a plus de sens.
    const again = await harness.app.inject({
      method: "POST",
      url: `/v1/trips/${memo.id}/members/${member.id}/invitation`,
      headers: { authorization: owner.authorization },
    });
    expect(again.statusCode).toBe(404);
  });
});

describe("la fin du voyage ne touche pas à l'abonnement", () => {
  /** Un abonnement en cours sur ce compte. */
  async function subscribe(accountId: string) {
    return harness.prisma.subscription.create({
      data: { accountId, provider: "stripe", status: "active", priceCents: 499 },
    });
  }

  it("garde l'abonnement quand la dernière date de fin passe : l'illimité court jusqu'à la résiliation", async () => {
    // L'arrêt automatique est parti avec l'abonnement hebdomadaire (Hugo,
    // 03/10/2026). Ce qui en reste, c'est le rappel de le couper.
    const account = await registerAccount(harness.app, "retour@memobook.app");
    await subscribe(account.accountId);
    const memo = await seedTrip(account.accountId, {
      endDate: new Date(Date.now() + 30 * 86_400_000),
    });

    const closed = await harness.app.inject({
      method: "PATCH",
      url: `/v1/trips/${memo.id}/settings`,
      headers: { authorization: account.authorization },
      payload: { endDate: new Date(Date.now() - 86_400_000).toISOString() },
    });
    expect(closed.statusCode).toBe(200);
    expect(await activeCount(account.accountId)).toBe(1);

    const profile = await harness.app.inject({
      method: "GET",
      url: "/v1/profile",
      headers: { authorization: account.authorization },
    });
    expect(profile.json<ProfileBody>().subscription).toMatchObject({
      isActive: true,
      isUnlimited: true,
      hasEndedBefore: false,
    });
  });

  async function activeCount(accountId: string) {
    return harness.prisma.subscription.count({
      where: { accountId, status: { in: ["active", "trialing"] } },
    });
  }
});

describe("la résiliation depuis le profil", () => {
  async function subscribe(accountId: string, renewsAt: Date | null = null) {
    return harness.prisma.subscription.create({
      data: { accountId, provider: "stripe", status: "active", priceCents: 299, renewsAt },
    });
  }

  it("ferme l'abonnement, garde la semaine payée, et survit au rechargement", async () => {
    const account = await registerAccount(harness.app, "resilie@memobook.app");
    const paidThrough = new Date(Date.now() + 5 * 86_400_000);
    await subscribe(account.accountId, paidThrough);

    const cancelled = await harness.app.inject({
      method: "POST",
      url: "/v1/profile/subscription/cancel",
      headers: { authorization: account.authorization },
      payload: { reason: "tooExpensive" },
    });
    expect(cancelled.statusCode).toBe(200);

    // La réponse porte déjà le profil relu : l'app n'a rien à redemander.
    expect(cancelled.json<ProfileBody>().subscription).toMatchObject({
      isActive: false,
      hasEndedBefore: true,
    });

    // **Et ça tient.** C'est tout l'objet du correctif : la résiliation ne
    // vivait que dans l'app, et le chargement suivant la rendait abonnée.
    const reloaded = await harness.app.inject({
      method: "GET",
      url: "/v1/profile",
      headers: { authorization: account.authorization },
    });
    expect(reloaded.json<ProfileBody>().subscription.isActive).toBe(false);

    // La période déjà réglée n'est pas rendue — c'est elle qui laisse raconter
    // sans limite jusqu'à son terme, côté app comme côté crédit du jour.
    const row = await harness.prisma.subscription.findFirstOrThrow({
      where: { accountId: account.accountId },
    });
    expect(row.status).toBe("cancelled");
    expect(row.cancelledAt).not.toBeNull();
    expect(row.renewsAt?.toISOString()).toBe(paidThrough.toISOString());
    expect(row.cancellationReason).toBe("tooExpensive");
  });

  it("laisse raconter sans limite jusqu'au bout de la période réglée", async () => {
    const account = await registerAccount(harness.app, "sursis@memobook.app");
    await subscribe(account.accountId, new Date(Date.now() + 3 * 86_400_000));

    const cancelled = await harness.app.inject({
      method: "POST",
      url: "/v1/profile/subscription/cancel",
      headers: { authorization: account.authorization },
      payload: { reason: "unused" },
    });

    expect(cancelled.json<ProfileBody>().subscription).toMatchObject({ isActive: false, isUnlimited: true });
    expect(await hasUnlimitedAccess(harness.prisma, account.accountId)).toBe(true);
  });

  it("se résilie deux fois sans se plaindre", async () => {
    const account = await registerAccount(harness.app, "deuxfois@memobook.app");
    await subscribe(account.accountId);

    for (const _ of [0, 1]) {
      const response = await harness.app.inject({
        method: "POST",
        url: "/v1/profile/subscription/cancel",
        headers: { authorization: account.authorization },
        payload: {},
      });
      expect(response.statusCode).toBe(200);
    }

    expect(
      await harness.prisma.subscription.count({
        where: { accountId: account.accountId, status: "cancelled" },
      }),
    ).toBe(1);
  });
});

describe("la suppression d'un compte", () => {
  it("emporte ses carnets, ses souvenirs, ses médias et ses commandes", async () => {
    const account = await registerAccount(harness.app);
    const memo = await seedTrip(account.accountId);

    const media = await harness.prisma.mediaAsset.create({
      data: { storageKey: "audio/souvenir.m4a", mimeType: "audio/mp4", bytes: 12 },
    });
    await harness.prisma.entry.create({
      data: { memoId: memo.id, kind: "audio", status: "ready", mediaId: media.id },
    });

    const render = await harness.prisma.render.create({
      data: { memoId: memo.id, status: "ready", pdfUrl: "https://pdf.test/carnet.pdf" },
    });
    // La commande est le cas piégeux : sa clé vers le rendu est en RESTRICT, et
    // la cascade seule échouerait.
    await harness.prisma.printOrder.create({
      data: {
        memoId: memo.id,
        renderId: render.id,
        shippingName: "Hugo",
        shippingLine1: "1 rue du Carnet",
        shippingPostalCode: "75011",
        shippingCity: "Paris",
        shippingCountry: "FR",
      },
    });

    const response = await harness.app.inject({
      method: "DELETE",
      url: "/v1/accounts/me",
      headers: { authorization: account.authorization },
    });

    expect(response.statusCode).toBe(204);

    expect(await harness.prisma.account.count()).toBe(0);
    expect(await harness.prisma.memo.count()).toBe(0);
    expect(await harness.prisma.entry.count()).toBe(0);
    expect(await harness.prisma.render.count()).toBe(0);
    expect(await harness.prisma.printOrder.count()).toBe(0);
    expect(await harness.prisma.session.count()).toBe(0);
    // Rien ne référence `media_assets` : sans passe dédiée, la ligne resterait.
    expect(await harness.prisma.mediaAsset.count()).toBe(0);
  });

  it("passe le voyage partagé au co-voyageur au lieu de l'effacer", async () => {
    const owner = await registerAccount(harness.app, "proprietaire@memobook.app");
    const coTraveller = await registerAccount(harness.app, "covoyageur@memobook.app");

    const shared = await seedTrip(owner.accountId);
    await harness.prisma.memoMember.create({
      data: {
        memoId: shared.id,
        accountId: coTraveller.accountId,
        status: "active",
        acceptedAt: new Date(),
      },
    });
    // Un souvenir raconté par celui qui s'en va : il appartient au récit, pas à
    // son auteur, et il reste.
    await harness.prisma.entry.create({
      data: { memoId: shared.id, kind: "text", status: "ready", transcript: "Le Colisée." },
    });
    const own = await seedTrip(coTraveller.accountId, { title: "Son voyage à elle" });

    await harness.app.inject({
      method: "DELETE",
      url: "/v1/accounts/me",
      headers: { authorization: owner.authorization },
    });

    const after = await harness.prisma.memo.findUnique({ where: { id: shared.id } });
    expect(after?.ownerAccountId).toBe(coTraveller.accountId);
    // Le nouveau propriétaire n'est plus un co-voyageur : il ne peut pas être
    // le compagnon de lui-même.
    expect(await harness.prisma.memoMember.count({ where: { memoId: shared.id } })).toBe(0);
    expect(await harness.prisma.entry.count({ where: { memoId: shared.id } })).toBe(1);
    expect(await harness.prisma.memo.findUnique({ where: { id: own.id } })).not.toBeNull();

    // Et l'écran le montre toujours, désormais comme le sien.
    const home = await harness.app.inject({
      method: "GET",
      url: "/v1/home",
      headers: { authorization: coTraveller.authorization },
    });
    expect(home.json<HomeBody>().trips).toHaveLength(2);
  });

  it("efface le voyage dont personne d'autre ne fait partie", async () => {
    const owner = await registerAccount(harness.app, "seul@memobook.app");
    const invited = await registerAccount(harness.app, "convie@memobook.app");

    await seedTrip(owner.accountId, { title: "Voyage en solitaire" });
    // Une invitation encore en attente ne désigne personne qui puisse hériter.
    const pending = await seedTrip(owner.accountId, { title: "Invitation en attente" });
    await harness.prisma.memoMember.create({
      data: { memoId: pending.id, invitedEmail: "quelquun@memobook.app", status: "invited" },
    });
    // Et un co-voyageur qu'on a sorti n'hérite pas non plus.
    const removed = await seedTrip(owner.accountId, { title: "Co-voyageur sorti" });
    await harness.prisma.memoMember.create({
      data: { memoId: removed.id, accountId: invited.accountId, status: "removed" },
    });

    await harness.app.inject({
      method: "DELETE",
      url: "/v1/accounts/me",
      headers: { authorization: owner.authorization },
    });

    expect(await harness.prisma.memo.count()).toBe(0);
  });

  it("ferme la session : le token ne vaut plus rien", async () => {
    const account = await registerAccount(harness.app);

    await harness.app.inject({
      method: "DELETE",
      url: "/v1/accounts/me",
      headers: { authorization: account.authorization },
    });

    const after = await harness.app.inject({
      method: "GET",
      url: "/v1/home",
      headers: { authorization: account.authorization },
    });

    expect(after.statusCode).toBe(401);
  });
});
describe("l'écran de bienvenue", () => {
  it("sert les mises en avant sans exiger de compte", async () => {
    await harness.prisma.showcase.createMany({
      data: [
        { title: "Islande", showOnWelcomeScreen: true, position: 1 },
        { title: "Jeanne", showOnWelcomeScreen: true, position: 0 },
        { title: "Invisible", showOnWelcomeScreen: false, position: 2 },
      ],
    });

    const response = await harness.app.inject({
      method: "GET",
      url: "/v1/showcases/welcome",
    });

    expect(response.statusCode).toBe(200);
    const titles = response.json<WelcomeBody>().showcases.map((showcase) => showcase.title);
    // Rangées par `position`, et seules celles dont le drapeau est levé.
    expect(titles).toEqual(["Jeanne", "Islande"]);
  });

  it("ignore une mise en avant dont la fenêtre est passée", async () => {
    await harness.prisma.showcase.create({
      data: {
        title: "Campagne finie",
        showOnWelcomeScreen: true,
        endsAt: new Date(Date.now() - 86_400_000),
      },
    });

    const response = await harness.app.inject({
      method: "GET",
      url: "/v1/showcases/welcome",
    });
    expect(response.json<WelcomeBody>().showcases).toEqual([]);
  });
});

describe("la galerie de la communauté", () => {
  async function seedCategory(slug: string, overrides = {}) {
    return harness.prisma.galleryCategory.create({
      data: { slug, name: slug, iconKey: "globe", ...overrides },
    });
  }

  it("ne montre que les carnets cochés « galerie », d'où qu'ils viennent", async () => {
    const reader = await registerAccount(harness.app, "lecteur@memobook.app");
    const other = await registerAccount(harness.app, "autre@memobook.app");

    await seedTrip(other.accountId, { title: "Public", isPublicGallery: true });
    await seedTrip(other.accountId, { title: "Privé" });

    const response = await harness.app.inject({
      method: "GET",
      url: "/v1/gallery",
      headers: { authorization: reader.authorization },
    });

    expect(response.statusCode).toBe(200);
    const body = response.json<GalleryBody>();

    // Le voyage de quelqu'un d'autre est visible **parce qu'il est public**,
    // et celui qui ne l'est pas reste invisible même dans la galerie.
    expect(body.trips.map((trip) => trip.title)).toEqual(["Public"]);
  });

  it("range les pays du carnet et de ses étapes, sans doublon", async () => {
    const account = await registerAccount(harness.app);
    const memo = await seedTrip(account.accountId, {
      title: "Tour du monde",
      isPublicGallery: true,
      gallerySummary: "2 mois de TDM",
    });

    await harness.prisma.memoStep.createMany({
      data: [
        { memoId: memo.id, number: 1, destinationName: "Italie", destinationCountryCode: "IT" },
        { memoId: memo.id, number: 2, destinationName: "Grèce", destinationCountryCode: "GR" },
      ],
    });

    const response = await harness.app.inject({
      method: "GET",
      url: "/v1/gallery",
      headers: { authorization: account.authorization },
    });

    const trip = response.json<GalleryBody>().trips[0];
    if (!trip) throw new Error("la galerie n'a rendu aucun carnet");

    expect(trip.subtitle).toBe("2 mois de TDM");
    // L'Italie est celle du carnet **et** celle de la première étape : elle ne
    // compte qu'une fois. C'est ce décompte qui décide du drapeau ou du globe.
    expect(trip.destinations).toEqual([
      { name: "Italie", countryCode: "IT" },
      { name: "Grèce", countryCode: "GR" },
    ]);
  });

  it("sert les catégories actives dans l'ordre, et les rattachements", async () => {
    const account = await registerAccount(harness.app);
    const monde = await seedCategory("tour-du-monde", { position: 0 });
    const rando = await seedCategory("randonnee", { position: 1 });
    await seedCategory("retiree", { position: 2, isActive: false });

    const memo = await seedTrip(account.accountId, { isPublicGallery: true });
    await harness.prisma.memoGalleryCategory.createMany({
      data: [
        { memoId: memo.id, categoryId: monde.id },
        { memoId: memo.id, categoryId: rando.id },
      ],
    });

    const response = await harness.app.inject({
      method: "GET",
      url: "/v1/gallery",
      headers: { authorization: account.authorization },
    });

    const body = response.json<GalleryBody>();
    expect(body.categories.map((category) => category.slug)).toEqual([
      "tour-du-monde",
      "randonnee",
    ]);
    // Un carnet peut tenir dans deux catégories : il apparaît sous chacune.
    expect(body.trips[0]?.categoryIds.sort()).toEqual([monde.id, rando.id].sort());
  });

  it("déduit la phrase d'un carnet que personne n'a résumé", async () => {
    const account = await registerAccount(harness.app);
    const memo = await seedTrip(account.accountId, {
      isPublicGallery: true,
      // Ce qu'a un carnet réellement partagé : les chiffres que
      // `refreshTripFacts` écrit, et **aucun** `gallerySummary`.
      gallerySummary: null,
      dayCount: 12,
      distanceKilometres: 1437.4,
    });
    await harness.prisma.memoStep.createMany({
      data: [
        { memoId: memo.id, number: 1, destinationName: "Suisse", destinationCountryCode: "CH" },
        { memoId: memo.id, number: 2, destinationName: "Autriche", destinationCountryCode: "AT" },
      ],
    });

    const response = await harness.app.inject({
      method: "GET",
      url: "/v1/gallery",
      headers: { authorization: account.authorization },
    });

    // Trois pays — l'Italie du carnet plus les deux étapes —, douze jours et les
    // kilomètres relevés. Avant T236, la carte n'avait que son titre.
    expect(response.json<GalleryBody>().trips[0]?.subtitle).toBe(
      `12 jours · 3 pays · ${(1437).toLocaleString("fr-FR")} km`,
    );
  });

  it("laisse la phrase écrite passer devant la phrase déduite", async () => {
    const account = await registerAccount(harness.app);
    await seedTrip(account.accountId, {
      isPublicGallery: true,
      gallerySummary: "12 jours de refuge en refuge",
      dayCount: 12,
    });

    const response = await harness.app.inject({
      method: "GET",
      url: "/v1/gallery",
      headers: { authorization: account.authorization },
    });

    // Une phrase écrite par quelqu'un qui connaissait le voyage vaut mieux que
    // trois chiffres : la déduction ne l'écrase jamais.
    expect(response.json<GalleryBody>().trips[0]?.subtitle).toBe("12 jours de refuge en refuge");
  });

  it("range un carnet sous la catégorie que ses faits prouvent", async () => {
    const account = await registerAccount(harness.app);
    const velo = await seedCategory("velo", { position: 0 });
    await seedCategory("montagne", { position: 1 });

    const memo = await seedTrip(account.accountId, { isPublicGallery: true, dayCount: 9 });
    await harness.prisma.memoStep.createMany({
      data: [
        { memoId: memo.id, number: 1, destinationName: "Nantes", transport: "bike" },
        { memoId: memo.id, number: 2, destinationName: "Saint-Malo", transport: "bike" },
      ],
    });

    const response = await harness.app.inject({
      method: "GET",
      url: "/v1/gallery",
      headers: { authorization: account.authorization },
    });

    // Deux étapes à vélo : la pastille « Vélo » le retient, sans qu'aucune ligne
    // de `memo_gallery_categories` ait été écrite. « Montagne » ne se devine pas
    // et ne le réclame donc pas.
    expect(response.json<GalleryBody>().trips[0]?.categoryIds).toEqual([velo.id]);
  });

  it("ajoute les rangs déduits à ceux qu'on a choisis, sans doublon", async () => {
    const account = await registerAccount(harness.app);
    const rando = await seedCategory("randonnee", { position: 0 });
    const monde = await seedCategory("tour-du-monde", { position: 1 });

    const memo = await seedTrip(account.accountId, { isPublicGallery: true, dayCount: 120 });
    // « Randonnée » est écrit en base **et** prouvé par les étapes : il ne doit
    // pas compter deux fois.
    await harness.prisma.memoGalleryCategory.create({
      data: { memoId: memo.id, categoryId: rando.id },
    });
    await harness.prisma.memoStep.createMany({
      data: [
        { memoId: memo.id, number: 1, destinationName: "Chili", destinationCountryCode: "CL", transport: "walk" },
        { memoId: memo.id, number: 2, destinationName: "Pérou", destinationCountryCode: "PE", transport: "walk" },
      ],
    });

    const response = await harness.app.inject({
      method: "GET",
      url: "/v1/gallery",
      headers: { authorization: account.authorization },
    });

    // Trois pays sur cent vingt jours : un tour du monde, et à pied — les deux.
    expect(response.json<GalleryBody>().trips[0]?.categoryIds).toEqual([rando.id, monde.id]);
  });

  it("replie la couverture sur une photo d'étape, mais jamais sur notre seau", async () => {
    const account = await registerAccount(harness.app);
    const sansAtelier = await seedTrip(account.accountId, {
      title: "Sans atelier",
      isPublicGallery: true,
      coverPhotoUrl: null,
    });
    await harness.prisma.memoStep.create({
      data: {
        memoId: sansAtelier.id,
        number: 1,
        destinationName: "Islande",
        photoUrl: "https://cdn.test/islande.jpg",
      },
    });

    const prive = await seedTrip(account.accountId, {
      title: "Photo non publiée",
      isPublicGallery: true,
      coverPhotoUrl: null,
    });
    await harness.prisma.memoStep.create({
      data: {
        memoId: prive.id,
        number: 1,
        destinationName: "Pérou",
        // Une adresse servie par notre API, pas par le CDN : la galerie se
        // regarde sans compte, et le seau est privé (T43).
        photoUrl: "http://localhost:3000/v1/trip-photos/abc.jpg",
      },
    });

    const response = await harness.app.inject({
      method: "GET",
      url: "/v1/gallery",
      headers: { authorization: account.authorization },
    });

    const covers = new Map(
      response.json<GalleryBody>().trips.map((trip) => [trip.title, trip.coverPhotoUrl]),
    );
    expect(covers.get("Sans atelier")).toBe("https://cdn.test/islande.jpg");
    expect(covers.get("Photo non publiée")).toBeNull();
  });

  it("propose de reprendre le voyage en cours, sinon le prochain, sinon rien", async () => {
    const account = await registerAccount(harness.app);

    const ask = async () =>
      (
        await harness.app.inject({
          method: "GET",
          url: "/v1/gallery",
          headers: { authorization: account.authorization },
        })
      ).json<GalleryBody>().resumableTripId;

    // Aucun voyage : le bouton dira « Créer mon voyage ».
    expect(await ask()).toBeNull();

    const islande = await seedTrip(account.accountId, {
      title: "Islande",
      stage: "upcoming",
      startDate: dansJours(30),
    });
    expect(await ask()).toBe(islande.id);

    // Un voyage en cours passe devant un voyage prévu, quelles que soient les
    // dates : c'est celui-là qu'on est en train de raconter.
    const rome = await seedTrip(account.accountId, { title: "Rome", stage: "ongoing" });
    expect(await ask()).toBe(rome.id);
  });

  it("exige une session", async () => {
    const response = await harness.app.inject({ method: "GET", url: "/v1/gallery" });
    expect(response.statusCode).toBe(401);
  });
});

describe("le nombre de pages cible", () => {
  async function patchTarget(memoId: string, authorization: string, targetPageCount: number) {
    return harness.app.inject({
      method: "PATCH",
      url: `/v1/trips/${memoId}/settings`,
      headers: { authorization },
      payload: { targetPageCount },
    });
  }

  async function writeStory(memoId: string) {
    await harness.prisma.entry.create({
      data: {
        memoId,
        kind: "text",
        status: "ready",
        transcript: "On a marché jusqu'au Colisée, il faisait une chaleur folle.",
        redactedText: "Le Colisée sous le soleil de midi.",
        redactionStatus: "ready",
      },
    });
  }

  it("se change librement tant qu'aucune étape n'est écrite", async () => {
    const owner = await registerAccount(harness.app, "cible-libre@memobook.app");
    const memo = await seedTrip(owner.accountId);

    for (const pages of [40, 80, 60]) {
      expect((await patchTarget(memo.id, owner.authorization, pages)).statusCode).toBe(200);
    }
    const body = (await patchTarget(memo.id, owner.authorization, 80)).json<Record<string, unknown>>();
    expect(body["pageTarget"]).toMatchObject({
      changesLeft: 2,
      changeLimit: 2,
      changesCount: false,
      rewriteAvailable: false,
    });
    // Ce que le carnet peut atteindre, pour chacun des cinq ratios (18/10/2026).
    const reachable = (body["pageTarget"] as { reachableByRatio?: Record<string, { min: number; max: number }> })
      .reachableByRatio;
    if (reachable) {
      expect(Object.keys(reachable).sort()).toEqual(["0", "100", "25", "50", "75"]);
      expect(reachable["75"]!.max).toBeGreaterThanOrEqual(reachable["25"]!.max);
    }
  });

  it("ne se change que deux fois une fois le récit commencé, et la réécriture se prend une fois par changement", async () => {
    const owner = await registerAccount(harness.app, "cible-comptee@memobook.app");
    const memo = await seedTrip(owner.accountId);
    await writeStory(memo.id);

    const first = await patchTarget(memo.id, owner.authorization, 80);
    expect(first.json<Record<string, unknown>>()["pageTarget"]).toMatchObject({
      changesLeft: 1,
      changesCount: true,
      rewriteAvailable: true,
    });

    // Le même nombre renvoyé n'est pas un changement.
    const replay = await patchTarget(memo.id, owner.authorization, 80);
    expect(replay.json<Record<string, unknown>>()["pageTarget"]).toMatchObject({ changesLeft: 1 });

    const rewrite = await harness.app.inject({
      method: "POST",
      url: `/v1/trips/${memo.id}/page-target/rewrite`,
      headers: { authorization: owner.authorization },
    });
    expect(rewrite.statusCode).toBe(202);
    expect(rewrite.json<Record<string, unknown>>()["pageTarget"]).toMatchObject({ rewriteAvailable: false });

    const again = await harness.app.inject({
      method: "POST",
      url: `/v1/trips/${memo.id}/page-target/rewrite`,
      headers: { authorization: owner.authorization },
    });
    expect(again.statusCode).toBe(409);
    expect(again.json<{ error: string }>().error).toBe("page_target_rewrite_unavailable");

    expect((await patchTarget(memo.id, owner.authorization, 40)).statusCode).toBe(200);
    const refused = await patchTarget(memo.id, owner.authorization, 60);
    expect(refused.statusCode).toBe(409);
    expect(refused.json<{ error: string; pageTargetChangesLeft: number }>()).toMatchObject({
      error: "page_target_limit_reached",
      pageTargetChangesLeft: 0,
    });
    const memoAfter = await harness.prisma.memo.findUniqueOrThrow({ where: { id: memo.id } });
    expect(memoAfter.targetPageCount).toBe(40);
  });
});
