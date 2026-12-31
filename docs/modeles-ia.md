# Quel modèle pour quel agent

> Ce que chaque poste du pipeline demande à un modèle, ce que ça coûte, et ce
> qu'on retient. Tarifs relevés le **23/09/2026** sur les pages officielles des
> quatre fournisseurs ; ils bougent, et ce fichier avec eux.
>
> Les agents sont décrits dans `agents/` ; la conversation a sa fiche produit
> dans [`conversation.md`](conversation.md), la rédaction dans
> [`redaction.md`](redaction.md). Ici, on ne parle que du **choix du
> moteur**.
>
> Réécrit le 23/09/2026 : **il n'y a plus de compte OpenAI** (Hugo). Deux postes
> pointaient dessus, et l'argument « c'est déjà dans la maison » — qui pesait
> dans la version précédente — ne vaut plus rien.
>
> ⚠️ **À vérifier, 28/11/2026** : cette phrase est datée du 23/09, et deux faits
> plus récents la contredisent. Les deux juges de photos (T265) n'appellent le
> modèle que si `OPENAI_API_KEY` est renseignée — sans elle ils rendent un
> jugement aveugle — et le journal note « **mesuré en production le 24/11** :
> 60 photos réelles notées, de 15 à 91 ». Soit une clé est en service depuis,
> soit cette mesure n'a pas été faite en production. Tout le § 1 repose sur
> cette phrase : il faut trancher laquelle des deux est vraie avant de s'y
> appuyer encore.

## 1. Le point de départ : un second fournisseur n'est pas un choix

**L'API Claude ne prend pas d'audio en entrée.** Texte et images, pas de son :
transcrire demande donc un autre fournisseur, quoi qu'on décide par ailleurs.
Ce n'est pas une préférence, c'est une contrainte de la pile.

La vraie question n'est donc pas « faut-il un second fournisseur ? » mais
**« lequel, et pour quoi ? »**. Et comme il sera là de toute façon, autant lui
confier tout ce qui n'a pas besoin du meilleur modèle du monde.

Voilà l'état des lieux, une fois OpenAI parti :

| Poste | Où | Qui le fait | Statut |
|---|---|---|---|
| **Transcription** d'un vocal | `services/transcription.ts` | `gpt-4o-transcribe` | ⚠️ **sans compte** — premier maillon, à rebrancher |
| **Structuration** avant rendu | `services/structuring.ts` | `gpt-4o` | ⚠️ **sans compte** |
| **Rédaction** d'un souvenir | `services/redaction.ts` | Claude Opus 5.6 | en place |
| **Rédaction** d'une étape, dans l'atelier | `MemoBook Generator/public/app.js` (`redigerEtapes`) | Claude Opus 5.6, appelé depuis la page | en place depuis le 23/10/2026 — sortie **non** contrainte par schéma (§ 6) |
| **Conversation** — MEMO | `services/conversationAnthropic.ts` | Claude Opus 5.6 | en place |
| **Le contexte du voyage** — extraction | `conversationAnthropic.gatherContext` | Claude Opus 5.6 | en place |
| **La journée qui manque** — la question | `conversationAnthropic.askMissingDay` | Claude Opus 5.6 | en place depuis le 21/10/2026 |
| **Le thème du voyage** — deviné | `conversationAnthropic.suggestTheme` | Claude Opus 5.6 | en place depuis le 11/11/2026 |
| **Les stickers découpés** — repérage | `services/stickerVision.ts` | `gpt-4o-mini` (vision) | en place depuis le 12/11/2026 |
| **Mise en page** | `services/bookPdf.ts` + APITemplate | pas de modèle | en place |
| **Photo** | `agents/agent-photo.md` | — | phase 2 |
| **Modération** | `agents/agent-moderation.md` | — | jamais construit |

### Les stickers : le modèle choisit, il ne dessine pas (12/11/2026)

La demande — « stickers découpés depuis tes vraies photos de billets et
tampons » — venait avec une spec (`docs/sticker-generation.yaml`) qui faisait
**générer** le sticker par `gpt-image-1`. On ne l'a pas suivie, et Hugo a
tranché dans ce sens le 12/11/2026.

Un modèle d'images **repeint**. Un billet de train lui revient avec de fausses
dates et un nom de gare approchant : on imprimerait un faux souvenir dans un
carnet dont toute la promesse est qu'il est vrai. Le modèle ne rend donc que
des **coordonnées** — quatre coins et un libellé —, et la matière reste la
photo du voyageur, au pixel près (`services/stickerCut.ts`, qui ne fait que du
`sharp`).

Ce que ça change, en plus de la fidélité : la dépense. Une génération d'image
coûte de 4 à 17 ¢ **par sticker et par carnet** ; un repérage en `detail: low`
sur des photos réduites à 512 px coûte une fraction de centime pour tout un
voyage, et ne se paie **qu'une fois** — le découpage est gardé
(`photo_stickers`), la recomposition le repose sans rien rappeler.

Le second fournisseur hérite donc de **quatre** postes : transcription,
structuration, modération le jour où elle existe, et — s'il est bon — le
**repli** de MEMO (§ 6). Plus la photo en phase 2. Ça change la question :
on ne choisit pas un transcripteur, on choisit un colocataire.

## 2. Le prix ne tranche rien, et c'est démontrable

Trois scénarios, pour un carnet complet — 30 souvenirs, 30 minutes d'audio,
60 tours de conversation, 2 rendus :

| Scénario | Total | Rédaction | MEMO | Transcription | Structuration |
|---|---|---|---|---|---|
| **A — Mistral en second** | **2,90 $** | 2,36 $ | 0,43 $ | 0,09 $ | 0,01 $ |
| **B — Google en second** | **2,93 $** | 2,36 $ | 0,43 $ | 0,09 $ | 0,04 $ |
| **C — retour chez OpenAI** | **2,94 $** | 2,36 $ | 0,43 $ | 0,13 $ | 0,01 $ |

⚠️ **Ces montants datent d'Opus 5 et de Sonnet 5.** Tout passe à Opus 5.6 le
31/12/2026 : à consommation égale, la rédaction baisse d'environ un quart
(2,36 $ → ~1,80 $) et le chat double au plus (0,43 $ → 0,86 $). Le total bouge
peu. Estimé sur les tarifs, pas encore mesuré.

**Quatre centimes d'écart sur un carnet qui se vend 89,90 €.** Le prix ne
décide pas ; il valide seulement qu'aucun candidat n'est disqualifié.

Deux choses que ce tableau rend visibles :

- **La rédaction est 81 % du coût modèle** — et 2,6 % du prix de vente. C'est
  là qu'il ne faut pas économiser : c'est ce que les gens achètent.
- **La structuration n'était pas « marginale »**, contrairement à ce que disait
  la version précédente de ce fichier. Elle relit toute la base de connaissances
  de mise en page et recrache le payload entier : **10,7 ¢ par rendu** avec
  `gpt-4o`, soit 21 ¢ pour deux rendus — 7 % du coût modèle pour la tâche la
  plus mécanique de la pile. Avec un petit modèle récent, elle tombe à 1 ¢.

### Le détail, par poste

| Poste | Aujourd'hui | Mistral | Google | OpenAI |
|---|---|---|---|---|
| Transcription (30 min) | 13,5 ¢ | **9,0 ¢** (Voxtral Mini Transcribe 2) | **9,0 ¢** (Gemini 3.5 Transcribe) | 13,5 ¢ (gpt-transcribe) |
| Structuration (1 rendu) | 10,7 ¢ | **0,6 ¢** (Small 4) | 2,1 ¢ (Flash-Lite) | **0,5 ¢** (GPT-6 Luna) |
| Modération | — | **gratuite** (Moderation 2) | non publiée | non publiée |
| Repli de MEMO (1 tour) | — | 0,54 ¢ (Medium 3.5) | 0,27 ¢ (3.8 Flash) | 0,72 ¢ (GPT-6 Sol) |

### Vérifier que le metteur en page n'a pas réécrit (30/11/2026, T319)

Le prompt du metteur en page lui interdit la paraphrase en toutes lettres :
« reprends le récit **au mot près** », « découper n'est pas réécrire »,
« une étape corrigée par le voyageur est intouchable ». Jusqu'au 30/11,
**aucun code ne le vérifiait** — alors que tout le montage repose dessus.

Ce qu'on perdait sans le voir, dans l'ordre de gravité : le texte que le
voyageur a relu et corrigé au clavier, réécrit à l'impression sans que
personne ne s'en aperçoive ; et les prénoms de T317, qui sont reposés en
retrouvant chaque paragraphe dans les souvenirs — une paraphrase les fait
**disparaître en silence**, et le sens de l'échec est le bon, mais rien ne le
signale.

`services/fideliteDuRecit.ts` compare chaque paragraphe composé au texte des
souvenirs, aux espaces et à la typographie près. Trois verdicts :

| Verdict | Ce que ça veut dire |
|---|---|
| **fidèle** | le paragraphe se retrouve tel quel dans un souvenir. Le cas normal, y compris pour un souvenir découpé en plusieurs paragraphes |
| **recomposé** | chaque phrase se retrouve, le paragraphe entier non : le modèle a réuni deux souvenirs. Rien n'est réécrit, mais T317 ne saura plus nommer ce paragraphe |
| **introuvable** | aucun souvenir ne le contient, phrase par phrase non plus. C'est une réécriture |

Le coût est nul : aucun appel de modèle, de la comparaison de chaînes sur un
texte déjà en mémoire.

⚠️ **Ça mesure, ça ne corrige rien, et c'est délibéré.** Relancer le modèle
sur un paragraphe introuvable coûterait un rendu de plus à **chaque**
composition, pour un phénomène dont on ne connaît pas encore la fréquence. La
part des paragraphes introuvables part donc dans les journaux
(`jobs/structure.ts`, en `warn` dès qu'il y en a un). À zéro sur de vrais
carnets, un garde-fou suffira ; si ça arrive vraiment, c'est le repli
déterministe ou le prompt qu'il faut reprendre.

**Deux limites de la mesure, écrites ici pour qu'on ne les redécouvre pas.**
La page d'introduction n'est pas mesurée : `intro_title` et `intro_text` sont
la seule prose que le metteur en page compose lui-même, et le prompt l'y
autorise. Et une phrase de moins de quatre mots ne compte pas comme preuve :
« On repart. » se retrouve dans n'importe quel souvenir, et l'accepter
masquerait une paraphrase autour d'elle. La mesure penche donc du côté du
faux négatif : elle peut rater une réécriture, elle n'en invente pas.

### Reconnaître les voix d'un même téléphone : ce que ça coûterait (28/11/2026, T317)

T317 demande de dire qui raconte, et ajoute : « l'IA devrait aussi
**reconnaître les voix** de ceux qui parlent dans le même téléphone ». La
première moitié est livrée et ne coûte rien — le compte qui a envoyé le vocal
suffit. Celle-ci demande une **séparation des locuteurs**, et voici le prix.

**Ce n'est pas un supplément, c'est un critère de choix de plus.**
`gpt-4o-transcribe`, le transcripteur d'aujourd'hui, ne sépare pas les
locuteurs — aucune option ne l'y ajoute. La question ne se pose donc pas en
« combien ça coûte en plus », mais en « lequel des candidats sait le faire »,
et ce poste est **déjà à rebrancher** (§ 1, « sans compte »). C'est une ligne
de plus dans un tableau qu'on remplissait de toute façon.

Pour les 30 minutes d'audio d'un carnet complet, sur les tarifs annoncés par
les comparateurs fin novembre 2026 :

| Transcripteur | Séparation des voix | 30 min |
|---|---|---|
| **Aujourd'hui** (`gpt-4o-transcribe`) | **non, à aucun prix** | 13,5 ¢ |
| AssemblyAI Universal-2 + option | oui, en supplément | ~8 ¢ |
| Deepgram Nova-3 + option | oui, en supplément | 13 à 29 ¢ |
| Gladia (offre enregistrée) | oui, comprise | ~30 ¢ |
| Speechmatics | oui, selon l'offre | pas de tarif public |

**Donc : entre 1,5 ¢ de moins et 17 ¢ de plus par carnet**, sur un carnet qui
se vend 89,90 €. Le moins cher des transcripteurs qui savent séparer les voix
coûte **moins** que celui d'aujourd'hui, qui ne sait pas le faire. Comme pour
le reste du § 2, le prix ne tranche rien.

⚠️ **Ces chiffres viennent de comparateurs, qui se contredisent entre eux** —
Deepgram y est annoncé à la fois à 0,0043 et 0,0077 $ la minute, et la
séparation des voix tantôt comprise, tantôt en supplément. À confirmer sur les
pages des fournisseurs avant tout engagement, le jour où la transcription
déménage.

**Ce qui coûte vraiment, c'est après.** Une séparation de locuteurs rend
« locuteur 1 » et « locuteur 2 », pas « Maÿlis » et « Paul ». Pour nommer, il
faut soit **demander une fois** au voyageur à qui appartient chaque voix d'un
vocal, soit lui faire enregistrer un échantillon par personne. C'est du
produit, pas de l'API, et c'est là qu'est le vrai travail.

**Un premier pas qui ne demande rien de tout ça** : se contenter de
**détecter** qu'un vocal porte plus d'une voix, et le dire à MEMO, qui
demande. Le carnet gagne la bonne attribution sans qu'aucun modèle n'ait à
reconnaître qui que ce soit, et le voyageur répond une fois.

### Choisir les photos par la vision : ce que ça coûterait (23/11/2026)

T265 demande, quand une étape porte plus de photos que sa page n'en dessine,
une sélection sur « l'esthétique, la netteté et la pertinence par rapport aux
textes ». La netteté est faite et gratuite (`services/photoPicking.ts`,
18/11). Les deux autres demandent un appel de vision — voici le prix.

**Le chiffre qui change tout : une image en `detail: "low"` ne coûte pas le
même nombre de jetons selon le modèle.** Elle coûte les « jetons de base » du
modèle, *quelle que soit sa taille* :

| Modèle | Jetons par image en `low` |
|---|---|
| `gpt-4o-mini` | **2 833** |
| `gpt-4o`, `gpt-4.1` | 85 |
| `gpt-5.1`, `gpt-5` | 70 |
| `gpt-5.6-luna` | ~308 (dérivé : 256 patchs × 1,2) |

⚠️ **Réduire la photo à 512 px ne fait donc rien pour le prix** en `low` — le
commentaire de `services/stickerVision.ts` qui l'affirme se trompe de raison
(la réduction sert au transport, pas à la facture). Et `gpt-4o-mini`, qu'on y
a configuré par défaut, est **33 fois plus cher par image** que `gpt-4o` pour
le même `low`.

**Deux tâches, et elles n'ont pas le même rythme** — c'est là que se joue la
facture, plus que le modèle :

- l'**esthétique** est une propriété de la photo seule : elle se mesure **une
  fois**, à l'arrivée, et se garde en base comme la netteté ;
- la **pertinence** dépend du couple (photo, texte) : elle se refait à
  **chaque composition**.

Par photo, lot de 10 comme les stickers, ~55 jetons de texte et ~60 de sortie :

| | `gpt-4o-mini` | `gpt-5.6-luna` |
|---|---|---|
| Une photo, une passe | 0,047 ¢ | 0,015 ¢ |
| **Esthétique** d'un carnet de 109 photos, une fois | **5,1 ¢** | **1,6 ¢** |
| **Pertinence**, 2 compositions (la médiane) | 10,2 ¢ | 3,2 ¢ |
| **Pertinence**, 31 compositions (le maximum vu) | **1,59 $** | 0,49 $ |

Le carnet de référence est le seul vrai de la production au 23/11 — « 100 jours
de miel », 109 photos. Et le 31 n'est pas théorique : c'est le nombre de rendus
d'un carnet en base, l'aperçu se recomposant à chaque changement.

**Ce que ça dit.** Un carnet complet coûte 2,90 $ de modèle (§ 2). La
pertinence recalculée à chaque composition, sur `gpt-4o-mini`, ajoute jusqu'à
**1,59 $ — plus de la moitié** de ce total, pour la tâche la moins centrale de
la pile. **Les trois leviers sont posés le 23/11/2026**, et les deux notes avec :

- l'**esthétique** s'écrit une fois en base (`entries.photoBeauty`,
  `services/photoBeauty.ts`), et la passe ne regarde que les photos pas
  encore notées ;
- la **pertinence** (`services/photoRelevance.ts`) n'est demandée que pour
  les étapes **qui débordent**, celles dont la page ne dessine pas toutes les
  photos (`etapesQuiDebordent`). Sur un carnet où presque toutes les pages
  tiennent, c'est une poignée d'appels au lieu de cent. **Et elle se garde
  depuis T322** (02/12/2026, `entries.photoRelevance`), sous l'empreinte du
  **récit de l'étape** et non du texte de la page — voir ci-dessous ;
- le modèle est réglé à part (`OPENAI_PHOTO_BEAUTY_MODEL`), loin du
  `gpt-4o-mini` des stickers.

Les deux notes **pèsent autant** au moment de choisir : leur moyenne, et celle
qui manque laisse l'autre décider seule. Une belle photo qui ne raconte pas la
page n'a pas sa place ; une photo juste mais ratée non plus.

#### Ce que le juge a donné, sur de vraies photos (24/11/2026)

Première passe en production, sur « 100 jours de miel » — 60 photos notées,
le plafond d'une passe (`BEAUTY_PER_PASS`) :

| min | q1 | médiane | q3 | max | moyenne |
|---|---|---|---|---|---|
| 15 | 68 | 73 | 80 | 91 | 70 |

**Il discrimine** : 76 points d'écart, et une queue basse franche — 15, 22,
25. Il y a bien des photos qu'il écarte nettement, et c'est le travail
demandé.

⚠️ **Mais il note serré vers le haut** : les trois quarts tiennent entre 68 et
80. Sur une étape qui déborde de deux photos, c'est donc souvent la **netteté**
qui tranchera, la beauté les ayant jugées équivalentes. C'est le comportement
d'un modèle sans repères de calibration. Si ça ne suffit pas, la consigne peut
lui donner des exemples chiffrés — une ligne à changer, et un passage à
remesurer contre ce tableau.

**Et ce qu'il faut retenir du premier essai** : il a rendu **zéro note**. Les
modèles récents refusent `max_tokens` et veulent `max_completion_tokens`, et
le motif venait de `stickerVision.ts`, écrit pour `gpt-4o-mini` qui l'accepte
encore. Le repli a tenu — carnet composé, 99 pages, classement sur la netteté,
cause nommée dans le journal — et aucun test ne l'avait vu parce qu'ils
relisaient tous la **réponse** du modèle, jamais la **requête**.

Trois leviers, dans cet ordre :

1. **Ne noter que le surplus.** Une étape dont toutes les photos tiennent dans
   sa page n'a rien à choisir : les noter est du pur gâchis. C'est d'ailleurs
   ce que le ticket demande — « quand il y en a trop ».
2. **Séparer les deux tâches.** L'esthétique à l'arrivée, une fois ; la
   pertinence à la composition. Tout mélanger multiplie la première par le
   nombre de rendus.
3. **Changer de modèle.** `gpt-4o-mini` est le pire choix possible pour de la
   vision en `low`. `gpt-5.6-luna` divise par trois ; `gpt-6-luna` est annoncé
   deux fois moins cher encore, mais **sa capacité vision n'est pas confirmée**
   sur les pages tarifaires — à vérifier avant de s'en servir.

Relevé sur `developers.openai.com/api/docs/guides/images` et
`/api/docs/pricing`, consultés le 23/11/2026.

#### Ce que la pertinence coûte vraiment, le garde-fou posé (28/11/2026, T311)

T311 attend un « choix d'argent » depuis le 23/11, et le chiffre qui le bloque
est **1,59 $ par carnet**. Ce chiffre est celui d'**avant le garde-fou**.

Il se relit dans le tableau ci-dessus : 0,047 ¢ × 109 photos = 5,1 ¢, et
5,1 ¢ × 31 compositions = 1,59 $. Autrement dit, il suppose que **toutes** les
photos sont jugées à **chaque** composition. Or `etapesQuiDebordent`, posé le
même jour, ne fait juger que les photos des étapes **dont la page ne dessine
pas tout**. La facture réelle n'a jamais été reprise avec lui.

**Ce n'est pas une remise, c'est une marche.** Simulé avec le monteur
déterministe du dépôt, sur 109 photos réparties également, en faisant varier
le nombre de photos par journée :

| photos par journée | étapes qui débordent | photos jugées | sur 31 compositions |
|---|---|---|---|
| 1 à 5 | **aucune** | 0 | **0,00 $** |
| 6 | 18 | 108 sur 109 | 1,57 $ |
| 8 | 13 | 104 | 1,52 $ |
| 10 | 11 | 109 | 1,59 $ |
| 15 | 7 | 105 | 1,53 $ |

**Le seuil est à six, et il s'explique.** Les gabarits dessinent une à trois
photos, mais `completerEtapesImpaires` ajoute aux étapes impaires une page de
photos qui en montre **cinq** : le surplus y est absorbé tant qu'il tient. À
partir de la sixième photo d'une journée, l'étape déborde pour de bon, et
alors ce sont **toutes** ses photos qui partent chez le juge, pas seulement le
surplus — d'où le passage brutal de 0 à presque tout.

**La décision tient donc à une seule question mesurable** : les carnets
portent-ils six photos par journée, ou moins ? À moins de six, la pertinence
est déjà gratuite et il n'y a rien à décider. À six et plus, elle coûte le
plein tarif annoncé, et c'est là qu'il faut trancher.

#### La mesure, et ce qu'elle déplace (30/11/2026, T311 et T322)

La requête ci-dessous a été lancée sur la production le 30/11/2026.
⚠️ **La base de production est aussi celle du développement** : le jeu
d'essai, les comptes de démo et les comptes de test automatique ont donc été
écartés. Il ne reste que trois personnes avec de vraies photos, toutes de la
maison, et 128 photos en tout. C'est peu, et la direction compte plus que le
volume.

| Compte | Journées avec photos | Photos | Journées à six et plus |
|---|---|---|---|
| Carnet « 100 jours de miel » | 7 | 109 | **4** (82, 8, 6, 6) |
| Second carnet | 4 | 10 | 0 (5 au maximum) |
| Troisième carnet | 1 | 9 | **1** |

**Cinq journées sur douze passent le seuil, et elles portent 111 des 128
photos, soit 87 %.** La réponse à la question du ticket est donc oui : les
carnets atteignent six photos par jour, et la pertinence coûte le plein tarif
annoncé.

⚠️ **Une réserve sur la journée à 82 photos** : ses photos ont été envoyées
sur quatre jours différents, c'est donc un rattrapage et non une journée de
prise de vue. Même en l'écartant, il reste trois journées sur six au-dessus
du seuil.

**Mais le chiffre à trancher n'est pas celui-là.** Les 1,59 $ sont le produit
de 5,1 ¢ par **31 compositions**. La production en montre **33** sur ce
carnet, donc 1,69 $ : le multiplicateur est bien réel, et c'est lui qui fait
le prix, pas le juge.

Or la beauté d'une photo est **gardée** en base (`entries.photoBeauty`) ; la
pertinence était recalculée à chaque composition et jetée.

⚠️ **Et la clé n'est pas celle qu'on croit.** Le juge compare une photo au
texte de sa **page composée** (`texteDeLaPage` : titre, lieu, `body_html`),
qui change à chaque composition puisque le metteur en page redécoupe. Garder
la note sous cette clé ne servirait à rien. C'est contre le texte des
**souvenirs de l'étape** qu'il faut la garder : lui ne bouge pas d'une
composition à l'autre.

#### Le levier est tiré (T322, 02/12/2026)

Deux colonnes sur `entries` : la note (`photoRelevance`) et l'empreinte du
récit contre lequel elle a été rendue (`photoRelevanceKey`). Une photo déjà
jugée sous le récit courant ne redescend pas du stockage, ne se réduit pas, et
ne repart pas au modèle.

**Le prix passe donc de 1,69 $ à 6 ¢** par carnet : on paie le premier
jugement, puis les 32 compositions suivantes ne coûtent plus rien — exactement
ce que la beauté fait depuis le 23/11. Une correction du récit par le
voyageur refait juger **les photos de cette étape-là**, et elles seules : en
production, 2 corrections à la main sur 45 souvenirs, soit 4,4 %.

⚠️ **Les deux colonnes se lisent toujours ensemble.** Lire la note sans
vérifier l'empreinte, ce serait garder l'avis d'un juge sur un récit corrigé
depuis — une photo mal choisie que plus rien ne signale.

⚠️ **Ce que le juge voit n'a pas changé**, et c'est délibéré : il reçoit
toujours le texte de la page. La page *est* un redécoupage du récit, donc à
récit inchangé elle dit les mêmes choses autrement, et ce qu'une photo
illustre ne change pas. L'argument complet est dans
`services/photoRelevanceKey.ts`.

🔴 **Sans alignement, aucune clé.** Les pages se groupent en étapes par leurs
`day_intro`, et le n-ième groupe raconte la n-ième étape. Quand les comptes ne
correspondent pas — un composeur qui fusionne deux étapes —, rien n'est gardé
et tout se refait. C'est le seul sens dans lequel se tromper est acceptable :
on paie, on ne mélange pas les récits.

Et il ne bouge pas non plus dans le temps : sur 45 souvenirs de texte en
production, **2 ont été corrigés à la main**, soit 4,4 %. On paie donc 33 fois
pour une réponse qui change une fois sur vingt.

| | Par carnet |
|---|---|
| Aujourd'hui, 109 photos × 33 compositions | **1,69 $** |
| Avec la note gardée, un jugement par photo | **5,1 ¢** |
| Plus les rares rejugements (4,4 % de corrections) | ~6 ¢ |

**C'est un facteur 30, et il fait disparaître la décision** : à 6 ¢ par
carnet, il n'y a plus d'arbitrage à rendre. C'est T322.

La fourchette de 5 à 10 ¢ que T311 annonçait est donc confirmée par la mesure,
et c'est son énoncé du levier qui était le bon.

```sql
-- La part des photos qui tombe dans une journée de six photos ou plus.
SELECT CASE WHEN photos >= 6 THEN 'six et plus' ELSE 'moins de six' END AS journee,
       count(*) AS journees,
       sum(photos) AS photos
FROM (
  SELECT e."memoId",
         date(coalesce(s."livedFromDay", e."capturedAt")) AS jour,
         count(*) AS photos
    FROM entries e
    LEFT JOIN memo_steps s ON s.id = e."stepId"
   WHERE e.kind = 'photo'
   GROUP BY 1, 2
) parJour
GROUP BY 1;
```

⚠️ **Deux réserves.** La simulation passe par le **repli déterministe** ; en
production c'est un modèle qui choisit les gabarits, et ses choix décalent le
seuil sans le déplacer de beaucoup, les gabarits étant les mêmes. Et le carnet
de référence s'appelle « 100 jours de miel » pour 109 photos : s'il les porte
à raison d'une par jour, la pertinence ne lui coûte **rien** depuis le 23/11 —
mais si elles sont groupées sur quelques journées, elle lui coûte le plein
tarif. La requête ci-dessus le dit en une fois.

**Et un levier, si la réponse est « six et plus ».** La note se refait à
chaque composition parce qu'elle dépend du couple photo-texte. Mais entre deux
compositions d'un même carnet, ce qui change est le plus souvent la **mise en
page**, pas le récit : le texte d'une journée est le même, redécoupé
autrement. Une note gardée contre le texte des **souvenirs** de la journée, et
non contre celui de la page composée, se paierait une fois ou deux au lieu de
trente-et-une — soit 5 à 10 ¢ au lieu de 1,59 $, sans rien perdre du jugement.

## 3. Ce qui tranche vraiment

Cinq critères, dans l'ordre où je les ferais peser.

### a. La qualité de la transcription en français — **le seul vrai risque**

C'est le **premier maillon** : une transcription qui rate un prénom ou un nom
de lieu fait un souvenir faux, que la rédaction propagera fidèlement et que le
carnet imprimera. Aucun autre poste n'a ce pouvoir de nuisance.

Et c'est précisément ce que les fiches produit ne disent pas. Tes vocaux sont
du français parlé, dehors, avec des noms de lieux italiens, des phrases qui
s'arrêtent en route et des « euh ». Un benchmark de laboratoire ne prédit rien
de ça.

**Personne ne peut trancher ce point sur le papier — il faut l'essayer.**

### b. L'hébergement — le seul critère qui soit un argument de vente

MemoBook garde des récits intimes et les imprime. Or :

- L'API Claude **première partie** n'offre que deux géographies, `global` et
  `us`, et le stockage au repos est aux États-Unis. Pas d'option européenne en
  direct — elle passerait par Bedrock ou Vertex en région UE.
- **Mistral** propose une inférence régionale européenne (+10 %).
- Google et OpenAI ont des régions européennes, avec la même mécanique de
  contrats que n'importe quel hyperscaler américain.

Rien d'illégal dans aucun cas. Mais « vos souvenirs ne quittent pas l'Europe »
est une phrase qu'on met sur une page de vente, et aujourd'hui elle est
intenable. Si elle t'intéresse, elle se décide **maintenant** : tu dois
rebrancher la transcription de toute façon, et l'un des candidats est justement
celui qui ouvre cette porte.

### c. Ce que le colocataire saura faire plus tard

Le second fournisseur ne fait pas que transcrire ; il hérite de ce qui vient.

- **La modération** (`agent-moderation.md`, jamais construite) est un dernier
  filtre avant impression : rapide, systématique, sans finesse. **Mistral la
  facture zéro.** C'est un poste entier qui devient gratuit.
- **La photo** (phase 2) est de la vision sur une pellicule entière. C'est là
  que **Google** est le plus fort et le moins cher — et c'est le seul argument
  sérieux en sa faveur.

### d. Le repli de MEMO

Aujourd'hui, quand Claude tombe, c'est le moteur de règles qui répond. Il ne
ment jamais, mais il est rustique : sur la scène 02 du banc, le voyageur dit
« à Trastevere, avec Clara » et il redemande « c'était où, exactement ? ».

Un second modèle ferait un bien meilleur filet — **Claude → le colocataire →
les règles** —, et le point de branchement existe déjà (`fallbackResponder()`).
Les deux candidats savent le faire ; ça ne les départage pas, mais ça ajoute une
raison de ne pas prendre le moins bon.

### e. Le nombre de contrats

Un fournisseur de plus, c'est une facture, un statut de service, une panne et
une clé de plus. Ce critère ne dit pas *lequel* choisir — il dit qu'on n'en
prend **qu'un**, et qu'on lui donne tout ce qu'il sait faire.

## 4. Ce que je recommande, et pourquoi

**Mistral en second fournisseur**, sous condition d'essai.

L'argument n'est pas le prix — on a vu qu'il n'y en a pas. Il tient en trois
points :

1. **Il ferme une question produit que personne d'autre ne ferme.** L'inférence
   européenne est disponible chez lui seul parmi les candidats « par défaut »,
   et elle porte sur le poste le plus sensible : l'audio brut de quelqu'un qui
   raconte sa vie. C'est le seul critère de cette liste qui se transforme en
   phrase sur une page de vente.
2. **Il rend un poste entier gratuit.** La modération n'existe pas encore ;
   avec lui, elle naîtra sans ligne de facture. Sur un produit qui imprime, ce
   filtre finira par être obligatoire.
3. **Il est français, sur une tâche française.** Ce n'est pas un argument
   patriotique : le français parlé, avec ses élisions et ses accents, est le
   cœur de cible d'un modèle de parole entraîné en France. C'est une hypothèse,
   pas une certitude — d'où l'essai du § 7.

**Ce qui plaide contre, honnêtement** : si l'agent Photo devient une pièce
centrale du produit, Google est meilleur et moins cher en vision. Tu te
retrouverais soit avec un troisième fournisseur, soit avec une vision Mistral
moins bonne. C'est le vrai arbitrage, et il dépend d'une chose que tu sais mieux
que moi : est-ce que MemoBook devient un produit de **photos** ou reste un
produit de **récit** ?

Tant que c'est du récit, Mistral. Si la photo passe devant, Google.

### Et les autres postes : Opus 5.6 partout (31/12/2026)

**Paul a tranché : Opus 5.6 pour tout ce que Claude fait** — rédaction, chat,
atelier. Chaque poste garde son propre réglage (`ANTHROPIC_REDACTION_MODEL`,
`ANTHROPIC_CONVERSATION_MODEL`) : revenir en arrière ou suivre le modèle suivant
ne demande pas de toucher au code. **Jamais tout seul, en revanche** : un nouveau
modèle peut changer le ton d'un récit ou refuser notre format, il passe d'abord
au banc. ⚠️ Opus 5.6 demande qu'Anthropic garde les échanges 30 jours.

L'avis du 23/09/2026, pour mémoire :

- **Rédaction : Claude Opus 5.** C'est le produit. Seule chose à regarder :
  **Opus 5.5**, ‑23 % (6,05 ¢ contre 7,88 ¢ par souvenir), même famille, même
  prompt, aucun portage. À valider sur dix souvenirs réels.
- **Conversation : Claude Sonnet 5.** 43 ¢ par carnet ne se discutent pas, et
  le prompt a été écrit pour lui. Si le volume l'exigeait un jour, on descend à
  **Haiku 4.5** (moitié prix, une ligne dans `.env`) **avant** de penser à
  changer de maison.

## 5. Un piège de configuration, créé par le départ d'OpenAI — corrigé

`env.live` — ce qui décide si le pipeline tourne pour de vrai — se calcule ainsi
(`src/env.ts`) :

```ts
const hasLiveKeys = env.OPENAI_API_KEY !== "" && env.APITEMPLATE_API_KEY !== "";
```

`createResponder` rendait `FakeResponder` dès que `!env.live`. Autrement dit :
**sans clé OpenAI, MEMO parlait en simulé même avec une clé Anthropic valide**,
et rien ne le disait à l'écran — les réponses restaient plausibles, c'est ça le
piège. Le jour où la transcription déménage, plus personne n'a de clé OpenAI :
le piège se serait refermé sur tout le monde en même temps.

Corrigé le **24/09/2026** (`src/services/conversation.ts`) : la conversation
dépend de **sa** clé, pas de celle d'un autre poste.

```ts
if (env.PIPELINE_MODE === "fake") return new FakeResponder();
if (env.ANTHROPIC_API_KEY === "") return env.live ? new HeuristicResponder() : new FakeResponder();
return new AnthropicResponder(…);
```

Seul `PIPELINE_MODE=fake` — « personne n'appelle personne » — coupe encore
Claude ; c'est ce que posent la CI et `test/helpers.ts`, donc le modèle n'entre
toujours pas en CI.

**La rédaction était restée dans le piège** jusqu'au 03/10/2026 :
`createRedactor` rendait encore `FakeRedactor` dès que `!env.live`. En
production rien ne se voyait — le `worker` a ses deux clés —, mais le jour où
la transcription quitte OpenAI, chaque souvenir serait sorti du faux
rédacteur. Elle suit désormais la même règle que la conversation
(`src/services/redaction.ts`, testée dans `redaction.test.ts`).

## 6. Ce qu'un fournisseur doit savoir faire pour entrer ici

À vérifier **avant** d'écrire la classe :

| Besoin | Où | Pourquoi ça bloque si ça manque |
|---|---|---|
| Sortie **JSON contrainte par schéma** | rédaction, conversation, structuration | Sans elle, on reparse du texte libre et on réintroduit les pannes qu'on a supprimées |
| Un schéma que l'API **accepte vraiment** | les trois appels de MEMO | Du 03/10 au 21/10/2026, une union de types à côté d'un `enum` a fait refuser chaque tour ; le repli silencieux a répondu à la place du modèle pendant dix-huit jours, et aucun test ne l'a vu — voir [`conversation.md`](conversation.md) § 13 |
| **Cache de prompt système** | rédaction (~9 600 jetons depuis le 02/10/2026, 12 530 avant), conversation (3 900) | Sans lui, les prix du § 2 sont faux : le système se repaie à chaque appel |
| Un **refus** distinguable d'une réponse | les deux | Sans lui, un refus se lit comme une réponse vide et l'écran ment |
| Un **effort de réflexion réglable** | bas pour MEMO, haut pour la rédaction | C'est ce qui sépare « MEMO répond en 2 s » de « MEMO réfléchit dix secondes » |

Les points de branchement sont identiques partout : une interface, une classe,
une fabrique — `Transcriber`/`createTranscriber`, `Redactor`/`createRedactor`,
`MemoResponder`/`createResponder`. Ni les routes, ni les jobs, ni l'app ne
bougent.

## 7. Comment trancher pour de bon

Le seul point qui reste ouvert est le seul qui compte : **Voxtral tient-il sur
tes vocaux ?**

1. Prendre **cinq vocaux de testeurs**, les plus ingrats : dehors, à plusieurs,
   avec des noms propres.
2. Les passer dans Voxtral Mini Transcribe 2 **et** Gemini 3.5 Transcribe.
3. Lire les deux transcriptions côte à côte, et compter ce qui compte : les
   prénoms, les noms de lieux, les chiffres. Le reste, la rédaction le rattrape.
4. Si Voxtral tient → Mistral en second, et la question européenne se pose
   sérieusement. S'il déçoit → Google, et on oublie l'argument UE.

Pour MEMO, le banc existe déjà et ne dépend d'aucun de ces choix :

```bash
cd backend && npm run conversation:eval                  # le modèle en place
cd backend && npm run conversation:eval -- --heuristic   # l'étalon sans modèle
```

Pour la rédaction aussi, depuis le 02/10/2026 — c'est lui qui dira si Opus 5.5
tient la plume aussi bien qu'Opus 5 :

```bash
cd backend && npm run redaction:eval -- --label opus-5
cd backend && npm run redaction:eval -- --label opus-5-5 --model claude-opus-5-5
cd backend && npm run redaction:eval -- --compare opus-5 opus-5-5 --judge
```

## 8. Décisions

| Date | Décision | Par |
|---|---|---|
| 23/09/2026 | Plus de compte OpenAI. Deux postes — transcription, structuration — sont sans moteur | Hugo |
| 23/09/2026 | L'API Claude ne prend pas d'audio : un second fournisseur est une **contrainte**, pas une option. On n'en prend qu'un, et il hérite de tout ce qu'il sait faire | reco Claude |
| 23/09/2026 | Le coût modèle est ~3 % du prix d'un carnet, et les trois scénarios tiennent en 4 ¢ : le choix se décide sur la **qualité de transcription** et l'**hébergement**, pas sur le prix | reco Claude |
| 23/09/2026 | **Mistral en second fournisseur** — inférence européenne, modération gratuite, français natif — **sous réserve** de l'essai du § 7 | reco Claude |
| 23/09/2026 | Google passe devant si l'agent Photo devient central : c'est le seul poste où il est franchement meilleur | reco Claude |
| 23/09/2026 | La rédaction reste sur Opus 5 ; regarder Opus 5.5 (‑23 %, aucun portage) | reco Claude |
| 11/11/2026 | Le thème se devine par un appel court et séparé, **une fois par voyage** : effort bas, 400 jetons de sortie, le système en cache. Il suit le modèle de la conversation plutôt que d'en avoir un à lui — un second modèle à surveiller coûterait plus cher que l'appel | Hugo |
| 23/09/2026 | La conversation reste sur Sonnet 5 ; descendre à Haiku 4.5 avant d'envisager un autre fournisseur | reco Claude |
| 24/09/2026 | `env.live` ne décide plus qui parle : MEMO répond dès qu'il a **sa** clé, même sans clé OpenAI. Seul `PIPELINE_MODE=fake` le coupe | fait |
| 23/09/2026 | « Vos souvenirs ne quittent pas l'Europe » : argument commercial à trancher **avant** de rebrancher la transcription | à trancher — Hugo |
| 02/10/2026 | La rédaction a son banc (`npm run redaction:eval`) : Opus 5.5 se juge dessus, sur les neuf vocaux de Grèce. Compter 1 à 2 $ par passage complet — voir [`redaction.md`](redaction.md) § 3 | reco Claude |
| 17/11/2026 | **Le plafond de sortie de la rédaction passe de 16 000 à 64 000 jetons, et l'appel est diffusé.** La réflexion adaptative se compte dans `max_tokens` : sur le carnet de Hugo (89 souvenirs, ~24 000 jetons d'entrée) elle absorbait le budget et le JSON s'arrêtait au milieu — la rédaction perdue, pas tronquée. Le plafond ne coûte rien par lui-même, seuls les jetons produits sont facturés ; au-delà de 16 000 la diffusion est obligatoire, sinon la requête expire. Cause de fond non traitée : le prompt porte les titres et encarts de **tout** le carnet, et grandira | reco Claude |
| 17/11/2026 | **Chaque appel au modèle écrit ce qu'il a consommé** (`services/modelUsage.ts`) : une ligne par appel, posée au pied de l'appel plutôt que remontée par les types, et **avant** les gardes — un appel qui bute au plafond est facturé comme les autres. Elle porte l'entrée, la sortie (réflexion comprise), le cache lu et écrit, et `headroomPercent` : la marge qui restait sous le plafond, avec une alerte sous 20 %. C'est ce rapport qui aurait annoncé la panne ci-dessus au lieu de la subir. Les **prix ne sont pas dans le code** : ils vivent au § 2, et une constante de tarif oubliée mentirait longtemps. Les six appels payés sont couverts — cinq sites de code, le rédacteur en servant deux : récit, relevé, réponse, contexte, journée manquante, thème | reco Claude |
| 20/11/2026 | **L'écrivain peut dire qu'il n'ose pas écrire un nom propre** (`namesToConfirm`), et MEMO en fait une question dans le fil. Aucun appel de plus : un champ dans un schéma qui partait déjà. Il répond à T282 — un prénom imprimé au jugé entrait dans la fiche de cohérence et se répétait sur tout le carnet. Le champ est vide dans presque tous les souvenirs, et il faut que ça le reste : la bulle des doutes a été retirée le 16/11 parce qu'à chaque souvenir elle sonnait comme un refus. **Le banc n'a pas tourné dessus** : la fréquence du doute, et sa justesse, restent à mesurer — 1 à 2 $ le passage | reco Claude |
| 20/11/2026 | **L'écrivain dit maintenant QUAND chaque moment d'un récit découpé a été vécu** (`day`, `partOfDay` dans `REDACTION_SCHEMA`). Aucun appel de plus, aucun modèle de plus : deux champs dans un schéma qui partait déjà. Ils répondent à T279 — les souvenirs gardaient l'ordre du vocal parce qu'on ne demandait à personne quand ils avaient eu lieu. Les deux valent `null` le plus souvent, et le code s'en remet alors à l'ordre du récit, comme avant. **Le banc n'a pas encore tourné dessus** : la fréquence à laquelle l'écrivain ose situer un moment, et sa justesse quand il le fait, restent à mesurer — 1 à 2 $ le passage | reco Claude |
| 28/11/2026 | **La séparation des voix est un critère de choix du transcripteur, pas une dépense à décider** : `gpt-4o-transcribe` ne sait pas la faire à aucun prix, et le moins cher de ceux qui savent coûte **moins** que lui. De −1,5 ¢ à +17 ¢ par carnet. Le vrai travail est après — une voix séparée s'appelle « locuteur 1 », pas « Maÿlis » (T317) | reco Claude |
| 28/11/2026 | **Le « 1,59 $ » de la pertinence est le chiffre d'avant le garde-fou** : il suppose toutes les photos jugées à chaque composition. Avec `etapesQuiDebordent`, c'est une marche — **0 $ en dessous de six photos par journée, plein tarif au-dessus**. Une requête tranche, et un levier (garder la note contre le texte des souvenirs, pas de la page) ramènerait le plein tarif à 5-10 ¢ (T311) | reco Claude |
| 31/12/2026 | **Opus 5.6 partout où Claude travaille** : rédaction (Opus 5), chat (Sonnet 5), atelier. Les plafonds du chat montent, parce que ce modèle réfléchit à chaque appel. Le banc n'a pas encore tourné dessus | Paul |

## Sources

Relevées le 23/09/2026 :

- [Tarifs Claude](https://platform.claude.com/docs/en/about-claude/pricing),
  [résidence des données](https://platform.claude.com/docs/en/manage-claude/data-residency)
  et [capacités des modèles](https://platform.claude.com/docs/en/models/overview)
  (texte et image en entrée, pas d'audio)
- [Tarifs OpenAI](https://developers.openai.com/api/docs/pricing)
- [Tarifs Gemini](https://ai.google.dev/gemini-api/docs/pricing)
- [Tarifs Mistral](https://mistral.ai/pricing/api/)
