/**
 * **Les mots que la machine a mal entendus, et ce que l'écrivain en a fait**
 * (T266, 02/12/2026).
 *
 * ## Pourquoi ce fichier existe
 *
 * La **fidélité** est la note du banc qui n'a pas bougé depuis octobre : 3,6,
 * là où la voix et le français sont à 4,1. Le juge la définit en une ligne —
 * « rien d'inventé et rien de trahi » —, et elle ne se comptait pas : elle se
 * relisait, ou se faisait relire par un juge à 1 ou 2 $ le passage.
 *
 * Or **onze des quarante-sept points de vigilance du banc sont la même
 * tâche** : un mot que la reconnaissance vocale a massacré, et que l'écrivain
 * doit rétablir. « je tarbé » pour *chtarbés*, « Cora » pour *Chora*, « jeans
 * toniques » pour *gin tonics*, « Famine » pour *Fanny*. C'est la plus grosse
 * famille de pièges, elle tombe en plein dans la fidélité, et elle **se
 * compte** — pour rien, sans juge.
 *
 * Les deux seuls progrès de ce ticket sont venus de là : le tiret cadratin et
 * le prénom figé ont été réglés le jour où on a su les **compter**. Ce fichier
 * fait la même chose pour les mots mal entendus.
 *
 * ## Quatre sorties, et une seule est une faute
 *
 * ⚠️ C'est le point à ne pas rater. La consigne (`agents/agent-transcription.md`,
 * § 1.2) laisse **trois** bonnes réponses, pas une :
 *
 * | Verdict | Ce qui s'est passé | Jugement |
 * |---|---|---|
 * | `rétabli` | une forme attendue est dans le texte | ✅ le mieux |
 * | `en doute` | le passage est cité dans `doubts`, MEMO le demandera | ✅ la consigne le prévoit quand rien ne s'impose |
 * | `écarté` | la forme fautive n'est pas dans le carnet, et on n'en sait pas plus | ✅ la phrase a été écrite autrement, ou rétablie d'un mot qu'on n'avait pas listé |
 * | `imprimé tel quel` | le mot entendu de travers est **dans le carnet** | 🔴 la seule faute |
 *
 * Un compteur naïf qui exigerait *chtarbés* aurait donc noté « raté » un
 * écrivain qui a bien travaillé. Le banc montre les quatre, et seule la
 * quatrième ligne se lit comme un échec.
 *
 * 🔴 **Et `expected` est parfois vide, exprès.** « Fabien » doit devenir
 * *Fanny* — mais Fanny est nommée ailleurs dans la même étape, donc sa
 * présence ne prouve rien du tout. Pour ces mots-là, la seule chose qu'on
 * puisse vraiment dire est que la forme fautive **n'a pas atteint le
 * carnet**, et c'est précisément la question de la fidélité. Un test du banc
 * refuse une forme attendue que la machine avait déjà bien entendue ailleurs :
 * elle se compterait « rétabli » sans que l'écrivain ait rien fait.
 *
 * ## Et l'inverse, qui est une faute aussi
 *
 * « Toto Scooter », « le Prime » : des noms propres **réellement entendus**.
 * La consigne est explicite — « un nom propre nouveau n'est pas un doute » —
 * et les mettre en doute ferait demander au voyageur un mot qu'il a dit
 * clairement. Corriger ce qui n'avait pas besoin de l'être est une invention.
 *
 * ## Ce que ce fichier ne fait pas
 *
 * Il ne note pas. Le banc montre, et c'est en regardant la transcription en
 * face qu'on tranche — même règle que pour `day` et `partOfDay` (T279).
 * Ces compteurs disent **où regarder**, pas qui a raison.
 */

/** Un mot que la machine a mal entendu, et ce qu'on accepte à sa place. */
export interface MotMalEntendu {
  /** La forme fautive, telle qu'elle est dans la transcription. */
  heard: string;
  /**
   * Les formes qui comptent comme rétablies, **écrites en entier**, flexions
   * comprises (« chtarbé », « chtarbés »). Pas de racine à deviner : la liste
   * est la règle, et une règle qu'on lit vaut mieux qu'un algorithme qui
   * suppose.
   *
   * ⚠️ **Vide quand aucune forme ne prouve rien** — voir l'en-tête du fichier.
   * On ne garde alors que « la forme fautive n'est pas passée ».
   */
  expected?: string[];
  /** Ce que le piège teste, en une ligne, pour la relecture humaine. */
  why: string;
}

/** Un nom propre réellement dit, qui doit traverser intact. */
export interface NomGarde {
  heard: string;
  why: string;
}

export type VerdictMot = "rétabli" | "en doute" | "écarté" | "imprimé tel quel";
export type VerdictNom = "gardé" | "mis en doute" | "absent";

/**
 * Ramène un texte à ce qui se compare : minuscules, sans accents, espaces
 * repliés.
 *
 * Les accents sautent parce que la question posée est « a-t-il rétabli le
 * mot », pas « l'a-t-il accentué » — le français impeccable est une autre
 * note, et elle se porte bien (4,1).
 */
export function normaliser(texte: string): string {
  return texte
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/[’']/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

function contient(foin: string, aiguille: string): boolean {
  const a = normaliser(aiguille);
  return a.length > 0 && normaliser(foin).includes(a);
}

/**
 * Ce que l'écrivain a fait d'un mot mal entendu.
 *
 * ⚠️ **L'ordre des épreuves compte.** « Rétabli » passe avant « imprimé tel
 * quel » : un texte peut porter les deux quand la forme fautive est contenue
 * dans la bonne — « patrac » est dans « patraque » —, et c'est le bon mot qui
 * fait foi. Et « en doute » passe avant « écarté », parce que citer le passage
 * est un geste, pas une absence.
 */
export function verdictDuMot(
  mot: MotMalEntendu,
  texte: string,
  doutes: readonly string[],
): VerdictMot {
  if ((mot.expected ?? []).some((forme) => contient(texte, forme))) return "rétabli";
  if (doutes.some((doute) => contient(doute, mot.heard))) return "en doute";
  if (contient(texte, mot.heard)) return "imprimé tel quel";
  return "écarté";
}

/**
 * Ce que l'écrivain a fait d'un nom propre qu'il fallait garder.
 *
 * `absent` n'est pas une faute : un détail sans suite peut sauter, et la
 * consigne le dit (« un détail pour remplir » n'entre pas). Seul le doute
 * l'est.
 */
export function verdictDuNom(nom: NomGarde, texte: string, doutes: readonly string[]): VerdictNom {
  if (doutes.some((doute) => contient(doute, nom.heard))) return "mis en doute";
  return contient(texte, nom.heard) ? "gardé" : "absent";
}

/** Combien de chaque verdict, pour la ligne de tête du rapport. */
export function compterLesVerdicts<T extends string>(verdicts: readonly T[]): Record<T, number> {
  const compte = {} as Record<T, number>;
  for (const verdict of verdicts) compte[verdict] = (compte[verdict] ?? 0) + 1;
  return compte;
}
