#!/usr/bin/env tsx
/**
 * Prépare la bibliothèque de stickers du carnet (`assets/stickers/`).
 *
 * Une entrée de `assets/stickers/source.json` nomme sa source de deux façons :
 *
 * - `notion` — l'id de la page de la base Notion « Éléments graphiques », dont
 *   les images se téléchargent dans un dossier de travail, chacune nommée
 *   `<id>.png` :
 *
 *     npx tsx scripts/preparer-stickers.ts --brut <dossier des PNG téléchargés>
 *
 * - `dessin` — un SVG du dépôt, dans `assets/stickers/dessins/`. Il se
 *   rastérise ici même, sans rien télécharger : `--brut` devient inutile, et
 *   les stickers venus de Notion se reprennent alors tels qu'ils sont déjà
 *   préparés dans `assets/stickers/`.
 *
 * Pour chaque entrée, le script :
 *
 * - rogne les marges transparentes (le placement se cale sur le dessin, pas
 *   sur un cadre vide) ;
 * - garde la définition d'origine — on ne suréchantillonne pas : un PNG de
 *   300 px reste un PNG de 300 px ;
 * - écrit `assets/stickers/<famille>-<n>.png`, compressé ;
 * - relève largeur, hauteur et la largeur imprimable maximale à 150 dpi
 *   (`maxPt`), que le composeur ne dépasse jamais.
 *
 * Il réécrit ensuite `assets/stickers/stickers.json`, l'index que lit
 * l'atelier (`chargerStickers`, `app.js`). Les mots déclencheurs se règlent
 * par famille dans `source.json`, pas ici.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import sharp from "sharp";

const DOSSIER = resolve(import.meta.dirname, "../../assets/stickers");
/**
 * Définition minimale à l'impression : au-delà, le dessin se pixellise. 150 et
 * non les 200 des photos : un petit dessin décoratif le supporte, et les
 * exports de Notion (300 px pour la plupart, une fois rognés de 140 à 280 px)
 * ne donneraient à 200 dpi que des stickers de 2 à 3 cm. Des exports de 600 px
 * et plus permettraient de les agrandir.
 */
const DPI_MIN = 150;
/**
 * La largeur à laquelle se rastérise un dessin du dépôt. Un SVG n'a pas de
 * définition propre : il faut en choisir une. 520 px laisse, après rognage,
 * un `maxPt` du même ordre que les plus grands exports de Notion (208 pour
 * les bouteilles de bière, 231 pour le scooter) — le composeur n'en demande
 * jamais plus de 105 pt, la marge est large.
 */
const LARGEUR_DESSIN = 520;

interface Source {
  familles: Record<string, string[]>;
  reserves?: Record<string, string>;
  images: {
    notion?: string;
    dessin?: string;
    nom: string;
    famille: string;
    style: "sticker" | "dessin" | "trait";
  }[];
}

const args = process.argv.slice(2);
const i = args.indexOf("--brut");
const brut = i >= 0 ? args[i + 1] : undefined;

const source = JSON.parse(readFileSync(resolve(DOSSIER, "source.json"), "utf8")) as Source;
const parFamille = new Map<string, number>();
const stickers = [];

for (const image of source.images) {
  const n = (parFamille.get(image.famille) ?? 0) + 1;
  parFamille.set(image.famille, n);
  const fichier = `${image.famille}-${n}.png`;

  // Un dessin du dépôt se rastérise ; un export de Notion se lit dans le
  // dossier de travail. Sans ce dossier, le sticker déjà préparé se reprend
  // **tel quel** : un dessin s'ajoute sans retélécharger toute la base, et
  // sans re-rogner les autres — un second rognage leur mange un pixel de
  // bord, et ferait bouger dix-sept images qui n'ont rien demandé.
  let entree: ReturnType<typeof sharp> | null = null;
  if (image.dessin) {
    const chemin = resolve(DOSSIER, "dessins", image.dessin);
    if (!existsSync(chemin)) throw new Error(`dessin manquant : ${chemin} (${image.nom})`);
    entree = sharp(chemin, { density: 300 }).resize({ width: LARGEUR_DESSIN });
  } else {
    const telecharge = brut ? resolve(brut, `${image.notion}.png`) : undefined;
    if (telecharge && existsSync(telecharge)) entree = sharp(telecharge);
    else if (!existsSync(resolve(DOSSIER, fichier))) {
      throw new Error(`image manquante : ${telecharge ?? fichier} (${image.nom}) — relancer avec --brut`);
    }
  }

  let info: { width: number; height: number };
  if (entree) {
    const rendu = await entree
      .trim({ threshold: 1 })
      .png({ compressionLevel: 9, adaptiveFiltering: true })
      .toBuffer({ resolveWithObject: true });
    writeFileSync(resolve(DOSSIER, fichier), rendu.data);
    info = rendu.info;
  } else {
    const meta = await sharp(resolve(DOSSIER, fichier)).metadata();
    info = { width: meta.width ?? 0, height: meta.height ?? 0 };
  }

  const reserve = source.reserves?.[image.famille];
  stickers.push({
    fichier,
    nom: image.nom,
    famille: image.famille,
    style: image.style,
    mots: source.familles[image.famille] ?? [],
    largeur: info.width,
    hauteur: info.height,
    maxPt: Math.floor((info.width / DPI_MIN) * 72),
    ...(reserve ? { reserve } : {}),
    ...(image.dessin ? { dessin: image.dessin } : { notion: image.notion }),
  });
}

writeFileSync(
  resolve(DOSSIER, "stickers.json"),
  `${JSON.stringify(
    {
      commentaire:
        "Généré par backend/scripts/preparer-stickers.ts depuis source.json — ne pas modifier à la main. " +
        "Format : voir assets/README.md § « assets/stickers/ ».",
      stickers,
    },
    null,
    2,
  )}\n`,
);
console.log(`${stickers.length} stickers, ${parFamille.size} familles → ${DOSSIER}`);
