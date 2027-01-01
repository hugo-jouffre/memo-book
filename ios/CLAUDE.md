# MemoBook iOS — conventions

App SwiftUI, iOS 17+, Swift 6 (concurrence stricte). Le code vit dans le paquet
`Modules/`, pas dans la cible Xcode. Le `.xcodeproj` **n'est pas versionné** :
il se régénère depuis `project.yml`.

## Commandes

```bash
make project   # après toute modif de project.yml, ou au premier clone
make build
make test      # modules + cible app
```

Lancer dans le simulateur : construire, puis `xcrun simctl install <device> <.app>`
et `xcrun simctl launch <device> com.memobook.app`.

### Repartir du premier démarrage

L'écran d'accueil, lui, revient tout seul : il porte les entrées Apple et
Google, c'est donc l'écran de quiconque n'a pas de session, et il n'est gardé
par aucun réglage. Ce qui ne revient pas tout seul, c'est le **mot des
fondateurs** — gardé par un `@AppStorage` qu'un ⌘R ne touche pas, puisqu'il
réinstalle par-dessus sans vider le conteneur. Pour tout remettre à zéro, cocher
`-resetOnboarding` dans *Product ▸ Scheme ▸ Edit Scheme ▸ Run ▸ Arguments*, ou :

```bash
xcrun simctl launch <device> com.memobook.app -resetOnboarding
```

Voir `OnboardingStorage`. Sans effet en release.

### Vérifier un écran sans back-end

Réinstaller l'app efface son conteneur, donc le trousseau, donc la session : il
faut alors un back-end debout et une connexion à refaire pour regarder un coin
arrondi. D'où cet interrupteur, qui ouvre l'app directement sur l'accueil avec
le jeu d'essai :

```bash
xcrun simctl launch <device> com.memobook.app -previewSignedIn
```

Il n'ouvre **aucun accès** : le compte est local, aucun jeton n'est écrit, et
tout appel réseau échoue comme il le doit. Sans effet en release.

Le tunnel de commande est à cinq écrans de l'accueil — voyage, aperçu,
composition. Un second interrupteur l'ouvre directement, sur son jeu d'essai :

```bash
xcrun simctl launch <device> com.memobook.app -previewSignedIn -openOrder
```

Combiné à `-previewSignedIn`, le tunnel travaille **en mémoire** : c'est ce qui
permet de traverser ses sept étapes sans back-end. Sans effet en release.

L'écran « On compose ton Carnet » ne se voit pas non plus dans le bac à sable,
dont le carnet est déjà composé. Un troisième interrupteur ouvre l'aperçu en
pleine composition — la page qui se monte, puis dix secondes de phases sous
elle (la file, la mise en page, le PDF) avant le carnet :

```bash
xcrun simctl launch <device> com.memobook.app -previewSignedIn -composeBook
```

Les « Dernières questions » (nom, date de naissance, téléphone) ne se posent
qu'à un compte ouvert il y a moins de dix minutes, une seule fois par appareil —
et jamais dans le bac à sable. Pour les revoir :

```bash
xcrun simctl launch <device> com.memobook.app -previewSignedIn -lastQuestions
```

Avec `-previewSignedIn`, les réponses restent dans le double d'aperçu ; sans
lui, elles partent au **vrai profil** du compte ouvert. Sans effet en release.

### Rejouer l'appui sur le widget « Raconter »

Le widget ouvre un lien, et un lien s'ouvre à la main : pas besoin de poser la
tuile sur un écran d'accueil pour vérifier ce chemin.

```bash
xcrun simctl openurl <device> 'memobook://record'
```

L'app redescend sur l'accueil et y pose la feuille bleue, qui s'enregistre à
l'ouverture. Marche aussi avec `-previewSignedIn` : ce lien ne passe pas par les
notifications, justement pour que le bac à sable le serve (T324).

### Rejouer le lien de l'e-mail « Mot de passe oublié »

Le back-end local n'envoie rien : il journalise le lien et écrit l'e-mail dans
`backend/.mail-out/`. Ouvrir ce lien dans le simulateur, c'est appuyer sur le
bouton de l'e-mail :

```bash
xcrun simctl openurl <device> 'memobook://password/reset?token=…'
```

Déconnectée, l'app ouvre l'écran du nouveau mot de passe ; **déjà entrée**,
elle ouvre la même feuille par-dessus l'écran où l'on est — c'est le chemin de
« Mot de passe oublié ? » sur la feuille « Modifier mon mot de passe » du profil
(29/09/2026, voir `RootView.onOpenURL`). Le simulateur garde le trousseau à la
désinstallation — pour sortir, passer par Profil ▸ Me déconnecter.

⚠️ Ne **jamais** poser un réglage de test avec
`xcrun simctl spawn <device> defaults write com.memobook.app …` : ça écrit dans
un domaine au niveau de l'appareil que l'app lit aussi, mais que son propre
`UserDefaults` ne peut pas effacer. On croit alors à un bug de l'app. Passer par
l'interface, ou par `-resetOnboarding`.

## Configurations et secrets

Ce qui change d'un environnement à l'autre vit dans `Config/*.xcconfig`, jamais
dans le code : l'URL de l'API et le client OAuth Google. `Base.xcconfig` porte
le commun — dont **l'adresse de production, écrite une seule fois** —, `Debug`
le back-end local, `Release` la production.

**Un iPhone ne parle jamais à `localhost`.** Sur le téléphone, `localhost` est
le téléphone : un build Debug posé par ⌘R y répondait « Rien n'écoute sur
localhost:3000 » à « Testing mode », deux fois (15/09/2026). Deux garde-fous,
et il faut les deux :

1. `Debug.xcconfig` **conditionne l'adresse au SDK** : `[sdk=iphonesimulator*]`
   reçoit `localhost`, `[sdk=iphoneos*]` reçoit la production. Un build de
   téléphone ne peut plus embarquer une boucle locale.
2. L'app embarque aussi la production sous sa propre clé
   (`MemoBookProductionAPIBaseURL`), et
   `APIConfiguration.effective(configured:productionFallback:runsInSimulator:)`
   — une fonction pure, testée — la remet à la place d'une boucle locale hors
   simulateur si la première ceinture avait sauté.

**Et le simulateur marche toujours, back-end lancé ou non.** Il vise
`localhost` d'abord ; si rien n'y écoute, la production est son **secours**
(`APIConfiguration.fallbackBaseURL`) : le client y bascule au premier appel
refusé et y reste pour la session — une ligne « ↪︎ » dans la trace réseau le
dit. « Testing mode » entre donc dans les deux cas. Un délai dépassé ne bascule
pas : un serveur local qui rame n'est pas un serveur absent. ⚠️ Le simulateur
écrit alors dans la base de production, qui est aussi celle du développement
(`docs/debogage.md`, § 4) : rien de nouveau, mais autant le savoir.

Pour viser le back-end du Mac depuis un iPhone, `Secrets.xcconfig` pose l'IP
avec la même condition (`MEMOBOOK_API_BASE_URL[sdk=iphoneos*] = …`). Vérifié
à `-showBuildSettings` : la **dernière** affectation l'emporte, conditionnée ou
non — une ligne sans condition marche donc aussi, mais elle emporte le
simulateur avec elle, qui perd `localhost`. Release, lui, réaffecte après
l'inclusion et ignore ce fichier.

Les valeurs traversent par l'**Info.plist**, seul chemin par lequel un réglage
de build devient lisible à l'exécution. Côté Swift, `APIConfiguration.fromBundle()`
les lit et `fromBuildConfiguration` décide de l'absence : repli local dans le
simulateur seulement, arrêt net partout ailleurs — un build livré ne doit pas
parler dans le vide en silence.

⚠️ Dans un `.xcconfig`, `//` ouvre un commentaire **au milieu d'une URL aussi**.
On coupe la séquence avec `$()` : `https:/$()/api.memo-book.com`. Le piège ne se
voit qu'à l'exécution.

**L'app n'a aucun secret**, et c'est l'architecture qui le veut : tout ce qui
coûte de l'argent ou ouvre un compte vit derrière l'API. Le client Google iOS
n'en est pas un — il part dans chaque binaire. `Config/Secrets.example.xcconfig`
est versionné et documente le fichier local `Config/Secrets.xcconfig`, ignoré
par Git, inclus par `#include?` (donc son absence ne casse rien) : c'est là
qu'on pointe l'app sur l'IP de son Mac pour tester sur un iPhone physique.

La CI (`.github/workflows/ci-ios.yml`) régénère le projet depuis `project.yml`,
compile, lance les deux suites de tests, et refuse un `Secrets.xcconfig`
versionné.

## Modules

| Module | Rôle |
|---|---|
| `MemoBookCore` | modèles, aucune dépendance |
| `MemoBookDesign` | tokens, composants, **et les ressources de marque** |
| `MemoBookNetworking` | client API |
| `MemoBookRecording` | capture audio |
| `MemoBookFeature` | écrans et leurs modèles |

## Architecture

MVVM avec `@Observable`, `async/await` partout, aucun singleton. Le document
complet est dans Notion (« Document d'architecture SwiftUI + MVVM ») ; voici ce
qui engage le code.

**Les mots sont fixés.** Écran, feuille, étape, parcours, tunnel,
fonctionnalité, intention, route, modèle, copie, jeu d'essai :
`docs/vocabulaire.md` dit ce que chacun désigne, et le suffixe Swift qui va
avec (`…View`, `…Sheet`, `…Model`, `…Intent`, `…Copy`). On les emploie tels
quels dans le code, les commentaires, les fiches et les PR.

**La dépendance ne remonte jamais.** `MemoBookCore` ne dépend de rien.
`Networking`, `Recording` et `Design` ne dépendent que de `Core`. `Feature`
dépend des quatre. Une vue ne construit jamais un client d'API et ne fabrique
jamais une `URLRequest`.

**Une vue ne fait que dessiner, et ne navigue pas.** Elle lit l'état de son
modèle, appelle ses actions, et annonce une intention (`HomeIntent`) que
`RootView` traduit en destination. Aucun tri, aucun calcul dans un `body` :
`HomeModel` range ses trois listes **une fois**, à la réception — trier dans une
vue, c'est trier à chaque image d'animation.

**Un modèle d'écran reçoit ses dépendances, il ne les cherche pas.** Trois
formes, dans cet ordre de préférence :

1. **Une fonction-source** — `HomeModel`, `TripHomeModel`, `ProfileModel`
   reçoivent une fonction qui rend leur contenu (et, pour le profil, une qui
   l'écrit). Ils ne connaissent même pas `MemoBookAPI`. L'app y branche la
   route, les aperçus n'en fournissent aucune et tombent sur le jeu d'essai :
   c'est ce qui montre les quatre états d'un écran sans serveur ni double.
2. **`any MemoBookAPI`** quand l'écran appelle trop de routes pour qu'une liste
   de fonctions reste lisible (`MemoDetailModel`, `AuthModel`).
3. **`AppDependencies`** quand il faut aussi `ensureRegistered()`
   (`MemoListModel`).

`AppDependencies` est le seul point d'assemblage, descendu par
`.environment(…)`. Pas de singleton.

**Il n'y a pas de couche `Repository`, et c'est voulu.** Le protocole
`MemoBookAPI` *est* le contrat qu'on double en test et en aperçu. Une seconde
interface au-dessus serait à réécrire à chaque champ ajouté pour le même
service.

Le mode hors-ligne est arrivé — c'était le cas qui devait la justifier — et il
ne l'a pas demandée : le cache **enveloppe la fonction-source** au lieu de
s'intercaler sous le protocole (`AppDependencies.homeModel()` recopie ce qui
arrive et relit ce qu'il a en cas de panne de transport), et la file des vocaux
est un objet à part, qui reçoit une fonction d'envoi. Ni l'écran ni le client
d'API n'ont bougé. Voir § Hors ligne.

**Les erreurs appartiennent à l'écran qui les provoque.** `APIError` et
`RecordingError` portent des messages déjà destinés à l'utilisateur — le
back-end renvoie ses libellés en français, on les réutilise plutôt que
d'afficher un code HTTP. Le modèle attrape et pose un `errorMessage`, la vue le
rend en `ErrorBanner` **en ligne**, jamais en plein écran. Voir aussi § Réseau.

**Un état inconnu ne casse pas le décodage.** `EntryStatus` a un cas
`unknown(String)` : un état ajouté côté serveur ne doit pas faire échouer tout
l'écran.

## Design system

**`Tokens.swift` est la seule source de vérité.** Aucune couleur, taille de
police ou marge codée en dur ailleurs.

- `MemoBookSpacing.screenMargin` est **la** marge latérale de l'app. Tout ce qui
  touche le bord d'un écran s'aligne dessus. Un écran ne définit jamais sa
  propre marge.
- Les couleurs sont **fixes**, pas adaptatives : la marque est un papier crème,
  elle ne se retourne pas en sombre. Les écrans forcent `.colorScheme(.light)`.
- `BrandButton` est **le** bouton (styles primary / secondary / tertiary / soft /
  raised / accent / blue / destructive / link, tailles regular / medium / small
  — `medium` est le libellé de 16 sur 48 pt des boutons d'appoint qui comptent,
  ceux de la carte de solde —, `alternate` pour les fonds sombres). Ne pas en
  écrire d'autre. `destructive`
  porte le rouge sémantique sans fond ni contour — c'est l'action qui défait,
  jamais un `link` ; `accent` est le seul aplat large que porte le lime, et **le
  lime ne dit que l'abonnement** (T7) — l'accent de tout le reste est le bleu
  `outline`. Depuis le crédit du jour (03/10/2026), l'abonnement n'ouvre plus
  que l'illimité : le lime porte « Passer en illimité » (feuille « Crédit du
  jour » des réglages du voyage), « S’abonner » et « Découvrir l'abonnement »,
  la pastille « Abonné(e) » — et rien qui verrouille : plus de micro ni de CTA
  fermés au lime.
  ⚠️ **Une exception depuis T270** (19/11/2026) : l'étoile de la photo
  principale du **voyage** est lime, cerclée de vert — le ticket la demande
  nommément. Elle échappe à la règle parce qu'elle **ne propose rien** : ce
  n'est pas un bouton, c'est une marque sur une photo. Le reste tient, et une
  ligne suffit à la défaire si Hugo préfère le vert.
- Une icône de contenu du jeu de marque se dessine à `MemoBookSpacing.contentIcon`
  (2 rem), pas à 24 : les glyphes n'occupent qu'une part de leur boîte, et à 24 pt
  ils faisaient 9 à 12 pt d'encre. La flèche de retour (`navigationIcon`), le
  chevron d'une ligne et le disque d'enregistrement gardent leur taille.
- `BrandTextField` est **le** champ de saisie (trois mises en page :
  `labelPlacement: .floating` pour les formulaires d'entrée, `.above` pour les
  feuilles, `.hidden` pour le champ unique d'une feuille dont le sous-titre dit
  déjà quoi saisir), `BrandSegmentedPicker` **le** sélecteur à segments,
  `BrandBackdrop` le motif de fond. Même règle. `BrandCountryField` est **le**
  champ « Pays » : un choix dans la liste que le serveur sert
  (`ShippingCountry`), jamais un texte libre — le tunnel de commande et
  l'adresse du profil partagent le même, parce que l'une est l'amorce de
  l'autre.
- `BrandRowGroup` est **le** motif « lignes empilées et groupées » des écrans de
  réglages : une ligne se *décrit* (`BrandRow`), elle ne se dessine pas.
  `BrandOptionGroup` est **le** choix unique en lignes encadrées, et `BrandSheet`
  **la** feuille modale — geste du système, dessin de la marque, hauteur calée
  sur le contenu, titre à gauche ou centré (`titleAlignment`), aplat papier ou
  bleu d'écoute (`surface`). Son en-tête accepte une pastille (`badge:`) et un
  chapeau en plusieurs paragraphes (`paragraphs:`).
  ⚠️ **Une exception depuis T285** (21/11/2026) : la feuille « Qu'est-ce que tu
  envoies ? » emploie `BrandOptionGroup` pour un choix **multiple** — on y coche
  les étapes du carnet qu'on partage. La ligne, `BrandOptionRow`, ne porte
  pourtant aucun choix unique : elle prend un `isSelected` et une action, et
  elle coche. Dessiner une seconde famille de lignes pour la seule différence
  du nombre de coches aurait fait deux dessins pour une même idée, ce que la
  règle cherche justement à éviter. La règle vise donc l'usage, pas le
  composant — à relire le jour où un vrai groupe à cocher naîtra ailleurs.
- `BrandScreenHeader` ne porte **qu'une** action de bout de ligne : deux
  commandes en tête d'un écran poussé et on ne sait plus laquelle est la sortie.
  ⚠️ **Une exception depuis T299** (26/11/2026) : l'aperçu PDF en porte **deux**
  — la flèche qui met le carnet à jour, puis « Partager » (`BookPreviewActions`).
  La raison de la règle est l'ambiguïté avec la sortie, et la sortie de cet
  écran est la flèche de retour, à gauche, qui ne ressemble à aucune des deux.
  Ces deux-là portent le **même objet**, le carnet qu'on regarde : le mettre à
  jour et l'envoyer. Les séparer mettrait les deux gestes d'une même chose à
  deux endroits de l'écran. La flèche est **avant** le partage, qui ne bouge pas
  de la place qu'il occupe depuis septembre. Une ligne suffit à la défaire : la
  flèche irait sous les pages, à côté de « Personnaliser ».
- **Un enchaînement de feuilles ne s'empile pas, et n'a plus d'exception.** Une
  confirmation en plusieurs temps se fait dans **une seule** `BrandSheet` dont
  le contenu change — `SubscriptionSheet` et ses quatre temps, `NewNotebookSheet`
  et ses deux : chaque feuille ouverte par-dessus une autre fait reculer celle
  du dessous, et des reculs de suite se lisent comme un empilement de fenêtres
  au lieu d'un chemin.

  La règle a porté une exception un temps — l'aperçu posé sur la feuille
  d'abonnement, « on y va voir et on revient » (Hugo, 16/09/2026 ;
  `docs/archive/ui-development-journal.md` § 16.9). Elle n'a plus d'objet :
  l'offre est devenue un `fullScreenCover` et non une feuille, donc
  `BookPreviewSheet` s'y pose en **premier niveau** — rien à corriger là, une
  feuille sur un plein écran n'empile rien. Le dernier empilement de l'app, la
  saisie du code posée sur « Nouveau carnet », est devenu le second temps de
  cette feuille (T133, Hugo, 25/11/2026). Une feuille qui en présenterait une
  autre serait donc un défaut, et non un cas à arbitrer.
- Le focus appartient à l'écran, pas au champ : un `@FocusState` sur une énum
  passé aux `BrandTextField`, pour que le clavier enchaîne les champs.
- `BrandChatBubble` est **la** bulle de conversation (fond, queue, marges,
  largeur maximale), `BrandWaveform` **la** forme d'onde — celle du micro en
  direct (`init(live:size:…)`, la grande feuille comme la barre du chat) comme
  celle d'un vocal terminé (`init(levels:progress:…)`) —, et `BrandSkeleton`
  **la** barre d'attente d'une valeur qui n'est pas encore arrivée. Elle ne
  remplace jamais un écran, seulement une valeur : la page se dessine tout de
  suite. `brandShadow(_:)` pose l'une des deux ombres nommées de la marque, et
  il n'y en aura pas de troisième.
- `BrandFooterScrim` (`.brandFooterScrim()`) est **le** voile sous un pied
  d'écran — CTA, mention : un fondu au-dessus, un aplat crème à 90 % dessous,
  jusqu'au bord de la dalle. Aucun écran ne redessine son dégradé.
  ⚠️ **Une exception depuis T251** (24/11/2026) : le pied du **paywall** pose
  l'aplat **plein** (`.brandFooterScrim(isOpaque: true)`). Aux tailles de texte
  accessibles, les 90 % ne suffisaient plus — les mots qui passent dessous
  restent lisibles, et le texte des cartes se lisait sous « S'abonner ». Le
  voile faisait alors l'inverse de ce qu'il promet. Un paywall est le moment où
  l'on décide de payer, et ce qui transparaît sous le bouton y coûte plus cher
  qu'ailleurs. L'opacité est un **paramètre**, pas une constante changée :
  partout ailleurs, le voile reste translucide.
- `ErrorBanner` porte un conseil (`advice:`) et une porte vers le support
  (`help:`) en plus de « Réessayer » : `APIError.recoveryAdvice` donne le
  conseil par famille d'erreur. Un bandeau qui ne propose rien laisse chercher
  ce qu'on a mal fait.
- `BrandNotice` a **deux tons**, plus un. Le beige — `noticeBeige`, sur un verre
  dépoli, plus doux que `Beige Darker` (Hugo, 17/09/2026) — dit l'état des
  choses ; `.information`
  — filet, pictogramme et aplat en `MemoBookColor.information` — répond à un
  geste : pourquoi cette ligne ne mène nulle part, pourquoi ce réglage n'est pas
  ouvert. Il ne remplace pas `ErrorBanner` : rien n'a raté. Un troisième ton,
  `.warning` — même dessin, à l'orange `MemoBookColor.warning` —, dit une
  limite **définitive** : la cible de pages qui ne peut plus changer (Hugo,
  15/10/2026).
- **Ce qu'on ne peut pas faire pâlit, ça ne se désactive pas.** Un `disabled`
  avale le geste et n'explique rien ; l'app passe le contrôle à 40–45 %, le
  laisse **tapable**, et l'appui pose un `BrandNotice(tone: .information)` qui
  nomme la cause *et* donne la sortie. C'est ce que font
  `BrandSegmentedPicker(isAvailable:onUnavailable:)`,
  `BrandToggleCard(isAvailable:onUnavailable:)`, les lignes d'action des
  couvertures, et la carte « Bientôt disponible » de la feuille « Nouveau
  carnet » — celle-ci au **beige** et non au gris, parce qu'elle n'est pas
  cassée, elle n'est pas encore là.
- `BrandSearchField` est **le** champ de recherche, distinct de
  `BrandTextField` : l'un filtre ce qui est en dessous, l'autre saisit une
  valeur dans un formulaire. `BrandGauge` est **la** jauge — elle se lit, elle
  ne se règle pas, et elle n'a que deux couleurs : le vert d'action, et le rouge
  sémantique quand tout est dépensé. Elle sert au crédit du jour (ligne et
  feuille des réglages du voyage), toujours visible pour un non-abonné : **vide
  et grise au matin, le vert avance vers la droite** à mesure qu'on raconte
  (`DailyCredit.fraction`, Hugo, 08/10/2026), et c'est le chiffre posé à côté
  qui dit le reste — « 3 min 20 restantes ». Pleine, elle rougit.
  L'avertissement des 30 dernières secondes vit dans la barre d'enregistrement,
  pas sur la jauge. `.brandComingSoon()` est **le** traitement « À venir »
  d'une carte : pâlie d'un bloc, sa pastille franche sur le coin, sans geste
  (les connecteurs du profil, le Tricount des réglages du voyage).
- `BrandDisclosureCard` est **la** carte qui se déplie — les chapitres des
  conditions d'utilisation et de la politique de confidentialité. Repliée,
  crème et filet, trois lignes ; dépliée, l'aplat bleu `outline` et tout le
  texte. L'état appartient à l'écran ; le texte, lui, est **un seul contenu**
  que la carte coupe elle-même et déroule (01/10/2026) : ce qu'on a lu reste
  en place, seul ce qui manque arrive. Elle mesure donc aussi si elle a une
  suite : sans suite, pas de chevron, et le toucher ne fait rien.
- `BrandSwipeDrawer` est **le** tiroir d'actions d'une carte : un glissé vers
  la gauche découvre ses gestes (supprimer, partager, prévisualiser un voyage ;
  retirer un co-voyageur), qui arrivent en quinconce avec le doigt ; l'appui
  long ouvre le menu contextuel du système, VoiceOver reçoit le rotor
  d'actions. Une carte qui a des gestes cachés passe par lui, elle ne réécrit
  pas le geste. **C'est une `ScrollView` horizontale à deux positions d'arrêt**
  (29/09/2026), et non un `DragGesture` : la bande se verrouille par sens avec
  la liste qui la porte — le vertical à la liste, l'horizontal au tiroir —, le
  `Button` de la carte ne prend plus un doigt qui glisse, et l'arrêt est celui
  du système, sans saut. Le `DragGesture` prioritaire d'avant volait le
  défilement vertical et sautait d'une frame à chaque ouverture.
- `PhotoFlow` (`Feature`) est **le** parcours de choix d'une photo —
  autorisation, « Prendre une photo / Choisir dans la galerie », photothèque
  ou appareil : la conversation et la photo de profil le partagent.
- `brandScrollWithoutBounce()` retire l'élastique d'une `ScrollView` — posé sur
  son **contenu**, il remonte jusqu'à l'`UIScrollView`. Une seule vue s'en
  sert, la carte de l'écran d'entrée, qui doit bloquer en bas.

### Un chargement long s'explique, partout

**Aucune attente ne reste muette plus de quatre secondes** (T331, Hugo,
09/12/2026). Une roue dit « ça travaille » ; au bout d'un moment, elle ne dit
plus rien, et une requête peut tourner 60 s avant d'échouer. Trois temps, écrits
une fois dans `MemoBookCore/LongWait.swift` :

| Depuis | Ce qu'on lit |
|---|---|
| moins de 4 s | rien — un mot qui paraît et s'en va clignote |
| 4 s | le mot de l'écran, sinon « Encore un instant… » |
| 15 s | « C'est plus long que prévu, on continue. » |

Un écran ne compte jamais lui-même. Il choisit l'un des trois :

- **un bouton** : rien à faire, `BrandButton(isLoading:)` change son libellé
  tout seul. `waitingTitle:` quand on sait ce qu'on attend ;
- **des barres d'attente** : `.brandLongWait(model.isLoading)` sur l'écran, avec
  `clearance:` s'il a un bouton en pied ;
- **une roue** : `BrandLongWait()` à côté d'elle.

⚠️ **Le mot dit ce qui se passe vraiment.** « On confirme ton paiement… » ne
paraît qu'une fois la carte acceptée (`OrderModel.isConfirmingPayment`), pas
pendant qu'on la saisit ; et il s'arrête avec l'attente, échec compris. Un écran
qui a déjà mieux à dire — les phases de la composition, « J'écoute ton
vocal… », le bandeau hors ligne — garde ses mots, et n'en reçoit pas un second.

### Une `ScrollView` dans une barre doit se voir imposer sa hauteur

Elle est gourmande sur ses deux axes. Posée dans une barre d'outils, elle se
fait attribuer une hauteur plus courte que son contenu ; avec
`scrollClipDisabled()`, celui-ci reste **dessiné** mais tombe hors de sa zone
tactile — on le voit, et taper dessus ne fait rien. Le rail de suggestions du
chat s'y est pris deux fois. Même piège pour un `overlay` décalé hors du cadre
de la vue qui le porte : dessiné, jamais tapable.

### La durée d'un enregistrement ne se lit pas à l'horloge

`AudioRecorder` sait se mettre en pause. Dès lors, « maintenant moins le début »
est faux, et **deux dates différentes cohabitent** : `openedAt` date l'ouverture
du vocal — c'est le `recordedAt` du fichier —, tandis que `accumulated` plus le
segment en cours donnent le temps **réellement capturé**, pauses déduites.
C'est cette seconde valeur que publie `elapsed`.

C'est aussi elle — fidèle au fichier, pas à l'horloge murale — qui fait
descendre le **crédit du jour** pendant qu'on parle
(`DailyCredit.remainingMs(whileRecording:)`) : l'avertissement à 30 s, la
pulsation à 5 s et l'arrêt net à zéro se règlent sur ce que le serveur mesurera
dans le fichier.

### Un vocal en cours n'est jeté que par la croix rouge

Quitter un écran l'arrête, ne l'efface pas. `ChatModel.teardown()` appelait
`recorder.cancel()`, et le fichier partait avec : ouvrir les réglages du voyage
depuis la conversation — ils se posent **par-dessus**, donc l'écran disparaît —
effaçait ce qu'on venait de dire (T252). Il appelle maintenant
`AudioRecorder.keepForLater()`, qui suspend la capture sans rien perdre : le
micro n'enregistre pas les réglages, et le vocal est encore là au retour,
puisque l'écran reste dans la pile et son modèle avec.

Un seul geste perd un vocal, et il est explicite : la **croix rouge** à gauche de
la barre d'envoi (`ChatModel.tapDiscardRecording()`, T340). Au-delà de dix
secondes elle demande d'abord, micro suspendu ; elle ne jette que le vocal, pas
le texte commencé avant lui. Le bouton bleu de la barre, lui, suspend et reprend
— la corbeille qui prenait sa place en pause ne laissait aucun moyen de
reprendre. `cancel()` relâche la session audio comme `stop()` : un vocal jeté rend la main
aux autres apps, qu'un `.duckOthers` laissait en sourdine.

### Aux tailles de texte accessibles

Tout composant qui pose deux choses côte à côte doit savoir les empiler. Le
motif est toujours le même :

```swift
@Environment(\.dynamicTypeSize) private var typeSize
// puis : if typeSize.isAccessibilitySize { VStack … } else { HStack … }
```

C’est déjà le cas de `BrandSegmentedPicker`, `WelcomeView` et des champs
prénom/nom. Chaque nouveau composant en colonnes doit le faire aussi.

### Polices

Sora et General Sans sont embarquées comme instances **statiques générées**, pas
comme les fichiers variables du dépôt :

```bash
python3 ios/Tools/make-brand-fonts.py
```

Ne jamais éditer les `.ttf` de `MemoBookDesign/Resources/Fonts` à la main.
Le script fige aussi les interlignes Figma dans les métriques, parce que
`lineSpacing` de SwiftUI ne sait qu'**ajouter** de l'air — un interligne plus
serré que la police ne peut pas se rattraper côté code.

### Images

SVG dans `MemoBookDesign/Resources/MemoBookAssets.xcassets`, avec
`preserves-vector-representation`. On y accède par `Image(brand: "NomAsset")`.
Retirer `preserveAspectRatio="none"` des exports Figma, sinon Xcode déforme.

Le catalogue n'est **jamais rempli à la main** : des scripts l'alimentent depuis
`assets/`, et ils sont idempotents.

```bash
python3 ios/Tools/import-brand-icons.py     # assets/icons/brand-icons
python3 ios/Tools/import-lucide-icons.py    # assets/icons/lucide-icons
python3 ios/Tools/import-brand-logos.py     # assets/logos
python3 ios/Tools/import-weather-icons.py   # assets/icons/manifest.json, les cinq météo
```

⚠️ **Celui des cinq icônes météo lit le manifeste, pas un dossier** (T263,
18/11/2026). C'est le **même fichier** que `npm run icons:build` côté carnet :
le gabarit embarque ces SVG sous `mb-i-weather-…`, l'app sous
`IconWeather…`, et le jour où l'un des cinq change de dessin, les deux
suivent ensemble. Un temps qu'il fait ne doit pas se dessiner d'une façon à
l'écran et d'une autre à l'impression. Le nom d'asset se **calcule** depuis la
clé que la rédaction relève (`sun-wind` → `IconWeatherSunWind`), des deux
côtés : il n'y a pas de table à tenir d'accord.

Les icônes de marque viennent par **paires** : `Printer.svg` donne
`IconPrinter`, monochrome et destiné à `renderingMode(.template)` ;
`Printer 2.svg` donne `IconPrinterDuo`, bichrome — encre et bleu d'aplat —, à
poser **sans** mode gabarit, qui l'aplatirait justement en une couleur.

⚠️ Deux formes de SVG cohabitent dans `assets/logos`, et
`import-brand-logos.py` les distingue tout seul. Un vrai vectoriel est recopié
tel quel ; un **export d'image** de Figma — la planche entière en base64 dans un
`<pattern>`, dont le nœud ne montre qu'une découpe par la matrice d'un `<use>` —
est décodé, découpé, et écrit en PNG. Xcode ne rend pas les images incrustées
dans un SVG, et les embarquer recopierait toute la planche dans chaque icône.

Le second sert les **remplaçants** : les pictogrammes que le jeu de marque n'a
pas — les catégories de la galerie, le train du filtre « Transports ». Ils
viennent de Lucide et non de Figma, la seule exception à la règle « les assets
viennent de Figma », nommée dans `docs/archive/ui-development-journal.md` §13. Leur clé est
résolue par `MemoBookDesign/LucideIcon.swift`, qui retombe sur une boussole pour
une clé inconnue : ajouter une catégorie en base ne demande pas de livrer une
version.

⚠️ **L'exception s'est élargie le 16/11/2026** (décision de Hugo). Elle ne
couvrait que des pictogrammes de **contenu** — des images qu'on regarde.
`rotate-cw` est le premier pictogramme de **commande** : la flèche circulaire
de « Ré-analyser », posée sur un bouton, à côté des icônes de marque. Une
icône d'interface se compare à ses voisines, et Lucide n'a ni la même
épaisseur de trait ni les mêmes arrondis. Le détail est dans
`assets/icons/lucide-icons/README.md`, et la ligne se retire le jour où la
flèche existe en Figma. **Ce n'est pas un précédent à invoquer** : la
prochaine icône d'interface se dessine.

## Un choix de design ne s'arrête pas au dessin

Une décision de design qui demande une donnée que la base n'a pas **n'est pas
finie tant que la base ne l'a pas**. Une pastille qui compte, une ligne qui
affiche un solde, un état qui distingue deux personnes : ce sont des colonnes,
une route et un sérialiseur, pas seulement une vue.

La chaîne va toujours dans le même sens, et **la même demande la parcourt en
entier**. On ne s'arrête pas au premier maillon en laissant le reste « pour plus
tard » : l'écran a l'air fini parce qu'un jeu d'essai le remplit, et c'est
précisément comme ça qu'on livre un écran qui ment.

1. `backend/prisma/schema.prisma` — la colonne, commentée par ce qu'elle sert.
2. `npm run db:migrate` dans `backend/` — la migration, versionnée.
3. `backend/src/routes/appSerializers.ts` — le champ, **au nom près** du modèle
   Swift : ce fichier est le contrat entre les deux côtés.
4. `MemoBookCore` — le champ dans `HomeFeed`, `TripDetail` ou
   `TravellerProfile`. Un champ non optionnel doit toujours être présent dans la
   réponse, sinon c'est **tout l'écran** qui cesse de décoder, pas seulement la
   ligne concernée.
5. `backend/prisma/seed.ts` — de quoi voir le nouvel état dans le simulateur, et
   sur **les deux comptes** qu'il pose (voir plus bas).
6. La vue, en dernier.

Quand la donnée se **dérive** de ce qui existe déjà — un compteur de voyages,
les dates du voyage en cours — les étapes 1 et 2 sautent : le sérialiseur
calcule, rien n'est stocké, et une seconde vérité de moins est à tenir d'accord.
Le dire dans le commentaire du champ, pour qu'on ne cherche pas la colonne.

Et si l'écran **écrit** cette donnée, la route qui l'écrit fait partie de la
même demande. Une ligne qui s'enregistre en perdant le focus et qui ne part
nulle part est pire qu'une ligne en lecture seule : elle a l'air d'avoir marché.

L'inverse compte autant — ne pas exposer dans l'app un réglage que la base ne
sait pas retenir. Voir `docs/reglages-utilisateur.md`.

La conversation avec MEMO a sa propre fiche produit, `docs/conversation.md` :
qui parle, ce qui devient un souvenir, la fiche en trois temps, ce que MEMO ne
fait jamais. Toute session qui touche `Chat/` la lit d'abord.

## Comptes de test

`npm run db:seed` (dans `backend/`) pose **deux** comptes, mot de passe
`memobook2026` pour les deux :

| Adresse | Compte |
|---|---|
| `demo@memo-book.com` | gratuit, crédit du jour — c'est là que mène « Testing mode » |
| `demo@memobook.app` | abonné, récit illimité |

Deux, parce qu'ils ne montrent pas le même écran (modèle du 03/10/2026). **Le
compte gratuit** porte tout ce que le crédit du jour dessine : la ligne
« Crédit du jour » des réglages du voyage avec sa jauge et « Passer en
illimité », le bandeau rouge doux de la barre d'enregistrement (30 s, 5 s,
épuisé), la bulle « reviens demain » de MEMO et son appel à l'action, le
paywall depuis « Découvrir l'abonnement » du profil. **Le compte abonné** lit
« Illimité » dans les réglages, ne voit ni bandeau ni compteur, et porte la
pastille « Abonné(e) » du profil. Les statistiques s'ouvrent pour les deux.
Vérifier un écran sur un seul des deux, c'est n'en avoir vu que la moitié.

Le bac à sable de l'accueil bascule de l'un à l'autre **sans changer de
compte** — voir `SandboxPersona` — et celui des réglages du voyage rejoue le
crédit : neuf, 30 s, épuisé, abonné (`TripSettingsDebugPanel`).

## Réseau

**Quand quelque chose ne marche pas, voir `docs/debogage.md`** : où sont les
logs du serveur, comment lire la trace réseau de l'app, et le tableau symptôme
→ cause → geste. On ne devine pas une panne, on lit une ligne de log.

En développement, l'app **nomme la panne et donne la commande** au lieu
d'afficher « Connexion impossible. Vérifie ton réseau » — voir
`APIError.developerDiagnosis` et `NetworkLog`, tous deux sous `#if DEBUG`.

**Une seule identification : la session de compte.** Tout ce qui appartient à
quelqu'un — carnets, souvenirs, rendus, commandes, profil, accueil — passe par
le jeton de session, jamais par celui de l'appareil. C'est le corollaire d'une
règle de la base : **un carnet a toujours un propriétaire, et ce propriétaire
est un compte** (`memos.ownerAccountId`, NOT NULL). Le jeton d'appareil ne sert
plus qu'à s'enregistrer et à se rattacher, et il voyage alors dans le corps de
la requête. Côté client, `Credential.session` est le défaut : un appel qui ne
dit rien parle au nom du compte.

Corollaire produit : **on ne peut plus raconter avant d'avoir un compte.** Créer
un carnet exige une session.

**Un co-voyageur fait tout ce que fait le propriétaire** — raconter, envoyer des
vocaux, changer les réglages du voyage, générer le carnet, le commander. La
seule chose qui ne se partage pas est de **supprimer** le voyage : détruire le
récit de tout le monde appartient au propriétaire principal. Côté serveur, c'est
`visibleToAccount` presque partout et `ownedByAccount` sur la seule route de
suppression.

Ce qui ne se partage pas non plus, c'est l'argent : **l'abonnement pend d'un
compte, pas d'un voyage.** Chacun a le sien, et une commande retient qui l'a
passée (`print_orders.orderedByAccountId`). La cagnotte, qui pendait aussi du
compte, a été retirée de l'app (Hugo, 06/10/2026, T230).

Le mot est **co-voyageur** dans tout ce qui se lit. Le contrat d'API et la base
gardent `companions` et `memo_members` : renommer un contrat n'est pas un choix
de vocabulaire, ça se fait en une passe ou pas du tout.

**Supprimer un compte supprime tout ce qui est à lui — sauf ce qui est aussi à
quelqu'un d'autre.** Un voyage qui a au moins un co-voyageur actif **change de
main** (il passe au plus ancien, qui perd sa ligne `memo_members`) au lieu
d'être effacé : un récit écrit à plusieurs ne disparaît pas parce que l'un s'en
va. Les souvenirs du partant y restent — ils appartiennent au récit, et c'est
pour ça qu'`entries` n'a pas de colonne d'auteur. Voir
`backend/src/services/deletion.ts`, qui porte aussi les trois pièges (commandes
en `RESTRICT` avant les rendus, `media_assets` que rien ne cascade, et le
stockage S3 qui ne participe pas à la transaction).

**Aucun appel réseau ne bloque le démarrage.** L'enregistrement de l'appareil est
paresseux : `AppDependencies.ensureRegistered()` est appelé par le modèle qui en
a besoin, et son échec est l'erreur de cet écran-là (un `ErrorBanner` en ligne),
jamais un mur devant l'app.

## L'app s'ouvre sur le voyage où l'on revient

**Deux visites délibérées en 24 h, et le lancement suivant ouvre le voyage**
plutôt que l'accueil (T268, 18/11/2026). La règle vit dans
`MemoBookCore/TripVisits.swift` — sans dépendance, donc testée — et sa trace
dans `MemoBookFeature/RecentTripVisits.swift`, sur `UserDefaults`.

⚠️ **Une ouverture automatique ne compte jamais comme une visite.** Sans cette
règle, la trace s'auto-entretient : l'app ouvre le voyage, l'ouverture compte,
la condition reste vraie, et l'accueil devient inatteignable au lancement —
pour toujours. Seul un geste depuis l'accueil appelle `noter(_:)`.

Deux garde-fous de plus : le voyage se pose **au-dessus** de l'accueil dans la
pile, donc la flèche de retour y ramène ; et la reprise n'a lieu qu'une fois
par lancement, sur une pile vide — rouvrir l'app sur une conversation ne doit
pas être écrasé par ce raccourci. Les visites s'effacent à la déconnexion, avec
le reste du contenu du compte.

## Le cache local, et ce qu'il change à l'écran

**Six écrans s'ouvrent sur ce qu'on avait** : l'accueil, le profil, ses
statistiques, un voyage, ses réglages, la galerie. `ContentCache` — l'ancien
`HomeFeedCache`, devenu générique — les garde dans **Caches**, jamais
ailleurs : c'est une copie de ce que le serveur sait, iOS peut la purger, on la
redemande. Elle s'efface à la
déconnexion (`AppDependencies.forgetAccountContent()`).

**La conversation y est entrée le 08/10/2026**, d'une façon à elle : elle ne
s'ouvre pas sur le cache — elle relit toujours le serveur —, mais ses trente
derniers messages arrivés sont gardés à chaque lecture et à la sortie du fil,
et c'est **eux** qu'elle rouvre sans réseau (`ChatThread.forOfflineCache()`,
`transport.remember`), sous le bandeau « hors ligne ». Rien de ce qui est en
route : la file des envois le garde.

Ce qu'on ne garde **pas**, et c'est délibéré : les commandes — c'est de
l'argent, et un état périmé est pire qu'un état absent. Les photos passent par
le cache d'URL de l'app, porté à 256 Mo au lancement (`MemoBookApp.init()`) :
celui d'iOS ne gardait pas une photo de profil.

Le modèle reçoit **deux** fonctions : `source` comme avant, et `cached`, qui
rend ce qui est sur le disque tout de suite et sans pouvoir échouer. Il les
emploie dans cet ordre, et c'est tout ce qu'il a à savoir :

```swift
if value == nil, let stored = await cached?() { apply(stored); freshness = .restored }
let loaded = try await source()
freshness = contentFreshness(of: loaded, replacing: value)   // avant de poser
```

**Le cache n'est jamais la réponse finale**, et il n'ouvre vite qu'au *premier*
chargement : un « tirer pour rafraîchir » ne doit pas remplacer ce qui est à
l'écran par une copie plus ancienne.

**Un écran peut aussi relire tout seul, à condition de savoir s'arrêter.** La
feuille « Statistiques » (`StatisticsModel.watch()`) relit sa route toutes les
3 s tant que le serveur annonce des relevés en attente, et cesse dès que la
file est vide ou après deux minutes sans changement. Pas de connexion ouverte,
pas de minuterie globale : une `.task(id:)` sur le compteur de livraisons de la
file des vocaux, qui meurt avec la feuille. C'est le motif à reprendre pour
tout écran qui attend un job serveur.

⚠️ **Un écran qui change sous les yeux doit le dire.** C'est le risque que le
cache introduit : on lit une page, trois valeurs bougent, rien ne le signale.
`.brandRefreshFlash(model.freshness.isUpdated)` joue un balayage — et une
annonce VoiceOver, plus de pastille « Mis à jour » : elle prenait trop de place
sur le contenu, le clignotement des chiffres suffit (Hugo, 17/09/2026 ;
`showsBadge:` la garde pour l'aperçu PDF). **Seulement sur un vrai
changement** — jamais à la première arrivée, jamais sur une réponse identique :
un écran qui clignote à chaque ouverture apprend à ne plus être regardé.

## Hors ligne

**L'app marche sans réseau, et le dit.** Trois pièces, chacune avec une seule
responsabilité :

| Pièce | Où | Ce qu'elle fait |
|---|---|---|
| `Connectivity` | `Networking` | une **valeur** — une fonction qui rend un flux « en ligne / hors ligne », `NWPathMonitor` derrière. Un test en fabrique une qu'il pilote |
| `PendingRecordingStore` | `Recording` | la file **sur le disque**, un acteur — un `PendingTurn` par tour : vocal, texte ou photos, avec ses fichiers à côté |
| `PendingTripStore` | `Feature` | les voyages créés hors ligne, **sur le disque** — un `PendingTrip` par voyage : son brouillon entier et le compte qui l'a créé |
| `RecordingOutbox` | `Feature` | décide d'envoyer ou de garder, vide la file au retour du réseau — **les voyages d'abord, ce qu'on y a raconté ensuite** —, et dit le sort de chaque tour (`turnDeliveries()`) et de chaque voyage (`tripSync(for:)`) |

`AppDependencies` monte la file au démarrage (`outbox.start()`), pas à
l'ouverture d'un écran : c'est ce qui permet de savoir qu'on est hors ligne
**avant** de dessiner l'accueil, et de repartir avec ce qu'un lancement
précédent avait laissé en attente. Un envoi commencé continue quand on quitte
l'accueil.

**Tout ce qu'on dit passe par elle** (22/09/2026) — le vocal de l'accueil comme
un texte, un vocal ou des photos envoyés depuis la conversation. Un tour est un
`OutgoingTurn`, avec l'identifiant que le serveur reprendra : parti deux fois,
il n'est jamais deux fois dans le fil. La conversation ne tient pas la file en
main : son `ChatTransport` reçoit `send` (qui rend `.queued` au lieu
d'échouer), `waiting` (ce qui attend pour ce fil, reposé en bulles à
l'ouverture) et `deliveries` (le flux des tours partis, avec le reçu du
serveur). Le vocal de l'accueil va à **un** carnet, le premier en cours — celui
dont la conversation s'ouvre avec la bulle déjà posée.

**Un refus faute de crédit n'est pas un refus définitif** (03/10/2026) : un
`429 daily_credit_exhausted` garde le tour sur le disque jusqu'à `resetsAt`
(lu dans le corps du refus), et il repart tout seul ; la bulle dit « Partira
demain », en gris, et non « Non envoyé · Réessayer ». Les autres 4xx gardent
leur sort.

**Un voyage se crée hors ligne de bout en bout** (Hugo, 01/10/2026). L'app
tire son UUID (en minuscules) à la validation de l'avant-dernière étape, le
garde sur le disque (`outbox.saveTrip`) et passe tout de suite au code d'accès :
**seul le code attend le serveur** — barre d'attente, « Partager » gris.
« Commencer ! » ouvre le voyage quand même : l'accueil
(`mergingLocalTrips(into:)`), l'écran du voyage et la conversation le montrent
d'après son brouillon tant que le serveur ne l'a pas. `POST /v1/trips` reprend
l'identifiant et **se rejoue** (même voyage, même code, dernier brouillon) : un
retour en arrière renvoie simplement la création. Un tour destiné à un voyage en
attente attend avec lui — envoyé avant, il rendrait 404 et serait perdu. Un
voyage en attente appartient au compte qui l'a créé (`outbox.setAccount`) :
un autre compte ne le voit ni ne l'envoie.

**La conversation s'ouvre sans réseau** sur un fil **local**
(`ChatTransport.offlineThread`, `ChatThread.offline`) : l'accueil de MEMO, ce
qui attend, et une boîte « Tu sembles hors ligne ». Ce n'est pas un cache — le
fil n'en a toujours pas, voir plus haut. Seule une panne de transport l'ouvre
(ou un voyage pas encore reçu) ; une erreur du serveur se dit.

Dans le bac à sable, « Passer hors ligne » coupe aussi le double de l'API
(`SandboxNetwork`) : l'accueil, le voyage et le fil répondent comme sans
réseau, et le parcours se rejoue entier.

### Ces deux formats sur le disque ne se renomment pas

Les deux files — `PendingRecordingStore` et `PendingTripStore` — sont les
**seuls** endroits où vit quelque chose que le serveur n'a jamais vu. Et
elles sont relues d'un format écrit par la **version d'avant** : une mise à
jour les trouve telles que le build précédent les a laissées.

D'où la règle : **un champ de ces deux formats ne se renomme pas, ne devient
pas obligatoire, ne change pas de type.** Ce qu'il faut ajouter s'ajoute en
option, et ce qui existait se relit toujours — c'est ce que fait
`PendingTurn.init(from:)` pour les fiches d'avant le 22/09/2026.

Le filet est dans `ios/Tests/VersionUpgradeDataTests.swift` et son jumeau
`android/feature/.../VersionUpgradeDataTest.kt`. Ils figent le format **octet
pour octet**, tel qu'une version livrée l'écrit. Un cas qui devient rouge n'est
pas un cas à corriger : c'est un format qu'on vient de casser, et il faut
l'accompagner d'un décodage de l'ancien. Vérifié en cassant le format exprès —
six cas sur onze rougissent côté iOS, trois sur dix côté Android (16/11/2026).

Pourquoi ça compte plus qu'il n'y paraît : une fiche qu'on ne sait plus lire ne
fait **aucun bruit**. Elle part en quarantaine, l'écran ne la montre plus, et
la personne découvre un jour que son vocal de la veille n'est jamais parti.

Trois règles portent tout le reste :

1. **Ce qui n'existe nulle part ailleurs va dans `Application Support`, jamais
   dans `Caches`.** Un vocal en attente est le récit de quelqu'un et rien ne le
   régénère ; iOS vide les caches sous pression disque. Le dernier accueil reçu,
   lui, est une copie de ce que le serveur sait — il est dans `Caches`, et il
   s'efface à la déconnexion (`AppDependencies.forgetAccountContent()`).
2. **« En ligne » ne veut pas dire « l'API répond ».** `NWPathMonitor` dit
   qu'une interface est montée : un portail captif se déclare satisfait. Un
   envoi qui échoue au **transport** retourne donc dans la file, même en ligne.
3. **Un refus du serveur n'est pas une panne.** Un 4xx sort le vocal de la file
   et s'affiche : garder un souvenir que le serveur refusera à chaque fois, ce
   serait promettre une arrivée qui n'aura jamais lieu. Une réponse illisible
   (décodage) compte au contraire comme **arrivée** — l'appel a abouti, le
   renvoyer mettrait le souvenir deux fois dans le carnet.

Ce que l'accueil en montre est **une icône**, à gauche de la photo de profil, et
rien quand tout va bien (T329) : barrée sans réseau, avec le nombre de messages
en attente, verte deux secondes quand tout est arrivé. La toucher ouvre sa
phrase. La règle est dans `MemoBookCore/HomeConnection.swift` ; « Passer hors
ligne » et « + vocal en attente », dans le bac à sable, la rejouent. La boîte
qu'elle remplace est racontée dans `docs/archive/ui-development-journal.md` §9.3.

### Rien ne tient dans la seule mémoire (T328)

**Ce qui part est écrit avant de partir.** `RecordingOutbox` range le tour sur
le disque, l'envoie, et ne l'efface qu'une fois arrivé : une app tuée en plein
envoi le retrouve. `inFlight` dit lesquels sont en vol — un vidage ne les
renvoie pas, l'accueil ne les compte pas « en attente ».

**Ce qui n'est pas parti est gardé aussi.** `ComposerDraftStore` tient le texte
et le vocal de la barre, par compte et par voyage, dans `Application Support`.
⚠️ Le vocal en cours s'écrit en **ADTS** (`.aac`) et non en `.m4a` : un `.m4a`
que personne n'a refermé ne se lit pas, et c'est exactement ce que laisse un
téléphone qui s'éteint. `VoiceDraftJoiner` en refait un `.m4a` à l'envoi, sans
réencoder. Seule la conversation passe `keepingIn:` ; la feuille de l'accueil
enregistre encore dans un fichier temporaire.

**App fermée, trois relais** (`BackgroundSending`) : trente secondes pour finir
ce qui part ; puis `BackgroundUploads`, une `URLSession` de fond, qui envoie
sans l'app dès qu'il y a du réseau ; puis l'actualisation en arrière-plan, pour
ce qu'iOS ne sait pas faire seul (créer un voyage avant d'y ranger ses tours,
monter les pleines définitions, repartir à minuit). Un envoi de fond qui
n'aboutit pas ne dit rien : la fiche est restée, et c'est la file qui sait lire
un refus. ⚠️ **Balayer l'app du sélecteur arrête tout ça** : c'est la règle
d'iOS. Rien n'est perdu, ça repart à l'ouverture.

## Ce qui vit hors de l'app

**Une seconde cible Xcode depuis le 02/12/2026** (T323, T324) :
`MemoBookWidgets`, déclarée dans `project.yml`, embarquée par l'app. Elle porte
deux choses, et c'est pour ça qu'elle n'a été ouverte qu'une fois :

| Ce qu'elle porte | Ticket | Quand ça se voit |
|---|---|---|
| `Widgets/RecordingLiveActivity.swift` | T323 | **pendant** qu'on parle — Dynamic Island et écran verrouillé |
| `Widgets/TellSomethingWidget.swift` | T324 | pour **commencer** à parler — écran d'accueil et écran verrouillé |

**Un widget est un autre processus**, et c'est la seule chose à retenir : il ne
voit ni les modèles d'écran, ni le cache de contenu, ni l'`UserDefaults` de
l'app, ni les deux files du disque. D'où les trois règles qui suivent.

**1. L'extension ne lie que `MemoBookDesign`** (et `MemoBookCore` derrière lui).
Pas `MemoBookFeature`, qui tirerait le SDK Google et celui de Stripe dans un
processus qui dispose d'une poignée de mégaoctets. Tout ce que les deux côtés
partagent vit donc dans `Core` : `RecordingActivity` (ce que l'îlot montre),
`CurrentTripSnapshot` (le voyage en cours), `WidgetKind` (l'identifiant de la
tuile). ⚠️ `CurrentTripStore` y pose un `UserDefaults`, alors que
`RecentTripVisits` avait justement été mis dans `Feature` pour l'éviter — c'est
la seule exception, et la raison est celle-là : ce qui doit être lu des deux
côtés n'a pas d'autre maison.

⚠️ **Lier `Design` recopie ses 6,3 Mo de ressources dans l'extension** — les
polices (900 Ko), dont elle a besoin, et le catalogue d'images (5,4 Mo), dont
elle n'ouvre rien. Le prix de la fidélité de marque sur une tuile, payé une
fois. Le jour où le poids du binaire compte, la sortie est de scinder les
ressources de `Design` en une cible à elles, pour que l'extension prenne le
code sans les images.

⚠️ **Les polices s'enregistrent par processus.** `BrandFonts.registerIfNeeded()`
est appelé par `MemoBookApp.init()` *et* par `MemoBookWidgetsBundle.init()` :
sans le second, Sora et General Sans tombent sur la police du système et la
tuile ne ressemble plus à l'app.

**2. Le groupe d'app est la seule mémoire commune.** `group.com.memobook.app`,
déclaré sur les deux cibles. L'accueil y dépose « le premier voyage en cours »
— celui-là même que vise le vocal du gros bouton — et la tuile le nomme.
⚠️ **Rien n'y est déposé depuis le bac à sable** : son jeu d'essai annoncerait
« Rome » à quelqu'un qui n'a aucun carnet. Et la déconnexion l'efface : une
tuile sur un écran d'accueil se lit par n'importe qui.

⚠️ **La capability « App Groups » doit être activée sur les deux App ID** dans
le portail Apple Developer (`com.memobook.app` et `com.memobook.app.widgets`).
La signature automatique crée le groupe d'elle-même quand le compte en a le
droit ; sinon elle échoue en nommant l'entitlement. Et sans le groupe,
`UserDefaults(suiteName:)` rend un objet qui n'écrit nulle part **en silence** —
d'où une tuile qui ne nomme aucun voyage et marche quand même.

**3. Le widget n'enregistre pas, il ouvre l'app.** Un widget n'a ni session
audio, ni mode d'arrière-plan : le micro lui est fermé par construction. Il
ouvre `memobook://record`, et `RootView` pose la feuille bleue sur l'accueil —
elle s'enregistre d'elle-même depuis le 14/09/2026. ⚠️ **Le lien ne porte aucun
identifiant de voyage**, et c'est délibéré : l'instantané qu'une tuile affiche
peut dater de trois semaines, et c'est l'app qui choisit la destination du vocal
sur l'accueil qu'elle vient de relire. Un lien qui porterait l'identifiant
ferait arriver un souvenir dans un voyage terminé parce qu'une tuile n'avait pas
été redessinée.

### La Live Activity est tenue par l'enregistreur, pas par un écran

Deux écrans ouvrent le micro — la feuille bleue (`RecordingModel`) et la barre
du chat (`ChatModel`) —, mais tous deux passent par le même `AudioRecorder`.
C'est lui qui tient `RecordingActivityCenter`, et c'est la bonne place pour une
raison qui n'a rien d'esthétique : **lui seul sait qu'un appel vient de prendre
le micro** (`RecordingInterruption`, T323). Posée dans les écrans, l'activité
aurait affiché un chrono qui court pendant tout l'appel — le mensonge exact que
T323 défait.

⚠️ **Le chrono de l'îlot ne se transmet pas, il se déduit.** L'activité porte la
date dont il part — « maintenant moins ce que le fichier contient », pauses
déduites (`RecordingActivity.countingFrom`) — et le système compte à l'image.
Envoyer la durée chaque seconde dépenserait tout le budget de rafraîchissement
pour afficher ce qu'une horloge sait déjà.

🔴 **La frise de l'îlot n'est pas celle de l'écran, et ne peut pas l'être.**
Chaque image y est une mise à jour qu'iOS peut refuser : on en pousse quatre par
seconde, chaque barre portant le **pic** de sa tranche. On voit le rythme de sa
voix, pas le détail de ses syllabes. C'est un plafond du système — un îlot moins
vif que la feuille n'est pas un bug. `NSSupportsLiveActivities` et
`NSSupportsLiveActivitiesFrequentUpdates` sont dans l'Info.plist ; sans la
première, l'îlot reste vide **sans le moindre message**.

🔴 **Aucune `Activity` n'est gardée en mémoire, et ce n'est pas un choix.**
`Activity` n'est pas `Sendable`, et ses méthodes `update` et `end` ne sont
isolées à aucun acteur : en garder une dans une classe `@MainActor` puis la leur
passer est exactement ce que Swift 6 refuse — « sending main actor-isolated
'activity' to nonisolated instance method 'end' ». `RecordingActivityCenter` ne
retient donc qu'un `Bool`, et retrouve l'activité dans le registre
d'ActivityKit **à l'intérieur** de la tâche qui l'emploie. La règle à tenir si
on y ajoute une opération : **ses fonctions `nonisolated` ne prennent ni ne
rendent jamais une `Activity`** — sinon les trois erreurs reviennent. Et ce qui
franchit la frontière, ce sont les `id` : des `String`, relevés avant, pour que
fermer les anciennes ne ferme pas celle qu'on vient d'ouvrir.

⚠️ **L'état de l'activité traverse deux processus, donc il se sérialise**, et
une extension restée en mémoire le temps d'une mise à jour de l'app doit le
relire. Même prudence que pour les deux formats du disque : on ajoute en option,
on ne renomme pas. Un champ qu'on ne sait plus lire ne fait aucun bruit — l'îlot
se fige, et personne ne sait pourquoi.

## Figma

Le MCP Figma est **cher et rationné** (quota atteint en ~3 appels sur le plan
Starter). Donc :

- un seul `get_design_context` par écran, sur le nœud le plus haut qui suffit ;
- `get_variable_defs` pour les tokens : réponse minuscule, à privilégier quand
  seules les couleurs ou les typos manquent ;
- `get_metadata` pour vérifier une largeur ou une hiérarchie, jamais
  `get_design_context` ;
- ne **pas** relancer un appel après une modif de maquette si l'intention est
  décrite en français dans la demande — l'appliquer directement.

Le code renvoyé est du React/Tailwind de **référence**, à traduire, jamais à
transposer littéralement : les positions absolues et largeurs fixes des
maquettes doivent devenir des layouts fluides.

## Vérification

Un écran n'est fini que vérifié en simulateur sur trois axes :
petit écran (SE 3e gén., 375 × 667), grand (17 Pro Max), et Dynamic Type
accessible (`xcrun simctl ui <device> content_size accessibility-extra-extra-extra-large`).
C'est là que se voient les débordements, les textes rognés et les cibles
tactiles perdues.

⚠️ **Ce qui vit hors de l'app, lui, demande un téléphone.** La Dynamic Island
n'existe pas dans le simulateur, et un widget posé sur un écran d'accueil ne se
juge qu'une fois posé. Trois choses à regarder, et aucune ne se compile :

- l'îlot **pendant un appel** — chrono figé, frise éteinte, et toujours en pause
  quand on raccroche si c'était le voyageur qui avait suspendu ;
- la frise de l'îlot **en vrai** : quatre barres par seconde est un plafond du
  système, et c'est là qu'on voit si ça suffit à lire sa voix ;
- la tuile sur un écran d'accueil **chargé**, où le crème de la marque se
  retrouve à côté de tout le reste.
