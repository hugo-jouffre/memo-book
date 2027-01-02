/**
 * Le texte JSON d'une réponse de Claude, une fois écartés le refus et la
 * coupure — que chaque appelant dit avec ses mots.
 *
 * Écrit pour le passage à Opus 5.6 (31/12/2026), qui apporte deux nouveautés :
 *
 * - `schema_enforcement_failed` : la réponse ne tient pas le format demandé.
 *   C'est rare, et ce qu'elle contient est à jeter, même si ça se lit. On lève :
 *   la rédaction est reprise par sa file, le chat par son moteur de règles.
 * - Le JSON se lit dans le **dernier** bloc de texte : un bloc précédent peut en
 *   porter un, inachevé.
 */
export function texteDeLaReponse(response: {
  stop_reason: string | null;
  content: ReadonlyArray<{ type: string }>;
}): string {
  if (response.stop_reason === "schema_enforcement_failed") {
    throw new Error("La réponse du modèle ne tient pas le format demandé.");
  }
  const textes = response.content.filter(
    (block): block is { type: "text"; text: string } => block.type === "text",
  );
  const text = textes.at(-1)?.text;
  if (!text) throw new Error("Le modèle n'a produit aucun texte exploitable.");
  return text;
}
