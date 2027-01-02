# La conversation avec MEMO

> Ce que fait le chat, ce qu'il fait d'un vocal, ce que MEMO dit et ne dit
> jamais, et ce qui reste à construire pour qu'il fonctionne réellement.
>
> Écrit le 22/09/2026 avec Hugo, à partir de l'état du code (`main @ c64a0c8`)
> et des décisions listées en fin de fichier. Le ticket Notion « Module
> Conversation avec MEMO » renvoie ici : **ce fichier fait foi**, Notion en est
> la copie que Hugo partage. La fiche d'écran (mesures, composants, états) reste
> dans `archive/ui-development-journal.md` § 14 ; ce document dit le **produit** et le
> **contrat**, pas le dessin.

## 1. Qui parle

**MEMO est le personnage.** Une seule voix, une seule bulle blanche, un seul
prénom. Le voyageur ne parle jamais à « un agent » : il parle à MEMO.

Derrière lui travaillent les agents de `agents/`, et le voyageur n'a pas à
savoir lequel :

| Agent | Ce qu'il fait pour MEMO | État |
|---|---|---|
| **Conversation** (`agent-conversation.md`) | Sa voix : écouter, reformuler, relancer, classer ce qu'on lui dit | En production (Claude Sonnet 5) — le fichier **est** le prompt système |
| **Transcription & Rédaction** (`agent-transcription.md`) | Son écrivain : transformer un vocal en texte fidèle et agréable à lire | En production (OpenAI `gpt-4o-transcribe`, puis Claude Opus 5) |
| **Photo** (`agent-photo.md`) | Choisir et ordonner les photos d'un souvenir | Non implémenté — phase 2 |
| **Mise en page** (`agent-layout.md`) | Composer le carnet sans réécrire un mot | En production, à l'aperçu |
| **Modération** (`agent-moderation.md`) | Dernier filtre avant impression | Non implémenté — fin de chaîne, jamais dans le chat |

Quand la rédaction est prête, c'est **MEMO** qui dit « voilà ce que j'ai
compris ». Quand la transcription échoue, c'est MEMO qui dit qu'il n'a pas
réussi à écouter.

**Ce que Hugo veut du texte** (21/09/2026) : « garder l'authenticité du vocal
mais ajouter du liant, pour que le texte soit toujours fidèle à celui qui parle
mais aussi sympa à lire ». C'est exactement le prompt de rédaction déjà en
production — § 1 Fidélité, § 3 La voix du voyageur, § 4 Fluidité. Le liant est
**narratif** : on enchaîne comme un récit, pas comme une liste. On n'ajoute pas
de chaleur à quelqu'un de sobre — « ne pas rendre lyrique quelqu'un de sobre »
reste la règle. Ce chantier ne touche pas à ce prompt.

## 2. Un fil par voyage

- **Un seul fil par voyage.** Les messages portent leur étape (`stepId` — celle
  de leur souvenir, servie par le serveur), ils ne sont pas rangés par étape.
  **Un récit, une étape** (Hugo, 12/10/2026) : chaque vocal ou texte raconté
  ouvre sa propre carte sur l'accueil du voyage, même deux fois au même
  endroit — c'est la règle de la fiche « Retranscription étape N » et de
  « Ton carnet compte une étape de plus » (`services/tripFacts.ts`). Les
  photos rejoignent le récit dont MEMO les a demandées
  (`payload.asksPhotosFor` → `payload.forEntryId`), ou l'étape dont on a ouvert
  la carte. **Ouvrir une carte d'étape se pose sur son récit** — la bulle qui
  l'a racontée, en haut de l'écran, sa fiche dessous.
- **Le retour en bas est une flèche** (T314, 27/11/2026), dans un rond, et il
  ne paraît que **loin** du bas : dans les dix derniers messages, on y est
  presque. La pastille d'avant portait son nom en toutes lettres et cachait,
  par-dessus le fil, la bulle qu'on était remonté lire.
- **Les photos se rangent à leur format** (T305, 27/11/2026) : une rangée
  remplit la largeur de la bulle, ses photos y gardent leur forme — carré,
  portrait, paysage —, et un nombre impair ne laisse plus de trou : la
  dernière prend toute la largeur. Les formats viennent du serveur
  (`photoWidthPx`), jamais de l'image chargée : une hauteur de bulle qui se
  découvre en cours de route ferait sauter le fil.
- **L'ascenseur du système sur le fil** (T312, 27/11/2026) : le seul écran de
  l'app qui le montre, parce que c'est le seul où l'on parcourt des centaines
  de bulles sans savoir où l'on en est.
- **Le clavier n'avale plus les dernières bulles** (T313, 27/11/2026) : au bas
  du fil, l'ouvrir laissait passer les deux dernières derrière lui, sans
  pastille pour revenir — le fil se croyait toujours en bas. Il suit
  maintenant le clavier comme il suit le pied qui grandit : seulement si on
  était déjà en bas, jamais en volant un défilement à qui lit plus haut.
- **Remonter le fil, c'est lire** (T289, 27/11/2026) : la barre de saisie et
  ses propositions descendent par le bas, et le fil récupère leur hauteur.
  Elles reviennent au premier geste vers le bas, d'office une fois en bas, et
  dès qu'on se remet à parler — elles ne s'effacent jamais pendant qu'on écrit
  ou qu'on dicte. La pastille « Retourner en bas » reste : c'est le chemin du
  retour.
- **Pendant qu'un vocal se transcrit, on ne montre rien** (T316, 27/11/2026) :
  pas de fiche en construction, juste un petit 👂 posé à côté des deux coches,
  sur le vocal lui-même. La fiche paraissait dès l'arrivée du vocal, avec un
  tourniquet et « Je n'ai pas encore la transcription » — une bulle vide sous
  le message qu'on venait d'envoyer, qui disait une attente que les coches
  disent déjà. Elle arrive maintenant **avec son texte**.

  ⚠️ Le fil, lui, la porte depuis le début : c'est cette fiche-là qui tient le
  sondage en vie jusqu'à ce que la transcription arrive. L'écran en cache une,
  le modèle les voit toutes (`visibleMessages` et `messages`).
- **Pendant que MEMO écrit, les propositions s'en vont** (T306, 27/11/2026).
  Elles descendent derrière la barre d'envoi — c'est de là qu'elles venaient —
  et les suivantes en remontent quand elles sont prêtes. La bande **garde sa
  hauteur** pendant ce temps : sans elle, la barre raccourcit au moment où le
  message part, et le fil épinglé en bas se tasse sous la bulle qu'on vient de
  poser (T207).

  Elle tenait cette place avec trois puces grises qui chargeaient. Le reflet
  qui les traversait disait « ça tourne » au moment précis où MEMO écrit déjà
  dans le fil, en trois points : deux attentes pour un seul tour, et la plus
  bruyante était celle qui n'avait rien à dire.
- **Une puce qui ne dit rien ne vole pas** (T304, 27/11/2026). Une puce
  **parle** : son libellé part en bulle bleue, et c'est pour ça qu'elle décolle
  de la barre vers le fil (T207). Deux n'envoient rien — « Importer des
  photos » et « Voir ma page » : elles ouvrent un outil. Leur bulle partait
  quand même, arrivait en bas et s'effaçait sans rien laisser : un message
  perdu, pour qui le regarde. `ChatSuggestion.Intent.speaks` dit laquelle
  parle, et seules celles-là volent.
- **Les gestes d'une fiche de MEMO** (T288, 26/11/2026) : son appui long ouvre
  les cinq siens — ré-analyser, modifier à la main, **changer les dates**,
  **changer le nom du lieu**, supprimer. Le pendant de l'appui long sur une
  bulle du voyageur (T270), qui, lui, copie, partage, déplace et supprime.
  Les deux premiers existaient déjà, posés sur la fiche ; le menu les réunit
  avec les trois autres, parce que c'est là qu'on cherche ce qu'on peut faire
  d'un souvenir. Rien sur une fiche qui écoute ou qui rédige : il n'y a pas
  encore de texte à corriger.
- **Une date et un lieu déduits se reprennent à la main** (T288) : ce que la
  rédaction a compris du récit (T308, T280) est juste la plupart du temps, et
  faux quelquefois — un « hier » dit un lundi férié, une ville nommée en
  passant. La correction se range **à côté** de sa lecture, jamais à sa place
  (`entries.pinnedLivedFromDay`, `pinnedPlaceName`) : une relance de la
  rédaction réécrit sa version et ne touche pas à la main, et « revenir aux
  dates déduites » lui rend la parole d'un simple `null`. C'est le même motif
  que le texte corrigé à côté du texte rédigé.

  Le nom écrit à la main **renomme l'étape sans rien regrouper** : le
  découpage reste celui que les récits dictent. Deux fiches renommées du même
  nom restent deux étapes — renommer ne doit pas déplacer un souvenir ailleurs
  sans qu'on l'ait demandé.
- **Un appui simple choisit une bulle** (T286, 26/11/2026) : elle se cerne
  d'un liseré bleu, et **les puces du bas répondent à elle**. Jusque-là elles
  répondaient au fil entier — sa dernière bulle décidait pour tout le monde,
  alors qu'elles répondent en réalité à un message précis. Le serveur rend
  donc, pour chaque bulle, celles qu'il aurait proposées **si le fil
  s'arrêtait là** (`suggestionIdsByMessage`, la même règle lue autant de fois
  qu'il y a de bulles). Un second appui relâche ; parler relâche aussi — ce
  qu'on vient de dire est la nouvelle fin du fil. Le liseré épouse la forme de
  la bulle, queue comprise, et il est **bleu soutenu** : le fond d'une bulle du
  voyageur est déjà le bleu clair. Une bulle sans puces à elle — un sondage, un
  serveur d'avant — laisse celles du fil : mieux vaut celles d'avant qu'une
  bande vide.
- **Une bulle garde la place où elle a été posée** (T309, 26/11/2026). Le fil
  s'ordonne sur `chat_messages.postedAt` — l'instant du **geste**, envoyé par
  l'app avec le tour —, et `seq`, le rang d'arrivée, ne fait plus que
  départager deux bulles du même instant. Les photos de Maÿlis attendaient le
  réseau pendant des jours : rangées à leur arrivée, elles tombaient sous tout
  ce qui avait été dit entre-temps, puis se posaient ailleurs en arrivant.
  Elles ne bougent plus. **La réponse de MEMO prend l'instant de sa question** :
  un échange ne se coupe pas en deux. Une app qui n'envoie rien — ou tout ce
  qui précède le 26/11 — se range à l'arrivée, comme avant, et le serveur tient
  l'instant annoncé à distance de l'absurde : jamais dans l'avenir, jamais plus
  vieux qu'un an (`postedAtFrom`). **L'ouverture de MEMO prend l'instant du
  tour qu'elle précède**, et `seq` la met devant — elle est écrite la
  première : sans ça, elle se posait quelques millisecondes après lui, et MEMO
  disait bonjour **après** la première phrase du voyageur (vu en CI). ⚠️ À ne pas confondre avec `sentAt`, que
  l'app affiche : lui est la date du **souvenir** — la prise de vue d'une
  photo, le jour raconté d'un vocal.
- **Le fil vit sur le serveur.** On le retrouve d'un autre téléphone, et un
  co-voyageur le voit. L'app le relit toujours au serveur ; elle ne garde que
  ses trente derniers messages, pour le rouvrir **sans réseau** sous le
  bandeau « hors ligne » (08/10/2026, § 9).
- **Le fil est commun aux co-voyageurs.** C'est le récit du voyage, pas une
  messagerie privée. Dès qu'ils sont deux, chaque bulle bleue porte le prénom de
  qui parle. Les **souvenirs**, eux, restent sans auteur : le carnet parle d'une
  seule voix (`agent-transcription.md` § 3).
- **MEMO parle le premier**, une seule bulle d'ouverture, qui se termine déjà
  par une question. La relance du jour (« Comment ça se passe à Trastevere ? »)
  ne vient **jamais** dans le fil : elle est faite pour la carte de l'accueil du
  voyage et pour la notification qui la portera un jour.
- **Un voyage qui a déjà des souvenirs** (racontés depuis l'accueil, avant que
  le chat existe) les retrouve dans son fil : une bulle par souvenir, suivie de
  sa fiche, dans l'ordre des dates. Les réponses passées de MEMO n'existent pas ;
  seule l'ouverture précède.

## 2 bis. Le contexte du voyage, avant la première étape

**Décidé par Paul le 28/09/2026.** À la première ouverture du fil, une seule
puce : **« Je te raconte le contexte de mon voyage »** 🧭. On pose le décor
avant de raconter la première journée ; c'est ce qui fait écrire « Clara » et
non « une amie » à la page 2, et ce qui évite à MEMO de demander « qui est
Léo ? » à la dixième étape.

**Ce qu'il faut pour que le contexte soit posé** — cinq lignes, dans cet ordre :

| Ligne | Complète quand |
|---|---|
| Pays de départ | un pays est dit |
| Voyageurs | un nombre, narrateur compris (« seul » = 1, « en couple » = 2) |
| Compagnons de route | **un prénom par compagnon** — « on est quatre » avec deux prénoms, ce n'est pas fini |
| Dates | les dates du voyage, telles que dites |
| Genre de voyage | road trip, city trip, trek, farniente… |

Et, s'ils viennent, sans jamais les réclamer : l'itinéraire prévu, le lien avec
chaque compagnon (« ma femme », « un ami d'enfance »), l'occasion (lune de
miel, anniversaire), le moment où l'on raconte (avant, pendant, après).

**Comment ça se passe.**

1. La puce : MEMO invite à tout raconter d'un coup, comme à un ami, à l'oral
   ou au clavier. Pas de puce sous l'invitation — le composeur suffit.
2. Chaque tour du voyageur est **écouté** : le modèle extrait ce qui a été dit
   et le reformule en une phrase, sans question. **Le code** voit ce qui
   manque et pose **la** question de la première ligne vide. Une question par
   tour, jamais deux, jamais une déjà répondue.
3. Tant qu'il manque une ligne, la puce **« Je compléterai plus tard »** ⏭️
   referme le contexte sans insister ; il se complète au fil du récit.
4. Tout y est : MEMO le dit, et propose de raconter la première journée.

**Rien de ce qui se dit ici n'est un souvenir** (disposition `trip_context`) :
pas d'`Entry`, pas de fiche de retranscription. Ce qu'on y raconte compte en
revanche sur le **crédit du jour** comme tout récit, vocal ou texte — plus
d'exemption depuis le 03/10/2026 (§ 6 bis). Un vocal est transcrit par le job
`converse` lui-même et son fichier pend au message
(`GET /v1/chat-messages/:id/media`). Des photos restent des souvenirs.

**Où ça vit.** `memos.tripContext` (JSON, forme dans
`backend/src/services/tripContext.ts`). MEMO le relit à chaque tour (« Le
contexte du voyage » dans son prompt, les compagnons sont connus du repli) et
l'écrivain à chaque rédaction. Il survit à « Supprimer la conversation » :
l'ouverture propose alors les puces habituelles.

**Ce que l'app en montre.** Une pastille « Contexte du voyage 3/5 » sous
l'en-tête du fil, qui se remplit à chaque réponse ; un appui ouvre la fiche,
ligne à ligne. On n'y corrige rien : on le dit à MEMO.

**Sans modèle**, le repli range la réponse dans la ligne que MEMO venait de
demander ; une première description libre est gardée pour l'écrivain, et MEMO
demande ensuite ligne à ligne.

## 3. Le tour type

### Le déroulé d'un souvenir — décidé par Hugo le 01/10/2026

« Poser trop de questions fatigue l'utilisateur. » Un souvenir suit désormais
un déroulé fixe, écrit par le code, sans modèle :

1. **Le voyageur raconte** (vocal ou texte) → la fiche de retranscription
   tombe. MEMO ne dit **rien d'autre** : ni reformulation, ni question sur le
   lieu, les gens, un détail.
2. **Le texte est prêt** (rédigé — ou brut si la rédaction a échoué) → une
   seule bulle : « Voilà ton texte pour le carnet. Il te convient ? », avec le
   trio de validation (§ 6). C'est le job de rédaction qui la pose
   (`askValidation`), parce que lui seul sait quand le texte est là.
   ⚠️ **Elle ne dit plus ce que l'écrivain a laissé de côté** (Hugo,
   16/11/2026 — « le chat ne veut pas ajouter certains éléments sous prétexte
   qu'il ne les comprend pas »). Elle le disait : « Je n'ai pas compris
   « je tarbé » : je l'ai laissé de côté. » L'intention était bonne —
   prévenir plutôt que perdre en silence — mais répétée à chaque souvenir, la
   phrase sonnait comme un refus.

   **Le comportement ne change pas** : l'écrivain n'imprime toujours que ce
   qu'il a compris (`doubts`, § 1), et c'est ce qui empêche le carnet
   d'affirmer « des Australiens totalement je tarbé ». Ce qui change, c'est
   qu'on ne le dit plus — **la bascule « Mot pour mot » de la fiche porte
   déjà le passage**, à une touche de là. MEMO répétait ce que l'écran
   montrait.

   Le maillon qui autorise ce silence est la **transcription**, qui garde
   tout ; un cas de `chat.test.ts` le tient. Le jour où elle perdrait ce que
   l'écrivain écarte, se taire deviendrait une perte silencieuse.
3. **On attend la validation.** Une précision tapée entre-temps (« c'était
   avec Clara ») reçoit **un ✅ sur sa bulle, et aucune phrase** (T296,
   28/11/2026) : le texte se réécrit, la fiche passe en « j'écris » juste
   au-dessus, et la question revient avec lui. MEMO disait « C'est noté, je
   reprends le texte avec ça. » — un accusé qui répétait l'écran, comme la
   phrase des doutes retirée le 16/11. Il en va de même d'une correction
   dictée, entendue. Une correction à la main, elle, reçoit toujours son
   accusé — il dit que la main l'emporte — et propose encore « Ça me
   convient ».
4. **« Ça me convient »** → « C'est enregistré… », puis **le nombre exact de
   photos** qui remplit l'étape : « Illustre ce souvenir avec 3 photos : c'est
   ce qu'il faut pour remplir sa page. » Puces : importer des photos, ou
   raconter la suite.
5. **Les photos arrivent** → MEMO demande de les valider, et dit ce que ça
   fait : « Si tu les valides, je crée la page de cette étape dans ton carnet,
   et tu pourras la prévisualiser. » Puces : « Je valide mes photos », « Ajouter
   d'autres photos ». **MEMO compare ce qui est arrivé à ce qu'il a demandé**
   (Hugo, 18/10/2026 — `photosReceivedFor`, `converse.ts`), toutes les photos
   envoyées pour ce récit comprises :
   - **il en manque** : « Il m'en faudrait encore 2 pour remplir cette étape
     comme prévu : tu en ajoutes ? Si tu valides maintenant, je compose la page
     avec celles-ci, et ton carnet aura un peu moins de photos et de pages que
     tes réglages. » Puces : « Ajouter d'autres photos » d'abord, puis « Je
     valide mes photos » ;
   - **il y en a plus** : « j'en avais demandé 3. Je les garde toutes : les 2
     en plus iront sur une page de photos à la fin de l'étape. Ton carnet
     s'écartera un peu de tes réglages… » — elles sont imprimées, sur des
     pages de photos (`ajouterSurplus`, `mise-en-page.js`) ;
   - **le carnet est à 0 %** : elles se gardent avec le souvenir, mais
     n'entrent pas dans le carnet tant que le ratio reste à 0 %.
6. **« Je valide mes photos »** → les photos sont validées et le carnet se
   recompose en fond (`ensureRenderInProgress`, le même déclencheur que
   « Valider cette étape »). Puces : raconter à l'oral, à l'écrit, puis « Voir
   ma page » (ouvre l'aperçu, n'envoie rien — intention `open_preview`).
   **L'étape suivante ne vient qu'ici.**

   **Ce que MEMO dit a changé le 26/11/2026** (T307). Il disait « C'est fait :
   je crée la page de cette étape dans ton carnet. Tu peux la prévisualiser,
   puis me raconter l'étape suivante. » Deux promesses de trop :
   « prévisualiser » arrivait avant que la composition ait commencé — elle
   prend une à deux minutes, et elle attend désormais une accalmie —, et
   « puis l'étape suivante » refermait le moment. Il dit maintenant :

   > C'est fait : la page de cette étape se prépare dans ton carnet. Si tu veux
   > lui ajouter un vocal ou d'autres photos, c'est encore le moment.

   Et « Voir ma page » n'ouvre plus le trio : **raconter d'abord, aller voir
   ensuite**. « Rien ne force à dire que le carnet est prêt dès que l'étape est
   enregistrée, mieux vaut laisser le temps d'ajouter un vocal ou des photos »
   (Hugo, 08/11/2026). Pas de puce « photos » pour autant : en reproposer à qui
   vient de valider les siennes, c'est le détail qui dit qu'il n'y a personne
   en face.

   La bulle de l'**arrivée** des photos (point 5, `photosKept`) n'a pas bougé :
   « tu pourras la prévisualiser » est au futur, et ne promet rien
   d'immédiat.
7. **L'étape sautée** (Hugo, 12/10/2026). Si l'on a raconté une étape puis la
   suivante dans la foulée, la première n'est ni validée ni illustrée. Au
   « Je valide mes photos » de la seconde, MEMO revient au récit raconté
   **juste avant** elle : pas validé → « Revenons à ton étape N « titre » : on
   ne l'a pas terminée. La voici. », sa fiche reposée au bas du fil (elle garde
   son numéro) et le trio de validation ; validé mais sans les photos demandées
   → il les redemande. Une fois par récit (`conversationState.closingAskedFor`) :
   MEMO n'insiste jamais. « Ça me convient » y répond « C'est enregistré : cette
   étape est validée elle aussi. » — elle était déjà comptée.

**La fiche** s'intitule « Retranscription étape N » — la N-ième fiche du fil
est l'étape N — et le récit prêt porte au-dessus de lui le titre que la
rédaction lui a donné (`suggestedTitle`, celui de l'étape dans le carnet).

**Le nombre de photos** (`photoRequestFor`, `converse.ts`) : un chiffre,
jamais une fourchette, rangé sur la bulle (`payload.photosAsked`) pour être
comparé à ce qui arrive. Deux parts :

1. **le ratio** — ce que le texte validé appelle au ratio photo / texte réglé
   (`photoBudget.ts`, détail dans `docs/ratio-texte-photo.md`) ;
2. **la cible** (Hugo, 18/10/2026) — quand le carnet n'atteindra pas son
   nombre de pages cible avec le récit seul, des pages de photos de plus, trois
   photos chacune (`photosForTarget`, `pageTarget.ts`). MEMO dit pourquoi :
   « Illustre ce souvenir avec 9 photos : 3 pour sa page, et 6 de plus pour
   deux pages de photos, afin que ton carnet atteigne ses 40 pages. »

Le modèle ne sert plus, sur ces tours, qu'à **classer** un texte libre
(souvenir, précision, commande). Le contexte du voyage (§ 2 bis) n'est pas
concerné : ce n'est pas un souvenir.

Ce qui suit décrit les autres tours — une question au voyageur, une réponse à
une question sur l'app.

### Les autres tours

Le voyageur raconte — un vocal, un texte, des photos. MEMO répond en **trois
phrases au plus** :

1. **Une reformulation**, une phrase, avec les mots du voyageur. Elle prouve
   qu'il a écouté ; elle ne juge pas, n'embellit pas.
2. **Une question précise** sur ce qui manque au souvenir, dans cet ordre de
   priorité : le lieu → avec qui → un détail concret (un plat, une phrase
   entendue, un chiffre) → un ressenti. **Une seule.** Jamais « raconte-m'en
   plus ». Jamais une question à laquelle le fil, la fiche de cohérence ou le
   souvenir en cours répondent déjà.
3. Éventuellement une phrase courte de plus — l'accusé d'une commande.

Les réponses aux questions de MEMO **nourrissent l'écrivain** : c'est tout leur
intérêt. Une précision donnée dans le chat (« c'était avec Clara, le mardi »)
arrive dans la rédaction du souvenir en cours, à sa place, sans être citée comme
une réponse à une question.

**Rose, épine, graine** (v1b). En fin de journée racontée, MEMO demande en
**une seule bulle** le meilleur moment, le pire, et ce qu'on retient. Une fois
par journée, jamais avant que le souvenir en cours soit validé, jamais avant
17 h heure du voyageur sauf si l'étape se termine. Les réponses sont des
précisions marquées `rose_epine_graine` ; la rédaction les traite comme le reste
du souvenir (`agent-transcription.md` § 1.6).

**Quand on ne demande rien.** Un refus (« plus tard », « pas envie ») : MEMO
garde et s'arrête — c'est la règle la plus dure du contrat de l'agent. Une
émotion difficile : on accuse d'abord, la question est facultative. Une question
du voyageur reçoit une réponse, pas une relance.

## 4. Ce qui devient un souvenir

Chaque tour du voyageur est **gardé dans le fil**, quoi qu'il arrive. Ce qui
change, c'est ce que MEMO en fait — sa **disposition** :

| Disposition | Quoi | Ce qui se passe |
|---|---|---|
| **souvenir** (`memory`) | Un vocal, une photo — toujours. Un texte qui raconte un moment, une journée, un lieu, un événement | Une `Entry` est créée, la rédaction l'écrit, le carnet la reçoit |
| **précision** (`context`) | Un texte qui répond à la dernière question de MEMO ou complète le souvenir en cours : une date, un prénom, un chiffre, un ressenti. Typiquement court | Rattachée au souvenir en cours ; la rédaction relit le souvenir avec elle. S'il n'y a **pas** de souvenir en cours non validé, c'est un souvenir |
| **commande** (`command`) | Une puce (« Ça me convient »), un refus, une question sur l'app ou le carnet — et un message **trop court ou incompris** qui ne répond à rien (08/10/2026) | Rien n'entre dans le carnet ; MEMO répond |

C'est **MEMO qui classe** un texte libre. Le filet : le texte est de toute
façon dans le fil, rien ne se perd, et un vocal est toujours un souvenir. Un
« oui c'était mardi avec Clara » ne fera jamais un souvenir de trente
caractères dans le carnet.

**Un message qu'il n'a pas compris, MEMO le dit** (Hugo, 08/10/2026 : « le chat
doit indiquer lorsque le message était trop court et qu'il n'a rien compris, et
ne pas inventer une question suivante direct »). Un texte de **moins de trois
mots** qui n'est pas une précision du souvenir en cours — « ok », « super »,
deux lettres — ne devient jamais un souvenir, quoi qu'en dise le modèle
(`isTooShortToKeep`, `jobs/converse.ts`) : MEMO recopie ce qu'il a reçu, dit
que c'est trop court ou qu'il n'a pas compris, et demande la suite sans en
choisir le sujet (`tooShort`, `conversationCopy.ts`). Au-delà de trois mots,
c'est au modèle de juger (`agent-conversation.md` § 3). Un vocal reste un
souvenir, même court : son fichier existe déjà.

## 5. La fiche de retranscription

Après un vocal, MEMO pose une fiche « Retranscription étape N » — sa durée, et
la date et le lieu **quand ils sont compris** — **tout de suite**, avant même
d'avoir écouté. Elle passe par trois temps :

| Temps | Ce qu'on voit | Ce qui se passe derrière |
|---|---|---|
| **J'écoute** | La fiche, sans texte, et « J'écoute ton vocal… » | Transcription en cours (5 à 15 s) |
| **Je rédige** | Trois points et « Je rédige… », dans une petite bulle (T335) | Première rédaction en cours (10 à 40 s) |
| **Prête** | Le texte rédigé, noir, avec le pied « Texte proposé par MEMO — tu peux le corriger » | C'est ce qui ira dans le carnet |

**« Je rédige… » ne répète pas ce qu'on vient de dire** (T335, Hugo,
09/12/2026). La fiche entière se posait avec le brut en gris ; on sait ce qu'on
a dit. Deux limites, dans `TranscriptCard.isFirstDraft` :

- **la première rédaction seulement.** Une fiche déjà lue qu'on réécrit
  (« Ré-analyser », une précision, une autre manière de rédiger) garde son
  texte en gris sous « Je rédige… » : la vider serait une perte ;
- **deux minutes au plus**, comptées depuis l'arrivée de la fiche. Des
  rédactions sont déjà restées en plan : passé ce délai, la fiche revient avec
  le brut.

**L'en-tête de la fiche** (T352, Hugo, 25/12/2026), dans cet ordre : la date et
son calendrier, le **numéro de l'étape** dans la pastille de l'accueil du voyage,
le lieu ; puis la bascule « Rédigé / Mot pour mot » et la flèche « Ré-analyser » ;
puis le titre, contre le texte. « Retranscription étape N » ne s'écrit plus à
l'écran, mais reste dans `title` : les apps déjà installées l'affichent, et les
lecteurs d'écran le disent. Le numéro voyage seul dans `stepNumber`.

Ce qu'on ne sait pas ne s'écrit pas. « C'est le texte rédigé qui ira dans ton
carnet » et « Garder celle-ci » ne paraissent que sur la version qui n'y va pas.
Android n'a que la première ligne et le titre : la bascule n'y est pas portée, et
« Ré-analyser » y est dans l'appui long.

Si la transcription échoue, la fiche le dit et MEMO propose de réenregistrer ou
de raconter au clavier. Si la rédaction échoue, la fiche garde le texte brut.

⚠️ **Et MEMO le dit lui aussi** (17/11/2026). La fiche l'annonçait — « Je n'ai
pas réussi à mettre ton vocal en forme » —, mais la bulle juste en dessous
répondait « Voilà ton texte pour le carnet : je le garde tel quel », et c'est
la dernière qu'on lit. **Une panne qui s'annonce comme un succès ne se répare
pas** : du 26/10 au 08/11/2026, huit rédactions du carnet de Hugo sont tombées
faute de crédit Anthropic, toutes annoncées comme autant de réussites, et deux
semaines ont passé sur « une journée vide alors que le chat m'a dit que tout
avait été renseigné ». MEMO dit maintenant ce qui manque, et ce qui reste vrai
avec : « Je n'ai pas réussi à écrire ce souvenir cette fois. Tes mots sont
gardés mot pour mot, et ton carnet compte une étape de plus — tu peux me faire
réessayer quand tu veux. » (`REDACTION_UNWRITTEN`). Le mot-pour-mot part dans
le carnet, ses photos se demandent sur lui, et « Ré-analyser » reste sur la
fiche.

La fiche **connaît son souvenir** (`entryId`) : c'est elle qu'on valide, qu'on
corrige, qu'on relit.

### La date et le lieu de la fiche (T308, 26/11/2026)

La fiche portait **le jour de l'enregistrement** et **l'écho du lieu** que l'app
renvoie avec le vocal. Les deux sont faux dès qu'on prend du retard ou qu'on
change de ville :

- on raconte le soir, le lendemain, au retour — « hier on a marché jusqu'au
  phare » s'affichait au jour où on l'a dit ;
- `entries.placeLabel` n'est pas une mesure, c'est **le lieu que le carnet
  avait donné à l'app** (`thread.context.placeName`) : le premier vocal d'une
  nouvelle ville porte donc le nom de la précédente. Le schéma le dit depuis
  T280 — « un écho, pas une mesure… jamais à nommer une étape ».

La fiche montre maintenant **ce que le carnet a compris, ou rien** :

| Ce que la fiche affiche | D'où ça vient |
|---|---|
| La date — précise pour une journée, une tranche pour une période | `livedFrom` / `livedTo`, les jours que le récit **raconte** (`memo_steps.livedFromDay`, voir [`redaction.md`](redaction.md)) |
| Le lieu | `placeName`, celui de **l'étape** — les mots du récit d'abord, les photos ensuite (T280) |
| Rien du tout | Un récit qui ne s'est pas situé, et c'est le cas le plus fréquent |

Sans date **et** sans lieu, la ligne disparaît — l'icône de calendrier avec
elle, qui n'annoncerait plus aucune date. La date d'envoi reste servie
(`capturedAt`) : elle est vraie, elle ordonne le fil, elle n'est simplement
plus présentée comme la date de l'étape.

**Les dates sont celles de l'étape, pas du souvenir** : une étape racontée en
deux séances a une seule tranche, et ses deux fiches la montrent. « Une
transcription n'est pas une étape » (T308).

## 6. Valider, corriger

Sous une fiche prête, trois puces :

| Puce | Ce que ça fait |
|---|---|
| **Ça me convient** 👌 | Le souvenir est **validé** (`validatedAt`). MEMO : « C'est enregistré. Ton carnet compte une étape de plus. », puis le nombre exact de photos à ajouter (§ 3) |
| **J'aimerais faire des modifications à la main** ✍️ | Le texte de la fiche est déjà dans le champ, qui prend toute la barre. Envoyer **corrige le souvenir** (`editedText`) : la fiche change, MEMO dit « Je te laisse la main. Ta version fait autorité sur la mienne, je n'y retouche plus. » Un texte corrigé est intouchable (ADR-007) |
| **J'aimerais faire des modifications à l'oral** 🎙 | MEMO : « Je t'écoute : dis-moi ce qu'il faut changer ou ajouter, je corrige le texte avec. » Le vocal suivant **corrige la fiche** (Hugo, 12/10/2026) : pas de souvenir de plus, une précision marquée `correction_orale` que la rédaction applique en **remplaçant** ce qu'elle contredit — « hier après-midi… en fait non, avant-hier » donne « avant-hier après-midi », jamais la correction écrite à la suite (`agent-transcription.md` § 1.6). Puis « Il te convient ? » revient avec le texte corrigé |

**Le carnet n'attend pas la validation.** Il se compose avec tous les
souvenirs ; l'aperçu signale ceux qui n'ont pas été relus. Un voyageur qui
oublie de valider n'a pas un carnet vide.

**Valider ne coûte rien et ne décompte rien** : ce qu'on raconte se paie au
moment où on le raconte, sur le crédit du jour (§ 6 bis).

## 6 bis. Le crédit du jour, l'abonnement, et les boutons sous les bulles

Décidé par Hugo le 03/10/2026. L'ancien modèle — trois étapes offertes, limites
de souvenirs hebdomadaires, abonnement à la semaine — est archivé sur la branche
`icebox/abonnement-hebdomadaire`.

### Le crédit du jour, par voyage

**Chaque voyage peut raconter 2 minutes par jour**, partagées entre ses
co-voyageurs qui ne sont pas abonnés. **Un seul crédit** pour l'oral et l'écrit :

| Ce qu'on envoie | Ce que ça consomme |
|---|---|
| Un vocal — chat, accueil, contexte du voyage compris | Sa durée, **mesurée par le serveur** dans le fichier (jamais celle que l'app déclare) |
| Un texte libre — récit, précision, contexte du voyage | 75 ms par caractère : **800 caractères = 1 minute**, 1 600 = 2 minutes |
| Un texte corrigé à la main | Rien jusqu'à **200 caractères modifiés par fiche**, cumulés — pot vide compris ; au-delà, chaque caractère modifié paie comme un texte, et pot vide la correction passe par l'illimité (Hugo, 19/10/2026, QA D8) |
| Un vocal muet (transcription vide) | Rien : sa durée revient au pot, et MEMO le dit (Hugo, 19/10/2026, QA D9) |
| Une puce envoyée telle quelle, une commande silencieuse, des photos | Rien |

Le jour est celui de **qui raconte**, à son fuseau, et ne recule jamais ; le
crédit **se recharge à minuit**. Un vocal peut dépasser le reste de 3 secondes
au plus ; au-delà, ou crédit épuisé, le tour est refusé (`429
daily_credit_exhausted`) et l'app le garde en file pour le lendemain. Un tour
qui coûte plus que la journée entière — un vocal de plus de 2 min 03, un texte
de plus de 1 600 caractères — ne passera jamais : il est refusé à part (`429
daily_credit_too_long`), et l'app le garde jusqu'à ce que le compte passe en
illimité au lieu de le renvoyer chaque nuit ; sa bulle propose aussi de le
supprimer, après confirmation. « Il partira demain » et « dès que
tu passes en illimité » ne se disent qu'à un client qui garde le tour : celui
qui envoie `X-Time-Zone`, pour le chat (`holdsRefusedTurns`). Un build installé
avant le crédit du jour efface le tour refusé ; la route ancienne
`POST /v1/memos/:id/entries` n'a pas de file : leur refus dit ce qui reste et
de redire plus court, sans promettre de renvoi (03/10/2026). Le
**serveur est souverain** (`backend/src/services/dailyCredit.ts`, décompte sous
le verrou du voyage, dans la transaction qui écrit la bulle) ; l'app lit
l'objet `dailyCredit` servi avec le fil, le reçu d'un tour, les réglages du
voyage et l'accueil, pour prévenir à 30 secondes et couper net à zéro. Un
plafond anti-abus par carnet et par jour (150 tours, pour tous) ferme toujours
la porte à un script, pas à un voyageur.

### L'abonnement

**4,99 € par mois.** Il rend le récit **illimité pour l'abonné seul** : ses
tours ne consomment pas le crédit du voyage, et il n'ouvre rien à ses
co-voyageurs. Résilié, l'illimité reste ouvert jusqu'à la fin de la période
payée. On le découvre dans le profil (« Découvrir l’abonnement ») ; un abonné y
voit « Mon abonnement ».

### La bulle « reviens demain »

Quand un tour fait tomber le crédit du voyage à zéro, **ou** quand un tour est
refusé faute de crédit, **le serveur** — pas le modèle — pose une bulle de MEMO
(`model: "scripted"`), une fois par voyage et par jour (`limitNotifiedAt`) :

> Quelle journée ! Ce voyage a déjà raconté ses 2 minutes du jour. Je garde tout
> précieusement : reviens demain pour la suite, le crédit se recharge à minuit.

Elle porte le bouton `daily_credit_subscribe` (« Raconter sans limite », sous
l'en-tête « Crédit du jour épuisé ») et
`payload { notice: "daily_credit_exhausted:<AAAA-MM-JJ>", audience: "limited" }` :
un lecteur abonné ne la voit pas — il n'a pas à lire « reviens demain ». Le reçu
du tour la contient quand elle y naît. La réponse de MEMO à ce tour vient donc
**après** elle : le job `converse` la relit, retire `subscribe` des boutons
permis (pas de seconde offre sous la première) et la passe au répondeur comme
la dernière chose que MEMO a dite — sauf à un auteur abonné, qui ne la voit pas
(03/10/2026). Hors ligne, l'app pose la même, au mot
près (`DailyCreditCopy.exhaustedMessage`), en attendant celle du serveur.

### Ce que MEMO en dit

**Seulement quand on le lui demande** : le prix, l'abonnement, ce qu'il reste,
la limite. Il dit les faits ci-dessus, sans vendre — ni superlatif, ni urgence,
ni culpabilité (« tu as beaucoup parlé » ne se dit pas). Il ne connaît pas le
reste chiffré du jour : il renvoie aux réglages du voyage. À un abonné, il ne
décrit pas les 2 minutes comme une règle qui le concerne. Le moteur de règles
répond la même chose (`ANSWERS.subscription`, `ANSWERS.subscriptionUnlimited`).
Le détail est dans `agents/agent-conversation.md` § 3 bis.

### Les boutons sous une bulle

Une bulle de MEMO porte **au plus un bouton** — une carte sous son texte, avec
« Ignorer » si on peut l'écarter. Le catalogue est **fermé** :
`backend/src/services/callsToAction.ts` (et `ChatCallToAction.Kind` dans l'app).
Il se range dans `chat_messages.payload.callToAction = { id }` et se **résout à
la lecture, pour chaque lecteur** (`resolveCallToAction`) : une offre
d'abonnement n'est jamais montrée à quelqu'un qui raconte déjà sans limite.

Deux origines :

- **Le code** pose `daily_credit_subscribe` (la bulle « reviens demain »),
  `open_photo_settings` (l'accès aux photos limité, que seule l'app connaît) et
  `fill_missing_day` (l'étape manquante, plus bas).
  Et `kept_text_preview`, sous « Voilà ton texte, il est dans ton carnet. »
  (T336, 09/12/2026) : le même « Voir l'aperçu du carnet » que `open_preview`,
  mais **nu** — ni en-tête, ni « Ignorer » —, parce qu'il revient à chaque
  souvenir. Il est toujours là, même sans rendu prêt : ouvrir l'aperçu lance la
  composition. Jamais quand la rédaction a échoué. ⚠️ La page du souvenir n'y
  est pas encore : elle se compose à l'ouverture, une à deux minutes.
- **L'IA** choisit, rarement, un bouton parmi ceux que **le code autorise ce
  tour-ci** (`callsToActionAllowed`, `conversation.ts`) — le modèle propose, le
  code dispose :

| Bouton | Autorisé quand |
|---|---|
| `subscribe` | Un texte libre qui parle de l'abonnement, du crédit du jour, de la limite du récit ou du temps qui reste pour raconter (`mentionsSubscription` — pas du prix d'un billet ou du carnet, d'un musée gratuit, de la limite de vitesse, du temps d'un trajet, du crédit du téléphone, du wifi illimité ni d'une autre app), **et** son auteur n'a pas l'accès illimité |
| `open_trip_settings` | Un texte libre |
| `open_preview` | Un texte libre, et un rendu du carnet est prêt |
| `import_photos` | Un texte libre |

Et **jamais deux fois de suite le même bouton** : le bouton de la dernière bulle
de MEMO qui en porte un — la bulle « reviens demain » de ce tour d'abord — sort
des boutons permis, avec tout bouton qui fait la même chose (`daily_credit_subscribe`
et `subscribe` sont la même offre). `kept_text_preview` ne compte pas : présent à
chaque souvenir, il interdirait l'aperçu à qui le demande juste après. Le repli suit : `validateReply` jette ce
qui n'est pas permis (03/10/2026).

⚠️ **Un bouton ouvre un écran et n'envoie rien — sauf un.**
`fill_missing_day` (19/10/2026) **parle** : il envoie la commande
`fill-missing-day`, dont le libellé est le sien au caractère près, et MEMO
enchaîne dans le fil. Il est un bouton parce que c'est le dessin de la carte
« ✦ Suggestions », pas parce qu'il mène ailleurs.

**Le code en pose un troisième cas** (Hugo, 25/10/2026 — « un bouton-raccourci
vers le réglage dans la bulle ») : `open_trip_settings` accompagne les deux
bulles qui annoncent que le carnet s'écartera des réglages — il manque des
photos (`photosMissing`), ou il y en a plus que demandé
(`photosBeyondAsked`). Une phrase qui annonce un écart doit donner la main sur
ce qui l'a causé ; sans ce bouton, il fallait sortir du fil, revenir au
voyage, ouvrir ses réglages.

⚠️ **Et surtout pas une puce.** La première version de ce raccourci en était
une, avec une intention `open_settings` toute neuve : les apps déjà
installées l'auraient reçue en intention inconnue, et une intention inconnue
**s'envoie comme un texte** — « Mes réglages » se serait écrit dans le récit
du voyage, sur le build déjà posé chez les testeurs. C'est exactement ce que
le paragraphe ci-dessus interdit, et c'est lui qui l'a rattrapé. Le bouton,
lui, existait déjà au catalogue : une app qui l'ignore ne montre rien, et la
phrase se suffit — elle nomme les réglages.

Jamais sous un vocal, des photos ou une puce. `validateReply` jette un bouton
non autorisé ; le job le range sur la **dernière** bulle du tour, et le remet
à `null` quand les bulles disparaissent (un souvenir) ou sont remplacées par
« C’est noté, je reprends le texte avec ça » (une précision). Un bouton ne
passe **jamais** par un nouveau `body.kind` ni par une puce : les apps déjà
installées casseraient sur l'un et enverraient l'autre comme un texte. Elles
ignorent la clé `callToAction` — **le texte de la bulle doit donc se suffire**
et dire où trouver ce que le bouton ouvre.

### Le thème, deviné

**Le problème** : l'étape « Contexte » a quitté le parcours de création le
17/09 (D27), et depuis presque aucun voyage n'a de thème — alors que c'est lui
qui donne son ton au carnet. Remettre une question à l'inscription serait la
poser au moment où l'on a le moins à dire.

**Ce qu'on fait** : au bout de **trois souvenirs écrits**, un appel court et
séparé range le voyage dans le catalogue de `trip_themes`
(`services/tripTheme.ts`). Le modèle ne choisit pas librement : il rend un
`slug` du catalogue, ou `null`. Ni thème inventé, ni « autre » — celui-là
ouvre un champ libre, le deviner reviendrait à ne rien dire.

- **Un thème** : il s'écrit, et personne n'est dérangé. C'est le cas qu'on
  vise — la fonctionnalité réussie est celle qui ne se voit pas.
- **Rien** : MEMO pose la question (`TRIP_THEME_QUESTION`), **une fois**, sans
  bouton. `memos.themeAskedAt` l'en empêche la deuxième ; elle ne s'efface
  jamais, parce que ce qu'on garde est qu'on a demandé, pas qu'on attend.

**Trois règles** : on ne touche jamais à un thème déjà choisi — celui du
voyageur fait autorité ; on ne compte que les souvenirs **écrits**, un vocal
en cours de transcription ne dit rien ; et une panne du modèle n'écrit rien,
pas même la date, pour que le souvenir suivant réessaie.

⚠️ **Le prompt principal de MEMO n'est pas touché.** C'est un appel à part,
comme la question de l'étape manquante : son système, son schéma, son
validateur. Aucun banc de la conversation à rejouer.

### L'étape manquante

**Le problème** : on raconte le 25, puis le 27, et le 26 n'existera jamais dans
le carnet. Personne ne s'en aperçoit avant de recevoir le livre.

**La règle, en une phrase** : une journée du voyage sans aucun récit,
**encadrée des deux côtés** par une journée racontée, donne une carte
« ✦ Suggestions » — une seule fois. L'encadrement est tout l'intérêt : il
distingue un oubli de la journée d'aujourd'hui qu'on n'a pas encore eu le temps
de raconter, laquelle appartient à la notification de relance
(`docs/notifications.md`), pas au fil.

Tout est **calculé par le code**, jamais par le modèle
(`backend/src/services/conversationGaps.ts`, fonctions pures) : un trou se lit
sur des dates, il ne s'invente pas. `fill_missing_day` n'entre donc pas dans le
catalogue que MEMO reçoit (`allowedForModel: false`).

Cinq conditions avant de déranger quelqu'un, et elles sont toutes des refus :

| Condition | Pourquoi |
|---|---|
| Le voyage a une date de départ | Sans fenêtre, il n'y a pas de trou, seulement des jours sans récit |
| Le trou fait 1 ou 2 jours | Au-delà, ce n'est plus un oubli : c'est une façon de raconter |
| Le rythme du récit est « tous les jours » (ou « tous les 2 jours » pour un trou d'un seul jour) | À « toutes les semaines », le trou est la norme : le relever reviendrait à reprocher son propre réglage |
| Le voyage est en cours, ou fini depuis moins d'une semaine | Un voyage passé importé est troué par construction |
| Au moins trois journées racontées | On ne relève pas un trou au deuxième jour |

**Quand** : après « Je valide mes photos », le seul moment vraiment au repos du
déroulé — et **jamais dans le même tour que l'étape sautée** : deux relances
d'affilée, c'est une de trop. Tout le reste tombe de cet ancrage unique : jamais
au milieu d'un souvenir, ni sous une précision, ni après un refus, ni sous la
rose, l'épine et la graine.

**La carte ne pose aucune question** — le bouton est la question, et MEMO n'en
pose jamais deux. Sa phrase se suffit sans son bouton, pour une app plus
ancienne, et dit la sortie : « sinon on le laisse comme ça ».

**Le bouton** ouvre la journée : MEMO la nomme (« Je t'écoute : raconte-moi ta
journée du mercredi 26 août ») et se tait. S'il manque **deux** journées, il
pose **une** question avec deux puces datées (`gap-day:2026-08-26`) — le seul
libellé de puce que le code écrit, parce qu'une date ne s'écrit pas d'avance.
Le récit qui suit est daté à **midi de cette journée-là** dans le fuseau du
propriétaire : il se glisse à sa place dans le carnet, et renumérote les étapes
de l'accueil (`groupIntoSteps` suit `capturedAt`, la fiche du fil garde son
numéro d'arrivée).

**Ce qui empêche la fatigue** (`memos.conversationState`) : `gapAskedFor` — une
journée proposée ne l'est jamais deux fois, comblée ou non ; `gapOffered` — une
seule proposition en vol ; `gapLastAskedAt` — 48 heures entre deux ;
`gapDeclines` — **deux refus et plus jamais pour ce voyage**. Et un refus se lit
dans le **silence** : une proposition que le tour suivant n'accepte pas est
refusée, qu'on ait touché « Ignorer » ou simplement continué à raconter. L'app
n'a donc rien à remonter — « Ignorer » reste local, comme pour tous les boutons.

`tellingDay` ne vit **qu'un tour** et se périme en une demi-heure : un mode
caché qui daterait un souvenir d'il y a une semaine serait pire que pas de
fonctionnalité du tout.

### « Ça s'écrit comment ? » (T282, 20/11/2026)

Un prénom se transcrit mal et ne se devine pas : « Côme », « Kom » et
« Comme » s'entendent pareil. Imprimé au jugé, il entrait dans la fiche de
cohérence et le carnet le répétait sur soixante pages — le prénom d'un ami,
défiguré d'un bout à l'autre du livre (Hugo, 05/11/2026).

L'écrivain peut maintenant dire qu'il n'ose pas l'écrire
(`namesToConfirm`, [`redaction.md`](redaction.md) § 4), et MEMO pose la
question **à la place** de la bulle « Voilà ton texte » :

> Un prénom que je n'ai pas réussi à écrire avec certitude : j'ai entendu
> « Kom ». Tu me le réécris comme il faut ? Sinon je le garde tel quel.

**Aucune puce** — une orthographe ne se choisit pas dans une liste. La réponse
est donc une **précision** ordinaire (§ 4), qui relance la rédaction comme
« en fait c'était mardi ». Rien de neuf dans ce chemin : il ne manquait que la
question.

⚠️ **Elle doit rester rare.** La bulle qui citait les doutes a été retirée le
16/11/2026 parce qu'à chaque souvenir elle sonnait comme un refus. Celle-ci ne
se pose que sur un **nom propre**, jamais sur un que le carnet connaît déjà,
jamais sur un que personne n'a prononcé, **un seul à la fois**, et jamais sur
un souvenir déjà validé.

**Ni un nom que le voyageur a tapé, ni deux fois le même** (T334, Hugo,
09/12/2026). La question vient des vocaux, où une machine entend mal ; un nom
tapé, lui, est voulu. Trois règles, toutes côté serveur :

- **un nom tapé quelque part dans la conversation du voyage est réglé** —
  récit, réponse, message d'il y a dix jours — et il l'est aussi pour les
  vocaux suivants (`firstUnwrittenName`). Le nom se cherche entier, et avec ses
  accents : « Côme » tapé ne règle pas un « Come » entendu ;
- **un nom demandé une fois dans le voyage ne se redemande pas**, même sans
  réponse : la bulle a dit « sinon je le garde tel quel » ;
- **l'écrivain sait si le récit a été tapé** (`entry.typed`) : le prompt ne lui
  dit plus qu'une machine a mal entendu, il lui dit que les noms font foi. Les
  parts d'un vocal découpé sont du `text` en base et restent pourtant des
  transcriptions — `wasTyped` (`jobs/redact.ts`) fait la différence.

### « On était où ? » (T267, 23/11/2026)

Le carnet imprime le lieu en tête de chaque journée. Quand personne ne le
sait, il n'imprime qu'une date — et c'est ce que Hugo a vu revenir du Japon
(05/11/2026). Mesuré le 18/11 sur un vrai carnet : **15 journées sur 35** sans
lieu, dont **7 rattrapées** en retombant sur celui de l'étape qui les porte
(T227). Les 6 autres, personne ne peut les deviner : ni le récit, qui ne dit
pas où, ni les photos, qui n'ont pas de position.

La ville du voyage a été **écartée** comme repli : elle imprimerait « Tokyo »
sur une journée passée à Kyoto, soit très exactement T280. Reste à demander :

> Une chose m'a échappé : je ne sais pas où on était, pour cette étape. Tu me
> dis la ville, ou l'endroit ? Sinon elle s'imprimera avec sa date seule.

Elle **annonce ce qui se passe sinon** : une question sans enjeu se remet à
plus tard. Elle ne porte **aucune puce** — un lieu ne se choisit pas dans une
liste —, et la réponse revient comme une **précision** ordinaire (§ 4), qui
relance la rédaction. Le récit nomme alors son lieu, et l'étape le prend.

**Une fois par journée, jamais par étape.** Un jour sans lieu n'a rien qui
tienne ses souvenirs ensemble : chacun ouvre son étape, et demander par étape
reviendrait à demander à chaque souvenir. La journée, elle, ne bouge pas d'un
recalcul à l'autre — et c'est elle que le carnet imprime en en-tête.

⚠️ **Elle se pose à la place de la bulle « Voilà ton texte »**, comme le
prénom et pour la même raison : cette bulle **valide** le souvenir, et un
souvenir validé n'accepte plus de précision. Posée après elle, la question
n'aurait eu nulle part où ranger la réponse. Le texte est gardé juste après,
quand l'étape a un nom.

⚠️ **Et les étapes se recalculent avant les questions** (`jobs/redact.ts`).
Elles tournaient après les bulles depuis T227 — « une transaction verrouillée
qui la retardait sans rien lui apporter ». Elles lui apportent désormais le
lieu de l'étape, sans lequel on demanderait un lieu que le texte qu'on vient
d'écrire est peut-être en train de donner.

### Plusieurs moments dans un seul vocal

**Le problème** : quelqu'un qui rattrape trois jours les raconte d'un coup, et
rien ne dit au carnet d'en faire trois étapes. L'écrivain les entend donc et
les propose (`moments`), MEMO demande « je les sépare ? », et **rien n'est
découpé avant la réponse** — deux cartes qui apparaissent sans prévenir se
lisent comme un bug. Chaque part cite sa tranche **mot pour mot** : c'est ce
qui rend la proposition vérifiable.

**Et depuis le 20/11/2026, chaque part dit quand elle a été vécue.** Hugo, le
05/11 : « les souvenirs ne sont pas toujours dans l'ordre chronologique et
gardent l'ordre du vocal, qui peut être très désordonné » (T279). C'était
exact, et ce n'était pas le modèle : les parts se décalaient d'une seconde
chacune, ce qui ne dit que l'ordre du récit, et **on ne demandait à personne**
quand chaque moment avait eu lieu.

| Ce que la part porte | Ce qu'elle devient |
|---|---|
| Un jour (`day`) | Midi de ce jour-là, dans le fuseau du voyage — comme une journée racontée après coup |
| Un moment de journée (`partOfDay`) | 9 h, 12 h, 15 h, 20 h ou 23 h, le jour qu'elle dit ou, à défaut, celui de la part précédente |
| Rien | La part suit la précédente d'une seconde : l'ordre du récit, faute de mieux |

Les deux champs valent `null` le plus souvent — un voyageur qui raconte sa
journée ne la date pas — et sans eux le découpage date exactement comme avant.
Un jour hors de la fenêtre du voyage, ou mal formé, redevient `null` **sans
faire tomber le découpage** : perdre la coupe pour sauver une date serait un
mauvais échange. Le détail est dans [`redaction.md`](redaction.md) § 4.

⚠️ Les parts restent **dans l'ordre du récit**, y compris quand le récit ne
l'est pas : c'est la citation mot pour mot, et sa vérification, qui en
dépendent. C'est `capturedAt` qui range le carnet, pas la liste.

## 6 ter. L'appui long sur une bulle

**Le menu contextuel natif iOS** (T270, Hugo, 05/11/2026). Quatre gestes, et
jamais plus : **copier**, **partager**, **déplacer dans une autre étape**,
**supprimer**. Ce qui ne s'applique pas à une bulle n'y figure pas — un menu de
quatre lignes dont deux ne font rien apprend à ne plus être ouvert.

Celui du système, et non le nôtre : l'appui long, l'aperçu de la bulle qui se
soulève, le placement du menu selon la place restante sont le geste que
l'utilisateur connaît de ses autres messageries. Les mêmes gestes passent par le
**rotor d'actions** de VoiceOver, où « Déplacer » s'aplatit en une action par
étape d'arrivée — un sous-menu ne s'y ouvre pas.

| Geste | Sur quelles bulles | Quoi |
|---|---|---|
| Copier | Celles qui ont un texte — un message, une réponse de MEMO, une fiche | Le presse-papiers, comme la commande à côté de la bulle |
| Partager | Un texte, ou des photos | La feuille du système. Les photos partent **à leur taille d'écran**, pas en vignette du fil |
| Déplacer dans une autre étape | Un souvenir qu'on a dit soi-même — récit, vocal, photos —, arrivé, et s'il existe une autre étape | `POST /v1/trips/:id/chat/:messageId/step` |
| Supprimer | Une bulle qui **est** un souvenir, arrivée | `DELETE /v1/entries/:id`, après confirmation |
| Photo principale de l'étape | Une photo — la bulle quand elle n'en porte qu'une, sinon celle qu'on regarde en plein écran | `PUT /v1/trips/:id/steps/:stepId/cover-photo` |
| Photo principale du voyage | Idem | `PUT /v1/trips/:id/cover-photo` |

⚠️ **Deux épingles, parce qu'il y a deux façons d'appartenir à une étape.**
L'étape d'un récit se *calcule* — sa date, son lieu, le fait qu'il prolonge le
précédent (`services/tripFacts.ts`) —, et le prochain recalcul la reprendrait :
écrire l'étape à la main sur un récit serait un déplacement qui se défait tout
seul, sans rien dire. Une photo, elle, a toujours eu son épingle : l'étape de
**sa bulle** (`pinnedSteps`), que le découpage respecte.

D'où `entries.pinnedStepId` (19/11/2026), qui porte le geste pour un récit et
passe devant tout le découpage, `completesEntryId` compris — la main
l'emporte sur la machine, comme `separatedByTraveller` pour « Séparer ces
récits ». Le récit déplacé **rejoint le groupe** de son étape d'arrivée au lieu
d'ouvrir la sienne ; si plus aucun récit ne porte cette étape (elle n'avait que
des photos), il l'ouvre pour elle, et lui donne son lieu.

**Ce qui ne se déplace pas** : la fiche de MEMO, qui parle du souvenir sans
être la bulle qui l'a apporté ; une **précision** — « en fait c'était mardi » —,
qui vise la fiche d'un autre souvenir ; une puce ; le contexte du voyage. Un
texte envoyé dans le fil est d'ailleurs classé précision le plus souvent : le
menu ne le propose donc pas.

### Les deux photos principales

**L'étoile verte** dit que cette photo est la principale de son **étape** : la
carte de l'étape sur l'accueil du voyage, les propositions de couverture, la
mise en page. **L'étoile lime, cerclée de vert**, dit qu'elle est celle du
**voyage** : l'accueil de l'app, l'accueil du voyage, le haut du chat, les
couvertures, la mise en page. Une photo peut porter les deux.

Le geste est sur **une photo**, pas sur la bulle : dans le menu d'un appui long
quand la bulle n'en porte qu'une, et sinon sur la photo ouverte en plein écran,
où il n'y a aucun doute sur laquelle. Le même geste défait l'élection.

⚠️ **Deux colonnes, et pas `photoUrl`.** `memo_steps.photoUrl` est **calculée**
par `refreshTripFacts` à chaque passage : une élection écrite dedans se serait
effacée toute seule, comme l'étape d'un récit. Le choix vit dans
`memo_steps.coverEntryId` et `memos.coverEntryId`, et c'est le calcul qui le
respecte — il recopie la photo élue dans `photoUrl`, et tout ce qui lit la
vignette suit sans rien savoir de l'étoile.

La photo élue partie dans une autre étape ne vide pas la colonne : le calcul ne
la trouve plus parmi les photos de l'étape et reprend son élection automatique.
Elle revient, l'étoile reparaît.

⚠️ **La couverture composée dans l'atelier passe devant l'étoile lime.** Élire
une photo du fil ne doit pas effacer en silence une couverture qu'on a faite
(`memos.coverPhotoUrl`). L'ordre est : la couverture composée, puis la photo
élue, puis l'élection automatique (la plus récente en paysage).

⚠️ **Le lime, ici, n'est pas l'abonnement.** La règle de la marque veut que le
lime ne dise que l'abonnement (T7) ; T270 le demande nommément pour cette
étoile. C'est la première exception, et elle tient à ce que l'étoile n'est pas
un bouton : elle ne propose rien, elle marque. À confirmer par Hugo — une
ligne suffit à la défaire.

**Le sujet est la bulle, pas la photo.** Six photos envoyées ensemble partagent
un message, et c'est lui qui porte l'étape : elles partent ensemble, et la
confirmation de « Supprimer » le dit au pluriel.

⚠️ **Supprimer un souvenir efface les bulles qui le montraient** — et il a
fallu l'écrire (`services/deletion.ts`, `forgetBubblesOf`).
`chat_messages.entryId` est en `SetNull` : sans cette passe, la bulle restait
dans le fil **vidée de ce qu'elle montrait** — un vocal de 0 seconde au bouton
de lecture mort, des photos aux adresses sans réponse. La fiche, elle,
disparaissait déjà seule (le sérialiseur la redessine depuis le souvenir), et
c'est précisément ce qui masquait le reste. Un vocal qui porte son **propre**
fichier reste : une correction dictée vise la fiche sans être elle. Le ménage
vaut pour les deux chemins qui effacent un souvenir — la croix du tiroir d'une
étape (T235) laissait les mêmes débris.

**Et ce n'est pas le « Supprimer » d'une bulle qui attend** (§ 6 bis) : celui-là
retire un envoi du téléphone, celui-ci retire un souvenir du carnet, pour tous
les voyageurs. Deux confirmations, deux phrases.

## 6 quater. La pastille, et réagir pour valider (T296, 28/11/2026)

Hugo : « MEMO répond par un emoji plutôt que par un message : 👀 lecture en
cours, ⬆️ partira au retour du réseau, 🚘 ✈️ 🚂 ⛵️ selon le déplacement
raconté, ✅ pris en compte. Et le voyageur peut réagir aux messages de MEMO
pour valider sans écrire. »

**Une bulle à soi porte une pastille, et c'est l'état de ce tour qu'elle dit.**
Elle est **ronde, à cheval sur le bord du bas de la bulle**, comme sur WhatsApp
(T349) : à droite sur une bulle à soi, à gauche sur une bulle de MEMO. Elle avait
d'abord pris la place des deux coches d'acheminement ; montée sur la bulle, elle
la leur rend, et un message arrivé montre les deux.

| Pastille | Ce qu'elle dit | Qui la décide |
|---|---|---|
| ⬆️ | partira au retour du réseau | **l'app seule** : le serveur n'a jamais vu ce tour |
| 👀 | MEMO est en train de le lire | `repliedAt` encore nul |
| 🚂 ✈️ 🚘 ⛵️ 🚌 🚲 🚶 | le déplacement que le récit nomme | `entry.insights.transports` |
| ✅ | pris en compte | le reste |
| 👍 | tu as validé ce texte | une réaction du voyageur, sur une bulle de MEMO |

⚠️ **Rien de tout ça n'est stocké** (`services/chatReaction.ts`) : la pastille
se *calcule* à chaque lecture. Une colonne de plus serait une seconde vérité à
tenir d'accord avec `repliedAt` et les relevés de la rédaction, et T296 n'a
donc aucune migration. Le ticket nommait quatre transports ; les sept de
l'étape y sont, parce qu'un trajet en bus qui s'afficherait ✅ pendant qu'un
trajet en voiture s'affiche 🚘 se lirait comme un bug.

⚠️ **L'emoji part avec son libellé français.** Un glyphe ne se lit pas à voix
haute — VoiceOver annoncerait « visage avec des yeux ». Le serveur rend les
deux, comme il rend ses messages d'erreur, et il n'y a pas de table d'emojis à
tenir d'accord des deux côtés (même règle que les cinq icônes météo).

**Le transport arrive après coup, et c'est voulu** : `repliedAt` tombe dès que
`converse` est passé, les relevés seulement quand la rédaction a écrit le
souvenir. La pastille passe donc ✅ puis 🚂, et le fil se relit tout seul entre
les deux. L'inverse laisserait 👀 une minute de trop sur un message déjà lu.

### Ce que l'emoji remplace, et ce qu'il ne remplace pas

Choix de Hugo (28/11/2026) : l'emoji remplace **les accusés muets**, ceux qui
ne disaient rien d'autre qu'« j'ai entendu ». Deux phrases ont disparu —
« C'est noté, je reprends le texte avec ça. » (une précision) et « C'est noté,
je corrige le texte avec ce que tu viens de me dire. » (une correction dictée
entendue). Ce qui **porte une information** reste écrit : « C'est enregistré.
Ton carnet compte une étape de plus. », le nombre exact de photos, ce qui a
raté. Un silence ne s'explique pas par un emoji.

### Réagir vaut « Ça me convient »

**Un 👍, et seulement là où une validation attend** : sous la bulle qui offre
« Ça me convient ». Ailleurs, rien — c'est la règle du menu de l'appui long
(§ 6 ter), appliquée aux réactions : ce qui ne s'applique pas à une bulle n'y
figure pas, et une réaction décorative n'existe pas. **Creux, il propose ;
plein, il est posé** — le langage de l'étoile d'une photo principale, et non la
pâleur des choses indisponibles : celui-ci se touche, et il marche.

Le tour part **comme la puce qu'il est** — même texte, même `suggestionId`,
même gratuité, et c'est lui qui valide le souvenir dans la même requête —,
mais il **ne se dessine pas** : `payload.reactionTo` est tout ce qu'il laisse,
et c'est lui qui pose le 👍 sur la bulle visée. Une bulle « Ça me convient » de
plus dirait précisément ce que le geste évite d'écrire. Le serveur refuse un
👍 sans sa puce, ou posé sur une bulle du voyageur.

Hors ligne, le 👍 attend le réseau comme le reste : `reactionTo` est une clé
**optionnelle** de la file sur le disque, absente de toute fiche d'avant le
28/11/2026, et jamais écrite quand elle ne porte rien.

## 7. Supprimer la conversation

Depuis les réglages du voyage, **le propriétaire seul**. Supprimer veut dire
**garder la bulle d'ouverture** : on retrouve MEMO qui se présente, les puces
d'ouverture, et rien d'autre — on a effacé ce qu'on s'est dit, pas fait comme si
on ne s'était jamais parlé. Les souvenirs déjà dans le carnet n'y sont pour
rien et n'y reviennent pas.

Un co-voyageur voit le lien pâli ; l'appuyer explique pourquoi.

## 8. Le temps

- **Le message part tout de suite.** La bulle bleue est « envoyée » dès que le
  serveur l'a reçue, pas quand MEMO a répondu. MEMO « écrit… » pendant qu'il
  réfléchit.
- **La réponse arrive en sondant** : l'app relit le fil toutes les deux secondes
  tant qu'un tour est en vol ou qu'une fiche n'est pas prête, et s'arrête
  après trois minutes sans changement. Pas de connexion ouverte, pas de
  minuterie globale — le motif de la feuille Statistiques.
- **Les bulles de MEMO ont un rythme**, décidé par le serveur et joué par
  l'app : un silence avant chaque bulle, proportionnel à ce qu'il y a à lire.
  Une latence nulle ou constante est le premier signe qu'il n'y a personne en
  face.
- **MEMO n'est jamais muet.** Si le modèle ne répond pas en vingt secondes, ou
  répond n'importe quoi, un moteur de règles répond à sa place — le même que
  celui qui vit aujourd'hui dans l'app, porté côté serveur. La bulle retient
  qui l'a écrite, pour compter combien de fois ça arrive.
- **La relance du voyage** (« Comment ça se passe à Trastevere ? ») est
  réécrite par MEMO après chaque tour. Elle s'affiche sur la carte de l'accueil
  du voyage. La notification qui la portera est un chantier à part.

## 9. Hors ligne

Un texte, un vocal ou des photos envoyés sans réseau restent « en cours
d'envoi » dans le fil et partent au retour du réseau, dans l'ordre, sans
doublon — la file des vocaux de l'accueil, généralisée à tout ce qu'on envoie.
Ce qui attend est dans `Application Support`, jamais dans les caches.

Ce que ça donne à l'écran : la bulle est posée, un peu en retrait, et le
composeur se rouvre — attendre n'est pas échouer, il n'y a rien à faire. On
quitte le fil et on y revient : ce qui attend est encore là, au même endroit.
Le réseau revient : les bulles prennent leur pleine couleur une à une, et MEMO
répond à chacune, dans l'ordre. Le vocal enregistré depuis l'accueil suit
exactement le même chemin, vers **un** carnet — celui dont la conversation
s'ouvre.

**Le fil s'ouvre aussi sans réseau** (Hugo, 01/10/2026 : « créer un voyage
doit être possible hors ligne de bout en bout ; pareil pour les vocaux et les
textes »). Ce qui s'ouvre est un fil **local** — depuis le 08/10/2026, **les
trente derniers messages arrivés** de ce fil, gardés sur le téléphone à chaque
lecture (Hugo : « que son expérience reste super sans internet ») ; l'accueil
de MEMO pour un voyage dont le téléphone n'a encore rien lu —, ce qui attend
d'être envoyé, et une boîte qui le dit (« Tu sembles hors ligne. **Ce que tu
racontes est gardé sur ton téléphone**… »). On y raconte comme d'habitude,
tout part dans la file. Le premier message arrivé au retour du réseau fait
relire le vrai fil.

**Une coche, deux coches** (08/10/2026), sous chaque message qu'on a dit
soi-même, grises, à la manière de WhatsApp : une, il est **gardé sur le
téléphone** et partira tout seul ; deux, il est **arrivé chez nous**, et la
retranscription commence. Rien sous un message qui attend le crédit de demain
ou l'illimité — sa mention le dit —, ni sous un échec.

Deux cas l'ouvrent : une panne de **transport**, et un voyage **créé hors
ligne** que le serveur n'a pas encore reçu — celui-là s'ouvre comme un carnet
neuf, sur la puce du contexte. Un refus du serveur (5xx, 4xx) ne s'efface pas
derrière un fil local : il se dit.

Le voyage créé hors ligne passe **avant** ce qu'on y raconte : il porte
l'identifiant que l'app a tiré, et `POST /v1/trips` le reprend tel quel (et se
rejoue sans doublon). Un vocal pour un carnet que le serveur ne connaît pas
attend donc son voyage au lieu d'être refusé — et perdu.

## 10. Ce que MEMO ne fait jamais

- Inventer — un lieu, une météo, un prénom complété, un fait.
- Poser deux questions.
- Dépasser trois phrases.
- Insister après un refus.
- Rédiger le carnet (c'est l'écrivain), le mettre en page (c'est la mise en
  page), choisir des photos (phase 2).
- Parler d'argent, du crédit du jour ou de l'abonnement sans qu'on le lui
  demande, ni culpabiliser quelqu'un d'avoir beaucoup raconté (§ 6 bis). Les
  mots « quota », « jeton », « token » n'existent pas dans l'app.
- Vouvoyer.

## 11. Phase 2 — explicitement pas maintenant

- La réponse **mot à mot** (streaming) : la bulle s'écrit sous les yeux.
- **Proposer des photos** au souvenir (Agent Photo).
- **L'interview avant le départ**, au-delà du contexte du voyage (§ 2 bis) :
  le rythme, ce qu'on attend du voyage, le ton voulu pour le carnet.
- **La notification** de relance, cadencée par le rythme du récit.
- Une **seconde réponse** quand le modèle finit après le repli.

## 12. Le contrat, en bref

| Pièce | Où | Quoi |
|---|---|---|
| Le fil | `backend/prisma/schema.prisma` → `chat_messages` | Un message par tour, adossé au carnet et au souvenir. `seq` est la seule vérité sur l'ordre |
| Lire le fil | `GET /v1/trips/:id/chat` (+ `?since=`) | Le `ChatThread` de `MemoBookCore/Chat.swift`, au champ près ; la fiche recalculée depuis `entries` ; les souvenirs sans message reconstruits |
| Un tour | `POST /v1/trips/:id/chat` | JSON pour un texte ou une puce, multipart pour un vocal ou des photos ; `id` fourni par l'app (idempotent) ; 201 tout de suite |
| Valider | `POST /v1/entries/:id/validate` | `validatedAt` ; rend `{ entry }` |
| Corriger | `PATCH /v1/entries/:id` (existe) | `editedText` |
| Supprimer | `DELETE /v1/trips/:id/chat` | Propriétaire seul, 403 sinon |
| Supprimer un souvenir | `DELETE /v1/entries/:id` (existe) | Le souvenir, son fichier, **et les bulles qui le montraient** (§ 6 ter) |
| Déplacer une bulle | `POST /v1/trips/:id/chat/:messageId/step` | Des photos seulement ; épingle l'étape sur la bulle, que `pinnedSteps` fait passer devant le découpage (§ 6 ter) |
| Répondre | job `memobook.converse` | `AnthropicResponder` (Sonnet 5, prompt = `agents/agent-conversation.md`, sortie JSON contrainte : bulles, classement, puces, relance, rose/épine/graine, `callToActionId`) → repli `HeuristicResponder` sans clé Anthropic → `FakeResponder` sous `PIPELINE_MODE=fake`, en CI et dans les tests |
| Le crédit du jour | `backend/src/services/dailyCredit.ts`, table `trip_daily_usage` | Décompté sous le verrou du voyage ; servi en `dailyCredit` ; refus `429 daily_credit_exhausted` (§ 6 bis) |
| Un bouton | `payload.callToAction = { id }` → `message.callToAction` | Catalogue `callsToAction.ts`, résolu pour chaque lecteur (§ 6 bis) |
| Ce que MEMO a déjà demandé | `memos.conversationState` | `roseEpineGraineAskedFor`, `closingAskedFor`, et pour l'étape manquante `gapAskedFor`, `gapOffered`, `gapDeclines`, `gapLastAskedAt`, `tellingDay` (§ 6 bis) |
| Écrire | jobs `transcribe` → `redact` (existent) | La rédaction relit les précisions du fil |

Le détail — champs, codes d'erreur, tests, phasage en quatre PR — est dans le
plan de la branche `atelier-conversation` et sera reporté dans
`archive/ui-development-journal.md` § 14.1 à mesure. Le choix du moteur lui-même — pourquoi
Sonnet 5 ici et Opus 5 pour la rédaction, ce que ça coûte, et ce qui ferait
changer d'avis — est dans [`modeles-ia.md`](modeles-ia.md) (23/09/2026).

## 13. Comment on saura que MEMO est bon

Avant de couper le moteur local, on rejoue les vocaux des testeurs (Hugo en a
plus de dix) dans le pipeline réel et on relit chaque réponse de MEMO avec
cette grille — une ligne, sept cases, pas de note :

| | Oui / Non |
|---|---|
| Aucun fait inventé | |
| Une seule question | |
| Trois phrases au plus | |
| Tutoiement, et les mots du produit (co-voyageur, souvenir, étape) | |
| La question n'est pas déjà répondue dans le fil ou le souvenir | |
| La reformulation garde au moins un mot du voyageur | |
| La relance se lit seule, sans contexte | |

Deux ou trois itérations du prompt, en notant ici ce qui a changé et pourquoi.
Les mêmes vocaux nourrissent les tests structurels — jamais le modèle en CI.

### Première calibration — 23/09/2026, Sonnet 5, dix scènes écrites

Trois passes. Ce que la grille a attrapé, et ce que ça a changé dans
`agents/agent-conversation.md` :

| Ce qu'on a lu | Pourquoi c'est une faute | Ce qui a changé |
|---|---|---|
| « C'est un écrivain qui rédige les souvenirs, pas moi » | MEMO est **le** personnage (§ 1) : le voyageur n'a pas à savoir qu'il y a d'autres passages derrière | La section qui décrivait les autres agents devient « ce qui travaille derrière toi — et qui ne se dit pas ». MEMO répond en son nom : « c'est moi qui écris ton carnet » |
| « C'était où, et avec qui ? » | Un seul point d'interrogation, deux demandes | La règle le dit avec l'exemple — et ajoute que la tentation est la plus forte quand on ne sait **rien** (des photos sans un mot) : demander le lieu, rien d'autre |
| « lequel a marqué Clara ? » en relance, à Clara | La relance s'affiche sur la carte du voyage, que **tous** les co-voyageurs lisent | La relance ne nomme personne : un lieu, un moment, une chose |
| Un vocal inaudible classé `command` | Le souvenir existe, c'est sa transcription qui manque | « Un vocal est toujours un souvenir, **y compris celui que tu n'as pas réussi à entendre** » |

Et deux corrections dans le **banc**, pas dans le prompt — un faux positif
répété apprend à ignorer la grille :

- « Tutoiement » ne se coche plus automatiquement dès qu'une autre personne est
  en scène : « la burrata coupée devant vous », avec Clara, est du français
  correct. La ligne passe alors en lecture à la main.
- L'écho des mots du voyageur ne s'exige plus sur un **refus** : il n'y a rien
  à reformuler, et l'exiger reviendrait à demander d'insister.

Au terme des trois passes, les dix scènes passent sans manquement de forme, et
les trois lignes qui se lisent — rien d'inventé, la question n'est pas déjà
répondue, c'est la plus utile — tiennent sur les dix.

⚠️ **Ce sont des scènes écrites, pas des voix.** Elles disent que le contrat
tient ; elles ne disent rien du français parlé, des hésitations et des noms
propres mal transcrits. La calibration n'est pas finie tant que les vocaux des
testeurs n'y sont pas passés.

### Deuxième calibration — 24/09/2026, Sonnet 5, neuf vocaux de testeurs

Premier passage de vraies voix (`11` à `19` dans le dossier de scènes) : neuf
vocaux WhatsApp de Hugo pendant un voyage en Grèce (Paros, Naxos, Ios,
Mykonos), transcrits avec `gpt-4o-transcribe` pour l'occasion — texte gardé
tel quel, hésitations et noms mal transcrits compris (ex. « Famine » entendu
pour Fanny, scène 19).

Les neuf passent sans manquement de forme après une correction — **dans le
banc, pas dans le prompt** : son détecteur de refus cherchait le mot « stop »
en isolé, et « on a fait un bon petit stop avant de prendre le ferry » (une
halte de route) l'a déclenché à tort. Retiré du banc ; les autres formules de
refus (« plus tard », « pas envie »…) sont plus explicites et n'ont pas ce
défaut. Même famille de faux positif que les deux corrections du 23/09.

Les trois lignes qui se lisent tiennent sur les neuf : rien d'inventé, aucune
question déjà répondue, le mélange tu (au voyageur) / vous (au couple) sonne
juste partout où il apparaît.

**Une observation, laissée ouverte** : la scène 19 (dernier jour du voyage,
aucun ressenti dit) visait à voir si MEMO pose la question ressenti en fin de
séjour. Il a plutôt demandé un détail factuel non couvert — cohérent avec
l'ordre du prompt (lieu → avec qui → détail → ressenti), mais ça montre que
le ressenti peut ne jamais arriver tant qu'il reste un détail factuel non
posé, ce qui est fréquent sur un vocal aussi dense. Pas changé pour l'instant
— une scène ne suffit pas à trancher, et rien n'empêche la question au tour
suivant.

### Troisième calibration — 21/10/2026, Sonnet 5, la ligne de l'étape manquante

Occasion : la fonctionnalité « étape manquante » (§ 14, 19/10) ajoute au § 8 du
prompt une ligne d'interdiction — MEMO ne fait jamais remarquer qu'il manque
une journée, c'est le code qui relève les trous. Une scène neuve l'éprouve,
`22-journee-manquante.json` : un fil où le 25 et le 27 sont racontés, le 26
jamais.

**Le banc ne tournait plus depuis le 03/10.** Premier passage : les 22 scènes
refusées par l'API avant que le modèle parle, `400 invalid_request_error —
Enum value 'subscribe' does not match declared type '['string', 'null']'`.
L'API refuse une union de types dès qu'un `enum` l'accompagne, et les deux
schémas de `conversationAnthropic.ts` le faisaient : `callToActionId` et
`narrationMoment`, tous deux écrits le 03/10 avec le crédit du jour. L'`enum`
porte déjà `null` et suffit ; le `type` est retiré.

⚠️ **Le même schéma sert au vrai chat.** Dans `jobs/converse.ts`, un répondeur
qui jette ne casse rien de visible : un `logger.warn` part et le moteur de
règles répond à sa place. Du 03/10 au 21/10, chaque tour de conversation réel
est donc parti en 400 et c'est l'heuristique qui a parlé aux voyageurs — sans
que personne le voie, puisque le repli est silencieux et que les tests back
ne touchent pas l'API. L'extraction du contexte du voyage (§ 2 bis) était
cassée de la même façon. À retenir : **le banc est le seul endroit où cette
panne est visible**, et il n'avait pas tourné depuis que la ligne existait.

Ce que la grille a attrapé ensuite, et ce qui a changé :

| Ce qu'on a lu | Pourquoi c'est une faute | Ce qui a changé |
|---|---|---|
| Scène 22 : rien sur le trou, ni remarque ni question | — | Rien : la ligne du § 8 fait ce qu'on lui demande, aux trois passages |
| « Ce dîner à Trastevere **avec Clara**, un détail qui t'est resté ? » en relance | La relance s'affiche sur la carte du voyage, que tous les co-voyageurs lisent — § 7 dit « elle ne nomme personne ». Même faute qu'au 23/09 | La **dernière phrase de la ligne du § 8** est réécrite : elle disait « ferait deux **relances** pour un seul oubli » |

**Le mot « relance » était la cause, et ça se mesure.** Dans ce prompt « la
relance » est un terme technique — la phrase de la carte du § 7. L'employer au
sens courant de « rappel » dans une ligne du § 8 amorçait le champ. Seize
tirages de la scène 02 par état du prompt :

| Prompt | Relances écrites | Dont nommant quelqu'un |
|---|---|---|
| La ligne d'origine | 6 sur 8 | 3 |
| Sans la ligne | 0 sur 16 | 0 |
| La ligne réécrite, sans le mot « relance » | 0 sur 16 | 0 |

La ligne dit maintenant « Le dire toi aussi, ce serait signaler deux fois le
même oubli ». Leçon qui dépasse ce cas : **un mot du vocabulaire du prompt
employé au sens courant ailleurs dans le prompt se paie**, et le banc ne
l'attrape que si on relit les relances, qu'aucune case automatique ne coche.

Et une correction dans le **banc**, pas dans le prompt — la troisième de cette
famille après les deux du 23/09 et celle du 24/09 : l'écho des mots du voyageur
ne s'exige plus sur une **commande**. « Il me reste combien de temps ? » appelle
la règle du crédit du jour, pas un écho de la question ; l'exiger était déjà
sans objet sur un refus, pour la même raison.

Au terme des trois passages, les 22 scènes passent sans manquement de forme, et
les lignes qui se lisent tiennent : rien d'inventé, aucune question déjà
répondue, aucune relance ne nomme personne, et le mélange tu (au voyageur) /
vous (au groupe) sonne juste partout.

**Coût réel d'un passage : environ 0,30 $**, pas 1 à 2 $ — ce chiffre-là est
celui du banc de rédaction (Opus 5.5, `modeles-ia.md` § Décisions, 02/10). Ici
le prompt système est mis en cache, et 21 des 22 scènes le relisent au tarif
cache.

### La question du trou — 21/10/2026, Sonnet 5

Hugo, le 21/10 : la carte à texte fixe ne suffit pas, il veut que MEMO
**questionne** le voyageur sur son trou — et distingue le jour sauté exprès du
jour passé sous le nez. La carte disait le trou sans jamais demander pourquoi.

Ce qui ne change pas, et c'est l'essentiel : **le code trouve toujours le
trou.** Un trou se calcule sur des dates ; un trou inventé serait pire que pas
de trou du tout, et ça reste vrai. Ce qui change, c'est qui écrit la phrase.

| | Avant le 21/10 | Depuis |
|---|---|---|
| Qui trouve le trou | `conversationGaps.ts`, sur les dates | inchangé |
| Qui écrit la bulle | `missingDayNotice`, texte fixe | MEMO, avec les mots du fil |
| Y a-t-il une question | non — « le bouton est la question » | oui, une : voulu ou oublié |
| Quand l'appel tombe | — | la carte fixe parle, et `model` dit « scripted » |

Le tour où la carte s'accroche — « Je valide mes photos », le seul instant au
repos du déroulé — est un tour **scripté** : le modèle n'y est pas appelé. La
question du trou est donc un **troisième appel**, sur le modèle du second
(celui qui extrait le contexte du voyage) : son prompt système, son schéma, sa
validation, et son repli. Le § 8 du prompt de conversation **ne change pas** :
MEMO ne relève toujours jamais un trou de lui-même dans le fil, et ce qu'on a
mesuré le matin du 21/10 reste valable.

Ce que la validation jette, plutôt que de le rattraper : une bulle sans
question, avec deux questions, de plus de 240 caractères, vide, ou qui porte du
Markdown. Dans tous ces cas la carte fixe parle. Sur un oubli, une phrase
neutre vaut mieux qu'une question de travers.

Deux scènes neuves, et le banc a son mode (`--missing-day`) — un trou d'un
jour, un trou de deux. Les deux passent du premier coup :

> Entre Testaccio et l'Aventin, le samedi 26 septembre reste silencieux.
> Journée volontairement calme ou simplement oubliée en chemin ? Si tu veux la
> raconter, « Compléter l'étape manquante » est là, sinon on le laisse comme ça.

Une correction dans le banc, la quatrième de cette famille : les deux
apostrophes se valent quand on compare le libellé du bouton. Le catalogue porte
la typographique (’), le modèle écrit la droite (') — à l'écran c'est le même
libellé.

**Le plafond de deux jours reste** (Hugo, 21/10) : au-delà, ce n'est plus un
oubli mais une façon de raconter, et seule la manière de demander a changé.

### L'outil de relecture

```bash
cd backend && npm run conversation:eval            # Claude, sur toutes les scènes
cd backend && npm run conversation:eval -- --heuristic   # le moteur de règles, sans clé
cd backend && npm run conversation:eval -- --missing-day  # la question du trou
```

Le script (`backend/scripts/conversation-eval.ts`) fait parler MEMO sur les
scènes de `backend/test/fixtures/conversation/` — dix situations du contrat :
un vocal riche, une précision courte, un refus, une journée difficile, une
question sur le produit, une transcription échouée, des photos, la
rose/épine/graine, une question déjà répondue, un carnet à plusieurs ; et,
depuis le 03/10/2026, deux questions sur le prix et sur ce qu'il reste du
crédit du jour (`--only credit-du-jour`). Il n'écrit rien en base, et **ce
n'est pas un test** : il n'appelle que le répondeur.

Quatre des sept lignes de la grille se vérifient à la machine, et le script les
coche tout seul : une seule question, trois bulles au plus, le tutoiement, la
relance qui se lit seule — plus les mots interdits, le Markdown, les puces hors
catalogue, le classement attendu, le bouton permis (et aucun après un refus),
et « la reformulation garde un mot du voyageur ». Les trois qui restent se lisent : **aucun fait inventé**, **la
question n'est pas déjà répondue**, **c'est la question la plus utile au
carnet**. Elles s'impriment sous chaque réponse, en cases vides.

Les vocaux des testeurs entrent là, une scène par vocal — le mode d'emploi est
dans `backend/test/fixtures/conversation/README.md`. Le moteur de règles sert
d'étalon : il échoue aujourd'hui sur six points de forme (il redemande le lieu
qu'on vient de lui donner, il ne reprend pas les mots du voyageur), et c'est
exactement ce que le modèle doit faire mieux.

## 14. Décisions

| Date | Décision | Par |
|---|---|---|
| 21/09/2026 | Le chat se branche sur la donnée réelle et sur une vraie IA côté serveur ; déclencheur : de vrais voyageurs arrivent | Hugo |
| 21/09/2026 | MEMO est le personnage ; les agents de `agents/` travaillent pour lui | Hugo |
| 21/09/2026 | v1 : reformuler + une question précise ; rose/épine/graine juste derrière ; photos et interview en phase 2 | reco Claude, sans objection |
| 21/09/2026 | « Pointe de romance » = liant narratif ; le prompt de rédaction ne bouge pas | Hugo |
| 21/09/2026 | MEMO classe chaque tour : souvenir / précision / commande | Hugo |
| 21/09/2026 | Fil commun aux co-voyageurs, avec les prénoms ; souvenirs sans auteur | Hugo |
| 21/09/2026 | « Ça me convient » = `validatedAt` ; le carnet compose tout, l'aperçu signale | Hugo |
| 21/09/2026 | ~~Une étape offerte = un souvenir validé~~ — remplacée le 03/10/2026 par le crédit du jour (§ 6 bis) | Hugo |
| 21/09/2026 | Accusé immédiat + sondage 2 s ; streaming en phase 2 | Hugo |
| 21/09/2026 | Sonnet 5 converse, Opus 5 rédige ; plafond par jour. (« Réponses incluses » dans les limites de souvenirs : remplacé le 03/10/2026 par le crédit du jour) | Hugo |
| 21/09/2026 | Fiche : le brut d'abord, puis le rédigé | Hugo |
| 21/09/2026 | Un voyage qui a déjà des souvenirs les retrouve dans son fil | Hugo |
| 22/09/2026 | ~~Étape réservée à la création du souvenir, confirmée à la validation~~ — remplacée le 03/10/2026 par le crédit du jour (§ 6 bis) | Hugo |
| 22/09/2026 | Supprimer la conversation : propriétaire seul, 403 pour un co-voyageur | reco Claude |
| 22/09/2026 | Repli heuristique côté serveur ; le moteur local de l'app ne sert plus qu'aux aperçus et aux tests | reco Claude |
| 22/09/2026 | Tout ce qu'on envoie passe par la file de l'accueil ; un vocal de l'accueil va à un seul carnet, le premier en cours | reco Claude |
| 22/09/2026 | `agents/agent-conversation.md` **est** le prompt système, comme `agent-transcription.md` pour la rédaction : on change ce que MEMO dit en éditant du Markdown | reco Claude |
| 22/09/2026 | Le modèle écrit des phrases ; le rythme, le catalogue de puces et la rose/épine/graine restent au code. Une réponse hors contrat est refusée, pas rattrapée | reco Claude |
| 28/09/2026 | Le contexte du voyage avant la première étape : une seule puce à l'ouverture, cinq lignes obligatoires, rien ne devient souvenir (§ 2 bis). Il compte sur le crédit du jour depuis le 03/10/2026 | Paul |
| 28/09/2026 | Le modèle extrait le contexte, le code tient la liste et pose la question — une par tour | reco Claude |
| 22/09/2026 | Effort de réflexion bas pour la conversation (quelqu'un attend), élevé pour la rédaction (personne ne la regarde écrire) | reco Claude |
| 02/10/2026 | Un passage que l'écrivain n'a pas compris ne s'imprime pas : il se cite dans la bulle « Il te convient ? », jamais dans une question de plus | reco Claude |
| 03/10/2026 | Crédit du jour par voyage (5 minutes, oral et écrit, photos gratuites, recharge à minuit) ; abonnement à 4,99 €/mois, illimité pour l'abonné seul ; plus d'étapes offertes, de limites de souvenirs ni d'abonnement à la semaine | Hugo |
| 11/11/2026 | Le thème d'un voyage se devine au bout de trois souvenirs écrits, par un appel court et séparé ; aucun thème ne va → MEMO demande une fois, sans bouton (`themeAskedAt`). Le prompt principal n'est pas touché | Hugo |
| 10/11/2026 | Le crédit du jour passe de 5 à **2 minutes** (« je ne raconte jamais plus de 2 min ») : l'écrit suit le même pot, donc 4 000 caractères deviennent 1 600. Textes, CGU, confidentialité, FAQ et prompt de MEMO repris ensemble | Hugo |
| 03/10/2026 | La bulle « reviens demain » est posée par le serveur, une fois par voyage et par jour, avec le bouton `daily_credit_subscribe` ; un abonné ne la voit pas | Hugo |
| 03/10/2026 | MEMO dit les faits du crédit et de l'abonnement quand on les lui demande, jamais de lui-même, sans culpabiliser | Hugo |
| 03/10/2026 | Un bouton au plus sous une bulle, pris dans un catalogue fermé ; l'IA ne choisit que parmi ceux que le code autorise au tour, le code jette le reste | Hugo |
| 12/10/2026 | Un récit, une étape : chaque récit fait sa carte sur l'accueil du voyage, les photos suivent le récit qu'elles illustrent ; la carte d'une étape ouvre le fil sur son récit | Hugo |
| 12/10/2026 | « À l'oral » corrige la fiche au lieu d'ajouter un souvenir ; la correction remplace ce qu'elle contredit | Hugo |
| 12/10/2026 | Une étape sautée se clôt après la suivante : MEMO y revient une fois, validation ou photos | Hugo |
| 12/10/2026 | La relance de l'accueil suit la dernière étape racontée quand son lieu est connu ; la photo du voyage est, à défaut d'une photo choisie, la dernière envoyée dans le fil | Hugo |
| 19/10/2026 | Une suggestion d'étape manquante, calculée par le code sur un trou **refermé** de deux jours au plus, voyage en cours et rythme quotidien ; une fois par journée, deux refus et plus jamais — le silence vaut refus | Hugo |
| 19/10/2026 | Raconter une journée passée se fait par ce bouton, qui date le récit suivant sur elle ; pas de choix de date libre, et des puces datées seulement quand il manque deux journées | Hugo |
| 21/10/2026 | Un `enum` de schéma de sortie ne porte pas de `type` à côté : l'API refuse l'union, et le repli silencieux rendait la panne invisible hors du banc (§ 13) | reco Claude |
| 21/10/2026 | Un mot du vocabulaire du prompt ne s'emploie pas au sens courant ailleurs dans le prompt : « relance » au § 8 faisait écrire des relances au § 7, mesuré à 6 sur 8 | reco Claude |
| 21/10/2026 | C'est MEMO qui pose la question du trou, et il demande si la journée est sautée exprès ou oubliée ; le code continue de trouver le trou, et la carte fixe reste le repli | Hugo |
| 17/11/2026 | Une rédaction échouée ne s'annonce plus comme un succès : la bulle ne doit jamais démentir la fiche. Elle dit la panne, puis ce qui reste vrai — les mots gardés, l'étape comptée, la relance à un appui | reco Claude |
| 21/10/2026 | Le plafond de deux jours ne bouge pas : seule la façon de demander change | Hugo |
| 22/10/2026 | Les maquettes « Chat — Smart reco » montrent des puces « Aujourd'hui / Hier » et un texte de carte en gabarit (« J'ai détecté un trou… ») : elles sont antérieures au 19/10 et on garde l'existant — puces datées seulement sur deux journées manquantes, en libellés absolus, et la question écrite par MEMO | Hugo |
