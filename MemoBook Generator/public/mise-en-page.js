/*
 * Mise en page des étapes — l'équivalent, dans l'atelier, de l'Agent Mise en
 * page de l'app.
 *
 * L'atelier ne lit pas `LAYOUT_KB.md` : ses règles y sont recopiées ici, en
 * code. Ce fichier ne touche ni au DOM ni au réseau, pour être testé tel quel
 * depuis la suite du back-end (`backend/test/miseEnPageAtelier.test.ts`).
 *
 * Le chemin, étape par étape (`composerJours`) :
 *
 * 1. le récit est découpé en paragraphes de taille S au plus, puis en pages
 *    (`pagesDeRecit`) ;
 * 2. chaque photo va sur la page du passage qu'elle illustre, et les photos
 *    d'une même scène restent ensemble (`affecterPhotos`) — d'après l'analyse
 *    d'étape faite par le modèle, à défaut dans l'ordre du voyage ;
 * 3. une étape qui arrive dans un nouveau lieu ouvre un chapitre, sur une
 *    carte (`layout_chapter_map`) cadrée sur la zone que les récits
 *    parcourent dans le pays (`cadreDuVoyage`) ;
 * 4. puis, sur tout le carnet, deux pages qui se font face ne gardent jamais
 *    la même composition (`varierDoublesPages`) ;
 * 5. si le carnet a ses fun facts allumés, les encarts proposés par l'analyse
 *    se posent, un toutes les trois pages au plus (`placerEncarts`) ;
 * 6. enfin chaque photo prend l'emplacement qui la rogne le moins
 *    (`placerPhotos`).
 *
 * Règles et chiffres : `templates/travel-journal/LAYOUT_KB.md`.
 */
(function (racine) {
  "use strict";

  // Les trajets racontés et leurs moyens de transport (`voyage.js`).
  const Voyage = typeof module !== "undefined" && module.exports ? require("./voyage.js") : racine.Voyage;

  // Le barème, pour une seule chose : savoir si un encart redit le récit qu'il
  // surplombe. `validateur-payload.js` est généré depuis `payloadValidator.ts`
  // et `index.html` le charge avant ce fichier. Le composeur refuse ainsi
  // exactement ce que le validateur refuserait, sans recompter de son côté.
  const Validateur =
    typeof module !== "undefined" && module.exports
      ? require("./validateur-payload.js")
      : racine.ValidateurPayload;

  /** Le moyen de transport qui a mené à `nom` pendant l'étape, si le récit le raconte. */
  function modeArrivee(analyse, nom) {
    const cle = normaliser(nom);
    const trajet = (analyse?.trajets || []).find((t) => normaliser(t?.arrivee?.nom) === cle);
    return trajet ? Voyage.modeDe(trajet.mode) : null;
  }

  /**
   * Un paragraphe ne dépasse jamais la taille S du barème (379 signes) : c'est la
   * limite que `payloadValidator.ts` applique au carnet, et au-delà c'est un mur
   * de texte quelle que soit la taille de l'étape.
   */
  const SIGNES_PAR_PARAGRAPHE = 379;

  /**
   * Coupe une phrase trop longue pour un paragraphe. Un vocal transcrit en donne
   * souvent : 1 300 signes sans un point, que le découpage par phrases laissait
   * d'un bloc et qui débordaient de la page. On coupe sur la dernière virgule
   * avant la limite, à défaut sur le dernier espace — jamais au milieu d'un mot,
   * et aucun mot n'est perdu.
   */
  function couperPhrase(phrase, maxSignes) {
    const morceaux = [];
    let reste = phrase;
    while (reste.length > maxSignes) {
      const tete = reste.slice(0, maxSignes + 1);
      let coupe = tete.lastIndexOf(", ");
      if (coupe < maxSignes / 2) coupe = tete.lastIndexOf(" ");
      else coupe += 1;
      if (coupe <= 0) coupe = maxSignes;
      morceaux.push(reste.slice(0, coupe).trim());
      reste = reste.slice(coupe).trim();
    }
    if (reste) morceaux.push(reste);
    return morceaux;
  }

  /** Découpe un récit en paragraphes qui tiennent dans une page du carnet. */
  function enParagraphes(texte, maxSignes = SIGNES_PAR_PARAGRAPHE) {
    const phrases = String(texte || "")
      .replace(/\s+/g, " ")
      .trim()
      .split(/(?<=[.!?…])\s+/)
      .filter(Boolean)
      .flatMap((phrase) => couperPhrase(phrase, maxSignes));
    const paragraphes = [];
    let courant = "";
    for (const phrase of phrases) {
      if (!courant) courant = phrase;
      else if (courant.length + 1 + phrase.length <= maxSignes) courant += ` ${phrase}`;
      else {
        paragraphes.push(courant);
        courant = phrase;
      }
    }
    if (courant) paragraphes.push(courant);
    return paragraphes;
  }

  const echapperHtml = (t) =>
    String(t || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

  /**
   * Les espaces qu'une ligne ne doit pas couper (Paul, 19/12/2026 : sur le
   * carnet de Gaëlle, une ligne commençait par « : sept à trois pour moi »).
   * Le récit arrive avec des espaces ordinaires — 41 devant une ponctuation
   * double dans ce carnet, aucune insécable —, et le navigateur coupe où il
   * veut : avant `: ; ! ? » % €`, après `«`, entre un nombre et son unité
   * (« 1,7 m »), dans un millier (« 1 250 »).
   *
   * L'espace insécable ordinaire (U+00A0), pas la fine (U+202F) : toutes les
   * polices du gabarit savent la dessiner. La longueur du texte ne change pas.
   */
  const INSECABLE = "\u00a0";
  const typographie = (texte) =>
    String(texte ?? "")
      .replace(/[ \u202f\u00a0]+(?=[:;!?»%€])/g, INSECABLE)
      .replace(/«[ \u202f\u00a0]+/g, `«${INSECABLE}`)
      .replace(/(\d) (?=(?:mm|cm|km|m|kg|g|l|h|min|°C|°)(?![\p{L}\d]))/gu, `$1${INSECABLE}`)
      .replace(/(\d) (?=\d{3}(?!\d))/g, `$1${INSECABLE}`);

  /*
   * **Le prénom de qui raconte voyage dans son paragraphe** (T337-E). Quand un
   * carnet a plusieurs voix, le serveur pose un prénom au-dessus d'un
   * paragraphe (T317). Donné ici comme un paragraphe de plus, il s'imprimait
   * comme du récit, pouvait rester seul en bas d'une page et coupait des
   * phrases en deux. Il ouvre donc son paragraphe, entre deux signes
   * invisibles, rallongé à la place qu'il prend sur la page — sa ligne et la
   * ligne vide qui suit : toutes les mesures d'ici se font sur la longueur du
   * texte, et le comptent sans le savoir. `paragraphesEnHtml` le ressort dans
   * la classe que le gabarit dessine.
   */
  const BORNE_VOIX = "\u2063";
  const ESPACE_VOIX = "\u2064";
  const LONGUEUR_VOIX = 100;
  const VOIX_EN_TETE = new RegExp(`^${BORNE_VOIX}([^${BORNE_VOIX}]+)${BORNE_VOIX}+`);

  /** Le paragraphe, ouvert par le prénom de qui raconte. */
  const avecLaVoix = (prenom, texte) =>
    `${BORNE_VOIX}${String(prenom).trim().replace(/\s/g, ESPACE_VOIX)}`.padEnd(LONGUEUR_VOIX - 1, BORNE_VOIX) + BORNE_VOIX + texte;

  /** Ce que le prénom prend au début d'un paragraphe : 0 quand il n'y en a pas. */
  const longueurDeLaVoix = (texte) => VOIX_EN_TETE.exec(texte)?.[0].length ?? 0;

  const paragraphesEnHtml = (paragraphes) =>
    paragraphes
      .map((t) => {
        const voix = VOIX_EN_TETE.exec(t);
        const prenom = voix ? `<p class="mb-note__qui">${echapperHtml(voix[1].replaceAll(ESPACE_VOIX, " "))}</p>` : "";
        return `${prenom}<p>${echapperHtml(typographie(voix ? t.slice(voix[0].length) : t))}</p>`;
      })
      .join("");

  /*
   * **Les heures et les quantités en chiffres** (Gaëlle, 21/12/2026 : « écrire
   * la plupart des chiffres en chiffres et non pas en lettres. Notamment très
   * important pour les horaires »). Elle note « 8h45 », « 10h30 » ; la page
   * écrite en faisait « neuf heures moins le quart », « dix heures et demie »,
   * comme le voulait la règle d'écriture d'alors (`agents/agent-transcription.md`
   * § 8.6, depuis réécrite).
   *
   * La règle vaut pour les pages à écrire ; les pages déjà écrites, gardées
   * dans le fichier d'avancement, passent ici avant la mise en page — dont les
   * longueurs se mesurent sur le texte final. Prudent par construction : une
   * heure, ou un nombre suivi de son unité (jours, minutes, km, euros…).
   * « Un » et « une » restent en lettres (« une heure de bus », « un jour »),
   * comme ce qui n'a pas d'unité (« on était quatre »), et un nombre qu'on ne
   * sait pas lire ne bouge pas.
   */
  const NOMBRES = {
    zéro: 0, un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6, sept: 7, huit: 8, neuf: 9,
    dix: 10, onze: 11, douze: 12, treize: 13, quatorze: 14, quinze: 15, seize: 16,
    vingt: 20, vingts: 20, trente: 30, quarante: 40, cinquante: 50, soixante: 60, cent: 100, cents: 100, mille: 1000,
  };
  const DIZAINES_ET = new Set(["vingt", "trente", "quarante", "cinquante", "soixante"]);
  const MOT_NOMBRE = Object.keys(NOMBRES).sort((a, b) => b.length - a.length).join("|");
  /** Une suite de mots de nombre : « dix-sept », « vingt et un », « deux ou trois », « de deux à trois ». */
  const SUITE_NOMBRE = `(?:${MOT_NOMBRE})(?:(?:-|\\s+(?:et|ou|à)?\\s*|-et-)(?:${MOT_NOMBRE}))*`;

  /**
   * La valeur d'un nombre écrit en lettres (« quatre-vingt-dix », « vingt et
   * un », « deux cent cinquante »), ou null s'il ne se lit pas comme un seul
   * nombre (« deux trois »).
   */
  function lireNombre(texte) {
    const morceaux = texte.toLowerCase().trim().split(/(-|\s+)/).filter((m) => m && !/^\s+$/.test(m) && m !== "-");
    let total = 0;
    let courant = 0;
    let precedent = null;
    for (let i = 0; i < morceaux.length; i += 1) {
      const mot = morceaux[i];
      if (mot === "et") {
        if (!DIZAINES_ET.has(precedent) || !["un", "une", "onze"].includes(morceaux[i + 1])) return null;
        continue;
      }
      if (!(mot in NOMBRES)) return null;
      const v = NOMBRES[mot];
      if (v === 100) courant = (courant || 1) * 100;
      else if (v === 1000) {
        total += (courant || 1) * 1000;
        courant = 0;
      } else if (v === 20 && precedent === "quatre") courant += 80 - 4;
      else {
        // Deux unités qui se suivent sans multiplicateur (« deux trois ») ne font pas un nombre.
        const dernier = courant % 100;
        if (precedent && !["cent", "cents", "mille", "et"].includes(precedent) && dernier !== 0 && !(dernier % 10 === 0 && v < 10) && !(dernier % 20 === 0 && v < 20)) return null;
        courant += v;
      }
      precedent = mot;
    }
    return total + courant;
  }

  /** « deux ou trois » → « 2 ou 3 » ; null si l'un des nombres ne se lit pas. */
  function suiteEnChiffres(texte) {
    const parties = texte.split(/(\s+(?:ou|à)\s+|\s+et\s+(?!(?:un|une|onze)(?![\p{L}])))/u);
    const sortie = [];
    for (let i = 0; i < parties.length; i += 1) {
      if (i % 2) {
        sortie.push(parties[i]);
        continue;
      }
      const n = lireNombre(parties[i]);
      if (n === null) return null;
      sortie.push(String(n));
    }
    return sortie.join("");
  }

  const AVANT_MOT = "(?<![\\p{L}\\d-])";
  const APRES_MOT = "(?![\\p{L}\\d])";
  /** Ce qui annonce une heure de la journée plutôt qu'une durée : « à neuf heures », « vers dix heures ». */
  const ANNONCE_HEURE = /(?:^|[\s'’(])(?:à|vers|dès|avant|jusqu'à|jusqu’à)\s+$/iu;
  const UNITES =
    "minutes?|heures|jours|nuits|semaines|mois|ans|années|kilomètres|km|mètres|euros|€|degrés|personnes|passagers|escales|étapes|étages|kilos|litres";

  /**
   * Les heures que le voyageur a notées en chiffres (« 14h35 », « 8h », « 19:50 »),
   * dans l'ordre : elles disent si « deux heures trente-cinq » était 2 h 35 ou 14 h 35.
   */
  const heuresNotees = (brut) =>
    [...String(brut ?? "").matchAll(/(?<![\d,.])(\d{1,2})\s?[hH:]\s?(\d{2})?(?!\d)/g)]
      .map((m) => ({ h: Number(m[1]), m: Number(m[2] || 0) }))
      .filter((t) => t.h <= 24 && t.m < 60);

  /**
   * `brut`, le texte du voyageur tel qu'il l'a noté : la page écrite avait mis
   * les heures en lettres, et sur douze heures — sur le carnet de Gaëlle,
   * « À deux heures trente-cinq » pour 14h35, « À huit heures, dîner-spectacle
   * de fado » pour 20h. Une heure de la journée jusqu'à midi reprend l'heure
   * notée qui a les mêmes minutes à douze heures près, dans l'ordre du texte ;
   * sans heure notée qui lui corresponde, elle s'écrit telle qu'elle se dit.
   */
  function chiffresEnChiffres(texte, brut = "") {
    let s = String(texte ?? "");
    const notees = heuresNotees(brut);
    const prises = new Set();
    let derniere = -1;
    /** L'heure notée qui correspond à `h:m` sur douze heures, ou null. */
    const noteeDe = (h, m) => {
      const ok = notees.map((t, i) => ({ ...t, i })).filter((t) => t.m === m && t.h % 12 === h % 12);
      const choisie = ok.find((t) => !prises.has(t.i) && t.i > derniere) || ok.find((t) => !prises.has(t.i)) || ok[0];
      if (!choisie) return null;
      prises.add(choisie.i);
      derniere = choisie.i;
      return choisie.h;
    };
    const ecrire = (h, m) => (m ? `${h}h${String(m).padStart(2, "0")}` : `${h}h`);

    // Midi et minuit et demi.
    s = s.replace(new RegExp(`${AVANT_MOT}(midi|minuit)\\s+et\\s+demie?${APRES_MOT}`, "giu"), (_, m) => (m.toLowerCase() === "midi" ? "12h30" : "0h30"));

    // Les heures : « neuf heures moins le quart », « dix heures et demie », « huit heures trente », « trois heures de bus ».
    const heure = new RegExp(
      `${AVANT_MOT}(${SUITE_NOMBRE})\\s+heures?(?:\\s+(et\\s+demie|et\\s+quart|moins\\s+le\\s+quart|moins\\s+(${SUITE_NOMBRE})|pile|(${SUITE_NOMBRE})(?:\\s+minutes?)?))?${APRES_MOT}`,
      "giu",
    );
    s = s.replace(heure, (tout, nombre, suite, moins, minutes, decalage, chaine) => {
      const h = lireNombre(nombre);
      if (h === null || h > 24) return tout;
      const avant = chaine.slice(Math.max(0, decalage - 20), decalage);
      // Une heure de la journée : annoncée (« à », « vers », « dès »…) ou en tête de phrase.
      // Sinon une durée : « une heure et demie à attendre », « une heure vingt de retard ».
      const duJour = ANNONCE_HEURE.test(avant) || /(?:^|[.!?;:]\s*)$/.test(avant);
      const motHeure = /heures?/iu.exec(tout);
      const sansMinutes = () => {
        const reste = tout.slice(motHeure.index + motHeure[0].length);
        if (ANNONCE_HEURE.test(avant)) return `${noteeDe(h, 0) ?? h}h${reste}`;
        return h === 1 ? tout : `${String(h)} ${motHeure[0]}${reste}`;
      };
      let m = 0;
      let hh = h;
      if (suite) {
        const s2 = suite.toLowerCase().replace(/\s+/g, " ");
        if (s2 === "et demie") m = 30;
        else if (s2 === "et quart") m = 15;
        else if (s2 === "moins le quart") [hh, m] = [h - 1, 45];
        else if (s2 === "pile") m = 0;
        else if (moins) {
          const n = lireNombre(moins);
          if (n === null || n >= 60) return tout;
          [hh, m] = [h - 1, 60 - n];
        } else if (minutes) {
          // Des minutes qu'on dit (« trente », « quarante-cinq », « dix »), ou celles que le
          // voyageur a notées (« quinze heures vingt-six »). Pas un « trois » quelconque,
          // qui commence plus souvent la suite de la phrase (« à huit heures trois amis… »).
          const n = lireNombre(minutes);
          const notee = n !== null && n < 60 && notees.some((t) => t.m === n && t.h % 12 === h % 12);
          if (n === null || n >= 60 || (!notee && (n < 5 || n % 5))) return sansMinutes();
          m = n;
        }
        if (hh < 0) hh += 24;
        if (duJour && hh <= 12) hh = noteeDe(hh, m) ?? hh;
        return ecrire(hh, m);
      }
      return sansMinutes();
    });

    // Un nombre suivi de son unité : « trois jours », « vingt minutes », « deux ou trois heures ».
    const quantite = new RegExp(`${AVANT_MOT}(${SUITE_NOMBRE})(\\s+)(${UNITES})${APRES_MOT}`, "giu");
    s = s.replace(quantite, (tout, nombre, espace, unite, decalage, chaine) => {
      // Le bout d'un nombre plus long qu'on ne sait pas lire : on n'en convertit pas la moitié.
      if (new RegExp(`(?:${MOT_NOMBRE})[\\s-]+$`, "iu").test(chaine.slice(Math.max(0, decalage - 12), decalage))) return tout;
      const enChiffres = suiteEnChiffres(nombre);
      if (enChiffres === null || enChiffres === "1") return tout;
      return `${enChiffres}${espace}${unite}`;
    });
    return s;
  }

  /**
   * Combien de photos chaque gabarit **rend réellement**, d'après le catalogue de
   * `MemoBook Generator/templates/travel-journal/LAYOUT_KB.md`. Au-delà de ce
   * nombre, les photos envoyées ne sont pas dessinées : elles disparaissent du
   * carnet sans que rien ne le signale.
   *
   * Le layout par défaut (`story_opener` / `story_facts`) pose une photo
   * flottante en bas de page, sous le récit.
   */
  const PHOTOS_RENDUES = {
    layout_chapter_map: 2,
    layout_story_facts: 1,
    layout_story_opener: 1,
    layout_hero_top: 1,
    layout_split_left: 2,
    layout_collage: 3,
    layout_trio_portrait: 3,
    layout_trio_landscape: 3,
    layout_recit_photo: 1,
    layout_recit_deux_photos: 2,
    layout_photos_en_tete: 2,
    layout_recit_encart_milieu: 1,
    layout_photo_page: 5,
  };

  /** Une page de récit porte au plus trois photos (`layout_collage`). */
  const MAX_PHOTOS_RECIT = PHOTOS_RENDUES.layout_collage;

  /**
   * Les photos d'une bande de récit. Le gabarit en accepte trois
   * (`MAX_PHOTOS_RECIT`) ; le carnet n'en met que deux, pour qu'elles soient
   * grandes — voir `photosParPageDeRecit` pour les largeurs mesurées. Le trio
   * garde ses trois images.
   */
  const PHOTOS_PAR_BANDE = 2;

  /** Le gabarit « page pleine de photos » exige au moins trois images. */
  const MIN_PAGE_PHOTOS = 3;

  /**
   * Capacité d'une page de récit, recopiée de `payloadValidator.ts`
   * (`LAYOUT_CAPACITY`, `PARAGRAPHS_PER_PAGE`) : l'atelier ne passe pas par le
   * validateur, il doit donc respecter les mêmes plafonds de lui-même.
   * `bandeau` : première page de l'étape ; `suite` : pages suivantes, sans
   * bandeau ni titre, qui gagnent la place de ceux-ci.
   */
  // Recalibré le 12/10/2026 pour les marges de reliure (colonne de 349 pt au
  // lieu de 360) : environ 3 % de signes en moins par page.
  const CAPACITE_PAGE = {
    defaut: { bandeau: 540, suite: 860 },
    layout_hero_top: { bandeau: 380, suite: 660 },
    // Pages de suite seulement : sous un bandeau, les trois photos n'ont plus
    // leur hauteur. Le trio des maquettes du 15/10/2026 (récit en colonne à
    // côté d'une grande photo) : 500 signes en deux paragraphes mesurés avant
    // que les photos du bas ne passent la marge, 450 retenus.
    layout_trio: { bandeau: 0, suite: 450, paragraphes: 2 },
    // Le récit qui contourne une grande photo (maquette faite à la main) tient
    // la capacité ordinaire ; avec le post-it « Infos » en bas à gauche, 760
    // signes sur une page de suite avant que le texte ne passe dessous
    // (remesuré le 15/10/2026, photo écartée du texte de 22 pt).
    layout_recit_photo: { bandeau: 560, suite: 860, postit: { bandeau: 560, suite: 760 } },
    // Les layouts du 15/10/2026, mesurés le jour même (balayage de 160 à
    // 1060 signes, aucune ligne sur une photo ni sous la marge) : l'ouverture
    // à deux photos (360 mesurés en deux paragraphes), la page de suite à
    // deux photos en tête (320 avec le post-it, 820 sans, en trois
    // paragraphes), le récit coupé par une photo et un post-it (840 en quatre
    // paragraphes).
    layout_recit_deux_photos: { bandeau: 340, suite: 340, paragraphes: 2 },
    layout_photos_en_tete: { bandeau: 0, suite: 780, paragraphes: 3, postit: { bandeau: 0, suite: 300 } },
    layout_recit_encart_milieu: { bandeau: 0, suite: 800, paragraphes: 4, min: 260 },
  };
  const PARAGRAPHES_PAR_PAGE = { bandeau: 2, suite: 4 };

  /** Minimum de la taille S : une page de récit plus maigre n'est qu'un reliquat. */
  const MIN_SIGNES_PAGE = 200;

  /** Compté comme `bodyLength` de `payloadValidator.ts` : paragraphes joints par une espace. */
  const signes = (paragraphes) => paragraphes.join(" ").length;

  /** En dessous, un bout de paragraphe en bas de page ne vaut pas la coupe. */
  const MIN_SIGNES_COUPE = 100;

  /**
   * Coupe un paragraphe pour en loger le début dans `place` signes : sur la
   * dernière fin de phrase qui tient, à défaut sur une virgule, à défaut — un
   * vocal transcrit d'un seul souffle — sur un espace. Jamais au milieu d'un mot.
   * Renvoie `null` si le début serait trop court pour valoir la coupe.
   */
  function couperAuPlus(paragraphe, place) {
    const fenetre = paragraphe.slice(0, place + 1);
    // Un prénom en tête ne compte pas dans le bout qui doit valoir la coupe.
    const minimum = MIN_SIGNES_COUPE + longueurDeLaVoix(paragraphe);
    const derniere = (motif) => {
      let fin = -1;
      for (const m of fenetre.matchAll(motif)) fin = m.index + m[0].length;
      return fin;
    };
    let coupe = derniere(/[.!?…]\s/g);
    if (coupe < minimum) coupe = derniere(/,\s/g);
    if (coupe < minimum) coupe = fenetre.lastIndexOf(" ");
    if (coupe < minimum) return null;
    return [paragraphe.slice(0, coupe).trim(), paragraphe.slice(coupe).trim()];
  }

  /**
   * Répartit les paragraphes d'une étape sur ses pages de récit.
   *
   * C'est ce qui manquait : l'atelier posait tout le récit sur une seule page, et
   * un long vocal débordait — la fin du texte coupée net, la photo du bas poussée
   * hors de la feuille. Les règles sont celles de LAYOUT_KB, § « Longueur des
   * textes » et § « La répartition sur une étape à plusieurs pages » :
   *
   * - on remplit la première page avant d'ouvrir la suivante, sans dépasser ni
   *   les signes ni les paragraphes qu'elle tient ; un paragraphe qui ne tient
   *   plus entier se coupe, de préférence sur une fin de phrase, et la suite
   *   ouvre la page d'après ;
   * - mais la dernière page ne doit pas être un reliquat : sous la taille S, elle
   *   reprend des paragraphes à la précédente tant que celle-ci reste au-dessus.
   */
  function pagesDeRecit(paragraphes, premiere = CAPACITE_PAGE.defaut.bandeau) {
    const pages = [];
    const file = [...paragraphes];
    while (file.length) {
      const paragraphe = file.shift();
      const page = pages[pages.length - 1];
      const sorte = pages.length <= 1 ? "bandeau" : "suite";
      const place = page ? (pages.length === 1 ? premiere : CAPACITE_PAGE.defaut[sorte]) - signes(page) - 1 : 0;
      if (page && page.length < PARAGRAPHES_PAR_PAGE[sorte] && paragraphe.length <= place) {
        page.push(paragraphe);
        continue;
      }
      const coupe = page && page.length < PARAGRAPHES_PAR_PAGE[sorte] ? couperAuPlus(paragraphe, place) : null;
      if (coupe) {
        page.push(coupe[0]);
        file.unshift(coupe[1]);
      } else {
        pages.push([paragraphe]);
      }
    }

    const derniere = pages[pages.length - 1];
    const avant = pages[pages.length - 2];
    while (
      avant &&
      avant.length > 1 &&
      signes(derniere) < MIN_SIGNES_PAGE &&
      signes(avant.slice(0, -1)) >= MIN_SIGNES_PAGE &&
      signes([avant[avant.length - 1], ...derniere]) <= CAPACITE_PAGE.defaut.suite &&
      derniere.length < PARAGRAPHES_PAR_PAGE.suite
    ) {
      derniere.unshift(avant.pop());
    }
    return pages;
  }

  /**
   * Le format (largeur / hauteur) de chaque emplacement photo, gabarit par
   * gabarit, dans l'ordre où le gabarit lit `photos[]`. Mesuré sur le rendu de
   * `templates/travel-journal/index.html` : l'image remplit son emplacement,
   * le contour dessiné déborde autour sans compter (13/10/2026) — à remesurer
   * si la géométrie d'un gabarit change (LAYOUT_KB § « Rognage des photos »).
   */
  const FORMATS_EMPLACEMENTS = {
    // Une photo au-dessus de la carte, ou deux en bande sous un récit court.
    layout_chapter_map: { 1: [0.69], 2: [0.89, 0.89] },
    layout_story_opener: { 1: [1.02] },
    layout_story_facts: { 1: [1.02] },
    layout_hero_top: { 1: [1.31] },
    layout_split_left: { 2: [0.86, 0.86] },
    layout_collage: { 2: [0.86, 0.86], 3: [0.55, 0.55, 0.55] },
    // La grande photo à côté du récit, puis les deux du bas (l'ordre de
    // `photos[]`) : deux portraits, ou un portrait et la photo en largeur
    // (maquettes du 15/10/2026).
    layout_trio_portrait: { 3: [0.58, 0.75, 0.75] },
    layout_trio_landscape: { 3: [0.58, 0.74, 1.42] },
    layout_recit_photo: { 1: [0.51] },
    // La photo que le récit contourne à gauche, puis celle du bas.
    layout_recit_deux_photos: { 2: [0.64, 0.69] },
    layout_photos_en_tete: { 2: [0.71, 0.71] },
    layout_recit_encart_milieu: { 1: [0.74] },
    // Une seule photo en largeur sur la page d'album : 94 % × 58 % de la page
    // depuis le 10/12/2026 (1,38 avant, à 82 % × 42 %).
    album_paysage: { 1: [1.14] },
    // Une photo et le fun fact sur la page d'album : la photo prend la page,
    // le post-it se colle sur son coin (10/12/2026). L'emplacement du fun fact
    // n'est pas une photo : son format ne compte pas.
    album_encart: { 2: [0.93, 0.93] },
    // La photo en pleine page, bord à bord : le format de la page.
    pleine_page: { 1: [420 / 595] },
    layout_photo_page: {
      // Une ou deux photos : la page d'album de fin d'étape. Une photo seule y
      // fait 84 % × 74 % de la page depuis le 10/12/2026 (0,85 avant, à
      // 72 % × 60 %).
      1: [0.8],
      2: [0.96, 0.96],
      3: [0.71, 0.44, 1.59],
      4: [0.71, 0.44, 0.6, 0.95],
      5: [1.72, 1.38, 0.87, 0.87, 1.38],
    },
    // Cinq photos en deux colonnes décalées : deux portraits à gauche, puis
    // trois tirages à droite, celui du milieu plus étroit.
    planche_colonnes: { 5: [0.77, 0.77, 0.94, 0.77, 0.94] },
  };

  /**
   * Plafond de rognage : on garde toujours au moins les deux tiers de l'image.
   * Une photo paysage 4:3 entre dans un emplacement presque carré (32 % rognés)
   * mais pas dans une colonne étroite (58 % à 66 %), où l'on ne reconnaît plus
   * l'image. Au-delà, la photo est réduite sans être rognée. Voir LAYOUT_KB
   * § « Rognage des photos ».
   */
  const MAX_ROGNAGE = 1 / 3;

  /** Part de l'image perdue quand une photo de format `photo` remplit un emplacement de format `cadre`. */
  function rognage(photo, cadre) {
    if (!photo || !cadre) return 0;
    return 1 - Math.min(cadre / photo, photo / cadre);
  }

  /** Toutes les permutations d'un petit tableau (cinq éléments au plus : 120). */
  function permutations(liste) {
    if (liste.length <= 1) return [liste];
    return liste.flatMap((x, i) =>
      permutations([...liste.slice(0, i), ...liste.slice(i + 1)]).map((reste) => [x, ...reste]),
    );
  }

  /**
   * Place les photos d'une page dans ses emplacements, et dit comment chacune
   * s'affiche.
   *
   * 1. **L'ordre** : parmi toutes les façons de répartir les photos dans les
   *    emplacements, on retient celle qui rogne le moins — une photo paysage va
   *    dans l'emplacement large, une portrait dans la colonne étroite. C'est ce
   *    qui coupait la photo de groupe du 28 août : paysage, posée dans la
   *    colonne la plus étroite de la planche.
   * 2. **Le rendu** : une photo de groupe, ou une photo qui serait rognée de plus
   *    d'un tiers même à la meilleure place, passe en `fit: "contain"` — réduite
   *    proportionnellement, jamais coupée. Une photo plus haute que son
   *    emplacement garde le haut de l'image (`focus` à 30 %) : c'est là que sont
   *    les visages, sur la plupart des photos prises à hauteur d'homme.
   */
  /**
   * La place d'une photo réduite dans son emplacement, en pourcentages de
   * largeur et de hauteur : c'est le tirage qui porte le contour dessiné, pour
   * qu'il épouse l'image et non l'emplacement vide autour d'elle.
   */
  function tirageReduit(format, cadre) {
    return format > cadre ? [100, Math.round((cadre / format) * 100)] : [Math.round((format / cadre) * 100), 100];
  }

  /**
   * **Aucune photo en timbre-poste** (Paul, 19/12/2026 : « je ne veux surtout
   * pas de photo aussi petite […] toujours une proportion agréable à
   * regarder »). Mesuré sur les 51 photos du carnet de Maÿlis : la plus petite
   * fait 8,2 % de la page, et sur une même page la plus grande ne dépasse
   * jamais deux fois la plus petite (1,99). Sur la V7 de Gaëlle, la photo de
   * quatre personnes en faisait 3,3 %.
   */
  const SURFACE_PAGE = 419.5 * 595.3;
  const TAILLE_MIN = 0.08;
  const RAPPORT_MAX = 2;
  /** Les bornes du format d'une case pour cette photo : un groupe ne se rogne pas, une autre d'un tiers au plus. */
  const bornesDuCadre = (photo) => {
    const f = photo.format || 0.8;
    return photo.groupe ? [f, f] : [f * (1 - MAX_ROGNAGE), f / (1 - MAX_ROGNAGE)];
  };

  /**
   * Les photos d'une rangée, toutes à la même hauteur : `{ cadres, hauteur,
   * min, rapport, rogne, bonne, aires }` — le format de chaque case, la hauteur
   * où elles remplissent `largeur` (bornée par `hauteurMax`), la part de page
   * de la plus petite, le rapport de la plus grande à la plus petite, et la
   * part de page de chacune.
   *
   * À format égal au leur, une photo étroite à côté d'un panorama n'a plus de
   * place. On rapproche donc les formats les uns des autres, dans ce que le
   * rognage permet, et **le moins possible** : la première solution qui donne
   * à chacune sa taille, en rognant le moins ; à défaut, celle dont la plus
   * petite est la plus grande (`bonne` est alors faux).
   *
   * La bande grandit au-delà de cette hauteur quand le récit lui laisse la
   * place, en rognant un peu les côtés (`grandit`) : d'un tiers, ou de 15 % à
   * côté d'un groupe, qui, lui, garde sa taille. Les surfaces en tiennent
   * compte : c'est ce qui s'imprime.
   */
  const grandit = (photos, cadres) =>
    Math.max(1, Math.min(photos.some((p) => p.groupe) ? 1.15 : 1.33, ...photos.map((p, i) => (p.groupe ? Infinity : cadres[i] / bornesDuCadre(p)[0]))));
  function rangeeSurMesure(photos, largeur, hauteurMax = Infinity) {
    const f = photos.map((p) => p.format || 0.8);
    const moyen = Math.exp(f.reduce((a, x) => a + Math.log(x), 0) / f.length);
    let choix = null;
    for (const t of [0, 0.25, 0.5, 0.75, 1]) {
      for (const etroit of [1, 0.9, 0.8, 0.7]) {
        const cadres = f.map((x, i) => {
          const [bas, haut] = bornesDuCadre(photos[i]);
          return Math.min(haut, Math.max(bas, x ** (1 - t) * moyen ** t * etroit));
        });
        const hauteur = Math.min(hauteurMax, largeur / cadres.reduce((a, b) => a + b, 0));
        const haute = Math.min(hauteurMax, hauteur * grandit(photos, cadres));
        const aires = cadres.map((c, i) => (c * hauteur * (photos[i].groupe ? hauteur : haute)) / SURFACE_PAGE);
        const min = Math.min(...aires);
        const rapport = Math.max(...aires) / min;
        const rogne = cadres.reduce((a, c, i) => a + rognage(f[i], c), 0);
        const bonne = min >= TAILLE_MIN && rapport <= RAPPORT_MAX;
        const note = bonne ? 1 - rogne : min - 1 - Math.max(0, rapport - RAPPORT_MAX) * 0.01;
        if (!choix || note > choix.note + 1e-9) choix = { cadres, hauteur, min, rapport, rogne, bonne, note, aires };
      }
    }
    return choix;
  }

  /**
   * Une page de trois à cinq photos, en rangées : `{ rangees, cadres }`, les
   * rangs des photos de chaque rangée et la case `{ l, h }` de chacune. Toutes
   * les répartitions en rangées de trois photos au plus sont essayées, les
   * photos dans tous les ordres ; la meilleure couvre la page, sans photo trop
   * petite ni trop dominée, en rognant peu. Les gabarits fixes d'avant
   * mettaient une vue en largeur dans une case de 137 pt : 4 % de la page.
   */
  const ECART_PLANCHE = 13;
  function plancheSurMesure(photos, largeur, hauteur) {
    const decoupes = [];
    const couper = (reste, faites) => {
      if (!reste) return decoupes.push(faites);
      for (let n = 1; n <= Math.min(3, reste); n += 1) couper(reste - n, [...faites, n]);
    };
    couper(photos.length, []);
    const f = photos.map((p) => p.format || 0.8);
    const moyen = Math.exp(f.reduce((x, y) => x + Math.log(y), 0) / f.length);
    let choix = null;
    // Les mêmes deux gestes que dans une rangée, pour toute la page :
    // rapprocher les formats (`t`), les resserrer pour gagner en hauteur.
    for (const t of [0, 0.35, 0.7, 1]) {
      for (const etroit of [1, 0.9, 0.8, 0.7]) {
        const c = f.map((x, i) => {
          const [bas, haut] = bornesDuCadre(photos[i]);
          return Math.min(haut, Math.max(bas, x ** (1 - t) * moyen ** t * etroit));
        });
        const rogne = c.reduce((x, y, i) => x + rognage(f[i], y), 0);
        for (const ordre of permutations(photos.map((_, i) => i))) {
          for (const d of decoupes) {
            if (d.length < 2) continue;
            let k = 0;
            const rangs = d.map((n) => ordre.slice(k, (k += n)));
            const H = rangs.map((ids) => Math.min(hauteur * 0.62, (largeur - ECART_PLANCHE * (ids.length - 1)) / ids.reduce((x, i) => x + c[i], 0)));
            const echelle = Math.min(1, (hauteur - ECART_PLANCHE * (d.length - 1)) / H.reduce((x, y) => x + y, 0));
            const aires = rangs.flatMap((ids, r) => ids.map((i) => (c[i] * (H[r] * echelle) ** 2) / SURFACE_PAGE));
            const min = Math.min(...aires);
            const rapport = Math.max(...aires) / min;
            const note =
              aires.reduce((x, y) => x + y, 0) -
              Math.max(0, TAILLE_MIN - min) * 25 -
              Math.max(0, rapport - RAPPORT_MAX) * 0.5 -
              rogne * 0.12 -
              // À égalité, l'ordre du récit.
              ordre.reduce((x, y, i) => x + Math.abs(y - i), 0) * 1e-4;
            if (!choix || note > choix.note) choix = { note, rangs, H, c, echelle, min, rapport };
          }
        }
      }
    }
    const cadres = [];
    choix.rangs.forEach((ids, i) =>
      ids.forEach((id) => {
        const h = choix.H[i] * choix.echelle;
        cadres[id] = { l: Math.round(choix.c[id] * h), h: Math.round(h) };
      }),
    );
    return { rangees: choix.rangs, cadres, min: choix.min, rapport: choix.rapport };
  }

  /**
   * Le récit posé ligne à ligne : où finit-il, en points depuis le haut de la
   * colonne ? Une estimation au signe moyen de l'écriture (6,6 pt au corps de
   * 12), à une ligne près. `contourne` (`{ haut, bas, largeur }`) : la photo
   * qu'il longe, et la largeur qu'elle lui laisse à sa hauteur.
   */
  const LIGNE = 15.6;
  /** Le blanc qu'une page de récit peut garder en bas, en points : 12 % de la feuille, le plus grand de la référence. */
  const VIDE_TOLERE = 72;
  function finDuRecit(texte, { titre = false, taille = "", contourne = null } = {}) {
    const corps = CORPS_PT[taille] ?? 12;
    const ligne = (LIGNE * corps) / 12;
    const signe = (6.6 * corps) / 12;
    let y = titre ? 2 * ligne : 0;
    for (const p of texte) {
      let reste = p.length;
      while (reste > 0) {
        const etroite = contourne && y + ligne > contourne.haut && y < contourne.bas;
        // Le mot qui ne tient pas passe à la ligne : deux signes en moyenne.
        reste -= Math.max(6, Math.floor((etroite ? contourne.largeur : LARGEUR_COLONNE) / signe) - 2);
        y += ligne;
      }
      y += ligne;
    }
    return y;
  }
  const CORPS_PT = { serre: 11, ample: 13 };
  /** La hauteur de la colonne d'une page, sous son bandeau quand elle en a un. */
  const hauteurDeColonne = (sorte) => 535 - (sorte === "bandeau" ? 82 : 0);

  /**
   * **Le récit qui contourne une photo en a toujours une seconde** (Paul,
   * 19/12/2026 : « trop de vide ici, dans ce cas de figure je veux toujours
   * deux photos »). Seule, la photo contournée finissait aux deux tiers de la
   * page et le bas restait blanc : 26 à 28 % de la feuille, sur les six pages
   * du carnet de Gaëlle qui avaient ce gabarit.
   *
   * La première, en hauteur, en haut à droite ; la seconde en bas à gauche, en
   * diagonale. Leur taille se cherche ensemble, d'après la longueur du récit :
   * `{ cale, cadres }` — de combien la première descend sous le titre, et la case de
   * chacune —, ou `null` quand le récit est trop long pour deux, ou que la
   * première n'est pas une photo en hauteur.
   */
  function contourneADeux(texte, photos, { sorte = "suite", taille = "" } = {}) {
    if (photos.length !== 2 || photos.some((p) => !p.format)) return null;
    const colonne = hauteurDeColonne(sorte);
    let choix = null;
    for (const [a, b] of [[0, 1], [1, 0]]) {
      const haute = photos[a];
      if (haute.groupe || haute.format > 0.9) continue;
      for (const l of [138, 150, 162]) {
        for (const h of [220, 240, 260, 280]) {
          if (rognage(haute.format, l / h) > MAX_ROGNAGE) continue;
          for (const lignes of [2, 3]) {
            const cale = lignes * LIGNE + (sorte === "bandeau" ? 2 * LIGNE : 0);
            const bas = cale + h + 28;
            const fin = finDuRecit(texte, { titre: sorte === "bandeau", taille, contourne: { haut: cale, bas, largeur: LARGEUR_COLONNE - l - 25 } });
            const place = colonne - Math.max(fin, bas) - 26;
            if (place < 100) continue;
            const seconde = cadreDansBoites(photos[b], [[190, Math.min(place, 215)], [290, Math.min(place, 215)]]);
            const A = (l * h) / SURFACE_PAGE;
            const B = (seconde.l * seconde.h) / SURFACE_PAGE;
            if (Math.min(A, B) < TAILLE_MIN || Math.max(A, B) / Math.min(A, B) > RAPPORT_MAX) continue;
            const vide = (place - seconde.h) / 595;
            const note = A + B - vide - rognage(haute.format, l / h) * 0.1;
            if (!choix || note > choix.note) choix = { note, ordre: [a, b], cale: Math.round(lignes * LIGNE), cadres: [{ l, h }, { l: seconde.l, h: seconde.h }] };
          }
        }
      }
    }
    return choix;
  }

  /**
   * **Deux photos : contournées, ou côte à côte ?** (Paul, 21/12/2026, devant
   * le jour 7 : la salle du palais de Queluz en bas de page, petite, un grand
   * blanc à côté.) Contourner le récit, c'est donner à la photo du bas la
   * place qu'il laisse : sur un récit de 550 signes et plus, 8 % de la page,
   * le plancher. Côte à côte sous le récit, les deux en font 14 à 16 %.
   *
   * Le récit contourne donc ses deux photos quand elles y couvrent au moins
   * autant de page — à 10 % près, pour que la page contournée, plus vivante,
   * l'emporte à surface presque égale. Mesuré sur le carnet de Gaëlle : 5 pages
   * sur 7 passent côte à côte, leurs photos de 20-22 % à 30 % de la page.
   */
  const AVANTAGE_CONTOURNE = 1.1;
  function contourneMieux(texte, photos, sorte) {
    const deux = contourneADeux(texte, photos, { sorte });
    if (!deux) return false;
    const contournees = deux.cadres.reduce((a, { l, h }) => a + (l * h) / SURFACE_PAGE, 0);
    const rangee = rangeeSurMesure(photos, LARGEUR_COLONNE - ECART_BANDE - JEU_BANDE, hauteurDeBande(texte, sorte));
    return !rangee.bonne || rangee.aires.reduce((a, b) => a + b, 0) <= contournees * AVANTAGE_CONTOURNE;
  }

  /** La place qu'un récit laisse sous lui, en points : la ligne vide, le fil et le coin que l'inclinaison lève déduits. */
  const placeSousLeRecit = (texte, sorte, taille = "") => hauteurDeColonne(sorte) - finDuRecit(texte, { titre: sorte === "bandeau", taille }) - 64;

  /**
   * Deux photos l'une sous l'autre, décalées, au lieu d'une rangée : sous un
   * récit court, deux vues en largeur côte à côte ne font que 122 pt de haut,
   * et la moitié de la page reste blanche (Paul, 19/12/2026 : « trop de
   * vide »). `{ cadres }`, ou `null` quand la rangée remplit aussi bien.
   */
  function pileDePhotos(texte, photos, sorte, taille, hauteurDeRangee) {
    if (photos.length !== 2 || photos.some((p) => !p.format)) return null;
    const place = placeSousLeRecit(texte, sorte, taille) + 10;
    if (place - hauteurDeRangee < 80) return null;
    const chacune = (place - 18) / 2;
    if (chacune < 118) return null;
    const cadres = photos.map((p) => cadreDansBoites(p, [[280, Math.min(chacune, 215)]]));
    const aires = cadres.map(({ l, h }) => (l * h) / SURFACE_PAGE);
    if (Math.min(...aires) < TAILLE_MIN || Math.max(...aires) / Math.min(...aires) > RAPPORT_MAX) return null;
    return cadres.reduce((a, c) => a + c.h, 18) > hauteurDeRangee + 60 ? { cadres } : null;
  }

  /**
   * La photo contournée, seule, quand le récit est trop long pour une seconde :
   * plus large, plus haute ou plus bas dans la page, pour que le récit et elle
   * finissent ensemble, en bas. `{ cale, cadre, vide }` — `vide`, ce qui reste
   * blanc dessous, en points —, ou `null`.
   */
  function contourneSeule(texte, photo, { sorte = "suite", taille = "", encart = null } = {}) {
    if (!photo?.format || photo.groupe) return null;
    const colonne = hauteurDeColonne(sorte);
    // Le post-it tient le bas de la page : la photo garde la place qu'il lui
    // laisse (`CAPACITE_PAGE.layout_recit_photo.postit`).
    if (encart) return null;
    let choix = null;
    for (const l of [147, 160, 175, 190]) {
      for (const h of [260, 290, 320, 350, 380]) {
        if (rognage(photo.format, l / h) > MAX_ROGNAGE) continue;
        for (const lignes of [2, 3, 4, 6, 8, 10]) {
          const cale = lignes * LIGNE + (sorte === "bandeau" ? 2 * LIGNE : 0);
          const bas = cale + h + 28;
          const fin = finDuRecit(texte, { titre: sorte === "bandeau", taille, contourne: { haut: cale, bas, largeur: LARGEUR_COLONNE - l - 25 } });
          if (Math.max(fin, bas) > colonne - 12) continue;
          const vide = colonne - Math.max(fin, bas);
          const note = -vide - Math.abs(fin - bas) * 0.35 - rognage(photo.format, l / h) * 60;
          if (!choix || note > choix.note) choix = { note, cale: Math.round(lignes * LIGNE), cadre: { l, h }, vide: vide + Math.max(0, bas - fin) * 0.4 };
        }
      }
    }
    return choix;
  }

  /**
   * La hauteur qu'un récit laisse aux photos d'une bande, en points : la page
   * moins son bandeau, son titre, ses lignes et le haut de la bande. Une
   * estimation, à une ligne près : elle ne sert qu'à juger si les photos y
   * seraient trop petites.
   */
  function hauteurDeBande(texte, sorte, chapitre = false) {
    const parLigne = chapitre ? 23 : 46;
    const lignes = texte.reduce((n, p) => n + Math.ceil(p.length / parLigne) + 1, 0) + (sorte === "bandeau" ? (chapitre ? 3 : 2) : 0);
    // Sous une carte de chapitre, la bande garde sa hauteur de conception : la
    // carte prend ce qui reste (176 pt de photo, mesurés).
    return Math.max(138, Math.min(chapitre ? 176 : 300, 535 - (sorte === "bandeau" ? 82 : 0) - lignes * 15.6 - 22));
  }

  /** Une page de récit montrerait-elle une photo en timbre-poste, ou écrasée par sa voisine ? */
  function photosTropPetites(photos, texte, sorte, chapitre = false) {
    if (!photos.length || photos.some((p) => !p.format)) return false;
    if (photos.length === 1) {
      const layout = chapitre ? "layout_chapter_map" : layoutDeRecit(photos, texte, sorte, false);
      const cadre = cadreSurMesure(layout, photos[0], true);
      return Boolean(cadre) && cadre.l * cadre.h < TAILLE_MIN * SURFACE_PAGE;
    }
    if (photos.length === 3 && trioDe(photos, texte, sorte)) return false;
    if (photos.length === 2 && !chapitre && sorte === "suite" && contourneADeux(texte, photos, { sorte })) return false;
    const n = photos.length;
    return !rangeeSurMesure(photos, LARGEUR_COLONNE - ECART_BANDE * (n - 1) - JEU_BANDE, hauteurDeBande(texte, sorte, chapitre)).bonne;
  }

  /**
   * **La case prend la forme de la photo** (Paul, 19/12/2026 : « je veux
   * toujours une proportion des photos agréable à regarder »). Un gabarit à
   * une photo avait une case de forme fixe ; une photo d'une autre forme y
   * était réduite — une vue en largeur à côté de la carte, 136 × 102 pt.
   *
   * Les boîtes où la case peut se tailler, `[largeur, hauteur]` les plus
   * grandes en points : celle d'avant d'abord, puis celle d'une photo en
   * largeur (et, dans la zone flottante, d'un groupe en hauteur). À côté d'un
   * post-it, la zone flottante lui laisse sa place.
   */
  const BOITES_SUR_MESURE = {
    layout_chapter_map: () => [[136, 196], [168, 140]],
    layout_story_facts: (encart, place) => boitesFlottantes(encart, place),
    // La photo au-dessus, le post-it dessous : 115 pt pour lui.
    flottante_empilee: (encart, place) => [[300, Math.min(place - 115, 270)]],
    layout_story_opener: (encart, place) => boitesFlottantes(encart, place),
    // Entre les deux moitiés du récit, à côté du post-it.
    layout_recit_encart_milieu: (encart, place = 180) => [[134, 180], [178, Math.max(180, Math.min(place, 250))]],
  };
  /**
   * La zone sous le récit : la photo y grandit jusqu'à la remplir (`place`, en
   * points), au lieu de rester à 162 pt de haut au milieu d'un blanc. À côté
   * d'un post-it, elle lui laisse sa largeur.
   */
  const boitesFlottantes = (encart, place = 172) => {
    const h = Math.max(172, Math.min(place, encart ? 250 : 330));
    return [[165, 162], [130, 172], [encart ? 190 : 230, 162], [encart ? 190 : 300, h]];
  };

  /**
   * La case `{ l, h }` d'une photo seule sur sa page, ou `null` : la plus
   * grande que ses boîtes permettent. Un groupe garde son format exact ; les
   * autres perdent un tiers au plus (`MAX_ROGNAGE`), et ce qu'on rogne compte
   * contre la boîte.
   */
  function cadreSurMesure(layout, photo, encart = false, place = undefined) {
    const boites = BOITES_SUR_MESURE[layout]?.(encart, place);
    return boites && photo?.format ? cadreDansBoites(photo, boites) : null;
  }

  function cadreDansBoites(photo, boites) {
    const f = photo.format;
    const essais = boites.map(([L, H]) => {
      const c = photo.groupe ? f : Math.min(f / (1 - MAX_ROGNAGE), Math.max(f * (1 - MAX_ROGNAGE), L / H));
      const l = Math.min(L, c * H);
      return { l: Math.round(l), h: Math.round(l / c), note: (l * l * (1 - rognage(f, c) / 2)) / c };
    });
    const { l, h } = essais.reduce((a, b) => (b.note > a.note ? b : a));
    return { l, h };
  }

  /** La place d'une planche : la feuille moins ses marges de sécurité et ce que l'inclinaison y prend ; sous un bandeau, moins lui. */
  const PLANCHE = { largeur: 358, hauteur: 545, hauteurIntro: 472 };
  const photosEnRangees = (photos, { cadres }) =>
    photos.map((p, i) => ({ url: p.src, cadre: cadres[i], ...(p.format < cadres[i].l / cadres[i].h ? { focus: "50% 30%" } : {}) }));

  function placerPhotos(layout, photos, imposes = null, { encart = false, place = undefined } = {}) {
    if (!imposes && photos.length === 1) {
      const cadre = cadreSurMesure(layout, photos[0], encart, place);
      if (cadre) return [{ url: photos[0].src, cadre, ...(photos[0].format < cadre.l / cadre.h ? { focus: "50% 30%" } : {}) }];
    }
    const formats = imposes || FORMATS_EMPLACEMENTS[layout]?.[photos.length];
    // Une photo rognée au-delà du plafond serait réduite : mieux vaut en rogner
    // deux un peu.
    const cout = (ordre) =>
      ordre.reduce((total, photo, i) => total + rognage(photo.format, formats[i]) + (rognage(photo.format, formats[i]) > MAX_ROGNAGE ? 1 : 0), 0);
    // Des emplacements imposés viennent avec leur ordre, déjà le meilleur.
    const ordre =
      !imposes && formats && photos.every((p) => p.format)
        ? permutations(photos).reduce((meilleur, essai) => (cout(essai) < cout(meilleur) ? essai : meilleur))
        : photos;

    return ordre.map((photo, i) => {
      const cadre = formats?.[i];
      if (photo.groupe || rognage(photo.format, cadre) > MAX_ROGNAGE) {
        return { url: photo.src, fit: "contain", ...(photo.format && cadre ? { tirage: tirageReduit(photo.format, cadre) } : {}) };
      }
      if (photo.format && cadre && photo.format < cadre) return { url: photo.src, focus: "50% 30%", formatCase: cadre };
      return photo.src;
    });
  }

  /**
   * Les photos rendues d'une page. Quand le fun fact y prend l'emplacement
   * d'une photo (`plan.caseEncart`), les photos vont, dans l'ordre retenu,
   * dans les emplacements qu'il laisse : le gabarit les lit dans l'ordre des
   * emplacements, en sautant celui du fun fact.
   */
  function photosRendues(plan, gabarit) {
    if (gabarit === "layout_recit_photo" && plan.photos.length === 2) {
      const deux = contourneADeux(plan.texte, plan.photos, plan);
      if (deux) {
        return deux.ordre.map((k, i) => {
          const cadre = deux.cadres[i];
          const p = plan.photos[k];
          return { url: p.src, cadre, ...(p.format < cadre.l / cadre.h ? { focus: "50% 30%" } : {}) };
        });
      }
    }
    if (gabarit === "layout_recit_photo" && plan.photos.length === 1) {
      const seule = contourneSeule(plan.texte, plan.photos[0], plan);
      if (seule) return [{ url: plan.photos[0].src, cadre: seule.cadre, focus: "50% 30%" }];
    }
    if (!plan.caseEncart) {
      // Ce que le récit laisse sous lui : la ligne vide, et 64 pt pour le fil
      // et le coin que l'inclinaison lève.
      const place = plan.genre === "recit" ? placeSousLeRecit(plan.texte, plan.sorte, plan.taille) : undefined;
      if (flottanteEmpilee(plan)) return placerPhotos("flottante_empilee", plan.photos, null, { encart: true, place });
      return placerPhotos(gabarit, plan.photos, null, { encart: Boolean(plan.encart), place });
    }
    const { c, ordre, gabarit: avecCase } = plan.caseEncart;
    const formats = formatsAvecCase(avecCase, plan.photos.length).filter((_, i) => i !== c);
    return placerPhotos(avecCase, ordre.map((k) => plan.photos[k]), formats);
  }

  /**
   * Combien de photos une bande de récit porte : **deux**.
   *
   * La règle en mettait trois dès que l'étape n'était pas surtout en paysage,
   * en raisonnant sur le rognage — trois colonnes étroites coupent une photo
   * en largeur de 58 %, une portrait non. C'est juste, et ça ne dit rien de la
   * **taille** des images, qui est ce que le lecteur voit.
   *
   * Mesuré sur une page du carnet de Gaëlle, à colonne égale (349 pt) :
   *
   *     trois cases   156 pt de large   bande plafonnée à 229 pt
   *     deux cases    217 pt            bande plafonnée à 310 pt
   *
   * Près du double en largeur comme en hauteur, soit quatre fois la surface.
   * Le plafond est celui de `bandeAjustee` : la hauteur où les photos se
   * rogneraient de plus d'un quart. Le relever ne sert à rien — à trois
   * colonnes, une bande plus haute n'élargit pas les images, elle les tranche
   * (rendu du 06/12/2026, écarté). C'est la largeur qui manque, et seule une
   * case de moins la donne.
   *
   * La troisième photo n'est pas perdue : elle part sur les planches de fin
   * d'étape, dont les emplacements sont plus grands encore. Mesuré sur
   * cinquante étapes synthétiques, aucune photo n'est écartée — le carnet
   * s'allonge d'environ 5 %, et c'est le prix assumé (Hugo, 06/12/2026 :
   * « deux pages de plus pour des photos deux fois plus grandes, oui »).
   *
   * Effet de bord voulu : à deux photos, `placeEncart` pose le fun fact **sur
   * la page** plutôt que dans une case de la bande, qui aurait repris aux
   * images la largeur qu'on vient de leur donner.
   *
   * Le **trio** échappe à la règle, dans `structurerEtape` : une grande photo
   * en tête et deux dessous, c'est un bon gabarit à trois images, et il
   * remplit sa page.
   */
  function photosParPageDeRecit() {
    return PHOTOS_PAR_BANDE;
  }

  /**
   * Le gabarit d'une page de récit, d'après les photos qu'elle porte.
   *
   * `layout_hero_top` (grande photo en tête, format 1,35) tient moins de texte
   * que les autres, et ne convient qu'à une photo paysage : une portrait y
   * perdrait 44 % de sa surface. On ne le choisit que si le texte de la page y
   * entre et que la photo y tient sans dépasser le plafond de rognage ; sinon la
   * photo passe en photo flottante (format 1,02) sous le récit.
   */
  function layoutDeRecit(photosDeLaPage, texte, sorte, premiere, court = false) {
    const nbPhotos = photosDeLaPage.length;
    const trio = nbPhotos === 3 ? trioDe(photosDeLaPage, texte, sorte) : null;
    if (trio) return trio;
    const parDefaut = premiere ? "layout_story_opener" : "layout_story_facts";
    if (nbPhotos === 0) return parDefaut;
    // **Une étape sous la taille S** (`court`, moins de 200 signes en tout) :
    // la grande photo en tête tient la page, que le barème exige alors
    // (`carriedByImage`, `payloadValidator.ts`). L'étape tient sur une page
    // depuis qu'elle n'a plus à être paire (21/12/2026) : sa photo n'est plus
    // reléguée sur une page à elle, elle est sur celle du récit — où, petite
    // et flottante, elle laissait les trois quarts de la feuille blancs.
    if (court && nbPhotos === 1) return "layout_hero_top";
    if (nbPhotos === 1) {
      const [photo] = photosDeLaPage;
      // Une photo en hauteur : le récit la contourne (maquette faite à la main).
      if (recitPhotoAdmis(photo, texte, sorte)) return "layout_recit_photo";
      const heroLisible =
        !photo.format || rognage(photo.format, FORMATS_EMPLACEMENTS.layout_hero_top[1][0]) <= MAX_ROGNAGE;
      return heroLisible && signes(texte) <= CAPACITE_PAGE.layout_hero_top[sorte] && heroRemplit(texte, sorte) ? "layout_hero_top" : parDefaut;
    }
    // Deux photos sur une page de suite, dont une en hauteur : le récit la
    // contourne, la seconde tient le bas (Paul, 19/12/2026) — sauf si, côte à
    // côte sous le récit, elles s'impriment plus grandes.
    if (nbPhotos === 2) return sorte === "suite" && contourneMieux(texte, photosDeLaPage, sorte) ? "layout_recit_photo" : "layout_split_left";
    return "layout_collage";
  }



  /** Une étiquette de titre posée sur une photo ne dépasse pas une ligne courte. */
  const MAX_SIGNES_ETIQUETTE = 30;

  /**
   * L'étiquette de titre d'une photo (« Rizières de Banaue ») : la `legende`
   * que l'analyse propose, à défaut sa `scene` avec une majuscule — si elle
   * tient sur une ligne courte. Sinon, pas d'étiquette.
   */
  function etiquetteDe(lu) {
    for (const brut of [lu?.legende, lu?.scene]) {
      const t = typeof brut === "string" ? brut.replace(/\s+/g, " ").trim() : "";
      if (t && t.length <= MAX_SIGNES_ETIQUETTE) return t[0].toUpperCase() + t.slice(1);
    }
    return "";
  }

  /** Les coins où poser le scotch, tour à tour d'une photo à l'autre. */
  const COINS_SCOTCH = ["top-left", "top-right", "top", "bottom-right", "bottom-left"];

  /**
   * L'habillage des photos rendues d'une page (Hugo, 12/10/2026 : « toujours
   * tout ») : chaque photo a son scotch — sauf une photo réduite sans être
   * rognée, dont le cadre épouse l'image, et la pleine page —, et la photo
   * choisie pour la double page porte son étiquette de titre.
   */
  /**
   * Le coin du scotch d'une photo que le récit contourne : jamais celui qui
   * longe la ligne de texte au-dessus d'elle ou la colonne à côté — il
   * mordait sur les dernières lettres (carnet du 15/10/2026).
   */
  const COIN_IMPOSE = { layout_recit_photo: "bottom-right", layout_recit_deux_photos: "top-left" };

  /**
   * Le coin que le post-it recouvre, quand il mord le bord de la photo : il est
   * devant (Paul, 20/12/2026), et un scotch à cet endroit sortirait à moitié
   * de dessous. La photo prend celui d'en face.
   */
  const COIN_SOUS_LE_POSTIT = {
    layout_story_facts: { "bottom-left": "bottom-right" },
    layout_story_opener: { "bottom-left": "bottom-right" },
    layout_recit_deux_photos: { "bottom-left": "bottom-right" },
    layout_recit_encart_milieu: { "top-right": "top-left" },
  };

  /** Le quiz, ses textes composés comme le récit. */
  const quizTypographie = (quiz) =>
    Object.fromEntries(Object.entries(quiz).map(([k, v]) => [k, typeof v === "string" ? typographie(v) : Array.isArray(v) ? v.map((x) => (typeof x === "string" ? typographie(x) : x)) : v]));

  /** La graine de chaque photo habillée, hors du payload : son identifiant. */
  const GRAINES = new WeakMap();
  /** Le nombre de visages de chaque photo habillée, quand l'analyse l'a dit. */
  const VISAGES = new WeakMap();

  /**
   * **Le cadre d'une photo rognée, en SVG** (21/12/2026, sur le carnet de
   * Gaëlle). Rognée par `object-fit: cover`, une photo sort du Chromium 97
   * d'APITemplate en pixels bruts : il découpe le morceau visible et le
   * réenregistre sans compression — 182 images du carnet v7 en Flate, 163 Mo
   * sur 187, 1 951 Ko au lieu de 231 pour une seule photo. Dessinée entière
   * dans un SVG qui la rogne (`preserveAspectRatio … slice`), elle garde son
   * JPEG. `format` est celui de l'image (largeur / hauteur) ; `vue`, le
   * `viewBox` du SVG : l'image entière, que le cadre rogne au centre, ou la
   * partie visible quand elle n'est pas centrée — le haut d'une photo en
   * hauteur dans une case en largeur (`focus` à 30 %), dont la forme est
   * connue. Celle-là s'ancre en haut (`haut`) : si la case perd le bas de sa
   * hauteur au profit d'une étiquette, l'image garde son haut, là où sont les
   * visages, au lieu de se recentrer plus bas.
   */
  function cadrageSvg(objet, source) {
    const r = Number(source?.format);
    if (!(r > 0) || objet.fit === "contain") return;
    const arrondi = (x) => Math.round(x * 10000) / 10000;
    objet.format = arrondi(r);
    objet.vue = `0 0 ${objet.format} 1`;
    const caseFormat = objet.cadre ? objet.cadre.l / objet.cadre.h : objet.formatCase;
    if (objet.focus === "50% 30%" && caseFormat > r) {
      const h = r / caseFormat;
      objet.vue = `0 ${arrondi(0.3 * (1 - h))} ${objet.format} ${arrondi(h)}`;
      objet.haut = true;
    }
  }

  function habillerPhotos(plan, rendues, rangPage) {
    const etiquetee = plan.photos.find((p) => p.id === plan.etiquette);
    return rendues.map((item, k) => {
      const objet = typeof item === "string" ? { url: item } : { ...item };
      const source = plan.photos.find((p) => p.src === objet.url);
      cadrageSvg(objet, source);
      delete objet.formatCase;
      if (source?.id != null) GRAINES.set(objet, graineDe(source.id));
      if (typeof source?.personnes === "number") VISAGES.set(objet, source.personnes);
      if (objet.fit !== "contain" && !plan.pleinePage) {
        const coin = (k === 0 && COIN_IMPOSE[plan.layout]) || COINS_SCOTCH[(rangPage + k) % COINS_SCOTCH.length];
        objet.tape_corner = (plan.encart && COIN_SOUS_LE_POSTIT[plan.layout]?.[coin]) || coin;
      }
      // L'étiquette va sous l'image, dans son emplacement (Gaëlle, 21/12/2026) : l'image y
      // perd la hauteur de l'étiquette. Une photo qu'on ne rogne pas — de groupe, ou
      // montrée entière — n'en porte donc pas.
      if (etiquetee && objet.url === etiquetee.src && objet.fit !== "contain" && !objet.entiere) objet.label = typographie(etiquetee.legende);
      return objet;
    });
  }

  /**
   * Une photo en hauteur que le récit peut contourner : son emplacement est
   * très étroit (format 0,51), une photo carrée ou en largeur y perdrait plus
   * d'un tiers. Le texte, lui, tient la capacité ordinaire de la page.
   */
  function recitPhotoAdmis(photo, texte, sorte) {
    if (!photo?.format || photo.groupe) return false;
    const cap = CAPACITE_PAGE.layout_recit_photo;
    return (
      rognage(photo.format, FORMATS_EMPLACEMENTS.layout_recit_photo[1][0]) <= MAX_ROGNAGE &&
      // Seule, elle ne va qu'à un récit qui descend plus bas qu'elle : sinon le
      // bas de la page reste blanc, et la photo grandit sous le récit.
      (contourneSeule(texte, photo, { sorte })?.vide ?? Infinity) <= VIDE_TOLERE &&
      signes(texte) <= cap[sorte] &&
      texte.length <= PARAGRAPHES_PAR_PAGE[sorte]
    );
  }

  /**
   * Le trio d'une page de suite à trois photos et récit court : une photo en
   * haut, deux en bas (maquettes du 08/10/2026). La variante est celle où les
   * trois photos se rognent le moins — la paysage en haut s'il y en a une —,
   * à condition qu'aucune n'y dépasse le plafond de rognage : une photo
   * réduite dans un trio, c'est un timbre-poste au milieu du collage. Sinon,
   * `null` : la page reste un collage.
   */
  function trioDe(photos, texte, sorte) {
    const cap = CAPACITE_PAGE.layout_trio;
    if (sorte !== "suite" || signes(texte) > cap.suite || texte.length > cap.paragraphes) return null;
    if (photos.some((p) => p.groupe)) return null;
    let meilleur = null;
    for (const layout of ["layout_trio_portrait", "layout_trio_landscape"]) {
      const formats = FORMATS_EMPLACEMENTS[layout][3];
      for (const ordre of permutations(photos)) {
        const pertes = ordre.map((p, i) => (p.format ? rognage(p.format, formats[i]) : 0));
        if (pertes.some((r) => r > MAX_ROGNAGE)) continue;
        const cout = pertes.reduce((a, b) => a + b, 0);
        if (!meilleur || cout < meilleur.cout) meilleur = { layout, cout };
      }
    }
    return meilleur?.layout ?? null;
  }

  /* --------------------------------------------------- ouverture de chapitre */

  /**
   * Ce que tient une ouverture de chapitre : la carte prend 176 pt à droite et
   * la colonne de récit tombe à ~24 caractères par ligne (LAYOUT_KB § « Chapitre
   * ou journée ordinaire »). 500 : c'est le dernier palier où le calibrage du
   * 12/10 (marges de reliure) ne relève aucun débordement.
   */
  const CAPACITE_CHAPITRE = { sansPhoto: 500, deuxPhotos: 300 };

  /** Six points au plus sur une carte (LAYOUT_KB § « Les cartes »). */
  const MAX_POINTS_CARTE = 6;
  /**
   * Les étapes que le trajet d'une carte de chapitre remonte, celle-ci
   * comprise. Depuis que la route en mer contourne les terres, le cadre doit
   * contenir le détour : à six étapes, la page de Cadix montrait toute la
   * croisière depuis Marseille et la ville d'arrivée n'était plus qu'un point
   * (Hugo, 08/12/2026). Trois : l'étape et les deux escales d'avant. Rendu
   * à 3, 4 et 6 sur la page de Cadix — à quatre, Savone est déjà en Italie et
   * le cadre saute à toute la Méditerranée occidentale. Les cartes de ville
   * gardent leur propre compte (`MAX_POINTS_CARTE`) : elles suivent une
   * promenade, pas une traversée.
   */
  const MAX_ETAPES_TRAJET = 3;

  const normaliser = (t) =>
    String(t || "")
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .split(",")[0]
      .trim();

  /** Le lieu de l'étape tel que l'analyse l'a situé, ou `null` s'il n'est pas sûr. */
  function lieuSitue(analyse, contours) {
    const lieu = analyse?.lieu;
    if (!lieu || !contours) return null;
    const pays = String(lieu.pays || "").toUpperCase();
    const lat = Number(lieu.lat);
    const lon = Number(lieu.lon);
    if (!contours[pays] || !Number.isFinite(lat) || !Number.isFinite(lon)) return null;
    if (lat === 0 && lon === 0) return null;
    return { pays, lat, lon, nom: String(lieu.nom || "").trim() };
  }

  /**
   * Tous les lieux où les récits emmènent le voyageur : le lieu de chaque
   * étape, et ceux que l'analyse a relevés dans son récit (une excursion, une
   * traversée). Seuls ceux que l'analyse a situés avec certitude.
   */
  function lieuxDuVoyage(etapes, contours) {
    const lieux = [];
    for (const etape of etapes) {
      const principal = lieuSitue(etape.analyse, contours);
      if (principal) lieux.push(principal);
      for (const lieu of etape.analyse?.lieux || []) {
        const situe = lieuSitue({ lieu }, contours);
        if (situe) lieux.push(situe);
      }
    }
    return lieux;
  }

  /** Un degré au moins de côté (~110 km) : en deçà, la carte ne montre plus où l'on est. */
  const CADRE_MIN_DEGRES = 1;
  /** La marge autour des lieux, de part et d'autre : 20 % de leur étendue. */
  const MARGE_CADRE = 0.2;

  /**
   * Le cadre d'une carte de chapitre : la zone que le voyage parcourt dans ce
   * pays, d'après ce que racontent les récits — et non le pays entier. Un
   * voyage dans les Cyclades se cadre sur les Cyclades ; un tour de la Grèce,
   * sur la Grèce. Le même cadre sert à tous les chapitres du pays : d'une
   * carte à l'autre, on voit le trajet avancer.
   *
   * `[ouest, sud, est, nord]` en degrés, jamais plus grand que le pays (plus
   * une marge), ou `null` sans lieu situé.
   */
  function cadreDuVoyage(lieux, pays, contours, minimum = CADRE_MIN_DEGRES) {
    const dans = lieux.filter((l) => l.pays === pays);
    if (!dans.length) return null;
    let o = Math.min(...dans.map((l) => l.lon));
    let e = Math.max(...dans.map((l) => l.lon));
    let s = Math.min(...dans.map((l) => l.lat));
    let n = Math.max(...dans.map((l) => l.lat));
    // Un degré de longitude rétrécit avec la latitude : le minimum se compte
    // en distance, pas en degrés bruts.
    const cosLat = Math.max(0.2, Math.cos((((s + n) / 2) * Math.PI) / 180));
    const elargir = (a, b, min) => {
      const c = (a + b) / 2;
      const demi = Math.max(((b - a) * (1 + 2 * MARGE_CADRE)) / 2, min / 2);
      return [c - demi, c + demi];
    };
    [s, n] = elargir(s, n, minimum);
    [o, e] = elargir(o, e, minimum / cosLat);

    // Pas au-delà du pays : un voyage qui le parcourt en entier retrouve la
    // carte du pays.
    const rings = contours?.[pays]?.rings;
    if (rings?.length) {
      const lons = rings.flat().map((p) => p[0]);
      const lats = rings.flat().map((p) => p[1]);
      const marge = 0.3;
      o = Math.max(o, Math.min(...lons) - marge);
      e = Math.min(e, Math.max(...lons) + marge);
      s = Math.max(s, Math.min(...lats) - marge);
      n = Math.min(n, Math.max(...lats) + marge);
    }
    const arrondi = (v) => Math.round(v * 1000) / 1000;
    return [arrondi(o), arrondi(s), arrondi(e), arrondi(n)];
  }

  /**
   * Le cadre d'un chemin : la boîte de ses points, élargie de la même marge
   * que `cadreDuVoyage`, mais **sans se brider à un pays**. Une carte de
   * chapitre montre le trajet réellement parcouru (Hugo, 08/12/2026), et une
   * croisière change de pays tous les deux jours.
   */
  function cadreDuChemin(points, minimum = CADRE_MIN_DEGRES) {
    if (!points.length) return null;
    let o = Math.min(...points.map((l) => l.lon));
    let e = Math.max(...points.map((l) => l.lon));
    let s = Math.min(...points.map((l) => l.lat));
    let n = Math.max(...points.map((l) => l.lat));
    const cosLat = Math.max(0.2, Math.cos((((s + n) / 2) * Math.PI) / 180));
    const elargir = (a, b, min) => {
      const c = (a + b) / 2;
      const demi = Math.max(((b - a) * (1 + 2 * MARGE_CADRE)) / 2, min / 2);
      return [c - demi, c + demi];
    };
    [s, n] = elargir(s, n, minimum);
    [o, e] = elargir(o, e, minimum / cosLat);
    const arrondi = (v) => Math.round(v * 1000) / 1000;
    return [arrondi(o), arrondi(s), arrondi(e), arrondi(n)];
  }

  /**
   * Un séjour en un seul lieu — une ville, une île : tous les lieux du voyage
   * dans le pays tiennent dans ~30 km. Sa première carte montre le pays et y
   * situe la ville ; les suivantes zooment sur la ville et y tracent les
   * déplacements (LAYOUT_KB § « Les cartes »).
   */
  const ETENDUE_SEJOUR = 0.3;
  /** Trois kilomètres de côté au moins pour une carte de ville : deux rues voisines n'en font pas une carte. */
  const CADRE_MIN_VILLE = 0.03;
  /** Lieux nouveaux nommés sur une carte de ville : au-delà, les noms se chevauchent. */
  const MAX_NOUVEAUX_VILLE = 3;

  function sejourUnique(lieux, pays, principaux = null) {
    const dans = lieux.filter((l) => l.pays === pays);
    if (!dans.length) return false;
    // **Une escale n'est pas un séjour** (Hugo, 08/12/2026). La règle ne
    // regardait que la géographie : un seul arrêt dans un pays tient
    // forcément dans trente kilomètres, et toute escale de croisière passait
    // donc pour un séjour — carte du pays, jamais le trajet. Il faut y rester
    // au moins deux étapes.
    if (principaux && principaux.filter((l) => l.pays === pays).length < 2) return false;
    const lats = dans.map((l) => l.lat);
    const lons = dans.map((l) => l.lon);
    const cosLat = Math.max(0.2, Math.cos((((Math.min(...lats) + Math.max(...lats)) / 2) * Math.PI) / 180));
    return (
      Math.max(...lats) - Math.min(...lats) <= ETENDUE_SEJOUR &&
      (Math.max(...lons) - Math.min(...lons)) * cosLat <= ETENDUE_SEJOUR
    );
  }

  /**
   * Le pays entier, avec la même marge que le plafond de `cadreDuVoyage` —
   * mais le pays tel qu'on le reconnaît : son plus grand territoire et les
   * terres à moins de deux degrés (la Corse), pas l'outre-mer (la boîte de la
   * France va jusqu'à la Guyane). Le lieu du séjour y est toujours.
   */
  function cadreDuPays(pays, contours, lieu = null) {
    const tous = contours?.[pays]?.rings;
    if (!tous?.length) return null;
    const boite = (ring) => [
      Math.min(...ring.map((p) => p[0])),
      Math.min(...ring.map((p) => p[1])),
      Math.max(...ring.map((p) => p[0])),
      Math.max(...ring.map((p) => p[1])),
    ];
    const aire = (b) => (b[2] - b[0]) * (b[3] - b[1]);
    const boites = tous.map(boite);
    const principal = boites.reduce((a, b) => (aire(b) > aire(a) ? b : a));
    const proches = boites.filter(
      (b) => b[0] <= principal[2] + 2 && principal[0] - 2 <= b[2] && b[1] <= principal[3] + 2 && principal[1] - 2 <= b[3],
    );
    const lons = proches.flatMap((b) => [b[0], b[2]]).concat(lieu ? [lieu.lon] : []);
    const lats = proches.flatMap((b) => [b[1], b[3]]).concat(lieu ? [lieu.lat] : []);
    const marge = 0.3;
    const arrondi = (v) => Math.round(v * 1000) / 1000;
    return [
      arrondi(Math.min(...lons) - marge),
      arrondi(Math.min(...lats) - marge),
      arrondi(Math.max(...lons) + marge),
      arrondi(Math.max(...lats) + marge),
    ];
  }


  /* ------------------------------------------------------- route maritime ---
   * **Un trajet en mer ne traverse pas les terres** (Hugo, 08/12/2026) :
   * « l'arc ne doit jamais passer à l'intérieur des frontières terrestres ».
   * Barcelone → Cadix traçait une droite de 1 000 km au travers de l'Espagne.
   *
   * La route se cherche en degrés, avant tout cadrage : le détour décide du
   * cadre, pas l'inverse. Les terres sont peintes dans une grille par
   * balayage de lignes, puis un A* à huit voisins cherche la mer, et le
   * chemin est simplifié. Éprouvé sur les quatre jambes de la croisière de
   * Gaëlle, Gibraltar compris.
   */
  /** Le pas de la grille, en degrés : ~5,5 km, le détroit de Gibraltar en fait 14. */
  const PAS_MER = 0.05;
  /**
   * La marge autour des deux ports. Il faut qu'elle contienne le détour :
   * Barcelone → Lisbonne passe par Gibraltar, 2,5° au sud des deux ports, et
   * ne trouvait aucune route sous 4°.
   */
  const MARGE_MER = 4;
  /** Peint les anneaux de terre dans une grille booléenne, par balayage. */
  function peindreTerres(anneaux, boite, pas) {
    const [o, s, e, n] = boite;
    const L = Math.ceil((e - o) / pas);
    const H = Math.ceil((n - s) / pas);
    const terre = new Uint8Array(L * H);
    for (const ring of anneaux) {
      for (let j = 0; j < H; j += 1) {
        const y = s + (j + 0.5) * pas;
        const x = [];
        for (let i = 0; i < ring.length; i += 1) {
          const [x1, y1] = ring[i];
          const [x2, y2] = ring[(i + 1) % ring.length];
          if (y1 === y2) continue;
          if (y >= Math.min(y1, y2) && y < Math.max(y1, y2)) {
            x.push(x1 + ((y - y1) / (y2 - y1)) * (x2 - x1));
          }
        }
        x.sort((a, b) => a - b);
        for (let k = 0; k + 1 < x.length; k += 2) {
          const d = Math.max(0, Math.floor((x[k] - o) / pas));
          const f = Math.min(L - 1, Math.ceil((x[k + 1] - o) / pas));
          for (let i = d; i <= f; i += 1) terre[j * L + i] = 1;
        }
      }
    }
    return { terre, L, H, o, s, pas };
  }

  /** A* à huit voisins sur les cases de mer. */
  function router(g, depart, arrivee) {
    const { terre, L, H } = g;
    const idx = (i, j) => j * L + i;
    const cle = (i, j) => j * L + i;
    const dist = new Float64Array(L * H).fill(Infinity);
    const vient = new Int32Array(L * H).fill(-1);
    const vu = new Uint8Array(L * H);
    const h = (i, j) => Math.hypot(i - arrivee[0], j - arrivee[1]);
    const file = [[h(...depart), cle(...depart)]];
    dist[cle(...depart)] = 0;
    const but = cle(...arrivee);
    while (file.length) {
      file.sort((a, b) => a[0] - b[0]);
      const [, c] = file.shift();
      if (vu[c]) continue;
      vu[c] = 1;
      if (c === but) break;
      const i = c % L;
      const j = (c - i) / L;
      for (let di = -1; di <= 1; di += 1)
        for (let dj = -1; dj <= 1; dj += 1) {
          if (!di && !dj) continue;
          const a = i + di;
          const b = j + dj;
          if (a < 0 || b < 0 || a >= L || b >= H) continue;
          const v = idx(a, b);
          if (terre[v] && v !== but) continue;
          const d = dist[c] + Math.hypot(di, dj);
          if (d < dist[v]) {
            dist[v] = d;
            vient[v] = c;
            file.push([d + h(a, b), v]);
          }
        }
    }
    if (!Number.isFinite(dist[but])) return null;
    const chemin = [];
    for (let c = but; c !== -1; c = vient[c]) chemin.push([c % L, (c - (c % L)) / L]);
    return chemin.reverse();
  }

  const distanceAuSegmentMer = (p, a, b) => {
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const l2 = dx * dx + dy * dy;
    const t = l2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2)) : 0;
    return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
  };

  function simplifierChemin(points, tol) {
    if (points.length < 3) return points;
    const garder = new Uint8Array(points.length);
    garder[0] = garder[points.length - 1] = 1;
    const pile = [[0, points.length - 1]];
    while (pile.length) {
      const [a, b] = pile.pop();
      let max = 0;
      let k = -1;
      for (let i = a + 1; i < b; i += 1) {
        const d = distanceAuSegmentMer(points[i], points[a], points[b]);
        if (d > max) {
          max = d;
          k = i;
        }
      }
      if (max > tol && k > 0) {
        garder[k] = 1;
        pile.push([a, k], [k, b]);
      }
    }
    return points.filter((_, i) => garder[i]);
  }

  /**
   * Deux cases de mer, une près de chaque bout (à `rayon` cases au plus), qui
   * baignent dans la même mer — celles qui rapprochent le plus les deux ports
   * de l'eau. `null` quand aucune mer ne les relie. Les mers ne sont
   * parcourues que là où on les croise : autour des deux bouts.
   */
  function dansLaMemeMer(g, ca, cb, rayon) {
    const { terre, L, H } = g;
    const mer = new Int32Array(L * H);
    let mers = 0;
    const parcourir = (depart) => {
      mers += 1;
      mer[depart] = mers;
      const pile = [depart];
      while (pile.length) {
        const c = pile.pop();
        const i = c % L;
        const j = (c - i) / L;
        for (let dj = -1; dj <= 1; dj += 1)
          for (let di = -1; di <= 1; di += 1) {
            const a = i + di;
            const b = j + dj;
            if (a < 0 || b < 0 || a >= L || b >= H) continue;
            const k = b * L + a;
            if (terre[k] || mer[k]) continue;
            mer[k] = mers;
            pile.push(k);
          }
      }
    };
    const proches = ([i0, j0]) => {
      const parMer = new Map();
      for (let dj = -rayon; dj <= rayon; dj += 1)
        for (let di = -rayon; di <= rayon; di += 1) {
          const i = i0 + di;
          const j = j0 + dj;
          if (i < 0 || j < 0 || i >= L || j >= H) continue;
          const k = j * L + i;
          if (terre[k]) continue;
          if (!mer[k]) parcourir(k);
          const d = Math.hypot(di, dj);
          const garde = parMer.get(mer[k]);
          if (!garde || d < garde[2]) parMer.set(mer[k], [i, j, d]);
        }
      return parMer;
    };
    const pres = proches(ca);
    const loin = proches(cb);
    let choix = null;
    for (const [n, x] of pres) {
      const y = loin.get(n);
      if (y && (!choix || x[2] + y[2] < choix[0])) choix = [x[2] + y[2], [x[0], x[1]], [y[0], y[1]]];
    }
    return choix ? [choix[1], choix[2]] : null;
  }

  /** La route maritime entre deux points, ou null si la grille ne passe pas. */
  function routeMaritime(a, b, anneaux, pas = 0.1, marge = 2) {
    const boite = [
      Math.min(a[0], b[0]) - marge,
      Math.min(a[1], b[1]) - marge,
      Math.max(a[0], b[0]) + marge,
      Math.max(a[1], b[1]) + marge,
    ];
    const dans = anneaux.filter((r) => {
      const lons = r.map((p) => p[0]);
      const lats = r.map((p) => p[1]);
      return Math.max(...lons) >= boite[0] && Math.min(...lons) <= boite[2] && Math.max(...lats) >= boite[1] && Math.min(...lats) <= boite[3];
    });
    const g = peindreTerres(dans, boite, pas);
    // **On écarte la route du rivage d'une case.** Collée à la côte, elle
    // zigzague au pas de la grille : beaucoup de longueur dans peu d'espace,
    // et les tirets s'y tassent au point de redevenir un trait plein. Un
    // bateau passe au large, de toute façon.
    const brute = g.terre;
    const large = new Uint8Array(g.terre);
    for (let j = 0; j < g.H; j += 1)
      for (let i = 0; i < g.L; i += 1) {
        if (!g.terre[j * g.L + i]) continue;
        for (let dj = -1; dj <= 1; dj += 1)
          for (let di = -1; di <= 1; di += 1) {
            const a = i + di;
            const b = j + dj;
            if (a >= 0 && b >= 0 && a < g.L && b < g.H) large[b * g.L + a] = 1;
          }
      }
    g.terre = large;
    const vers = (p) => [
      Math.max(0, Math.min(g.L - 1, Math.round((p[0] - g.o) / pas))),
      Math.max(0, Math.min(g.H - 1, Math.round((p[1] - g.s) / pas))),
    ];
    // **Un port est enclavé dans la grille.** À 11 km de résolution, sa case et
    // ses voisines sont peintes en terre : il faut le raccrocher à la mer la
    // plus proche, et relier le port à ce point par un trait droit.
    const auLarge = (p) => {
      const [i0, j0] = vers(p);
      if (!g.terre[j0 * g.L + i0]) return [i0, j0];
      for (let r = 1; r <= 12; r += 1) {
        let meilleur = null;
        for (let di = -r; di <= r; di += 1)
          for (let dj = -r; dj <= r; dj += 1) {
            if (Math.max(Math.abs(di), Math.abs(dj)) !== r) continue;
            const i = i0 + di;
            const j = j0 + dj;
            if (i < 0 || j < 0 || i >= g.L || j >= g.H) continue;
            if (g.terre[j * g.L + i]) continue;
            const d2 = di * di + dj * dj;
            if (!meilleur || d2 < meilleur[2]) meilleur = [i, j, d2];
          }
        if (meilleur) return [meilleur[0], meilleur[1]];
      }
      return null;
    };
    const d = auLarge(a);
    const f = auLarge(b);
    let brut = d && f ? router(g, d, f) : null;
    // **La mer la plus proche d'un port n'est pas toujours la bonne.** Avec
    // les contours détaillés, c'est parfois un bassin fermé — l'estuaire du
    // Tage derrière Lisbonne, la baie de Gibraltar — d'où aucune route ne
    // sort ; et l'écart d'une case au rivage referme un détroit de moins de
    // trois cases (Gibraltar : 14 km, le pas en fait 5,5). On raccroche alors
    // les deux ports à une même mer, d'abord au large, puis au plus près des
    // côtes. Mesuré sur la croisière de Gaëlle (Hugo, 09/12/2026) : deux des
    // huit jambes ne passaient pas, Gibraltar → Lisbonne et Cadix → Malaga.
    if (!brut) {
      for (const terre of [large, brute]) {
        g.terre = terre;
        const bouts = dansLaMemeMer(g, vers(a), vers(b), 12);
        brut = bouts ? router(g, bouts[0], bouts[1]) : null;
        if (brut) break;
      }
    }
    if (!brut) return null;
    const geo = brut.map(([i, j]) => [g.o + (i + 0.5) * pas, g.s + (j + 0.5) * pas]);
    geo[0] = a;
    geo[geo.length - 1] = b;
    // Passée au ras des côtes, la route garde ses coudes : simplifiée comme
    // au large, elle coupait la pointe de Tarifa.
    const tolerance = pas * (g.terre === brute ? 0.75 : 1.8);
    return { chemin: simplifierChemin(geo, tolerance), cases: brut.length, mer: g.terre.filter((v) => !v).length, total: g.L * g.H };
  }

  /**
   * Les points de passage d'une jambe en mer entre deux lieux (`{ lon, lat }`) :
   * la route qui contourne les terres, sans ses deux bouts — une liste vide
   * quand la ligne droite passe déjà au large. `null` quand la mer ne relie
   * pas les deux lieux (l'un est dans les terres, ou la grille ne trouve pas
   * de passage), ou sans contours pour le dire. Les cartes de chapitre et
   * celle de la quatrième de couverture s'en servent toutes deux : le même
   * voyage ne passe pas par la mer dans le carnet et par-dessus l'Espagne au
   * dos.
   */
  function passagesEnMer(de, vers, terres) {
    if (!de || !vers || !terres?.length) return null;
    let route = null;
    try {
      route = routeMaritime([de.lon, de.lat], [vers.lon, vers.lat], terres, PAS_MER, MARGE_MER);
    } catch {
      route = null;
    }
    return route ? route.chemin.slice(1, -1) : null;
  }

  /** Le lieu principal de chaque étape, dans l'ordre : l'itinéraire du voyage. */
  function lieuxDEtape(etapes, contours) {
    return etapes.map((e) => lieuSitue(e.analyse, contours)).filter(Boolean);
  }

  /**
   * Tous les cadres dont les cartes du carnet auront besoin : de quoi charger
   * les bons contours. Depuis que les cartes de chapitre suivent le trajet
   * réel, leur cadre peut déborder de son pays — d'où le cadre du voyage
   * entier, qui les couvre tous.
   */
  function cadresDesCartes(etapes, contours) {
    const lieux = lieuxDuVoyage(etapes, contours);
    return [cadreDuChemin(lieux)].concat([...new Set(lieux.map((l) => l.pays))]
      .flatMap((pays) =>
        sejourUnique(lieux, pays, lieuxDEtape(etapes, contours))
          ? [
              cadreDuPays(pays, contours, lieux.find((l) => l.pays === pays)),
              cadreDuVoyage(lieux, pays, contours, CADRE_MIN_VILLE),
            ]
          : [cadreDuVoyage(lieux, pays, contours)],
      ))
      .filter(Boolean);
  }

  /** Les pays où le carnet ouvre une carte de chapitre : de quoi charger leurs régions. */
  function paysDesCartes(etapes, contours) {
    return [...new Set(lieuxDuVoyage(etapes, contours).map((l) => l.pays))];
  }

  /** Les cadres des cartes de ville (séjour en un seul lieu) : ceux qui prennent les rues d'OpenStreetMap. */
  function cadresDesVilles(etapes, contours) {
    const lieux = lieuxDuVoyage(etapes, contours);
    return [...new Set(lieux.map((l) => l.pays))]
      .filter((pays) => sejourUnique(lieux, pays, lieuxDEtape(etapes, contours)))
      .map((pays) => cadreDuVoyage(lieux, pays, contours, CADRE_MIN_VILLE))
      .filter(Boolean);
  }

  /* ----------------------------------------------- photos ↔ passages du récit */

  /**
   * Pour chaque paragraphe d'origine, la page qui en porte le plus. Les pages
   * sont faites de morceaux de paragraphes, dans l'ordre : un paragraphe coupé
   * entre deux pages appartient à celle qui en a la plus grande part.
   */
  function pageDeChaqueParagraphe(paragraphes, pages) {
    const parts = paragraphes.map(() => new Map());
    let i = 0;
    let reste = paragraphes[0]?.length ?? 0;
    pages.forEach((page, p) => {
      for (const morceau of page) {
        if (i >= paragraphes.length) return;
        parts[i].set(p, (parts[i].get(p) || 0) + morceau.length);
        reste -= morceau.length;
        // Les coupes retirent une ou deux espaces : un reste de 3 signes est épuisé.
        if (reste <= 3) {
          i += 1;
          reste = paragraphes[i]?.length ?? 0;
        }
      }
    });
    return parts.map((m) => [...m.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0);
  }

  /** La valeur la plus fréquente ; à égalité, la plus petite. */
  function mode(valeurs) {
    const compte = new Map();
    for (const v of valeurs) compte.set(v, (compte.get(v) || 0) + 1);
    return [...compte.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]?.[0] ?? 0;
  }

  /**
   * Répartit les photos d'une étape entre ses pages de récit ; ce qui n'y tient
   * pas va **en fin d'étape** (`fin`), sur les pages de photos qui suivent le
   * récit — jamais entre deux pages de récit (LAYOUT_KB § « Structure d'une
   * étape »).
   *
   * 1. **Chaque photo vise la page du passage qu'elle illustre** — le
   *    paragraphe que l'analyse lui a attribué. Sans analyse, ou sans
   *    paragraphe, elle vise la page qui correspond à son rang dans l'étape :
   *    les premières photos sur la première page, et ainsi de suite.
   * 2. **Les photos d'une même scène restent ensemble** (même arrière-plan,
   *    même libellé `scene`) : le groupe vise la page que vise la majorité de
   *    ses photos, et il ne se coupe que s'il dépasse ce qu'une page porte.
   * 3. La page `p` porte au plus `caps[p]` photos. L'ouverture de chapitre en
   *    porte une au-dessus de sa carte, ou deux en bande sous un récit court
   *    (`chapitreDeux`).
   * 4. Le surplus d'une page va sur la page de récit la plus proche qui a de la
   *    place, puis en fin d'étape. Chaque liste garde l'ordre du voyage.
   */
  function affecterPhotos({ pages, paragraphes, photos, caps }) {
    const n = pages.length;
    const cap = caps;
    const pageDuParagraphe = pageDeChaqueParagraphe(paragraphes, pages);

    const cible = photos.map((photo, rang) => {
      const par = photo.paragraphe;
      if (Number.isInteger(par) && par >= 0 && par < paragraphes.length) return pageDuParagraphe[par];
      return Math.min(n - 1, Math.floor((rang * n) / Math.max(1, photos.length)));
    });

    // Groupes de scène, dans l'ordre de leur première photo.
    const groupes = [];
    const parScene = new Map();
    photos.forEach((photo, rang) => {
      const cle = photo.scene ? `s:${normaliser(photo.scene)}` : `p:${rang}`;
      if (!parScene.has(cle)) {
        parScene.set(cle, { membres: [] });
        groupes.push(parScene.get(cle));
      }
      parScene.get(cle).membres.push(rang);
    });
    for (const g of groupes) g.cible = mode(g.membres.map((r) => cible[r]));
    groupes.sort((a, b) => a.cible - b.cible || b.membres.length - a.membres.length);

    const poses = pages.map(() => []);
    const surplus = pages.map(() => []);
    for (const g of groupes) {
      const place = Math.max(0, cap[g.cible] - poses[g.cible].length);
      g.membres.forEach((r, k) => (k < place ? poses[g.cible] : surplus[g.cible]).push(r));
    }
    const distance = (a, b) => Math.abs(a - b) + (a < b ? 0.5 : 0); // à égalité, après plutôt qu'avant
    const peutRecevoir = (q) => poses[q].length < cap[q];

    // Le surplus va d'abord sur les pages de récit qui ont de la place, la
    // plus proche du passage d'abord ; le reste, en fin d'étape.
    const fin = [];
    surplus.forEach((liste, p) => {
      for (const r of liste) {
        const q = pages.map((_, k) => k).filter(peutRecevoir).sort((a, b) => distance(p, a) - distance(p, b))[0];
        if (q === undefined) fin.push(r);
        else poses[q].push(r);
      }
    });
    const ordre = (liste) => [...liste].sort((a, b) => a - b).map((r) => photos[r]);
    return { recit: poses.map(ordre), fin: ordre(fin) };
  }

  /**
   * Les coupes possibles d'un paragraphe, de la meilleure à la pire : une fin
   * de phrase (chaque morceau garde 40 signes au moins), une virgule (60), un
   * espace (80) — et ce que chacune coûte de plus qu'une fin de phrase.
   */
  const COUPES = [
    { motif: /[.!?…]\s/g, min: 40, cout: 0 },
    { motif: /,\s/g, min: 60, cout: 25 },
    { motif: / /g, min: 80, cout: 60 },
  ];

  /**
   * Coupe un paragraphe au plus près de `cible` signes, sans dépasser `max` :
   * de préférence sur une fin de phrase, même un peu plus loin qu'une virgule
   * ou un espace. `null` s'il n'y a pas de coupe possible.
   */
  function couperPres(paragraphe, cible, max) {
    let meilleure = null;
    const voix = longueurDeLaVoix(paragraphe);
    for (const { motif, min, cout } of COUPES) {
      for (const m of paragraphe.matchAll(motif)) {
        const c = m.index + m[0].length;
        if (c - voix < min || c > max || paragraphe.length - c < min) continue;
        const note = Math.abs(c - cible) + cout;
        if (!meilleure || note < meilleure.note) meilleure = { c, note };
      }
    }
    if (!meilleure) return null;
    return [paragraphe.slice(0, meilleure.c).trim(), paragraphe.slice(meilleure.c).trim()];
  }

  /**
   * Répartit le récit sur exactement `k` pages, chacune remplie à peu près
   * dans la même proportion de ce qu'elle tient —
   * le scénario A : le texte qui dépassait à peine d'une page s'étale à parts
   * égales sur deux. `capacites[i]` : `{ signes, paragraphes }` de la page `i`.
   * Un paragraphe se coupe au besoin sur une fin de phrase (`couperAuPlus`).
   * `null` si le récit ne se partage pas ainsi (trop court pour `k` pages, ou
   * trop long pour leurs capacités).
   */
  function repartirRecit(paragraphes, k, capacites) {
    if (!paragraphes.length || k < 1) return null;
    const file = [...paragraphes];
    const pages = [];
    for (let i = 0; i < k; i += 1) {
      const cap = capacites[i];
      const page = [];
      if (i === k - 1) {
        page.push(...file.splice(0));
      } else {
        // Chaque page reçoit une part du reste à la mesure de ce qu'elle tient :
        // la colonne étroite d'une ouverture de chapitre en prend moins
        // qu'une page de suite pleine largeur.
        const restantes = capacites.slice(i).reduce((t, c) => t + c.signes, 0);
        const cible = ((signes(file) - (k - i - 1)) * cap.signes) / restantes;
        while (file.length && page.length < cap.paragraphes) {
          const actuel = page.length ? signes(page) + 1 : 0;
          const p = file[0];
          if (actuel + p.length <= Math.min(cap.signes, cible + 40)) {
            page.push(file.shift());
            continue;
          }
          // Trop long : on en coupe le début au plus près de la cible.
          const coupe = couperPres(p, Math.round(cible) - actuel, cap.signes - actuel);
          if (coupe) {
            page.push(coupe[0]);
            file[0] = coupe[1];
          } else if (!page.length && p.length <= cap.signes) {
            page.push(file.shift());
          }
          break;
        }
      }
      if (!page.length) return null;
      pages.push(page);
    }
    const derniere = pages[k - 1];
    if (signes(derniere) > capacites[k - 1].signes || derniere.length > capacites[k - 1].paragraphes) return null;
    return pages;
  }

  /** Répartit `n` photos sur `q` pages, au plus près de parts égales : 7 sur 2 → [4, 3]. */
  function partsEgales(n, q) {
    return Array.from({ length: q }, (_, i) => Math.floor(n / q) + (i < n % q ? 1 : 0));
  }

  /**
   * Ce que coûte une page de récit de plus pour une étape qui en a déjà deux
   * ou plus : un récit étiré laisse des pages à moitié vides. On ne le fait
   * que si rien d'autre n'atteint un nombre pair.
   */
  const ETIRER = 10;

  /**
   * Ce que coûte une page de récit laissée sans photo. C'est la plus chère des
   * pénalités : une page de texte seul est maigre à l'œil même bien remplie —
   * 860 signes, la capacité d'une page de suite, ne couvrent qu'une vingtaine
   * de lignes sur la trentaine que tient la feuille.
   *
   * Sert aussi d'écart maximum entre deux structures qu'on tient pour
   * équivalentes (`structurerEtape`, choix du scénario).
   */
  const COUT_SANS_PHOTO = 15;

  /**
   * Ce que coûte une bande de trois colonnes égales — trois photos sur une
   * page de récit qui n'en fait pas un trio. Chaque image y tombe à 156 pt de
   * large contre 217 à deux (`photosParPageDeRecit`).
   *
   * La pénalité ne départage qu'à nombre de pages égal, comme tous les coûts
   * ici : elle sert aux pages dont le texte autorisait trois photos pour un
   * trio, quand le trio ne prend finalement pas. Elle vaut celle d'une planche
   * d'une seule image.
   */
  const COUT_BANDE_SERREE = 8;

  /**
   * Une page de suite à une seule photo, quand son récit en laisse tenir deux :
   * elles vont là d'abord, avant la page de la carte, qui se remplit d'une
   * seule, et avant les pages de photos (Paul, 19/12/2026).
   */
  const COUT_UNE_PHOTO = 7;
  const RECIT_A_DEUX_PHOTOS = 780;

  /** Une photo qui quitte le passage qu'elle illustre, pour ne pas finir en timbre-poste. */
  const COUT_ECHANGE = 6;
  /**
   * Ce que coûte une photo reléguée en planche de fin d'étape plutôt que
   * posée dans le récit.
   *
   * « Il ne faut pas hésiter à couper les étapes et les paragraphes en deux
   * ou en trois pour que ça fasse trois pages avec textes et photos, et non
   * pas une page que du texte suivie de trois pages de photos » (Hugo,
   * 07/12/2026). Le barème faisait l'inverse : il pénalisait d'étaler le
   * récit (`ETIRER`) sans rien reprocher aux photos mises de côté. Sur
   * 1 200 signes et cinq photos, il retenait deux pages de récit à une photo
   * chacune puis deux planches (coût 12), là où trois pages portant 2+1+1
   * photos et une seule planche coûtaient 18.
   *
   * À 5, les quatre candidats de ce cas se classent 23 / 24 / 26 / 27, et
   * c'est le bon qui passe devant. Le choix reste borné : les candidats sont
   * d'abord filtrés au **nombre de pages minimal**, donc ce coût ne peut
   * jamais allonger une étape — il ne fait que départager à pagination égale.
   */
  const COUT_PHOTO_EN_FIN = 5;

  /**
   * Le corps du récit s'ajuste d'un point au plus (Hugo, 12/10/2026) :
   *
   * - **serré** (11 pt) : un récit qui dépasse de 8 % au plus ce que ses pages
   *   tiennent passe en 11 pt plutôt que de prendre une page de plus. Le 11 pt
   *   en tient bien davantage (mesuré au calibrage) ; 8 % est la limite qu'on
   *   s'impose pour que le récit ne paraisse pas tassé ;
   * - **ample** (13 pt) : une étape dont chaque page de récit est remplie à
   *   moins de 45 %, sans photo ni encart pour combler, passe en 13 pt.
   *
   * Toujours l'étape entière : un récit ne change pas de corps en tournant la
   * page.
   */
  const CORPS = { serre: 1.08, ample: 0.45 };

  /**
   * Une photo digne d'une pleine page : notée 9 au moins par l'analyse, pas
   * une photo de groupe (elle serait rognée), au format de la page à un tiers
   * près, et assez définie pour 154 × 216 mm à 200 dpi.
   */
  function pleinePageAdmise(photo) {
    if (!(photo.note >= 9) || photo.groupe || !photo.largeur || !photo.hauteur) return false;
    if (rognage(photo.format, FORMATS_EMPLACEMENTS.pleine_page[1][0]) > MAX_ROGNAGE) return false;
    const dpi = Math.min(photo.largeur / (154 / 25.4), photo.hauteur / (216 / 25.4));
    return dpi >= 200;
  }

  /**
   * **Combien de pleines pages le curseur ouvre** (Hugo, 25/10/2026 —
   * « lorsque le ratio de photos est plus important, on doit vraiment avoir
   * des pages entières dédiées à des photos »).
   *
   * La pleine page ne dépendait que de la photo (`pleinePageAdmise`) : une
   * fois par chapitre, quel que soit le réglage. Le curseur ne commandait
   * donc rien — un carnet à 90 % de photo en avait autant qu'un carnet à
   * 30 %. Il commande maintenant la **fréquence**, la photo gardant son droit
   * de veto : à aucun palier une image trop petite ou trop rognée ne passe en
   * pleine page.
   *
   * - **sous 50 %** : aucune. Le récit tient la feuille, c'est tout le sens
   *   d'un palier bas ; une pleine page y volerait la page d'à côté.
   * - **50 à 74 %** : une par chapitre — ce que le carnet faisait déjà.
   * - **75 à 99 %** : une par étape. À ce palier la planche existe déjà pour
   *   absorber le reliquat (`docs/ratio-texte-photo.md`) ; ce qui manquait,
   *   c'est qu'une belle photo l'occupe seule.
   * - **100 %** : sans limite. Les pages sont de toute façon entièrement
   *   photo, et rien ne justifie d'en border une au hasard.
   *
   * Rend la clé qui compte (ou `null` quand le palier n'en veut aucune) et si
   * le quota est levé.
   */
  function quotaPleinePage(ratio) {
    const palier = Number.isFinite(ratio) ? ratio : 50;
    if (palier < 50) return { cle: () => null, illimite: false };
    if (palier >= 100) return { cle: (_chapitre, etape) => `e${etape}`, illimite: true };
    if (palier >= 75) return { cle: (_chapitre, etape) => `e${etape}`, illimite: false };
    return { cle: (chapitre) => `c${chapitre}`, illimite: false };
  }

  /** Une étape tient sur six pages au plus (Hugo, 12/10/2026)… */
  const MAX_PAGES_ETAPE = 6;
  /** …dont une double page de photos au plus en fin d'étape. */
  const MAX_PAGES_PHOTOS = 2;

  /**
   * Les seuils du contrôle qualité, ceux de `couverture.js` (`SEUILS`) : une
   * photo plus floue, plus sombre ou plus brûlée s'écarte la première.
   */
  const QUALITE = { nettete: 40, sombre: 45, clair: 215, ecretage: 0.25 };

  const defautDeQualite = (photo) => {
    const m = photo.mesure;
    if (!m) return false;
    return m.nettete < QUALITE.nettete || m.luminance < QUALITE.sombre || m.luminance > QUALITE.clair || m.ecretage > QUALITE.ecretage;
  };

  /**
   * Les photos d'une étape, de la première à écarter à la dernière (Hugo,
   * 12/10/2026) : les floues ou sombres, puis les doublons d'une même scène
   * (on garde la mieux notée), puis les moins bien notées. À note égale, la
   * plus tardive part d'abord.
   */
  function trierPourEcarter(photos) {
    const note = (p) => (Number.isFinite(p.note) ? p.note : 5);
    const meilleureDeScene = new Map();
    for (const p of photos) {
      const cle = normaliser(p.scene);
      if (!cle || defautDeQualite(p)) continue;
      const deja = meilleureDeScene.get(cle);
      if (!deja || note(p) > note(deja)) meilleureDeScene.set(cle, p);
    }
    const rang = (p) => {
      if (defautDeQualite(p)) return 0;
      const cle = normaliser(p.scene);
      if (cle && meilleureDeScene.get(cle) !== p) return 1;
      return 2;
    };
    return photos
      .map((p, i) => ({ p, i }))
      .sort((a, b) => rang(a.p) - rang(b.p) || note(a.p) - note(b.p) || b.i - a.i)
      .map(({ p }) => p);
  }

  /** Une page de photos en porte cinq au plus (`layout_photo_page`). */
  const MAX_PAGE_PHOTOS = 5;
  /** La planche qui ouvre une étape sans récit en porte quatre (`layout_photo_wall_intro`). */
  const MAX_PHOTOS_OUVERTURE = 4;

  /**
   * **Une photo seule sur une page de photos est une belle photo** (Paul,
   * 21/12/2026, devant un plat de raviolis en pleine page : « on veut bien une
   * photo unique par page, mais il faut que ce soit une belle photo avec un
   * paysage ou un groupe de personnes »). C'est la note « couverture » de
   * l'analyse, 6 au moins : son barème met à 8 et plus un paysage marquant ou
   * une belle photo des voyageurs, et sous 4 un plat, un document, un
   * intérieur sombre ou un détail sans contexte (`partage.js`). Sans note, la
   * photo ne tient pas la page seule.
   */
  const NOTE_PAGE_SEULE = 6;
  const belleSeule = (photo) => Number(photo?.note) >= NOTE_PAGE_SEULE;

  /**
   * La structure d'une étape (LAYOUT_KB § « Structure d'une étape ») :
   *
   * - le récit d'un seul tenant, sur ses pages qui se suivent ;
   * - puis les pages de photos seules, **toujours après le texte** ;
   * - un **nombre de pages pair**.
   *
   * Le récit se répartit **à parts égales** sur ses pages : un récit qui
   * dépassait à peine d'une page ne laisse plus une page pleine et une page
   * presque vide. Puis on énumère les structures possibles :
   *
   * - **A** : toutes les photos avec le texte, pas de page de photos ;
   * - **B** : le texte avec une ou deux photos par page, puis une ou plusieurs
   *   pages de photos en fin d'étape.
   *
   * Le récit peut prendre une page de plus — c'est le scénario A d'une étape
   * courte, qui tient sur une page : son récit se partage en deux. Pour une
   * étape plus longue, ce n'est qu'un recours (`ETIRER`).
   *
   * Parmi les structures au nombre de pages pair, on garde celles qui en ont le
   * moins. Si A et B y sont toutes deux, on alterne d'une étape à l'autre dans
   * la même situation (`court` : le récit tient sur une page ; `impair`, `pair`
   * : son nombre de pages naturel), en commençant par A — `memoire` retient le
   * dernier choix. Puis le moins de défauts : une page de récit sans photo
   * quand l'étape en a, une page de photos qui n'en porte qu'une ou deux.
   */
  function structurerEtape({ paragraphes, pagesNaturelles, photos: toutes, maxParPage, chapitre, memoire }) {
    const T = pagesNaturelles.length;
    const capacites = (k, facteur = 1) =>
      Array.from({ length: k }, (_, i) => ({
        signes:
          Math.floor(
            ((i === 0 ? (chapitre ? CAPACITE_CHAPITRE.sansPhoto : CAPACITE_PAGE.defaut.bandeau) : CAPACITE_PAGE.defaut.suite) *
              facteur) /
              10,
          ) * 10,
        paragraphes: i === 0 ? PARAGRAPHES_PAR_PAGE.bandeau : PARAGRAPHES_PAR_PAGE.suite,
      }));
    // Le récit à parts égales sur ses pages (à défaut, rempli page après
    // page) ; et sur une page de plus — pour une étape courte, c'est le
    // scénario A ; pour une plus longue, un recours qui coûte (`ETIRER`).
    const decoupages = [
      { pages: repartirRecit(paragraphes, T, capacites(T)) || pagesNaturelles, plus: false },
    ];
    const etale = repartirRecit(paragraphes, T + 1, capacites(T + 1));
    if (etale) decoupages.push({ pages: etale, plus: true });
    // Et sur une page de moins, en corps serré : retenu seulement s'il fait
    // gagner des pages (voir plus bas).
    const serre = T > 1 ? repartirRecit(paragraphes, T - 1, capacites(T - 1, CORPS.serre)) : null;

    // Les pages de photos où l'une serait trop petite, d'après leur
    // composition en rangées ; gardées d'un candidat à l'autre.
    const dejaVues = new Map();
    const planchesSerrees = (fin, tailles) => {
      let debut = 0;
      return tailles.filter((t) => {
        const liste = fin.slice(debut, (debut += t));
        if (t < 3 || liste.some((p) => !p.format)) return false;
        const cle = liste.map((p) => p.id).join();
        if (!dejaVues.has(cle)) dejaVues.set(cle, plancheSurMesure(liste, PLANCHE.largeur, PLANCHE.hauteur).min < TAILLE_MIN * 0.98);
        return dejaVues.get(cle);
      }).length;
    };

    const candidatsPour = (photos, liste = decoupages) => {
    const N = photos.length;
    const candidats = [];
    const vus = new Set();
    for (const d of liste) {
      const k = d.pages.length;
      const chapitreDeux = chapitre && signes(d.pages[0]) <= CAPACITE_CHAPITRE.deuxPhotos && N >= 2;
      // Une page de suite assez courte pour un trio garde droit à trois
      // photos : le trio est le bon gabarit à trois images — une grande en
      // tête, deux dessous — et il remplit sa page, là où une bande à trois
      // colonnes les rétrécit (`photosParPageDeRecit`). Le rognage, lui, ne se
      // vérifie qu'une fois les photos posées : si le trio ne prend pas, la
      // page retombe sur une bande serrée et le coût le dit.
      const placeTrio = (i) =>
        i > 0 &&
        signes(d.pages[i]) <= CAPACITE_PAGE.layout_trio.suite &&
        d.pages[i].length <= CAPACITE_PAGE.layout_trio.paragraphes;
      const base = d.pages.map((_, i) =>
        i === 0 && chapitre ? (chapitreDeux ? 2 : 1) : placeTrio(i) ? MAX_PHOTOS_RECIT : maxParPage,
      );
      const capTotal = base.reduce((a, b) => a + b, 0);
      for (let garde = Math.min(N, capTotal); garde >= 0; garde -= 1) {
        // Toute la place quand les pages de récit gardent tout ce qu'elles
        // peuvent ; sinon on en retire une à une à la page qui en a le plus
        // (la plus loin à égalité), pour qu'aucune ne reste sans photo avant
        // les autres. La page de chapitre cède en dernier : sa carte tient la
        // page sans photo.
        const caps = [...base];
        let exces = garde === Math.min(N, capTotal) ? 0 : capTotal - garde;
        while (exces > 0) {
          let i = -1;
          caps.forEach((c, j) => {
            if (j === 0 && chapitre) return;
            if (c > 0 && (i < 0 || c >= caps[i])) i = j;
          });
          if (i < 0 && chapitre && caps[0] > 0) i = 0;
          if (i < 0) break;
          caps[i] -= 1;
          exces -= 1;
        }
        const affectee = affecterPhotos({ pages: d.pages, paragraphes, photos, caps });
        // Les photos suivent leur passage : un récit d'un seul paragraphe les
        // envoie toutes après la page de chapitre, qui resterait sans la photo
        // posée au-dessus de sa carte. Variante : la première photo de la page
        // suivante y remonte.
        const variantes = [affectee];
        const suivante = affectee.recit.findIndex((l, i) => i > 0 && l.length >= 2);
        if (chapitre && caps[0] > 0 && !affectee.recit[0].length && suivante > 0) {
          const recit = affectee.recit.map((l) => [...l]);
          recit[0].push(recit[suivante].shift());
          variantes.push({ recit, fin: affectee.fin });
        }
        // Deux photos du même endroit restent ensemble : on ne retire pas l'une
        // d'une page où l'autre reste.
        const attachee = (photo, liste) => Boolean(photo.scene) && liste.some((p) => p !== photo && p.scene && normaliser(p.scene) === normaliser(photo.scene));
        // Une page de suite n'a qu'une photo quand celle d'avant, ou la page
        // d'ouverture, en a deux : l'une d'elles la rejoint. C'est la page de
        // suite qui en a besoin, la carte ou le bandeau remplit l'autre.
        for (const v of [...variantes]) {
          const recit = v.recit.map((l) => [...l]);
          let bouge = false;
          for (let i = 1; i < recit.length; i += 1) {
            if (recit[i].length !== 1 || signes(d.pages[i]) > RECIT_A_DEUX_PHOTOS) continue;
            for (const j of [0, ...recit.keys()].filter((x) => x !== i && recit[x].length >= 2 && (x === 0 || signes(d.pages[x]) > RECIT_A_DEUX_PHOTOS))) {
              const sortie = [...recit[j].keys()].reverse().find((k) => {
                const reste = recit[j].filter((_, x) => x !== k);
                // D'une page à celle d'en face, les deux restent sous les yeux :
                // une étape s'ouvre à gauche, ses pages vont par deux.
                if (attachee(recit[j][k], reste) && Math.floor(i / 2) !== Math.floor(j / 2)) return false;
                return (
                  !photosTropPetites([...recit[i], recit[j][k]], d.pages[i], "suite") &&
                  !photosTropPetites(reste, d.pages[j], j === 0 ? "bandeau" : "suite", j === 0 && Boolean(chapitre))
                );
              });
              if (sortie === undefined) continue;
              recit[i].push(...recit[j].splice(sortie, 1));
              bouge = true;
              break;
            }
          }
          if (bouge) variantes.push({ recit, fin: v.fin });
        }
        // La photo d'une page y serait trop petite : elle échange sa place avec
        // une autre de l'étape, la plus proche.
        const petiteA = (recit, i) => photosTropPetites(recit[i], d.pages[i], i === 0 ? "bandeau" : "suite", i === 0 && Boolean(chapitre));
        for (const v of [...variantes]) {
          v.recit.forEach((l, i) => {
            if (!petiteA(v.recit, i)) return;
            for (const a of l.keys()) {
              if (attachee(l[a], l)) continue;
              for (const [j, autres] of [...v.recit.entries(), [-1, v.fin]].sort((x, y) => Math.abs(x[0] - i) - Math.abs(y[0] - i))) {
                if (j === i) continue;
                for (const b of autres.keys()) {
                  const recit = v.recit.map((x) => [...x]);
                  const fin = [...v.fin];
                  const ou = j < 0 ? fin : recit[j];
                  if (attachee(ou[b], ou)) continue;
                  [recit[i][a], ou[b]] = [ou[b], recit[i][a]];
                  if (petiteA(recit, i) || (j >= 0 && petiteA(recit, j) && !petiteA(v.recit, j))) continue;
                  variantes.push({ recit, fin, echange: true });
                  return;
                }
              }
            }
            // Aucune ne convient : à plusieurs, l'une d'elles va en fin d'étape.
            for (let a = l.length - 1; l.length >= 2 && a >= 0; a -= 1) {
              const recit = v.recit.map((x) => [...x]);
              const [sortie] = recit[i].splice(a, 1);
              if (petiteA(recit, i)) continue;
              variantes.push({ recit, fin: [...v.fin, sortie], echange: true });
              return;
            }
          });
        }
        for (const r of variantes) {
          const signature = `${k}|${r.recit.map((l) => l.map((p) => p.id).join(",")).join(";")}`;
          if (vus.has(signature)) continue;
          vus.add(signature);
          const qMin = Math.ceil(r.fin.length / MAX_PAGE_PHOTOS);
          for (let q = qMin; q <= Math.min(r.fin.length, qMin + 1); q += 1) {
            const tailles = partsEgales(r.fin.length, q);
            // La page de chapitre compte comme les autres : depuis le 13/10/2026
            // elle porte une photo au-dessus de sa carte.
            const sansPhoto = N ? r.recit.filter((l) => !l.length).length : 0;
            const serrees = r.recit.filter(
              (l, i) => l.length >= 3 && !trioDe(l, d.pages[i], i === 0 ? "bandeau" : "suite"),
            ).length;
            const cout =
              sansPhoto * COUT_SANS_PHOTO +
              serrees * COUT_BANDE_SERREE +
              (r.echange ? COUT_ECHANGE : 0) +
              r.recit.filter((l, i) => l.length === 1 && i > 0 && signes(d.pages[i]) <= RECIT_A_DEUX_PHOTOS).length * COUT_UNE_PHOTO +
              r.fin.length * COUT_PHOTO_EN_FIN +
              tailles.reduce((c, t) => c + (t === 1 ? 8 : t === 2 ? 4 : 0), 0) +
              (d.plus && T > 1 ? ETIRER : 0);
            // Les pages de photos qui ne porteraient qu'une photo, pas assez
            // belle pour tenir la page seule (`belleSeule`).
            let debutPlanche = 0;
            const seules = tailles.filter((t) => {
              const photo = r.fin[debutPlanche];
              debutPlanche += t;
              return t === 1 && !belleSeule(photo);
            }).length;
            candidats.push({
              petites:
                r.recit.filter((l, i) => photosTropPetites(l, d.pages[i], i === 0 ? "bandeau" : "suite", i === 0 && Boolean(chapitre))).length +
                planchesSerrees(r.fin, tailles),
              pages: d.pages,
              plus: d.plus,
              sansPhoto,
              seules,
              recit: r.recit,
              fin: r.fin,
              tailles,
              chapitreDeux,
              total: k + q,
              scenario: q > 0 ? "B" : "A",
              cout,
              ...(d.serre ? { serre: true } : {}),
            });
          }
        }
      }
    }
    return candidats;
    };

    // Six pages au plus, dont deux de photos (une double page) — à moins que
    // le récit seul n'en demande davantage. Quand les photos n'y tiennent pas,
    // on en écarte, la pire d'abord (`trierPourEcarter`), jusqu'à trouver une
    // structure qui tient.
    //
    // **Le nombre pair ne vaut plus que pour une étape sans photo** (Paul,
    // 21/12/2026). Une étape s'ouvrait toujours à gauche : ses pages allaient
    // par deux, et ses photos de fin d'étape se partageaient pour y arriver.
    // Chez Gaëlle, chaque journée avait cinq photos, trois avec le récit, et
    // les deux autres finissaient chacune seule sur sa page — 19 pages sur 46,
    // dont 11 pour une assiette, des raviolis ou des cartons de bingo. Paul :
    // « quand tu as une page sans texte, c'est souvent 3, 4 ou 5 photos bien
    // harmonieuses, et vraiment parfois une seule image si elle est belle et
    // que ça fait sens ». Les photos qui restent se regroupent donc sur le
    // moins de pages possible — un album —, et l'étape suivante s'ouvre à
    // droite s'il le faut : c'est le prix qu'il a choisi.
    const maxPages = Math.max(MAX_PAGES_ETAPE, T + (T % 2));
    const admis = (c) => c.total <= maxPages && c.tailles.length <= MAX_PAGES_PHOTOS;
    const pair = (c) => c.total % 2 === 0;
    const voulu = (c) => toutes.length > 0 || pair(c);
    let gardees = toutes;
    let candidats = candidatsPour(toutes).filter(admis);
    if (!candidats.some(voulu)) {
      let essai = toutes;
      for (const pire of trierPourEcarter(toutes)) {
        essai = essai.filter((p) => p !== pire);
        const c = candidatsPour(essai).filter(admis);
        if (c.some(voulu)) {
          gardees = essai;
          candidats = c;
          break;
        }
        if (!candidats.length && c.length) {
          gardees = essai;
          candidats = c;
        }
      }
    }
    const ecartees = toutes.filter((p) => !gardees.includes(p));

    const voulus = candidats.filter(voulu);
    let valides = voulus.length ? voulus : candidats;
    // Le moins de pages à photo trop petite, avant le moins de pages : deux
    // pages de plus valent mieux qu'une photo qu'on ne voit pas.
    const moinsDePetites = (liste) => {
      const n = Math.min(...liste.map((c) => c.petites));
      return liste.filter((c) => c.petites === n);
    };
    if (valides.length) valides = moinsDePetites(valides);
    // Le corps serré, s'il donne une étape plus courte que tout le reste (paire,
    // pour une étape sans photo).
    if (serre) {
      const serres = candidatsPour(gardees, [{ pages: serre, plus: false, serre: true }]).filter(admis).filter(voulu);
      const plusCourt = Math.min(...valides.map((c) => c.total));
      const petites = Math.min(...valides.map((c) => c.petites));
      const admissibles = serres.filter((c) => c.petites <= petites);
      if (admissibles.some((c) => c.total < plusCourt) || (!voulus.length && serres.length)) valides = admissibles.length ? admissibles : moinsDePetites(serres);
    }
    const moins = Math.min(...valides.map((c) => c.total));
    let parmi = valides.filter((c) => c.total === moins);
    const situation = T <= 1 ? "court" : T % 2 ? "impair" : "pair";
    // A et B possibles au même nombre de pages **et au même prix** : on alterne
    // d'une étape à l'autre dans la même situation, en commençant par A.
    //
    // L'alternance passait avant le coût, et pouvait donc imposer une structure
    // bien pire que celle d'à côté. C'est ce qui a donné la p.25 du carnet de
    // Gaëlle (V3 du 06/12/2026) : 1750 signes de récit, trois pages de récit
    // avec chacune sa photo et une planche de fin — coût 8 — contre quatre
    // pages de récit dont deux sans la moindre image — coût 40. L'alternance a
    // retenu la seconde, et la dernière page est sortie à 8,8 % de remplissage,
    // deux tiers de feuille blanche (`remplissage.ts`, règles `plancher` et
    // `bas-de-page`). La variété ne se paie pas une page vide : on n'alterne
    // qu'entre des structures qui se valent.
    //
    // L'écart de coût ne suffit pas à borner l'alternance : donner un prix aux
    // photos reléguées en fin d'étape (`COUT_PHOTO_EN_FIN`) a resserré les
    // coûts, et une structure à page vide est redevenue « comparable ». On
    // compare donc d'abord sur ce qui ne se négocie pas — le nombre de pages
    // de récit sans la moindre photo —, et le coût ne départage qu'ensuite.
    const moinsVides = Math.min(...parmi.map((c) => c.sansPhoto));
    parmi = parmi.filter((c) => c.sansPhoto === moinsVides);
    // Une photo seule sur sa page de photos, quand elle n'est pas belle : à
    // pagination égale, une autre répartition l'évite — une photo de la page
    // de récit qui en a deux descend lui tenir compagnie, ou elle y monte
    // (Paul, 21/12/2026 : « dommage cette grosse photo de ravioli »).
    const moinsSeules = Math.min(...parmi.map((c) => c.seules));
    parmi = parmi.filter((c) => c.seules === moinsSeules);
    // Et le récit n'est pas étiré d'une page quand ses photos peuvent finir en
    // album à la place, au même nombre de pages. Le récit étiré était le
    // recours pour atteindre un nombre pair ; sans lui, il coûtait moins cher
    // qu'un album de deux photos (10 contre 14) et l'emportait — chez Gaëlle,
    // quatre journées en trois pages de récit « quand deux suffisent » (le
    // barème le signale), et sans page où poser leur fun fact.
    if (T > 1 && parmi.some((c) => !c.plus)) parmi = parmi.filter((c) => !c.plus);
    const meilleur = Math.min(...parmi.map((c) => c.cout));
    const comparables = parmi.filter((c) => c.cout < meilleur + COUT_SANS_PHOTO);
    if (comparables.some((c) => c.scenario === "A") && comparables.some((c) => c.scenario === "B")) {
      const voulu = memoire.get(situation) === "A" ? "B" : "A";
      parmi = comparables.filter((c) => c.scenario === voulu);
      memoire.set(situation, voulu);
    } else {
      parmi = comparables;
    }
    return { ...parmi.sort((a, b) => a.cout - b.cout)[0], ecartees };
  }

  /**
   * Passe en corps ample (13 pt) les étapes dont chaque page de récit est
   * remplie à moins de 45 %, sans photo, sans encart, sans carte (`CORPS`).
   */
  function corpsAmple(plans) {
    const parEtape = new Map();
    for (const plan of plans) {
      if (plan.genre !== "recit") continue;
      if (!parEtape.has(plan.etape)) parEtape.set(plan.etape, []);
      parEtape.get(plan.etape).push(plan);
    }
    for (const pages of parEtape.values()) {
      const maigres = pages.every(
        (plan) =>
          !plan.taille &&
          !plan.photos.length &&
          !plan.encart &&
          !plan.quiz &&
          !plan.carte &&
          plan.texte.length &&
          signes(plan.texte) < CAPACITE_PAGE.defaut[plan.sorte] * CORPS.ample,
      );
      if (maigres) for (const plan of pages) plan.taille = "ample";
    }
  }

  /* ------------------------------------------- composition des doubles pages */

  /**
   * La composition d'une page, telle qu'on la voit d'un coup d'œil. Deux
   * layouts qui se ressemblent comptent pour un : `layout_split_left` sans fun
   * fact et `layout_collage` à deux photos donnent la même page (récit pleine
   * largeur, deux photos dessous).
   */
  function composition(plan) {
    if (plan.genre === "planche") return plan.colonnes ? "planche+colonnes" : "planche";
    // Un encart change la page : la carte info se voit avant le texte.
    const encart = plan.encart ? "+encart" : "";
    if (plan.layout === "layout_chapter_map") return `carte${encart}`;
    if (plan.layout === "layout_hero_top") return "hero";
    if (plan.layout === "layout_recit_photo") return `recit+photo${plan.photos.length > 1 ? "s" : ""}${encart}`;
    if (plan.layout === "layout_trio_portrait" || plan.layout === "layout_trio_landscape") return plan.layout;
    if (plan.layout === "layout_recit_deux_photos") return `recit+deux-photos${encart}`;
    if (plan.layout === "layout_photos_en_tete") return `photos-en-tete${encart}`;
    if (plan.layout === "layout_recit_encart_milieu") return "recit+milieu";
    const n = plan.photos.length;
    if (n === 0) return `texte${encart}`;
    if (n === 1) return `texte+photo${encart}`;
    return (n === 2 ? "bande2" : "bande3") + encart;
  }

  /** La grande photo en tête et son récit descendent-ils assez bas ? Sinon, la photo va sous le récit, où elle grandit. */
  const heroRemplit = (texte, sorte) => 286 + finDuRecit(texte, { titre: sorte === "bandeau" }) >= hauteurDeColonne(sorte) - VIDE_TOLERE;

  /**
   * Sous un récit très court, la photo et son post-it l'un sous l'autre : côte
   * à côte, la photo ne fait que 190 pt de large, quelle que soit la place.
   */
  const flottanteEmpilee = (plan) =>
    Boolean(plan.encart) &&
    plan.genre === "recit" &&
    plan.photos.length === 1 &&
    Boolean(plan.photos[0].format) &&
    ["layout_story_facts", "layout_story_opener"].includes(plan.layout) &&
    placeSousLeRecit(plan.texte, plan.sorte, plan.taille) >= (plan.photos[0].format > 1 ? 275 : 330);

  /** Les deux photos de la page tiendraient-elles côte à côte sans qu'une soit trop petite ? */
  const rangeeLisible = (plan) =>
    rangeeSurMesure(plan.photos, LARGEUR_COLONNE - ECART_BANDE - JEU_BANDE, hauteurDeBande(plan.texte, plan.sorte)).bonne;

  function heroAdmis(plan) {
    if (plan.photos.length !== 1) return false;
    const [photo] = plan.photos;
    const lisible =
      !photo.format || rognage(photo.format, FORMATS_EMPLACEMENTS.layout_hero_top[1][0]) <= MAX_ROGNAGE;
    return lisible && signes(plan.texte) <= CAPACITE_PAGE.layout_hero_top[plan.sorte] && heroRemplit(plan.texte, plan.sorte);
  }

  function recalculer(plan) {
    if (plan.genre !== "recit" || plan.layout === "layout_chapter_map") return;
    plan.layout = layoutDeRecit(plan.photos, plan.texte, plan.sorte, plan.ouvreLeCarnet, plan.recitCourt);
  }

  /**
   * Deux pages qui se font face n'ont jamais la même composition (« Consignes
   * IA », Notion : « Les deux pages d'une même double page n'ont jamais la même
   * composition »).
   *
   * Les doubles pages sont celles du livre imprimé : `pagesAvant` pages
   * précèdent la première page d'étape (le colophon, qui est la page 1, à
   * droite). Pour chaque double page dont les deux côtés se ressemblent, dans
   * cet ordre :
   *
   * 1. une page à une photo passe de la grande photo en tête à la photo
   *    flottante, ou l'inverse quand la photo et le texte le permettent ;
   * 2. deux pages de la même étape échangent une photo — de préférence une
   *    photo qui illustre le passage de la page qui la reçoit, ou de la même
   *    scène que ses photos — pour que l'une en porte une de plus que l'autre ;
   * 3. sinon on laisse : deux pages de texte sans photo, ou deux ouvertures de
   *    chapitre, n'ont pas d'autre composition possible.
   */
  function varierDoublesPages(plans, pagesAvant) {
    const gauche = (i) => (pagesAvant + 1 + i) % 2 === 0;
    let restants = 0;
    for (let i = 0; i + 1 < plans.length; i += 1) {
      if (!gauche(i)) continue;
      const a = plans[i];
      const b = plans[i + 1];
      if (composition(a) !== composition(b)) continue;
      if (a.genre !== "recit" || b.genre !== "recit") continue;

      // 1. Une page à une photo change de façon de la montrer : grande photo en
      //    tête, récit qui contourne une photo en hauteur, photo flottante.
      let regle = false;
      for (const p of [b, a]) {
        if (p.photos.length !== 1 || p.layout === "layout_chapter_map" || p.recitCourt) continue;
        const avant = p.layout;
        const flottante = p.ouvreLeCarnet ? "layout_story_opener" : "layout_story_facts";
        const autres = [
          heroAdmis(p) ? "layout_hero_top" : null,
          recitPhotoAdmis(p.photos[0], p.texte, p.sorte) ? "layout_recit_photo" : null,
          flottante,
        ].filter((l) => l && l !== avant);
        for (const l of autres) {
          p.layout = l;
          if (composition(a) !== composition(b)) {
            regle = true;
            break;
          }
        }
        if (regle) break;
        p.layout = avant;
      }
      if (regle) continue;

      // 1 bis. Une page à deux photos en bande passe au gabarit à deux photos
      //    des maquettes du 15/10/2026 : photo contournée à l'ouverture,
      //    photos en tête sur une page de suite.
      for (const p of [b, a]) {
        if (p.photos.length !== 2 || p.layout === "layout_chapter_map" || p.recitCourt) continue;
        const avant = p.layout;
        const autres = [
          layoutADeuxPhotos(p),
          "layout_split_left",
          contourneADeux(p.texte, p.photos, p) ? "layout_recit_photo" : null,
        ].filter((l) => l && l !== avant && (l !== "layout_split_left" || rangeeLisible(p)));
        for (const l of autres) {
          p.layout = l;
          if (composition(a) !== composition(b)) {
            regle = true;
            break;
          }
        }
        if (regle) break;
        p.layout = avant;
      }
      if (regle) continue;

      // 2. Une photo passe d'une page à l'autre, dans la même étape.
      if (a.etape === b.etape && a.layout !== "layout_chapter_map" && b.layout !== "layout_chapter_map" && !a.recitCourt && !b.recitCourt) {
        for (const [donne, recoit] of [[a, b], [b, a]]) {
          if (!donne.photos.length || recoit.photos.length >= recoit.capPhotos) continue;
          const scenes = new Set(recoit.photos.map((ph) => normaliser(ph.scene)).filter(Boolean));
          const choix =
            donne.photos.findIndex((ph) => recoit.paragraphes.includes(ph.paragraphe)) >= 0
              ? donne.photos.findIndex((ph) => recoit.paragraphes.includes(ph.paragraphe))
              : donne.photos.findIndex((ph) => ph.scene && scenes.has(normaliser(ph.scene))) >= 0
                ? donne.photos.findIndex((ph) => ph.scene && scenes.has(normaliser(ph.scene)))
                : donne.photos.length - 1;
          const [photo] = donne.photos.splice(choix, 1);
          recoit.photos.push(photo);
          recalculer(donne);
          recalculer(recoit);
          if (composition(a) !== composition(b) && ![donne, recoit].some((p) => photosTropPetites(p.photos, p.texte, p.sorte))) {
            regle = true;
            break;
          }
          recoit.photos.pop();
          donne.photos.splice(choix, 0, photo);
          recalculer(donne);
          recalculer(recoit);
        }
      }
      if (!regle) restants += 1;
    }
    return restants;
  }

  /* ---------------------------------------------------------- les encarts --- */

  /** 140 caractères : la limite de `payloadValidator.ts` (`funFactChars`). */
  const MAX_SIGNES_ENCART = 140;
  /**
   * Les notes admises, dans l'ordre où on les essaie : d'abord les fun facts
   * notés 7 et plus ; une place restée vide se contente d'un 5 ou d'un 6.
   * Sous 5, jamais : un encart de remplissage coûte plus qu'il ne rapporte.
   */
  const SEUILS_PERTINENCE = [7, 5];
  /**
   * La promesse faite au voyageur qui allume les fun facts (Hugo, 13/10/2026) :
   * **à peu près un toutes les trois pages**. Deux encarts sont séparés de
   * trois pages, deux au moins et quatre au plus quand le carnet n'offre pas
   * mieux.
   */
  const ECART_ENCARTS = 3;
  const ECART_MIN = 2;
  const ECART_MAX = 4;

  /**
   * Les titres du post-it (Hugo, 15/10/2026) : « Fun fact » et « Infos »
   * désignent le même encart, le titre varie pour que le carnet ne répète pas
   * le même mot de page en page.
   */
  const TITRES_ENCART = ["Infos", "Le saviez-vous ?", "Fun fact", "Culture générale"];
  const TITRE_PAR_REGISTRE = {
    vecu: "Fun fact",
    histoire: "Culture générale",
    "nom-de-lieu": "Le saviez-vous ?",
    "litterature-cinema": "Culture générale",
    record: "Le saviez-vous ?",
    echelle: "Le saviez-vous ?",
    "usage-local": "Infos",
    cuisine: "Infos",
  };

  /**
   * L'ordre de préférence des pages pour un fun fact (Hugo, 15/10/2026) : une
   * page de texte seul, puis une page de texte et de photos, puis une page
   * de photos seules. Le bonus s'ajoute à la note : une page de texte seul à
   * une page de la place visée l'emporte encore sur une page de photos
   * pile à sa place.
   */
  function preferenceEncart(plan) {
    if (plan.genre !== "recit") return 0;
    return plan.photos.length ? 1.5 : 3;
  }

  /** Un fun fact proposé par l'analyse, s'il est imprimable. */
  function lireEncart(f) {
    const texte = raccourcirEncart(typeof f?.texte === "string" ? f.texte.replace(/\s+/g, " ").trim() : "");
    // « 8/10 » ou « 8 » : le modèle n'écrit pas toujours un nombre nu.
    const pertinence = Number.parseFloat(String(f?.pertinence ?? ""));
    if (!texte || texte.length > MAX_SIGNES_ENCART || !Number.isFinite(pertinence)) return null;
    const registre = normaliser(f.registre);
    return {
      texte,
      // Le fun fact est un post-it partout (Hugo, 12/10/2026) ; son titre
      // varie d'un encart à l'autre (15/10/2026) — celui de l'analyse ou de
      // la rédaction s'il est connu, sinon d'après le registre. `placerEncarts`
      // évite le même titre deux fois de suite.
      titre: TITRES_ENCART.includes(String(f.titre || "").trim()) ? String(f.titre).trim() : TITRE_PAR_REGISTRE[registre] || "",
      registre,
      paragraphe: Number.isInteger(f.paragraphe) ? f.paragraphe : null,
      pertinence,
    };
  }

  /**
   * Un fun fact un peu trop long garde ses premières phrases quand elles
   * tiennent seules (60 signes au moins) : le modèle déborde souvent d'une
   * incise, et jeter l'encart entier vidait des carnets de tout fun fact.
   */
  function raccourcirEncart(texte) {
    if (texte.length <= MAX_SIGNES_ENCART) return texte;
    const tete = texte.slice(0, MAX_SIGNES_ENCART + 1);
    const fin = Math.max(tete.lastIndexOf(". "), tete.lastIndexOf("! "), tete.lastIndexOf("? "));
    return fin >= 60 ? texte.slice(0, fin + 1) : texte;
  }

  /**
   * **Un fun fact ne redit jamais le récit** (Gaëlle, 21/12/2026 : « le
   * "Le saviez-vous" de la page 35 répète un élément déjà dit dans le texte,
   * cela ne doit jamais arriver »).
   *
   * Le validateur attrape la phrase recopiée — plus de quatre mots consécutifs
   * repris —, pas la paraphrase : « Le code vestimentaire était rouge et noir
   * lors du dîner du C Club show » passait sous un récit qui disait déjà le
   * code rouge et noir du dîner. On compte donc aussi les mots de l'encart que
   * le récit de l'étape emploie déjà, sans les noms propres — un encart parle
   * forcément de la Torre Tavira ou de Gibraltar, c'est ce qu'il en dit qui
   * compte. Sur les 22 fun facts du carnet de Gaëlle, les quatre qui redisent
   * le récit (trois dress codes et « le belvédère offre une vue imprenable »)
   * en reprennent de 67 à 86 % ; ceux qui apprennent quelque chose, 50 % au
   * plus.
   */
  const MOTS_VIDES = new Set(
    "avec dans pour par sur sous les des une est sont etait etaient ont leur leurs cette ces son ses aux plus mais tout tous tres bien entre apres avant depuis lors dont ainsi aussi alors elle elles ils nous vous lui etre avoir fait faire comme meme encore".split(" "),
  );
  const SEUIL_DEJA_DIT = 0.6;
  const sansAccent = (t) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const racineMot = (m) => m.replace(/(?:es|s|x)$/, "");

  /** Les mots de l'encart que le récit emploie déjà, et combien l'encart en compte. */
  function motsDejaDits(encart, recit) {
    const duRecit = new Set((sansAccent(String(recit || "")).match(/[a-z]+/g) || []).map(racineMot));
    // Les noms propres du récit — une majuscule en milieu de phrase : ce dont l'encart parle.
    const propres = new Set(
      (String(recit || "").match(/(?<=[^.!?…\s]\s+)\p{Lu}[\p{L}'’-]*/gu) || []).map((m) => racineMot(sansAccent(m))),
    );
    const contenu = [...String(encart || "").matchAll(/\p{L}+/gu)]
      .map((m, i) => ({ mot: m[0], i }))
      .filter(({ mot, i }) => {
        const m = sansAccent(mot);
        if (m.length < 4 || MOTS_VIDES.has(m)) return false;
        return !(/^\p{Lu}/u.test(mot) && (i > 0 || propres.has(racineMot(m))));
      });
    const communs = contenu.filter(({ mot }) => duRecit.has(racineMot(sansAccent(mot)))).map(({ mot }) => mot);
    return { communs, total: contenu.length };
  }

  /** L'encart redit-il le récit de son étape, même en d'autres mots ? */
  function encartDejaDit(texte, recit) {
    const { communs, total } = motsDejaDits(texte, recit);
    return total >= 3 && communs.length / total >= SEUIL_DEJA_DIT;
  }

  /**
   * Les fun facts d'une étape, du mieux noté au moins bon : la liste
   * `funFacts` de l'analyse — ou l'unique `funFact` d'une analyse plus
   * ancienne. Sans le registre « vécu » : un épisode du récit résumé en une
   * phrase, c'est le récit redit (Gaëlle, 21/12/2026).
   */
  function encartsDe(analyse) {
    const bruts = Array.isArray(analyse?.funFacts) ? analyse.funFacts : analyse?.funFact ? [analyse.funFact] : [];
    return bruts
      .map(lireEncart)
      .filter((e) => e && e.registre !== "vecu" && e.pertinence >= SEUILS_PERTINENCE[SEUILS_PERTINENCE.length - 1])
      .sort((a, b) => b.pertinence - a.pertinence);
  }

  /** Ce qui a manqué aux fun facts d'une étape pour être imprimés. */
  function raisonSansEncart(analyse) {
    if (!analyse) return "étape sans analyse (pas de clé, ou analyse en échec : voir la console)";
    const bruts = Array.isArray(analyse.funFacts) ? analyse.funFacts : analyse.funFact ? [analyse.funFact] : [];
    if (!bruts.length) return "l'analyse n'a proposé aucun fun fact";
    const trop = bruts.filter((f) => !lireEncart(f) && String(f?.texte || "").trim().length > MAX_SIGNES_ENCART).length;
    if (trop === bruts.length) return `fun fact trop long (${MAX_SIGNES_ENCART} signes au plus)`;
    const seuil = SEUILS_PERTINENCE[SEUILS_PERTINENCE.length - 1];
    return trop
      ? `${trop} fun fact(s) trop long(s), les autres notés sous ${seuil}/10`
      : `fun fact(s) noté(s) sous ${seuil}/10`;
  }

  /**
   * La page peut-elle porter un encart sans perdre une ligne de récit ?
   * Plafonds relevés par `calibrate-lengths.ts` :
   *
   * - récit avec 0 ou 1 photo : l'encart se pose dans la zone flottante, à côté
   *   de la photo, sans rien coûter. Une grande photo en tête n'a pas cette
   *   zone : la page passe à la photo flottante ;
   * - deux photos (`layout_split_left`) : la colonne de récit se rétrécit, 230 ;
   * - ouverture de chapitre avec deux photos : 110 ;
   * - trois photos (`layout_collage`, trios) ou carte seule : pas de place
   *   dans la page.
   *
   * Et **à la place d'une photo** (Hugo, 14/10/2026) : le fun fact compte
   * alors comme une photo de plus. La page de k photos prend le gabarit de
   * k + 1, et l'encart occupe l'emplacement qu'aucune photo n'y tient
   * (`caseLibre`) ; il mord le bord de la voisine, sans la couvrir. La planche d'ouverture d'une
   * étape a sa propre carte ; la pleine page, rien.
   *
   * Renvoie `"page"`, `"case"` ou `null`.
   */
  function placeEncart(plan) {
    if (plan.genre === "planche") {
      if (plan.ouverture) return "page";
      // L'album de deux photos, en diagonale : le post-it se colle dans le
      // coin qu'elles laissent, en bas à gauche, sans réduire ni l'une ni
      // l'autre (`.mb-photowall--album-encart`). Les fun facts se posaient
      // surtout sur les pages à une photo ; depuis qu'elles se regroupent en
      // albums (Paul, 21/12/2026), c'est là qu'ils vont.
      if (albumDeDeux(plan)) return "page";
      return caseLibre(plan) ? "case" : null;
    }
    if (plan.genre !== "recit" || !plan.texte.length) return null;
    // Le quiz a pris la zone flottante du bas : un seul bloc par page.
    if (plan.quiz) return null;
    // Sous la taille S, la photo tient la page en tête (`layoutDeRecit`), et
    // la grande photo en tête ne prend pas de post-it.
    if (plan.recitCourt && plan.photos.length === 1) return null;
    const n = signes(plan.texte);
    if (plan.layout === "layout_chapter_map") return plan.photos.length === 2 && n <= 110 ? "page" : null;
    // À deux photos, la seconde tient le bas de la page, la place du post-it.
    // À une, la page passe au gabarit où la photo et lui sont côte à côte, sous
    // le récit (`placerEncarts`) : contourner une seule photo laissait un
    // blanc à droite du post-it (Paul, 19/12/2026).
    if (plan.layout === "layout_recit_photo") return plan.photos.length === 1 && n <= CAPACITE_PAGE.layout_recit_photo.postit[plan.sorte] ? "page" : null;
    if (plan.layout === "layout_trio_portrait" || plan.layout === "layout_trio_landscape") return null;
    // Une vue en largeur que la grande photo en tête montre bien, et dont le
    // récit remplit la page : le post-it la réduirait à 190 pt à côté de lui.
    if (plan.layout === "layout_hero_top" && plan.photos[0]?.format > 1.05 && plan.sorte === "suite") return null;
    if (plan.photos.length <= 1) return "page";
    if (plan.photos.length === 2 && (n <= 230 || layoutAvecEncart(plan))) return "page";
    return caseLibre(plan) ? "case" : null;
  }

  /** Les emplacements d'un gabarit prennent-ils ces photos sans en rogner aucune au-delà du plafond ? */
  function photosAdmises(layout, photos) {
    const formats = FORMATS_EMPLACEMENTS[layout]?.[photos.length];
    if (!formats || photos.some((p) => p.groupe)) return false;
    return permutations(photos).some((ordre) => ordre.every((p, i) => !p.format || rognage(p.format, formats[i]) <= MAX_ROGNAGE));
  }

  /**
   * Le gabarit d'une page de récit qui reçoit un fun fact, quand une maquette
   * du 15/10/2026 le met en scène mieux que la zone flottante ordinaire —
   * le récit, les photos et le post-it y sont pensés ensemble :
   *
   * - **ouverture d'étape à deux photos** : une photo que le récit contourne,
   *   le post-it et la seconde photo en bas (`layout_recit_deux_photos`) ;
   * - **page de suite à deux photos** : les photos en tête, le récit, le
   *   post-it pincé en bas (`layout_photos_en_tete`) ;
   * - **page de suite à une photo** : le récit coupé par une bande — la photo
   *   et le post-it côte à côte (`layout_recit_encart_milieu`).
   *
   * Seulement si le récit y tient (plafonds mesurés, `CAPACITE_PAGE`) et que
   * les photos y gardent les deux tiers de leur image. `null` : la page garde
   * son gabarit.
   */
  function layoutAvecEncart(plan) {
    if (plan.genre !== "recit" || plan.layout === "layout_chapter_map" || plan.layout === "layout_recit_photo") return null;
    const n = signes(plan.texte);
    const p = plan.texte.length;
    if (plan.photos.length === 2) {
      const l = plan.sorte === "bandeau" ? "layout_recit_deux_photos" : "layout_photos_en_tete";
      const cap = CAPACITE_PAGE[l];
      const max = cap.postit ? cap.postit[plan.sorte] : cap[plan.sorte];
      return n <= max && p <= cap.paragraphes && photosAdmises(l, plan.photos) ? l : null;
    }
    if (plan.photos.length === 1 && plan.sorte === "suite") {
      const cap = CAPACITE_PAGE.layout_recit_encart_milieu;
      return n >= cap.min && n <= cap.suite && p <= cap.paragraphes && photosAdmises("layout_recit_encart_milieu", plan.photos)
        ? "layout_recit_encart_milieu"
        : null;
    }
    return null;
  }

  /**
   * Le gabarit à deux photos des maquettes du 15/10/2026, **sans** fun fact :
   * il varie une double page dont les deux côtés ont deux photos en bande
   * (`varierDoublesPages`). L'ouverture d'étape garde la photo contournée et
   * la photo du bas ; la page de suite, les deux photos en tête — si le récit
   * descend assez bas pour remplir la page sous elles : sous un récit court,
   * elles laissaient jusqu'à 29 % de blanc en bas (mesuré le 21/12/2026).
   */
  /** La hauteur des deux photos en tête, marges comprises (`.mb-tete`). */
  const HAUT_PHOTOS_EN_TETE = 250;
  function layoutADeuxPhotos(plan) {
    if (plan.genre !== "recit" || plan.photos.length !== 2 || plan.layout === "layout_chapter_map") return null;
    const l = plan.sorte === "bandeau" ? "layout_recit_deux_photos" : "layout_photos_en_tete";
    const cap = CAPACITE_PAGE[l];
    // Une ligne de marge : `finDuRecit` estime à une ligne près.
    const remplit = l !== "layout_photos_en_tete" || HAUT_PHOTOS_EN_TETE + finDuRecit(plan.texte, { taille: plan.taille }) >= hauteurDeColonne("suite") - VIDE_TOLERE + LIGNE;
    return remplit && signes(plan.texte) <= cap[plan.sorte] && plan.texte.length <= cap.paragraphes && photosAdmises(l, plan.photos) ? l : null;
  }

  /**
   * Le gabarit d'une page quand le fun fact y prend la place d'une photo : la
   * planche de k + 1 photos. `null` si la page n'en a pas.
   */
  function gabaritAvecCase(plan) {
    if (plan.genre === "planche") {
      if (plan.pleinePage || plan.colonnes || plan.ouverture) return null;
      // À deux photos et plus, il les réduisait : 137 pt pour une vue en
      // largeur (Paul, 19/12/2026).
      return plan.photos.length === 1 ? "layout_photo_page" : null;
    }
    // Plus dans une bande sous un récit (Paul, 19/12/2026) : à trois dans la
    // rangée, deux photos ne font que 103 à 107 pt de large, 7 % de la page —
    // la plus petite de la référence en fait 8. Le fun fact va sur une autre
    // page.
    return null;
  }

  /**
   * Les formats du gabarit de `n` photos et du fun fact. Une photo et le fun
   * fact sur une page d'album n'ont pas la géométrie de deux photos : la photo
   * y prend la page (`album_encart`).
   */
  const formatsAvecCase = (gabarit, n) =>
    gabarit === "layout_photo_page" && n === 1 ? FORMATS_EMPLACEMENTS.album_encart[2] : FORMATS_EMPLACEMENTS[gabarit][n + 1];

  /**
   * Les photos de la page dans le gabarit de k + 1 emplacements, l'encart
   * dans celui qui les rogne le moins : `{ rendues, caseEncart }`, où
   * `caseEncart` est le rang de l'emplacement de l'encart. `null` si une photo
   * y serait rognée au-delà du plafond — le fun fact ne prend pas une place
   * qui abîmerait une photo.
   */
  function photosAvecCase(plan) {
    const gabarit = gabaritAvecCase(plan);
    if (!gabarit) return null;
    const formats = formatsAvecCase(gabarit, plan.photos.length);
    let meilleur = null;
    // À coût égal, le dernier emplacement : le fun fact ferme la bande ou la planche.
    for (let c = formats.length - 1; c >= 0; c -= 1) {
      const reste = formats.filter((_, i) => i !== c);
      const pertes = plan.photos.map((p) => (p.format && !p.groupe ? p.format : null));
      // Le meilleur ordre des photos dans les emplacements restants.
      for (const ordre of permutations(plan.photos.map((_, i) => i))) {
        const rognages = ordre.map((k, i) => (pertes[k] ? rognage(pertes[k], reste[i]) : 0));
        if (rognages.some((r) => r > MAX_ROGNAGE)) continue;
        const cout = rognages.reduce((a, b) => a + b, 0);
        if (!meilleur || cout < meilleur.cout) meilleur = { cout, c, ordre, gabarit };
      }
    }
    return meilleur;
  }

  /** La page a-t-elle un emplacement de photo libre pour le fun fact ? */
  const caseLibre = (plan) => photosAvecCase(plan) !== null;

  /** Une page d'album à deux photos, en diagonale : son coin libre peut porter le post-it. */
  const albumDeDeux = (plan) =>
    plan.genre === "planche" && plan.photos.length === 2 && !plan.pleinePage && !plan.colonnes && !plan.ouverture && !plan.caseEncart;

  /**
   * Quels encarts s'impriment, et sur quelle page (LAYOUT_KB § « Les fun facts
   * — dosage et matière ») : **à peu près un toutes les trois pages**.
   *
   * On avance dans le carnet page par page. La prochaine place visée est trois
   * pages après le dernier encart (le premier, dans les trois premières
   * pages) ; parmi les pages qui peuvent le porter, de deux à quatre pages
   * après, on retient le meilleur couple page × fun fact de l'étape de la
   * page :
   *
   * - la page visée exactement, plutôt qu'une voisine — c'est la fréquence
   *   qu'on a promise ;
   * - la note — 7 et plus, puis 5 et 6 si rien d'autre ne tient ;
   * - la page du passage dont vient le fun fact ;
   * - une page de récit plutôt qu'une page de photos ;
   * - jamais deux encarts du même registre à la suite quand on peut l'éviter.
   *
   * Une étape peut en porter plusieurs : une longue étape en a autant que ses
   * pages en demandent. Faute de page pour le porter dans la fenêtre, on prend
   * la première qui le peut après elle.
   *
   * Pose `plan.encart` sur les pages retenues et renvoie leur nombre.
   */
  function placerEncarts(plans, etapes, journal = () => {}) {
    const restants = etapes.map((etape) => encartsDe(etape.analyse));
    const raisons = [];

    /**
     * Un encart qui redit la page qu'il surplombe ne la rejoint pas.
     *
     * Le validateur refuse un payload où plus de quatre mots consécutifs d'un
     * encart se retrouvent dans le récit de sa page, et l'atelier n'envoie
     * rien d'invalide : un seul encart redondant arrêtait donc tout le carnet.
     * LAYOUT_KB tranche pourtant dans l'autre sens — « omettre est toujours
     * préférable ». On écarte l'encart ici, **avant** qu'il reçoive un
     * emplacement : le retirer plus tard laisserait sa case vide sur la
     * planche, et le gabarit compose la grille à partir de ce compte.
     *
     * Le contrôle porte sur **toute l'étape**, pas sur la seule page. Le
     * validateur, lui, ne voit qu'une page à la fois : avec sa portée, l'encart
     * du carnet de Gaëlle qui redisait « le dress code est annoncé : noir et
     * blanc » ne disparaissait pas — il glissait sur la page d'en face, dans la
     * même double. Le payload passait, et le lecteur voyait toujours la
     * répétition d'un seul coup d'œil. Un encart qui ne donne rien n'en donne
     * pas davantage deux pages plus loin.
     *
     * Le composeur est donc plus strict que le validateur. C'est le bon sens
     * de l'écart : il ne produit jamais ce que le barème refuse, et il évite en
     * plus ce que le barème ne peut pas voir.
     */
    const ecartes = new Set();
    const places = new Set();
    const MAX_REPRIS = Validateur?.EDITORIAL_LIMITS?.maxMotsConsecutifsRepris;
    const recits = etapes.map((etape) => ({
      body_html: paragraphesEnHtml(enParagraphes(etape?.recit || "")),
    }));
    const redit = (encart, plan) => {
      if (encartDejaDit(encart.texte, etapes[plan.etape]?.recit)) {
        ecartes.add(encart);
        return true;
      }
      if (MAX_REPRIS === undefined || !Validateur?.motsReprisAuRecit) return false;
      const recit = recits[plan.etape];
      if (!recit || Validateur.motsReprisAuRecit(encart.texte, recit) <= MAX_REPRIS) return false;
      ecartes.add(encart);
      return true;
    };
    etapes.forEach((etape, e) => {
      if (!restants[e].length) raisons.push(`étape ${e + 1} : ${raisonSansEncart(etape.analyse)}`);
    });

    const hotes = plans
      .map((plan, i) => ({ plan, i, place: placeEncart(plan) }))
      .filter(({ place }) => place);
    const choisir = (candidats, cible, precedent) => {
      let meilleur = null;
      for (const seuil of SEUILS_PERTINENCE) {
        for (const { plan, i, place } of candidats) {
          for (const encart of restants[plan.etape] || []) {
            if (encart.pertinence < seuil) continue;
            if (redit(encart, plan)) continue;
            // La promesse est une fréquence : une page d'écart à la cible coûte
            // 2,5 points de note — un 9 à côté cède à un 7 pile à sa place.
            // Le passage et la page de récit départagent le reste.
            const score =
              encart.pertinence -
              Math.abs(i - cible) * 2.5 +
              (plan.genre === "recit" && plan.paragraphes?.includes(encart.paragraphe) ? 0.5 : 0) +
              (place === "page" ? 0.2 : 0) +
              preferenceEncart(plan) -
              (precedent && encart.registre && encart.registre === precedent.registre ? 3 : 0);
            if (!meilleur || score > meilleur.score) meilleur = { plan, i, place, encart, score };
          }
        }
        if (meilleur) return meilleur;
      }
      return null;
    };

    let dernier = -ECART_ENCARTS;
    let precedent = null;
    let titrePrecedent = "";
    const poses = [];
    for (;;) {
      const cible = dernier + ECART_ENCARTS;
      const fenetre = hotes.filter(({ i }) => i >= Math.max(0, dernier + ECART_MIN) && i <= dernier + ECART_MAX);
      let choix = choisir(fenetre, cible, precedent);
      if (!choix) {
        // Rien dans la fenêtre : la première page qui peut porter un encart
        // après elle.
        const apres = hotes.filter(({ i }) => i > dernier + ECART_MAX);
        for (const hote of apres) {
          choix = choisir([hote], hote.i, precedent);
          if (choix) break;
        }
      }
      if (!choix) break;
      // Le titre : celui de l'encart, sinon le suivant de la liste ; jamais
      // deux fois le même titre de suite.
      let titre = choix.encart.titre || TITRES_ENCART[(poses.length + 1) % TITRES_ENCART.length];
      if (titre === titrePrecedent) titre = TITRES_ENCART[(TITRES_ENCART.indexOf(titre) + 1) % TITRES_ENCART.length];
      titrePrecedent = titre;
      choix.plan.encart = { ...choix.encart, titre };
      if (choix.place === "case") {
        const avecCase = photosAvecCase(choix.plan);
        choix.plan.caseEncart = avecCase;
        if (choix.plan.genre === "recit") choix.plan.layout = avecCase.gabarit;
      } else {
        // Une maquette qui met le post-it en scène avec le récit et les photos.
        const mise = layoutAvecEncart(choix.plan);
        if (mise) choix.plan.layout = mise;
      }
      restants[choix.plan.etape] = restants[choix.plan.etape].filter((x) => x !== choix.encart);
      poses.push(choix.i);
      places.add(choix.encart);
      dernier = choix.i;
      precedent = choix.encart;
    }

    for (const { plan } of hotes) {
      if (plan.encart && plan.layout === "layout_recit_photo" && plan.photos.length === 1) {
        plan.layout = layoutAvecEncart({ ...plan, layout: "layout_story_facts" }) || (plan.ouvreLeCarnet ? "layout_story_opener" : "layout_story_facts");
      }
      if (plan.encart && !plan.caseEncart && plan.layout === "layout_hero_top") {
        plan.layout = plan.ouvreLeCarnet ? "layout_story_opener" : "layout_story_facts";
      }
    }
    // Un encart écarté d'une page a pu en rejoindre une autre : seuls comptent
    // ceux qui n'ont trouvé aucune place.
    for (const encart of places) ecartes.delete(encart);
    if (ecartes.size) {
      journal(
        `${ecartes.size} encart(s) écarté(s) : ils redisaient le récit de leur étape ` +
          `(plus de ${MAX_REPRIS} mots consécutifs, ou ${Math.round(SEUIL_DEJA_DIT * 100)} % de leurs mots). ` +
          "Un encart qui ne donne rien se retire.",
      );
    }
    if (raisons.length) journal(`fun facts non imprimés — ${raisons.join(" ; ")}.`);
    if (poses.length > 1) {
      const pages = poses[poses.length - 1] - poses[0];
      journal(`fun facts : ${poses.length} encart(s), un toutes les ${(pages / (poses.length - 1)).toFixed(1).replace(".", ",")} pages.`);
    }
    return poses.length;
  }

  /* --------------------------------------------------------------- les quiz --- */

  /**
   * « Quiz intégrés à l'histoire » (Hugo, 15/10/2026) : **environ un quiz
   * toutes les trois étapes**, jamais deux étapes de suite, un par étape au
   * plus. Même mécanique que les encarts, à l'échelle des étapes : la
   * prochaine étape visée est trois étapes après le dernier quiz, et la
   * fenêtre va de deux à quatre.
   */
  const ECART_QUIZ = 3;
  const ECART_QUIZ_MIN = 2;
  const ECART_QUIZ_MAX = 4;

  /** Les bornes d'un quiz imprimable — celles de la rédaction (`QUIZ_LIMITS`, `redaction.ts`). */
  const MAX_SIGNES_QUESTION = 120;
  const MAX_SIGNES_CHOIX = 40;

  /** Pour comparer une réponse et un récit : sans accents, sans casse, espaces simples. */
  const aPlat = (t) =>
    String(t || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/\s+/g, " ")
      .trim();

  /**
   * Le quiz d'une étape, s'il est imprimable, dans la forme du gabarit
   * (`{ question, choices, answer }`) : celui que l'app apporte déjà rédigé
   * (`etape.quiz`), sinon celui de l'analyse d'étape de l'atelier
   * (`analyse.quiz`, `{ question, choix, reponse }`, `consigneAnalyseEtape`).
   */
  function quizDe(etape) {
    const brut = etape?.quiz || etape?.analyse?.quiz;
    if (!brut || typeof brut !== "object") return null;
    const propre = (t) => (typeof t === "string" ? t.replace(/\s+/g, " ").trim() : "");
    const question = propre(brut.question);
    const choices = (Array.isArray(brut.choices) ? brut.choices : Array.isArray(brut.choix) ? brut.choix : []).map(propre);
    const answer = propre(brut.answer ?? brut.reponse);
    const valide =
      question &&
      question.length <= MAX_SIGNES_QUESTION &&
      choices.length >= 2 &&
      choices.length <= 4 &&
      choices.every((c) => c && c.length <= MAX_SIGNES_CHOIX) &&
      new Set(choices.map(aPlat)).size === choices.length &&
      choices.includes(answer);
    return valide ? { question, choices, answer } : null;
  }

  /**
   * La page peut-elle porter le quiz ? Le gabarit ne rend le quiz que sur la
   * page de récit par défaut, **à la place** de la zone flottante du bas
   * (photo et carte info) : seule une page sans photo, sans encart, sans
   * carte et sans champ à remplir l'accueille sans rien perdre. Et jamais la
   * page dont le récit donne la réponse (`agent-transcription-carnet.md` § 1).
   */
  function accueilleQuiz(plan, etape, quiz) {
    if (plan.genre !== "recit" || !plan.texte.length) return false;
    if (plan.layout !== "layout_story_opener" && plan.layout !== "layout_story_facts") return false;
    if (plan.photos.length || plan.encart || plan.carte || plan.quiz) return false;
    if (plan.rang === 0 && etape.promptEnTete) return false;
    return !aPlat(plan.texte.join(" ")).includes(aPlat(quiz.answer));
  }

  /**
   * Quels quiz s'impriment, et sur quelle page : la première page de l'étape
   * qui peut le porter (`accueilleQuiz`), à la cadence d'environ un toutes les
   * trois étapes. Faute de page, ou hors cadence, le quiz ne s'imprime pas —
   * on ne déplace ni photo ni ligne de récit pour lui.
   *
   * Pose `plan.quiz` sur les pages retenues et renvoie leur nombre.
   */
  function placerQuiz(plans, etapes, journal = () => {}) {
    const hotes = etapes.map((etape, e) => {
      const quiz = quizDe(etape);
      const plan = quiz && plans.find((p) => p.etape === e && accueilleQuiz(p, etape, quiz));
      return plan ? { e, plan, quiz } : null;
    }).filter(Boolean);
    const sansPage = etapes.filter((etape, e) => quizDe(etape) && !hotes.some((h) => h.e === e)).length;

    let dernier = -ECART_QUIZ;
    let poses = 0;
    for (;;) {
      const cible = dernier + ECART_QUIZ;
      const dansLaFenetre = hotes.filter(({ e }) => e >= dernier + ECART_QUIZ_MIN && e <= dernier + ECART_QUIZ_MAX);
      // L'étape visée plutôt qu'une voisine ; à égalité, la plus tôt.
      const choix =
        dansLaFenetre.sort((a, b) => Math.abs(a.e - cible) - Math.abs(b.e - cible) || a.e - b.e)[0] ||
        hotes.find(({ e }) => e > dernier + ECART_QUIZ_MAX);
      if (!choix) break;
      choix.plan.quiz = choix.quiz;
      poses += 1;
      dernier = choix.e;
    }
    if (sansPage) journal(`quiz : ${sansPage} étape(s) sans page qui puisse le porter (photo, encart ou carte sur chacune).`);
    return poses;
  }

  /* ------------------------------------------------------------ les décors --- */

  /** Les variantes du tracé pointillé du voyage, tour à tour d'une page à l'autre. */
  const TRACES = ["a", "b", "c"];

  /** Les emplacements de photos d'une planche : ses photos, et le fun fact qui en prend un. */
  const casesDe = (plan) => plan.photos.length + (plan.caseEncart ? 1 : 0);

  /**
   * La page a-t-elle des blocs — photos, post-it — derrière lesquels le tracé
   * peut passer ?
   *
   * **Le fil passe derrière les blocs, pas dans les blancs** (mesuré dans le
   * PDF du carnet de Maÿlis, tiret par tiret) : 38 % de ses tirets sont sous
   * une photo, une carte ou un sticker, 38 % à côté d'eux à leur hauteur, 23 %
   * dans une rangée vide, 2 % à la hauteur d'une ligne de récit. Il est sous
   * tout le récit sur 26 pages sur 35.
   *
   * Depuis le 09/12/2026, la zone flottante du bas — la photo et le post-it
   * d'une page de récit — le porte aussi, et les deux photos en tête même sans
   * post-it : c'étaient 0 page sur 25 et 1 sur 8 du carnet d'essai.
   *
   * Et **le bas de la feuille** quand le récit le laisse libre (`basLibre`) :
   * sous un récit court sans photo ni post-it, sous la grande photo en tête,
   * derrière le post-it du récit qui contourne une photo. Le tracé y est posé
   * sur la feuille, à la hauteur des bandes de bas de page : dans la
   * référence, 7 pages sur 35 l'ont ainsi sous le récit, sans bloc à sa
   * hauteur.
   *
   * Restent sans tracé : la page que le récit remplit, la carte de chapitre à
   * moins de deux photos (elle a déjà son trajet pointillé), les planches de
   * trois photos et plus, la pleine page.
   */
  function porteUnTrace(plan) {
    if (plan.genre === "planche") return !plan.pleinePage && casesDe(plan) <= 2;
    if (plan.layout === "layout_chapter_map") return plan.photos.length >= 2;
    // Le bas de la feuille est libre sous un récit court : la règle des
    // stickers (`placesDeLaPage`), 60 % de la capacité au plus.
    const basLibre = (capacite) => signes(plan.texte) <= capacite * PART_LIBRE_STICKER;
    // La zone flottante n'existe qu'avec une photo ou un post-it, et le quiz
    // la remplace ; sans elle, le bas de la feuille.
    if (["layout_story_opener", "layout_story_facts"].includes(plan.layout)) {
      return !plan.quiz && (plan.photos.length >= 1 || Boolean(plan.encart) || basLibre(CAPACITE_PAGE.defaut[plan.sorte]));
    }
    // Le récit pleine feuille n'a de zone en bas que pour son post-it.
    if (plan.layout === "layout_story_full") return Boolean(plan.encart) || basLibre(CAPACITE_PAGE.defaut[plan.sorte]);
    if (plan.layout === "layout_hero_top") return basLibre(CAPACITE_PAGE.layout_hero_top[plan.sorte]);
    // Le récit qui contourne une photo : derrière son post-it, ou à sa place
    // quand le récit la laisse libre.
    if (plan.layout === "layout_recit_photo") {
      return plan.photos.length === 2 || Boolean(plan.encart) || signes(plan.texte) <= CAPACITE_PAGE.layout_recit_photo.postit[plan.sorte];
    }
    return [
      "layout_split_left",
      "layout_collage",
      "layout_trio_portrait",
      "layout_trio_landscape",
      "layout_recit_deux_photos",
      "layout_recit_encart_milieu",
      "layout_photos_en_tete",
    ].includes(plan.layout);
  }

  /**
   * La part de la page qu'un récit laisse libre en bas pour un sticker : au
   * plus 60 % de la capacité de la page, il reste une centaine de points sous
   * le texte.
   */
  const PART_LIBRE_STICKER = 0.6;

  /** Un titre d'étape assez court pour laisser, à sa droite, la place d'un petit sticker. */
  const MAX_SIGNES_TITRE_STICKER = 28;

  /**
   * Les places libres d'une page pour un sticker, de la meilleure à la moins
   * bonne — deux au plus (Hugo, 14/10/2026 : le réglage « Décorations »
   * donne le nombre de stickers de l'étape, de 1 à 4). Chaque place
   * est `{ place, album, max, maxH }` : `place`, la classe du gabarit
   * (`mb-sticker--…`), `max` et `maxH` la largeur et la hauteur les plus
   * grandes qu'elle tient, en pt.
   * Jamais par-dessus le récit :
   *
   * - **page d'album** (une ou deux photos) : les coins que les tirages
   *   laissent blancs ;
   * - **planche** de trois photos et plus : les coins extérieurs, à cheval
   *   sur une photo, en petit ;
   * - **page de récit** : à la droite du titre de l'étape s'il est court ; en
   *   bas à gauche, à la place de l'encart, dans la zone flottante ou sous un
   *   récit qui laisse le bas libre ; sur les coins extérieurs de la bande de
   *   photos.
   *
   * `gauche` : la page est une page de gauche (le pli à sa droite).
   */
  function placesSticker(plan, gauche) {
    const ext = gauche ? "left" : "right";
    if (plan.pleinePage || plan.ouverture) return [];
    return placesDeLaPage(plan, gauche, ext);
  }

  function placesDeLaPage(plan, gauche, ext) {
    if (plan.genre === "planche") {
      // Une planche n'est faite que d'emplacements, et l'encart en prend un :
      // tous les coins qu'on poserait ici peuvent tomber sur sa carte. Une
      // page de récit garde au moins la place du titre, en haut, hors
      // d'atteinte ; une planche n'en a pas.
      if (plan.encart) return [];
      const n = casesDe(plan);
      if (n === 1) return [{ place: `bottom-${ext}`, album: true }, { place: `bottom-${gauche ? "right" : "left"}`, album: true }];
      if (n === 2) return [{ place: "top-right", album: true }, { place: "bottom-left", album: true }];
      return [
        { place: `band-${ext}`, album: false, max: 78, maxH: 90 },
        { place: `top-${ext}`, album: false, max: 78, maxH: 90 },
      ];
    }
    if (plan.genre !== "recit") return [];
    const places = [];
    const n = signes(plan.texte);
    const titre = plan.bandeau?.titre || "";
    const avecTitre = ["layout_story_opener", "layout_story_facts", "layout_hero_top", "layout_split_left", "layout_collage", "layout_recit_photo", "layout_story_full"];
    // Pas à côté d'un titre que le post-it resserre : sur une page à deux photos et
    // un post-it, la colonne se rétrécit, le titre passe à la ligne, et le sticker
    // se posait sur son dernier mot (« Un bonnet à Savone », Gaëlle, 21/12/2026).
    if (plan.bandeau && titre && titre.length <= MAX_SIGNES_TITRE_STICKER && avecTitre.includes(plan.layout) && !plan.encart) {
      // Au plus la hauteur de la ligne du titre et de la ligne vide qui la
      // suit, plus la marge au-dessus du bloc : un sticker plus haut mordrait
      // sur le récit.
      places.push({ place: "title", album: false, max: 60, maxH: 50 });
    }
    const libre = (capacite) => n <= capacite * PART_LIBRE_STICKER;
    if (["layout_story_opener", "layout_story_facts"].includes(plan.layout)) {
      // La zone flottante n'existe qu'avec une photo ; sans elle, le bas n'est
      // libre que sous un récit court.
      if (!plan.encart && (plan.photos.length === 1 || libre(CAPACITE_PAGE.defaut[plan.sorte]))) places.push({ place: "bottom-left", album: false });
    } else if (plan.layout === "layout_recit_photo") {
      // À deux photos, le coin en bas à droite, que la diagonale laisse.
      if (plan.photos.length === 2) {
        if ((contourneADeux(plan.texte, plan.photos, plan)?.cadres[1].l ?? 999) <= 200) places.push({ place: "bottom-right", album: false, max: 100, maxH: 110 });
      } else if (!plan.encart && libre(CAPACITE_PAGE.layout_recit_photo[plan.sorte])) {
        // La colonne contourne la photo : étroite, elle descend plus bas que ne
        // le dit son nombre de signes. Sous la capacité du post-it (560 signes
        // en page d'ouverture), le bateau du jour 6 de Gaëlle se posait sur
        // « notre bateau, le Costa Fascinosa » à 477 signes (21/12/2026) : le
        // sticker veut le bas libre, comme sur les autres pages de récit.
        places.push({ place: "bottom-left", album: false });
      }
    } else if (plan.layout === "layout_recit_deux_photos") {
      // La place du post-it, à gauche de la photo du bas, quand il n'y en a pas.
      if (!plan.encart) places.push({ place: "bottom-left", album: false, max: 110, maxH: 120 });
    } else if (plan.layout === "layout_photos_en_tete") {
      if (!plan.encart && libre(CAPACITE_PAGE.layout_photos_en_tete.suite)) places.push({ place: `bottom-${ext}`, album: false });
    } else if (plan.layout === "layout_recit_encart_milieu") {
      // Le récit occupe le haut et le bas de la page : pas de place sûre.
    } else if (plan.layout === "layout_story_full") {
      if (!plan.encart && libre(CAPACITE_PAGE.defaut[plan.sorte])) places.push({ place: `bottom-${ext}`, album: false });
    } else if (plan.layout === "layout_hero_top") {
      // La photo du haut grandit quand le récit est court : le texte descend avec
      // elle, et le bas de la page n'est libre que sous un récit très court, pour
      // un petit sticker (un verre à cocktail de 90 pt sur la dernière ligne,
      // 21/12/2026).
      if (!plan.encart && n <= CAPACITE_PAGE.layout_hero_top[plan.sorte] * 0.35) places.push({ place: `bottom-${ext}`, album: false, max: 60, maxH: 55 });
    } else if (porteUnTrace(plan) && !plan.encart) {
      // Une bande de photos en bas de page : ses deux coins extérieurs, en bas
      // de la page et en haut de la bande.
      //
      // `!plan.encart` comme les cinq branches du dessus, et pour la même
      // raison : quand l'encart prend un emplacement **dans la bande**, ces
      // deux coins sont les siens. Le sticker du coin du bas s'y pose en
      // `z-index: 3` — pile sur la carte. Relevé sur
      // la page 31 du carnet de Gaëlle : « créant une ambiance festive
      // chaqu… », la fin de la phrase sous un appareil photo.
      //
      // La garde est volontairement plus large que nécessaire : elle écarte
      // aussi un encart posé ailleurs sur la page. Savoir si le coin extérieur
      // est libre demanderait de suivre le rang de l'emplacement et le sens de
      // la bande, et un décor en moins ne coûte rien — une phrase coupée coûte
      // le fun fact.
      //
      // Le coin du bas est **celui de la bande**, pas celui de la page (Paul,
      // 13/12/2026 — « des stickers qui chevauchent les photos ») : posé à
      // 12 pt du bas de la feuille, le sticker restait seul dans le blanc
      // quand un récit court remontait la bande au milieu de la page — un
      // bateau à 106 pt sous les photos, sur le carnet de Gaëlle recomposé.
      // Dans la bande, il mord le coin de la photo où qu'elle soit.
      //
      // Jamais sur une photo de groupe : des visages vont jusqu'à ses coins.
      // Le bateau couvrait l'épaule d'une enfant, au ras de son visage, au jour 2
      // du carnet de Gaëlle (Paul, 19/12/2026).
      const duCoin = ext === "left" ? plan.photos[0] : plan.photos.at(-1);
      if (!duCoin?.groupe) {
        // Le coin du bas mord la photo là où son étiquette se pose désormais,
        // sous l'image (Gaëlle, 21/12/2026) : seul le coin du haut reste.
        if (plan.etiquette == null) places.push({ place: `band-bottom-${ext}`, album: false, max: 78, maxH: 90 });
        places.push({ place: `band-top-${ext}`, album: false, max: 70, maxH: 80 });
      }
    }
    return places.slice(0, 2);
  }

  /**
   * Un texte réduit à ses mots : minuscules, sans accent, une espace entre
   * chaque. Tout le texte : `normaliser`, fait pour un nom de lieu, s'arrête à
   * la première virgule — le composeur ne lisait que le début du récit, et la
   * plupart des stickers qu'il appelait passaient inaperçus.
   */
  const enMots = (texte) =>
    ` ${String(texte || "")
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, " ")
      .trim()} `;

  /**
   * Les familles de la bibliothèque et ce que le récit d'une étape en dit :
   * `force` 2 si un mot déclencheur est dans le titre ou le lieu de l'étape,
   * 1 dans son récit ou les scènes de ses photos, 0 sinon. Les stickers
   * réservés (les personnages de dos, à choisir d'après les voyageurs) n'y
   * sont pas.
   */
  function famillesDe(etape, bibliotheque) {
    const fort = enMots([etape.titre, etape.lieu].join(" "));
    const faible = enMots([etape.recit, ...(etape.analyse?.photos || []).map((p) => p.scene)].join(" "));
    const familles = new Map();
    // **Un sticker découpé dans une photo du voyageur ne va qu'à l'étape de
    // sa photo** (Hugo, 10/11/2026). Son billet de Rome n'a rien à faire sur
    // la page de Naples : il ne se place pas par mots déclencheurs comme ceux
    // de la bibliothèque, mais par la photo dont il sort (`source`). Force 3,
    // au-dessus du lien le plus fort : quand il est là, il passe devant.
    for (const s of bibliotheque) {
      if (s.source) {
        if (!(etape.photos || []).some((p) => (p && p.src) === s.source)) continue;
        const sienne = s.famille || s.fichier;
        familles.set(sienne, { famille: sienne, variantes: [s], force: 3, source: s.source });
        continue;
      }
      if (s.reserve) continue;
      const famille = s.famille || s.fichier;
      if (!familles.has(famille)) familles.set(famille, { famille, variantes: [], force: 0 });
      const f = familles.get(famille);
      f.variantes.push(s);
      for (const mot of s.mots || []) {
        // Lettres, chiffres et espaces seulement : rien à échapper.
        const m = enMots(mot).trim();
        if (!m) continue;
        const motif = new RegExp(` ${m}[sx]? `);
        if (motif.test(fort)) f.force = Math.max(f.force, 2);
        else if (motif.test(faible)) f.force = Math.max(f.force, 1);
      }
    }
    return familles;
  }

  /**
   * **Les familles qu'appelle une page** (Paul, 13/12/2026 — retour de
   * Gaëlle : « certaines icônes et illustrations […] pas toujours en lien
   * parfaitement avec le texte à côté »). Le lien se cherchait sur toute
   * l'étape, puis sur tout le voyage, et six familles de voyage complétaient
   * quand le récit n'en appelait pas assez : mesuré sur le carnet de Gaëlle
   * recomposé, 15 stickers sur 24 ne parlaient de rien de ce qui était écrit,
   * et 4 seulement de leur propre page.
   *
   * Un sticker ne va plus qu'avec ce que la double page montre : `force` 2 si
   * un mot déclencheur est sur sa page (le récit, le post-it, le quiz, les
   * légendes et les scènes de ses photos, le titre et le lieu sur la page à
   * bandeau), 1,5 sur la page d'en face, 0 sinon. Un sticker découpé dans une
   * photo de l'étape garde sa force 3. Les stickers réservés n'y sont pas.
   */
  function famillesDeLaPage(texteDeLaPage, texteEnFace, etape, bibliotheque) {
    const page = enMots(texteDeLaPage);
    const face = enMots(texteEnFace);
    const familles = new Map();
    for (const s of bibliotheque) {
      if (s.source) {
        if (!(etape?.photos || []).some((p) => (p && p.src) === s.source)) continue;
        const sienne = s.famille || s.fichier;
        familles.set(sienne, { famille: sienne, variantes: [s], force: 3, source: s.source });
        continue;
      }
      if (s.reserve) continue;
      const famille = s.famille || s.fichier;
      if (!familles.has(famille)) familles.set(famille, { famille, variantes: [], force: 0 });
      const f = familles.get(famille);
      f.variantes.push(s);
      for (const mot of s.mots || []) {
        const motCle = enMots(mot).trim();
        if (!motCle) continue;
        const motif = new RegExp(` ${motCle}[sx]? `);
        if (motif.test(page)) f.force = Math.max(f.force, 2);
        else if (motif.test(face)) f.force = Math.max(f.force, 1.5);
      }
    }
    return familles;
  }

  /**
   * Les stickers de la bibliothèque qui vont à une étape, un par famille, le
   * plus lié d'abord : ceux dont un mot déclencheur apparaît en mot entier
   * (pluriel en s ou x accepté) dans le titre ou le lieu de l'étape (lien
   * fort), sinon dans son récit ou les scènes de ses photos. Les stickers
   * réservés (les personnages de dos, à choisir d'après les voyageurs) ne
   * sont jamais tirés ainsi. Dans une famille, la variante dépend du rang de
   * l'étape : deux carnets n'ont pas tous le même sac à dos.
   */
  function stickersDe(etape, bibliotheque, rang = 0) {
    return [...famillesDe(etape, bibliotheque).values()]
      .filter((f) => f.force > 0)
      .sort((a, b) => b.force - a.force)
      .map((f) => f.variantes[rang % f.variantes.length]);
  }


  /**
   * La largeur d'un sticker sur la page, en points : un sticker découpé reste
   * petit, un dessin peut prendre plus de place dans le blanc d'une page
   * d'album. Jamais plus que sa définition ne le permet (`maxPt`, 150 dpi), ni
   * que sa place (`max`, et `maxH` d'après les proportions du dessin).
   */
  const LARGEUR_STICKER = { sticker: 90, trait: 105, dessin: 120 };
  const LARGEUR_STICKER_ALBUM = { sticker: 100, trait: 120, dessin: 140 };
  function largeurSticker(sticker, album, max = Infinity, maxH = Infinity) {
    const voulu = (album ? LARGEUR_STICKER_ALBUM : LARGEUR_STICKER)[sticker.style] || LARGEUR_STICKER.sticker;
    const proportions = sticker.largeur > 0 && sticker.hauteur > 0 ? sticker.largeur / sticker.hauteur : 1;
    return Math.round(Math.min(voulu, max, maxH * proportions, Number.isFinite(sticker.maxPt) ? sticker.maxPt : Infinity));
  }

  /**
   * L'inclinaison des stickers (Hugo, 09/12/2026, d'après le carnet de Maÿlis).
   * Tous penchaient, de −4°, +5° ou +6° selon leur place : le phare comme la
   * boussole. Dans la référence, mesurée sticker par sticker, 15 sur 26 sont
   * **droits** — tout ce qui tient debout : le scooter, la jeep, le palmier, la
   * routarde, les cocktails, le bol de riz, le repère. Les 11 autres penchent,
   * et ce sont les objets qu'on pose à plat ou qu'on tient en main : la carte
   * (7°), le passeport (10°), la boussole (3° et 8°), l'appareil photo (6° et
   * 12°), le sac (8°). L'avion, lui, ne fait que lever le nez (2,7°).
   *
   * Trois exceptions sur 26 : un tampon droit, une photo droite parce que son
   * dessin penche déjà, une assiette à 10°.
   *
   * - `plat` : de 4° à 8° — la référence va à 12°, mais nos places ont été
   *   mesurées pour 6° ;
   * - `vol` : 2° ou 3° ;
   * - toute autre famille de la bibliothèque : droite.
   *
   * Un sticker hors bibliothèque (découpé dans une photo du voyageur) n'a pas
   * de famille connue : il garde l'angle de sa place.
   */
  const POSE_DU_STICKER = {
    "appareil-photo": "plat",
    "billet-avion": "plat",
    boussole: "plat",
    carte: "plat",
    passeport: "plat",
    "sac-a-dos": "plat",
    tongs: "plat",
    bouee: "plat",
    ancre: "plat",
    avion: "vol",
    drone: "vol",
    // Debout, ou dessiné déjà penché (la carte postale) : droit.
    bateau: "droit",
    biere: "droit",
    cocktail: "droit",
    "carte-postale": "droit",
    globe: "droit",
    palmier: "droit",
    personnage: "droit",
    phare: "droit",
    plage: "droit",
    repere: "droit",
    scooter: "droit",
    taxi: "droit",
  };
  const ANGLES_STICKER = { plat: [6, 4, 8, 5, 7], vol: [3, 2] };
  /** Les places du côté droit de la page : le sticker y penche à droite, comme avant. */
  const PLACES_A_DROITE = ["top-right", "bottom-right", "band-right", "band-bottom-right", "band-top-right", "title"];

  /**
   * L'angle d'un sticker de la bibliothèque à sa place, en degrés — négatif
   * vers la gauche —, ou `null` s'il garde celui de sa place. `tour` change
   * d'une double page à l'autre : le même dessin ne revient pas au même angle.
   */
  function angleSticker(famille, fichier, place, tour = 0) {
    const pose = POSE_DU_STICKER[famille];
    if (!pose) return null;
    if (pose === "droit") return 0;
    const graine = graineDe(`${fichier}/${tour}`);
    const amplitudes = ANGLES_STICKER[pose];
    const sens = place === "center" ? ((graine >>> 8) % 2 ? A_DROITE : A_GAUCHE) : PLACES_A_DROITE.includes(place) ? A_DROITE : A_GAUCHE;
    return sens * amplitudes[graine % amplitudes.length];
  }

  /**
   * Le sticker d'une place : la famille que sa page appelle, puis la page
   * d'en face (`famillesDeLaPage`) ; moins elle a déjà servi, mieux elle
   * vaut. Aucune autre : pas de famille prise ailleurs dans le voyage, plus de
   * famille de voyage en bouche-trou (13/12/2026). Jamais deux fois la même
   * famille dans une étape ni sur une double page, jamais le même dessin sur
   * deux doubles pages qui se suivent, et de préférence pas la même famille ;
   * dans une famille, la variante qui a le moins servi.
   */
  /**
   * **Pas la même famille deux étapes de suite** (13/12/2026). Sans les
   * familles de voyage, un récit de croisière n'appelle guère que le bateau,
   * le cocktail et le phare : recomposé, le carnet de Gaëlle posait le même
   * bateau sur huit pages. Une étape sur deux au plus, réparti sur tout le
   * voyage — un plafond global, lui, épuisait tout sur les premières étapes.
   */
  const ECART_ETAPES_STICKER = 2;

  function choisirSticker(plan, contexte) {
    const { familles: f, exclues, poses, derniereDouble, derniereFamille, rangDouble, derniereEtape = new Map() } = contexte;
    if (!f) return null;
    let meilleur = null;
    for (const famille of f.values()) {
      if (exclues.has(famille.famille)) continue;
      // Jamais le sticker d'une photo sur la page qui montre déjà cette
      // photo : on y verrait deux fois le même billet, l'un collé sur
      // l'autre.
      if (famille.source && (plan.photos || []).some((p) => (p && p.src) === famille.source)) continue;
      const force = famille.force;
      if (!force) continue;
      // Une famille qui revient à chaque étape devient un tampon.
      if (plan.etape - (derniereEtape.get(famille.famille) ?? -99) < ECART_ETAPES_STICKER) continue;
      const libres = famille.variantes.filter((v) => !(derniereDouble.get(v.fichier) >= rangDouble - 1));
      if (!libres.length) continue;
      const score =
        force - 0.6 * (poses.get(famille.famille) || 0) - (derniereFamille.get(famille.famille) === rangDouble - 1 ? 0.5 : 0);
      if (!meilleur || score > meilleur.score) meilleur = { score, famille, libres };
    }
    if (!meilleur) return null;
    // La variante qui a le moins servi, en partant du rang de l'étape.
    const { libres } = meilleur;
    const depart = plan.etape % libres.length;
    const tour = [...libres.slice(depart), ...libres.slice(0, depart)];
    return tour.reduce((a, b) => ((derniereDouble.get(b.fichier) ?? -99) < (derniereDouble.get(a.fichier) ?? -99) ? b : a));
  }

  /**
   * L'ordre où l'on essaie les places d'une étape : la première place de
   * pages réparties sur toute l'étape (la première page d'abord), puis les
   * autres premières places, puis les secondes. Deux stickers sur une étape
   * de six pages ne se serrent pas sur ses deux premières.
   */
  function ordreDesPlaces(pages, quota) {
    const avecPlace = pages.filter((p) => p.places.length);
    const n = avecPlace.length;
    const reparties = [...new Set(Array.from({ length: Math.min(quota, n) }, (_, k) => Math.floor((k * n) / Math.min(quota, n))))];
    const rangs = [...reparties, ...avecPlace.map((_, j) => j).filter((j) => !reparties.includes(j))];
    return [0, 1].flatMap((r) => rangs.map((j) => avecPlace[j].places[r]).filter(Boolean));
  }

  /**
   * Les décors (Hugo, 12/10/2026, et 14/10/2026 pour le nombre de stickers) :
   *
   * - **une étiquette de titre** au plus par double page, sur la photo la
   *   mieux notée qui en a une — celle que le voyageur a écrite passe avant
   *   celles de l'IA ;
   * - **un tracé pointillé** sur chaque page qui a de quoi le porter
   *   (`porteUnTrace`), derrière ses photos et son post-it. La règle « un par
   *   double page au plus » du 12/10/2026 est rouverte (Hugo, 09/12/2026) : le
   *   carnet de référence a le sien sur 35 pages sur 45, les nôtres sur une
   *   page sur trois ;
   * - **jusqu'à autant de stickers par étape que le réglage « Décorations »**
   *   (1 à 4, aucun à 0 ; 2 par défaut), deux par page au plus, à leurs places
   *   (`placesSticker`), répartis sur les pages de l'étape (`ordreDesPlaces`) ;
   *   tirés de la bibliothèque d'après ce qu'on lit sur leur double page
   *   (`famillesDeLaPage`, `choisirSticker`). Le réglage est un plafond depuis
   *   le 13/12/2026 : une page dont rien n'appelle un sticker n'en a pas.
   */
  function decorerDoublesPages(plans, pagesAvant, etapes, { stickers = [], decorations = 2 } = {}) {
    const gauche = (i) => (pagesAvant + 1 + i) % 2 === 0;
    const quota = Math.max(0, Math.min(4, Math.round(Number(decorations) || 0)));
    // Le rang de la double page de chaque page.
    const doubleDe = [];
    let tour = 0;
    for (let i = 0, rangDouble = 0; i < plans.length; rangDouble += 1) {
      const double = gauche(i) && i + 1 < plans.length ? [plans[i], plans[i + 1]] : [plans[i]];
      double.forEach((_, k) => (doubleDe[i + k] = rangDouble));
      i += double.length;

      // L'étiquette.
      let meilleure = null;
      for (const plan of double) {
        // L'étiquette prend le bas de l'emplacement de sa photo (Gaëlle, 21/12/2026) :
        // pas sur une page de trois photos ou plus, où l'image n'en garderait que 70 à 75 %,
        // et plutôt sur la page qui en a le moins. Pas non plus sur une page qui porte
        // déjà un post-it : il se pose contre la photo, là où irait l'étiquette — et
        // « il y a souvent trop d'éléments autour ou sur les photos ».
        if (plan.pleinePage || plan.photos.length >= 3 || plan.encart) continue;
        for (const photo of plan.photos) {
          if (!photo.legende) continue;
          const note = (photo.etiquetteVoyageur ? 100 : 0) + (Number.isFinite(photo.note) ? photo.note : 5) - (plan.photos.length - 1) * 1.5;
          if (!meilleure || note > meilleure.note) meilleure = { plan, photo, note };
        }
      }
      if (meilleure) meilleure.plan.etiquette = meilleure.photo.id;

      // Le tracé : sur chaque page qui a de quoi le porter, et jamais le même
      // dessin sur les deux pages d'une double page.
      for (const plan of double) {
        if (!porteUnTrace(plan)) continue;
        plan.trace = TRACES[tour++ % TRACES.length];
      }
    }

    // Les stickers, étape par étape.
    if (!quota || !stickers.length) return;
    // Ce qu'on lit sur une page : le récit, le post-it, le quiz, les légendes
    // et les scènes de ses photos, et le titre et le lieu de l'étape sur sa
    // page à bandeau.
    const scenes = etapes.map(
      (etape) => new Map((etape?.analyse?.photos || []).map((p) => [String(p.id), [p.scene, p.sujet, p.legende].filter(Boolean).join(" ")])),
    );
    const texteDe = (plan) =>
      [
        ...(plan.bandeau ? [plan.bandeau.titre, plan.bandeau.lieu] : []),
        // Sans le prénom de qui raconte : « Rose » n'appelle pas le sticker de la rose.
        ...(plan.texte || []).map((t) => t.slice(longueurDeLaVoix(t))),
        plan.encart?.texte,
        plan.quiz?.question,
        ...(plan.photos || []).flatMap((p) => [p.legende, p.etiquette, scenes[plan.etape]?.get(String(p.id))]),
      ]
        .filter(Boolean)
        .join(" ");
    const derniereEtape = new Map();
    const famillesDesPages = new Map();
    const famillesDe_ = (i) => {
      if (!famillesDesPages.has(i)) {
        const face = plans.findIndex((_, k) => k !== i && doubleDe[k] === doubleDe[i]);
        famillesDesPages.set(i, famillesDeLaPage(texteDe(plans[i]), face >= 0 ? texteDe(plans[face]) : "", etapes[plans[i].etape], stickers));
      }
      return famillesDesPages.get(i);
    };
    const poses = new Map();
    const derniereDouble = new Map();
    const derniereFamille = new Map();
    const surLaDouble = new Map();
    etapes.forEach((_, e) => {
      const pages = plans
        .map((plan, i) => ({ plan, i }))
        .filter(({ plan }) => plan.etape === e)
        .map(({ plan, i }) => ({ places: placesSticker(plan, gauche(i)).map((p) => ({ ...p, plan, i, rangDouble: doubleDe[i] })) }));
      const surLEtape = new Set();
      let posees = 0;
      for (const place of ordreDesPlaces(pages, quota)) {
        if (posees >= quota) break;
        const deLaDouble = surLaDouble.get(place.rangDouble) ?? new Set();
        const exclues = new Set([...surLEtape, ...deLaDouble]);
        const choix = choisirSticker(place.plan, { familles: famillesDe_(place.i), exclues, poses, derniereDouble, derniereFamille, rangDouble: place.rangDouble, derniereEtape });
        if (!choix) continue;
        const famille = choix.famille || choix.fichier;
        surLEtape.add(famille);
        surLaDouble.set(place.rangDouble, deLaDouble.add(famille));
        poses.set(famille, (poses.get(famille) || 0) + 1);
        derniereDouble.set(choix.fichier, place.rangDouble);
        derniereFamille.set(famille, place.rangDouble);
        derniereEtape.set(famille, place.plan.etape);
        const angle = angleSticker(choix.famille, choix.fichier, place.place, place.rangDouble);
        (place.plan.stickers ??= []).push({
          url: choix.url || choix.fichier,
          place: place.place,
          largeur: largeurSticker(choix, place.album, place.max, place.maxH),
          ...(angle === null ? {} : { angle }),
          famille,
        });
        posees += 1;
      }
    });
  }

  /* ----------------------------------------------- les photos en surplus --- */

  /** Les photos d'une page ajoutée pour le surplus : une page de photos pleine, pas une planche de cinq. */
  const PHOTOS_PAR_PAGE_SURPLUS = 3;

  /**
   * **Les photos envoyées au-delà du ratio** (Hugo, 18/10/2026) : le voyageur
   * en a envoyé plus que le chat n'en demandait — ou le chat en a demandé
   * plus, pour que le carnet atteigne sa cible (`photosForTarget`,
   * `backend/src/services/pageTarget.ts`). Elles ne sont plus écartées : elles
   * vont sur des **pages de photos** en fin d'étape, trois par page, jamais
   * sur les pages de récit, dont le ratio reste celui du réglage. Le chat a
   * prévenu que le carnet s'écarte un peu des réglages.
   *
   * L'étape garde ses six pages au plus ; ce qui ne tient pas rejoint les
   * écartées, que le recalage peut encore reprendre. À 0 %, il n'y a pas de surplus : le
   * carnet n'a aucune photo.
   *
   * Rend le nombre de pages ajoutées (zéro, voire moins, quand les photos se
   * resserrent sur les pages de photos que l'étape avait déjà).
   */
  /*
   * **Toutes les photos du voyageur, dans l'ordre** (Gaëlle, 29/12/2026 : « je
   * souhaite que toutes les photos transmises soient incluses chronologiquement
   * dans le carnet […] peu importe si cela rajoute beaucoup de pages, et même
   * s'il y a des pages entières de photos » ; Paul, 30/12/2026 : « intercaler »).
   *
   * Ses messages sont souvent la légende de ses photos — « Notre repas : »,
   * « Pour la digestion. », « 1ère partie à bord » — : sans la photo à côté,
   * le texte ne veut plus rien dire. Aucune photo n'est donc écartée, chacune
   * va près du passage qu'elle illustre, dans l'ordre où elle a été prise :
   *
   * - `intercalees` : la page de récit garde les premières photos de son
   *   passage, autant qu'elle en a la place ; les autres font un album juste
   *   après elle, avant la page de récit suivante ;
   * - `apres` : la même chose, mais les albums attendent la fin du récit de
   *   l'étape — le récit d'un seul tenant (l'option 2 de Paul).
   */
  const MIN_PHOTOS_ALBUM_INTERCALE = 3;

  /** Les photos dans l'ordre où elles ont été prises : `quand` (nom du fichier daté, ou date et heure). */
  const dansLOrdre = (photos) =>
    photos
      .map((p, i) => ({ p, i }))
      .sort((a, b) => String(a.p.quand || "").localeCompare(String(b.p.quand || "")) || a.i - b.i)
      .map(({ p }) => p);

  /**
   * Le paragraphe de chaque photo, dans l'ordre où elles ont été prises, et
   * qui ne revient jamais en arrière. Celui que l'analyse a vu
   * (`paragraphe`), ajusté au plus près pour suivre le temps (régression
   * isotone) ; sans analyse, les photos se répartissent sur le récit dans
   * l'ordre.
   */
  function paragraphesDansLOrdre(photos, nbParagraphes) {
    const n = photos.length;
    if (!n || nbParagraphes <= 0) return photos.map(() => 0);
    const vus = photos.map((p) => (Number.isInteger(p.paragraphe) ? Math.max(0, Math.min(nbParagraphes - 1, p.paragraphe)) : null));
    const connus = vus.map((v, i) => (v === null ? null : i)).filter((i) => i !== null);
    const valeurs = vus.map((v, i) => {
      if (v !== null) return v;
      if (!connus.length) return Math.floor((i * nbParagraphes) / n);
      // Entre deux photos situées, au prorata ; avant la première ou après la dernière, la leur.
      const avant = connus.filter((k) => k < i).at(-1);
      const apres = connus.find((k) => k > i);
      if (avant === undefined) return vus[apres];
      if (apres === undefined) return vus[avant];
      return vus[avant] + ((vus[apres] - vus[avant]) * (i - avant)) / (apres - avant);
    });
    // Régression isotone (pool adjacent violators) : la suite croissante la plus proche.
    const blocs = [];
    for (const v of valeurs) {
      blocs.push({ somme: v, n: 1 });
      while (blocs.length > 1 && blocs.at(-2).somme / blocs.at(-2).n > blocs.at(-1).somme / blocs.at(-1).n) {
        const b = blocs.pop();
        blocs.at(-1).somme += b.somme;
        blocs.at(-1).n += b.n;
      }
    }
    const lisse = blocs.flatMap((b) => Array.from({ length: b.n }, () => b.somme / b.n));
    let precedent = 0;
    return lisse.map((v) => (precedent = Math.max(precedent, Math.min(nbParagraphes - 1, Math.round(v)))));
  }

  /** Une suite de photos en albums de cinq au plus, aussi égaux que possible. */
  function albumsDe(photos) {
    if (!photos.length) return [];
    const tailles = partsEgales(photos.length, Math.ceil(photos.length / MAX_PAGE_PHOTOS));
    let debut = 0;
    return tailles.map((t) => photos.slice(debut, (debut += t)));
  }

  /**
   * Toutes les photos de l'étape réparties sur sa structure : chaque page de
   * récit garde, parmi les photos de ses paragraphes, autant qu'elle en
   * portait (`structure.recit`, la place que le récit y laisse) ; les autres
   * vont en albums juste après elle (`intercalees`) ou en fin d'étape
   * (`apres`). Un passage qui ne laisse qu'une ou deux photos les joint à
   * l'album suivant plutôt que d'en faire une page presque vide.
   */
  function repartirToutesLesPhotos(structure, photos, paragraphes, mode) {
    const ordonnees = dansLOrdre(photos);
    const pages = structure.pages;
    const pageDuParagraphe = pageDeChaqueParagraphe(paragraphes, pages);
    const deLaPage = pages.map(() => []);
    paragraphesDansLOrdre(ordonnees, paragraphes.length).forEach((par, i) => {
      const page = Math.max(0, Math.min(pages.length - 1, pageDuParagraphe[par] ?? pages.length - 1));
      deLaPage[page].push(ordonnees[i]);
    });
    // Une page ne reprend pas des photos qu'une page précédente a déjà prises : l'ordre tient.
    const recit = deLaPage.map((liste, p) => liste.slice(0, Math.min(liste.length, structure.recit[p]?.length ?? 0)));
    const restes = deLaPage.map((liste, p) => liste.slice(recit[p].length));
    const intercalees = pages.map(() => []);
    let fin = [];
    if (mode === "apres") {
      fin = restes.flat();
    } else {
      let attente = [];
      restes.forEach((reste, p) => {
        attente.push(...reste);
        if (attente.length >= MIN_PHOTOS_ALBUM_INTERCALE || (p === pages.length - 1 && attente.length)) {
          intercalees[p] = albumsDe(attente);
          attente = [];
        }
      });
    }
    const tailles = albumsDe(fin).map((a) => a.length);
    return { ...structure, recit, fin, tailles, intercalees, ecartees: [], total: pages.length + tailles.length + intercalees.flat().length };
  }

  function ajouterSurplus(structure, surplus) {
    if (!surplus.length) return 0;
    const recits = structure.pages.length;
    const avant = structure.tailles.length;
    const libres = MAX_PAGES_ETAPE - recits - avant;
    let fin = [...structure.fin, ...surplus];
    if (libres <= 0) {
      structure.ecartees = [...(structure.ecartees || []), ...surplus];
      return 0;
    }
    // Plus d'ajustement au nombre pair, mais deux photos par page au moins
    // (Paul, 21/12/2026 — `structurerEtape`) : les pages de photos se
    // resserrent jusque-là. Une photo seule n'a sa page que si elle est belle
    // (`belleSeule`) ; sinon elle rejoint les écartées, comme le faisait la
    // règle du nombre pair — sauf dans une étape sans récit, dont elle est
    // toute la matière.
    let q = avant + Math.min(libres, Math.max(1, Math.ceil(surplus.length / PHOTOS_PAR_PAGE_SURPLUS)));
    while (q > 1 && fin.length < 2 * q) q -= 1;
    if (recits > 0 && fin.length === 1 && !belleSeule(fin[0])) {
      structure.ecartees = [...(structure.ecartees || []), ...surplus];
      return 0;
    }
    const ajout = q - avant;
    const ouverture = recits === 0;
    const place = ouverture ? MAX_PHOTOS_OUVERTURE + (q - 1) * MAX_PAGE_PHOTOS : q * MAX_PAGE_PHOTOS;
    if (fin.length > place) {
      const enTrop = new Set(trierPourEcarter(surplus).slice(0, fin.length - place));
      structure.ecartees = [...(structure.ecartees || []), ...surplus.filter((p) => enTrop.has(p))];
      fin = fin.filter((p) => !enTrop.has(p));
    }
    const premiere = ouverture ? Math.min(MAX_PHOTOS_OUVERTURE, Math.ceil(fin.length / q)) : 0;
    structure.fin = fin;
    structure.tailles = ouverture ? [premiere, ...partsEgales(fin.length - premiere, q - 1)] : partsEgales(fin.length, q);
    structure.total = (structure.total || recits + avant) + ajout;
    return ajout;
  }

  /**
   * **Une photo exceptionnelle sort de l'album pour sa pleine page**
   * (21/12/2026). La pleine page (`pleinePageAdmise` : notée 9 au moins, pas
   * de groupe, assez définie) ne se posait que sur une page de photos qui n'en
   * portait qu'une — et c'était le nombre pair des étapes qui en créait. Depuis
   * que les photos de fin d'étape se regroupent en album, la mieux notée en
   * sort quand le palier ouvre une pleine page ici (`quotaPleinePage`) : c'est
   * le « parfois une seule image, si elle est belle et que ça fait sens » de
   * Paul, et les « pages entières dédiées à des photos » de Hugo (25/10/2026).
   *
   * Seulement si l'album garde deux photos (ou une, assez belle pour tenir sa
   * page, `belleSeule`), et l'étape ses plafonds : six pages, deux planches
   * après un récit. La photo passe en fin d'étape, où `planche` la met en
   * pleine page.
   */
  function detacherPleinePage(structure, recits) {
    const fin = structure.fin || [];
    const avant = (structure.tailles || []).length;
    if (fin.length < 2) return;
    const dignes = fin.filter(pleinePageAdmise);
    if (!dignes.length) return;
    const elue = dignes.reduce((a, b) => (b.note > a.note ? b : a));
    const reste = fin.filter((p) => p !== elue);
    if (reste.length === 1 && !belleSeule(reste[0])) return;
    const ouverture = recits === 0;
    let q = Math.ceil(reste.length / MAX_PAGE_PHOTOS);
    if (ouverture) while (partsEgales(reste.length, q)[0] > MAX_PHOTOS_OUVERTURE) q += 1;
    if (recits + q + 1 > MAX_PAGES_ETAPE || (recits && q + 1 > Math.max(MAX_PAGES_PHOTOS, avant))) return;
    structure.fin = [...reste, elue];
    structure.tailles = [...partsEgales(reste.length, q), 1];
    structure.total = (structure.total || recits + avant) - avant + q + 1;
  }

  /* ------------------------------------------- le nombre de pages cible --- */

  /**
   * L'écart toléré entre le carnet et sa cible, dans chaque sens : la
   * constante `PAGE_TARGET_TOLERANCE` de `backend/src/services/pageTarget.ts`,
   * recopiée ici (l'atelier n'importe rien du serveur).
   */
  const TOLERANCE_PAGES_CIBLE = 5;
  /**
   * Au recalage, une étape peut porter deux doubles pages de photos en fin
   * d'étape au lieu d'une (`MAX_PAGES_PHOTOS`) — toujours dans ses six pages
   * (`MAX_PAGES_ETAPE`).
   */
  const MAX_PLANCHES_RECALAGE = 4;

  /**
   * Fait tenir le carnet dans sa cible à ± 5 pages (Hugo, 15/10/2026), en
   * n'ajoutant ou ne retirant que des **planches** — les pages de photos de fin
   * d'étape. La mise en page n'invente pas de texte : aucun récit n'est coupé,
   * raccourci ni réduit, aucune page de récit n'apparaît ni ne disparaît.
   *
   * **Le ratio photo / texte tient** : chaque étape garde exactement les photos
   * que le module de ratio lui a données (`budgetPhotos`) — le nombre que le
   * chat a demandé au voyageur. Le recalage ne fait que les répartir
   * autrement :
   *
   * - **trop court** : les photos de fin d'étape s'étalent sur deux planches de
   *   plus, celles que les six pages avaient fait écarter reviennent, et à
   *   50 % et au-delà une page de récit à plusieurs photos en cède à la fin de
   *   l'étape — elle garde toujours la sienne. Chaque planche garde d'abord
   *   deux photos au moins (Paul, 21/12/2026) ; une seule, seulement si ces
   *   albums ne suffisent pas à tenir la cible. On commence par l'étape dont
   *   les planches restent les plus fournies ;
   * - **trop long** : les photos de deux planches se resserrent sur les autres
   *   (cinq par planche, quatre sur celle qui ouvre une étape sans récit), ou
   *   remontent sur les pages de récit qui ont encore une place. On commence
   *   par l'étape qui a le moins de photos à resserrer.
   *
   * Le recalage ajoute ou retire **une planche à la fois** : depuis le
   * 21/12/2026, une étape qui finit sur un album peut être impaire
   * (`structurerEtape`) ; avant, il en ajoutait ou retirait deux pour la garder
   * paire. Les pages
   * hors des étapes (colophon, introduction, pages libres de fin) comptent
   * dans le total (`pagesFixes`) mais ne bougent pas.
   *
   * Si la fourchette est hors d'atteinte — pas assez de photos pour allonger,
   * trop de récit pour raccourcir —, on s'arrête au plus près sans rien
   * forcer, et le journal le dit.
   */
  function recalerSurLaCible(plans, { pagesCible, pagesFixes = 0, ratio = 50, ecarteesParEtape = [], journal = () => {} }) {
    const total = () => pagesFixes + plans.length;
    const min = Math.max(1, pagesCible - TOLERANCE_PAGES_CIBLE);
    const max = pagesCible + TOLERANCE_PAGES_CIBLE;
    const avant = total();
    const bilan = { cible: pagesCible, min, max, avant, apres: avant, ajoutees: 0, retirees: 0, atteinte: avant >= min && avant <= max };
    if (bilan.atteinte) return bilan;

    const etapes = [...new Set(plans.map((p) => p.etape))];
    const pagesDe = (e) => ({
      recits: plans.filter((p) => p.genre === "recit" && p.etape === e),
      planches: plans.filter((p) => p.genre === "planche" && p.etape === e),
    });
    // Les pages de récit qui peuvent céder une photo, de la dernière à la
    // première : à 50 % et au-delà, celles qui en ont plusieurs. La page de
    // chapitre garde la sienne, au-dessus de sa carte.
    const cedables = (recits) =>
      ratio > 25
        ? recits
            .filter((p) => !p.carte)
            .reverse()
            .flatMap((p) => p.photos.slice(1).reverse().map((photo) => ({ plan: p, photo })))
        : [];

    const allonger = (e, parPlanche = 2) => {
      const { recits, planches } = pagesDe(e);
      // Une planche à la fois : l'étape n'a plus à rester paire (21/12/2026),
      // et deux planches d'un coup demandaient quatre photos de plus.
      const delta = 1;
      const q = planches.length + delta;
      if (recits.length + q > MAX_PAGES_ETAPE || (recits.length && q > MAX_PLANCHES_RECALAGE)) return null;
      const fin = planches.flatMap((p) => p.photos);
      const revenues = (ecarteesParEtape[e] || []).filter((p) => !defautDeQualite(p));
      const cedees = cedables(recits);
      // Deux photos par planche au moins : le carnet ne s'allonge d'une page à
      // une seule photo (Paul, 21/12/2026 — `belleSeule`) que si les albums
      // ne suffisent pas à tenir la cible (`parPlanche` à 1, voir plus bas).
      // Alors, deux photos par planche si l'étape les a, une au moins.
      const voulu = parPlanche > 1 ? 2 * q : Math.max(q, Math.min(2 * q, fin.length + revenues.length + cedees.length));
      const reprises = revenues.slice(0, Math.max(0, voulu - fin.length));
      const prises = cedees.slice(0, Math.max(0, voulu - fin.length - reprises.length));
      const n = fin.length + reprises.length + prises.length;
      if (n < parPlanche * q) return null;
      return {
        e,
        delta,
        q,
        densite: n / q,
        appliquer: () => {
          ecarteesParEtape[e] = (ecarteesParEtape[e] || []).filter((p) => !reprises.includes(p));
          // Dans l'ordre du récit : ce que ses pages cèdent, puis la fin d'étape.
          recomposer(e, [...prises.map((x) => x.photo).reverse(), ...fin, ...reprises], q, prises, []);
        },
      };
    };

    const raccourcir = (e) => {
      const { recits, planches } = pagesDe(e);
      if (!planches.length) return null;
      const delta = 1;
      const q = planches.length - delta;
      if (q < (recits.length ? 0 : 1)) return null;
      const fin = planches.flatMap((p) => p.photos);
      const place = q ? (recits.length ? q * MAX_PAGE_PHOTOS : MAX_PHOTOS_OUVERTURE + (q - 1) * MAX_PAGE_PHOTOS) : 0;
      const enTrop = Math.max(0, fin.length - place);
      // Ce qui ne tient plus sur les planches remonte sur les pages de récit
      // qui ont encore une place, de la dernière à la première.
      const remontees = [];
      if (enTrop) {
        let reste = enTrop;
        for (const p of [...recits].reverse()) {
          if (p.carte || ratio === 0) continue;
          const libre = Math.max(0, Math.min(p.capPhotos, MAX_PHOTOS_RECIT) - p.photos.length);
          for (let i = 0; i < libre && reste > 0; i += 1, reste -= 1) remontees.push(p);
        }
        if (reste > 0) return null;
      }
      return {
        e,
        delta,
        q,
        densite: fin.length,
        appliquer: () => recomposer(e, fin.slice(0, fin.length - enTrop), q, [], remontees.map((p, i) => ({ plan: p, photo: fin[fin.length - enTrop + i] }))),
      };
    };

    // Recompose les planches de l'étape `e` : `photos` sur `q` planches ;
    // `prises` quittent leur page de récit, `remontees` y montent.
    const recomposer = (e, photos, q, prises, remontees) => {
      const { recits, planches } = pagesDe(e);
      const ouverture = planches.find((p) => p.ouverture);
      const pleines = new Set(planches.filter((p) => p.pleinePage).flatMap((p) => p.photos));
      for (const { plan, photo } of prises) plan.photos = plan.photos.filter((p) => p !== photo);
      for (const { plan, photo } of remontees) plan.photos = [...plan.photos, photo];
      for (const plan of new Set([...prises, ...remontees].map((x) => x.plan))) {
        plan.layout = plan.carte ? "layout_chapter_map" : layoutDeRecit(plan.photos, plan.texte, plan.sorte, plan.ouvreLeCarnet, plan.recitCourt);
      }
      const nouvelles = [];
      let debut = 0;
      // La planche qui ouvre une étape sans récit en porte quatre au plus.
      const premiere = ouverture ? Math.min(MAX_PHOTOS_OUVERTURE, Math.ceil(photos.length / q)) : 0;
      const tailles = ouverture ? [premiere, ...partsEgales(photos.length - premiere, q - 1)] : partsEgales(photos.length, q);
      for (const taille of tailles) {
        const plan = { genre: "planche", etape: e, photos: photos.slice(debut, debut + taille) };
        if (ouverture && debut === 0) {
          plan.ouverture = true;
          plan.bandeau = ouverture.bandeau;
        } else if (taille === 1 && pleines.has(plan.photos[0])) {
          plan.pleinePage = true;
        }
        nouvelles.push(plan);
        debut += taille;
      }
      // Les planches de cinq photos continuent d'alterner rangées et colonnes.
      for (const plan of nouvelles.filter((p) => p.photos.length === 5 && !p.ouverture)) {
        const precedente = plans.filter((p) => p.genre === "planche" && p.photos.length === 5 && !p.ouverture && p.etape < e).at(-1);
        plan.colonnes = !precedente?.colonnes;
      }
      const ou = planches.length ? plans.indexOf(planches[0]) : plans.indexOf(recits.at(-1)) + 1;
      for (const p of planches) plans.splice(plans.indexOf(p), 1);
      plans.splice(ou, 0, ...nouvelles);
    };

    // **La cible passe avant l'album** (21/12/2026). Elle fait le format que
    // le voyageur a choisi, et le prix qu'on lui a annoncé : quand les albums
    // de deux photos et plus n'y suffisent pas, le carnet s'allonge comme
    // avant, d'une photo par page s'il le faut — et le journal le dit.
    let parPlanche = 2;
    for (let tour = 0; tour < 4 * plans.length + 8 && (total() < min || total() > max); tour += 1) {
      const court = total() < min;
      // Une page à la fois, dans une fourchette de onze : on ne saute jamais
      // par-dessus.
      let coups = etapes.map(court ? (e) => allonger(e, parPlanche) : raccourcir).filter(Boolean);
      if (!coups.length && court && parPlanche > 1) {
        parPlanche = 1;
        coups = etapes.map((e) => allonger(e, parPlanche)).filter(Boolean);
      }
      if (!coups.length) break;
      coups.sort((a, b) => (court ? b.densite - a.densite : a.densite - b.densite) || a.e - b.e);
      coups[0].appliquer();
      if (court) bilan.ajoutees += coups[0].delta;
      else bilan.retirees += coups[0].delta;
    }

    bilan.apres = total();
    bilan.atteinte = bilan.apres >= min && bilan.apres <= max;
    const fourchette = `${pagesCible} visées, de ${min} à ${max}`;
    if (bilan.atteinte) {
      journal(
        `pages cible : ${fourchette} — ${avant} composées, ${bilan.apres} après ` +
          `${bilan.ajoutees ? `${bilan.ajoutees} page(s) de photos ajoutée(s)` : `${bilan.retirees} page(s) de photos retirée(s)`}` +
          `${parPlanche < 2 ? ", dont des pages à une seule photo : les albums n'y suffisaient pas" : ""}.`,
      );
    } else {
      const recit = pagesFixes + plans.filter((p) => p.genre === "recit").length;
      const raison =
        bilan.apres < min
          ? "pas assez de photos pour de nouvelles planches"
          : recit > max
            ? `le récit seul en fait ${recit}, et le texte ne se coupe pas`
            : "les photos du ratio n'ont plus où se resserrer, et le texte ne se coupe pas";
      journal(`pages cible : ${fourchette} — hors d'atteinte, ${bilan.apres} pages (${avant} composées) : ${raison}.`);
    }
    return bilan;
  }

  /* ------------------------------------------------ l'inclinaison des photos --- */

  /**
   * L'inclinaison des photos (Hugo, 09/12/2026 : des mises en page « correctes
   * mais mécaniques »). Le gabarit n'avait que trois angles pour ses bandes —
   * −6,5°, +5°, −2° — et un angle fixe par maquette : sur un carnet, deux
   * photos sur cinq penchaient de −6,5° ou de +5°.
   *
   * Le carnet composé à la main qui sert de référence (Maÿlis — Philippines,
   * `docs/direction-artistique/`) ne répète presque rien. Mesuré dans son PDF,
   * sur 51 photos : un angle entier de 2° à 8°, médiane 4° ; une seule photo
   * droite. `AMPLITUDES` est cette distribution ramenée à seize tirages — 2°
   * deux fois, 3° trois fois, 4° et 5° quatre fois, 6°, 7° et 8° une fois.
   */
  const AMPLITUDES = [4, 5, 3, 4, 5, 2, 7, 3, 5, 4, 2, 6, 4, 5, 3, 8];
  const ANGLE_MIN = 2;
  /** L'écart d'amplitude toléré entre deux photos d'une même page, en degrés. */
  const ECART_ANGLES_PAGE = 2;

  /**
   * Jusqu'où chaque emplacement peut pencher, en degrés. Mesuré sur 150 pages
   * rendues, récit à pleine capacité, à chaque angle de −10° à +10° : au-delà
   * du plafond, le contour dessiné touche le récit (LAYOUT_KB : 3 pt de blanc,
   * contour et inclinaison compris), ou un coin s'approche du bord de la page
   * plus qu'aucune photo ne le faisait à −6,5°.
   *
   * - `contourne` : la photo en hauteur que le récit longe sur 300 pt. À 3°,
   *   son contour mord déjà sur la colonne : elle garde ses 2°, et ne varie
   *   que de sens ;
   * - `trio_haut` : 4°, pour la même raison ;
   * - `bande` : 6°, la photo du bord est à 14 pt de la coupe ;
   * - `album` : une photo seule sur sa page est grande, et les plus grandes
   *   photos de la référence penchent de 3° à 5°.
   *
   * La grande photo en tête (`layout_hero_top`, 84 % de la largeur) et les
   * planches de trois photos et plus n'y sont pas : elles gardent l'angle du
   * gabarit, le seul que leurs marges permettent.
   */
  const PLAFOND_ANGLE = {
    bande: 6,
    centre: 3,
    flottante: 6,
    contourne: 2,
    entoure: 7,
    bas: 7,
    tete: 7,
    milieu: 5,
    chapitre: 5,
    trio_haut: 4,
    trio_bas: 6,
    album: 4,
    album_deux: 5,
  };

  /** Penche à gauche, penche à droite : le signe de l'angle, comme en CSS. */
  const A_GAUCHE = -1;
  const A_DROITE = 1;

  /**
   * Les emplacements de photo d'une page composée, dans l'ordre de ses
   * photos : `{ plafond, sens }`, ou `null` quand la photo garde l'angle du
   * gabarit. `sens` est imposé par la composition, ou nul quand la photo est
   * libre de pencher d'un côté ou de l'autre. Le miroir des branches du
   * gabarit (`index.html`), qui décide seul de la place de chaque photo.
   *
   * Les règles, toutes mesurées dans le carnet de référence :
   *
   * - **deux photos d'une même page penchent en sens opposés** (9 pages sur
   *   9), et côte à côte elles s'ouvrent en éventail, celle de gauche vers la
   *   gauche (6 sur 6). Les deux photos en tête faisaient l'inverse ;
   * - **une carte penche à contre-pente de la photo qu'elle touche** (11 fois
   *   sur 16) : à côté d'un post-it, la photo garde le sens opposé au sien.
   */
  function emplacementsDe(jour) {
    const n = (jour.photos || []).length;
    if (!n || jour.pleine_page) return null;
    const encart = Boolean(jour.fun_facts?.length) && jour.case_fun_fact === undefined;
    const place = (nom, sens = 0) => ({ plafond: PLAFOND_ANGLE[nom], sens });
    // Une bande : la première photo penche à gauche, la dernière à droite,
    // celle du milieu à peine.
    const bande = () =>
      Array.from({ length: n }, (_, k) => (k === 0 ? place("bande", A_GAUCHE) : k === n - 1 ? place("bande", A_DROITE) : place("centre")));

    if (jour.layout_photo_page || jour.layout_photo_wall_intro) {
      const cases = n + (jour.case_fun_fact === undefined ? 0 : 1);
      if (cases > 2) return null;
      if (cases === 1) return [place("album")];
      // Deux emplacements en diagonale, en haut à gauche et en bas à droite ;
      // le fun fact en prend un quand il y en a un.
      if (n === 1) return [place("album_deux", jour.case_fun_fact === 0 ? A_DROITE : A_GAUCHE)];
      return [place("album_deux", A_GAUCHE), place("album_deux", A_DROITE)];
    }
    // Le gabarit ne rend que les deux premières photos de ces bandes.
    const paire = [place("bande", A_GAUCHE), place("bande", A_DROITE)];
    if (jour.layout_chapter_map) return n === 1 ? [place("chapitre")] : paire;
    if (jour.layout_split_left) return n >= 2 ? paire : null;
    if (jour.layout_collage) return n >= 2 ? bande() : null;
    if (jour.layout_recit_photo) return n === 2 ? [place("contourne", A_DROITE), place("bas", A_GAUCHE)] : [place("contourne", encart ? A_DROITE : 0)];
    if (jour.layout_recit_deux_photos) {
      // Le post-it du bas penche à droite : la photo posée contre lui penche à
      // gauche, et celle du haut à l'opposé. Sans post-it, l'éventail.
      return encart ? [place("entoure", A_DROITE), place("bas", A_GAUCHE)] : [place("entoure", A_GAUCHE), place("bas", A_DROITE)];
    }
    if (jour.layout_photos_en_tete) return [place("tete", A_GAUCHE), place("tete", A_DROITE)];
    // Le post-it du milieu mord la photo et penche à gauche : elle, à droite.
    if (jour.layout_recit_encart_milieu) return [place("milieu", A_DROITE)];
    if (jour.layout_trio_portrait || jour.layout_trio_landscape) {
      // La grande photo penche du côté opposé au récit qui la longe.
      return [place("trio_haut", jour.trio_cote === "droite" ? A_GAUCHE : A_DROITE), place("trio_bas", A_GAUCHE), place("trio_bas", A_DROITE)];
    }
    if (jour.layout_story_opener || jour.layout_story_facts) return [place("flottante", encart ? A_GAUCHE : 0)];
    return null;
  }

  /** Un entier stable tiré d'un identifiant de photo (FNV-1a). */
  function graineDe(id) {
    let h = 0x811c9dc5;
    for (const c of String(id)) h = Math.imul(h ^ c.codePointAt(0), 0x01000193);
    return h >>> 0;
  }

  /**
   * Donne son angle à chaque photo (`angle`, en degrés, négatif vers la
   * gauche) : l'aléa maîtrisé qui fait que deux pages ne se ressemblent pas.
   *
   * - **l'amplitude** est tirée de `AMPLITUDES` d'après la photo elle-même
   *   (`graines`) : elle ne change pas quand on retouche une autre page ;
   * - elle est bornée au plafond de l'emplacement, puis **écartée des angles
   *   déjà pris sur la double page** — la référence ne répète un angle que
   *   sur 4 doubles pages sur 21 ;
   * - **les photos d'une même page restent à 2° les unes des autres** (8 pages
   *   sur 9 dans la référence : 5° et 4°, 8° et 6°) : un éventail de 2° et de
   *   7° a l'air d'une erreur ;
   * - **le sens** est celui de l'emplacement. Une photo libre penche vers le
   *   pli, trois fois sur quatre : dans la référence, 21 photos seules sur 29
   *   regardent la page d'en face.
   */
  function inclinerPhotos(jours, pagesAvant, graines = () => null) {
    const gauche = (i) => (pagesAvant + 1 + i) % 2 === 0;
    let prises = new Set();
    jours.forEach((jour, i) => {
      if (gauche(i) || i === 0) prises = new Set();
      const places = emplacementsDe(jour);
      if (!places) return;
      const surLaPage = [];
      jour.photos.forEach((photo, k) => {
        const lieu = places[k];
        if (!lieu || typeof photo !== "object") return;
        const graine = graines(photo) ?? graineDe(`${i}-${k}`);
        const voulu = AMPLITUDES[graine % AMPLITUDES.length];
        // Les amplitudes permises : sous le plafond, et à `ECART_ANGLES_PAGE`
        // des photos déjà inclinées sur la page. La plus proche de l'amplitude
        // tirée parmi celles encore libres sur la double page — la plus petite
        // à égalité —, sinon la plus proche tout court.
        const max = Math.max(ANGLE_MIN, lieu.plafond);
        const permises = [];
        for (let a = ANGLE_MIN; a <= max; a += 1) {
          if (surLaPage.every((b) => Math.abs(a - b) <= ECART_ANGLES_PAGE)) permises.push(a);
        }
        // Aucune ne convient à toutes : au plus près de la première.
        if (!permises.length) permises.push(Math.max(ANGLE_MIN, Math.min(max, surLaPage[0])));
        permises.sort((a, b) => Math.abs(a - voulu) - Math.abs(b - voulu) || a - b);
        const amplitude = permises.find((a) => !prises.has(a)) ?? permises[0];
        prises.add(amplitude);
        surLaPage.push(amplitude);
        const versLePli = gauche(i) ? A_DROITE : A_GAUCHE;
        const sens = lieu.sens || ((graine >>> 8) % 4 === 0 ? -versLePli : versLePli);
        photo.angle = sens * amplitude;
      });
    });
    return jours;
  }

  /*
   * Deux photos côte à côte ne sont pas posées à la règle (Paul, 13/12/2026 —
   * retour de Gaëlle : « on manque un peu de folie […] des photos qui se
   * chevauchent entre elles, qui se désalignent légèrement parfois »).
   *
   * Mesuré sur la V6 de son carnet (géométrie des images du PDF) : dans les
   * 11 paires de photos côte à côte, les centres sont à la même hauteur au
   * point près 10 fois, et aucune paire ne se chevauche. Dans le carnet de
   * Maÿlis, la moitié des paires côte à côte ont leurs centres décalés de 5 à
   * 19 pt, et 3 paires sur 16 se chevauchent, de 4 % en médiane (2 à 6 %).
   */
  /**
   * L'écart de hauteur entre les deux photos d'une bande décalée, en points.
   * Pas plus de 12 : chaque photo bouge de 6 pt au plus, et c'est la place
   * qu'elle a, mesurée sur des pages rendues aux angles extrêmes (6°) — au
   * bas d'une bande ajustée, 7 pt avant la marge de sécurité de 6 mm ; sous
   * le récit, les 22 pt du haut de la bande moins le coin que lève
   * l'inclinaison.
   */
  const DECALAGES_BANDE = [6, 8, 10, 12];
  /** La part de la photo de dessous que l'autre couvre. */
  const RECOUVREMENT_BANDE = 0.04;
  /** La bande telle que `style.css` la dessine : sa hauteur. Son écart et sa colonne : « la bande ajustée ». */
  const HAUTEUR_BANDE = 206;

  /** La page pose-t-elle deux photos, et deux seulement, dans une bande (`.mb-gallery`) ? */
  function aUneBandeDeDeux(jour) {
    const n = (jour.photos || []).length;
    if (n < 2) return false;
    // Le gabarit ne rend que les deux premières photos de ces deux-là.
    if (jour.layout_chapter_map || jour.layout_split_left) return true;
    return Boolean(jour.layout_collage) && n === 2 && jour.case_fun_fact === undefined;
  }

  /**
   * Le jeu des bandes de deux photos, une fois leurs angles donnés :
   *
   * - **une bande sur deux se décale** : ses deux photos s'écartent en
   *   hauteur de 6 à 12 pt, l'une descendant de la moitié et l'autre montant
   *   d'autant (`decalage`, en points, positif vers le bas) ;
   * - **une sur trois se chevauche**, quand l'analyse dit qu'une des deux
   *   photos n'a pas de visage : celle-là passe dessous, l'autre dessus
   *   (`devant`). La seconde photo glisse vers la première de
   *   `bande_chevauche` points, calculés d'après les deux angles pour que la
   *   photo de dessous soit couverte de 4 % — par le bas de son bord
   *   intérieur, là où l'éventail rapproche les deux photos. Sans analyse,
   *   rien ne se chevauche : on ne couvre pas un visage (S4).
   *
   * Le tirage vient des deux photos (`graines`) : il ne bouge pas quand on
   * retouche une autre page. `visages(photo)` : le nombre de visages, ou
   * `null` quand on ne le sait pas.
   */
  function desalignerBandes(jours, graines = () => null, visages = () => null) {
    jours.forEach((jour, i) => {
      if (!aUneBandeDeDeux(jour) || jour.photos_empilees) return;
      const [a, b] = jour.photos;
      if (typeof a !== "object" || typeof b !== "object") return;
      // Le couple, haché : le bit de parité d'une graine seule ne dit rien.
      const graine = graineDe(`${graines(a) ?? `${i}-0`}:${graines(b) ?? `${i}-1`}`);
      if (graine % 2 === 0) {
        // L'une descend de la moitié, l'autre monte d'autant : descendue de
        // tout l'écart, une photo au bas de la page passait sous les 6 mm de
        // la marge de sécurité.
        const moitie = DECALAGES_BANDE[(graine >>> 2) % DECALAGES_BANDE.length] / 2;
        const sens = (graine >>> 1) % 2 ? 1 : -1;
        a.decalage = sens * moitie;
        b.decalage = -sens * moitie;
      }
      // Le glissement se calcule sur deux photos de même hauteur : pas à côté
      // d'une photo de groupe, imprimée entière.
      if (a.entiere || b.entiere || (graine >>> 5) % 3 !== 0) return;
      const sans = [visages(a), visages(b)].map((n) => n === 0);
      if (!sans[0] && !sans[1]) return;
      const dessous = sans[0] && sans[1] ? (graine >>> 7) % 2 : sans[0] ? 0 : 1;
      const glisse = glissementDeBande(a.angle, b.angle, jour.band_scale);
      if (!glisse) return;
      jour.bande_chevauche = glisse;
      (dessous === 0 ? b : a).devant = true;
    });
    return jours;
  }

  /**
   * De combien la seconde photo d'une bande glisse vers la première pour que
   * celle de dessous soit couverte de `RECOUVREMENT_BANDE`, en points. Les
   * bords intérieurs s'écartent en montant : le recouvrement est un
   * triangle, de profondeur `p` au bas des photos et d'aire p² / (2 Σ tan) ;
   * l'éventail rapproche déjà les deux coins du bas. 0 sans éventail.
   */
  function glissementDeBande(angleA, angleB, echelle = 1) {
    const rad = (angle) => (Math.abs(Number(angle) || 0) * Math.PI) / 180;
    const [ta, tb] = [rad(angleA), rad(angleB)];
    const tan = Math.tan(ta) + Math.tan(tb);
    if (tan <= 0) return 0;
    const h = HAUTEUR_BANDE * (Number(echelle) || 1) - HAUT_BANDE;
    const w = (LARGEUR_COLONNE - ECART_BANDE) / 2;
    const p = Math.sqrt(2 * RECOUVREMENT_BANDE * w * h * tan);
    const rapproche = (h / 2) * (Math.sin(ta) + Math.sin(tb)) - (w / 2) * (2 - Math.cos(ta) - Math.cos(tb));
    return Math.max(0, Math.round(p - rapproche + ECART_BANDE));
  }

  /* ------------------------------------------------------------ le carnet --- */

  const drapeaux = (actif) => ({
    layout_chapter_map: actif === "layout_chapter_map",
    layout_story_full: actif === "layout_story_full",
    layout_photo_wall_intro: actif === "layout_photo_wall_intro",
    layout_story_opener: actif === "layout_story_opener",
    layout_story_facts: actif === "layout_story_facts",
    layout_hero_top: actif === "layout_hero_top",
    layout_split_left: actif === "layout_split_left",
    layout_collage: actif === "layout_collage",
    layout_trio_portrait: actif === "layout_trio_portrait",
    layout_trio_landscape: actif === "layout_trio_landscape",
    layout_recit_photo: actif === "layout_recit_photo",
    layout_recit_deux_photos: actif === "layout_recit_deux_photos",
    layout_photos_en_tete: actif === "layout_photos_en_tete",
    layout_recit_encart_milieu: actif === "layout_recit_encart_milieu",
    layout_photo_page: actif === "layout_photo_page",
  });

  /* ------------------------------------------------------ la bande ajustée --- */

  /** La colonne de récit, en points : 349,2 pt (LAYOUT_KB § « Format »). */
  const LARGEUR_COLONNE = 349;
  /** L'écart entre deux photos d'une bande (`.mb-gallery`, `gap`). */
  const ECART_BANDE = 14;
  /** Ce que l'inclinaison des photos d'une bande prend sur la largeur. */
  const JEU_BANDE = 10;
  /** Le haut de la bande, au-dessus des photos (`.mb-gallery`, `padding-top`). */
  const HAUT_BANDE = 22;
  /** La bande la plus haute, padding compris. */
  const BANDE_MAX = 322;

  /** Les gabarits dont la bande de photos s'ajuste (`.mb-gallery--ajustee`). */
  const BANDES_AJUSTABLES = ["layout_split_left", "layout_collage", "layout_chapter_map"];

  /**
   * La bande de photos ajustée (Hugo, 15/10/2026, « PDF 9 ») : chaque photo y
   * prend une largeur à la mesure de son format (`poids`), et la bande grandit
   * dans la place que le récit laisse, jusqu'à la hauteur où ses photos se
   * rogneraient de plus d'un quart (`bandeMax`). Une photo en largeur n'est
   * plus réduite à un timbre-poste au milieu de deux portraits, et la bande
   * suit le récit au lieu de s'en éloigner.
   *
   * À hauteur `h`, la photo de format `f` et de poids `f` a pour emplacement
   * `f × u / h`, où `u` est la largeur utile divisée par la somme des poids :
   * toutes les photos se rognent dans la même proportion, `1 − h / u` ou
   * `1 − u / h`. `null` quand la bande ne s'y prête pas — des photos trop
   * larges pour une seule rangée : la bande garde alors ses emplacements fixes.
   *
   * **Une photo de groupe s'y imprime entière** (`entiere`, Paul, 19/12/2026) :
   * à la largeur que lui donne son poids, sa hauteur est `u`, et on ne la rogne
   * pas au-delà — la bande, elle, ne dépasse `u` que de 15 %, pour que ses
   * voisines ne la dominent pas. Avant, une seule photo de groupe rendait
   * toute la bande à ses cases égales : au jour 2 du carnet de Gaëlle, la
   * photo des quatre voyageurs faisait 107 × 76 pt à côté d'un verre de
   * 107 × 184.
   */
  function bandeAjustee(photos, hauteurMax = BANDE_MAX - HAUT_BANDE) {
    if (photos.some((p) => p.groupe && !p.format)) return null;
    const groupe = photos.some((p) => p.groupe);
    const L = LARGEUR_COLONNE - ECART_BANDE * (photos.length - 1) - JEU_BANDE;
    const { cadres } = rangeeSurMesure(photos, L, hauteurMax);
    const u = L / cadres.reduce((x, y) => x + y, 0);
    // À 160 pt de bande, la plus basse que tolère le gabarit (138 pt de
    // photo), elles se rogneraient de plus de 30 % : un portrait, une photo en
    // largeur et un portrait (u ≈ 104) passent encore.
    if (u < 96) return null;
    const poids = cadres.map((c) => Math.round(c * 100) / 100);
    // Une photo entière a sa largeur à elle ; les autres se partagent le reste.
    // Des `flex-grow` dont la somme est sous 1 n'en prendraient qu'une partie.
    const reste = poids.reduce((x, p, i) => x + (photos[i].groupe ? 0 : p), 0);
    if (groupe && reste > 0 && reste < 1) poids.forEach((p, i) => (poids[i] = photos[i].groupe ? p : Math.round((p / reste) * 100) / 100));
    return {
      poids,
      bandeMax: Math.round(Math.min(BANDE_MAX, u * grandit(photos, cadres) + HAUT_BANDE)),
      entieres: photos.map((p) => (p.groupe ? { format: Math.round(p.format * 1000) / 1000, hauteur: Math.round(Math.min(u, BANDE_MAX - HAUT_BANDE)) } : null)),
    };
  }

  /**
   * Le récit d'une page coupée par une bande (`layout_recit_encart_milieu`),
   * en deux morceaux de longueur voisine : entre deux paragraphes, ou, d'un
   * seul paragraphe, sur la fin de phrase la plus proche du milieu.
   */
  function couperEnDeux(texte) {
    if (texte.length >= 2) {
      let meilleur = 1;
      for (let k = 1; k < texte.length; k += 1) {
        const ecart = Math.abs(signes(texte.slice(0, k)) - signes(texte.slice(k)));
        if (ecart < Math.abs(signes(texte.slice(0, meilleur)) - signes(texte.slice(meilleur)))) meilleur = k;
      }
      return [texte.slice(0, meilleur), texte.slice(meilleur)];
    }
    const [seul] = texte;
    const coupe = seul ? couperPres(seul, Math.round(seul.length / 2), seul.length - 40) : null;
    return coupe ? [[coupe[0]], [coupe[1]]] : [texte, []];
  }

  /**
   * Les pages d'étape du carnet, prêtes pour `days[]`.
   *
   * `etapes` : `{ titre, lieu, dateLongue, numero, lieuComplet, recit,
   * photos: [{ id, src, format, groupe }], analyse }` — `analyse` est la réponse
   * de l'analyse d'étape (`consigneAnalyseEtape`), ou `null`.
   * `options` : `{ contours, dessinerCarte, pagesAvant, funFacts, quiz, journal }` —
   * `funFacts` est le réglage « Insérer des Fun facts » du carnet : coupé,
   * aucun encart ; `quiz`, « Quiz intégrés à l'histoire » : coupé, aucun quiz
   * (`placerQuiz`). Une étape apporte son quiz rédigé (`quiz`) ou l'analyse
   * en propose un (`analyse.quiz`).
   *
   * **Le ratio photo / texte** (Hugo, 13/10/2026 : le composeur compose, le
   * ratio dit combien de photos) : `ratio` est le palier du carnet (0, 25, 50,
   * 75 ou 100) et `budgetPhotos(etape, index)` le nombre de photos que le
   * module de ratio (`ratio-photos.js` / `photoRatio.ts`, `photosRequired`)
   * demande pour l'étape. Au-delà, les photos de trop s'écartent dans l'ordre
   * habituel (`trierPourEcarter`). Le palier règle aussi la composition :
   *
   * - **0 %** : aucune photo, le récit prend la feuille (`layout_story_full`) ;
   * - **25 %** : une photo par page de récit au plus ;
   * - **100 %** : aucun récit imprimé — une planche d'ouverture avec le
   *   bandeau et le fun fact (`layout_photo_wall_intro`), puis des planches.
   *
   * **Le nombre de pages cible** : `pagesCible` (absent : aucun recalage) et
   * `pagesFixes`, les pages du carnet hors des étapes — colophon,
   * introduction, page libre avant la première étape, pages libres de fin.
   * Le carnet entier tient alors dans la cible à ± 5 pages, par ses seules
   * planches (`recalerSurLaCible`).
   *
   * L'app compose avec le même code (`backend/src/services/bookComposer.ts`),
   * à partir de son propre payload : une étape peut alors apporter ses
   * `paragraphes` tels quels (au lieu d'un `recit` à découper) et sa `carte`
   * de chapitre (l'objet `map` du gabarit), sans analyse ni contours.
   */
  function composerJours(etapes, options = {}) {
    const {
      contours = null,
      dessinerCarte = null,
      pagesAvant = 1,
      funFacts = false,
      quiz = false,
      stickers = [],
      decorations = 2,
      ratio = 50,
      budgetPhotos = null,
      pagesCible = null,
      pagesFixes = 0,
      // `intercalees` ou `apres` : toutes les photos du voyageur, dans l'ordre (`repartirToutesLesPhotos`).
      toutesPhotos = null,
      journal = () => {},
    } = options;
    const plans = [];
    const chapitresPasses = [];
    // Les lieux d'étape, dans l'ordre du voyage — la matière du trajet que
    // trace une carte de chapitre. `chapitresPasses` ne retient que les
    // étapes qui ouvrent un chapitre : s'en servir pour le trajet ferait
    // sauter les autres.
    const itineraireDuVoyage = [];
    const lieux = lieuxDuVoyage(etapes, contours);
    const principaux = lieuxDEtape(etapes, contours);
    // Les terres, une fois pour tout le carnet, et les routes déjà cherchées :
    // la même jambe revient sur chaque carte de chapitre qui la porte.
    const terres = Object.values(contours || {}).flatMap((p) => p?.rings || []);
    const routesEnMer = new Map();
    // Le moyen de transport qui a mené à chaque séjour, lu sur tout le voyage
    // (`Voyage.lieuxDeSejour`) : un trajet local n'y explique pas une jambe,
    // et une croisière garde le bateau pour les traversées qu'elle tait. La
    // quatrième de couverture lit la même liste.
    const listeDesSejours = Voyage.lieuxDeSejour(etapes);
    const sejours = new Map(listeDesSejours.map((l) => [l.etape, l]));
    // Les points de passage d'une jambe en bateau : `null` quand la mer ne la
    // relie pas, une liste vide quand la ligne droite passe déjà au large.
    const viaDe = (de, vers) => {
      if (!de || vers.mode !== "bateau" || !terres.length) return null;
      const cle = `${de.lon},${de.lat}>${vers.lon},${vers.lat}`;
      if (!routesEnMer.has(cle)) routesEnMer.set(cle, passagesEnMer(de, vers, terres));
      return routesEnMer.get(cle);
    };
    // La croisière entière, une fois pour tout le carnet : ses escales dans
    // l'ordre, chacune avec la route en mer qui y mène, et le cadre qui les
    // contient toutes, détours compris.
    const croisiere = Voyage.estUneCroisiere(listeDesSejours)
      ? (() => {
          const escales = listeDesSejours.map((l, i) => {
            const via = i ? viaDe(listeDesSejours[i - 1], l) : null;
            // Une traversée déduite que la mer ne relie pas n'en est pas une.
            const mode = i && l.deduit && terres.length && !via ? null : i ? l.mode : null;
            return { nom: l.nom, lat: l.lat, lon: l.lon, etape: l.etape, mode, via };
          });
          return {
            escales,
            cadre: cadreDuChemin([...escales, ...escales.flatMap((e) => (e.via || []).map(([lon, lat]) => ({ lon, lat })))]),
            // L'escale d'une étape : la sienne, ou la dernière avant elle.
            rangDe: (index) => escales.reduce((k, e, i) => (e.etape <= index ? i : k), 0),
          };
        })()
      : null;
    let lieuPrecedent = null;
    // Séjour en un seul lieu : pays dont la carte du pays est déjà passée,
    // lieux déjà nommés, et le parcours en ville, dans l'ordre.
    const sejoursOuverts = new Set();
    const villeDuSejour = new Map();
    const titreDuSejour = new Map();
    const dejaPasses = new Set();
    const parcoursEnVille = [];
    // Le dernier scénario (A ou B) choisi dans chaque situation, pour alterner.
    const memoire = new Map();
    // Ce qui a déjà sa photo en pleine page — un chapitre, ou une étape selon
    // le palier (`quotaPleinePage`).
    let numeroChapitre = 0;
    const pleinesPages = new Set();
    const { cle: clePleinePage, illimite: pleinesPagesIllimitees } = quotaPleinePage(ratio);
    // Les planches de cinq photos alternent entre les rangées et les deux
    // colonnes décalées (maquette du 13/10/2026), en commençant par les
    // colonnes.
    let planchesDeCinq = 0;
    // Les photos que les six pages d'une étape ont fait écarter : le recalage
    // sur la cible peut les reprendre, elles sont dans le budget du ratio.
    const ecarteesParEtape = [];

    etapes.forEach((etape, index) => {
      const analysePhotos = new Map((etape.analyse?.photos || []).map((ph) => [String(ph.id), ph]));
      const toutesLesPhotos = etape.photos.map((photo) => {
        const lu = analysePhotos.get(String(photo.id)) || {};
        return {
          ...photo,
          paragraphe: Number.isInteger(lu.paragraphe) ? lu.paragraphe : null,
          scene: lu.scene || "",
          // L'étiquette que le voyageur a écrite sous la photo l'emporte sur
          // celle de l'IA.
          legende: String(photo.etiquette || "").trim().slice(0, MAX_SIGNES_ETIQUETTE) || etiquetteDe(lu),
          etiquetteVoyageur: Boolean(String(photo.etiquette || "").trim()),
          // La note « couverture » de l'analyse : ce que vaut la photo.
          note: typeof lu.couverture === "number" && Number.isFinite(lu.couverture) ? lu.couverture : null,
          // Trois visages ou plus : une photo de groupe, qui ne se rogne pas.
          groupe: Boolean(photo.groupe) || Number(lu.personnes) >= 3,
          // Le nombre de visages, quand l'analyse l'a dit : une photo sans
          // visage peut passer sous une autre (`desalignerBandes`).
          personnes: typeof lu.personnes === "number" && Number.isFinite(lu.personnes) ? lu.personnes : null,
        };
      });

      // Le palier du carnet : à 0 %, aucune photo ; sinon, autant que le
      // module de ratio en demande pour cette étape, les moins bonnes écartées.
      let photos = ratio === 0 ? [] : toutesLesPhotos;
      // Les photos envoyées au-delà de ce que le ratio demande : elles ne
      // sont plus écartées, elles vont sur des pages de photos en fin d'étape
      // (`ajouterSurplus`, Hugo, 18/10/2026).
      let surplus = [];
      const budget = budgetPhotos && !toutesPhotos ? budgetPhotos(etape, index) : null;
      if (toutesPhotos) photos = dansLOrdre(photos);
      if (Number.isFinite(budget) && photos.length > budget) {
        const enTrop = new Set(trierPourEcarter(photos).slice(0, photos.length - Math.max(0, budget)));
        surplus = photos.filter((p) => enTrop.has(p));
        photos = photos.filter((p) => !enTrop.has(p));
        journal(`ratio ${ratio} % — étape ${index + 1} : ${photos.length} photo(s) dans le ratio sur ${toutesLesPhotos.length}.`);
      }

      const paragraphes = Array.isArray(etape.paragraphes)
        ? etape.paragraphes.map((p) => String(p).trim()).filter(Boolean)
        : enParagraphes(etape.recit);
      // Sans récit, une ou deux photos tiennent sur la page à bandeau ; à partir
      // de trois, l'étape n'est faite que de pages de photos.
      // À 100 %, aucun récit n'est imprimé : l'étape n'est faite que de
      // planches, la première portant le bandeau (`layout_photo_wall_intro`).
      const sansRecit = ratio === 100 && photos.length > 0;
      let pages =
        paragraphes.length && !sansRecit ? pagesDeRecit(paragraphes) : photos.length < MIN_PAGE_PHOTOS && !sansRecit ? [[]] : [];

      // Chapitre : la première étape, puis chaque arrivée dans un nouveau lieu.
      // Pour un séjour en un seul lieu, chaque étape qui emmène le voyageur
      // ailleurs dans la ville : sa carte trace ses déplacements.
      const situeBrut = lieuSitue(etape.analyse, contours);
      const sejourIci = situeBrut && sejours.get(index);
      const arrivee = sejourIci && normaliser(sejourIci.nom) === normaliser(situeBrut.nom) ? sejourIci : null;
      const situe = situeBrut && {
        ...situeBrut,
        mode: arrivee ? arrivee.mode : modeArrivee(etape.analyse, situeBrut.nom),
        ...(arrivee?.deduit ? { deduit: true } : {}),
      };
      if (situe) itineraireDuVoyage.push(situe);
      const cleLieu = normaliser(situe?.nom || etape.lieu);
      // Une croisière n'a pas de séjour en un seul lieu : même son port de
      // départ, où elle revient, se lit sur la carte de toute la croisière.
      const sejour = !croisiere && Boolean(situe && sejourUnique(lieux, situe.pays, principaux));
      let nouveauLieu = index === 0 || (cleLieu && cleLieu !== lieuPrecedent);
      if (cleLieu) lieuPrecedent = cleLieu;
      // Les lieux de l'étape pas encore passés, dans l'ordre du récit — sauf
      // la ville du séjour elle-même (le lieu principal de sa première étape),
      // que la carte du pays situe et qui n'est pas un déplacement.
      let nouveauxEnVille = [];
      if (sejour) {
        if (!villeDuSejour.has(situe.pays)) {
          villeDuSejour.set(situe.pays, cleLieu);
          titreDuSejour.set(situe.pays, situe.nom || etape.lieu);
        }
        const vus = new Set([villeDuSejour.get(situe.pays)]);
        nouveauxEnVille = [situe, ...(etape.analyse?.lieux || []).map((l) => lieuSitue({ lieu: l }, contours))]
          .filter((l) => l && l.pays === situe.pays)
          .map((l) => (l === situe ? l : { ...l, mode: modeArrivee(etape.analyse, l.nom) }))
          .filter((l) => {
            const cle = normaliser(l.nom);
            if (!cle || vus.has(cle) || dejaPasses.has(cle)) return false;
            vus.add(cle);
            return true;
          });
        nouveauLieu = !sejoursOuverts.has(situe.pays) || nouveauxEnVille.length > 0;
      }
      if (nouveauLieu) numeroChapitre += 1;
      // La carte que l'app apporte toute faite (`map`, choisie par l'Agent Mise
      // en page) ouvre le chapitre sans analyse ni contours.
      const carteImposee = etape.carte || null;
      let chapitre = carteImposee
        ? Boolean(pages.length && paragraphes.length)
        : Boolean(nouveauLieu && situe && dessinerCarte && pages.length && paragraphes.length);
      // La carte prend la place d'une colonne : le récit de l'ouverture doit y
      // tenir. Elle ne coûte plus de photo — ce qui n'a pas de place sur les
      // pages de récit va sur les pages de photos de fin d'étape.
      // La page à carte tient 500 signes, la page à bandeau 540 : le récit se
      // redécoupe pour l'ouverture plutôt que de perdre la carte (régression
      // du 12/10/2026 — presque aucune étape réelle n'avait plus sa carte).
      if (chapitre && signes(pages[0]) > CAPACITE_CHAPITRE.sansPhoto) pages = pagesDeRecit(paragraphes, CAPACITE_CHAPITRE.sansPhoto);
      if (chapitre && signes(pages[0]) > CAPACITE_CHAPITRE.sansPhoto) chapitre = false;

      // À 25 %, une photo par page de récit au plus : le récit tient la page.
      const maxParPage = ratio <= 25 ? Math.min(1, photosParPageDeRecit(photos)) : photosParPageDeRecit(photos);
      // La structure de l'étape : récit d'un seul tenant, photos en fin
      // d'étape, nombre de pages pair (`structurerEtape`).
      let structure;
      if (paragraphes.length && pages.length && toutesPhotos) {
        // Le récit se découpe avec les photos que ses pages peuvent porter (les premières, dans
        // l'ordre), puis toutes les photos se répartissent sur ses pages et leurs albums.
        const pourLeRecit = photos.slice(0, Math.max(1, pages.length) * Math.max(1, maxParPage));
        structure = structurerEtape({ paragraphes, pagesNaturelles: pages, photos: pourLeRecit, maxParPage, chapitre, memoire });
        structure = repartirToutesLesPhotos(structure, photos, paragraphes, toutesPhotos);
      } else if (paragraphes.length && pages.length) {
        structure = structurerEtape({ paragraphes, pagesNaturelles: pages, photos, maxParPage, chapitre, memoire });
      } else if (pages.length) {
        structure = { pages, recit: [photos], fin: [], tailles: [], chapitreDeux: false, total: 1 };
      } else {
        // Que des photos : la première planche porte le bandeau, et quatre
        // photos au plus (`layout_photo_wall_intro`).
        // Le moins de planches possible, sans viser un nombre pair : une
        // planche de plus n'aurait fait que disperser l'album (Paul, 21/12/2026).
        let q = Math.ceil(photos.length / MAX_PAGE_PHOTOS);
        while (partsEgales(photos.length, q)[0] > MAX_PHOTOS_OUVERTURE) q += 1;
        structure = { pages: [], recit: [], fin: photos, tailles: partsEgales(photos.length, q), chapitreDeux: false, total: q };
      }
      const ajoutees = toutesPhotos ? 0 : ajouterSurplus(structure, surplus);
      if (ajoutees > 0) {
        journal(`étape ${index + 1} : ${surplus.length} photo(s) au-delà du ratio, sur ${ajoutees} page(s) de photos de plus.`);
      }
      ecarteesParEtape[index] = structure.ecartees || [];
      if (structure.ecartees?.length) {
        journal(
          `photo(s) écartée(s) — étape ${index + 1} : ${structure.ecartees.length} photo(s) de trop pour six pages ` +
            "(les floues ou sombres d'abord, puis les doublons d'une scène, puis les moins bien notées).",
        );
      }
      if (structure.total % 2 && !photos.length) {
        journal(`étape ${index + 1} : ${structure.total} page(s), un nombre impair — l'étape n'a pas de quoi en remplir une de plus.`);
      }

      let carte = "";
      if (chapitre && carteImposee) {
        carte = carteImposee;
      } else if (chapitre) {
        let requete;
        if (sejour && !sejoursOuverts.has(situe.pays)) {
          // Première carte d'un séjour en un seul lieu : le pays entier, la
          // ville située dedans.
          requete = {
            regions: [situe.pays],
            cadre: cadreDuPays(situe.pays, contours, situe),
            points: [{ label: situe.nom || etape.lieu, lat: situe.lat, lon: situe.lon }],
          };
        } else if (sejour) {
          // Les suivantes : la ville, les lieux de l'étape nommés, ceux des
          // étapes précédentes en petits points, et le trajet qui les relie.
          const montres = nouveauxEnVille.slice(0, MAX_NOUVEAUX_VILLE);
          const passes = parcoursEnVille.slice(-(MAX_POINTS_CARTE - montres.length));
          requete = {
            regions: [situe.pays],
            cadre: cadreDuVoyage(lieux, situe.pays, contours, CADRE_MIN_VILLE),
            points: [
              ...passes.map((c) => ({ label: c.nom, lat: c.lat, lon: c.lon, secondaire: true, mode: c.mode })),
              ...montres.map((c) => ({ label: c.nom, lat: c.lat, lon: c.lon, mode: c.mode })),
            ],
            ville: true,
            titre: titreDuSejour.get(situe.pays) || "",
          };
        } else if (croisiere) {
          // **Une croisière, une seule carte** (Hugo, 10/12/2026 — retour de
          // Gaëlle : « s'agissant d'une croisière elle pourrait être super
          // claire et simple, avec des courbes allant de ville en ville, de
          // manière cohérente tout au long du voyage »). Chaque chapitre
          // montre toute la croisière dans le même cadre : le chemin déjà fait,
          // l'escale du chapitre, et le reste en retrait. Le cadre ne saute
          // plus de 4° à 25° d'une page à l'autre.
          const courant = croisiere.rangDe(index);
          requete = {
            regions: [situe.pays],
            cadre: croisiere.cadre,
            courbes: true,
            points: croisiere.escales.map((c, i) => ({
              label: i === courant ? situe.nom || etape.lieu : c.nom,
              lat: c.lat,
              lon: c.lon,
              mode: c.mode,
              etat: i < courant ? "passe" : i === courant ? "courant" : "avenir",
              ...(i === courant ? {} : { secondaire: true }),
              ...(c.via?.length ? { via: c.via } : {}),
            })),
          };
        } else {
          // **Le trajet réel, pays confondus** (Hugo, 08/12/2026). La carte ne
          // retenait que les étapes précédentes du même pays et les reliait
          // entre elles : sur la V3, Barcelone était reliée à Cadix en droite
          // ligne à travers l'Espagne, alors que le bateau était passé par
          // Gibraltar et Lisbonne. Tant que la carte raisonne par pays, elle
          // invente des jambes. Elle suit donc l'itinéraire, et se cadre sur
          // lui — c'est pour ça que les voisins gardent un trait (voir
          // `renderCarteCadree`).
          const passes = itineraireDuVoyage
            .slice(0, -1)
            .filter((c) => normaliser(c.nom) !== cleLieu)
            .slice(-(MAX_ETAPES_TRAJET - 1));
          // Chaque jambe en mer reçoit ses points de passage : le trait
          // contourne les terres au lieu de les traverser.
          const chemin = [...passes, situe];
          const viaParRang = chemin.map((c, i) => viaDe(chemin[i - 1], c));
          requete = {
            regions: [situe.pays],
            // Les lieux que l'étape nomme entrent dans le cadre, sinon une
            // escale isolée se cadre sur son seul point.
            cadre: cadreDuChemin([
              ...passes,
              situe,
              // Le détour en mer décide du cadre : sans lui, la route autour
              // de l'Ibérie sortirait de la carte.
              ...viaParRang.flatMap((v) => (v || []).map(([lon, lat]) => ({ lon, lat }))),
              ...(etape.analyse?.lieux || []).map((l) => lieuSitue({ lieu: l }, contours)).filter(Boolean),
            ]),
            points: chemin.map((c, i) => ({
              label: i === chemin.length - 1 ? situe.nom || etape.lieu : c.nom,
              lat: c.lat,
              lon: c.lon,
              // Une traversée déduite que la mer ne relie pas n'en est pas
              // une : son trait redevient celui d'un trajet qu'on ne connaît pas.
              mode: i && c.deduit && terres.length && !viaParRang[i] ? null : c.mode,
              ...(i < chemin.length - 1 ? { secondaire: true } : {}),
              ...(viaParRang[i]?.length ? { via: viaParRang[i] } : {}),
            })),
          };
        }
        try {
          carte = dessinerCarte(requete);
        } catch (erreur) {
          journal(`étape ${index + 1} : carte impossible (${erreur.message}), page ordinaire.`);
          chapitre = false;
        }
        if (chapitre) {
          chapitresPasses.push(situe);
          if (sejour) sejoursOuverts.add(situe.pays);
        }
      }

      // Le parcours en ville avance à chaque étape, carte ou pas : une étape
      // sans carte (faute de place) a quand même eu lieu, et la carte suivante
      // en montre les lieux en petits points sur le trajet.
      if (sejour) {
        for (const l of nouveauxEnVille) {
          parcoursEnVille.push(l);
          dejaPasses.add(normaliser(l.nom));
        }
      }

      const pagesEtape = structure.pages;
      const paragraphesDeLaPage = pagesEtape.map(() => []);
      const pageDuParagraphe = pageDeChaqueParagraphe(paragraphes, pagesEtape);
      pageDuParagraphe.forEach((p, i) => paragraphesDeLaPage[p]?.push(i));

      // Une photo exceptionnelle de l'album en sort pour sa pleine page, quand
      // le palier en ouvre une ici (`detacherPleinePage`).
      const clePleine = clePleinePage(numeroChapitre, index);
      if (!toutesPhotos && clePleine !== null && (pleinesPagesIllimitees || !pleinesPages.has(clePleine))) {
        detacherPleinePage(structure, pagesEtape.length);
      }

      // Les pages de photos n'ont pas de légende (Hugo, 12/10/2026). Une
      // photo exceptionnelle, seule sur sa page, s'imprime en pleine page —
      // une fois par chapitre au plus.
      const planche = (liste) => {
        const plan = { genre: "planche", etape: index, photos: liste };
        const cle = clePleinePage(numeroChapitre, index);
        if (
          liste.length === 1
          && cle !== null
          && (pleinesPagesIllimitees || !pleinesPages.has(cle))
          && pleinePageAdmise(liste[0])
        ) {
          plan.pleinePage = true;
          pleinesPages.add(cle);
        }
        if (liste.length === 5 && planchesDeCinq++ % 2 === 0) plan.colonnes = true;
        return plan;
      };

      // Sous la taille S, l'étape doit tenir sa page par l'image (`layoutDeRecit`).
      const recitCourt = pagesEtape.reduce((n, t) => n + signes(t), 0) < MIN_SIGNES_PAGE;
      pagesEtape.forEach((texte, p) => {
        const plan = {
          genre: "recit",
          etape: index,
          rang: p,
          sorte: p === 0 ? "bandeau" : "suite",
          texte,
          photos: structure.recit[p],
          paragraphes: paragraphesDeLaPage[p],
          capPhotos: p === 0 && chapitre ? (structure.chapitreDeux ? 2 : 1) : maxParPage,
          ouvreLeCarnet: index === 0 && p === 0,
          bandeau: p === 0 ? etape : null,
          carte: p === 0 && chapitre ? carte : "",
          ...(structure.serre ? { taille: "serre" } : {}),
          ...(recitCourt ? { recitCourt: true } : {}),
        };
        plan.layout = plan.carte
          ? "layout_chapter_map"
          : ratio === 0
            ? "layout_story_full"
            : layoutDeRecit(plan.photos, texte, plan.sorte, plan.ouvreLeCarnet, recitCourt);
        plans.push(plan);
        // Les albums du passage, avant la page de récit suivante (toutes les photos, intercalées).
        for (const album of structure.intercalees?.[p] || []) plans.push(planche(album));
      });
      // Les pages de photos seules, toujours après le récit. Sans récit, la
      // première ouvre l'étape : bandeau et fun fact.
      let debut = 0;
      for (const taille of structure.tailles) {
        const plan = planche(structure.fin.slice(debut, debut + taille));
        if (!pagesEtape.length && debut === 0) {
          plan.ouverture = true;
          plan.bandeau = etape;
          delete plan.pleinePage;
          delete plan.colonnes;
        }
        plans.push(plan);
        debut += taille;
      }
    });

    // Le nombre de pages cible, avant tout ce qui se pose sur les pages
    // composées : doubles pages, quiz, encarts et décors suivent les planches.
    if (Number.isFinite(pagesCible) && pagesCible > 0 && !toutesPhotos) {
      recalerSurLaCible(plans, { pagesCible, pagesFixes, ratio, ecarteesParEtape, journal });
    }

    const restants = varierDoublesPages(plans, pagesAvant);
    if (restants) journal(`${restants} double(s) page(s) gardent la même composition faute d'alternative.`);

    // Les quiz, puis les encarts : ils se posent sur des pages déjà composées,
    // sans déplacer ni photo ni ligne de récit. Le quiz d'abord, parce qu'il
    // ne tient que sur une page sans rien en bas, quand l'encart en a d'autres.
    if (quiz) journal(`${placerQuiz(plans, etapes, journal)} quiz dans le carnet.`);
    if (funFacts) journal(`${placerEncarts(plans, etapes, journal)} encart(s) « fun fact » dans le carnet.`);

    // Le corps ample, une fois les photos et les encarts à leur place : ce sont
    // eux qui remplissent une page avant le texte.
    corpsAmple(plans);

    // Les décors : une étiquette de titre et un tracé pointillé par double
    // page, les stickers du réglage par étape.
    decorerDoublesPages(plans, pagesAvant, etapes, { stickers, decorations });
    if (stickers.length) {
      const poses = plans.flatMap((plan) => (plan.stickers || []).map((s) => s.famille));
      journal(`stickers : ${poses.length ? `${poses.length} — ${poses.join(", ")}` : "aucun, aucun mot du récit ne les appelle"}.`);
    }

    // Le trio met son récit à gauche, puis à droite, tour à tour (maquettes du
    // 15/10/2026).
    let trios = 0;
    const jours = plans.map((plan, rangPage) => {
      const decors = {
        trace: plan.trace || "aucun",
        ...(plan.stickers?.length ? { stickers: plan.stickers.map(({ famille, ...s }) => s) } : {}),
      };
      if (plan.genre === "planche" && plan.ouverture) {
        const e = plan.bandeau;
        const rangs = plan.photos.length >= 3 && plan.photos.every((p) => p.format) ? plancheSurMesure(plan.photos, PLANCHE.largeur, PLANCHE.hauteurIntro) : null;
        return {
          title: typographie(e.titre),
          date: e.dateLongue,
          city: e.lieu || "",
          country: e.destination || "",
          day_intro: { day_number: e.numero, location: e.lieuComplet, date: e.dateLongue },
          body_html: "",
          ...drapeaux("layout_photo_wall_intro"),
          ...(rangs ? { rangees: rangs.rangees } : {}),
          photos: habillerPhotos(plan, rangs ? photosEnRangees(plan.photos, rangs) : placerPhotos("layout_photo_page", plan.photos), rangPage),
          fun_facts: plan.encart ? [typographie(plan.encart.texte)] : [],
          // Plus de mention « rédigé par IA » sous un fun fact (Hugo, 15/10/2026).
          ...(plan.encart ? { fun_facts_title: plan.encart.titre } : {}),
          sticker_groups: [],
          ...decors,
        };
      }
      if (plan.genre === "planche") {
        // Une photo seule en largeur : l'emplacement de la page d'album se couche.
        const paysage = !plan.pleinePage && !plan.caseEncart && plan.photos.length === 1 && plan.photos[0].format > 1;
        // Trois photos et plus : en rangées à leurs formats. Cinq sans groupe
        // gardent les deux colonnes décalées quand elles y tiennent.
        const colonnes = plan.colonnes && photosAdmises("planche_colonnes", plan.photos);
        const rangs = !colonnes && plan.photos.length >= 3 && plan.photos.every((p) => p.format) ? plancheSurMesure(plan.photos, PLANCHE.largeur, PLANCHE.hauteur) : null;
        const gabarit = plan.pleinePage
          ? "pleine_page"
          : paysage
            ? "album_paysage"
            : colonnes
              ? "planche_colonnes"
              : "layout_photo_page";
        return {
          title: "",
          body_html: "",
          ...drapeaux("layout_photo_page"),
          ...(plan.pleinePage ? { pleine_page: true } : {}),
          ...(paysage ? { album_paysage: true } : {}),
          ...(colonnes ? { planche_colonnes: true } : {}),
          ...(rangs ? { rangees: rangs.rangees } : {}),
          photos: habillerPhotos(plan, rangs ? photosEnRangees(plan.photos, rangs) : photosRendues(plan, gabarit), rangPage),
          // Le fun fact d'une page de photos prend l'emplacement d'une photo
          // (Hugo, 14/10/2026) : `case_fun_fact` en dit le rang.
          ...(plan.caseEncart ? { case_fun_fact: plan.caseEncart.c } : {}),
          fun_facts: plan.encart ? [typographie(plan.encart.texte)] : [],
          ...(plan.encart ? { fun_facts_title: plan.encart.titre } : {}),
          sticker_groups: [],
          ...decors,
        };
      }
      // Une bande de photos ajustée au format de chacune (`bandeAjustee`).
      const ajustee = BANDES_AJUSTABLES.includes(plan.layout) && casesDe(plan) >= 2 ? bandeAjustee(plan.photos, hauteurDeBande(plan.texte, plan.sorte, plan.layout === "layout_chapter_map")) : null;
      // Deux photos que la rangée laisserait basses : l'une sous l'autre.
      const pile = ajustee && ["layout_split_left", "layout_collage"].includes(plan.layout) && !plan.encart ? pileDePhotos(plan.texte, plan.photos, plan.sorte, plan.taille, ajustee.bandeMax - HAUT_BANDE) : null;
      const bande = pile ? null : ajustee;
      const photos = pile
        ? plan.photos.map((p, i) => ({ url: p.src, cadre: pile.cadres[i], ...(p.format < pile.cadres[i].l / pile.cadres[i].h ? { focus: "50% 30%" } : {}) }))
        : bande
        ? plan.photos.map((p) => {
            const entiere = bande.entieres[plan.photos.indexOf(p)];
            return { url: p.src, poids: bande.poids[plan.photos.indexOf(p)], ...(entiere ? { entiere } : {}) };
          })
        : photosRendues(plan, plan.layout);
      // Le récit coupé par la bande du milieu, en deux morceaux.
      const [avant, apres] = plan.layout === "layout_recit_encart_milieu" ? couperEnDeux(plan.texte) : [plan.texte, []];
      const trio = plan.layout === "layout_trio_portrait" || plan.layout === "layout_trio_landscape";
      const jour = {
        ...drapeaux(plan.layout),
        body_html: paragraphesEnHtml(avant),
        ...(apres.length ? { body_html_apres: paragraphesEnHtml(apres) } : {}),
        photos: habillerPhotos(plan, photos, rangPage),
        ...(bande ? { bande_max: bande.bandeMax } : {}),
        ...(pile ? { photos_empilees: true } : {}),
        ...(flottanteEmpilee(plan) ? { flottante_empilee: true } : {}),
        ...(trio ? { trio_cote: trios++ % 2 ? "droite" : "gauche" } : {}),
        ...(plan.layout === "layout_recit_photo" && plan.photos.length === 2 ? { contourne_cale: contourneADeux(plan.texte, plan.photos, plan)?.cale } : {}),
        ...(plan.layout === "layout_recit_photo" && plan.photos.length === 1 && contourneSeule(plan.texte, plan.photos[0], plan) ? { contourne_cale: contourneSeule(plan.texte, plan.photos[0], plan).cale } : {}),
        ...(plan.caseEncart ? { case_fun_fact: plan.caseEncart.c } : {}),
        fun_facts: plan.encart ? [typographie(plan.encart.texte)] : [],
        // Le titre du post-it varie d'un encart à l'autre ; plus de mention
        // « rédigé par IA » sous un fun fact (Hugo, 15/10/2026).
        ...(plan.encart ? { fun_facts_title: plan.encart.titre } : {}),
        // Le quiz est écrit par le modèle : la page le dit, en petit.
        ...(plan.quiz ? { quiz: quizTypographie(plan.quiz), ai_note: "Quiz rédigé par IA" } : {}),
        sticker_groups: [],
        ...decors,
        ...(plan.taille ? { taille_texte: plan.taille } : {}),
        ...(plan.carte ? (typeof plan.carte === "string" ? { map_svg: plan.carte } : { map: plan.carte }) : {}),
      };
      if (!plan.bandeau) return { title: "", ...jour };
      const e = plan.bandeau;
      return {
        title: typographie(e.titre),
        date: e.dateLongue,
        city: e.lieu || "",
        country: e.destination || "",
        day_intro: { day_number: e.numero, location: e.lieuComplet, date: e.dateLongue },
        ...jour,
      };
    });
    // L'inclinaison de chaque photo, une fois chaque page à sa place : elle
    // dépend du gabarit, du côté de la page et de la page d'en face. Puis le
    // jeu des bandes de deux photos, qui dépend de ces angles.
    const graines = (photo) => GRAINES.get(photo);
    inclinerPhotos(jours, pagesAvant, graines);
    return desalignerBandes(jours, graines, (photo) => (VISAGES.has(photo) ? VISAGES.get(photo) : null));
  }

  /* --------------------------------------------------------- l'intro --- */

  /*
   * La page d'intro, écrite à chaque carnet (Hugo, 10/12/2026 : « l'outil
   * devrait le faire systématiquement »). L'atelier n'en écrivait aucune ; le
   * gabarit, lui, sait la rendre depuis toujours (`intro_text`,
   * `intro_photos`). Le texte vient du modèle (`Partage.consigneIntro`) ; sa
   * longueur et ses photos se décident ici, sans modèle.
   *
   * Ce que la page tient, mesuré sur le gabarit rendu (texte manuscrit de
   * 11,5 pt, deux photos en tête) : **18 lignes** sous le titre, les lignes
   * blanches entre paragraphes comprises. Au-delà, la colonne pousse le titre
   * sur les photos. Une ligne porte 53 signes en moyenne ; on en compte 48
   * pour qu'une coupure de mot malheureuse ne fasse pas déborder.
   */
  const LIGNES_INTRO = 18;
  const SIGNES_PAR_LIGNE_INTRO = 48;
  /** La borne de `payloadValidator.ts` (`introTextCharsPerParagraph`), et le nombre de paragraphes de LAYOUT_KB. */
  const SIGNES_PAR_PARAGRAPHE_INTRO = 700;
  const MAX_PARAGRAPHES_INTRO = 3;

  /** Les lignes qu'une intro occupe sous son titre, blancs entre paragraphes compris. */
  function lignesIntro(paragraphes) {
    return paragraphes.reduce((n, p) => n + Math.max(1, Math.ceil(p.length / SIGNES_PAR_LIGNE_INTRO)), 0) + Math.max(0, paragraphes.length - 1);
  }

  /** Les phrases d'un texte, ponctuation et espace de fin comprises. */
  const phrasesDe = (texte) => texte.match(/[^.!?…]+(?:[.!?…]+["»”)]*|$)\s*/g) || [texte];

  /**
   * L'intro telle qu'elle tiendra sur sa page : espaces normalisés, trois
   * paragraphes au plus, 700 signes au plus chacun, 18 lignes au plus en tout.
   * Ce qui dépasse s'enlève **phrase par phrase**, dans le paragraphe le plus
   * long — jamais au milieu d'une phrase, sauf une phrase qui ne tiendrait pas
   * seule. Le modèle compte mal les signes : sans ce garde-fou, une intro de
   * 1 100 signes poussait son titre sur les photos.
   *
   * La dernière phrase du dernier paragraphe, l'envoi (`consigneIntro`), ne
   * s'enlève pas : dans ce paragraphe, c'est l'avant-dernière qui part.
   */
  function ajusterIntro(paragraphes) {
    let p = (Array.isArray(paragraphes) ? paragraphes : [])
      .map((t) => String(t ?? "").replace(/\s+/g, " ").trim())
      .filter(Boolean)
      .slice(0, MAX_PARAGRAPHES_INTRO);
    const raccourcir = (t, max, garderLaFin = false) => {
      const phrases = phrasesDe(t);
      if (phrases.length > 1) return (garderLaFin ? [...phrases.slice(0, -2), phrases.at(-1)] : phrases.slice(0, -1)).join("").trim();
      if (t.length <= max) return "";
      const coupe = t.slice(0, max - 1);
      return `${coupe.slice(0, Math.max(coupe.lastIndexOf(" "), 1)).trimEnd()}…`;
    };
    p = p.map((t, j) => {
      let u = t;
      while (u.length > SIGNES_PAR_PARAGRAPHE_INTRO) u = raccourcir(u, SIGNES_PAR_PARAGRAPHE_INTRO, j === p.length - 1);
      return u;
    }).filter(Boolean);
    while (p.length && lignesIntro(p) > LIGNES_INTRO) {
      const i = p.reduce((k, t, j) => (t.length > p[k].length ? j : k), 0);
      const court = raccourcir(
        p[i],
        SIGNES_PAR_LIGNE_INTRO * (LIGNES_INTRO - lignesIntro(p) + Math.ceil(p[i].length / SIGNES_PAR_LIGNE_INTRO)),
        i === p.length - 1,
      );
      if (court) p[i] = court;
      else p.splice(i, 1);
    }
    return p;
  }

  /** Une photo vaut l'intro à partir de cette note de couverture (`analyse.couverture`, de 0 à 10). */
  const NOTE_INTRO = 6;

  /**
   * Les photos de l'intro, et leur disposition. Deux dispositions, celles du
   * gabarit : une photo en largeur puis une en hauteur (`paysage-portrait`),
   * ou deux en hauteur côte à côte (`portraits`) — la page d'intro du carnet
   * de Maÿlis. Le meilleur des deux couples l'emporte, à la note de
   * couverture ; à égalité, le premier.
   *
   * - Une photo de chaque étape au plus : deux vues du même endroit ne disent
   *   pas le voyage.
   * - Une photo où l'on voit les voyageurs vaut un demi-point de plus, et la
   *   seconde un point de plus si elle ne ressemble pas à la première (des
   *   voyageurs d'un côté, un paysage de l'autre) — les deux regards de
   *   Maÿlis.
   * - `exclure` : la photo de la couverture, que le lecteur vient de voir.
   * - Faute de couple, une photo seule, dans la case qui lui va.
   *
   * `photos` : `[{ id, largeur, hauteur, etape, analyse: { couverture, personnes } }]`.
   * Renvoie `{ photos, disposition }` ; `photos` vide quand aucune n'atteint
   * la note.
   */
  function choisirPhotosIntro(photos, { exclure = [] } = {}) {
    const exclues = new Set(exclure.filter((x) => x != null).map(String));
    const sens = (p) => {
      const l = Number(p.largeur);
      const h = Number(p.hauteur);
      if (!(l > 0 && h > 0)) return null;
      return l >= h * 1.15 ? "paysage" : "portrait";
    };
    const avecGens = (p) => Number(p.analyse?.personnes) > 0;
    const note = (p) => Number(p.analyse?.couverture) + (avecGens(p) ? 0.5 : 0);
    const candidates = (photos || [])
      .map((p, rang) => ({ p, rang }))
      .filter(({ p }) => p && !exclues.has(String(p.id)) && Number(p.analyse?.couverture) >= NOTE_INTRO && sens(p))
      .sort((a, b) => note(b.p) - note(a.p) || a.rang - b.rang)
      .map(({ p }) => p);
    const ailleurs = (a, b) => a !== b && (a.etape == null || b.etape == null || a.etape !== b.etape);
    const second = (premiere, liste) =>
      liste
        .filter((p) => ailleurs(p, premiere))
        .map((p, rang) => ({ p, rang, n: note(p) + (avecGens(p) !== avecGens(premiere) ? 1 : 0) }))
        .sort((a, b) => b.n - a.n || a.rang - b.rang)[0]?.p || null;
    const paysages = candidates.filter((p) => sens(p) === "paysage");
    const portraits = candidates.filter((p) => sens(p) === "portrait");
    const couples = [];
    if (paysages[0]) {
      const q = second(paysages[0], portraits);
      if (q) couples.push({ photos: [paysages[0], q], disposition: "paysage-portrait" });
    }
    if (portraits[0]) {
      const q = second(portraits[0], portraits);
      // Les voyageurs à gauche, comme chez Maÿlis.
      if (q) couples.push({ photos: avecGens(q) && !avecGens(portraits[0]) ? [q, portraits[0]] : [portraits[0], q], disposition: "portraits" });
    }
    const total = (c) => c.photos.reduce((n, p) => n + note(p), 0);
    if (couples.length) return couples.reduce((a, b) => (total(b) > total(a) ? b : a));
    if (paysages[0]) return { photos: [paysages[0]], disposition: "paysage-portrait" };
    if (portraits[0]) return { photos: [portraits[0]], disposition: "portraits" };
    return { photos: [], disposition: null };
  }

  const api = {
    SIGNES_PAR_PARAGRAPHE,
    FORMATS_EMPLACEMENTS,
    LIGNES_INTRO,
    SIGNES_PAR_LIGNE_INTRO,
    lignesIntro,
    ajusterIntro,
    choisirPhotosIntro,
    MAX_ROGNAGE,
    enParagraphes,
    pagesDeRecit,
    repartirRecit,
    affecterPhotos,
    structurerEtape,
    placerPhotos,
    cadreSurMesure,
    contourneADeux,
    contourneMieux,
    contourneSeule,
    finDuRecit,
    rangeeSurMesure,
    plancheSurMesure,
    photosTropPetites,
    SURFACE_PAGE,
    TAILLE_MIN,
    RAPPORT_MAX,
    varierDoublesPages,
    placerEncarts,
    placerQuiz,
    decorerDoublesPages,
    stickersDe,
    famillesDeLaPage,
    cadreDuVoyage,
    cadreDuPays,
    cadresDesCartes,
    cadreDuChemin,
    routeMaritime,
    passagesEnMer,
    paysDesCartes,
    cadresDesVilles,
    sejourUnique,
    lieuxDuVoyage,
    composition,
    inclinerPhotos,
    desalignerBandes,
    glissementDeBande,
    DECALAGES_BANDE,
    RECOUVREMENT_BANDE,
    angleSticker,
    composerJours,
    recalerSurLaCible,
    TOLERANCE_PAGES_CIBLE,
    corpsAmple,
    paragraphesEnHtml,
    avecLaVoix,
    typographie,
    paragraphesDansLOrdre,
    repartirToutesLesPhotos,
    chiffresEnChiffres,
    motsDejaDits,
    encartDejaDit,
    rognage,
    layoutAvecEncart,
    bandeAjustee,
    couperEnDeux,
  };

  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else racine.MiseEnPage = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
