import { sansAttributions } from "./payloadValidator.js";

/**
 * **Le metteur en page a-t-il réécrit le texte du voyageur ?** (T319)
 *
 * Son prompt le lui interdit en toutes lettres — « reprends le récit **au mot
 * près** », « découper n'est pas réécrire », « une étape corrigée par le
 * voyageur est intouchable » — et jusqu'ici **aucun code ne le vérifiait**.
 * Tout le montage repose pourtant dessus.
 *
 * Ce qu'on perdrait sans le voir, dans l'ordre de gravité :
 *
 * 1. **Le texte que le voyageur a relu et corrigé au clavier**, réécrit à
 *    l'impression sans que personne ne s'en aperçoive. C'est du lot « ce qui
 *    ment au voyageur » : il a validé une chose, le livre en dit une autre.
 * 2. **Les prénoms de T317**, qui sont reposés en retrouvant le texte de
 *    chaque paragraphe dans les souvenirs (``voixDuParagraphe``). Une
 *    paraphrase les fait **disparaître en silence** : le sens de l'échec est
 *    le bon, on ne ment pas, mais rien ne le signale.
 *
 * ⚠️ **Ceci mesure, et ne corrige rien.** Le ticket demande de compter
 * d'abord, sur de vrais carnets : à zéro, un garde-fou suffira ; si ça arrive
 * vraiment, c'est le repli déterministe ou le prompt qu'il faut reprendre.
 * Décider avant de mesurer coûterait un rendu de plus à chaque composition.
 */

/** Un paragraphe du carnet qu'aucun souvenir ne contient. */
export interface ParagrapheIntrouvable {
  /** Son rang dans `days[]`, pour aller le lire. */
  jour: number;
  champ: "body_html" | "body_html_apres";
  /** Son rang dans ce champ. */
  rang: number;
  /** Le début du texte, de quoi le reconnaître sans remplir un journal. */
  debut: string;
  /** Combien de mots du début se retrouvent quand même, et où ça décroche. */
  motsRetrouves: number;
  mots: number;
}

export interface MesureDeFidelite {
  /** Combien de paragraphes de récit le carnet porte. */
  paragraphes: number;
  /** Retrouvés tels quels dans un seul souvenir. Le cas normal. */
  fideles: number;
  /**
   * Chaque **phrase** se retrouve, mais pas le paragraphe entier : le modèle a
   * réuni deux souvenirs. Il n'a rien réécrit, mais T317 ne saura plus nommer
   * ce paragraphe — c'est un avertissement, pas une faute.
   */
  recomposes: number;
  /** Ceux qu'aucun souvenir ne contient, phrase par phrase non plus. */
  introuvables: ParagrapheIntrouvable[];
}

/** Ce qu'on compare : le texte définitif de chaque étape. */
export interface SouvenirCompare {
  transcript: string | null;
}

const CHAMPS_DE_RECIT = ["body_html", "body_html_apres"] as const;
const PARAGRAPHE = /<p(?:\s[^>]*)?>([\s\S]*?)<\/p>/g;

/**
 * Les phrases d'un paragraphe. Point, point d'exclamation, d'interrogation ou
 * de suspension, suivis d'une espace.
 */
const FIN_DE_PHRASE = /(?<=[.!?…])\s+/;

/**
 * ⚠️ **Une phrase courte se retrouve partout.** « Oui. », « On repart. » ont
 * toutes les chances d'apparaître dans un autre souvenir que le leur, et les
 * compter comme retrouvées masquerait une paraphrase autour d'elles. On ne
 * fait donc confiance qu'aux phrases d'au moins quelques mots, et un
 * paragraphe qui n'en contient aucune est jugé sur son texte entier.
 */
const MOTS_MINIMUM_PAR_PHRASE = 4;

/**
 * **Comparer des textes sans se laisser arrêter par la typographie.**
 *
 * Ce qu'on cherche est une réécriture de **mots**. Une apostrophe droite
 * devenue courbe, une espace insécable, un tiret cadratin : ce sont des
 * variantes d'affichage, et les compter comme des écarts noierait la mesure
 * sous des faux positifs. En revanche, rien ici ne touche aux mots
 * eux-mêmes — un synonyme, un mot ajouté ou retiré se voit toujours.
 */
export function normaliser(texte: string): string {
  return texte
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;|&laquo;|&raquo;/g, '"')
    .replace(/&#(?:39|8217);|&rsquo;|&apos;/g, "'")
    .replace(/[‘’‛ʼ]/g, "'")
    .replace(/[“”«»]/g, '"')
    .replace(/[‐-―−]/g, "-")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function motsDe(texte: string): number {
  return texte.length === 0 ? 0 : texte.split(" ").length;
}

/**
 * Combien de mots du début de `texte` se retrouvent d'affilée dans l'un des
 * souvenirs. Sert à dire **où** un paragraphe décroche : « les douze premiers
 * mots y sont, pas le treizième » se lit, « introuvable » ne se lit pas.
 */
function prefixeRetrouve(texte: string, souvenirs: readonly string[]): number {
  const mots = texte.split(" ");
  let retenus = 0;
  // Par doublement puis dichotomie, pour ne pas relire tout le corpus à
  // chaque mot d'un long paragraphe.
  let bas = 0;
  let haut = mots.length;
  while (bas < haut) {
    const milieu = Math.ceil((bas + haut) / 2);
    const debut = mots.slice(0, milieu).join(" ");
    if (souvenirs.some((souvenir) => souvenir.includes(debut))) {
      retenus = milieu;
      bas = milieu;
    } else {
      haut = milieu - 1;
    }
  }
  return retenus;
}

/**
 * La fidélité du récit composé, paragraphe par paragraphe.
 *
 * ⚠️ **La page d'introduction n'est pas mesurée, et c'est voulu** :
 * `intro_title` et `intro_text` sont la seule prose que le metteur en page
 * compose lui-même, le prompt l'y autorise nommément. Ils vivent à la racine
 * du payload et non dans `days[]`, donc ne parcourir que `days[]` les écarte
 * de lui-même.
 *
 * ⚠️ **Les attributions non plus** : `<p class="mb-note__qui">` est écrit par
 * ``avecLesVoix`` après le modèle, pas par le voyageur.
 */
export function mesurerLaFidelite(
  payload: Record<string, unknown>,
  souvenirs: readonly SouvenirCompare[],
): MesureDeFidelite {
  const corpus = souvenirs
    .map((souvenir) => normaliser(souvenir.transcript ?? ""))
    .filter((texte) => texte.length > 0);

  const mesure: MesureDeFidelite = {
    paragraphes: 0,
    fideles: 0,
    recomposes: 0,
    introuvables: [],
  };

  const days = payload["days"];
  if (!Array.isArray(days) || corpus.length === 0) return mesure;

  days.forEach((jour, indexDuJour) => {
    if (!jour || typeof jour !== "object") return;
    const page = jour as Record<string, unknown>;

    for (const champ of CHAMPS_DE_RECIT) {
      const html = page[champ];
      if (typeof html !== "string") continue;

      let rang = -1;
      for (const trouve of sansAttributions(html).matchAll(PARAGRAPHE)) {
        const texte = normaliser(trouve[1] ?? "");
        if (texte.length === 0) continue;
        rang += 1;
        mesure.paragraphes += 1;

        if (corpus.some((souvenir) => souvenir.includes(texte))) {
          mesure.fideles += 1;
          continue;
        }

        const phrases = texte
          .split(FIN_DE_PHRASE)
          .map((phrase) => phrase.trim())
          .filter((phrase) => motsDe(phrase) >= MOTS_MINIMUM_PAR_PHRASE);

        const recompose =
          phrases.length > 1 &&
          phrases.every((phrase) => corpus.some((souvenir) => souvenir.includes(phrase)));

        if (recompose) {
          mesure.recomposes += 1;
          continue;
        }

        mesure.introuvables.push({
          jour: indexDuJour,
          champ,
          rang,
          debut: texte.slice(0, 120),
          motsRetrouves: prefixeRetrouve(texte, corpus),
          mots: motsDe(texte),
        });
      }
    }
  });

  return mesure;
}

/**
 * La mesure en une ligne de journal, ou `null` quand il n'y a rien à dire —
 * un carnet sans récit, ou sans souvenir à quoi le comparer.
 *
 * ⚠️ **Elle ne recopie pas le récit du voyageur dans les journaux.** Le début
 * d'un paragraphe introuvable y entre, parce que sans lui on ne sait pas quoi
 * aller regarder ; le reste n'y entre pas.
 */
export function resumeDeFidelite(mesure: MesureDeFidelite): string | null {
  if (mesure.paragraphes === 0) return null;
  const part = Math.round((mesure.introuvables.length / mesure.paragraphes) * 1000) / 10;
  return (
    `fidélité du récit : ${mesure.fideles}/${mesure.paragraphes} paragraphes retrouvés tels quels, ` +
    `${mesure.recomposes} recomposés de plusieurs souvenirs, ` +
    `${mesure.introuvables.length} introuvables (${part} %)`
  );
}
