import type { Env } from "../env.js";
import { countryContains } from "./mapSvg.js";
import { createPublicAssetStore, type PublicAssetStore } from "./storage.js";

/**
 * **Ce qu'il y a à voir là où l'on est** (T333-B), pour qu'une relance puisse
 * demander « tu as vu ça ? » sans rien inventer.
 *
 * La source est Wikivoyage en français, un guide libre : sa section « Voir »
 * range chaque chose dans une fiche `{{voir | nom=… | latitude=…}}`. Le nom
 * est repris **tel quel**, aucun modèle ne passe dessus : une notification qui
 * invente un monument coûte plus cher qu'une notification plate.
 *
 * Dans le doute, rien :
 *
 * - pas de page à ce nom, page d'homonymie, pays qui ne correspond pas ;
 * - une fiche sans position, ou à plus de dix kilomètres : la page de
 *   Yogyakarta cite Borobudur, à quarante ;
 * - un lieu de mémoire : « tu as vu l'hypocentre ? » ne se demande pas ;
 * - une gare ou un aéroport : il y est passé, ce n'est pas un souvenir.
 *
 * **Jamais bloquant**, comme `osmCity.ts` : Wikivoyage en panne, et la relance
 * part avec son texte habituel.
 */

export interface Sight {
  name: string;
  latitude: number;
  longitude: number;
}

interface Point {
  latitude: number;
  longitude: number;
}

/** Ce qui se garde d'une page : le pays se vérifie à la lecture, pas avant. */
interface CachedGuide {
  readAt: string;
  centre: Point | null;
  sights: Sight[];
}

/** À incrémenter si `sightsOf` change ce qu'elle garde. */
const CACHE_PREFIX = "wikivoyage/v1";
/** Un guide bouge lentement : deux lectures par an suffisent. */
const CACHE_DAYS = 180;
/** La passe d'envoi n'attend pas un guide. */
const TIMEOUT_MS = 8_000;
const MAX_KILOMETRES = 10;
const MAX_NAME = 60;

const API = "https://fr.wikivoyage.org/w/api.php";

/** Cherché dans le nom, l'autre nom et la description : on écarte trop plutôt que pas assez. */
const PLACE_OF_MEMORY =
  /m[ée]moria|comm[ée]morati|en m[ée]moire|dans la m[ée]moire|hypocentre|atomique|bombe|bombardement|g[ée]nocide|holocauste|shoah|martyr|massacre|victime|cimeti[èe]re|ossuaire|cr[ée]matoire|d[ée]port|esclav|tortur|ex[ée]cut[ée]|apartheid|attentat|camp de (?:concentration|travail)|explosion|surviv|surv[ée]cu|radiation|nucl[ée]aire|monument aux morts|de la paix/i;
const NOT_A_SIGHT = /^(?:gare|a[ée]roport|office d[eu]|parking|h[ôo]pital|station|terminal|centre d(?:e conf[ée]rence|e congr[èe]s|'information))/i;
const CLOSED = /d[ée]finitivement ferm|ferm[ée]e? d[ée]finitivement|n['’]existe plus|ferm[ée]e? (?:pour|depuis)|en travaux/i;

/** Sans accents, sans casse, sans ponctuation : « Ōsaka » et « osaka » sont le même mot. */
export function plainWords(text: string): string[] {
  return text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
}

/** Les champs de chaque fiche `{{voir}}`, accolades et liens imbriqués compris. */
function listingsIn(wikitext: string): Map<string, string>[] {
  const listings: Map<string, string>[] = [];
  for (const start of wikitext.matchAll(/\{\{\s*voir\s*(?=\|)/gi)) {
    const fields: string[] = [];
    let depth = 1;
    let field = "";
    let at = start.index + start[0].length;
    for (; at < wikitext.length && depth > 0; at += 1) {
      const pair = wikitext.slice(at, at + 2);
      if (pair === "{{" || pair === "[[") depth += 1;
      if (pair === "}}" || pair === "]]") depth -= 1;
      if (["{{", "[[", "}}", "]]"].includes(pair)) {
        if (depth > 0) field += pair;
        at += 1;
      } else if (wikitext[at] === "|" && depth === 1) {
        fields.push(field);
        field = "";
      } else field += wikitext[at];
    }
    if (depth > 0) continue;
    fields.push(field);
    listings.push(
      new Map(
        fields.flatMap((one) => {
          const equals = one.indexOf("=");
          return equals < 0 ? [] : [[one.slice(0, equals).trim().toLowerCase(), one.slice(equals + 1).trim()] as const];
        }),
      ),
    );
  }
  return listings;
}

/** La section « Voir » d'une page, sous-sections comprises. */
function seeSection(wikitext: string): string {
  const heading = /^==\s*voir\s*==\s*$/im.exec(wikitext);
  if (!heading) return "";
  const rest = wikitext.slice(heading.index + heading[0].length);
  const next = /^==[^=]/m.exec(rest);
  return next ? rest.slice(0, next.index) : rest;
}

/**
 * Les choses à voir d'une page, celles qui ont un article Wikipédia d'abord :
 * ce sont les plus connues. Sinon, l'ordre du guide.
 */
export function sightsOf(wikitext: string): Sight[] {
  const found = listingsIn(seeSection(wikitext)).flatMap((fields) => {
    const name = (fields.get("nom") ?? "").replace(/'{2,}/g, "").replace(/\s+/g, " ").trim();
    const latitude = Number.parseFloat(fields.get("latitude") ?? "");
    const longitude = Number.parseFloat(fields.get("longitude") ?? "");
    const about = [name, fields.get("alt"), fields.get("description")].join(" ");
    if (name.length < 3 || name.length > MAX_NAME || /[[\]{}<>|=]|https?:/.test(name)) return [];
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return [];
    if (PLACE_OF_MEMORY.test(about) || NOT_A_SIGHT.test(name) || CLOSED.test(about)) return [];
    return [{ sight: { name, latitude, longitude }, known: Boolean(fields.get("wikipédia")) }];
  });
  return [...found.filter((one) => one.known), ...found.filter((one) => !one.known)].map((one) => one.sight);
}

function kilometresBetween(a: Point, b: Point): number {
  const radians = (degrees: number) => (degrees * Math.PI) / 180;
  const h =
    Math.sin(radians(b.latitude - a.latitude) / 2) ** 2 +
    Math.cos(radians(a.latitude)) *
      Math.cos(radians(b.latitude)) *
      Math.sin(radians(b.longitude - a.longitude) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

/** Le milieu des fiches, quand la page ne dit pas où elle est : une fiche lointaine ne le déplace pas. */
function middleOf(sights: Sight[]): Point | null {
  if (sights.length < 3) return null;
  const median = (values: number[]) => values.sort((a, b) => a - b)[Math.floor(values.length / 2)]!;
  return {
    latitude: median(sights.map((sight) => sight.latitude)),
    longitude: median(sights.map((sight) => sight.longitude)),
  };
}

/** Ces mots disent le genre de la chose, pas laquelle. */
const GENERIC = new Set(
  (
    "musee temple chateau palais parc jardin jardins eglise cathedrale basilique chapelle sanctuaire tour pont place " +
    "marche quartier monument maison villa fontaine porte statue galerie theatre opera bibliotheque art arts ancien " +
    "ancienne national nationale ville site vieux vieille grand grande saint sainte histoire"
  ).split(" "),
);

/**
 * Le voyageur en a-t-il déjà parlé ? Un seul mot propre à la chose suffit :
 * « le Nijo » vaut « Château de Nijō ». On se trompe du bon côté, demander
 * « tu as vu ça ? » à qui vient de le raconter étant la faute à éviter.
 */
export function alreadyTold(sight: Sight, place: string, told: ReadonlySet<string>): boolean {
  const placeWords = new Set(plainWords(place));
  const words = plainWords(sight.name).filter((word) => word.length >= 4 && !placeWords.has(word));
  const own = words.filter((word) => !GENERIC.has(word));
  return (own.length > 0 ? own : words).some((word) => told.has(word));
}

export interface SightGuideOptions {
  store: PublicAssetStore;
  fetcher?: typeof fetch;
  now?: () => Date;
  warn?: (message: string, error?: unknown) => void;
}

/** Ce que la passe d'envoi attend d'un guide. */
export interface SightSource {
  around(place: string, countryCode: string | null): Promise<Sight[]>;
}

export class SightGuide implements SightSource {
  private readonly store: PublicAssetStore;
  private readonly fetcher: typeof fetch;
  private readonly now: () => Date;
  private readonly warn: (message: string, error?: unknown) => void;

  constructor(options: SightGuideOptions) {
    this.store = options.store;
    this.fetcher = options.fetcher ?? fetch;
    this.now = options.now ?? (() => new Date());
    this.warn = options.warn ?? ((message, error) => console.warn(`[wikivoyage] ${message}`, error ?? ""));
  }

  /** Les choses à voir près de `place`. Vide au moindre doute. */
  async around(place: string, countryCode: string | null): Promise<Sight[]> {
    const title = place.trim();
    // Sans pays, rien ne départage deux villes du même nom.
    if (!title || !countryCode || /[|#<>[\]{}]/.test(title)) return [];
    const guide = await this.guideOf(title);
    const centre = guide?.centre;
    if (!guide || !centre || !countryContains(countryCode, centre.latitude, centre.longitude)) return [];
    return guide.sights.filter((sight) => kilometresBetween(centre, sight) <= MAX_KILOMETRES);
  }

  private async guideOf(title: string): Promise<CachedGuide | null> {
    const key = `${CACHE_PREFIX}/${encodeURIComponent(title.normalize("NFC").toLowerCase())}.json`;
    let stale: CachedGuide | null = null;
    try {
      const cached = await this.store.read(key);
      if (cached) {
        stale = JSON.parse(cached.toString("utf8")) as CachedGuide;
        if (this.now().getTime() - Date.parse(stale.readAt) < CACHE_DAYS * 86_400_000) return stale;
      }
    } catch (error) {
      this.warn("cache illisible", error);
    }

    let guide: CachedGuide | null;
    try {
      guide = await this.read(title);
    } catch (error) {
      this.warn("guide indisponible", error);
      return stale;
    }
    // **Un lieu sans page ne se garde pas** : ce peut être « chez Mamie », et
    // le seau est public.
    if (!guide) return null;

    try {
      await this.store.write(key, Buffer.from(JSON.stringify(guide), "utf8"), "application/json");
    } catch (error) {
      this.warn("cache non écrit", error);
    }
    return guide;
  }

  private async read(title: string): Promise<CachedGuide | null> {
    const query = new URLSearchParams({
      action: "query",
      format: "json",
      formatversion: "2",
      redirects: "1",
      prop: "revisions|coordinates|pageprops",
      rvprop: "content",
      rvslots: "main",
      titles: title,
    });
    const response = await this.fetcher(`${API}?${query.toString()}`, {
      headers: { "user-agent": "MemoBook/1.0 (https://memo-book.com ; relances d'écriture)" },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const body = (await response.json()) as {
      error?: { code?: string };
      query?: {
        pages?: {
          missing?: boolean;
          pageprops?: Record<string, string>;
          coordinates?: { lat: number; lon: number }[];
          revisions?: { slots?: { main?: { content?: string } } }[];
        }[];
      };
    };
    if (body.error) throw new Error(body.error.code ?? "réponse refusée");
    const page = body.query?.pages?.[0];
    const wikitext = page?.revisions?.[0]?.slots?.main?.content;
    if (!page || page.missing || !wikitext || page.pageprops?.["disambiguation"] !== undefined) return null;

    const sights = sightsOf(wikitext);
    const at = page.coordinates?.[0];
    return {
      readAt: this.now().toISOString(),
      centre: at ? { latitude: at.lat, longitude: at.lon } : middleOf(sights),
      sights,
    };
  }
}

/** Muet en test : la suite ne parle jamais à Wikivoyage. */
export function createSightSource(env: Env): SightSource {
  if (env.NODE_ENV === "test") return { around: () => Promise.resolve([]) };
  return new SightGuide({ store: createPublicAssetStore(env) });
}
