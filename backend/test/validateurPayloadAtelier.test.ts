import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { construire } from "../scripts/build-payload-validator.js";
import {
  bodyLength,
  EDITORIAL_LIMITS,
  LAYOUT_CAPACITY,
  STEP_SIZES,
  validatePayload,
} from "../src/services/payloadValidator.js";

/**
 * L'atelier refuse-t-il exactement ce que le back-end refuse ?
 *
 * La question n'est pas théorique. Le back-end (`jobs/structure.ts`) appelle
 * `validatePayload` et lève une erreur ; l'atelier composait et envoyait à
 * APITemplate sans rien vérifier. Le carnet de Gaëlle en porte la trace : une
 * étape de 2 826 signes, au-dessus du plafond absolu de 2 300, qui a produit
 * trois pages de fourre-tout hors chronologie
 * (`docs/revue-carnet-gaelle.md`).
 *
 * `MemoBook Generator/public/validateur-payload.js` est **généré** depuis
 * `payloadValidator.ts` (`npm run validateur:build`) : le premier test vérifie
 * qu'il est à jour, les suivants que le module chargé comme l'atelier le
 * charge rend les mêmes verdicts que celui importé par le back-end.
 */
const require = createRequire(import.meta.url);
const CHEMIN = resolve(
  import.meta.dirname,
  "../../MemoBook Generator/public/validateur-payload.js",
);
const atelier = require(CHEMIN) as typeof import("../src/services/payloadValidator.js");

const ECHANTILLON = resolve(
  import.meta.dirname,
  "../../MemoBook Generator/templates/travel-journal/data.json",
);
const data = JSON.parse(readFileSync(ECHANTILLON, "utf8")) as Record<string, unknown>;

/**
 * Un paragraphe d'exactement `n` signes — ni espace de tête, ni espace de
 * queue, pour que `splitParagraphs` n'en rogne aucun : la calibration ci-dessous
 * a besoin qu'ajouter un signe en ajoute bien un.
 */
function paragraphe(n: number): string {
  let texte = "mot ".repeat(Math.ceil(n / 4) + 1).slice(0, n);
  if (texte.endsWith(" ")) texte = `${texte.slice(0, -1)}x`;
  return `<p>${texte}</p>`;
}

/**
 * Un récit que le validateur compte à exactement `total` signes, découpé en
 * paragraphes qui tiennent sous `bodyHtmlCharsPerParagraph` — sinon la limite
 * par paragraphe se déclenche aussi et on ne sait plus quelle règle on teste.
 *
 * La longueur se calibre sur `bodyLength`, le compteur du validateur, plutôt
 * que sur la somme des paragraphes : il joint les paragraphes par un
 * séparateur, et viser la bonne borne au signe près demande de compter comme
 * lui.
 */
function recit(total: number): string {
  const par = Math.ceil(total / 300);
  const base = Math.floor(total / par);
  let dernier = total - base * (par - 1);
  for (let essai = 0; essai < 8; essai += 1) {
    const html = Array.from({ length: par }, (_, i) =>
      paragraphe(i === par - 1 ? dernier : base),
    ).join("");
    const compte = bodyLength({ body_html: html });
    if (compte === total) return html;
    dernier -= compte - total;
    if (dernier < 1) break;
  }
  throw new Error(`récit non calibré à ${total} signes`);
}

/** Le payload de l'échantillon, avec une seule étape du récit donné. */
function avecEtape(body_html: string): Record<string, unknown> {
  const copie = structuredClone(data);
  const premier = (data["days"] as Record<string, unknown>[])[0]!;
  copie["days"] = [{ ...premier, body_html }];
  return copie;
}

describe("validateur-payload.js, la copie de l'atelier", () => {
  it("est à jour avec payloadValidator.ts", async () => {
    // Si ce test échoue : `npm run validateur:build`. Rien à corriger à la
    // main dans le fichier publié — il est généré. Penser aussi à le
    // régénérer après une modification de `gpt_image_schema.yaml`, dont le
    // schéma est inliné dans le bundle.
    expect(readFileSync(CHEMIN, "utf8")).toBe(await construire());
  });

  it("expose le même barème et les mêmes limites", () => {
    expect(atelier.STEP_SIZES).toEqual(STEP_SIZES);
    expect(atelier.EDITORIAL_LIMITS).toEqual(EDITORIAL_LIMITS);
    expect(atelier.LAYOUT_CAPACITY).toEqual(LAYOUT_CAPACITY);
  });

  it("rend le même verdict que la source, erreur par erreur", () => {
    const cas: [string, unknown][] = [
      ["l'échantillon du gabarit", data],
      ["une étape hors plafond", avecEtape(paragraphe(1000) + paragraphe(1000) + paragraphe(826))],
      ["une étape sous le minimum", avecEtape(paragraphe(90))],
      ["un paragraphe trop long", avecEtape(paragraphe(1200))],
      ["un objet vide", {}],
      ["pas un objet", "x"],
      ["null", null],
    ];
    for (const [nom, payload] of cas) {
      expect(atelier.validatePayload(payload), nom).toEqual(validatePayload(payload));
    }
  });

  it("refuse l'étape qui a produit les pages 49 à 51 du carnet de Gaëlle", () => {
    // 2 826 signes : le fourre-tout de fin de carnet. Le back-end l'aurait
    // refusée ; l'atelier ne la voyait pas passer.
    const horsBareme = avecEtape(paragraphe(1000) + paragraphe(1000) + paragraphe(826));
    const verdict = atelier.validatePayload(horsBareme);

    expect(verdict.valid).toBe(false);
    expect(verdict.errors.some((e) => e.message.includes(String(EDITORIAL_LIMITS.stepMaxChars)))).toBe(
      true,
    );
  });

  it("place le plafond d'étape au bon cran : 2 300 passe, 2 301 non", () => {
    // Un test qui ne vérifie que le refus laisserait passer une borne décalée
    // d'un cran. On isole la règle du plafond : une étape de cette longueur
    // déclenche aussi la capacité de page, ce qui est normal — elle devrait
    // être scindée — mais n'est pas ce qu'on mesure ici.
    const plafond = (p: unknown) =>
      atelier
        .validatePayload(p)
        .errors.filter((e) => e.message.includes("pour l'étape"))
        .map((e) => e.message);

    expect(plafond(avecEtape(recit(EDITORIAL_LIMITS.stepMaxChars)))).toEqual([]);
    expect(plafond(avecEtape(recit(EDITORIAL_LIMITS.stepMaxChars + 1)))).toHaveLength(1);
  });
});

/**
 * Un champ optionnel en `format: uri` s'omet, il ne se vide pas.
 *
 * `MemoBook Generator/public/app.js` écrivait `logo_url: ""` en dur et
 * `cover_photo: ""` quand aucune photo n'était élue pour la une. Ni l'un ni
 * l'autre n'est obligatoire, et le gabarit teste leur présence
 * (`{% if cover_photo %}`, `{% if back_cover.logo_url %}`) : vide ou absent
 * donnent la même page. Mais `""` n'est pas une URI, et le schéma le refuse.
 *
 * Sans conséquence tant que rien ne contrôlait. Puis le validateur est entré
 * dans le chemin d'envoi de l'atelier, qui lève une erreur sur un payload
 * invalide : **chaque carnet composé était refusé avant d'être envoyé**.
 *
 * Ce test fige la règle côté schéma. Il ne relit pas `app.js` — pour cela il
 * faudrait composer un payload dans l'atelier, donc un navigateur.
 */
describe("champs optionnels en format uri", () => {
  type Objet = Record<string, unknown>;
  const modifie = (chemin: string[], agir: (parent: Objet, cle: string) => void, base = data) => {
    const copie = JSON.parse(JSON.stringify(base)) as Objet;
    let noeud = copie;
    for (const cle of chemin.slice(0, -1)) noeud = noeud[cle] as Objet;
    agir(noeud, chemin[chemin.length - 1]!);
    return copie;
  };
  const sans = (chemin: string[], base?: Objet) =>
    modifie(chemin, (parent, cle) => void delete parent[cle], base);
  const avec = (chemin: string[], valeur: unknown) =>
    modifie(chemin, (parent, cle) => void (parent[cle] = valeur));
  const formats = (p: unknown) =>
    atelier.validatePayload(p).errors.filter((e) => e.message.includes("uri"));

  for (const chemin of [["cover_photo"], ["back_cover", "logo_url"]]) {
    const nom = chemin.join(".");

    it(`refuse ${nom} vide`, () => {
      expect(formats(avec(chemin, ""))).toHaveLength(1);
      // Et les deux validateurs disent la même chose.
      expect(validatePayload(avec(chemin, "")).valid).toBe(false);
    });

    it(`accepte ${nom} absent`, () => {
      expect(formats(sans(chemin))).toEqual([]);
    });
  }

  it("accepte le carnet sans photo de une ni logo, ce que l'atelier compose", () => {
    const depouille = sans(["back_cover", "logo_url"], sans(["cover_photo"]));
    expect(formats(depouille)).toEqual([]);
    expect(atelier.validatePayload(depouille).valid).toBe(true);
  });
});
