# Revue du carnet de Gaëlle — diff contre le contrat

Revue du carnet « Gaëlle et Séb », 52 pages, croisière du 13 au 24 novembre
2026, PDF du 30/11/2026 (`render_profile: preview`, Chromium / Skia m97).

Ce document ne propose pas de nouveau contrat : il confronte ce que le carnet
montre à ce que `LAYOUT_KB.md` et `payloadValidator.ts` exigent déjà. Trois
colonnes — ce qui enfreint le contrat, ce que le contrat ne couvre pas, et les
décisions qu'il vaut la peine de rouvrir.

Les mesures de remplissage viennent d'un rendu page à page du PDF, moyenné par
blocs de 4 × 4 px pour neutraliser le grain du papier, puis comparé à la couleur
du papier. Sans ce moyennage une page blanche mesure 49 % : la première mesure
était inexploitable.

---

## Le constat principal

Un manquement au barème, et un effet de bord d'une règle légitime, expliquent
presque tout ce qui ne va pas dans ce carnet.

| Étape | Signes | Taille | Pages rendues | Verdict |
|---|---|---|---|---|
| 13 nov. (p. 6) | 533 | M | 2 | conforme — parité |
| 14 nov. (p. 10) | 374 | S | 2 | conforme — parité |
| 15 nov. (p. 16) | 411 | M | 2 | conforme — parité |
| 16 nov. (p. 20) | 541 | M | 2 | conforme — parité |
| 24 nov. (p. 48) | **2 826** | hors barème | 5 | **violation** |

Les quatre premières produisent huit pages à moitié vides sans rien enfreindre.
La dernière produit le fourre-tout des p. 49 à 51, et elle, enfreint le
plafond.

---

## A. Le carnet enfreint le contrat — à corriger dans le code

### A1. Une étape dépasse le plafond absolu de 2 300 signes

L'étape du 24 novembre fait **2 826 signes**. `EDITORIAL_LIMITS.stepMaxChars`
vaut `STEP_SIZES.XXL.max`, soit **2 300**, et XXL est déjà réservée à la cible
« Détaillé ». L'étape dépasse de 23 %, et s'étale sur cinq pages là où XXL en
prévoit trois.

C'est la cause directe du déversement : tout le texte non placé ailleurs s'est
retrouvé là. Huit fragments relevant de cinq journées différentes, dont une
soirée du 17 novembre imprimée après l'arrivée du 24, et un « tout en quittant
Lisbonne » quatre jours après la date concernée.

`checkStep` aurait dû lever une erreur. Soit le payload n'est pas passé par
`validatePayload`, soit le découpage amont a fusionné des étapes après la
validation. À tracer en premier : c'est le défaut le plus coûteux du carnet et
il est déjà interdit.

### A2. Huit pages à moitié vides — mais aucune règle enfreinte

> **Correction du 05/12/2026.** J'avais classé ce point comme une violation du
> barème : « une étape de taille S ou M ne doit pas produire de page de
> suite ». C'est faux, et le contrat dit l'inverse.

§ « Structure d'une étape », règle 2 : **chaque étape a un nombre de pages
pair**, parce qu'une étape tient sur des doubles pages et commence à gauche.
La règle 4 précise le cas court : quand le récit tient sur une page, il se
partage malgré tout **sur deux** (scénario A). Les `pages: 1` de `STEP_SIZES`
sont une cible de rédaction, pas un plafond de composition — le barème le dit
lui-même.

Les quatre étapes sont donc composées conformément au contrat. Le défaut est
ailleurs, et il est plus intéressant : **la parité l'emporte sur la densité, et
personne ne regarde le résultat.** 374 signes répartis sur deux pages donnent
la p. 10 à 16,6 % et la p. 11 à 7,8 %, avec 55,8 % de la hauteur vide d'un seul
tenant.

C'est exactement ce que le plancher de remplissage (B1) vient contrebalancer :
il ne conteste pas la parité, il refuse qu'elle produise une page que personne
ne défendrait. Les deux règles ensemble disent ce qu'aucune ne dit seule — une
étape occupe des doubles pages entières, **et** chacune de ces pages porte
quelque chose.

### A3. Des encarts de remplissage, que le contrat demande d'omettre

`LAYOUT_KB` § « Les fun facts », règle 4 : *« Score de pertinence. En dessous du
seuil, ne rien mettre : omettre `fun_facts` est toujours préférable à un encart
de remplissage. »* Et dans la table : *« Un chiffre trouvé pour meubler une page
vide → Non, omettre. »*

Quatre encarts ne passent pas ce seuil :

- **p. 10** — reprend huit mots consécutifs de la phrase qu'il surplombe
  (« le dress code noir et blanc avec une touche de rouge »), puis conclut que
  c'est « souvent utilisé pour des soirées élégantes ».
- **p. 35** — « la tour de la cathédrale de Cadix offre une vue à 360° », alors
  que le récit dit trois lignes plus haut « la vue panoramique à 360° est très
  belle ».
- **p. 45** — « Ibiza est célèbre pour ses clubs et ses fêtes », sans
  information, et à contresens : on est le 23 novembre, le bateau passe au
  large, Gaëlle fait ses valises.
- **p. 50** — « le navire dispose d'une maquette impressionnante exposée à
  bord » : la description de la photo d'à côté, avec un adjectif en guise de
  fait.

### A4. Deux écarts hors de la fenêtre entre encarts

Le contrat impose *« deux au moins et quatre au plus d'un encart au suivant »*.
Les encarts tombent aux pages 3, 7, 10, 13, 16, 21, 24, 28, 32, 35, 39, 42, 45,
50 : deux écarts de cinq pages (16 → 21 et 45 → 50).

Le reste est conforme, y compris la rotation des titres — jamais deux fois le
même d'affilée sur les quatorze encarts.

### A5. Deux quiz dont la réponse est inventée

Le contrat est explicite : la question vient *« de ce que le voyageur a
raconté, ou un fait vérifiable du lieu, jamais inventé »*.

- **p. 29** — « Quel monument célèbre voit-on à Belém ? », réponse attendue
  « Tour de Belém ». Cette tour n'est nommée **nulle part** dans le carnet ; le
  récit de la p. 28 cite le monastère des Hiéronymites et la fabrique du pastel.
  Pire, « Christ Roi », proposé comme mauvaise réponse, est bel et bien dans le
  récit p. 27 : le lecteur attentif est piégé, pas le distrait.
- **p. 51** — « Quel était le dress code pour la soirée à Lisbonne ? », réponse
  « Total Black ». Aucun dress code n'est mentionné dans les sept pages de
  Lisbonne. Le « total black » existe, mais p. 50, pour une autre soirée.

---

## B. Le contrat ne dit rien — à ajouter

### B1. Rien ne vérifie le résultat après rendu

Tout le barème raisonne en **signes avant composition**. C'est juste et c'est
mesuré, mais aucune étape de la chaîne ne regarde la page produite. Les douze
pages sous 22 % de remplissage passent toutes les capacités en signes sans
déclencher quoi que ce soit — elles sont conformes au barème et vides à l'œil.

La borne basse existante (§ « Les deux bornes basses ») porte sur **l'étape**,
pas sur la page : aucune étape du carnet ne tombe sous 200 signes, donc elle ne
se déclenche jamais. C'est bien le cas A2 qui crée des pages vides à partir
d'étapes valides.

Proposition : mesurer après rendu, avec un plancher par page et un plafond de
vide intérieur. L'outil existe et tourne sans dépendance.

### B2. Aucune règle n'attache un sticker à ce qui est raconté

La bibliothèque est là (44 dessins, 19 familles, `assets/stickers/`), le quota
est réglé (`decoration_quota`, 2 par étape). Mais rien ne dit qu'un sticker doit
correspondre au récit de la page.

Résultat sur un voyage fait en train et en bateau, sans un seul vol : un
**avion** quatre fois (p. 4, 14, 26, 41), un **passeport-avion** trois fois
(p. 19, 27, 42), et un **polaroid de plage tropicale** trois fois (p. 15, 24,
38) pour une Méditerranée de novembre où ils achètent un bonnet à Savone.

Sur 31 placements, 30 n'ont aucun mot-clé correspondant dans le texte de leur
page.

Le mode de transport est déjà connu du modèle (`mode` sur chaque point de
trajet, § « Le trait des trajets »). Il suffirait d'interdire la famille
« avion » quand aucun trajet du carnet n'est aérien.

### B3. Rien ne vérifie la cohérence lieu / date d'une page à l'autre

Une page datée du 24 novembre peut parler de Lisbonne, quittée le 20. C'est le
cas des p. 49 et 50. Le contrôle est trivial : les lieux cités dans le texte
doivent correspondre à une escale à ± 1 jour de la date de la page.

### B4. Un encart peut reformuler le récit

Le contrat demande que *« la matière vienne du récit »*, ce qui est juste, mais
n'interdit pas d'en reprendre la phrase. L'encart de la p. 10 reprend huit mots
consécutifs. Une limite de quatre mots consécutifs communs suffit à l'attraper.

> **Fait.** `EDITORIAL_LIMITS.maxMotsConsecutifsRepris` vaut 4, et
> `payloadValidator` refuse au-delà — donc sur les deux chemins, puisque
> l'atelier tourne sur le bundle généré. Règle 5 de § « Les fun facts » dans
> LAYOUT_KB. Les 19 encarts des quatre échantillons du dépôt passent sans un
> refus ; la p. 10 du carnet de Gaëlle est refusée avec ses huit mots.
>
> Le contrôle attrape le copier-coller, pas la redite de sens : la p. 35
> (« la vue panoramique à 360° » puis « offre une vue à 360° sur la ville »)
> ne partage que trois mots et passe. Descendre le seuil à deux refuserait
> « le pastel de Belém » et « les macaques de Gibraltar », qui doivent pouvoir
> nommer leur sujet. Cette redite-là reste à l'œil.

### B5. Un quiz peut précéder sa réponse

Le contrat exige *« un récit qui ne donne pas la réponse »* sur la page du quiz
— respecté. Mais rien n'exige que la réponse ait **déjà été lue**. Les trois
quiz restants (p. 6, 20, 38) ont leur réponse à la page suivante : ils
déflorent le récit au lieu de le réviser.

À ajouter : la réponse doit figurer dans les pages de la journée visée, situées
**avant** le quiz. Et aucun des mauvais choix ne doit apparaître ailleurs dans
le carnet.

---

## C. Décisions à rouvrir — avis, à trancher

Ces quatre points sont **conformes au contrat**. Je les signale parce qu'ils
m'ont fait trébucher à la lecture du carnet, pas parce qu'ils sont faux.

### C1. Le trait droit en pointillés pour le bateau

§ « Le trait des trajets » : bateau = ligne droite en pointillés. La convention
marche entre deux îles. Sur Barcelone → Cadix, elle trace une droite de
1 000 km **à travers l'Espagne**, et se lit comme un vol — d'autant plus que
l'avion, lui, a droit à une courbe. Même chose pour Cadix → Malaga et pour le
retour vers Marseille (p. 34, 40, 44).

Proposition : garder la droite sous un seuil de distance, suivre la côte
au-delà. Le coût est réel — il faut des points de passage en mer — mais le
générateur de cartes peut les tester contre les polygones de terre.

### C2. Les quatre titres d'encart

Décision documentée : varier le titre pour que le carnet ne répète pas le même
mot. Objection : « Infos », « Fun fact », « Culture générale » et « Le
saviez-vous ? » désignent le même objet, et le lecteur cherche une distinction
qui n'existe pas. Compromis possible : garder la rotation, mais sur deux titres
au lieu de quatre.

### C3. La réponse de quiz imprimée à l'envers

Décision documentée, « comme dans les pages de jeux ». Objection : à cette
taille le texte retourné se lit en deux secondes, et laisse une ligne grise sous
chaque quiz. Enjeu faible.

### C4. « Quiz rédigé par IA »

Décision documentée, et correctement limitée aux pages de quiz. Objection : sur
un objet souvenir, c'est la seule phrase du livre qui parle du produit et non du
voyage. Enjeu faible, mais il se pose.

---

## Ce qui tombe de ma revue précédente

Cette revue a d'abord été faite à partir du seul PDF, sans accès au dépôt.
Plusieurs livrables font double emploi et ne doivent pas être repris :

- **Une bibliothèque de 22 stickers SVG** — redondante avec les 44 dessins déjà
  importés dans `assets/stickers/`.
- **Un système de six gabarits de page** — le catalogue en compte déjà
  quatorze, mieux spécifiés.
- **Un validateur de payload** — `payloadValidator.ts` couvre déjà les
  capacités, les paragraphes, les photos par layout et les tailles d'étape.
  Seuls les contrôles B2 à B5 sont nouveaux.
- **Treize cartes SVG** avec route maritime côtière — utiles seulement si C1
  est tranché dans ce sens.

Ce qui reste : la mesure après rendu (B1), les quatre contrôles sémantiques
(B2 à B5), et le relevé des manquements ci-dessus.

---

## Vérifications faites

- Remplissage, vide intérieur et répartition de l'encre mesurés sur les
  52 pages rendues en image.
- Longueurs d'étape recalculées depuis le texte du PDF et comparées à
  `STEP_SIZES`.
- Présence de chaque réponse de quiz et de chaque leurre cherchée dans le texte
  intégral du carnet.
- Titres des quatorze encarts vérifiés contre la règle « jamais deux fois le
  même d'affilée » : conforme.
- Écarts entre encarts recalculés page à page.

---

## Trace de A1 — par où l'étape est passée

Deux chemins mènent au PDF.

**Le backend.** `jobs/structure.ts` appelle `validatePayload` (ligne 484) et
**lève une erreur** si le payload est invalide :

```ts
throw new Error(`Le carnet généré ne respecte pas le format attendu — ${details}`);
```

Une étape de 2 826 signes dépasse `EDITORIAL_LIMITS.stepMaxChars` et ne peut
pas franchir cette ligne.

**L'atelier.** `MemoBook Generator/public/`, environ 15 000 lignes, compose le
carnet (`structurerEtape`, `repartirRecit`, `preferenceEncart`, `placerQuiz`)
et appelle APITemplate directement. Il ne contient :

- aucun appel à `validatePayload` ni `assertValidPayload` ;
- aucune occurrence de `STEP_SIZES`, `stepMaxChars`, `2300`, `1440`, ni des
  tailles S / M / L / XL.

Le seul code partagé entre les deux composeurs est `photoRatio.ts`, recopié en
`public/ratio-photos.js` par `npm run ratio:build`. Le barème et le validateur
ne le sont pas.

**Ce que ça explique pour A2.** `structurerEtape` évalue trois découpages — le
nombre de pages naturel, **une page de plus**, une page de moins en corps
serré. Son commentaire est explicite : *« sur une page de plus — pour une étape
courte, c'est le scénario A »*. Étaler une étape courte sur deux pages n'est
donc pas un accident, c'est une stratégie de l'atelier. Elle contredit le
barème du backend, où S et M valent une page. **Les deux composeurs n'ont pas
les mêmes règles.**

**Ce que je n'ai pas pu établir.** Rien dans le dépôt ne prouve lequel des deux
chemins a produit ce PDF précis. Le raisonnement tient par l'absurde : passée
par le backend, l'étape du 24 novembre aurait levé une erreur. Soit elle vient
de l'atelier, soit elle s'est formée après la validation.

### Correction : le filigrane ne vient pas du gabarit

J'avais classé « REV » et « APITemplate.io — Page X of 52 » parmi les choses à
retirer du gabarit. C'est faux. Ces chaînes n'apparaissent **nulle part** dans
`index.html`, `style.css`, l'atelier ou le backend — la seule occurrence de
« REV » est fortuite, dans le base64 de `fonts.css`. Elles sont injectées par
APITemplate.io, vraisemblablement au titre du plan utilisé.

Le correctif est donc du côté du compte, pas du code. `docs/apitemplate.md`
n'en dit rien : une ligne y gagnerait.

### La décision à prendre

Ce n'est pas « corriger un bug » mais « décider qui fait autorité » :

1. **L'atelier appelle le validateur.** Il est en TypeScript côté backend,
   l'atelier en JS navigateur : il faudrait le générer, comme `ratio-photos.js`.
   Précédent existant dans le dépôt (`npm run ratio:build`).
2. **Tous les carnets passent par le backend**, l'atelier ne servant qu'à
   l'aperçu.
3. **Deux composeurs assumés**, avec le barème dupliqué — le plus coûteux à
   tenir dans le temps, et c'est la situation actuelle sans qu'elle ait été
   décidée.

---

## Ce qui a été fait — la piste 1

L'atelier appelle désormais le validateur du back-end, sur le modèle de
`npm run ratio:build`.

| Fichier | Rôle |
|---|---|
| `backend/scripts/build-payload-validator.ts` | génère le bundle depuis `payloadValidator.ts` |
| `MemoBook Generator/public/validateur-payload.js` | le bundle, 160 ko, **généré — ne pas éditer** |
| `backend/test/validateurPayloadAtelier.test.ts` | parité et péremption, 5 tests |
| `npm run validateur:build` | régénère ; `-- --check` vérifie seulement |

`app.js` appelle `ValidateurPayload.validatePayload(payload)` juste avant
`create-pdf` : les avertissements partent au journal, les erreurs lèvent, et
rien n'est envoyé. Même comportement que `jobs/structure.ts`.

**Le schéma est inliné à la génération.** `payloadValidator.ts` lit
`gpt_image_schema.yaml` sur le disque ; le navigateur n'en a pas. Un plugin
esbuild substitue le schéma déjà résolu au module de chargement. Il faut donc
régénérer après toute modification du YAML — le test le rappelle.

### Vérifié

- Parité **verdict par verdict** entre la source et le bundle sur sept
  payloads, pas seulement sur le refus.
- La borne est au bon cran : 2 300 signes passent, 2 301 non.
- Les quatre payloads réels du dépôt (`data.json`, `samples/layouts.json`,
  `samples/showcase.json`, `samples/plats.json`) passent **sans erreur** — le
  refus strict ne bloquera donc pas l'atelier sur les formes connues.
- Le test de péremption **échoue** quand le fichier est périmé, et
  `-- --check` sort en 1. Vérifié en altérant le fichier à la main.

### Un défaut corrigé au passage

`build-ratio-photos.ts` écrivait sa cible **dès qu'on l'importait** — or
`ratioPhotosAtelier.test.ts` l'importe pour appeler `construire()`. Son test de
péremption se comparait donc à un fichier qu'il venait d'écrire : il ne pouvait
pas échouer, et `ratio:build --check` ne tourne dans aucun workflow. Le fichier
n'avait pas dérivé, mais rien ne l'en empêchait. Les deux scripts gardent
maintenant leur effet de bord derrière une condition « lancé en script ».

### Éprouvé sur le moteur de l'atelier

`mise-en-page.js` ne touche ni au DOM ni au réseau : il se charge dans Node et
compose un carnet complet hors navigateur. Deux carnets y sont passés, puis
validés.

| Carnet | Étapes | Pages composées | Verdict |
|---|---|---|---|
| Cyclades — enregistrement d'atelier réel | 9 | 18 | **0 erreur**, 2 avertissements |
| Gaëlle — récits repris du PDF | 17 | 40 | **1 erreur** |

L'unique erreur sur le carnet de Gaëlle est exactement celle qu'on cherchait :

```
days[36] — 2826 caractères pour l'étape — maximum 2300 (taille XXL, trois pages).
```

C'est l'étape du 24 novembre, celle qui a produit les pages 49 à 51. La chaîne
tient donc de bout en bout : le composeur de l'atelier fabrique le payload, le
validateur branché le refuse, et il ne refuse rien d'autre — le carnet Cyclades
passe sans une erreur.

*Réserve :* les deux carnets ont été composés sans photos (`ratio: 0`), ce qui
exerce le découpage en pages et le barème, pas le placement des images. Les 40
pages de Gaëlle ne sont donc pas comparables aux 52 du PDF d'origine.

---

## Ce qui a été fait — le plancher (B1)

Le seul angle que le barème ne couvrait pas : vérifier la page **produite**,
pas le compte de signes qui l'a précédée.

| Fichier | Rôle |
|---|---|
| `backend/src/services/remplissage.ts` | la mesure et les bornes, sans dépendance |
| `backend/scripts/mesurer-remplissage.ts` | rend les pages, mesure, applique le plancher |
| `backend/test/remplissage.test.ts` | 38 tests, dont la calibration |
| `npm run plancher` | `-- --data`, `-- --profile`, `-- --rapport` |

Les pages sont capturées élément par élément (`.page`) avec Playwright, comme
`test/visual` — c'est le chemin de peinture de l'impression, sans faire entrer
poppler dans l'équation. À défaut du Chromium de Playwright, le script se
rabat sur le Chrome du poste : on mesure une surface, pas des pixels de
référence, et un contrôle qu'on saute ne sert à rien.

### Deux calibrations qui ont demandé une correction

**Le grain du papier.** Comparer pixel à pixel donnait 49 % de remplissage sur
une page blanche. La page est donc moyennée par blocs de 4 × 4, et le papier
estimé par le quartile haut des luminances de bloc. Un test fige cette
propriété : si elle tombe, la mesure est redevenue du bruit.

**Les pages de structure.** Le premier jet signalait le colophon du gabarit —
« Tout commence… par une feuille blanche », 2 % de remplissage. Il est vide par
construction. Les bornes ne s'appliquent donc qu'aux pages `page--day`, et les
doubles se forment par `page--gauche` suivie de `page--droite`, ce que le
gabarit sait déjà, plutôt qu'une arithmétique sur les numéros.

Le seuil de déséquilibre gauche/droite est passé de 55 à 65 % pour la même
raison : les pages saines du gabarit penchent déjà à 57-60 %, celles du carnet
de Gaëlle à 68-76 %. Un seuil qui sonne sur le cas normal finit ignoré.

### Deux gravités, et pourquoi

`samples/showcase.json` a deux pages à 20,3 et 21,4 % — maigres plutôt que
cassées. Bloquer dessus aurait laissé deux sorties : desserrer le seuil jusqu'à
ne plus rien attraper, ou retoucher un échantillon de référence pour verdir la
CI. Les deux sont mauvaises. (Le plancher est depuis descendu à 18 % et ne les
signale plus — § « Le plancher descend à 18 % » plus bas.)

Les bornes ont donc deux crans. **Bloquant** sous 15 % de remplissage ou
au-delà de 35 % de vide d'un seul tenant : huit des douze pages creuses du
carnet de Gaëlle y tombent, aucun échantillon du gabarit n'en approche.
**Signal** pour le reste — le déséquilibre gauche/droite et les doubles pages
n'arrêtent jamais la chaîne : ils relèvent du jugement éditorial.

`--strict` fait échouer sur les signaux aussi, `--rapport` ne fait jamais
échouer.

### Vérifié

- La mesure TypeScript confrontée à la mesure Swift qui a servi à l'audit, sur
  les mêmes pages du carnet de Gaëlle : **écart moyen 1,75 point**, et la
  colonne « vide intérieur » identique à 0,3 point près. L'écart maximum,
  8 points sur une page saturée de photos, vient du décodage JPEG — sans effet
  sur un plancher à 18 %.
- Les deux échantillons du gabarit sortent en 0 : `data.json` sans un écart,
  `showcase.json` avec un signal et aucun bloquant.

### Branché dans la CI

Étape « Plancher de remplissage » de `template-preview.yml`, après la
non-régression visuelle. C'est le bon endroit : ce workflow tourne déjà dans
le conteneur Playwright — Chromium et polices figées — et vient de rendre le
carnet deux fois. Le coût est nul. `backend/src/services/remplissage.ts` a été
ajouté à ses chemins de déclenchement.

`ci-backend.yml` aurait demandé d'y installer un navigateur pour rien.

### Le plancher descend à 18 %

Les deux pages maigres de `samples/showcase.json` ont été jugées acceptables :
le plancher passe donc **sous** elles. Reste à savoir de combien, et la mesure
le dit elle-même.

**Le chiffre bouge avec la teinte du papier.** La même page, le même moteur,
seul le profil change :

| Page de `showcase.json` | profil `print` | profil `preview` | écart |
|---|---|---|---|
| p. 4 | 20,3 % | 21,7 % | +1,4 pt |
| p. 5 | 21,4 % | **31,5 %** | **+10,1 pt** |
| p. 6 | 38,6 % | 41,6 % | +3,0 pt |
| p. 7 | 42,2 % | 41,3 % | −0,9 pt |
| p. 8 | 73,6 % | 72,8 % | −0,8 pt |
| p. 9 | 54,2 % | 53,3 % | −0,9 pt |

Le papier étant estimé comme le ton dominant de la page, une page portant un
grand aplat très clair change de camp quand le fond passe du blanc au crème.
S'ajoute l'écart déjà mesuré entre la mesure TypeScript et la mesure Swift de
l'audit : **1,75 point en moyenne**.

Un plancher à 20 % tiendrait 0,3 point sous la plus basse lecture d'une page
qu'on accepte : son verdict dépendrait du profil de rendu. **18 % est le plus
haut plancher qui passe sous chaque page acceptée de plus que l'écart mesuré.**

**Ce que ça coûte, vérifié en rejouant les mesures du carnet de Gaëlle dans
`verifierPlancher`** — dix pages de contenu sous 22 % :

| Page | Remplissage | Vide int. | Bas vide | Plancher 22 % | Plancher 18 % |
|---|---|---|---|---|---|
| 11 | 7,8 % | 55,8 % | 5,8 % | bloquant ×2 | bloquant ×2 |
| 17 | 9,7 % | 54,4 % | 5,5 % | bloquant ×2 | bloquant ×2 |
| 16 | 14,1 % | 35,0 % | 6,6 % | bloquant | bloquant |
| 21 | 14,1 % | 47,4 % | 6,6 % | bloquant ×2 | bloquant ×2 |
| 7 | 15,2 % | 45,3 % | 6,6 % | bloquant (vide) | bloquant (vide) |
| 45 | 15,3 % | 42,0 % | 6,6 % | bloquant (vide) | bloquant (vide) |
| 10 | 16,6 % | 31,0 % | 6,6 % | signal ×2 | signal ×2 |
| 12 | 18,6 % | 10,6 % | 4,7 % | signal | **plus rien** |
| 29 | 20,4 % | 2,6 % | **53,3 %** | signal | **plus rien** |
| 39 | 21,2 % | 32,5 % | 6,6 % | signal ×2 | signal (vide) |

**8 sur 10 au lieu de 10 sur 10.** Aucun bloquant perdu. Les deux pages qui
passent sont celles que le remplissage seul départageait, et c'est justement la
bande où il est le moins fiable.

La page 29 n'est pourtant pas défendable : sa **moitié basse est vide à 53 %**.
`basDePageVidePct` la mesure déjà, à chaque page, et aucune règle ne la lisait.
C'est l'objet de la section suivante.

### La borne de bas de page

Le remplissage dit **combien** d'encre porte la page. Le vide intérieur dit si
elle est **trouée**. Ni l'un ni l'autre ne dit qu'elle **s'arrête en route** —
c'est le cas de la page 29, et c'est précisément ce que descendre le plancher a
laissé filer.

**La mesure s'y prête mieux que le remplissage.** Le remplissage est une
surface, donc sensible à la teinte du papier : il bouge de 1,4 à 10 points
entre les profils `print` et `preview`. Le bas de page vide est géométrique —
la hauteur sous la dernière rangée qui porte du contenu. Sur les dix pages de
`showcase.json` mesurées dans les deux profils, il ne dérive que de **0,5 point
au maximum**. Un creux de deux points suffit donc à poser une borne, là où le
plancher en demandait quatre.

**Deux crans, posés dans les creux de la distribution.** Relevé sur les quatre
échantillons du dépôt, planches de photos exclues, le bas de page vide d'une
page d'étape saine ne dépasse pas **21,3 %** (p.4 de `showcase.json`). Sur les
cinquante-deux pages du carnet, le groupe normal plafonne à 23 %, puis la
page 51 monte à 27 % et la 29 à 53,3 %. Entre 23 et 53, il n'y a rien.

| | Borne | Ce qu'elle attrape |
|---|---|---|
| signal | 25 % | p.51 du carnet (27 %) |
| bloquant | 45 % | p.29 du carnet (53,3 %) |

**Une planche de photos ne se juge pas là-dessus.** La p.24 de
`samples/layouts.json` laisse 31,5 % de hauteur vide sous sa photo, la p.26
40,6 % : les deux sont justes, une planche n'a rien à dire sous sa dernière
image. Le gabarit les marque déjà d'une classe, `page--photos` ; la règle la
lit et les exempte. Sans cette exemption, elle aurait sonné sur six pages du
catalogue de layouts, et un contrôle qui sonne sur le cas normal finit ignoré —
c'est le même raisonnement que pour le seuil de déséquilibre passé de 55 à
65 %.

C'est la seule règle qui regarde la classe au-delà du rôle. Le remplissage, lui,
continue de juger les planches : une planche qui mesure vide l'est vraiment.

### Vérifié (bas de page)

- Les quatre échantillons du dépôt : **aucune anomalie de bas de page**, y
  compris `layouts.json` et ses six planches.
- Les cinquante-deux pages du carnet rejouées dans `verifierPlancher` :
  **deux anomalies**, la p.29 en bloquant et la p.51 en signal.
- Le bilan sur les dix pages creuses du carnet remonte de **8 sur 10 à 9 sur
  10**, et la p.29 passe de *signal* (ancien plancher à 22 %) à **bloquant** :
  elle est mieux prise qu'avant le changement de plancher. Seule la p.12
  échappe encore — 18,6 % de remplissage étalés sans trou ni bas vide, le cas
  que cette mesure ne sait pas distinguer d'une page simplement sobre.

### Une planche se mesure à la géométrie

La fragilité notée ci-dessus a été chiffrée, puis corrigée.

**Chiffrée d'abord.** Une page entièrement couverte par un dégradé vertical,
en faisant varier l'écart de luminance entre son haut et son bas :

| Amplitude | 40 | 24 | 16 | 12 | **8** | 0 |
|---|---|---|---|---|---|---|
| Remplissage mesuré | 67,7 % | 48,5 % | 34,7 % | 21 % | **0 %** | 0 % |

En dessous d'une dizaine de niveaux d'écart sur toute la hauteur, la page tombe
à zéro — sous le plancher dur de 15 %, donc **bloquante**, alors qu'elle est
pleine. Et le grain ne rattrape rien : le moyennage par blocs qui protège du
grain du papier protège aussi la photo lisse d'être vue. Il faut **±16 de
variation pixel à pixel** pour que l'aplat redevienne visible (±14 rend 1,6 %,
±18 rend 56,7 %).

**Corrigée ensuite.** « Cette page est-elle couverte ? » n'est pas une question
de pixels mais de mise en page, et le DOM la connaît exactement. Pour une
planche — et pour elle seule — les trois mesures de page viennent désormais de
l'**union des rectangles** de `.mb-photo` et `.mb-photowall__header`, découpée
sur les arêtes des rectangles : exact, sans grille d'approximation, et sans
double compte quand deux tirages se chevauchent. Les pages de récit gardent la
mesure optique, qui est la bonne pour elles.

`.mb-photo` est aussi la classe du post-it de fun fact qui prend la place d'une
photo (`mb-photo--fun-fact`), donc un seul sélecteur suffit. Les stickers et le
tracé pointillé n'en sont pas : ils se posent **dans** le blanc que laissent les
photos, et les compter reviendrait à dire qu'une page décorée est une page
pleine.

**Ce que ça change, mesuré sur les planches du dépôt :**

| Page | À l'encre | À la géométrie | Nature |
|---|---|---|---|
| `layouts` p.26 | 39,2 % | **100 %** | photo pleine page |
| `layouts` p.19 | 73,5 % | 86,7 % | planche |
| `layouts` p.20 | 79,0 % | 81,7 % | planche |
| `layouts` p.22 | 82,0 % | 83,6 % | planche |
| `layouts` p.23 | 55,0 % | 57,2 % | planche |
| `layouts` p.24 | 36,6 % | 37,6 % | album, deux tirages inclinés |
| `showcase` p.8 | 73,6 % | 82,5 % | planche |

La p.26 est le cas qui comptait : 39,2 % relevés sur une page couverte à 100 %.
Les autres gagnent quelques points — l'encre sous-estimait partout, sans
jamais mentir au point de déclencher quoi que ce soit.

**Une approximation assumée.** `getBoundingClientRect` rend la boîte
**alignée sur les axes** : un tirage incliné est donc compté un peu plus large
qu'il n'est. Mesuré sur la p.24 de `layouts.json`, qui porte deux tirages
inclinés, l'écart est de **1 point** (36,6 % à l'encre, 37,6 % à la géométrie).
Rien qui justifie de projeter les quatre coins.

**La règle de bas de page continue d'exempter les planches**, et ce n'est pas
une question de mesure : une planche n'a rien à dire sous sa dernière image,
que ce vide soit relevé à l'encre ou à la géométrie. La p.24 laisse 32,8 % de
bas vide à la géométrie — un chiffre juste, sur une page juste.

### Le plafond de double page, recalibré

Le relevé est sans ambiguïté. Sur les quatre échantillons, **toutes** les
doubles au-dessus de l'ancien plafond de 55 % portent une planche de photos :

| Double | Moyenne | Pages | |
|---|---|---|---|
| `showcase` 7-8 | 62,4 % | 42,2 / 82,5 | planche à droite |
| `layouts` 19-20 | 84,2 % | 86,7 / 81,7 | planches des deux côtés |
| `layouts` 21-22 | 55,0 % | 26,3 / 83,6 | planche à droite |
| `layouts` 25-26 | 63,5 % | 27,0 / 100 | planche à droite |

Sans planche, la double la plus dense du dépôt est à **46,5 %**.

Le plafond ne mesurait donc pas une densité excessive : **il punissait un
layout du gabarit.** Une photo pleine page face à une page de récit est une
double voulue — « une photo exceptionnelle en pleine page, une fois par
chapitre au plus » — et depuis que les planches sont mesurées à leur vraie
couverture, toute double qui en porte une dépasse mécaniquement.

**Trois changements, tous dans le même sens :**

1. **Le plafond ne juge plus une double qui porte une planche.** Même
   raisonnement que pour le bas de page : la densité d'une planche est sa forme,
   pas son défaut.
2. **L'écart entre doubles ne la juge pas non plus, et l'enjambe.** Une planche
   *est* une rupture de rythme, c'est sa fonction ; la double suivante se
   compare à la dernière double de récit. Sans cela, les doubles qui encadrent
   les planches de `layouts.json` accusaient jusqu'à 52 points d'écart.
3. **Le plafond passe de 55 à 60 %** pour les doubles qui restent jugées. La
   plus dense sans planche est à 46,5 % dans les échantillons et à **54,7 %**
   dans le carnet de Gaëlle (double 14-15, 59,3 / 50,0 : dense mais saine).
   55 ne lui laissait que trois dixièmes de marge, pour une mesure qui dérive
   de plusieurs points selon le profil.

**Le plancher des doubles, lui, s'applique à tout le monde.** Une planche sous
28 % est une planche vide, et c'est un vrai défaut.

**Ce que ça donne :**

| Échantillon | Avant | Après |
|---|---|---|
| `data.json` | 0 | 0 |
| `plats.json` | 0 | 0 |
| **`showcase.json`** | 1 signal | **0** |
| `layouts.json` | 7 signaux | 4 signaux |

`showcase.json` sort à zéro — c'est le dernier des trois signaux qui avaient
lancé cette série. Les quatre signaux restants de `layouts.json` ne sont plus
des doubles : une page maigre, son trou, et deux déséquilibres gauche/droite.
C'est une fixture écrite à la main pour exercer des layouts, pas un carnet
composé, et la CI ne la rend pas.

**Sur le carnet de Gaëlle, rien ne change** : ses deux doubles denses restent
signalées (18-19 à 64,5 % et 32-33 à 62,5 %). Faute de classes CSS sur un PDF,
toutes ses pages sont relues comme du récit — la lecture prudente. La 18-19 est
pourtant 29,2 / **99,8** : sa page de droite est une photo pleine page, et un
carnet composé par l'atelier l'exempterait.

### Un sticker ne remplit pas le bas d'une page

Défaut trouvé en relisant les signaux du carnet de Gaëlle recomposé, et il
portait sur la borne de bas de page elle-même.

Cinq pages y partagent le gabarit `layout_recit_photo` et portent 414 à 559
signes pour une capacité de 860. Trois étaient signalées à **29,9 %** de
hauteur vide ; une quatrième mesurait **6,1 %**. Le rendu des deux côte à côte
ne montrait aucune différence : même texte court, même photo s'arrêtant aux
deux tiers, même tiers bas blanc. La seule chose qui les séparait était une
**rose des vents** posée en bas à gauche de la page 23.

| Page | Avant | Après | Décor |
|---|---|---|---|
| 14 | 29,9 % | 29,9 % | aucun |
| 22 | 29,9 % | 29,9 % | aucun |
| **23** | **6,1 %** | **29,9 %** | sticker en bas à gauche |
| 27 | 7,1 % | 7,1 % | (grande photo : vide réel) |
| 32 | 29,9 % | 29,9 % | aucun |

`basDePageVidePct` comptait un autocollant comme du contenu. Les trois pages
signalées n'étaient donc pas les trois mauvaises : c'étaient les trois où
aucun sticker n'avait atterri. Le message de la règle dit « allonge le récit,
donne-lui une photo de plus » — c'est de substance qu'elle parle, pas de décor.

**Les deux mesures de vide se lisent désormais sur la page sans son décor**
(`.mb-sticker` et `.mb-path`), capturée une seconde fois avec
`visibility: hidden` — et non `display: none`, qui recomposerait la page et
ferait mesurer autre chose que ce qui s'imprime. La seconde capture n'est
prise que sur les pages qui portent effectivement un décor.

**Le remplissage et le penchant, eux, restent lus sur la page entière** : un
sticker occupe bel et bien la place qu'il prend. Il ne comble simplement pas
un vide.

Effet mesuré : le carnet recomposé passe de 7 à 8 signaux — la quatrième page
du même genre cesse d'être masquée. Les quatre échantillons du dépôt sont
inchangés.

### Un sticker ne couvre pas un encart

Défaut trouvé sur le carnet **imprimé** — la V2 à 12 étapes, 38 pages —, et
qu'aucune des six bornes ne pouvait voir : un sticker posé sur du texte
*ajoute* de l'encre.

Page 31, le post-it « Le saviez-vous ? » se lit *« Le C Club organise des
spectacles avec des tubes célèbres, créant une ambiance festive chaqu… »*. La
fin de la phrase disparaît sous un appareil photo. Le carton blanc de la carte
continue bien en dessous : rien ne déborde, c'est le sticker qui recouvre.

**La protection existait déjà, et il lui manquait deux branches.** Dans
`placesSticker`, chaque branche qui propose une place en bas vérifie d'abord
`!plan.encart` — `story_opener`, `story_facts`, `recit_photo`,
`recit_deux_photos`, `photos_en_tete`, `story_full`, `hero_top`. Deux ne le
faisaient pas :

| Branche | Places proposées | Garde |
|---|---|---|
| page de récit à bande de photos | `band-left/right`, `band-top-*` | **manquante** |
| planche de photos | `bottom-*`, `top-*`, `band-*` | **manquante** |

Or ce sont exactement les cas où l'encart prend un emplacement **dans la
bande** (`caseEncart`). Le sticker `band-right` se pose à 12 pt du bas et
10 pt du bord, en `z-index: 3` : pile sur la carte.

Les deux branches ont désormais la garde. Pour une planche, elle retire toutes
les places : une planche n'est faite que d'emplacements, et l'encart en prend
un, donc aucun coin n'est sûr — une page de récit garde au moins la place du
titre, en haut, hors d'atteinte.

La garde est volontairement plus large que nécessaire : savoir si le coin
extérieur est libre demanderait de suivre le rang de l'emplacement et le sens
de la bande. Un décor en moins ne coûte rien ; une phrase coupée coûte le fun
fact. Mesuré sur une composition de six étapes à quatre photos : **un sticker
en moins sur douze**.

### Reste à faire

Rien sur le remplissage. Les contrôles ouverts par cette revue sont posés,
calibrés sur les deux carnets, et les quatre échantillons du dépôt passent.

### Ce que j'ai retiré de cette liste

J'y avais mis l'avertissement « nombre impair de pages », en le soupçonnant
d'être mal calibré parce qu'il se déclenche sur presque chaque étape des
quatre échantillons du dépôt. Vérification faite, il a raison et moi tort :

| Payload | Entrées | Avertissements « impair » |
|---|---|---|
| `data.json` | 3 | 3 |
| `samples/showcase.json` | 6 | 4 |
| `samples/layouts.json` | 22 | 10 |
| `samples/plats.json` | 3 | 3 |
| **carnet Cyclades, composé par l'atelier** | **9 étapes → 18 pages** | **0** |

Les échantillons sont des fixtures écrites à la main pour exercer des layouts,
pas des carnets composés : ils ne respectent pas la parité, et l'avertissement
le dit. Sur une vraie composition, il ne dit rien. Il n'y a donc rien à
recalibrer, et rien ne noiera le journal de l'atelier.

## La page moignon de la V3 (06/12/2026)

Le carnet régénéré sur le découpage par les dates annoncées (V3, 40 pages) tient
la mesure : 37,3 % de remplissage moyen, trente-trois pages de contenu sur
trente-huit au-dessus de 30 %, et chaque étape sur un nombre pair de pages. Une
page tombe hors de tout : la **p.25**, fin de l'étape « La vieille Lisbonne à
pied », à **8,8 % de remplissage et 66,8 % de hauteur vide** sous le dernier mot
— neuf lignes de texte en haut, rien d'autre. Les deux règles écrites la veille,
`plancher` et `bas-de-page`, la refusent toutes les deux, en bloquant.

### D'où elle venait

Pas du découpage du texte, et pas du nombre de pages : l'étape fait 1750 signes
en neuf paragraphes, avec quatre photos. Reproduite dans `composerJours`, elle
donne cinq structures possibles à quatre pages, et le composeur a pris la pire :

| Structure | Coût | Pages de récit sans image |
|---|---|---|
| 3 pages de récit (442 / 644 / 662 signes) + 1 planche | **8** | 0 |
| 4 pages de récit (297 / 491 / 542 / 417 signes) | **40** | 2 |

Le coût était calculé juste. Il n'était simplement jamais lu : l'alternance des
scénarios A et B — la règle de variété de LAYOUT_KB § « Structure d'une étape »
— filtrait les candidats **avant** le tri par coût, et pour la première étape
d'une situation elle impose A. A, ici, c'est la quatrième page de texte nu.

### Ce qui a changé

L'alternance n'arbitre plus qu'entre des structures comparables : celles qui ne
coûtent pas une page de récit sans photo de plus que la meilleure
(`COUT_SANS_PHOTO`, `structurerEtape`). Quand les deux scénarios se valent, la
variété joue comme avant — le test qui la vérifie sur trois étapes courtes passe
sans changement. Quand ils ne se valent pas, c'est le coût qui tranche.

L'étape de Lisbonne sort désormais en trois pages de récit pleines, chacune avec
sa photo, suivies d'une planche. Le défaut est propre à l'atelier : le composeur
du backend n'a pas d'alternance de scénarios.

### Reste ouvert

La bande blanche entre le texte et le bandeau photo — p.9, p.28 et p.35 de la V3,
comme les p.22, p.23 et p.31 de la V2. Signalée par `vide-interieur` et
`bas-de-page`, jamais corrigée : c'est un problème de hauteur de bandeau, pas de
structure d'étape.

## La bande blanche sous le récit (06/12/2026)

Les p.9 et p.35 de la V3 ouvrent un blanc d'un seul tenant entre la dernière
ligne du récit et le haut des photos — 23,4 % et 19,3 % de la hauteur, contre
4,9 % sous les images. `vide-interieur` les signale ; c'est le même défaut que
les p.22, p.23 et p.31 de la V2.

### Deux choses qui n'en faisaient qu'une

Le gabarit sait déjà placer une bande de photos. `.page__content--bande` pose
une cale (`::after` à marges automatiques) qui partage le blanc restant : un
tiers au-dessus des photos, deux tiers au-dessous. Mesuré sur le carnet
composé, elle tient : 4,1 / 7,8 %, 12,8 / 25,1 %, 7,9 / 15,4 % — toujours le
rapport de un à deux.

Mais la cale était posée **sur `bande_max`**, qui dit tout autre chose : que les
photos peuvent être pesées à leur format et la bande grandie (`bandeAjustee`).
Or `bandeAjustee` renvoie `null` dès qu'une photo est une photo de groupe —
elle ne se rogne pas, à juste titre. La page perdait donc *aussi* la cale, la
bande retombait sur son `margin-top: auto`, collée en bas de feuille, et tout le
blanc s'ouvrait d'un bloc sous le récit.

Vérifié en retirant `bande_max` du carnet composé, page par page :

| | avec `bande_max` | sans |
|---|---|---|
| blanc au-dessus de la bande, au pire | 12,8 % | **26,5 %** |
| blanc au-dessous | 25,1 % | 4,9 % |

### Ce qui a changé

La cale ne dépend plus que d'une chose : la page porte-t-elle une bande. Les
poids et la croissance restent conditionnés à `bande_max`, donc une photo de
groupe n'est toujours pas rognée — elle garde simplement sa place dans la page.

Sur le carnet aux bandes non pesées, les deux signalements `vide-interieur`
(22,3 % et 24,9 %) disparaissent, et le pire blanc au-dessus tombe de 26,5 % à
10,6 %. Sur `samples/layouts.json`, les pages 11, 12 et 13 passent de 6,1 /
10,2 / 8,1 % de vide intérieur à 3,6 / 4,6 / 4,1 %. Les pages déjà pesées ne
bougent pas d'un point.

### Ce que ça ne corrige pas

Deux voisins, séparés par cette mesure et laissés ouverts :

- **La zone flottante** (`.mb-day__floats`) épingle sa photo à `bottom: 30pt`,
  quelle que soit la place laissée par le récit : p.24 du carnet composé, 22,8 %
  de vide intérieur. Même symptôme, autre gabarit.
- **`layout_recit_photo`** s'arrête en route : son bloc fait la hauteur de son
  texte, et le bas de la feuille reste nu — exactement 29,9 % sur les p.14, 22,
  23 et 32 du carnet composé, et la p.28 de la V3. Ce n'est pas un problème de
  calage mais de choix de gabarit : 486 signes sur une page qui en tient 860.

## La zone flottante, et ce que la mesure a démenti (06/12/2026)

### Ce que la p.28 de la V3 n'était pas

Je l'avais annoncée comme un mauvais choix de gabarit : `layout_recit_photo`
posé sur 486 signes alors qu'il en tient 860, à corriger par un plancher de
signes dans `recitPhotoAdmis`, côté composeur. **C'était faux**, et la mesure
l'a montré avant qu'une ligne soit écrite.

Les cinq pages concernées du carnet composé portent toutes une photo **3:4
portrait** (1200 × 1600 ou 1950 × 2600). Le même contenu, passé par chaque
gabarit atteignable :

| gabarit | rognage de la photo | remplissage | vide int. | bas vide |
|---|---|---|---|---|
| `layout_recit_photo` (actuel) | 32 % ✓ | **33,6 %** | 2,5 % | 24,4 % |
| `layout_hero_top` | **43 %** ✗ | 54,3 % | 2,0 % | 7,1 % |
| `layout_story_facts` | — | 26,8 % | 14,7 % | 7,6 % |
| `layout_story_opener` | — | 26,7 % | 14,7 % | 7,6 % |

`hero_top` remplirait le mieux, mais il couperait 43 % de l'image — au-delà du
plafond d'un tiers que le dépôt s'impose, et `recitPhotoAdmis` a raison de le
refuser. Les deux replis réellement atteignables sont **moins** remplis que le
gabarit actuel. Un plancher de signes aurait donc fait passer ces pages de
33,6 % à 26,8 % de remplissage.

L'autre voie — agrandir la photo contournée pour qu'elle descende plus bas —
ne marche pas non plus : son emplacement fait 42 % × 290 pt, soit un format de
0,505, et la grandir en hauteur seule accentue le rognage. La grandir aussi en
largeur le garderait constant, mais ramènerait la colonne de texte à ~150 pt,
une vingtaine de signes par ligne. Gain mesuré : 24 % → 18 % de bas vide,
contre une colonne illisible.

`layout_recit_photo` sur texte court reste donc en l'état, et c'est le moins
mauvais choix. Une note : sur le carnet complet ces pages mesurent 29,9 % de
bas vide, mais la même page rejouée seule en donne 24,4 % — sous la borne.
L'écart n'est pas expliqué.

### Ce qui, en revanche, se corrigeait

La zone flottante (`.mb-day__floats`) absorbait toute la hauteur que le récit
laissait, et ses enfants sont posés contre son bas (`bottom: 24pt` pour la
carte, `bottom: 30pt` pour la photo). Sur un récit court, elle s'étirait donc
jusqu'en bas de feuille en emportant la photo, et le blanc s'ouvrait d'un bloc
entre le texte et l'image.

Elle prend maintenant la hauteur de ce qu'elle porte — la photo, les 30 pt sous
elle, 18 pt au-dessus — et le blanc restant se partage à parts égales de part
et d'autre. Ce qui descend en pied de page y est toléré jusqu'à 25 %, contre
18 % pour un vide intérieur.

| | avant | après |
|---|---|---|
| p.24 du carnet composé, vide intérieur | **22,8 %** | plus de signalement |
| pages de repli (`story_facts`, `story_opener`) | 14,7 % | **8,1 %** |
| leur bas de page | 7,6 % | 14,2 % |

Sans photo, la zone garde l'ancien comportement : elle ne porte que la carte
fun fact, posée contre son bas, et lui donner la hauteur d'une photo absente
remonterait la carte au milieu de la feuille.

Le carnet composé passe de huit à sept signalements. Les quatre `bas-de-page`
restants sont les pages à récit contourné ci-dessus, et les trois `equilibre`
sont une autre affaire — l'encre penche à droite quand la photo y est seule.
## Deux photos par bande, pas trois (06/12/2026)

Hugo, sur deux pages de la V3 et une maquette faite à la main : « la
proportion des images n'est pas terrible… tu as beaucoup de place, n'hésite
pas à agrandir les photos ». La maquette montre deux grandes images qui
remplissent la moitié basse de la page.

### Pourquoi les photos étaient petites

La colonne fait 349 pt. `photosParPageDeRecit` en mettait trois dès que
l'étape n'était pas surtout en paysage, en raisonnant sur le **rognage** —
trois colonnes étroites coupent une photo en largeur de 58 %, une portrait
non. C'est juste, et ça ne dit rien de la **taille** des images.

Mesuré sur une page du carnet composé, à colonne égale :

| | largeur de chaque photo | bande plafonnée à |
|---|---|---|
| trois cases | 156 pt | 229 pt |
| **deux cases** | **217 pt** | **310 pt** |

Près du double dans chaque dimension, quatre fois la surface.

### Deux fausses pistes, écartées par la mesure

**Monter le plafond de la bande à trois.** `bandeAjustee` l'arrête à la
hauteur où les photos se rogneraient de plus d'un quart ; le dépôt tolère un
tiers, donc il y avait du jeu. Rendu à 256 pt : les images ne s'élargissent
pas, elles se font trancher — l'enseigne coupée, la carte réduite à une
lanière. C'est la largeur qui manque, et seule une case de moins la donne.

**Pénaliser la bande à trois dans le calcul de coût.** Aucun effet, et la
raison vaut d'être notée : `structurerEtape` retient d'abord le **nombre de
pages minimum**, et ne compare les coûts qu'à nombre de pages égal. Déplacer
une photo vers une planche ajoute une page, donc ces candidats sont éliminés
avant d'être jugés. Les grandes photos se paient en pages ; il n'y a pas de
contournement.

### Ce qui a changé, et ce que ça coûte

Deux photos par bande de récit. Le **trio** échappe à la règle : une page de
suite assez courte pour lui garde droit à trois images, parce qu'une grande
photo en tête et deux dessous remplit sa page là où trois colonnes égales la
rétrécissent. Si le trio ne prend finalement pas — rognage —, la page retombe
sur une bande serrée et `COUT_BANDE_SERREE` le dit.

Mesuré sur cinquante étapes synthétiques (400 à 1800 signes, 2 à 9 photos,
avec et sans encart) :

| | avant | après |
|---|---|---|
| bandes à trois colonnes | 8 | **0** |
| trios | 4 | 4 |
| photos posées | 240/240 | 240/240 |
| pages | 152 | **160** |

Aucune photo écartée : la troisième part sur les planches de fin d'étape, dont
les emplacements sont plus grands encore. Le carnet s'allonge de 5 %, et c'est
le prix accepté.

Effet de bord voulu : à deux photos, `placeEncart` pose le fun fact **sur la
page** plutôt que dans une case de la bande, qui aurait repris aux images la
largeur qu'on vient de leur donner.

### Deux tests à remettre d'aplomb

Les trois tests du trio passaient six photos ; ils en passent cinq, et
vérifient exactement les mêmes choses — trio portrait, paysage en bas, côtés
qui alternent. Et le garde-fou « carnet visé à 40 pages » exigeait que le
carnet **sans** cible fasse moins de 35 pages, pour prouver que la cible le
rallonge ; il en fait 41, donc déjà dans la fourchette. La cible des paliers
50 et 75 passe à 55, pour que le rembourrage reste surveillé.

## V4 — l'avion sur la croisière

Hugo, 07/12/2026 : « ya des sticker d avions ». Le carnet de Gaëlle est une
croisière : Marseille, Savone, Barcelone, Gibraltar, Lisbonne, Cadix, Malaga,
sur le Costa Fascinosa. Deux de ses douze titres d'étape sont
« **Embarquement** sur le Costa Fascinosa » et « **Escale** à Savone ».

`famillesDe` donne la **force 2** — le lien le plus fort après un sticker
découpé dans une photo — à un mot déclencheur trouvé dans le titre ou le lieu.
Or `escale` appartenait à la famille `avion` et `embarquement` à la famille
`billet-avion`. Les deux étapes tiraient donc l'aviation **avant tout le
reste**, et le paquebot partait en avion :

```
 2. Embarquement sur le Costa Fascinosa  -> billet-avion
 3. Escale à Savone                      -> avion
```

Ce sont des mots de mer autant que des mots d'avion ; ils sortent des deux
familles. Il reste `avion`, `aeroport`, `decollage`, `atterrissage`, `en vol`,
`billet d avion`, `carte d embarquement`, `check in`,
`enregistrement des bagages` — aucun ambigu, et un vrai vol avec escale garde
son avion par « aeroport » ou « en vol ». Les deux étapes retombent sur le
repli générique (appareil photo, carte postale, boussole, globe, repère,
carte).

`stickers.json` est généré depuis `source.json` par
`backend/scripts/preparer-stickers.ts`, qui réclame les PNG bruts de Notion.
Les mots déclencheurs ne tiennent à aucune image : les deux fichiers sont
corrigés à la main, du même retrait, et le script redonnera le même index.

### Quatre familles de mer

La bibliothèque avait dix-neuf familles et **pas une seule maritime** — ni
bateau, ni port, ni ancre. Une croisière n'avait donc rien de thématique à
poser : onze de ses douze étapes tombaient sur le repli générique. Hugo,
07/12/2026 : « peut tu creer des sticker maritime dans ce cas ».

Quatre dessins au trait, écrits en chemins vectoriels dans
`assets/stickers/dessins/` : **paquebot**, **ancre**, **phare**, **bouée de
sauvetage**. Le registre est celui de la famille `trait` déjà là (le panneau
de plage, les tongs, le cocktail) : contour d'encre noire, cœur blanc. Ce ne
sont pas les crayons de couleur de la famille `dessin` — le README dit que
les trois styles se mêlent dans un carnet.

Ils ne viennent pas de la base Notion, et ce ne sont pas des images générées :
`preparer-stickers.ts` accepte désormais, en plus d'un `notion`, un `dessin`
— un SVG du dépôt, rastérisé à 520 px. Sans `--brut`, les stickers de Notion
se reprennent **tels quels** plutôt que d'être re-rognés : un second rognage
leur mangeait un pixel de bord et faisait bouger dix-sept images qui
n'avaient rien demandé.

Mesure sur le texte de la V3, mots entiers :

| famille | occurrences dans le carnet |
|---|---|
| `bateau` (bateau, croisiere, en mer, port, quai, navire) | **31** |
| `phare` | 2 |
| `ancre`, `bouee` | 0 |

Et « Journée en mer vers Marseille » porte « en mer » dans son **titre** :
cette étape-là tire le paquebot en force 2, le lien fort, vérifié titres
seuls. Les autres le tireront par leur récit, en force 1.

`escale` et `embarquement` restent sans famille. Ils n'ont pas changé de
camp : ils sont ambigus dans les deux sens, et un paquebot sur une escale
d'avion serait la même faute à l'envers.

## B4 — élargir les moyens de transport (07/12/2026)

Le vocal demande un tracé par moyen de transport : la marche en pointillés, le
rail à part, le bateau qui contourne les terres, la voiture qui suit les
routes, une icône à mi-chemin. Avant d'en dessiner un seul, un obstacle :
`voyage.js` ramenait **tout** à trois classes.

```js
const MODES = ["avion", "bateau", "terre"];
// train|bus|voiture|scooter|velo|pied|marche|taxi|metro|tram|moto|route -> "terre"
```

À pied, en train et en voiture, c'était la même droite pleine. Ce n'était donc
pas un réglage de style : il fallait d'abord nommer les choses.

### Deux niveaux plutôt qu'un

Le **mode** devient précis (`avion`, `bateau`, `train`, `voiture`, `bus`,
`velo`, `pied`, `metro`, et `terre` quand le récit n'en dit pas plus) ; la
**famille de tracé** reste à trois valeurs, `Voyage.familleDe`. C'est elle qui
porte ce qui ne doit pas bouger : les kilomètres de la quatrième comptent 1,3
fois le vol d'oiseau pour toute la famille `terre`, qu'on y aille à pied ou en
car. Un test le fixe mode par mode — c'était le vrai risque du
remaniement, pas le dessin.

Un mot qu'aucune règle ne reconnaît ne devient pas `terre` par défaut : il
vaut mieux ne rien dire du trajet que le dire faux.

### Deux fautes que la sonde a prises

Écrites, pas trouvées par relecture : `/ter\b/` mordait la fin de
« scoo**ter** », et « camping-car » gardait son tiret, donc tombait sur
`car\b` et devenait un bus. Les deux allaient au bon endroit par accident de
famille (`terre`), et auraient donné un trait faux.

### Ce qui se voit, et ce qui ne se voit pas encore

| mode | trait |
|---|---|
| avion | courbe, pointillés serrés `1.4 1.8` — inchangé |
| bateau | droite, pointillés `2 2` — inchangé |
| train | droite, longs tirets `3.2 1.2` — **nouveau** |
| velo | droite, tirets moyens `1.6 1.4` — **nouveau** |
| pied | droite, pointillés courts `0.6 1.2` — **nouveau** |
| voiture, bus, metro, terre | droite pleine |

La voiture, le car et le métro gardent la droite pleine : tant qu'on ne sait
pas suivre les routes, un trait plein ment moins qu'un pointillé inventé.

### Les six endroits qui devaient rester d'accord

`voyage.js` (classement, familles, kilomètres), `carte.js` et `mapSvg.ts` (les
deux moteurs de carte, gardés identiques par `carteAtelier.test.ts`),
`couverture.js` (la carte de quatrième, à une échelle plus fine),
`gpt_image_schema.yaml` (l'`enum` du payload, d'où `validateur-payload.js` est
régénéré) et l'invite d'analyse d'étape de `partage.js`, qui dit au modèle
quels modes rendre.

### Ce que ça ne fait pas

Rien des trois morceaux coûteux : pas d'icône à mi-chemin, pas de contournement
des terres pour le bateau, pas de suivi des routes pour la voiture. Sur le
carnet de Gaëlle, l'effet visible sera donc mince — une croisière reste des
droites pointillées. C'est la fondation, pas la façade.

## B1 et B2 — le carré derrière la carte (07/12/2026)

Hugo, au vocal : « elle a des ombres chelou parfois qui font un carré
derrière », et « la carte de Lisbonne, on comprend pas que c'est Lisbonne,
au début j'ai cru que c'était l'Espagne et le Maroc ». Deux remarques, un
seul défaut.

### Ce que montre la p.18 de la V3

La carte du chapitre « Du petit Versailles au fado » cadre le Portugal. À sa
droite, une dalle grise occupe la moitié de l'image et s'arrête sur un bord
parfaitement droit. C'est l'**Espagne**.

`renderCarteCadree` boucle sur `Object.values(detail)` — *tous* les contours
détaillés chargés pour le voyage, pas seulement celui du chapitre — et dessine
chaque pays avec le **même fond** et le même trait pointillé. Chaque anneau est
coupé 12 pt hors du cadre ; le fondu des bords (9 % de la largeur) suffit pour
une côte qui sort du cadre, pas pour une masse terrestre qui couvre la moitié
de la vue. Résultat : le Portugal et l'Espagne se lisent comme un seul bloc,
terminé par un carré.

Reproduit à l'identique en local : même cadre (`cadreDuPays("PT")`), mêmes
contours (PT, ES, FR), même image que la page imprimée.

### Ce qui change

Le pays du chapitre — `regions[0]`, que l'atelier passait déjà sans que le
dessin s'en serve — reste le seul **rempli**. Ses voisins gardent leur trait,
à 40 % d'opacité, et perdent leur fond. Le Portugal redevient le seul objet
plein de la carte ; l'Espagne situe sans concurrencer, et il n'y a plus de
dalle à couper, donc plus de carré.

Sans `regions`, rien ne dit quel pays est le sujet : tout reste rempli comme
avant. Une carte dessinée hors chapitre ne change pas d'allure, et le test le
vérifie.

### Ce que ça ne corrige pas : B3

Le niveau de détail reste celui d'avant — le contour du pays, rien dedans.
Hugo veut « les petites ruelles » pour une ville et « au moins les régions »
pour un pays. Les ruelles existent déjà : les cartes de ville chargent le
réseau OpenStreetMap. Les régions, non : `assets/maps/` ne contient que des
contours de pays (Natural Earth admin-0). Les afficher demande un nouveau jeu
de données (admin-1), pas une correction de dessin. C'est une pièce à part.

## B3 — les régions d'un pays (07/12/2026)

« Quand c'est une ville il faudrait qu'elle ait les petites ruelles ; même
quand c'est un pays, il faudrait qu'il y ait au moins les régions. » Deux
demandes, deux sources de données, et une seule des deux était faisable
aujourd'hui.

### Les régions : un jeu de données de plus

`assets/maps/` n'avait que des contours de pays. Natural Earth publie aussi
les régions administratives (admin-1), au même format et dans le même domaine
public : `build-map-regions.ts` en tire un fichier par pays, sur le modèle
exact de `build-map-detail.ts`.

| | |
|---|---|
| entités dans la source | 4 596 |
| pays retenus (2 régions ou plus) | 186 |
| poids total | 6,3 Mo — du même ordre que `detail/` (6,5 Mo) |
| Portugal | 20 Ko, 27 anneaux |

Le pays du chapitre reçoit ses limites en trait de fond, à 0,22 d'opacité,
sous tout le reste. **Jamais sur une carte de ville** : à l'échelle de trois
kilomètres, une limite administrative ne dit rien que les rues ne disent
mieux.

### Ce que le plafond du payload a imposé

Le SVG d'une carte de pays passe de 18 à 48 Ko avec les régions à la
simplification des côtes. Multiplié par le nombre de chapitres et converti en
base64, ça traversait le plafond de 0,9 Mo du payload. Mesure :

| simplification | SVG |
|---|---|
| 0,45 pt (celle des côtes) | 48,4 Ko |
| 1,0 pt | 36,2 Ko |
| 1,4 pt | 32,2 Ko |
| **2,0 pt** | **29,0 Ko** |
| 3,0 pt | 26,5 Ko |

2 pt retenus : +11 Ko par carte de pays, et le trait tient encore à l'œil.
Au-delà, les régions deviennent des patates.

### Les petites ruelles : bloquées, pas abandonnées

La requête Overpass ne demande aujourd'hui que `motorway`, `trunk`,
`primary`, puis `secondary` sous 0,15° et `tertiary` sous 0,06°.
**`residential` et `unclassified` n'y sont jamais** : les petites rues ne
manquent pas au dessin, elles ne sont pas demandées. Le correctif est une
ligne.

Mais il faut le mesurer avant de l'écrire — le volume de la réponse et le
poids du SVG décident du seuil de zoom, et le payload est plafonné.
L'instance publique d'Overpass répond 502 « at capacity » depuis le début de
l'après-midi, et le miroir kumi sert une page de blocage aux clients non
navigateurs. À reprendre dès qu'elle répond.

### Les petites rues, reprises (07/12/2026, le soir)

Overpass a fini par répondre. Deux choses manquaient, pas une :

1. **la requête** ne demandait que `motorway`, `trunk`, `primary`, puis
   `secondary` sous 0,15° et `tertiary` sous 0,06° ;
2. **`RANGS_ROUTE`** n'avait que ces cinq valeurs : même arrivée, une rue de
   desserte aurait été jetée au tri.

Vérifié en passant une réponse avec `residential` dans le pipeline sans
toucher à la table : SVG identique au kilo-octet près, 2 019 routes dans les
deux cas.

#### Le coût, et pourquoi il compte

Sur Lisbonne, vue de 0,06°, la réponse d'Overpass passe de 2 431 à 5 762 Ko
et le nombre de chemins de 2 112 à 5 143. Le SVG rendu passait de **50,3 à
121 Ko**.

Ce n'est pas un détail de poids : `PLAFOND_STANDARD` vaut 0,9 Mo parce que
l'endpoint standard d'APITemplate coupe à 1 Mo, et `preparerEnvoi` **descend
les paliers de compression des photos** jusqu'à tenir dessous. Un kilo-octet
de carte se paie donc en qualité d'image — exactement ce à quoi Gaëlle tient.

#### Ce qui a marché, et ce qui n'a pas marché

| levier | SVG |
|---|---|
| tout dessiner | 121 Ko |
| + simplifier les rues à 1,2 pt | 120,8 Ko — **inutile** |
| + écarter les rues de moins de 4 pt | 71,1 Ko |
| + écarter celles de moins de **6 pt** | **61,2 Ko** |

Simplifier ne sert à rien : le coût, ce sont les 3 000 chemins de plus, pas
leurs points. Ce qui paie, c'est de ne pas dessiner ce qui ne se voit pas.
6 pt font 3 mm sur la page, à 0,3 pt d'épaisseur et 16 % d'opacité.

Les rues piétonnes, ajoutées ensuite, ne coûtent que 1,2 Ko de plus une fois
ce filtre posé — et la rue Augusta, que le récit de Gaëlle nomme, en est une.
Total : **50,3 → 62,4 Ko** par carte de ville.

## La carte de chapitre suit le trajet réel (08/12/2026)

Hugo : « le style de carte où l'erreur est apparue, on veut le modifier… ce que
je veux que tu corriges, c'est la carte de manière générale ». La jambe
Barcelone → Cadix n'était pas la cause, c'en était la conséquence.

### Ce que la carte faisait

Chaque carte de chapitre était **une carte du pays**. Elle ne retenait que les
étapes précédentes situées dans ce pays et les reliait dans l'ordre. Sur la
V3, la page de Cadix traçait donc un trait de Barcelone à Cadix en diagonale à
travers l'Espagne — un trajet qui n'a jamais eu lieu, le bateau étant passé par
Gibraltar et Lisbonne entre les deux. Tant que la carte raisonne par pays, elle
invente des jambes.

Deuxième défaut, plus discret et plus grave : `sejourUnique` ne regardait que
la géographie. Une escale unique dans un pays tient forcément dans trente
kilomètres, donc **toute escale de croisière passait pour un séjour** et
recevait une carte du pays. Sur une croisière, presque aucune carte ne montrait
le voyage.

### Ce qu'elle fait

- Le trajet suit l'**itinéraire réel**, pays confondus, tiré des lieux
  d'étape dans l'ordre (`itineraireDuVoyage`) et non des seuls chapitres du
  pays courant.
- Le cadre suit ce chemin (`cadreDuChemin`), sans se brider au pays, plus les
  lieux que le récit de l'étape nomme — sinon une escale isolée se cadrerait
  sur son seul point.
- **Une escale n'est pas un séjour** : il faut au moins deux étapes dans un
  pays. Un city trip garde ses cartes de ville, une croisière récupère son
  trajet.
- Les contours se chargent sur le cadre du voyage entier, qui couvre tous les
  cadres de chapitre désormais mobiles.

Le cadre n'est donc plus figé d'un chapitre à l'autre : il s'élargit à mesure
que le voyage avance. C'est le prix du choix, et il était assumé.

### Ce qui reste

- **Les traits coupent toujours les terres.** Barcelone → Lisbonne traverse
  l'Espagne en ligne droite. C'est le morceau coûteux (B5), le dernier gros.
- **Gibraltar n'existe pas dans `assets/maps/countries.json`** — Natural Earth
  110 m ne le porte pas, alors que `detail/GI.json` existe. Son étape ne peut
  donc pas être située : elle n'ouvre pas de chapitre et disparaît du trajet.
  Un trou de données, pas de code.
- Pas d'icône à mi-chemin (B4).

## Le trajet en mer contourne les terres (08/12/2026)

« L'arc ne doit jamais passer à l'intérieur des frontières terrestres. »

### Comment

La route se cherche **en degrés, avant tout cadrage** — le détour décide du
cadre, pas l'inverse. Les terres sont peintes dans une grille par balayage de
lignes, un A* à huit voisins y cherche la mer, et le chemin est simplifié. Le
composeur attache les points de passage (`via`) à la jambe, les deux moteurs
de carte les dessinent en polyligne.

### Trois choses que la mesure a imposées

| | |
|---|---|
| **Les ports sont enclavés** | À 5,5 km de résolution, la case d'un port et ses voisines sont peintes en terre : aucune route ne partait. Chaque port se raccroche à la case de mer la plus proche, reliée par un trait droit. |
| **La boîte de routage doit contenir le détour** | Barcelone → Lisbonne passe par Gibraltar, 2,5° au sud des deux ports. Sous 4° de marge : aucune route, quelle que soit la finesse de la grille. C'était ça, et non la résolution. |
| **Le pas** | 0,05° ≈ 5,5 km. Le détroit de Gibraltar en fait 14. |

Éprouvé sur les quatre jambes de la croisière : Marseille → Savone,
Barcelone → Lisbonne (17 points, par le détroit), Lisbonne → Cadix,
Cadix → Malaga. Un cache par jambe tient la composition entière à 78 ms, la
même jambe revenant sur chaque carte qui la porte.

### Ce que ça coûte, et qui reste à trancher

Le cadre doit contenir le détour, donc **la carte dézoomait**. Sur la page de
Cadix, le trajet était juste mais la destination minuscule. Trois sorties
possibles — laisser la route sortir du cadre, montrer moins d'étapes passées,
ou accepter le dézoom. Hugo a tranché pour la deuxième (08/12/2026).

### Trois étapes, et pas quatre

Rendu sur la page de Cadix à trois, quatre et six :

| étapes | ce que montre la carte |
|---|---|
| **3** | Barcelone → Lisbonne → Cadix. L'Espagne remplit le cadre, Cadix se lit. |
| 4 | Savone entre dans le trajet — elle est en Italie, le cadre saute à toute la Méditerranée occidentale. |
| 6 | Toute la croisière depuis Marseille. Cadix n'est plus qu'un point. |

Trois, donc : l'étape et les deux escales d'avant. Le saut de qualité est
entre trois et quatre, pas ailleurs, et il tient à la géographie — une escale
lointaine suffit à faire exploser le cadre.

Les cartes de ville gardent leur propre compte (`MAX_POINTS_CARTE`, six) :
elles suivent une promenade, pas une traversée.

## Le dessin du moyen de transport à mi-chemin (08/12/2026)

« Le bateau doit avoir le petit bateau à mi-chemin. » Cinq glyphes — bateau,
avion, train, voiture, vélo — dans une boîte de 16 × 16, d'une seule couleur :
à 10 pt sur la page, un trait fin disparaîtrait. Un disque couleur papier
dessous masque le pointillé, qui sinon barrerait le dessin.

Pas de glyphe pour la marche, le car ni le métro : à cette taille ils ne se
distinguent pas, et leur trait les dit déjà. Rien non plus sous 26 pt de
jambe, où le dessin cognerait les pastilles.

Posé à mi-**longueur**, pas au milieu des extrémités : une traversée qui
contourne l'Ibérie n'a pas son milieu sur la corde. Pour un vol, le milieu se
prend sur l'arc.

### Deux défauts que le rendu a montrés, et que les chiffres taisaient

**Les roues du vélo étaient pleines** : à grande taille, une tache. Évidées.

**Le trait redevenait plein le long des côtes.** Deux causes cumulées. Chaque
sous-segment d'une route était un `<path>` à lui, donc le pointillé
redémarrait à chaque point de passage — une jambe se dessine maintenant en un
seul chemin. Et la route collait au rivage en zigzaguant au pas de la grille :
beaucoup de longueur dans peu d'espace, les tirets s'y tassaient. Les terres
sont donc dilatées d'une case avant le routage — **un bateau passe au large**
—, ce qui laisse aussi de la place à une simplification plus franche
(1,8 case contre 1,2).

Les quatre jambes de la croisière passent toujours, Gibraltar compris, entre
2 et 65 ms.

## C2 / C3 — le récit porte ses photos (08/12/2026)

« Quand il mélange texte et photo, souvent ça met des photos côte à côte… il
ne faut pas hésiter à couper les étapes et les paragraphes en deux ou en trois
pour que ça fasse trois pages avec textes et photos, et non pas une page que
du texte suivie de trois pages de photos. »

### La cause : le mauvais rythme était le moins cher

Le barème de `structurerEtape` pénalisait d'**étaler** le récit (`ETIRER`, 10)
et ne reprochait rien aux photos mises de côté. Sur 1 200 signes et cinq
photos, les candidats à quatre pages se classaient ainsi :

| structure | coût |
|---|---|
| récit 1+1, planches [2,1] | **12 — retenu** |
| récit 1+1+1, planche [2] | 14 |
| récit 2+1, planches [1,1] | 16 |
| récit 2+1+1, planche [1] | 18 |

Celui que Hugo veut était le plus cher des quatre. `COUT_PHOTO_EN_FIN` donne
un prix à une photo reléguée ; à 5, le classement s'inverse (23 / 24 / 26 / 27).

### Le piège : l'alternance A/B rouvre la porte à une page vide

Donner ce prix resserre les coûts, et l'alternance — bornée à
`COUT_SANS_PHOTO` — est redevenue libre de choisir une structure portant une
page de récit **sans la moindre photo**, le défaut de la p.25 que la #344 avait
corrigé. L'alternance se borne donc d'abord sur le nombre de pages vides, et
le coût ne départage qu'ensuite.

### Mesure, sur seize formes d'étape

| | avant | après |
|---|---|---|
| photos reléguées en planche | 35 | **12** |
| pages de récit sans photo | 0 | 0 |
| paginations modifiées | — | **aucune** |

Aucune étape ne s'allonge : les candidats sont filtrés au nombre de pages
minimal **avant** que le coût ne les départage.

### Le prix, assumé

Moins de planches, c'est moins de places pour les encarts — et ce n'est pas un
défaut de code, c'est géométrique : une page à deux photos ne tient que
**120 signes** avec un fun fact, contre 320 sans. Les encarts voyageaient en
partie sur les planches.

La promesse « un encart toutes les trois pages » devient **une toutes les
quatre**. La cadence se décale, elle ne se défait pas : sur quarante pages,
les écarts mesurés valent 4, tous. Pas de réglage intermédiaire — à un coût de
3 tout passe mais `800 × 8` reste `TP1 TP1 ·P3 ·P3`, le défaut intact. Hugo a
tranché pour le rythme (08/12/2026).
