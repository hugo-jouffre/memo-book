# Ce que notre moteur fait autrement, et ce qui reste à trancher

Le carnet de référence a été posé à la main ; le nôtre sort d'un composeur
(`mise-en-page.js`) et d'un gabarit (`style.css`). Plusieurs de nos pages en
viennent déjà : quatre gabarits sont des maquettes de ce carnet (Banaue, Trek
vers Patpat, Manille, Tagaytay). Mais mis côte à côte, les deux divergent sur
des points précis — et presque tous touchent une **décision déjà datée**.

Rien ci-dessous n'est modifié dans le moteur. Chaque ligne est un chantier, à
mesurer sur un carnet rendu comme les précédents.

## Les écarts mesurés

| Sujet | Le carnet fait main | Notre moteur | Ce qui bloque |
|---|---|---|---|
| **Angle des photos** | Un entier de 2° à 8°, médiane 4° ; le même deux fois sur 4 doubles pages sur 21 seulement | Trois valeurs fixes pour les bandes (−6,5°, +5°, −2°), une par maquette : 58 % des photos d'un carnet à −6,5° ou +5° | **Fait** — hugo-jouffre/memo-book#357 |
| **Deux photos** | Toujours en sens opposés ; côte à côte, en éventail | Les deux photos en tête et le trio en portrait se fermaient vers le haut | **Fait** — même PR |
| **Fil pointillé** | 35 pages sur 45 ; passe **derrière les blocs** (76 % de ses tirets à leur hauteur), sous le récit ; raccordé au pli 6 fois sur 10 | Un par double page au plus : une page sur trois | **Rouvert le 09/12** : sur 83 % des pages du carnet d'essai — chaque page qui a une photo ou un post-it, et le bas de la feuille quand le récit le laisse libre —, visible à 73 % (référence 64 %), raccordé au pli 24 fois sur 51. Reste sa hauteur : 95 % de la page en médiane, contre 73 % — nos blocs sont en bas |
| **Largeur de la carte** | 40 à 59 % de la page, médiane 49 % | 35 à 43 % | **Fait** là où elle voisine une photo : 45 à 52 % |
| **Carte et photo** | 15 cartes sur 22 touchent la photo (3 % de la photo en médiane) | Aucune sur 23 : au mieux à 26 pt | **Fait** pour 12 sur 23 ; restent le post-it du récit contourné, la carte sous deux photos en tête et celle de la colonne |
| **Angle des cartes** | Pas varié : 5° onze fois, 7° huit fois | Un angle par gabarit, de 2° à 6,5° | Pas un écart |
| **Fréquence des cartes** | 60 % des pages, jamais deux par page | Une toutes les trois pages, puis une toutes les quatre | Décisions du 13/10 et du 08/12 |
| **Taille des stickers** | Largeur médiane 34 % (jusqu'à 56 %) | 90 à 120 pt, soit 21 à 29 % | **La définition des images** : la référence pose des dessins de 1 024 px, nos exports Notion en font 140 à 280 |
| **Angle des stickers** | 15 sur 26 droits (ce qui tient debout) ; les autres 3° à 12° | Tous inclinés : −4°, +5° ou +6° selon la place | **Fait** : 0° debout, 4° à 8° à plat, 2° ou 3° en vol |
| **Nombre de stickers** | Aucun sur 59 % des pages ; jusqu'à 3 sur une page sans photo | 2 par étape, 2 par page au plus | Décision du 12/10 |
| **Scotch** | 7 photos sur 51 | Sur chaque photo | Décision du 12/10 (« toujours ») |
| **Gribouillis** | Aucun isolé : les boucles du fil (36 pages) et une flèche, p.49, d'une phrase vers le QR code, dans son encre | Aucun | **Fait** (19/12) : un par étape au plus, accroché au titre, à une photo ou à la fin du récit |
| **Photos par page** | 1 sur 64 % des pages ; jamais 3 avec du récit | Bandes de 2, trios de 3 | Les trios sont des maquettes du 15/10 |
| **Pages de photos** | Aucune dans les journées ; une planche en épilogue | En fin d'étape, jusqu'à une double page | Le nombre de photos : 51 pour 16 étapes ici, souvent le double chez nos voyageurs |
| **Photo coupée par le bord** | Une sur cinq, par le haut ou le bas | Marge de sécurité de 6 mm | Décision du 15/10 |
| **Vide intérieur toléré** | Maximum 12,4 %, médiane 2,2 % | Signalé à 18 %, bloquant à 35 % | La composition elle-même : le fil n'y est pour rien, il ne passe pas dans les blancs |
| **Bas de page vide toléré** | Maximum 9,5 % | Signalé à 25 %, bloquant à 45 % | Idem |
| **Pages par étape** | 2 ou 4 | Jusqu'à 6 | — |

Ce qui concorde déjà : l'ouverture d'étape à gauche, les étapes paires, le
contour noir dessiné autour des photos, la carte « post-it » inclinée de 5° à
7°, l'étiquette en haut de la photo, les marges de 15 mm, jamais deux pages
identiques en vis-à-vis.

## Ce que je ferais, dans cet ordre

1. **Les angles** — **fait** (hugo-jouffre/memo-book#357). Chaque photo a son
   angle, deux photos s'ouvrent en éventail. La mesure sur nos pages rendues a
   posé une limite : **la photo que le récit contourne ne supporte que 2°**, son
   contour mord sur la colonne dès 3°. La référence la penche de 3° à 5°, avec
   une colonne de texte plus large que la nôtre. Lui donner cet angle demande
   d'élargir sa marge, donc de reprendre la capacité de récit de la page.
2. **La carte qui touche la photo**, plus large — **fait** pour les trois
   gabarits où elles sont voisines : la carte glisse sous la photo. Reste le
   post-it du récit contourné, dont la photo change de hauteur d'une page à
   l'autre.
3. **Le fil partout** — **rouvert et fait** : sur 83 % des pages (37 avant),
   visible à 73 %, raccordé au pli une double page sur deux. J'avais écrit qu'il
   rendrait les seuils de vide atteignables ; c'était faux, il ne passe pas dans
   les blancs.
4. **Les seuils de vide**, à resserrer vers 12 % et 10 % — par la composition,
   pas par le fil.
5. **Les stickers droits et grands** — droits : **fait**, ce qui tient debout
   ne penche plus. Grands : quand les images le permettront.
6. **Le scotch rare**.

## Douze points à trancher

1. **Le fil.** Tranché le 09/12 : rouvert. La référence le met sur quatre pages
   sur cinq, derrière les blocs.
2. **Le scotch.** Rare dans la référence, « toujours » chez nous. On le réserve
   aux pages d'album ?
3. **Les cartes.** 60 % des pages ici, une sur quatre depuis hier. La référence
   avait-elle simplement plus de matière, ou veut-on remonter ?
4. **Les stickers en grand.** Il faut des images de 1 000 px. On relance des
   exports HD de la bibliothèque, ou on garde la taille actuelle ?
5. **Sortir par le bord.** Une photo sur cinq dans la référence. Autorisé en
   fond perdu, contre la marge de sécurité de 6 mm ?
6. **Photo côté pli.** 31 sur 51 dans la référence. Voulu, ou hasard d'une
   maquette qui ne pensait pas à la reliure (12 mm de sécurité chez nous) ?
7. **Beaucoup de photos.** La référence n'a aucune planche dans ses journées,
   mais 3 photos par étape. Que fait-on à 8 photos par étape : des planches, ou
   des étapes plus longues ?
8. **Le portrait.** 50 photos sur 51 sont en hauteur. Hasard du téléphone, ou
   faut-il recadrer en portrait quand le sujet le permet ?
9. **Le titre manuscrit.** Le jour 1 a un titre (« 36 heures plus tard, me
   voilà aux Philippines »), les autres non. Un titre par étape, ou seulement
   au départ ?
10. **L'étiquette-citation.** « Very beautiful », « Special price » : des mots du
    récit recopiés sur une étiquette. L'agent peut-il le faire, lui qui n'a le
    droit d'inventer aucun texte ?
11. **La routarde de dos.** Elle revient deux fois. Doit-elle ressembler à la
    voyageuse (famille `personnage`, réservée chez nous) ?
12. **Le second carnet.** Le dossier contient deux pages « Benjamin Chambe — Sri
    Lanka » (46 et 48). Un autre carnet fait main à mesurer de la même façon ?
