import { describe, expect, it } from "vitest";
import {
  mesurerGeometrie,
  mesurerPage,
  roleDepuisClasses,
  SEUILS,
  verifierPlancher,
  type ImageRGBA,
  type MesurePage,
} from "../src/services/remplissage.js";

/**
 * La mesure est calibrée, pas estimée : ces tests figent la calibration.
 *
 * Le premier est le plus important. Sans moyennage par blocs, le grain du
 * papier faisait monter une page blanche à 49 % de remplissage — la mesure
 * était inexploitable et le défaut invisible. S'il tombe, la mesure est
 * redevenue du bruit.
 */

const PAPIER = 244;

/** Une image RGBA unie, avec un grain pseudo-aléatoire d'amplitude `grain`. */
function page(
  largeur: number,
  hauteur: number,
  fond = PAPIER,
  grain = 0,
): ImageRGBA & { peindre: (x0: number, y0: number, x1: number, y1: number, l: number) => void } {
  const data = new Uint8ClampedArray(largeur * hauteur * 4);
  let germe = 1;
  const bruit = () => {
    germe = (germe * 1103515245 + 12345) % 2147483648;
    return ((germe / 2147483648) * 2 - 1) * grain;
  };
  for (let i = 0; i < largeur * hauteur; i += 1) {
    const l = Math.max(0, Math.min(255, fond + bruit()));
    data[i * 4] = l;
    data[i * 4 + 1] = l;
    data[i * 4 + 2] = l;
    data[i * 4 + 3] = 255;
  }
  const img = { width: largeur, height: hauteur, data };
  return {
    ...img,
    peindre(x0, y0, x1, y1, l) {
      for (let y = y0; y < y1; y += 1)
        for (let x = x0; x < x1; x += 1) {
          const p = (y * largeur + x) * 4;
          data[p] = l;
          data[p + 1] = l;
          data[p + 2] = l;
        }
    },
  };
}

describe("mesurerPage", () => {
  it("ne prend pas le grain du papier pour de l'encre", () => {
    // Le cas qui a cassé la première mesure : ±8 de luminance sur chaque
    // pixel, soit bien plus que le seuil d'écart au papier, mais qui s'annule
    // dès qu'on moyenne par blocs.
    const blanche = page(400, 560, PAPIER, 8);
    expect(mesurerPage(blanche).remplissagePct).toBeLessThan(2);
  });

  it("rend 0 % sur une page vide et ~100 % sur une photo pleine page", () => {
    expect(mesurerPage(page(400, 560)).remplissagePct).toBe(0);
    // Une vraie photo pleine page porte du détail : c'est lui qui la distingue
    // du papier, autant que sa teinte.
    const photo = page(400, 560, 90, 40);
    expect(mesurerPage(photo).remplissagePct).toBeGreaterThan(98);
  });

  it("limite connue : une page d'un seul ton uni se lit comme du papier", () => {
    // Le papier est estimé par le ton dominant de la page. Une page remplie
    // d'un aplat parfaitement uni n'a donc aucun ton de référence qui s'en
    // détache : elle mesure 0 %. Un aplat sans la moindre variation n'existe
    // pas dans un carnet — ni photo, ni texte, ni fond de carte n'y arrivent —
    // mais mieux vaut que ce soit écrit que découvert.
    const aplat = page(400, 560, 30);
    expect(mesurerPage(aplat).remplissagePct).toBe(0);
  });

  it("dit que le vide fait toute la hauteur d'une page blanche", () => {
    // Annoncer 0 laisserait croire qu'elle n'a pas de trou, alors qu'elle
    // n'est que ça.
    const m = mesurerPage(page(400, 560));
    expect(m.videInterieurPct).toBe(100);
    expect(m.basDePageVidePct).toBe(100);
  });

  it("compte la moitié d'une page couverte à moitié", () => {
    const p = page(400, 560);
    p.peindre(0, 0, 400, 280, 40);
    const m = mesurerPage(p);
    expect(m.remplissagePct).toBeGreaterThan(45);
    expect(m.remplissagePct).toBeLessThan(55);
    // Le contenu s'arrête au milieu : pas de trou intérieur, mais un bas vide.
    expect(m.videInterieurPct).toBeLessThan(2);
    expect(m.basDePageVidePct).toBeGreaterThan(45);
  });

  it("mesure le trou entre deux blocs, pas le blanc des bords", () => {
    // Le défaut type du carnet : quelques lignes en haut, un trou, un encart
    // collé en bas.
    const p = page(400, 560);
    p.peindre(20, 20, 380, 70, 40);
    p.peindre(20, 460, 380, 510, 40);
    const m = mesurerPage(p);
    // Le trou va de ~70 à ~460 sur 560, soit environ 70 % de la hauteur.
    expect(m.videInterieurPct).toBeGreaterThan(65);
    expect(m.videInterieurPct).toBeLessThan(75);
  });

  it("repère un déséquilibre gauche / droite", () => {
    const p = page(400, 560);
    p.peindre(10, 100, 180, 400, 40);
    expect(mesurerPage(p).encreGauchePct).toBeGreaterThan(90);

    const equilibree = page(400, 560);
    equilibree.peindre(20, 100, 380, 400, 40);
    const part = mesurerPage(equilibree).encreGauchePct;
    expect(part).toBeGreaterThan(45);
    expect(part).toBeLessThan(55);
  });

  it("ne dépend pas de la résolution", () => {
    const petite = page(400, 560);
    petite.peindre(0, 0, 400, 280, 40);
    const grande = page(800, 1120);
    grande.peindre(0, 0, 800, 560, 40);
    expect(Math.abs(mesurerPage(petite).remplissagePct - mesurerPage(grande).remplissagePct)).toBeLessThan(3);
  });
});

/**
 * Le décor ne comble pas un vide.
 *
 * Relevé sur le carnet recomposé de Gaëlle : les pages 14, 22 et 32 laissent
 * 29,9 % de hauteur vide sous leur dernier contenu et sont signalées ; la
 * page 23, **aussi vide qu'elles** au rendu, mesure 6,1 % parce qu'une rose
 * des vents s'est posée en bas à gauche. Les trois signalées n'étaient pas
 * les trois mauvaises : c'étaient les trois où aucun sticker n'avait atterri.
 */
describe("mesurerPage, le décor mis à part", () => {
  /** Une page remplie jusqu'à 60 %, et un sticker posé tout en bas. */
  const avecSticker = () => {
    const p = page(400, 800);
    p.peindre(40, 40, 360, 480, 20);
    p.peindre(40, 700, 110, 760, 20);
    return p;
  };
  /** La même, sans lui. */
  const sansSticker = () => {
    const p = page(400, 800);
    p.peindre(40, 40, 360, 480, 20);
    return p;
  };

  it("sans la page nue, un sticker fait taire le bas de page", () => {
    // Le défaut, tel qu'il était : la règle ne voit pas le vide qu'elle mesure.
    expect(mesurerPage(avecSticker()).basDePageVidePct).toBeLessThan(10);
  });

  it("avec elle, le vide se voit de nouveau", () => {
    const m = mesurerPage(avecSticker(), 1, "page page--day", sansSticker());
    expect(m.basDePageVidePct).toBeGreaterThan(35);
  });

  it("mais le sticker compte toujours au remplissage", () => {
    // Il occupe la page : la retirer du remplissage dirait qu'une page
    // décorée est plus vide qu'elle n'est.
    const entiere = mesurerPage(avecSticker());
    const m = mesurerPage(avecSticker(), 1, "page page--day", sansSticker());
    expect(m.remplissagePct).toBe(entiere.remplissagePct);
    expect(m.remplissagePct).toBeGreaterThan(mesurerPage(sansSticker()).remplissagePct);
  });

  it("vaut aussi pour un trou au milieu", () => {
    const trouee = page(400, 800);
    trouee.peindre(40, 40, 360, 200, 20);
    trouee.peindre(40, 600, 360, 760, 20);
    const bouche = page(400, 800);
    bouche.peindre(40, 40, 360, 200, 20);
    bouche.peindre(40, 380, 110, 440, 20);
    bouche.peindre(40, 600, 360, 760, 20);
    expect(mesurerPage(bouche).videInterieurPct).toBeLessThan(
      mesurerPage(trouee).videInterieurPct,
    );
    expect(mesurerPage(bouche, 1, "page page--day", trouee).videInterieurPct).toBe(
      mesurerPage(trouee).videInterieurPct,
    );
  });
});

describe("roleDepuisClasses", () => {
  it("lit le rôle et le côté posés par le gabarit", () => {
    expect(roleDepuisClasses("page page--colophon page--droite")).toEqual({
      role: "colophon",
      cote: "droite",
      planche: false,
    });
    expect(roleDepuisClasses("page page--day page--photos page--gauche")).toEqual({
      role: "etape",
      cote: "gauche",
      planche: true,
    });
    expect(roleDepuisClasses("page page--cover")).toEqual({
      role: "couverture",
      cote: null,
      planche: false,
    });
    expect(roleDepuisClasses("page page--back page--suite")).toEqual({
      role: "quatrieme",
      cote: null,
      planche: false,
    });
  });

  it("reconnaît une planche de photos", () => {
    // `page--photos` est ce qui distingue une planche d'une page de récit, et
    // c'est la seule chose qui dispense du contrôle de bas de page.
    expect(roleDepuisClasses("page page--day page--photos page--droite").planche).toBe(true);
    expect(roleDepuisClasses("page page--day page--droite").planche).toBe(false);
  });
});

describe("mesurerGeometrie", () => {
  // Un repère décalé : les rectangles sont dans le même espace que la page,
  // pas dans un repère local. Le vérifier ici évite une classe entière de
  // bugs d'un point.
  const PAGE = { x: 10, y: 20, largeur: 100, hauteur: 200 };

  it("voit une photo pleine page là où l'encre ne voit rien", () => {
    // Le cas qui justifie toute cette mesure. Une photo lisse couvre la page
    // de bord à bord ; la luminance la prend pour du papier et rend 0 %, ce
    // qui est sous le plancher dur et bloque une page pleine.
    const douce = page(827, 1169, 120, 0);
    douce.peindre(0, 0, 827, 1169, 120);
    expect(mesurerPage(douce, 1, "page page--day page--photos").remplissagePct).toBe(0);

    expect(mesurerGeometrie(PAGE, [{ x: 10, y: 20, largeur: 100, hauteur: 200 }])).toEqual({
      remplissagePct: 100,
      videInterieurPct: 0,
      basDePageVidePct: 0,
    });
  });

  it("prend l'union des photos, jamais leur somme", () => {
    // Deux tirages qui se chevauchent couvrent la page une fois. Les
    // additionner donnerait 120 %, ce qui ne veut rien dire.
    const gauche = { x: 10, y: 20, largeur: 60, hauteur: 200 };
    const droite = { x: 50, y: 20, largeur: 60, hauteur: 200 };
    expect(mesurerGeometrie(PAGE, [gauche, droite]).remplissagePct).toBe(100);
  });

  it("découpe ce qui déborde de la page", () => {
    // Une photo à fond perdu déborde volontairement : ce qui compte est ce
    // qui tombe sur la page.
    const debordante = { x: -40, y: -40, largeur: 400, hauteur: 400 };
    expect(mesurerGeometrie(PAGE, [debordante]).remplissagePct).toBe(100);
  });

  it("mesure le bas de page d'une planche d'album", () => {
    // Un seul tirage dans la moitié haute : la p.24 de `samples/layouts.json`
    // est de cette forme, et son bas vide est réel — c'est pour ça que la
    // règle de bas de page exempte les planches, quelle que soit la mesure.
    expect(mesurerGeometrie(PAGE, [{ x: 10, y: 20, largeur: 100, hauteur: 100 }])).toEqual({
      remplissagePct: 50,
      videInterieurPct: 0,
      basDePageVidePct: 50,
    });
  });

  it("lit le trou entre deux bandes", () => {
    const haut = { x: 10, y: 20, largeur: 100, hauteur: 40 };
    const bas = { x: 10, y: 140, largeur: 100, hauteur: 80 };
    expect(mesurerGeometrie(PAGE, [haut, bas])).toEqual({
      remplissagePct: 60,
      videInterieurPct: 40,
      basDePageVidePct: 0,
    });
  });

  it("ne prétend pas qu'une page sans photo est pleine", () => {
    // Sans rectangle, il n'y a rien à mesurer. Le script garde alors la
    // mesure à l'encre plutôt que cette réponse-là.
    expect(mesurerGeometrie(PAGE, [])).toEqual({
      remplissagePct: 0,
      videInterieurPct: 100,
      basDePageVidePct: 100,
    });
    // Un rectangle vide ne compte pas davantage.
    expect(
      mesurerGeometrie(PAGE, [{ x: 10, y: 20, largeur: 0, hauteur: 200 }]).remplissagePct,
    ).toBe(0);
  });
});

describe("verifierPlancher", () => {
  /** Une page d'étape ; impaire à gauche, paire à droite, comme le gabarit. */
  const m = (page: number, remplissage: number, extra: Partial<MesurePage> = {}): MesurePage => ({
    page,
    role: "etape",
    cote: page % 2 === 1 ? "gauche" : "droite",
    planche: false,
    mesurePar: "encre",
    remplissagePct: remplissage,
    videInterieurPct: 0,
    basDePageVidePct: 0,
    encreGauchePct: 50,
    ...extra,
  });

  it("ne dit rien d'un carnet régulier", () => {
    const pages = Array.from({ length: 10 }, (_, i) => m(i + 1, 38));
    expect(verifierPlancher(pages)).toEqual([]);
  });

  it("ne juge pas les pages de structure", () => {
    // Le colophon du gabarit mesure 2 % : vide par construction. Le signaler
    // apprendrait à ignorer l'outil.
    const pages = [
      m(1, 1, { role: "couverture", cote: null }),
      m(2, 2, { role: "colophon", cote: "droite" }),
      m(3, 9, { role: "intro", cote: "gauche" }),
      m(4, 5, { role: "quatrieme", cote: null }),
    ];
    expect(verifierPlancher(pages)).toEqual([]);
  });

  it("signale une page d'étape sous le plancher", () => {
    const anomalies = verifierPlancher([m(1, 40), m(2, 40), m(3, 7.8)]);
    expect(anomalies.filter((a) => a.regle === "plancher")).toHaveLength(1);
    expect(anomalies[0]!.page).toBe(3);
    expect(anomalies[0]!.message).toContain("7.8");
  });

  it("sépare l'indéfendable du discutable", () => {
    // 7,8 % est la page 11 du carnet de Gaëlle, 16,6 % est sa page 10. Les
    // traiter pareil obligerait à desserrer le seuil jusqu'à ne plus rien
    // attraper.
    expect(verifierPlancher([m(1, 7.8)])[0]!.gravite).toBe("bloquant");
    expect(verifierPlancher([m(1, 16.6)])[0]!.gravite).toBe("signal");

    expect(verifierPlancher([m(1, 40, { videInterieurPct: 55.8 })])[0]!.gravite).toBe("bloquant");
    expect(verifierPlancher([m(1, 40, { videInterieurPct: 20 })])[0]!.gravite).toBe("signal");
  });

  it("laisse passer la page la plus maigre que le gabarit assume", () => {
    // Page 4 de `samples/showcase.json` : 20,3 % de remplissage en profil
    // print, 21,7 % en preview — et la page 5 du même échantillon, 21,4 puis
    // 31,5 %. Un plancher qui sonne sur une lecture et pas sur l'autre ferait
    // dépendre son verdict de la teinte du papier.
    for (const lecture of [20.3, 21.7, 21.4, 31.5]) {
      expect(verifierPlancher([m(1, lecture)]).filter((a) => a.regle === "plancher")).toEqual([]);
    }
    // Et il reste au-dessus de la page 10 du carnet de Gaëlle.
    expect(verifierPlancher([m(1, 16.62)]).some((a) => a.regle === "plancher")).toBe(true);
  });

  it("signale une page qui s'arrête en route", () => {
    // La page 29 du carnet de Gaëlle : 20,4 % de remplissage et 2,6 % de vide
    // intérieur — rien d'anormal aux deux premières bornes depuis que le
    // plancher est à 18 % — mais sa moitié basse est vide à 53,3 %.
    const p29 = m(1, 20.4, { videInterieurPct: 2.6, basDePageVidePct: 53.3 });
    expect(verifierPlancher([p29]).filter((a) => a.regle === "plancher")).toEqual([]);
    expect(verifierPlancher([p29]).filter((a) => a.regle === "vide-interieur")).toEqual([]);
    const bas = verifierPlancher([p29]).filter((a) => a.regle === "bas-de-page");
    expect(bas).toHaveLength(1);
    expect(bas[0]!.gravite).toBe("bloquant");
    expect(bas[0]!.message).toContain("53.3");
  });

  it("laisse passer le bas de page d'une mise en page saine", () => {
    // Plus haut bas de page vide des quatre échantillons du dépôt, planches
    // exclues : 21,3 % (p.4 de `showcase.json`). Sur le carnet de Gaëlle, le
    // groupe normal plafonne à 23 %. Entre 23 et 53 il n'y a rien : 25 se pose
    // dans ce creux.
    for (const bas of [0, 10.2, 20.8, 21.3, 23]) {
      expect(
        verifierPlancher([m(1, 40, { basDePageVidePct: bas })]).filter(
          (a) => a.regle === "bas-de-page",
        ),
      ).toEqual([]);
    }
    // 27 % est la page 51 du carnet : discutable, pas indéfendable.
    const p51 = verifierPlancher([m(1, 30.7, { basDePageVidePct: 27 })]).filter(
      (a) => a.regle === "bas-de-page",
    );
    expect(p51).toHaveLength(1);
    expect(p51[0]!.gravite).toBe("signal");
  });

  it("ne juge pas le bas de page d'une planche de photos", () => {
    // La p.24 de `samples/layouts.json` laisse 31,5 % de hauteur vide sous sa
    // photo, la p.26 40,6 %. Les deux sont justes : une planche n'a rien à
    // dire sous sa dernière image. La condamner apprendrait à ignorer l'outil.
    for (const bas of [31.5, 40.6, 100]) {
      expect(
        verifierPlancher([m(1, 36.6, { basDePageVidePct: bas, planche: true })]).filter(
          (a) => a.regle === "bas-de-page",
        ),
      ).toEqual([]);
    }
    // La même page sans la classe `page--photos` est bien reprise.
    expect(
      verifierPlancher([m(1, 36.6, { basDePageVidePct: 40.6 })]).some(
        (a) => a.regle === "bas-de-page",
      ),
    ).toBe(true);
  });

  it("ne bloque jamais sur un déséquilibre ou une double page", () => {
    // Ces deux-là tiennent du jugement éditorial : on les montre, on n'arrête
    // pas la chaîne pour eux.
    const anomalies = [
      ...verifierPlancher([m(1, 40, { encreGauchePct: 80 })]),
      ...verifierPlancher([m(1, 14), m(2, 10)]).filter((a) => a.regle === "double-page"),
    ];
    expect(anomalies).not.toHaveLength(0);
    expect(anomalies.every((a) => a.gravite === "signal")).toBe(true);
  });

  it("signale un trou trop large", () => {
    const anomalies = verifierPlancher([m(1, 40, { videInterieurPct: 55.8 })]);
    expect(anomalies.some((a) => a.regle === "vide-interieur")).toBe(true);
  });

  it("forme les doubles par gauche puis droite, pas par parité de numéro", () => {
    // Une double creuse : (1 gauche, 2 droite).
    const creuse = verifierPlancher([m(1, 14), m(2, 10)]);
    expect(creuse.some((a) => a.regle === "double-page" && a.message.includes("double 1-2"))).toBe(
      true,
    );
    // Deux pages de droite qui se suivent ne forment pas une double.
    const pasUneDouble = verifierPlancher([
      m(1, 14, { cote: "droite" }),
      m(2, 10, { cote: "droite" }),
    ]);
    expect(pasUneDouble.some((a) => a.regle === "double-page")).toBe(false);
  });

  it("signale une marche trop raide entre deux doubles", () => {
    const marche = verifierPlancher([m(1, 30), m(2, 30), m(3, 54), m(4, 54)]);
    expect(marche.some((a) => a.regle === "double-page" && a.message.includes("écart"))).toBe(true);
  });

  it("ne reproche pas sa densité à une double qui porte une planche", () => {
    // Les quatre doubles du dépôt au-dessus de l'ancien plafond portaient
    // toutes une planche. `showcase` 7-8 est la plus parlante : une page de
    // récit à 42,2 % face à une planche à 82,5 %, soit une double voulue.
    const avec = [m(1, 42.2), m(2, 82.5, { planche: true })];
    expect(verifierPlancher(avec).filter((a) => a.regle === "double-page")).toEqual([]);

    // La même densité sans planche reste signalée : deux pages de récit à ras
    // bord, ce qu'aucun des deux carnets ne produit.
    const sans = verifierPlancher([m(1, 42.2), m(2, 82.5)]).filter((a) => a.regle === "double-page");
    expect(sans).toHaveLength(1);
    expect(sans[0]!.message).toContain("maximum 60 %");
  });

  it("laisse passer la double la plus dense sans planche des deux carnets", () => {
    // 46,5 % est `layouts` 15-16 ; 54,7 % est la double 14-15 du carnet de
    // Gaëlle (59,3 / 50,0), dense mais saine. 55 ne lui laissait que trois
    // dixièmes de marge, pour une mesure qui dérive de plusieurs points selon
    // le profil de rendu.
    for (const [gauche, droite] of [
      [47.2, 45.8],
      [59.34, 49.96],
      [59.12, 49.57],
    ] as const) {
      expect(
        verifierPlancher([m(1, gauche), m(2, droite)]).filter((a) => a.regle === "double-page"),
      ).toEqual([]);
    }
  });

  it("juge quand même une planche vide", () => {
    // Le plancher des doubles s'applique à tout le monde : une planche sous
    // 28 % est une planche vide, et c'est un vrai défaut.
    const creuse = verifierPlancher([m(1, 10, { planche: true }), m(2, 10, { planche: true })]);
    const double = creuse.filter((a) => a.regle === "double-page");
    expect(double).toHaveLength(1);
    expect(double[0]!.message).toContain("minimum 28 %");
  });

  it("enjambe la planche pour mesurer le rythme", () => {
    // Une planche est une rupture de rythme : c'est sa fonction. La double
    // qui la suit se compare à la dernière double de récit, pas à elle.
    const planche = { planche: true };
    const avec = [m(1, 30), m(2, 30), m(3, 84, planche), m(4, 84, planche), m(5, 36), m(6, 36)];
    expect(verifierPlancher(avec).filter((a) => a.regle === "double-page")).toEqual([]);

    // Sans les planches, la même suite sonne deux fois : 84 dépasse le
    // plafond, et la double d'après accuse 48 points d'écart avec elle.
    const sans = [m(1, 30), m(2, 30), m(3, 84), m(4, 84), m(5, 36), m(6, 36)];
    expect(verifierPlancher(sans).filter((a) => a.regle === "double-page")).toHaveLength(2);
  });

  it("laisse passer un penchant normal, signale un vrai déséquilibre", () => {
    // 60 % arrive sur une mise en page saine du gabarit ; 76 % est le cas de
    // la page 17 du carnet de Gaëlle.
    const normal = verifierPlancher([m(1, 40, { encreGauchePct: 60 })]);
    expect(normal.some((a) => a.regle === "equilibre")).toBe(false);
    for (const part of [76, 18]) {
      expect(
        verifierPlancher([m(1, 40, { encreGauchePct: part })]).some((a) => a.regle === "equilibre"),
      ).toBe(true);
    }
  });

  it("accepte des seuils desserrés", () => {
    const pages = [m(1, 15), m(2, 15)];
    expect(verifierPlancher(pages).length).toBeGreaterThan(0);
    expect(verifierPlancher(pages, { ...SEUILS, plancherPct: 10, doubleMinPct: 10 })).toEqual([]);
  });
});
