/**
 * Remplissage d'une page composée — la part de la feuille qu'occupent le
 * texte, les photos et les éléments graphiques.
 *
 * ## Pourquoi mesurer après le rendu
 *
 * Tout le reste de la chaîne raisonne **en signes, avant composition** : le
 * barème `STEP_SIZES`, les capacités `LAYOUT_CAPACITY`, les bornes du
 * validateur. C'est juste, et c'est mesuré. Mais rien ne regarde la page
 * produite.
 *
 * Le carnet de Gaëlle montre la limite : douze de ses cinquante-deux pages
 * occupent moins de 22 % de leur surface — dix hors couverture et quatrième —
 * et **aucune** ne viole le barème en signes. Elles sont conformes au compte et
 * vides à l'œil (`docs/revue-carnet-gaelle.md`, contrôle B1). La borne basse
 * existante porte sur l'étape, pas sur la page : elle ne se déclenche jamais
 * ici.
 *
 * ## La méthode, et pourquoi elle est ce qu'elle est
 *
 * Comparer chaque pixel à la couleur du papier **ne marche pas** : le papier
 * du carnet est granulé, et presque tous les pixels s'en écartent. Une page
 * blanche mesurait ainsi 49 % de remplissage — la première mesure était
 * inexploitable.
 *
 * La page est donc moyennée par blocs de 4 × 4 pixels, ce qui divise le bruit
 * du grain par quatre, puis chaque bloc est comparé à la couleur du papier.
 * Celle-ci est estimée par le **quartile haut** des luminances de bloc :
 * robuste tant que le papier occupe plus du quart de la page, et sans réglage
 * à tenir à jour si la teinte change entre les profils `print` et `preview`.
 *
 * Un bloc compte comme encré s'il s'écarte du papier, **ou** s'il contient du
 * détail — son écart-type interne. Le second critère rattrape les zones de
 * photo claires mais texturées, qu'une simple comparaison de moyenne laisserait
 * passer pour du papier.
 *
 * Seuils relevés sur le carnet de Gaëlle, rendu à 1100 px de côté :
 *
 *     blocs de papier    écart 0 à 2      écart-type ~4
 *     blocs de contenu   écart 24 à 149   écart-type 30 à 69
 *
 * La séparation est franche ; 6 et 10 laissent de la marge des deux côtés.
 *
 * ## Une limite, assumée
 *
 * Le papier étant estimé comme le ton dominant de la page, une page couverte
 * d'un **aplat parfaitement uni** n'a aucun ton qui s'en détache : elle mesure
 * 0 %. Aucun contenu réel n'y arrive — une photo, un texte ou un fond de carte
 * portent toujours du détail — mais la propriété est réelle, et testée.
 */

/** Une image décodée, en RGBA, telle que la rend `pngjs` ou `jimp`. */
export type ImageRGBA = {
  width: number;
  height: number;
  data: Uint8Array | Uint8ClampedArray | Buffer;
};

/**
 * Le rôle d'une page, lu sur ses classes CSS (`page--day`, `page--colophon`…).
 *
 * Il décide à qui les bornes s'appliquent, et c'est essentiel : le colophon du
 * gabarit — « Tout commence… par une feuille blanche » — mesure 2 % de
 * remplissage. Il est vide **par construction**. Une règle qui le signale ne
 * dit rien d'utile et apprend à ignorer l'outil.
 */
export type RolePage = "couverture" | "colophon" | "intro" | "etape" | "quatrieme" | "autre";
export type CotePage = "gauche" | "droite" | null;

/**
 * Lit le rôle, le côté et la nature dans l'attribut `class` d'un élément
 * `.page`.
 *
 * `planche` distingue les pages de photos (`page--photos`) : une planche n'a
 * rien à dire sous sa dernière image, et le vide qui reste en bas est voulu.
 * Mesuré sur `samples/layouts.json` : la p.24 laisse 31,5 % de hauteur vide
 * sous sa photo, la p.26 40,6 %, et les deux sont justes.
 */
export function roleDepuisClasses(classes: string): {
  role: RolePage;
  cote: CotePage;
  planche: boolean;
} {
  const a = (nom: string) => classes.split(/\s+/).includes(`page--${nom}`);
  const role: RolePage = a("cover")
    ? "couverture"
    : a("colophon")
      ? "colophon"
      : a("intro")
        ? "intro"
        : a("day")
          ? "etape"
          : a("back")
            ? "quatrieme"
            : "autre";
  return {
    role,
    cote: a("gauche") ? "gauche" : a("droite") ? "droite" : null,
    planche: a("photos"),
  };
}

export type MesurePage = {
  page: number;
  role: RolePage;
  cote: CotePage;
  /**
   * Comment les trois mesures de page ont été obtenues.
   *
   * `encre` : à la luminance, le cas de toutes les pages de récit. `geometrie` :
   * à la place qu'occupent les photos, le seul cas où la luminance ment — voir
   * `mesurerGeometrie`.
   */
  mesurePar: "encre" | "geometrie";
  /** Page de photos (`page--photos`) : son bas de page n'est pas jugé. */
  planche: boolean;
  /** Part de la page occupée, en pourcentage. */
  remplissagePct: number;
  /** Le plus grand blanc d'un seul tenant entre le premier et le dernier contenu. */
  videInterieurPct: number;
  /** Hauteur vide sous le dernier contenu. */
  basDePageVidePct: number;
  /** Part de l'encre située sur la moitié gauche — 50 signifie équilibré. */
  encreGauchePct: number;
};

/**
 * Deux gravités, parce que le seuil juste n'existe pas au point près.
 *
 * Une page à 7,8 % de remplissage est un défaut que personne ne défendra. Une
 * page à 16,6 % — c'est la page 10 du carnet de Gaëlle — est discutable : un
 * peu maigre, pas cassée. Bloquer les deux de la même façon obligerait à
 * desserrer le seuil jusqu'à ne plus rien attraper, ou à retoucher des
 * échantillons de référence pour verdir la CI.
 *
 * `bloquant` fait échouer la commande ; `signal` s'affiche et laisse passer.
 */
export type Gravite = "bloquant" | "signal";

export type Anomalie = {
  page?: number;
  regle: "plancher" | "vide-interieur" | "bas-de-page" | "double-page" | "equilibre";
  gravite: Gravite;
  message: string;
};

/**
 * Les bornes. `plancherPct`, `videInterieurMaxPct` et `basDePageVideMaxPct` se
 * lisent page par page — combien d'encre, si elle est trouée, et si la page
 * s'arrête en route ; les trois suivantes se lisent par double page, parce
 * qu'un livre se lit par double et qu'un côté dense tient un côté aéré — ce
 * que le carnet de Gaëlle ne fait pas : la double 16-17 tombe à 11,9 % juste
 * avant que la 18-19 monte à 64,5 %.
 */
export type Seuils = {
  /** En dessous, la page est indéfendable : la commande échoue. */
  plancherDurPct: number;
  /** En dessous, la page est maigre : signalée, pas bloquante. */
  plancherPct: number;
  /** Au-dessus, le trou est indéfendable. */
  videInterieurDurPct: number;
  videInterieurMaxPct: number;
  /** Au-dessus, la page s'arrête à mi-hauteur : indéfendable. */
  basDePageVideDurPct: number;
  /** Au-dessus, la page s'arrête en route : signalée. */
  basDePageVideMaxPct: number;
  doubleMinPct: number;
  doubleMaxPct: number;
  ecartMaxEntreDoublesPts: number;
  encreMaxUnCotePct: number;
};

export const SEUILS: Seuils = {
  // 15 et 35 : six des dix pages de contenu les plus creuses du carnet de
  // Gaëlle tombent dessous — quatre par le remplissage, deux par le seul vide
  // intérieur — et aucun des deux échantillons du gabarit n'en approche.
  plancherDurPct: 15,
  /**
   * 18 et non 22 : le plancher doit passer sous la page la plus maigre qu'on
   * accepte, avec plus de marge que la mesure n'a de bruit.
   *
   * La page la plus maigre acceptée est la 4 de `samples/showcase.json`, jugée
   * maigre et non cassée : 20,3 % en profil `print`. Or la même page mesure
   * 21,7 % en profil `preview` — la teinte du papier déplace le chiffre de
   * 1,4 point, et la page 5 du même échantillon saute de 21,4 à 31,5 %. La
   * confrontation à la mesure Swift de l'audit donnait déjà 1,75 point d'écart
   * moyen. Un plancher à 20 tiendrait 0,3 point sous la plus basse de ces
   * lectures : son verdict dépendrait du profil de rendu.
   *
   * 18 est donc le plus haut plancher qui passe sous chaque page acceptée de
   * plus que l'écart mesuré. Ce qu'il coûte : des dix pages de contenu du
   * carnet de Gaëlle sous 22 %, huit restent prises — six par un bloquant, la
   * 10 par ce plancher, la 39 par le vide intérieur. Échappent la 12 (18,6 %,
   * maigre mais étalée) et la 29 (20,4 %), dont le vrai défaut est une moitié
   * basse vide à 53 % : `basDePageVidePct` la mesure, aucune règle ne la lit.
   */
  plancherPct: 18,
  videInterieurDurPct: 35,
  videInterieurMaxPct: 18,
  /**
   * 45 et 25 : ce que le plancher ne voit pas.
   *
   * Descendre le plancher à 18 % a laissé filer la page 29 du carnet de
   * Gaëlle — 20,4 % de remplissage, 2,6 % de vide intérieur, rien d'anormal
   * aux deux bornes — alors que **sa moitié basse est vide à 53,3 %**. Le
   * remplissage dit combien d'encre il y a, le vide intérieur dit si elle est
   * trouée ; ni l'un ni l'autre ne dit qu'elle s'arrête en route.
   *
   * Relevé sur les quatre échantillons du dépôt, planches de photos exclues,
   * le bas de page vide d'une page d'étape saine ne dépasse pas **21,3 %**
   * (p.4 de `showcase.json`). Sur les cinquante-deux pages du carnet, le
   * groupe normal plafonne à 23 %, la page 51 monte à 27 % et la 29 à 53,3 % :
   * entre 23 et 53 il n'y a rien. 25 se pose dans le premier creux, 45 dans le
   * second.
   *
   * La mesure le permet : contrairement au remplissage, qui bouge de 1,4 à
   * 10 points selon la teinte du papier, le bas de page vide est géométrique.
   * Mesuré sur les dix pages de `showcase.json` dans les deux profils, il ne
   * dérive que de **0,5 point au maximum**. Un creux de deux points suffit.
   */
  basDePageVideDurPct: 45,
  basDePageVideMaxPct: 25,
  doubleMinPct: 28,
  /**
   * 60 et non 55, et jamais sur une double qui porte une planche.
   *
   * Relevé sur les quatre échantillons, toutes les doubles au-dessus de 55 %
   * portent une planche de photos — sans exception :
   *
   *     showcase 7-8    62,4 %   (42,2 / 82,5)   planche à droite
   *     layouts 19-20   84,2 %   (86,7 / 81,7)   planches des deux côtés
   *     layouts 21-22     55 %   (26,3 / 83,6)   planche à droite
   *     layouts 25-26   63,5 %   (  27 /  100)   planche à droite
   *
   * Le plafond ne mesurait donc pas une densité excessive : il punissait un
   * layout du gabarit. Une photo pleine page face à une page de récit est une
   * double voulue — « une photo exceptionnelle en pleine page, une fois par
   * chapitre au plus » — et depuis que les planches sont mesurées à leur
   * vraie couverture, toute double qui en porte une dépasse mécaniquement.
   *
   * Le plafond ne juge donc plus ces doubles-là. Reste à le placer pour les
   * autres : la plus dense sans planche est à **46,5 %** dans les
   * échantillons, et à **54,7 %** dans le carnet de Gaëlle (sa double 14-15,
   * 59,3 / 50,0 — dense mais saine). 55 ne lui laissait que trois dixièmes de
   * marge, pour une mesure qui dérive de plusieurs points selon le profil.
   * 60 passe au-dessus des deux.
   *
   * Il n'attrape plus rien dans le corpus actuel, et c'est voulu : une double
   * sans planche au-dessus de 60 % serait deux pages pleines à ras bord, ce
   * qu'aucun des deux carnets ne produit. Mieux vaut une borne qui se tait
   * qu'une borne qui sonne sur le cas normal.
   *
   * Le plancher des doubles, lui, s'applique à tout le monde : une planche qui
   * mesure moins de 28 % est une planche vide, et c'est un vrai défaut.
   */
  doubleMaxPct: 60,
  /**
   * L'écart entre deux doubles ignore lui aussi les planches, et les enjambe :
   * une planche **est** une rupture de rythme, c'est sa fonction. La comparer
   * à la double de récit qui la précède reviendrait à reprocher au livre de
   * respirer. La double suivante se compare donc à la dernière double sans
   * planche, pas à la planche.
   *
   * Sans cette règle, les six doubles de `layouts.json` qui encadrent ses
   * planches sonnaient jusqu'à 52 points d'écart. Avec, ses doubles de récit
   * s'échelonnent de 6 à 15 points, toutes sous la borne.
   */
  ecartMaxEntreDoublesPts: 20,
  /**
   * 65 et non 55 : sur les pages du gabarit, une mise en page normale penche
   * déjà à 57-60 % sans que rien ne cloche. Les pages vraiment déséquilibrées
   * du carnet de Gaëlle sont à 68-76 %. Un seuil qui sonne sur le cas normal
   * finit ignoré, et ne protège plus de rien.
   */
  encreMaxUnCotePct: 65,
};

const BLOC = 4;
/** Écart de luminance au papier au-delà duquel un bloc est encré. */
const ECART_PAPIER = 6;
/** Écart-type interne au-delà duquel un bloc porte du détail. */
const DETAIL_BLOC = 10;

/**
 * Mesure une page déjà rastérisée.
 *
 * `sansDecor` est la même page rendue sans ses autocollants ni son tracé
 * pointillé. Quand elle est fournie, **les deux mesures de vide s'y lisent**,
 * et seules elles : le remplissage et le penchant restent lus sur la page
 * entière, où une décoration occupe bel et bien sa place.
 *
 * Sans cette distinction, un sticker posé dans le blanc fait taire la règle
 * qui mesure ce blanc. Relevé sur le carnet recomposé de Gaëlle : les pages
 * 14, 22 et 32 laissent 29,9 % de hauteur vide sous leur dernier contenu et
 * sont signalées ; la page 23, **aussi vide qu'elles**, mesure 6,1 % parce
 * qu'une rose des vents s'est posée en bas à gauche. Les trois signalées
 * n'étaient pas les trois mauvaises : c'étaient les trois où aucun sticker
 * n'avait atterri.
 *
 * Le message de la règle dit « allonge le récit, donne-lui une photo de
 * plus » : c'est de substance qu'elle parle, pas de décor.
 */
export function mesurerPage(
  image: ImageRGBA,
  page = 1,
  classes = "page page--day",
  sansDecor?: ImageRGBA,
): MesurePage {
  const { width: W, height: H, data } = image;
  const BW = Math.floor((W - BLOC) / BLOC);
  const BH = Math.floor((H - BLOC) / BLOC);
  const { role, cote, planche } = roleDepuisClasses(classes);
  const vide: MesurePage = {
    page,
    role,
    cote,
    planche,
    mesurePar: "encre",
    remplissagePct: 0,
    videInterieurPct: 0,
    basDePageVidePct: 0,
    encreGauchePct: 0,
  };
  if (BW <= 0 || BH <= 0) return vide;

  const luminance = new Float64Array(BW * BH);
  const ecartType = new Float64Array(BW * BH);

  for (let by = 0; by < BH; by += 1) {
    for (let bx = 0; bx < BW; bx += 1) {
      let somme = 0;
      let sommeCarres = 0;
      for (let y = by * BLOC; y < by * BLOC + BLOC; y += 1) {
        for (let x = bx * BLOC; x < bx * BLOC + BLOC; x += 1) {
          const p = (y * W + x) * 4;
          const l = 0.299 * data[p]! + 0.587 * data[p + 1]! + 0.114 * data[p + 2]!;
          somme += l;
          sommeCarres += l * l;
        }
      }
      const n = BLOC * BLOC;
      const moyenne = somme / n;
      luminance[by * BW + bx] = moyenne;
      ecartType[by * BW + bx] = Math.sqrt(Math.max(0, sommeCarres / n - moyenne * moyenne));
    }
  }

  const papier = [...luminance].sort((a, b) => a - b)[Math.floor(luminance.length * 0.75)]!;

  const encre = new Uint8Array(BW * BH);
  let total = 0;
  let aGauche = 0;
  for (let i = 0; i < BW * BH; i += 1) {
    if (Math.abs(luminance[i]! - papier) > ECART_PAPIER || ecartType[i]! > DETAIL_BLOC) {
      encre[i] = 1;
      total += 1;
      if (i % BW < BW / 2) aGauche += 1;
    }
  }

  // Une rangée porte du contenu dès qu'elle en a plus qu'une poussière : le
  // seuil suit la largeur, pour que la mesure ne dépende pas de la résolution.
  const minParRangee = Math.max(2, Math.floor(BW / 80));
  const rangeePleine: boolean[] = [];
  for (let by = 0; by < BH; by += 1) {
    let compte = 0;
    for (let bx = 0; bx < BW; bx += 1) if (encre[by * BW + bx]) compte += 1;
    rangeePleine.push(compte >= minParRangee);
  }

  const pleines = rangeePleine.flatMap((plein, i) => (plein ? [i] : []));
  // Page entièrement blanche : le vide fait toute la hauteur. Dire 0 ici
  // laisserait croire qu'elle ne porte aucun trou, alors qu'elle n'est que ça.
  if (pleines.length === 0) {
    return { ...vide, videInterieurPct: 100, basDePageVidePct: 100 };
  }
  const premiere = pleines[0]!;
  const derniere = pleines[pleines.length - 1]!;

  let plusGrandVide = 0;
  let courant = 0;
  for (let by = premiere; by <= derniere; by += 1) {
    if (rangeePleine[by]) {
      plusGrandVide = Math.max(plusGrandVide, courant);
      courant = 0;
    } else courant += 1;
  }
  plusGrandVide = Math.max(plusGrandVide, courant);

  const pc = (v: number) => Math.round((v / BH) * 1000) / 10;
  // La même mesure sur la page débarrassée de son décor, s'il y en a une :
  // un sticker occupe la page — il compte donc au remplissage — mais il ne
  // continue pas le récit, et ne comble donc aucun vide.
  const sansEux = sansDecor ? mesurerPage(sansDecor, page, classes) : null;
  return {
    page,
    role,
    cote,
    planche,
    mesurePar: "encre",
    remplissagePct: Math.round((total / (BW * BH)) * 1000) / 10,
    videInterieurPct: sansEux ? sansEux.videInterieurPct : pc(plusGrandVide),
    basDePageVidePct: sansEux ? sansEux.basDePageVidePct : pc(BH - 1 - derniere),
    encreGauchePct: total === 0 ? 0 : Math.round((aGauche / total) * 100),
  };
}

/** Un rectangle, dans le repère de la page. */
export type Rect = { x: number; y: number; largeur: number; hauteur: number };

/** Les trois mesures de page, telles que `mesurerPage` les rend. */
export type MesureSurface = {
  remplissagePct: number;
  videInterieurPct: number;
  basDePageVidePct: number;
};

/**
 * Mesure une planche de photos à la place qu'occupent ses images, et non à
 * l'encre.
 *
 * ## Pourquoi la luminance ne suffit pas ici
 *
 * Le papier est estimé comme le **ton dominant** de la page. Sur une page
 * couverte de bord à bord par une photo, il n'y a pas de papier : le ton
 * dominant est un ton *de la photo*, et la mesure compare la photo à
 * elle-même. Une photo texturée s'en sort par le critère de détail ; une photo
 * **lisse** — un ciel, une brume, une mer à l'aube — n'a ni écart ni détail,
 * et disparaît.
 *
 * Mesuré sur une page entièrement couverte par un dégradé vertical, en
 * faisant varier l'écart de luminance entre son haut et son bas :
 *
 *     amplitude 40   67,7 %       amplitude 12   21 %
 *     amplitude 24   48,5 %       amplitude  8    0 %  ← sous le plancher dur
 *
 * Et le grain ne rattrape rien : le moyennage par blocs qui protège du grain
 * du papier protège aussi la photo lisse d'être vue. Il faut ±16 de variation
 * pixel à pixel pour que l'aplat redevienne visible (±14 rend 1,6 %).
 *
 * Une planche qui mesure 0 % est donc bloquée alors qu'elle est pleine :
 * l'exact inverse du vrai. Et la CI rend hors ligne, c'est-à-dire avec des
 * dégradés de substitution à la place des photos — l'endroit le plus exposé.
 *
 * ## Ce que la géométrie répond à la place
 *
 * « Cette page est-elle couverte ? » n'est pas une question de pixels mais de
 * mise en page, et le DOM la connaît exactement. On prend l'**union** des
 * rectangles — jamais leur somme : deux tirages qui se chevauchent ne comptent
 * pas double — découpée sur les arêtes des rectangles, ce qui est exact et
 * sans grille d'approximation.
 *
 * Les trois mesures se lisent alors comme sur l'encre : la part couverte, le
 * plus grand vide entre la première et la dernière rangée couverte, et ce qui
 * reste sous la dernière.
 */
export function mesurerGeometrie(page: Rect, elements: Rect[]): MesureSurface {
  const x0 = page.x;
  const y0 = page.y;
  const x1 = page.x + page.largeur;
  const y1 = page.y + page.hauteur;
  if (page.largeur <= 0 || page.hauteur <= 0) {
    return { remplissagePct: 0, videInterieurPct: 100, basDePageVidePct: 100 };
  }

  const boites = elements
    .map((e) => ({
      x0: Math.max(x0, e.x),
      y0: Math.max(y0, e.y),
      x1: Math.min(x1, e.x + e.largeur),
      y1: Math.min(y1, e.y + e.hauteur),
    }))
    .filter((b) => b.x1 > b.x0 && b.y1 > b.y0);

  if (boites.length === 0) {
    return { remplissagePct: 0, videInterieurPct: 100, basDePageVidePct: 100 };
  }

  const uniques = (v: number[]) => [...new Set(v)].sort((a, b) => a - b);
  const xs = uniques([x0, x1, ...boites.flatMap((b) => [b.x0, b.x1])]).filter(
    (v) => v >= x0 && v <= x1,
  );
  const ys = uniques([y0, y1, ...boites.flatMap((b) => [b.y0, b.y1])]).filter(
    (v) => v >= y0 && v <= y1,
  );

  let aire = 0;
  const rangeePleine: boolean[] = [];
  for (let j = 0; j < ys.length - 1; j += 1) {
    const cy = (ys[j]! + ys[j + 1]!) / 2;
    let pleine = false;
    for (let i = 0; i < xs.length - 1; i += 1) {
      const cx = (xs[i]! + xs[i + 1]!) / 2;
      if (boites.some((b) => cx > b.x0 && cx < b.x1 && cy > b.y0 && cy < b.y1)) {
        aire += (xs[i + 1]! - xs[i]!) * (ys[j + 1]! - ys[j]!);
        pleine = true;
      }
    }
    rangeePleine.push(pleine);
  }

  const pc = (v: number) => Math.round((v / page.hauteur) * 1000) / 10;
  const pleines = rangeePleine.flatMap((plein, j) => (plein ? [j] : []));
  if (pleines.length === 0) {
    return { remplissagePct: 0, videInterieurPct: 100, basDePageVidePct: 100 };
  }
  const premiere = pleines[0]!;
  const derniere = pleines[pleines.length - 1]!;

  let plusGrandVide = 0;
  let courant = 0;
  for (let j = premiere; j <= derniere; j += 1) {
    const h = ys[j + 1]! - ys[j]!;
    if (rangeePleine[j]) {
      plusGrandVide = Math.max(plusGrandVide, courant);
      courant = 0;
    } else courant += h;
  }
  plusGrandVide = Math.max(plusGrandVide, courant);

  return {
    remplissagePct: Math.round((aire / (page.largeur * page.hauteur)) * 1000) / 10,
    videInterieurPct: pc(plusGrandVide),
    basDePageVidePct: pc(y1 - ys[derniere + 1]!),
  };
}

/**
 * Confronte les mesures aux bornes.
 *
 * **Seules les pages d'étape sont jugées.** Couverture, colophon, page
 * d'introduction et quatrième ont leur propre économie : le colophon du
 * gabarit mesure 2 % et c'est très bien ainsi.
 *
 * Les doubles se forment par `page--gauche` suivie de `page--droite` — ce que
 * le gabarit sait déjà, plutôt qu'une arithmétique sur les numéros qui se
 * décale dès qu'une page s'ajoute devant.
 */
export function verifierPlancher(mesures: MesurePage[], seuils: Seuils = SEUILS): Anomalie[] {
  const anomalies: Anomalie[] = [];
  const etapes = mesures.filter((m) => m.role === "etape");

  for (const m of etapes) {
    if (m.remplissagePct < seuils.plancherPct) {
      anomalies.push({
        page: m.page,
        regle: "plancher",
        gravite: m.remplissagePct < seuils.plancherDurPct ? "bloquant" : "signal",
        message:
          `${m.remplissagePct} % de remplissage — plancher ${seuils.plancherPct} %. ` +
          `La page est aux trois quarts vide : fusionne l'étape avec la suivante, ` +
          `ou passe-la sur un layout qui tient la hauteur.`,
      });
    }
    if (m.videInterieurPct > seuils.videInterieurMaxPct) {
      anomalies.push({
        page: m.page,
        regle: "vide-interieur",
        gravite: m.videInterieurPct > seuils.videInterieurDurPct ? "bloquant" : "signal",
        message:
          `${m.videInterieurPct} % de la hauteur vide d'un seul tenant — maximum ` +
          `${seuils.videInterieurMaxPct} %. Un bloc flotte en bas de page : ` +
          `remonte-le contre le texte.`,
      });
    }
    // Une planche de photos n'a rien à dire sous sa dernière image : juger ce
    // qu'il reste en bas la condamnerait pour sa forme même.
    if (!m.planche && m.basDePageVidePct > seuils.basDePageVideMaxPct) {
      anomalies.push({
        page: m.page,
        regle: "bas-de-page",
        gravite: m.basDePageVidePct > seuils.basDePageVideDurPct ? "bloquant" : "signal",
        message:
          `${m.basDePageVidePct} % de la hauteur vide sous le dernier contenu — maximum ` +
          `${seuils.basDePageVideMaxPct} %. La page s'arrête en route : allonge le récit, ` +
          `donne-lui une photo de plus, ou laisse l'étape tenir sur moins de pages.`,
      });
    }
    if (m.encreGauchePct > seuils.encreMaxUnCotePct || 100 - m.encreGauchePct > seuils.encreMaxUnCotePct) {
      const cote = m.encreGauchePct > 50 ? "gauche" : "droite";
      anomalies.push({
        page: m.page,
        regle: "equilibre",
        gravite: "signal",
        message:
          `${Math.max(m.encreGauchePct, 100 - m.encreGauchePct)} % de l'encre à ${cote} — ` +
          `maximum ${seuils.encreMaxUnCotePct} %. Fais alterner le côté du bloc d'encart.`,
      });
    }
  }

  let precedente: number | null = null;
  for (let i = 0; i < mesures.length - 1; i += 1) {
    const g = mesures[i]!;
    const d = mesures[i + 1]!;
    // Une double, c'est une page de gauche et la page de droite qui lui fait
    // face. On ne juge que les doubles entièrement faites de pages d'étape.
    if (g.cote !== "gauche" || d.cote !== "droite") continue;
    if (g.role !== "etape" || d.role !== "etape") continue;

    const moyenne = Math.round(((g.remplissagePct + d.remplissagePct) / 2) * 10) / 10;
    // Une double qui porte une planche est dense par construction, et c'est
    // une rupture de rythme voulue : ni le plafond ni l'écart ne la jugent.
    // Le plancher, lui, la juge comme les autres.
    const avecPlanche = g.planche || d.planche;
    const tropVide = moyenne < seuils.doubleMinPct;
    const tropDense = !avecPlanche && moyenne > seuils.doubleMaxPct;
    if (tropVide || tropDense) {
      anomalies.push({
        page: g.page,
        regle: "double-page",
        gravite: "signal",
        message: tropVide
          ? `double ${g.page}-${d.page} à ${moyenne} % — minimum ${seuils.doubleMinPct} %.`
          : `double ${g.page}-${d.page} à ${moyenne} % — maximum ${seuils.doubleMaxPct} %.`,
      });
    } else if (
      !avecPlanche &&
      precedente !== null &&
      Math.abs(moyenne - precedente) > seuils.ecartMaxEntreDoublesPts
    ) {
      anomalies.push({
        page: g.page,
        regle: "double-page",
        gravite: "signal",
        message:
          `double ${g.page}-${d.page} : ${Math.round(Math.abs(moyenne - precedente))} points ` +
          `d'écart avec la double précédente — maximum ${seuils.ecartMaxEntreDoublesPts}.`,
      });
    }
    // Une planche n'entre pas dans la suite : la double d'après se compare à
    // la dernière double de récit, par-dessus elle.
    if (!avecPlanche) precedente = moyenne;
  }

  return anomalies;
}
