import { createHash } from "node:crypto";

/**
 * **Contre quel récit la pertinence d'une photo a été jugée** (T322,
 * 02/12/2026).
 *
 * La note de pertinence se garde maintenant en base (`entries.photoRelevance`).
 * Une note gardée sans dire contre quoi elle a été rendue serait pire que pas
 * de note : ce serait l'avis d'un juge sur un récit que le voyageur a corrigé
 * depuis, et plus rien ne le signalerait. D'où cette empreinte, et d'où ce
 * fichier — sans dépendance, donc testable.
 *
 * ## 🔴 Pourquoi pas l'empreinte du texte de la page
 *
 * C'est le cœur du ticket, et ce n'est pas la clé qu'on croit. Le juge voit
 * aujourd'hui `texteDeLaPage` : le titre, le lieu et le `body_html` de la page
 * **composée**. Or le metteur en page redécoupe le récit à chaque
 * composition — c'est son travail. Une note gardée sous cette clé-là ne serait
 * jamais relue, et on aurait payé deux colonnes pour rien.
 *
 * L'empreinte porte donc sur le **récit de l'étape** : le texte définitif de
 * ses souvenirs, celui que le voyageur a dicté ou corrigé. Il ne bouge pas
 * d'une composition à l'autre, et presque pas dans le temps — 2 corrections à
 * la main sur 45 souvenirs en production, soit 4,4 %.
 *
 * L'argument qui autorise ce décalage entre ce que le juge voit et ce qu'on
 * empreinte : la page **est** un redécoupage du récit. À récit inchangé, la
 * page dit les mêmes choses autrement, et ce qu'une photo illustre ne change
 * pas. À récit corrigé, l'empreinte change et la photo se fait rejuger.
 *
 * ⚠️ **L'étape qui compte est celle où la composition pose la photo**, pas
 * celle de son souvenir. C'est ce qui fait qu'une photo déplacée d'une étape à
 * l'autre par le metteur en page est rejugée contre le récit qui est désormais
 * le sien — sans quoi elle garderait la note d'un récit qui n'est plus là.
 */

/** Ce qu'un souvenir apporte au récit de son étape. */
export interface SouvenirDuRecit {
  kind: "audio" | "text" | "photo";
  /**
   * Son texte **définitif** : corrigé à la main s'il l'a été, sinon rédigé.
   * C'est `finalTextOf` côté job. Vide ou `null` pour une photo seule.
   */
  texte: string | null;
  /** Le titre proposé par la rédaction, qui fait partie du récit lu. */
  titre?: string | null;
}

/**
 * **Le récit d'une étape**, dans l'ordre où ses souvenirs ont été dits.
 *
 * Les photos n'y entrent pas : une photo ne raconte rien, et la faire entrer
 * mettrait son propre nom de fichier dans la clé qui sert à la juger.
 *
 * Normalisé — espaces repliés, extrémités coupées — pour qu'une composition
 * qui remet une espace ailleurs ne fasse pas tout rejuger.
 */
export function recitDeLEtape(souvenirs: readonly SouvenirDuRecit[]): string {
  return souvenirs
    .filter((souvenir) => souvenir.kind !== "photo")
    .flatMap((souvenir) => [souvenir.titre, souvenir.texte])
    .map((morceau) => (typeof morceau === "string" ? morceau.replace(/\s+/g, " ").trim() : ""))
    .filter((morceau) => morceau.length > 0)
    .join("\n");
}

/**
 * **Les récits du carnet, un par journée imprimée, dans l'ordre du carnet.**
 *
 * Par journée et non par étape (T337-D1) : c'est elle que la composition reçoit,
 * et c'est donc elle qui s'aligne sur les groupes de pages qu'elle rend
 * (`groupSteps`). Une étape racontée sur deux jours en fait deux, deux étapes
 * d'un même jour n'en font qu'une. Une journée sans récit rend une chaîne vide,
 * et garde sa place — la retirer décalerait toutes les suivantes.
 */
export function recitsParJournee(
  journees: readonly { entries: readonly { kind: SouvenirDuRecit["kind"]; transcript: string | null; title: string | null }[] }[],
): string[] {
  return journees.map((journee) =>
    recitDeLEtape(
      journee.entries.map((entry) => ({ kind: entry.kind, texte: entry.transcript, titre: entry.title })),
    ),
  );
}

/**
 * **L'empreinte d'un récit**, telle qu'elle est rangée en base.
 *
 * Seize caractères hexadécimaux d'un SHA-256, soit 64 bits : une collision
 * demanderait des milliards de récits, et ce qu'elle coûterait est une photo
 * gardée sous une note un peu ancienne — pas une panne. La colonne reste
 * courte et lisible dans un `psql`.
 *
 * Un récit vide rend `null` : il n'y a rien à comparer, donc rien à garder.
 * Une étape sans un mot ferait sinon partager la même clé à tous les carnets,
 * et une photo y aurait gardé la note d'une autre.
 */
export function empreinteDuRecit(recit: string): string | null {
  const nu = recit.replace(/\s+/g, " ").trim();
  if (nu.length === 0) return null;
  return createHash("sha256").update(nu, "utf8").digest("hex").slice(0, 16);
}
