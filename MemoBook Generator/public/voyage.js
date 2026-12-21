/*
 * Le voyage tel que les récits le racontent : l'itinéraire, les trajets et
 * leurs moyens de transport, et les chiffres qui en découlent — kilomètres
 * parcourus, pays et villes visités.
 *
 * Tout vient de l'analyse d'étape (`consigneAnalyseEtape`, `partage.js`) :
 *
 * - `lieu` et `lieux` : les endroits où le récit emmène le voyageur, avec leur
 *   `genre` (une ville ou un village, une île, ou un site : une plage, un musée) ;
 * - `trajets` : les déplacements racontés, avec leur départ, leur arrivée et
 *   leur `mode` — avion, bateau ou terre.
 *
 * Ce fichier ne touche ni au DOM ni au réseau : `backend/test/voyageAtelier.test.ts`
 * le teste tel quel.
 */
(function (racine) {
  "use strict";

  const RAYON_TERRE_KM = 6371.0088;
  /**
   * Un trajet par la route ou le rail n'est pas une ligne droite : 1,3 fois le
   * vol d'oiseau, l'ordre de grandeur relevé sur les réseaux routiers
   * européens. L'avion et le bateau se comptent à vol d'oiseau.
   */
  const DETOUR_TERRE = 1.3;
  /**
   * Les moyens de transport qu'un récit peut nommer, et la **famille de
   * tracé** de chacun — les trois seules façons de relier deux points sur la
   * carte, dont dépendent aussi les kilomètres (`DETOUR_TERRE`).
   *
   * Le mode reste plus précis que sa famille (Hugo, 07/12/2026) : à pied, en
   * train et en voiture, ce n'était qu'une même droite pleine. C'est ce qui
   * permet à la marche et au rail d'avoir leur trait, et c'est la matière des
   * comportements plus fins à venir — le bateau qui contourne les terres, la
   * voiture qui suit les routes.
   */
  const FAMILLE_DU_MODE = {
    avion: "avion",
    bateau: "bateau",
    train: "terre",
    voiture: "terre",
    bus: "terre",
    velo: "terre",
    pied: "terre",
    metro: "terre",
    terre: "terre",
  };
  const MODES = Object.keys(FAMILLE_DU_MODE);

  /** La famille de tracé d'un mode : `avion`, `bateau` ou `terre`. */
  const familleDe = (mode) => FAMILLE_DU_MODE[mode] || null;

  const normaliser = (t) =>
    String(t || "")
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .split(",")[0]
      .trim();

  /** Un lieu exploitable : un nom, un pays ISO, des coordonnées qui ne sont pas l'origine par défaut. */
  function lieuValide(lieu) {
    if (!lieu) return null;
    const lat = Number(lieu.lat);
    const lon = Number(lieu.lon);
    const pays = String(lieu.pays || "").toUpperCase();
    const nom = String(lieu.nom || "").trim();
    if (!nom || !/^[A-Z]{2}$/.test(pays) || !Number.isFinite(lat) || !Number.isFinite(lon)) return null;
    if (lat === 0 && lon === 0) return null;
    if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
    const genre = ["ville", "ile", "site"].includes(lieu.genre) ? lieu.genre : null;
    return { nom, pays, lat, lon, genre };
  }

  /**
   * Le moyen de transport nommé par le récit, ramené à un mode connu.
   *
   * L'ordre des règles compte : « navette maritime » est un bateau avant
   * d'être une navette, et un « camping-car » une voiture avant d'être un
   * car. Un mot qu'aucune règle ne reconnaît ne devient pas « terre » par
   * défaut — il vaut mieux ne rien dire du trajet que le dire faux.
   */
  function modeDe(valeur) {
    const v = normaliser(valeur);
    if (MODES.includes(v)) return v;
    if (/avion|vol|aerien/.test(v)) return "avion";
    if (/bateau|ferry|ferr|navette maritime|voilier|catamaran|croisiere|paquebot/.test(v)) return "bateau";
    if (/train|rail|tgv|\bter\b|intercite/.test(v)) return "train";
    if (/metro|tram|funiculaire|telepherique/.test(v)) return "metro";
    if (/velo|bicyclette|bike/.test(v)) return "velo";
    if (/pied|marche|randonnee|rando|trek/.test(v)) return "pied";
    if (/camping[ -]?car|\bvan\b|voiture|taxi|scooter|moto|route|terre/.test(v)) return "voiture";
    if (/bus|autocar|car\b|navette/.test(v)) return "bus";
    return null;
  }

  /** Distance orthodromique, en kilomètres. */
  function distanceKm(a, b) {
    const rad = Math.PI / 180;
    const dLat = (b.lat - a.lat) * rad;
    const dLon = (b.lon - a.lon) * rad;
    const h =
      Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
    return 2 * RAYON_TERRE_KM * Math.asin(Math.min(1, Math.sqrt(h)));
  }

  /**
   * Le point de départ du voyage — la maison, l'aéroport de départ : le
   * départ du premier trajet raconté, s'il n'est pas lui-même un lieu de
   * l'étape. Il compte dans les kilomètres, pas parmi les lieux visités.
   */
  function domicile(etapes) {
    for (const etape of etapes) {
      const analyse = etape.analyse || {};
      const premier = (analyse.trajets || []).map((t) => lieuValide(t?.depart)).find(Boolean);
      if (!premier) continue;
      const cle = normaliser(premier.nom);
      const dansLEtape = [analyse.lieu, ...(analyse.lieux || [])].some((l) => normaliser(l?.nom) === cle);
      return dansLEtape ? null : cle;
    }
    return null;
  }

  /**
   * **Un déplacement annulé n'est pas un trajet** (Paul, 20/12/2026). Le jour
   * 3 du carnet de Gaëlle dit « notre excursion à Monaco a été annulée, alors
   * plus rien ne presse », et son analyse comptait quand même un trajet
   * Savone → Monaco en bateau : 107 km et un pays de trop sur la quatrième et
   * dans l'atelier. La consigne d'analyse le dit maintenant
   * (`consigneAnalyseEtape`, `partage.js`), mais une analyse déjà faite est
   * gardée dans le fichier d'avancement : c'est donc ici qu'on la corrige.
   *
   * Un lieu d'arrivée (ou un lieu secondaire) que le récit ne nomme **que**
   * dans une proposition qui dit l'annulation sort de l'analyse ; nommé
   * ailleurs sans elle, il reste. On découpe en propositions (ponctuation,
   * « mais », « puis », « et ») : « le spectacle a été annulé, mais on a vu
   * Monaco » garde Monaco. Le lieu principal de l'étape ne sort jamais. Dans
   * le doute, on garde : un trajet de trop se voit moins qu'un trajet perdu.
   */
  const ANNULATION =
    /\b(annul\w*|cancel+ed|tombee?s? a l'eau|n'(a|ont) pas eu lieu|pas pu (aller|partir|nous rendre|se rendre|y aller|debarquer|descendre|faire escale|visiter)|(ne sommes|ne suis|n'est|ne sont) pas (alle|descendu)e?s?)\b/;

  const sansAccents = (t) =>
    String(t || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[’`]/g, "'");

  /** Le lieu `nom` n'apparaît-il dans `texte` que dans des propositions qui disent l'annulation ? */
  function lieuAnnule(nom, texte) {
    const cle = sansAccents(nom).split(",")[0].trim();
    if (cle.length < 3) return false;
    const motif = new RegExp(`(^|[^a-z0-9])${cle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^a-z0-9]|$)`);
    const propositions = sansAccents(texte)
      .split(/[.!?…;:,\n]+|\s(?:mais|puis|et|ensuite)\s/)
      .filter((p) => motif.test(p));
    return propositions.length > 0 && propositions.every((p) => ANNULATION.test(p));
  }

  /**
   * L'analyse d'une étape sans les trajets ni les lieux que son récit dit
   * annulés (`lieuAnnule`). Rend l'analyse telle quelle quand rien n'est à ôter.
   */
  function sansLieuxAnnules(analyse, texte) {
    if (!analyse || !texte) return analyse;
    const principal = normaliser(analyse.lieu?.nom);
    const annule = (l) => Boolean(l?.nom) && normaliser(l.nom) !== principal && lieuAnnule(l.nom, texte);
    const trajets = (analyse.trajets || []).filter((t) => !annule(t?.arrivee));
    const lieux = (analyse.lieux || []).filter((l) => !annule(l));
    if (trajets.length === (analyse.trajets || []).length && lieux.length === (analyse.lieux || []).length) return analyse;
    return { ...analyse, trajets, lieux };
  }

  /** Les trajets racontés, dans l'ordre des étapes puis du récit. */
  function trajetsDuVoyage(etapes) {
    const trajets = [];
    for (const etape of etapes) {
      for (const t of etape.analyse?.trajets || []) {
        const depart = lieuValide(t?.depart);
        const arrivee = lieuValide(t?.arrivee);
        if (!depart || !arrivee || normaliser(depart.nom) === normaliser(arrivee.nom)) continue;
        trajets.push({ depart, arrivee, mode: modeDe(t.mode) });
      }
    }
    return trajets;
  }

  /**
   * Les lieux visités, dans l'ordre de visite : pour chaque étape, les
   * arrivées de ses trajets, puis son lieu principal, puis les autres lieux de
   * son récit. Le point de départ du premier trajet (la maison, l'aéroport du
   * départ) n'est pas un lieu visité : il compte dans les kilomètres, pas sur
   * la carte.
   *
   * Chaque lieu porte `mode`, le moyen de transport qui y a mené quand le
   * récit le dit, et `revisite` quand le voyageur y revient.
   */
  function itineraire(etapes) {
    const ordre = [];
    const vus = new Set();
    const maison = domicile(etapes);
    for (const etape of etapes) {
      const analyse = etape.analyse || {};
      const arrivees = new Map();
      const candidats = [];
      for (const t of analyse.trajets || []) {
        const arrivee = lieuValide(t?.arrivee);
        const depart = lieuValide(t?.depart);
        if (!arrivee || (depart && normaliser(depart.nom) === normaliser(arrivee.nom))) continue;
        arrivees.set(normaliser(arrivee.nom), modeDe(t.mode));
        candidats.push(arrivee);
      }
      const principal = lieuValide(analyse.lieu);
      if (principal) candidats.push(principal);
      for (const l of analyse.lieux || []) {
        const v = lieuValide(l);
        if (v) candidats.push(v);
      }
      for (const lieu of candidats) {
        const cle = normaliser(lieu.nom);
        // La maison n'est pas un lieu visité : le retour y mène, la carte s'arrête avant.
        if (maison && cle === maison) continue;
        // Deux fois de suite le même lieu n'est pas un déplacement. Mais la
        // seconde mention dit parfois ce qu'il est : l'arrivée d'un trajet n'a
        // pas de genre, le lieu de l'étape qui la suit en a un.
        const dernier = ordre[ordre.length - 1];
        if (dernier && normaliser(dernier.nom) === cle) {
          dernier.genre ||= lieu.genre || null;
          continue;
        }
        // Le genre se garde d'une mention à l'autre : un lieu nommé deux fois
        // n'est pas toujours qualifié deux fois.
        const deja = ordre.find((l) => normaliser(l.nom) === cle);
        ordre.push({
          ...lieu,
          genre: lieu.genre || deja?.genre || null,
          mode: arrivees.has(cle) ? arrivees.get(cle) : null,
          revisite: vus.has(cle),
        });
        vus.add(cle);
      }
    }
    return ordre;
  }

  /** La part de la jambe qu'un trajet raconté doit couvrir pour l'expliquer. */
  const PART_DE_LA_JAMBE = 1 / 3;

  /**
   * Les lieux de séjour, dans l'ordre : le lieu principal de chaque étape — la
   * ville, ou l'île pour un voyage d'île en île —, sans les sites visités en
   * chemin (une plage, un musée, un village d'excursion), ni les escales de
   * transit, ni la maison. C'est ce que montre la carte de la quatrième de
   * couverture : « Paros, Naxos, Ios, Mykonos », pas chaque plage.
   *
   * Chaque lieu porte :
   *
   * - `mode`, le moyen de transport qui y a mené, cherché dans les trajets de
   *   son étape puis de l'étape d'avant (on raconte souvent le ferry du soir à
   *   la fin de la journée précédente) ;
   * - `raconte`, vrai quand le récit raconte cette arrivée ;
   * - `deduit`, quand le moyen de transport vient de `resterABord` et non du
   *   récit ;
   * - `etape`, le rang de l'étape qui ouvre le séjour.
   *
   * **Un trajet n'explique une arrivée que s'il vient d'ailleurs** : au moins
   * le tiers de la jambe depuis le séjour d'avant (`PART_DE_LA_JAMBE`). « Du
   * port au centre de Cadix, à pied » arrive bien à Cadix, mais ce n'est pas
   * ainsi qu'on est venu de Lisbonne — au dos du carnet de Gaëlle (Hugo,
   * 09/12/2026), ces 350 km étaient tracés au pointillé de la marche.
   */
  function lieuxDeSejour(etapes) {
    const maison = domicile(etapes);
    const ordre = [];
    etapes.forEach((etape, i) => {
      const lieu = lieuValide(etape.analyse?.lieu);
      if (!lieu) return;
      const cle = normaliser(lieu.nom);
      const precedent = ordre[ordre.length - 1] || null;
      if ((maison && cle === maison) || (precedent && normaliser(precedent.nom) === cle)) return;
      const jambe = precedent ? distanceKm(precedent, lieu) : 0;
      const arriveeA = (analyse) => {
        const t = (analyse?.trajets || []).find((x) => {
          if (normaliser(x?.arrivee?.nom) !== cle) return false;
          const depart = lieuValide(x?.depart);
          return !depart || distanceKm(depart, lieu) >= jambe * PART_DE_LA_JAMBE;
        });
        return t ? modeDe(t.mode) : undefined;
      };
      const ici = arriveeA(etape.analyse);
      const avant = arriveeA(etapes[i - 1]?.analyse);
      ordre.push({
        ...lieu,
        mode: ici ?? avant ?? null,
        raconte: ici !== undefined || avant !== undefined,
        revisite: ordre.some((l) => normaliser(l.nom) === cle),
        etape: i,
      });
    });
    return resterABord(ordre);
  }

  /**
   * **Une croisière ne raconte pas chaque traversée.** Quand le récit ne
   * raconte, d'un séjour à l'autre, que des trajets en bateau — et au moins
   * deux —, les jambes qu'il tait se font en bateau elles aussi : on est resté
   * à bord. Elles portent `deduit`, et une carte ne les trace en mer que si la
   * mer relie leurs deux bouts.
   *
   * Une seule jambe racontée autrement (une voiture louée, un vol), et rien
   * n'est déduit : ce n'est plus une croisière, et on ne devine pas. La
   * première arrivée ne compte pas — on vient de la maison, pas d'une escale.
   *
   * Au dos du carnet de Gaëlle (Hugo, 09/12/2026), deux traversées racontées
   * sur huit : les six autres coupaient l'Espagne et le Portugal en ligne
   * droite, au trait plein de la route.
   */
  function resterABord(sejours) {
    const connues = sejours.slice(1).filter((l) => l.mode);
    if (connues.length < 2 || connues.some((l) => l.mode !== "bateau")) return sejours;
    return sejours.map((l, i) => (i && !l.mode ? { ...l, mode: "bateau", deduit: true } : l));
  }

  /**
   * **Une croisière** : au moins trois séjours, et d'un séjour à l'autre rien
   * que le bateau — raconté, ou gardé pour les traversées tues
   * (`resterABord`). La première arrivée ne compte pas : on vient de la
   * maison. `sejours` : ce que rend `lieuxDeSejour`.
   */
  function estUneCroisiere(sejours) {
    return (sejours || []).length >= 3 && sejours.slice(1).every((l) => l.mode === "bateau");
  }

  /**
   * Les chiffres du voyage tirés des récits :
   *
   * - `km` : la somme des trajets racontés — à vol d'oiseau pour l'avion et le
   *   bateau, 1,3 fois pour la terre — **et des jambes que le récit tait**,
   *   d'un séjour au suivant, à vol d'oiseau elles aussi ; arrondie au
   *   kilomètre. `null` quand il n'y a ni trajet raconté ni deux séjours.
   *   D'un séjour à l'autre le voyageur a bien fait la route, qu'il la raconte
   *   ou non : la ligne droite en est le plancher, pas une invention. Le dos
   *   du carnet de Gaëlle (Hugo, 09/12/2026) annonçait 1 145 km pour une
   *   croisière qui en fait plus de 4 000 — le récit n'en racontait que deux
   *   traversées. `jambesTues` dit combien de jambes sont comptées ainsi ;
   * - `pays` et `villes` : les pays et les villes (ou villages) distincts où le
   *   récit emmène le voyageur. Une plage ou un musée est un lieu, pas une
   *   ville.
   */
  function chiffresDuVoyage(etapes) {
    const trajets = trajetsDuVoyage(etapes);
    const visites = itineraire(etapes);
    const sejours = lieuxDeSejour(etapes);
    const tues = sejours.flatMap((l, i) => (i && !l.raconte ? [{ depart: sejours[i - 1], arrivee: l, mode: l.mode }] : []));
    const jambes = [...trajets, ...tues];
    const km = jambes.length
      ? Math.round(
          jambes.reduce(
            (total, t) => total + distanceKm(t.depart, t.arrivee) * (familleDe(t.mode) === "terre" ? DETOUR_TERRE : 1),
            0,
          ),
        )
      : null;
    const pays = [...new Set(visites.map((l) => l.pays))];
    const villes = [
      ...new Map(visites.filter((l) => l.genre === "ville").map((l) => [normaliser(l.nom), l.nom])).values(),
    ];
    const analysees = etapes.filter((e) => e.analyse).length;
    return { km, pays, villes, trajets: trajets.length, jambesTues: tues.length, analysees, etapes: etapes.length };
  }

  /** « 22k », « 1 250 », « 640 » : le nombre tel qu'il tient dans une case de la quatrième. */
  function nombreCourt(n) {
    if (n === null || n === undefined) return "—";
    if (n >= 10000) return `${Math.round(n / 1000)}k`;
    return new Intl.NumberFormat("fr-FR").format(n);
  }

  const api = {
    lieuValide,
    modeDe,
    familleDe,
    distanceKm,
    domicile,
    trajetsDuVoyage,
    itineraire,
    lieuxDeSejour,
    estUneCroisiere,
    chiffresDuVoyage,
    nombreCourt,
    normaliser,
    lieuAnnule,
    sansLieuxAnnules,
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else racine.Voyage = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
