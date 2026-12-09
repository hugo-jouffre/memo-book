# Direction artistique — ce que le carnet fait main nous apprend

Hugo, 09/12/2026 : « Aujourd'hui, les mises en page de l'agent sont correctes
mais mécaniques. Elles n'ont pas la sensibilité d'un humain. » Le carnet
**Maÿlis — Philippines** (50 pages, entièrement composé à la main) est la
référence de qualité. Ce dossier dit ce qui le rend humain, en règles
applicables.

| Fichier | Contenu |
|---|---|
| [01-analyse-page-par-page.md](01-analyse-page-par-page.md) | Les 50 pages, double page par double page : ce qui fonctionne, et pourquoi |
| [02-regles.md](02-regles.md) | 14 règles strictes et 20 tendances, chiffrées, avec exemple et contre-exemple |
| [03-prompt-agent.md](03-prompt-agent.md) | Le prompt système de l'agent de mise en page, avec son aléa maîtrisé |
| [04-checklist.md](04-checklist.md) | L'autocontrôle avant de valider une page |
| [05-ecarts-et-questions.md](05-ecarts-et-questions.md) | Ce que notre moteur fait autrement aujourd'hui, et les douze points à trancher |

## La méthode : mesurer, pas estimer

Le PDF de référence n'est pas aplati : chaque photo, carte et sticker y est une
image posée par une matrice. `outils/geometrie-pdf.swift` parcourt les flux de
contenu (formulaires imbriqués compris) et relève, pour chacune des **308
images**, sa matrice — donc sa place, sa taille et son **angle exact** — et son
rectangle de découpe. `outils/analyse-geometrie.py` en tire les distributions.

```bash
swiftc -O docs/direction-artistique/outils/geometrie-pdf.swift -o /tmp/geometrie-pdf
/tmp/geometrie-pdf "<carnet>.pdf" /tmp/geom.json
python3 docs/direction-artistique/outils/analyse-geometrie.py /tmp/geom.json /tmp/elements.json          # résumé
python3 docs/direction-artistique/outils/analyse-geometrie.py /tmp/geom.json /tmp/elements.json pages    # page par page
```

Le résumé brut compte 52 photos : il inclut un lambeau de 3 % de large sur la
p.20 — la photo de la p.19 qui déborde sur sa voisine. Les chiffres de ce
dossier l'écartent, d'où 51.

Deux choses ne sont pas dans les images et ont été relevées à l'œil, page par
page : le **scotch** et le nombre de lignes de récit. Le **remplissage** vient
de notre propre mesure (`backend/src/services/remplissage.ts`), appliquée aux
pages de référence.

Le **fil pointillé**, d'abord relevé à l'œil lui aussi, est mesuré depuis le
09/12/2026 : dans le PDF ce n'est pas un trait mais 5 000 petits tirets remplis,
orange-brun, et le récit y est en glyphes vectorisés. `outils/traces-pdf.swift`
relève chaque forme remplie avec sa couleur, `outils/parcours-du-fil.py` dit
où tombent ses tirets, à quelle hauteur, et s'il se raccorde d'une page à l'autre. Cette mesure a défait deux phrases
écrites à l'œil — voir la règle T8.

```bash
swiftc -O docs/direction-artistique/outils/traces-pdf.swift -o /tmp/traces-pdf
/tmp/traces-pdf "le-carnet.pdf" /tmp/traces.json
python3 docs/direction-artistique/outils/parcours-du-fil.py /tmp/traces.json /tmp/elements.json
```

## Les chiffres qui comptent

Page de 437 × 612 pt (15,4 × 21,6 cm). 45 pages de contenu (4 à 48), 16 étapes
de 2 ou 4 pages, toutes ouvertes sur une page de gauche.

| | Mesure |
|---|---|
| Photos | 51, dont **50 en portrait**. Par page : 0 sur 13 %, **1 sur 64 %**, 2 sur 20 %, 4 une fois (sans texte) |
| Taille d'une photo | médiane **38 % × 42 %** de la page (16 % de sa surface) ; de 25 % à 61 % de large |
| Angle d'une photo | médiane **4°**, 86 % entre 2° et 6°, 94 % entre 2° et 8°, maximum 12° ; **une seule droite** ; 26 penchent à droite, 24 à gauche |
| Deux photos sur une page | toujours en sens opposés (9/9), en éventail ouvert vers le haut (6/6 côte à côte) |
| Cartes (fun fact, infos…) | 27, **jamais deux par page**, sur 60 % des pages ; 40 à 59 % de large ; de 1° à 7°, aucune droite |
| Stickers | 26 ; aucun sur 60 % des pages ; largeur médiane **34 %** ; 15 droits, 11 inclinés de 3° à 12° |
| Recouvrement d'une photo | par une carte 1–20 % (médiane 3 %), un sticker 3–11 %, une étiquette 2–8 %, une autre photo 2–6 % |
| Fil pointillé | sur **35 pages sur 45** |
| Vide | vide intérieur médian **2,2 %** (max 12,4 %) ; bas de page vide médian 3,6 % (max 9,5 %) |
| Remplissage | médiane **39 %** d'encre, de 35 à 44 % pour la moitié des pages |

Aucune image du carnet n'est versionnée ici : ce sont les photos de vraies
personnes. Le PDF reste chez Hugo (`1 - Maylis - Phiippines 2.pdf`).
