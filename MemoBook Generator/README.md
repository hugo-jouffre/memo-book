# MemoBook Generator

L'outil d'établi qui compose un carnet **à la main, en attendant l'app** : on
dépose un dossier de vocaux WhatsApp, ils sont transcrits, le récit est découpé
en étapes, et il en sort le JSON du carnet — voire le PDF.

```bash
"./MemoBook Generator/atelier.sh"
```

Le navigateur s'ouvre sur <http://127.0.0.1:4173>. Rien à installer : Node
suffit, et la transcription passe par `transcribe-whatsapp.sh`, qui ne demande
que `curl`.

Il tourne aussi **sans rien installer du tout**, sur
<https://hugo-jouffre.github.io/memo-book/> — voir « Deux façons de le faire
tourner » plus bas.

## Ce qu'il y a dans ce dossier

| Fichier | Rôle |
|---|---|
| `atelier.sh` | Lance le serveur local et ouvre le navigateur |
| `transcribe-whatsapp.sh` | La transcription, en ligne de commande. **C'est lui qui travaille**, même quand l'appel vient de la page |
| `server.mjs` | Le serveur local : sert la page, lance le script, relaie les appels de modèle |
| `public/` | La page elle-même — c'est ce dossier qui est publié en ligne |
| `public/partage.js` | Ce qui doit rester identique en local et en ligne : renommage, format du fichier groupé, consignes de découpage et de rédaction |
| `public/moteur-navigateur.js` | La transcription sans serveur, pour la version hébergée |
| `templates/travel-journal/` | Le gabarit du PDF envoyé à APITemplate — voir plus bas et [`docs/apitemplate.md`](../docs/apitemplate.md) |
| `TRANSCRIPTION.md` | Le script en ligne de commande : options, coût, alternative gratuite en local |

## La boucle de travail

1. **Clé API OpenAI** — dans la boîte « Clés et réglages ». Elle est retenue
   dans le navigateur (l'œil du champ l'affiche ou la masque) et n'est envoyée
   qu'au serveur local, qui la passe au script. Champ laissé vide : le serveur
   cherche `OPENAI_API_KEY` dans l'environnement, puis `.env`, puis
   `backend/.env` — la même résolution que le script. Quand OpenAI refuse un
   appel, l'erreur dit quelle clé a servi (« clé lue dans backend/.env »).
2. **Dépose les vocaux.** Les `Voice message.ogg.oga` sont acceptés tels
   quels ; ils sont **renommés en `.ogg`** avant d'être envoyés à Whisper, et
   la liste affiche le nom réellement transcrit.
3. **Transcrire.** La sortie du script défile en direct, `[03/12] Voice
   message (2).ogg` compris. **Dès qu'un vocal est transcrit, il est rangé** :
   le récit complet repasse au modèle, qui le découpe en étapes, les titre,
   les situe et les date. Il n'y a pas de boîte « à classer » — un souvenir
   n'attend jamais qu'on s'occupe de lui.
4. **Le carnet se déduit tout seul** : titre, destination, dates, voyageurs.
   Une petite étoile `✦` à côté d'un libellé signale une valeur trouvée par le
   modèle ; dès que tu écris dedans, le champ devient tien et plus rien ne
   l'écrase. La date de **retour** suit la dernière étape tant que tu n'y as
   pas touché : un voyage en cours avance sans qu'on y pense.
5. **Relis les « Étapes groupées »** — le carnet entier dans un seul champ,
   étape par étape. Corrige, puis **Applique aux étapes**. Les crochets
   `[Voice message.ogg]` rattachent chaque texte à son vocal ; garde-les, ainsi
   que les lignes `## …`, pour que les corrections retournent au bon endroit.
   **Redécouper avec l'IA** refait le découpage complet.
6. **Ajuste à la main** — glisser-déposer entre étapes, réordonner, corriger.
   Chaque étape porte quatre outils : monter, descendre, **dupliquer** et
   supprimer. La duplication recopie souvenirs et photos avec de nouveaux
   identifiants : modifier la copie ne touche pas l'original.
7. **Écris les pages** — le bouton « Écrire les pages », sous le texte groupé.
   Chaque étape passe par l'écrivain de MemoBook : la transcription brute
   entre, la page que le voyageur aurait écrite sort. Elle apparaît au-dessus
   des vocaux dont elle est tirée, se corrige au clavier — une page corrigée à
   la main n'est plus jamais réécrite — et **Réécrire** la refait sur-le-champ.
   Sauté ici, le tout se fait de toute façon à la génération ; le faire
   maintenant, c'est pouvoir relire avant d'envoyer. Voir « Rédaction » plus bas.
8. **Génère le JSON** — le bouton passe à « Génération en cours… », puis la
   fenêtre d'enregistrement s'ouvre. Le panneau du bas montre ensuite ce qui
   vient d'être écrit.
9. **Génère le carnet** *(Beta)* — le JSON part chez APITemplate, sur le
   template de `templates/travel-journal/`, et le PDF s'ouvre dans un onglet.

### La console

La languette « Console », au bord droit de la page, ouvre au survol un panneau
qui raconte tout : chaque appel réseau (OpenAI, Anthropic, APITemplate,
GitHub, OpenStreetMap, serveur local) avec son statut, sa durée, ce qui est
parti et ce qui est revenu ; les clics et les fichiers déposés ; les messages
de la mise en page ; les erreurs, y compris celles qui étaient rattrapées sans
bruit. Un badge rouge compte les erreurs non lues. Filtres (API, Actions,
Erreurs, Debug), recherche, **Copier** pour partager le journal entier, 📌 pour
le garder ouvert, `Alt + J` au clavier. Les clés n'y apparaissent jamais (ni
en-têtes, ni champ dont le nom évoque une clé) et les images sont résumées à
leur poids. Code : `public/console-journal.js`, chargé avant tous les autres
scripts — il double `fetch` et `console`, sans rien demander aux modules.

### Garder le gabarit à jour côté APITemplate

APITemplate ne lit pas `templates/travel-journal/` directement : il garde sa
propre copie de `index.html` et `style.css`, poussée par
`POST /update-template`. Deux mises à jour :

- **`.github/workflows/sync-apitemplate.yml`**, automatiquement à chaque
  `push` sur `main` qui touche le template — s'il porte le secret
  `APITEMPLATE_API_KEY`.
- **Avant chaque « Générer le carnet »**, obligatoirement : l'atelier
  récupère `index.html`, `style.css` et `fonts.css` sur GitHub (branche
  `main`) et les pousse avec la clé des réglages. Si la synchronisation
  échoue, rien n'est rendu — un carnet sur un gabarit périmé se tromperait
  sans le dire.

Dans les deux cas, `templates/travel-journal/` reste l'unique source de
vérité : ce qu'il contient est ce qui part chez APITemplate, tel quel.

### Sauvegarder et reprendre

Les deux petites icônes de l'en-tête enregistrent l'avancement dans un fichier
`…memobook.json`, et le relisent pour reprendre exactement où on en était :
étapes, textes, photos, titres, dates, voyageurs, rencontres.

Deux choses n'y sont **pas**, volontairement :

- **les clés d'API** — ce fichier a vocation à circuler, pas elles ;
- **les vocaux** — seul leur texte compte à ce stade, et les embarquer ferait
  un fichier de plusieurs dizaines de mégaoctets. Au retour, les enregistrements
  ne sont plus écoutables ; tout le texte est là.

C'est le seul moyen de survivre à un rechargement de page : l'état vit en
mémoire, il n'y a pas de base de données.

Le bandeau de statistiques au-dessus suit le voyage au fur et à mesure :
étapes, jours couverts, lieux, personnes rencontrées, vocaux, temps de voix,
photos, mots. Survole une tuile pour voir le détail — les lieux, les prénoms.

### Voyageurs et rencontres

Le modèle sépare deux listes, et les **cumule** d'un vocal à l'autre :

- les **voyageurs**, celles et ceux qui font le voyage, alimentent le champ du
  même nom ;
- les **rencontres**, les personnes croisées et nommées en chemin, alimentent
  la statistique « rencontrées ».

Le cumul compte : quelqu'un nommé dans le premier vocal et jamais recité ne
disparaît pas au douzième. Une personne qui passe du statut de rencontre à
celui de compagnon de route quitte la seconde liste pour la première. Les deux
listes connues sont renvoyées au modèle à chaque passe, pour qu'il complète au
lieu de recommencer.

Les étapes 2 et 3 sont facultatives : un dossier déjà transcrit, une
conversation WhatsApp collée, ou des étapes posées à la main marchent aussi.

### Ce qui reste à sa place

Un vocal déjà transcrit n'est pas redéposé quand on relance : le serveur
reconnaît le même fichier au nom et à la taille et l'écrase au lieu de le
cloner. Une relance ne coûte donc rien et ne duplique rien.

### La date d'une photo se lit dans son nom

WhatsApp réécrit la date de modification au téléchargement : une photo prise en
juillet arrive datée d'aujourd'hui, et se rangerait dans la mauvaise étape. Le
**nom du fichier** est donc lu en premier, et la métadonnée ne sert que de
secours. Les formes reconnues couvrent ce qui circule en pratique :

| Nom | Date retenue |
|---|---|
| `Nom conv WhatsApp - 2026-08-27 11.26.10 (1).jpg` | 2026-08-27, 11:26 |
| `IMG-20260827-WA0003.jpg` | 2026-08-27 |
| `PXL_20260827_112610123.jpg`, `IMG_20260827_112610.jpg` | 2026-08-27, 11:26 |
| `WhatsApp Image 2026-08-27 at 11.26.10.jpeg` | 2026-08-27, 11:26 |
| `Photo 27-08-2026 à 11.26.jpg` | 2026-08-27, 11:26 |
| `IMG_4821.HEIC` | aucune — retour à la métadonnée |

La date lue s'affiche sous chaque vignette ; un `~` signale qu'elle vient de la
métadonnée, donc qu'elle est à vérifier. Une date de fichier qui n'existe pas
(`2026-13-45`) est ignorée plutôt que devinée.

Le découpage relit **tout** le récit à chaque nouveau vocal — un vocal arrivé
après coup peut appartenir à une étape déjà écrite, ou la couper en deux. Les
titres, lieux et dates écrits à la main sont repassés au modèle et repris tels
quels ; les photos suivent leur étape.

## Deux façons de le faire tourner

| | En local (`./atelier.sh`) | En ligne (GitHub Pages) |
|---|---|---|
| Transcription | `transcribe-whatsapp.sh` | La page appelle OpenAI directement |
| Cache des transcriptions | Sur le disque, survit à tout | En mémoire, perdu au rechargement |
| Dossier du disque | Oui | Non — il faut déposer les fichiers |
| Clé d'API | Champ, ou `.env` de la machine | Champ uniquement |
| Où va la clé | Au serveur local, puis au script | Du navigateur à OpenAI, sans intermédiaire |

La page **détecte toute seule** où elle tourne : si `/api/config` répond, c'est
le mode local ; sinon elle bascule en mode navigateur. Rien à configurer.

L'interface, le découpage, le classement et l'export sont identiques. Le
renommage des vocaux, le format du fichier groupé et la consigne envoyée au
modèle vivent dans [`public/partage.js`](public/partage.js), chargé par les
deux côtés : une seule copie, une seule vérité.

Le mode navigateur ([`public/moteur-navigateur.js`](public/moteur-navigateur.js))
réimplémente le strict nécessaire du script — renommage, tri par date, limite
de 25 Mo, réessais sur les `429`, cache — et rien de plus. **Le script reste la
référence** : quand les deux divergent, c'est lui qui a raison.

### Ce qui part en ligne, et ce qui n'y va pas

Le site publié ne contient que des fichiers statiques. **Aucune clé d'API n'y
est stockée, et il ne faut jamais en commiter** : le workflow de publication
refuse de déployer si un `sk-…` traîne dans le dossier. Chaque visiteur colle
la sienne, elle reste dans son navigateur et part directement chez OpenAI.

Corollaire : chacun paie ses propres transcriptions, et personne ne peut
dépenser sur la clé d'un autre.

## Ce que fait le serveur local, et pourquoi il existe

`server.mjs` écoute sur `127.0.0.1` uniquement, sans aucune dépendance npm. Il
sert trois choses que la page ne peut pas faire seule quand elle tourne en local :

| Route | Rôle |
|---|---|
| `POST /api/vocaux/<session>` | Écrit un vocal dans `.atelier/vocaux/<session>/`, sous son nom normalisé, en reposant sa date de fichier |
| `POST /api/transcrire` | Lance `transcribe-whatsapp.sh` et renvoie sa sortie au fil de l'eau (NDJSON) |
| `POST /api/decouper` | Relaie l'appel de découpage vers OpenAI ou Anthropic |

**La transcription n'est pas réimplémentée.** C'est bien
`transcribe-whatsapp.sh` qui travaille : le cache par vocal, les
reprises après coupure, les `429` réessayés et la limite de 25 Mo viennent de
lui. Deux implémentations auraient donné deux comportements à maintenir et
deux factures à débuguer. Corollaire utile : relancer une transcription ne
refacture que les vocaux manquants, et le dossier reste exploitable en ligne
de commande.

### La date de fichier, et pourquoi on la repose

WhatsApp appelle tous les vocaux `Voice message.ogg.oga`, `Voice message
(1).ogg.oga`… Un tri alphabétique placerait `(10)` avant `(2)` : le script
trie donc par date de fichier. Un upload navigateur perd cette date, ce qui
casserait l'ordre du récit — le serveur la repose sur le fichier écrit.

Comme dans le script, c'est la date du **téléchargement**, pas celle de
l'enregistrement. Un coup d'œil à l'ordre des vocaux dans la transcription
groupée reste utile avant de valider.

### Le dossier `.atelier/`

Vocaux déposés et fichiers groupés y atterrissent, à la racine du dépôt. Il
est dans `.gitignore` : rien de tout ça n'a vocation à être commité. Il peut
être effacé à tout moment, au prix d'une retranscription.

## Découpage : OpenAI ou Anthropic

Par défaut le découpage passe par **OpenAI**, avec la clé déjà saisie : une
seule clé suffit pour que l'outil soit complet. Le sélecteur « Découpage en
étapes » bascule sur **Anthropic** — c'est ce que fait le pipeline pour la
rédaction (`../backend/src/services/structuring.ts`), et le champ de clé
correspondant apparaît alors.

Les modèles par défaut sont ceux de `backend/src/env.ts` — `gpt-4o` et
`claude-opus-5-6` — pour que l'atelier n'invente pas un troisième jeu de
réglages à côté du pipeline et du script. Le champ « Modèle de découpage »
prend le pas dessus.

Le modèle **ne réécrit rien** au découpage : il découpe, titre et date. La
réécriture, elle, a sa propre étape, juste en dessous.

## Rédaction

Jusqu'au 23/10/2026, l'atelier imprimait la **transcription brute** : le texte
du carnet était la sortie de Whisper, avec ses hésitations, ses reprises et ses
mots mal entendus. Les règles d'écriture de MemoBook ne lui étaient jamais
passées — elles ne vivaient que dans le pipeline.

Depuis, chaque étape passe par l'écrivain avant la mise en page, avec le même
prompt système que l'app : [`agents/agent-transcription.md`](../agents/agent-transcription.md),
chargé tel quel depuis la branche `main` sur GitHub. Le modifier dans le dépôt
change ce que l'atelier écrit, sans toucher au code — même contrat que les
stickers, les contours de carte et le gabarit : **ce qui est servi est ce qui
est sur `main`**, une règle retouchée n'arrive donc ici qu'une fois fusionnée.

Ce que l'écrivain reçoit, étape par étape : le carnet (titre, destination,
dates, voyageurs), la **fiche de cohérence** qu'il tient lui-même d'une étape à
la suivante — prénoms, graphies, personne, temps, voix du narrateur —, les
titres déjà employés, les **trois dernières pages écrites**, puis les vocaux de
l'étape. C'est pour cette mémoire que les étapes s'écrivent **l'une après
l'autre**, et non trois à la fois comme l'analyse : sans elle, le carnet
changerait de voix d'une page à l'autre.

Deux différences assumées avec le pipeline, parce que la chaîne n'est pas la
même :

- **ni encart ni quiz ici.** Ils viennent de l'analyse d'étape, que la mise en
  page lit déjà ; les demander deux fois donnerait deux séries de fun facts
  dans le même carnet ;
- **une étape = tous ses vocaux**, là où le pipeline rédige un vocal à la fois.
  Ils arrivent groupés, chacun daté, et l'écrivain en fait une page d'un tenant.

**Quand ça tourne.** Au bouton « Écrire les pages », sous le texte groupé, et
de toute façon avant « Générer le carnet » — l'analyse de mise en page lit la
page écrite, pas le brouillon. Le bouton existe pour qu'on lise et corrige le
texte **avant** d'envoyer quoi que ce soit à APITemplate : jusqu'au 02/11/2026,
on ne le découvrait qu'en ouvrant le PDF. Un clic sur « Écrire les pages » ou
sur « Réécrire » passe outre la case des réglages : c'est une demande
explicite, elle ne peut pas ne rien faire.

Dans la colonne, la carte « Page écrite » s'affiche **au-dessus** des vocaux
dont elle est tirée — en pointillé tant qu'il n'y a pas de page, pour qu'on
sache que le carnet s'imprimerait sur la transcription brute. Elle se corrige
au clavier — une page corrigée à la main fait autorité et n'est plus jamais
réécrite, comme `Entry.editedText` dans l'app — et **Réécrire** la refait
tout de suite, elle seule ; les autres étapes, déjà écrites, lui donnent
seulement le ton et les titres. Un passage que l'écrivain n'a pas compris ne
s'imprime pas : il est cité sous la page et dans la console.

**Dans le JSON**, chaque étape porte `texte` — ce qui s'imprime — et
`texte_source` : `ecrite` par l'écrivain, `corrigee` à la main par-dessus, ou
`brute` quand l'étape n'est pas passée par la rédaction. Les doutes suivent
dans `texte_doutes`. Les `souvenirs[].texte` gardent les vocaux tels que la
machine les a entendus : la matière reste lisible à côté du texte.

Une page est **gardée** tant que ses vocaux, son lieu et la destination ne
changent pas ; elle voyage avec l'étape dans le fichier d'avancement. Les dates
n'entrent pas dans ce calcul : elles se déduisent toutes seules des vocaux et
bougent encore après la rédaction — une page réécrite, et facturée, parce
qu'une date de fin s'est remplie derrière serait un appel pour rien.

**Le fournisseur** est le sien, séparé de celui du découpage : **Anthropic /
`claude-opus-5-6` par défaut**, parce que c'est avec lui que l'app écrit
(`ANTHROPIC_REDACTION_MODEL`, [`docs/modeles-ia.md`](../docs/modeles-ia.md)) et
que les deux carnets doivent avoir la même plume. Le découpage, lui, reste sur
OpenAI : une seule clé suffit pour que l'atelier soit complet. Sans clé
Anthropic, les pages sont écrites par l'autre fournisseur plutôt que pas du
tout, et la console le dit.

**Ce que ça coûte** : un appel de modèle par étape, en plus de l'analyse, avec
les 40 Ko de règles en prompt système. Côté Anthropic elles sont mises en cache
— facturées plein tarif à la première étape de la série seulement. Compter 1 à
2 $ pour un carnet d'une dizaine d'étapes, sur le compte Anthropic prépayé que
l'app partage. La case « Écrire les pages avant la mise en page », dans les
réglages, revient à la transcription brute : elle gouverne la passe
**automatique** de la génération, pas le bouton — décochée, « Écrire les
pages » écrit quand même ce qu'on lui demande.

Quand la rédaction ne peut pas se faire — pas de clé, règles injoignables,
modèle en échec —, **le carnet se fait quand même** avec la transcription
brute, et la console le dit.

## Réglages

| Réglage | Effet |
|---|---|
| Clé API OpenAI | Transcription, et découpage ou rédaction si le fournisseur est OpenAI |
| Clé API Anthropic | Rédaction des pages par défaut, et découpage si le fournisseur est Anthropic |
| Modèle de transcription | `gpt-4o-transcribe` par défaut, `gpt-4o-mini-transcribe` pour moitié prix, `whisper-1` pour des horodatages |
| Langue forcée | `fr` par défaut. **À garder** : sur un vocal court truffé de noms étrangers, la détection automatique bascule régulièrement en anglais |
| Vocabulaire soufflé | Prénoms, noms de lieux, mots locaux — passé au `--prompt` du script |
| Modèle de découpage | `gpt-4o` par défaut ; suit le fournisseur quand on en change. Sert aussi à l'analyse et à la rédaction |
| Écrire les pages avant la mise en page | Coché par défaut. Décoché, le carnet imprime la transcription brute des vocaux |
| Rédaction des pages | **Anthropic** par défaut, comme l'app. Repli sur l'autre fournisseur quand sa clé manque |
| Modèle de rédaction | `claude-opus-5-6` par défaut ; suit le fournisseur quand on en change |
| Dossier sur le disque | Transcrit un dossier existant sans rien déposer dans le navigateur |
| Refaire les vocaux déjà transcrits | Le `--force` du script : ignore le cache |

Tout est retenu dans le `localStorage` du navigateur, clés comprises, ainsi
que l'état ouvert ou replié de chaque boîte — c'est un outil de poste de
travail, pas un service exposé. Le `localStorage` dépend de l'adresse : les
clés collées sur `127.0.0.1:4173` ne se retrouvent pas sur `localhost:4173`
ni sur la version GitHub Pages.

## Marque

Le logo et les typographies vivent dans `public/` : `logo-memobook.svg`,
`fonts/Sora-Variable.ttf` (titres) et `fonts/GeneralSans-Variable.ttf` (texte
courant, avec son italique). Ils sont servis par le serveur local — **aucune
requête ne part chez Google Fonts**, et l'atelier fonctionne hors ligne une
fois la page chargée.

## Générer le carnet, et pourquoi c'est Beta

Le bouton « Générer le carnet » traduit l'état de l'atelier vers le contrat du
template — celui décrit par `MemoBook Generator/templates/travel-journal/data.json` — et l'envoie à
APITemplate. Il faut pour cela une **clé APITemplate** dans les réglages ;
l'identifiant du template est prérempli avec celui du dépôt.

La mise en page de chaque étape suit
[`LAYOUT_KB.md`](templates/travel-journal/LAYOUT_KB.md) — § « Longueur des
textes » et § « Structure d'une étape » :

1. **Le récit se découpe en pages.** Paragraphes de 379 signes au plus (taille
   S), coupés sur une fin de phrase, ou sur une virgule quand un vocal enchaîne
   sans point. La première page, qui porte le bandeau, tient 540 signes et
   2 paragraphes ; chaque page de suite, sans bandeau ni titre, 860 signes et
   4 paragraphes (colonne de 349 pt, marges de reliure). Un récit qui dépasse
   de 8 % au plus passe en 11 pt plutôt que de prendre une page de plus ; une
   étape trop courte pour ses pages, sans photo, passe en 13 pt. Le récit se répartit à parts égales sur ses pages, à la
   mesure de ce que chacune tient.
2. **Le texte d'une étape n'est jamais coupé** : les pages de photos seules
   viennent toujours après le récit. Deux scénarios, en alternance d'une
   étape à l'autre : A, toutes les photos avec le texte ; B, une ou deux
   photos par page de récit puis des pages de photos. **Les photos de fin
   d'étape font un album** (21/12/2026) : le moins de pages possible, cinq
   photos par page au plus, et une photo seule sur sa page seulement si elle
   est belle (note `couverture` de 6 au moins). L'étape peut donc être
   impaire, et la suivante s'ouvrir à droite ; une étape sans photo garde un
   nombre de pages pair.

   **Sauf avec toutes les photos** (réglage « Photos », 30/12/2026 — Gaëlle :
   « je souhaite que toutes les photos transmises soient incluses
   chronologiquement dans le carnet ») : aucune photo n'est écartée, ni par le
   ratio ni par la cible de pages, et chacune va près du passage qu'elle
   illustre, dans l'ordre où elle a été prise (le nom daté du fichier). Le
   paragraphe vient de l'analyse, qui voit le message envoyé avec la photo — sa
   légende, souvent —, ajusté pour suivre le temps ; sans analyse, les photos
   se répartissent sur le récit dans l'ordre. « Toutes, au fil du récit » : la
   page de récit garde les premières photos de son passage, et les autres font
   un album juste après elle, avant la suite du récit (trois photos au moins,
   cinq au plus ; un passage qui en laisse une ou deux les joint à l'album
   suivant). « Toutes, après le récit » : les albums attendent la fin de
   l'étape. Le payload porte alors `photos_intercalees`, et le validateur
   admet le récit coupé. Chaque photo part à la taille de sa case : 1600 px
   seule, 1500 à deux, 1300 à trois, 1100 à partir de quatre.
3. **Les photos vont d'abord sur les pages de récit**, jusqu'à trois chacune,
   à parts égales. Le gabarit suit leur nombre :

   | Photos sur la page | Gabarit |
   |---|---|
   | 0 | `layout_story_opener` (première étape) ou `layout_story_facts` |
   | 1 | en hauteur : `layout_recit_photo`, le récit contourne la photo (étiquette de titre, fun fact en post-it « Infos ») ; en largeur : `layout_hero_top` si le texte y tient (380 / 680 signes), sinon photo flottante sous le récit |
   | 2 | `layout_split_left` |
   | 3 | `layout_collage` — sur une **page de suite** de 420 signes et 2 paragraphes au plus, un **trio** : `layout_trio_portrait` (portrait en haut) ou `layout_trio_landscape` (paysage en haut), deux portraits en bas, si aucune photo n'y est trop rognée |

4. **Le surplus va sur des pages de photos en fin d'étape** (`layout_photo_page`,
   1 à 5 photos — une ou deux font une page d'album). Aucune photo n'est perdue.
   Une étape qui reste impaire faute de matière est signalée dans la console.

5. **Chaque photo va à l'emplacement qui la rogne le moins**, et n'est jamais
   rognée de plus d'un tiers : au-delà, elle est réduite, entière. La case
   « Photo de groupe, ne pas rogner », sous chaque photo, la fait toujours
   réduire plutôt que rogner (LAYOUT_KB § « Rognage des photos »).

Le bandeau ne porte pas d'étiquette (`tag`) : l'atelier n'avait que le lieu à y
mettre, déjà écrit dans le bandeau.

6. **Les photos suivent le récit.** Avant la mise en page, une analyse d'étape
   (même fournisseur et même modèle que le découpage) regarde les photos : le
   passage que chacune illustre, celles prises au même endroit, le nombre de
   visages. Chaque photo va sur la page de son passage, les photos d'une même
   scène restent ensemble, et le surplus va en fin d'étape. Sans clé, les
   photos suivent l'ordre du voyage.
7. **Chaque nouveau lieu ouvre un chapitre** sur une carte
   (`layout_chapter_map`), quand l'analyse a situé le lieu. La carte se cadre
   sur la zone que les récits parcourent (les îles visitées, pas tout le
   pays), avec les contours détaillés de `assets/maps/detail/`. Un séjour
   dans une seule ville s'ouvre sur le pays avec la ville située, puis chaque
   étape qui va dans de nouveaux lieux montre la ville et le parcours.
8. **Deux pages en vis-à-vis n'ont jamais la même composition**, quand une
   alternative existe.
9. **Le nombre de pages** suit l'app iOS (`BookCustomisation.swift`) : le
   format standard vaut la durée du voyage arrondie à la dizaine, entre 30 et
   180 pages ; compact en fait les deux tiers, détaillé les quatre tiers.
   Sans date de retour : 40, 60 ou 80 pages. « Personnalisé » prend de 30 à
   180 pages. La mise en page tient la cible à ± 5 pages en ajoutant ou en
   retirant des planches de photos ; hors d'atteinte, la console le dit.
10. **Des fun facts tirés du récit**, si la case « Insérer des Fun facts » de
   la fiche du carnet est cochée (par défaut, comme dans l'app). La même
   analyse propose un encart par étape, noté sur 10. Seuls les mieux notés
   s'impriment, un toutes les trois pages au plus, sur une page où ils ne
   coûtent aucune ligne de récit. **Un fun fact ne redit jamais le récit** (Gaëlle,
   21/12/2026) : ni phrase reprise (plus de quatre mots d'affilée), ni
   paraphrase (60 % de ses mots, noms propres à part, déjà dans le récit de
   l'étape), ni épisode du récit résumé (registre « vécu »).
11. **Les heures et les quantités en chiffres** (Gaëlle, 21/12/2026) : « 8h45 »,
   « 14h35 », « 3 jours », « 20 minutes ». La règle d'écriture le demande
   (`agents/agent-transcription.md` § 8.6) ; les pages déjà écrites passent par
   `chiffresEnChiffres` avant la mise en page, qui reprend l'heure sur
   24 heures dans les notes du voyageur — la page écrite disait « À deux heures
   trente-cinq » pour 14h35.

**Les photos partent en qualité d'impression** (21/12/2026) : 1600 px de
grand côté, JPEG 0,85 — 194 dpi pour la plus grande photo du carnet de Gaëlle,
imprimée pleine page. APITemplate refuse une requête de plus de 6 Mo : quand le
carnet ne tient pas dans une, l'atelier le coupe en morceaux de 4,5 Mo au plus,
dans l'ordre des pages, les rend un par un, puis les fait recoller par
`merge-pdfs` en un seul PDF. Le gabarit rend chaque morceau avec `tranche`, si
bien que les morceaux mis bout à bout font exactement les pages du carnet
entier (`backend/test/trancheDuCarnet.test.ts`). Un carnet de 60 photos fait
environ 8 morceaux, donc 8 rendus et un assemblage dans le quota APITemplate,
et une à deux minutes d'attente. Avant, tout le carnet tenait dans une seule
requête, et ses photos descendaient jusqu'à 500 px en JPEG 0,55 : 61 dpi pour
la plus grande. Si l'assemblage échoue, les liens des morceaux restent dans le
journal.

La case **« Version imprimeur »**, dans les réglages, produit l'intérieur du
livre relié : sans couverture ni quatrième (imprimées sur la couverture
rigide), avec un nombre de pages pair. Le nombre de pages intérieures s'affiche
après le rendu : c'est celui à donner à l'outil de couverture Pumbo. Avec le
réglage **« Template imprimeur (fond perdu 3 mm) »** renseigné — une copie du
template APITemplate dont la feuille fait 154 × 216 mm —, l'intérieur sort avec
3 mm de fond perdu sur chaque bord (`LAYOUT_KB.md` § « Fond perdu »).

**Ces règles sont recopiées en code** dans `public/mise-en-page.js` (testé par
`backend/test/miseEnPageAtelier.test.ts`). L'atelier ne lit
pas `LAYOUT_KB.md` — c'est l'Agent Mise en page de l'app qui le lit. Une règle
ajoutée au KB doit donc aussi être portée ici pour changer les PDF de l'atelier.

**Quelle version tourne ?** L'en-tête affiche le commit publié (« version
abc1234 »). Chaque publication change l'adresse des scripts, si bien que le
navigateur ne peut plus resservir un ancien `app.js` ; si la version affichée
n'est pas celle du dernier commit de `main`, recharger la page suffit.

Le bouton **« Voir les layouts »** ouvre l'inspecteur de mise en page : chaque
layout du carnet, ses champs et ses limites.

## La couverture du livre relié

**Une photo pour la couverture seulement** (30/12/2026) : une photo marquée
`couvertureSeule` dans le fichier d'avancement se choisit pour la couverture,
mais ne s'imprime ni dans les pages ni dans l'introduction, et n'entre pas
dans l'analyse. C'est la place d'une version retouchée pour la première : sur
le carnet de Gaëlle, la photo de l'embarquement au ciel prolongé, pour que le
titre passe dans le ciel et pas sur les visages ; la photo d'origine reste une
photo du jour.

Le bouton **« Générer la couverture »** ouvre le panneau de la couverture
Pumbo — plat verso (la quatrième), dos, plat recto (la première) — dans le style
par défaut. L'atelier analyse d'abord les étapes et mesure les photos, puis :

- **propose trois photos pour la première et trois autres pour la quatrième**,
  les mieux notées en qualité (résolution à la taille d'impression, netteté,
  exposition) et en contenu (paysage marquant, belle photo des voyageurs). Le
  voyageur en choisit une, ou une autre avec **« Autre photo… »** : un contrôle
  qualité en dit alors les défauts (résolution, flou, exposition, rognage) ;
- **tire les textes du carnet** — la destination en titre, les voyageurs, le
  mois du voyage —, modifiables dans le panneau ;
- **compte les chiffres de la quatrième** : jours, kilomètres parcourus (les
  trajets racontés), pays et villes visités ;
- **dessine la carte de la quatrième** : les villes visitées (les îles, pour un
  voyage d'île en île), reliées dans l'ordre, chaque trajet au trait de son
  moyen de transport — avion en courbe pointillée, bateau en droite
  pointillée, train en longs tirets, vélo en tirets moyens, marche en
  pointillés courts, voiture, car et métro en droite pleine (`LAYOUT_KB.md`,
  § « Le trait des trajets »). Le dos est du même beige que la quatrième.

Deux sorties de la même maquette :

- **« Aperçu à imprimer (PDF) »** — un onglet avec la feuille et ses repères ;
  *Imprimer → Enregistrer au format PDF* (marges *Aucune*, *Graphiques
  d'arrière-plan* coché) ;
- **« Fichier InDesign (.zip) »** — le script `Couverture MemoBook.jsx` qui
  construit le document dans InDesign (sur le modèle de la fiche Pumbo, en
  objets modifiables), la photo et le logo dans `Liens/`, et le mode d'emploi.

**Le dos** se calcule d'après le nombre de pages du carnet, selon le barème
Pumbo : 8 mm de 16 à 56 pages, puis 3 mm + 0,09 mm par page, arrondi au dixième
(100 pages → 12 mm, 200 pages → 21 mm). **La fiche Pumbo** (le `.jsx` de leur
outil de couverture) s'importe dans les réglages pour les plats, le fond perdu et
les marges ; sans elle, l'atelier prend celle du relié 154 × 216 mm.

Règles et cotes : `LAYOUT_KB.md`, § « Couverture imprimée (Pumbo) ».

Trois raisons de l'appeler Beta, et de ne pas s'y fier pour un tirage :

1. **La conversion est mécanique.** Elle habille le texte du voyageur, elle ne
   l'écrit pas : pas de météo (elle ne s'imprime que si le vocal la dit, et
   l'atelier ne la cherche pas dans le récit), pas de stickers. Seule exception,
   les encarts « fun fact » : l'analyse d'étape en propose un par étape, tiré
   du récit, et la mise en page n'en garde qu'un toutes les trois pages au plus
   (case « Insérer des Fun facts » de la fiche du carnet ; LAYOUT_KB § « Les
   fun facts — dosage et matière »). Le pipeline du back-end fait le reste bien
   mieux.
2. **Les photos partent en base64** dans la requête. Au-delà de quelques
   dizaines, APITemplate refusera la charge ; l'outil s'arrête au-dessus de
   20 Mo plutôt que d'attendre une erreur illisible.
3. **Rien n'est validé** contre `payloadValidator.ts`. Un champ manquant se
   verra sur le PDF, pas avant.

C'est fait pour voir tout de suite à quoi le carnet ressemble. Pour un vrai
rendu, le chemin reste le pipeline.

## Limites connues

- La page ne survit pas à un rechargement : l'état vit en mémoire. Sauvegarde
  l'avancement (l'icône de l'en-tête) avant de fermer.
- Deux vocaux **différents** portant le même nom et la même taille sont
  considérés comme le même fichier. En pratique WhatsApp numérote les doublons,
  donc le cas ne se présente pas.
- Un vocal de plus de 25 Mo est refusé par l'API. Le script le signale et
  passe au suivant ; pour le découper :
  `ffmpeg -i long.oga -f segment -segment_time 1800 -c copy partie-%02d.oga`.
- La rédaction attend les règles d'écriture servies par GitHub : hors ligne,
  l'atelier retombe sur la transcription brute plutôt que d'écrire au hasard.
- Les photos sont portées en base64 dans l'état de la page : au-delà de
  quelques dizaines, le navigateur devient lourd. Décoche « Inclure les images
  en base64 » pour un JSON léger.

## Voir aussi

- [`TRANSCRIPTION.md`](TRANSCRIPTION.md) —
  le script en ligne de commande, ses options, son coût, et l'alternative
  gratuite en local (`whisper-cpp`)
- [`templates/travel-journal/LAYOUT_KB.md`](templates/travel-journal/LAYOUT_KB.md) —
  ce que la mise en page attend du carnet
