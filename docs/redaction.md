# La rédaction — l'écrivain du carnet

> La fiche de l'agent qui fait d'un vocal une page de carnet : ce qu'il fait, où
> le changer, comment on sait qu'il écrit bien, et **le journal de ce qu'on a
> changé et pourquoi**. C'est le pendant de [`conversation.md`](conversation.md)
> pour MEMO.
>
> Les **règles** qu'il suit ne sont pas ici : elles sont dans
> [`agents/agent-transcription.md`](../agents/agent-transcription.md), qui est
> son prompt, chargé tel quel. On n'y écrit jamais d'historique — le modèle le
> relirait à chaque vocal. L'historique vit ici.

## 1. Ce qu'il fait

| Étape | Où | Qui |
|---|---|---|
| Le vocal devient du texte brut | job `transcribe` | `gpt-4o-transcribe`, avec les noms que le carnet connaît déjà (`transcriptionHintFor`) |
| **Le texte brut devient une page** | job `redact` | **Claude Opus 5.6**, piloté par `agents/agent-transcription.md` |
| MEMO propose le texte : « Il te convient ? » | `askValidation` | Le code — et la bulle cite les passages que l'écrivain n'a pas compris |
| Le voyageur corrige au clavier | app iOS | Sa version fait autorité, plus jamais réécrite |

**Ce qu'il reçoit** : la transcription et les précisions du chat, qui raconte
et avec qui, les dates du voyage et de l'étape, la fiche de cohérence du carnet,
les trois dernières étapes écrites, tous les titres et encarts déjà employés.

**Ce qu'il rend** : sa lecture du vocal (`understanding` — le cœur de l'étape,
le ton, ce que veut dire chaque passage oral), le titre, le récit, la météo
— seulement si le vocal la dit clairement, `null` sinon —, l'encart éventuel, la fiche de cohérence mise à jour, le relevé pour les
statistiques, ses doutes, les **noms propres qu'il n'ose pas écrire** (§ 4,
20/11/2026), et les **moments distincts** d'un récit qui en contient plusieurs — chacun citant sa tranche mot pour mot, et disant **quand**
il a été vécu quand le récit le dit (§ 4, 20/11/2026).

## 2. Où changer quoi

| Je veux changer… | Où |
|---|---|
| La façon d'écrire | `agents/agent-transcription.md` — puis rejouer le banc (§ 3) |
| Ce qu'il sait du voyage | `buildRedactionPrompt` dans `backend/src/services/redaction.ts`, et `backend/src/jobs/redact.ts` qui va le chercher |
| Ce qu'il sait du voyage **dans l'atelier** | `consigneRedactionEtape` dans `MemoBook Generator/public/partage.js`, et `redigerEtapes` dans `public/app.js` |
| Ce qu'il rend | `REDACTION_SCHEMA` dans `redaction.ts` |
| Ce qu'il **relève** (fiche de cohérence, statistiques, température, jour vécu) | `RELEVE_KEYS` et `buildRelevePrompt` dans `redaction.ts` — ⚠️ ne rien ajouter à `RECIT_KEYS` sans relire pourquoi le schéma est coupé en deux |
| La bulle qui cite ses doutes | `validationQuestionFor` dans `backend/src/services/conversationCopy.ts` |
| Les noms soufflés au transcripteur | `transcriptionHintFor` dans `backend/src/services/transcription.ts` |
| Le modèle | `ANTHROPIC_REDACTION_MODEL` dans `backend/.env` — voir [`modeles-ia.md`](modeles-ia.md) |
| L'effort de réflexion | `ANTHROPIC_REDACTION_EFFORT` (`low`, `medium`, `high`) — voir § Le temps d'une rédaction |

### Le temps d'une rédaction

« La retranscription des étapes est un peu trop longue » (Hugo, 18/10/2026).
Du vocal envoyé à « Il te convient ? », le chemin a été raccourci à chaque
étape :

| Où | Avant | Depuis le 18/10/2026 |
|---|---|---|
| Trois sauts de file (transcription, rédaction, MEMO) | pris toutes les 2 s | toutes les 0,5 s (`LIVE_JOBS`, `queue.ts`) |
| Lectures avant l'appel au modèle | en série | ensemble (`Promise.all`, `redact.ts`, `transcribe.ts`) |
| L'appel au modèle | effort `high` | effort **`medium`** par défaut |
| « Il te convient ? » | après le recalcul des étapes du voyage | **avant** : le recalcul suit |

L'effort est l'essentiel du temps (la réflexion compte dans la réponse), et
il est **mesuré** depuis le 26/11/2026 — voir le journal. En deux mots :
`medium` reste le bon réglage, `low` va 40 % plus vite et le paie en fidélité
et en voix. ⚠️ **`ANTHROPIC_REDACTION_EFFORT` ne règle que le récit** :
le relevé est câblé à `low` (`RELEVE_EFFORT`), parce qu'il ne fait que relire.

```bash
npm run redaction:eval -- --label effort-medium --effort medium --until 13
npm run redaction:eval -- --label effort-low --effort low --until 13
npm run redaction:eval -- --compare effort-medium effort-low --judge
```

Chaque étape du rapport porte sa durée, et chaque rapport son effort. Changer
de réglage ne demande **aucun déploiement de code** :
`ANTHROPIC_REDACTION_EFFORT` sur Railway suffit. Les journaux de l'API donnent désormais `modelMs` et
`totalMs` à chaque « Souvenir rédigé », et `totalMs` à chaque « Entrée
transcrite ».

**Ce levier est pris** (26/11/2026, T307). Le schéma faisait réécrire **toute**
la fiche de cohérence à chaque étape : à la neuvième étape du banc, 7 233
caractères de fiche pour 1 193 caractères de texte — six fois le livrable —, et
ça grandissait en ligne droite depuis 1 586 à la première. Le modèle ne rend
plus que les **ajouts** (`coherenceAdditions`), et la fiche se recoud côté
serveur (`mergeCoherenceSheet`). Voir le journal du 26/11/2026.

| Où | Avant | Depuis le 26/11/2026 |
|---|---|---|
| La fiche de cohérence rendue | la fiche entière, à chaque étape | ses **ajouts** seulement |
| Ce que ça pèse sur le banc | 36 257 caractères en neuf étapes | **12 574** — et ça ne croît plus |
| Qui garantit qu'on ne perd rien | une consigne dans le schéma | la fusion côté serveur |

Deux champs restent rendus en entier, et c'est voulu : `narration`, fixée pour
tout le carnet (deux mots posés une fois), et `voice`, un portrait de trois à
six lignes qu'on **affine** — le banc le montre, six lignes à la première étape
comme à la neuvième. N'en demander que les ajouts l'aurait fait enfler sans
fin, soit exactement le défaut qu'on corrige.

Les règles des textes du **carnet entier** — quiz, mot fléché, intro, chiffres
du voyage — sont dans `agents/agent-transcription-carnet.md`. **Aucun agent ne
les applique aujourd'hui** : ni la rédaction, ni la mise en page n'écrivent ces
textes.

## 3. Comment on sait qu'il écrit bien — le banc

Le banc rédige un voyage entier de vrais vocaux, étape après étape, avec la
fiche de cohérence qui passe de l'une à l'autre, exactement comme le job
`redact`. Chaque étape porte ses **pièges** : ce qu'un bon écrivain doit
comprendre (`backend/test/fixtures/redaction/`).

```bash
cd backend
npm run redaction:eval -- --label avant                  # avant de toucher aux règles
npm run redaction:eval -- --label apres                  # après
npm run redaction:eval -- --compare avant apres          # côte à côte, gratuit
npm run redaction:eval -- --compare avant apres --judge  # + un relecteur qui note
npm run redaction:eval -- --label essai --until 13       # seulement les trois premières étapes
```

Les rapports vont dans `backend/.redaction-eval/` (hors dépôt).

**Les dates ont leur propre banc** (T337-C), bien moins cher : il ne lance que le
relevé, et compare chaque date à la réponse attendue.

```bash
npm run dates:eval                         # montre les exemples, gratuit
npm run dates:eval -- --payer              # lance le modèle et note
npm run dates:eval -- --payer --only lendemain
```

**Les étapes aussi** (T337-D2) : ce récit ouvre-t-il une étape, ou en complète-t-il
une ? Celui-là lance la rédaction du récit, donc coûte plus cher par exemple.

```bash
npm run etapes:eval                        # montre les 10 exemples, gratuit
npm run etapes:eval -- --payer             # lance le modèle et note
```

**Chaque rapport dit son effort** (26/11/2026). Il notait le modèle et le hash
des règles, pas le réglage qui fait l'essentiel du temps de réponse : comparer
T307 au passage du 23/11 a obligé à **supposer** que celui-là avait tourné au
défaut du script. Un rapport qui ne dit pas son effort ne se compare pas. Les
rapports d'avant cette date l'affichent `?`, et une comparaison met les deux
réglages en tête — comparer deux efforts différents ne dit pas la même chose
que comparer à effort égal.

**Le rapport montre aussi le découpage** (23/11/2026) : en tête, quatre nombres
— moments rendus, souvenirs coupés, moments datés ou situés dans la journée,
noms à faire confirmer —, puis sous chaque étape ses moments avec **la
transcription citée en face**. C'est la seule façon de juger `day`,
`partOfDay` et `namesToConfirm` : un test prouve qu'on sait les lire, jamais
que le modèle ait raison de les écrire.

**Et il compte les mots mal entendus** (02/12/2026, T266). La **fidélité** est
la note qui n'a pas bougé depuis octobre — 3,6, contre 4,1 à la voix et au
français — et elle ne se comptait pas : elle se relisait. Or **onze des
quarante-sept points de vigilance du banc sont la même tâche** : un mot que la
machine a massacré, et que l'écrivain doit rétablir. « je tarbé » pour
*chtarbés*, « Cora » pour *Chora*, « jeans toniques » pour *gin tonics*,
« Famine » pour *Fanny*. C'est la plus grosse famille de pièges, elle tombe en
plein dans la fidélité, et elle se compte **sans juge**. Les deux seuls progrès
de ce ticket sont venus de là : le tiret cadratin et le prénom figé ont été
réglés le jour où on a su les compter.

⚠️ **Une seule des quatre sorties est une faute**, et c'est le piège du
compteur. La consigne (§ 1.2) laisse trois bonnes réponses : rétablir, citer le
passage dans `doubts`, ou tenir la forme fautive hors du carnet. Seul
« imprimé tel quel » met dans le livre un mot que le voyageur n'a pas dit. Un
compteur qui aurait exigé *chtarbés* aurait noté « raté » un écrivain
irréprochable, puis envoyé corriger une consigne qui va bien.

**Et les tournures orales**, depuis le 02/12 au soir : de l'argot que la machine
a parfaitement entendu, et qu'il fallait **écrire** plutôt que rétablir. Même
verdict, autre cause. C'est la famille qui a attrapé « de l'alcool à la gratte »
imprimé tel quel.

L'inverse se compte aussi : « Toto Scooter », « le Prime » sont des noms
propres **réellement entendus**, et « un nom propre nouveau n'est pas un
doute ». Les mettre en doute ferait demander au voyageur un mot qu'il a dit
clairement.

🔴 **Et la forme attendue est parfois vide, exprès.** « Fabien » doit devenir
*Fanny* — mais Fanny est nommée ailleurs dans la même étape, donc sa présence
ne prouve rien. Pour ces mots-là, la seule chose qu'on puisse dire est que la
forme fautive n'a pas atteint le carnet, et c'est exactement la question de la
fidélité. Deux tests tiennent les données : chaque forme fautive doit être dans
le vocal de son étape, et aucune forme attendue ne doit déjà y être — elle se
compterait « rétabli » sans que l'écrivain ait rien fait. Voir
`backend/scripts/redactionMotsMalEntendus.ts`.

**Ce que ça coûte** (02/10/2026, Opus 5) : environ **1 à 2 $** pour un passage
complet des neuf vocaux, autant pour le relecteur. Pour régler un détail,
`--until` sur trois étapes suffit ; le relecteur se garde pour la fin.

**Les exemples du prompt ne reprennent jamais une phrase du banc** : un exemple
copié du banc apprendrait la réponse au lieu de la règle, et le banc ne
mesurerait plus rien. On illustre avec des voyages inventés (Lisbonne, l'Algarve,
Clara, Tom).

## 4. Journal

### 02/12/2026 — La fidélité se compte enfin (T266)

La fidélité est la seule note du banc qui n'a pas bougé depuis octobre : 3,6,
quand la voix et le français sont passés à 4,1. Les deux causes trouvées
jusqu'ici l'ont été de la même façon — une **règle de la consigne qui demandait
le défaut** : le tiret cadratin (18/11), puis le prénom figé dès le premier
vocal (23/11). Les deux ont été réglées le jour où on a su les **compter**.

**L'audit du 02/12 n'a pas trouvé de troisième règle fautive**, et c'est à dire
aussi. La section « Fidélité — ne rien inventer » est explicite et bien
illustrée ; § 1.2, sur les erreurs de transcription, l'est aussi. Une piste a
été ouverte puis refermée : la cohérence (principe 2) passe devant la voix du
voyageur (principe 3), et c'est cette hiérarchie qui avait figé le prénom —
`lexicon` et « Personne » la portent encore comme des absolus (« se fige à la
première étape et ne varie plus »). Un voyageur qui dit « je » seul et « on »
accompagné serait aplati sur une seule forme, ce qui invente une présence. ⚠️
**Mais le banc ne peut pas le mesurer** : son voyageur dit « on » partout (0 à 1
« je » par vocal, 8 à 26 « on »). Changer une consigne sans pouvoir la mesurer
est exactement ce que T291 a fait et retiré. La piste est notée, pas suivie.

**Ce qui a été fait à la place : rendre la fidélité comptable.** Onze des
quarante-sept points de vigilance du banc sont des mots mal entendus à
rétablir, et rien ne les comptait. Le rapport les montre maintenant en tête,
avec les trois noms propres qui doivent traverser intacts — voir § 3. Le
prochain passage dira enfin **où** la fidélité se perd, au lieu de dire
seulement qu'elle se perd.

⚠️ **Rien n'a tourné** : ce conteneur n'a pas de clé d'API, et un passage coûte
1 à 2 $. Les compteurs sont tenus par treize cas, dont deux qui vérifient les
données du banc elles-mêmes.

### 03/12/2026 — Les ordres qui battent les tests (T266)

**Trois défauts sur trois avaient la même forme**, et ça fait une hypothèse :
une règle énoncée comme un **ordre** — impératif, chiffré, absolu — écrase une
règle énoncée comme un **test**. Le tiret cadratin venait d'une règle de
typographie, le prénom figé d'une règle de cohérence, l'argot d'une règle sur
la voix. À chaque fois, la clarté ou la fidélité perdait sans que personne
l'ait décidé.

**L'audit a relu les 830 lignes en cherchant ce motif.** Trois candidats, dont
deux se démontrent sans banc parce que la consigne se contredit elle-même.

🔴 **1. L'exemple du § 5 jetait deux lieux.** « On a vu le marché, puis la
cathédrale, puis le musée, puis le port » devenait « on a traversé la ville du
marché jusqu'au port » — la cathédrale et le musée disparaissaient. La règle est
bonne (une liste n'est pas un récit), son illustration faisait exactement ce que
le § 2 interdit. **Corrigé** : l'exemple ramasse le rythme sans rien perdre, et
une ligne dit que si tout ne tient pas, c'est la taille de l'étape qui monte,
pas le récit qui maigrit.

⚠️ **2. « Un mot plein ne se répète ni dans un paragraphe, ni d'un paragraphe
au suivant »** est un absolu de **fluidité**, le quatrième principe. Il était
déjà tempéré pour les noms fixés dans la fiche — « la cohérence prime » —, mais
pas pour les **mots signature du voyageur**, que le § 4 demande justement de
garder. Chercher un synonyme pour « dingue », c'est échanger sa voix contre la
nôtre. **Corrigé** de la même façon, en citant l'ordre des principes.

⚠️ **3. « Personne … se fige à la première étape et ne varie plus »** reste
**non corrigé**, et c'est délibéré. Un voyageur qui dit « je » seul et « on »
accompagné serait aplati sur une forme, ce qui invente une présence. Mais le
banc ne peut pas le mesurer : son voyageur dit « on » partout (0 à 1 « je » par
vocal contre 8 à 26 « on »). On ne change pas une consigne qu'on ne peut pas
mesurer — c'est ce que T291 a fait, et retiré.

**Ce que l'audit n'a pas trouvé** : d'autres ordres de cette forme. Le § 8.4
(« chaque phrase porte un sujet et un verbe ») réconcilie déjà son exception
avec le § 4 ; le § 9 (les tailles) dit explicitement « la règle du § 2 tient :
on ne gonfle pas » ; les béquilles disent quoi faire du surplus. Le § 5 était le
maillon faible, et c'est logique : **c'est le principe le moins prioritaire,
énoncé dans les termes les plus absolus.**

⚠️ **Rien n'est mesuré** : ces deux corrections rendent la consigne cohérente
avec elle-même, elles ne prouvent pas un effet. Au prochain passage de banc,
avec l'argot.

### 02/12/2026 (soir) — L'argot que le § 4 demandait de garder (T266)

**Le compteur a servi au premier passage.** Hugo a lancé le banc et le carnet a
imprimé, à la dernière étape : « pour profiter une dernière fois des feuilles de
vigne et de **l'alcool à la gratte** ». Un lecteur qui n'a pas entendu le vocal
ne comprend pas la phrase.

⚠️ **Et ce n'est pas une erreur de transcription.** La machine a parfaitement
entendu : c'est de l'argot, et il fallait l'**écrire**, pas le rétablir. La règle
qui aurait dû l'attraper n'est donc pas le § 1.2 mais le § 1.1, « un lecteur qui
n'a jamais entendu le vocal comprend chaque phrase à la première lecture ».

🔴 **La cause est la même forme que les deux gains précédents : une instruction
d'ailleurs qui écrase la clarté.** Le § 4 demandait de garder « ses mots
signature… **au moins trois par étape** » — un ordre, avec un compte. Le test du
§ 1.1 est un test, pas un ordre, donc il perdait. Et les quatre exemples du § 4
sont tous transparents (« dingue », « à fond », « nickel », « sortir le grand
jeu ») : aucun ne ressemble à une tournure qui **bloque** la lecture.

**Ce qui a changé** : « qui portent un sens » est maintenant qualifié — pour un
lecteur qui n'a jamais entendu le vocal —, le test du § 1.1 passe explicitement
devant le compte de trois, et une ligne dit qu'on ne compense pas le compte en
imprimant une tournure opaque. Deux exemples de plus au tableau du § 1.1, et
aucun ne vient du banc : « le vin était à l'œil », « on a mangé pour que dalle ».

**Et c'est mesuré**, par une troisième famille de compteurs : les **tournures
orales**. Même verdict que les mots mal entendus, cause différente — la machine
n'a pas erré, le récit parlé n'est pas passé à l'écrit. Deux entrées au banc :
« à la gratte » et « éclaté la gueule », celle-ci sans forme attendue — il y a
vingt bonnes façons d'adoucir un registre, une seule mauvaise.

⚠️ **Le passage n'a pas été rejoué** : il faut un nouveau banc pour dire si la
consigne corrigée tient. Seize cas tiennent les compteurs et les données.

### 28/11/2026 — Choisir sa manière d'être rédigé (T292)

Hugo : « Choisir sa manière d'être rédigé, dans la personnalisation du
carnet : plusieurs façons proposées, plus ses propres indications. Changer de
méthode annonce que tout va être repris, et c'est réservé aux abonnés
illimités — sauf carnet d'une seule étape. »

**Trois manières, plus un champ libre** (Hugo, 28/11/2026, sur trois jeux
proposés) :

| Clé | Nom affiché | Ce qu'elle change |
|---|---|---|
| `spoken` *(défaut)* | Comme je parle | **Rien** — c'est la rédaction telle qu'elle est |
| `literary` | Récit littéraire | Phrases plus amples, l'oral s'efface davantage |
| `factual` | Journal factuel | Court, chronologique, sans effets |

Les fiches sont dans `agents/redaction-manieres/`, une par manière, lues et non
recopiées — comme `agent-transcription.md`. Ce qui part au modèle est la
section `## Consigne` de la fiche, et elle seule : le reste est de la
documentation pour nous.

**Le contrat, et c'est la seule chose à retenir : une manière ne relâche aucune
règle.** Elle règle le registre — longueur des phrases, ce qui survit de
l'oral, place des images. Elle ne touche ni la fidélité, ni la frontière
récit / encart, ni la fiche de cohérence, ni le schéma de sortie, ni ce que le
voyageur a corrigé à la main. Une manière qui aurait besoin d'assouplir l'une
de ces lignes n'est pas une manière : c'est une autre rédaction, et ça se
décide dans `agent-transcription.md`, le banc à la main.

⚠️ **`spoken` n'injecte rien dans le prompt**, et c'est le cœur du dispositif.
Un carnet qui n'a jamais touché au réglage doit être rédigé **exactement**
comme avant T292, à l'octet près — si cette manière écrivait sa propre
consigne, même fidèle, il faudrait rejouer le banc pour prouver qu'elle ne
change rien, alors qu'il suffit de ne rien écrire pour en être sûr. C'est aussi
ce qui garde la ligne de base du banc intacte : le passage `avant` d'une
comparaison **est** cette manière. Seules `literary` et `factual` demandent un
passage.

**Les indications du voyageur sont secondes, et le prompt dit leur rang.** Le
champ libre (`Memo.redactionNotes`, 600 caractères) part sous « Ce que le
voyageur demande en plus », suivi d'une phrase qui dit qu'une indication
contredisant une règle **ne s'applique pas**. Sans elle, « invente ce qui
manque » aurait été un contournement des règles par le champ libre — et c'est
exactement la faute que T291 venait de mesurer.

**Changer de manière reprend tout le carnet**, par `jobs/rewriteTrip.ts`, qui
existait déjà pour les changements de cible de pages : une étape à la fois,
dans l'ordre du récit, et les souvenirs corrigés à la main ne sont pas
touchés. La reprise part **au changement**, sans drapeau à un coup, parce que
l'app a prévenu avant — c'est là que le consentement est donné. Une manière
réécrite à l'identique ne reprend rien.

⚠️ **La manière n'entre pas dans l'empreinte du carnet** (`bookFingerprint.ts`),
et c'est un choix : elle change le livre, mais elle le change *en réécrivant
les souvenirs*, dont la dernière modification est déjà dans l'empreinte. L'y
mettre aussi la ferait bouger à la seconde où le réglage est enregistré,
pendant que la reprise tourne encore — la composition partirait sur un carnet à
moitié repris.

**Le réglage est réservé aux abonnés illimités, sauf carnet d'une seule
étape** (`services/redactionMannerAccess.ts`, une fonction pure). La raison est
le coût : un appel au modèle par étape déjà écrite. Sur un carnet d'une étape —
ou vide — la reprise ne coûte qu'un appel, et un paywall y serait posé sur
rien. Le refus est un **402** et non un 403 : ce n'est pas un droit qui manque,
c'est un abonnement, et l'app ouvre le paywall sur ce code. ⚠️ **L'app ne
refait pas le calcul** : la route sert `redaction.isAvailable` et sa raison, et
l'app les lit — deux règles à tenir d'accord auraient fini par divergir.

#### Le banc des deux manières (28/11/2026)

Hugo : « Oui, lance le banc. » Deux passages payants, `literary` et `factual`,
sur les neuf vocaux de Maxime. `spoken` n'en demande aucun : l'essai à blanc du
prompt montre qu'il rend un texte **identique à l'octet** au témoin, donc le
passage `avant-t291` de la veille *est* ce passage-là — mêmes règles
`2a7f8ef02c`, même modèle, même effort `high`. Une passe économisée, et ce
n'est pas une économie de confort : c'est la raison pour laquelle le défaut
n'injecte rien.

⚠️ **Et le témoin, relu deux fois sur les mêmes textes, a donné le bruit du
relecteur — gratuitement.** C'est la mesure qui manquait à tous les bancs
précédents :

| Critère | témoin, 1<sup>re</sup> lecture | témoin, 2<sup>e</sup> lecture |
|---|---|---|
| intention | 4,2 | 4,1 |
| fluidité | 4,0 | 4,1 |
| fidélité | 3,6 | 3,6 |
| voix | 3,7 | 3,6 |
| français | 4,4 | 4,3 |

Soit **±0,1 sur quatre critères sur cinq**, et ±5 sur le nombre de défauts
cités (59 puis 54 pour les mêmes neuf textes). **Un écart de moins de 0,2 ne
veut rien dire**, et il faut le dire avant de lire les tableaux qui suivent.
Cela vaut aussi pour la veille : le −0,3 de T291 ne dépassait ce bruit que
d'un cheveu. Son refus ne tenait pas aux notes — il tenait au fait que le
corpus n'exerçait pas la règle, et ça, ça reste vrai.

**Récit littéraire** — notes, puis ce qu'elles cachent :

| Critère | témoin | `literary` |
|---|---|---|
| intention | 4,2 | 4,2 |
| fluidité | 4,0 | 3,9 |
| fidélité | 3,6 | 3,8 |
| voix | 3,7 | **3,9** |
| français | 4,4 | **4,0** |

Défauts cités : 59 contre 56 — égal, au bruit près. Pièges ratés : 6 contre 6.

Tout est dans le bruit sauf le **français, −0,4**. Et l'égalité des pièges est
trompeuse : ce ne sont **pas les mêmes six**. La manière *répare* trois pièges
que le témoin rate — l'autocorrection à voix haute de l'étape 12, le mot
« chtarbés », et surtout **le cœur de l'étape 13**, cuisiner avec la famille
grecque, que le témoin laisse disparaître. Elle en casse deux :

- **« C'est the place to be, the journée, the soirée, on dirait même »**,
  recopié tel quel. Le corpus dit « son enthousiasme, à rendre en français ».
  Le témoin y arrivait. La manière qui promet que « l'oral s'efface davantage »
  a fait exactement l'inverse à l'endroit où on la jugeait là-dessus ;
- **« ce brave Kane »**, une affection ajoutée à un nom. C'est la famille de
  dérive que T291 avait fait apparaître — pas la phrase, la famille. J'ai écrit
  trop vite, en première lecture, que les dérives étaient absentes : les deux
  phrases de T291 le sont, le genre de faute ne l'est pas, il s'est déplacé.

Les deux sont nommés dans la fiche. **Le français reste à surveiller** : les
tournures lourdes que le relecteur cite (« avec tant de vagues que la traversée
en est devenue laborieuse », « où l'on s'est installés ») sont le coût d'une
phrase ample, et −0,4 est au-dessus du bruit.

**Journal factuel** :

| Critère | témoin | `factual` |
|---|---|---|
| intention | 4,1 | 3,9 |
| fluidité | 4,1 | **3,0** |
| fidélité | 3,6 | 3,8 |
| voix | 3,6 | 3,4 |
| français | 4,3 | 4,2 |

Défauts cités : 54 contre 64. Pièges ratés : 6 contre **5**.

**−1,1 de fluidité, dix fois le bruit**, et le relecteur nomme la même cause
dans sept étapes sur neuf : « staccato mécanique », « effet de liste »,
« inventaire de corvées ». La faute est dans ma consigne, pas dans le modèle :
« Phrases courtes, une idée par phrase. Sujet, verbe, complément » donne
« On a pris des mezedes. C'était très bon. » — un fait, puis son appréciation,
en deux phrases de quatre mots. Répété six fois, un paragraphe devient une
liste de courses. Deuxième effet, plus grave : la liaison qui porte une blague
saute. « On a cru mourir mais c'était sans problème » devient « On a cru
mourir. Tout s'est très bien passé. », et l'exagération comique se lit au
premier degré.

**À noter pour la mise en page : « journal factuel » n'est pas une page plus
courte.** 899 caractères de moyenne contre 854 au témoin, un paragraphe de plus,
zéro étape hors barème. Les phrases raccourcissent, la page non.

**Décidé.** Les deux fiches sont corrigées — l'élan parlé qui se transpose et
la familiarité ajoutée pour `literary` ; le fait et son appréciation dans la
même phrase, les longueurs qui varient et le « mais » qui porte la blague pour
`factual`. ⚠️ **Ces corrections ne sont pas mesurées**, et celle de `factual`
est une réécriture de son rythme, pas un ajout : offrir cette manière sans un
second passage, c'est proposer au voyageur une page dont on sait qu'elle se
lisait comme un inventaire. Un passage coûte 1 à 2 $.

**Second passage reporté** — Hugo, 28/11/2026 : « Plus tard ». T292 est donc
parti avec une consigne `factual` réécrite et non mesurée, et c'était un
choix, pas un oubli. ✅ **Levé le 29/11** : le passage a eu lieu, et il est
lu juste en dessous. Les commandes, pour mémoire :

```bash
cd backend && npm run redaction:eval -- --manner factual --label t292-factuel-relu
```

puis `npm run redaction:eval -- --compare avant-t291 t292-factuel-relu --judge`.

**Second passage fait le 29/11/2026, sur l'ancien Mac avant sa mise au
rebut.** La correction tient, et la réserve est levée.

| Critère | témoin | `factual` corrigé | `factual` d'avant |
|---|---|---|---|
| intention | 4,0 | **4,1** | 3,9 |
| fluidité | 4,0 | **3,9** | 3,0 |
| fidélité | 3,6 | **3,7** | 3,8 |
| voix | 3,7 | **3,9** | 3,4 |
| français | 4,4 | **4,2** | 4,2 |

Pièges ratés : témoin 6, `factual` **4** — contre 5 au premier passage.

**La fluidité passe de −1,1 à −0,1 de son témoin**, c'est-à-dire du dixuple du
bruit à l'intérieur du bruit. C'est la correction qui agit et non la chance :
le témoin est **le même à un dixième près d'un passage à l'autre** (4,1 / 4,1 /
3,6 / 3,6 / 4,3 puis 4,0 / 4,0 / 3,6 / 3,7 / 4,4), ce qui mesure le bruit une
seconde fois et autorise à lire les écarts.

**Les trois corrections se vérifient une par une**, à l'endroit même où le
défaut avait été relevé :

- **le fait et son appréciation dans la même phrase.** L'exemple cité comme
  cause de l'effet d'inventaire était « On a pris des mezedes. C'était très
  bon. » Le texte écrit maintenant « **On a pris des mezédés, très bons.** »,
  et de même « un brunch excellent », « deux villages grecs très sympas » ;
- **le « mais » qui porte la blague.** « **On a cru mourir, mais c'était sans
  problème** » est intact. Mieux : c'est le **témoin** qui le casse cette
  fois, avec « et tout s'est finalement passé sans problème », et le relecteur
  le lui reproche ;
- **varier les longueurs.** À moitié. Le découpage haché n'est plus relevé que
  dans **quatre étapes sur neuf** (11, 13, 15, 17) au lieu de sept, et trois
  autres gardent un enchaînement jugé « mécanique ». C'est la correction la
  moins franche des trois.

**Ce qui reste, et qu'il faut connaître.** Un vrai contresens à l'étape 17 :
« ça a fini vers 18 h » devient « **Ça commençait vers six heures** », ce qui
inverse le sens et laisse en plus l'heure ambiguë. Et le franglais « the place
to be » est recopié tel quel au lieu d'être rendu en français, exactement
comme `literary` l'avait fait au premier passage — ce n'est donc pas un défaut
de cette manière-ci, c'est une faiblesse du corpus sur ce piège. Une tournure
proscrite passe aussi, « on est allés manger » à l'étape 15.

⚠️ Un des quatre pièges ratés est **douteux** : le relecteur reproche aux deux
versions d'avoir inventé « la table qu'on avait réservée la veille » à l'étape
13, alors que l'étape 12 dit bien « on a pris une table pour le lendemain ».
Le reproche frappe les deux textes de la même façon et ne change donc pas la
comparaison, mais il ne faut pas le porter au débit de la manière.

**Et la page ne raccourcit toujours pas** : 885 caractères de moyenne contre
854 au témoin, le même ordre qu'au premier passage (899). Les phrases
raccourcissent, la page non — à garder en tête pour la mise en page.

**Décidé.** `factual` est au niveau de son témoin ou au-dessus sur trois
critères (intention, fidélité, voix), en dessous de 0,1 et 0,2 sur les deux
autres, et rate **moins** de pièges que lui. La réserve écrite le 28/11 est
levée : la manière peut aller devant les bêta-testeurs.


### 28/11/2026 — Combler un oubli : mesuré, puis retiré (T291)

Hugo : « La rédaction comble les oublis sans demander : un nom de lieu,
d'hôtel, un mot de vocabulaire que le voyageur cherche et n'a pas dit. Le récit
en sort plus complet et plus naturel. ⚠️ À border — c'est la frontière avec
l'invention. »

**La règle a été écrite, mesurée, et retirée.** Elle n'est pas dans le prompt :
`agents/agent-transcription.md` est resté tel qu'il était. Ce qui suit est la
trace de la tentative, pour qu'on ne la refasse pas à l'aveugle.

**La frontière qu'on avait retenue** : ce que *ce carnet-ci* sait déjà. Le
prompt autorise trois sources (le récit, les métadonnées vérifiables, la
culture générale — celle-ci à l'encart seulement) ; la règle en ajoutait une
quatrième, la fiche de cohérence, le contexte du voyage et les trois dernières
étapes, qui sont **déjà** dans la requête de rédaction. Elle autorisait dans le
récit deux gestes et deux seulement : **nommer ce que le voyageur cherche**
quand le carnet porte déjà le nom (« le petit resto d'hier soir » → son nom
s'il est dans `places`), et **dire le mot qu'il décrit sans le trouver** quand
sa description ne laisse aucun doute (« le truc en verre au-dessus de la
gare » → « la verrière »). Avec quatre interdits explicites : pas de nom
plausible, pas de complément depuis la culture générale, pas de nom pour ce
qu'il n'a pas décrit, pas d'arbitrage entre deux candidats de la fiche.

**Ce que le banc a dit** (`avant-t291` → `apres-t291`, claude-opus-5 effort
`high`, règles `2a7f8ef02c` → `a631df7552`, rapport
`.redaction-eval/avant-t291-vs-apres-t291-relu.md`) :

| Critère | avant | après | |
|---|---|---|---|
| intention | 4.2 | 4.1 | −0,1 |
| fluidite | 4.2 | 3.9 | **−0,3** |
| fidelite | 3.4 | 3.7 | +0,3 |
| voix | 3.7 | 4.0 | +0,3 |
| francais | 4.3 | 4.0 | **−0,3** |

Pièges ratés : **4 avant, 5 après**.

**Aucun nom inventé** côté « après » — le garde-fou tenait. Mais deux dérives
nouvelles, de la même famille : « On s'est consolés avec le coucher de soleil »
(un lien de consolation que le voyageur ne fait pas, il juxtapose) et
« L'objectif du jour, c'était un pantalon en lin pour Maxime » (un détail promu
en intention de la journée). C'est le défaut propre à une règle qui autorise à
relier : elle fait relier un cran trop loin.

**Et surtout, le gain visé n'a jamais été mis à l'épreuve.** Le corpus des neuf
vocaux (`test/fixtures/redaction/grece-maxime.json`) ne contient **aucun cas**
où le voyageur cherche un nom : zéro « je sais plus », « j'ai oublié », « le
truc », « comment ça s'appelle ». La seule occurrence de « s'appelle » est un
nom que Maxime **donne** (« la plage qui s'appelle la plage Hawaii »). Les
écarts mesurés ne sont donc que les effets de bord de la règle, pas son effet.

**Pour rouvrir le ticket, il faut de la matière** : deux ou trois vocaux réels
où quelqu'un cherche un nom, dans un **jeu séparé**. Pas un dixième vocal
inventé dans le corpus des neuf — il perdrait sa valeur de ligne de base de
non-régression. Avec ce jeu, la règle se mesure là où elle agit, et les neuf
continuent de dire ce qu'elle casse ailleurs.

### 31/12/2026 — Compléter la bonne étape, même ancienne (T337-D2)

Un récit ne pouvait rejoindre que celui envoyé **juste avant**
(`continuesPreviousStep`). « J'ai oublié de dire qu'à Kyoto… », dit trois étapes
plus tard, ouvrait une étape de plus.

- L'écrivain reçoit **toutes les étapes en une ligne** (numéro, lieu, jour, titre),
  et rend `completesStep` : le numéro de celle que le récit complète, ou 0. Il faut
  un signe dans les mots du voyageur ; le même lieu ou le même jour ne suffit pas.
- ⚠️ `completesStep` **remplace** `continuesPrevious` dans le bloc du récit, celui
  qui a déjà dépassé la grammaire d'Anthropic : un entier à la place d'un booléen,
  sans « ou null », pour ne rien alourdir.
- Le serveur vérifie (`completedStepOf`) : numéro inconnu, ou jours connus qui ne se
  touchent pas, et le récit ouvre sa propre étape.
- On retient le **récit** qui porte l'étape (`entries.completesEntryId`), pas son
  numéro : les étapes se recalculent. « Séparer » et « Déplacer » passent devant.
- Un quiz par étape, toujours : une étape qui en a déjà un n'en reçoit pas un second.

Une colonne de plus en base, vide. Les récits déjà réunis le restent ; les autres ne
sont pas relus.

**Essayé le 31/12/2026 avec le vrai modèle** (`npm run etapes:eval -- --payer`,
Opus 5) : Anthropic accepte le nouveau format, et les **10 exemples sur 10** sont
justes, pour 0,84 $. ⚠️ À l'effort `high`, alors que le serveur tourne par défaut en
`medium` : le banc suit maintenant le réglage du serveur, pas encore relancé avec.

### 30/12/2026 — « Le lendemain » a un point de départ (T337-C)

Le modèle recevait les trois étapes précédentes **sans leur jour** : « le
lendemain » n'avait rien d'où partir, sinon la date d'envoi, qui est la mauvaise.

- Chaque étape précédente dit maintenant son **jour raconté**, ou « inconnu ». Sa
  date d'envoi n'est pas donnée à la place.
- Le relevé reçoit une règle par repère (`DAY_RULES`) : « hier » part de l'envoi,
  « le lendemain » du dernier jour raconté, « mardi » du mardi qui suit ce jour.
  Au moindre doute, toujours pas de date.
- **La date d'envoi se lit dans le fuseau du voyageur.** Elle était en temps
  universel : au petit déjeuner à Tokyo, « hier » tombait un jour trop tôt.
- **Le dernier jour du voyage était refusé** quand ses dates avaient été saisies à
  Paris ou plus à l'est : la fin est un minuit local, donc la veille en temps
  universel. `parseMomentDay` lit `tripDate`, comme le reste.
- Une étape d'une seule journée s'annonçait « à partir du 28 août » : elle dit
  « vendredi 28 août ».
- Le banc de la rédaction posait les dates du voyage **un jour trop tard** (midi
  arrondi au lendemain). Corrigé : un rapport d'avant ne s'y compare pas sur les dates.

**Le banc des dates** (`npm run dates:eval`) : 17 exemples inventés, un par façon de
situer un récit, avec la réponse attendue. Il ne lance que le relevé, jamais la
rédaction du texte, et rien ne part sans `--payer`. ⚠️ **Pas encore lancé** : ce que
le modèle fait de ces règles n'est pas mesuré.

Les récits déjà en base ne sont pas relus.

### 30/12/2026 — Un jour déjà connu ne se perd plus (T337-A)

Deux chemins savent de quel jour un récit parle sans rien déduire : la **journée
manquante** que le voyageur accepte de raconter, et la **part d'un vocal découpé**
qui disait son jour. Ils y rangeaient le souvenir (`capturedAt`) sans écrire
qu'il la **racontait** (`livedFromDay`) : la fiche restait sans date.

- Les deux écrivent maintenant `livedFromDay`. Une part qui ne dit que « le
  soir » suit le jour de la précédente ; une part qui ne dit rien n'en reçoit
  aucun (`momentDays`).
- La rédaction peut **corriger** ce jour, plus l'**effacer** faute de l'avoir
  retrouvé dans le texte. Un jour qu'elle avait elle-même déduit reste
  effaçable : « Ré-analyser » doit pouvoir s'en défaire (`knownDayOf`).
- **« Hier » se comptait depuis le mauvais jour** : le prompt donnait pour date
  d'envoi celle où le souvenir venait d'être rangé. Il reçoit la vraie, et le
  jour connu en toutes lettres. Le prompt d'un vocal ordinaire ne change pas.

Aucune migration, et rien n'est repris dans les carnets existants. Pas mesuré au
banc : ses vocaux ne passent par aucun de ces deux chemins.

### 26/11/2026 (nuit) — Le jour que le récit raconte (T308)

Le carnet datait une étape du moment où on en avait **parlé**. Un vocal du
dimanche qui raconte vendredi affichait dimanche ; une étape racontée en deux
séances affichait une « tranche » de deux jours qui n'était que l'écart entre
les deux enregistrements. Personne n'avait donné ces dates.

**Ce qu'on demande au modèle** : deux champs, `livedFrom` et `livedTo` — le
premier jour que le récit raconte, et le dernier **seulement** si le récit
couvre une période et la borne lui-même. `null` au moindre doute, et c'est le
cas le plus fréquent : un voyageur qui raconte sa journée ne la date pas. Le
prompt lui donne déjà la date d'envoi du vocal et les dates du voyage, de quoi
poser « hier » ou « le premier jour » sans deviner — et la consigne dit
explicitement de ne **pas** déduire le jour vécu de la date d'envoi.

⚠️ **Ils sont dans le relevé, pas dans le récit.** C'est le même arbitrage que
`temperatureC` le 04/11/2026 : le récit est le bloc qui a fait dépasser la
grammaire compilée d'Anthropic, et une rédaction refusée est une panne totale
et muette. On n'ajoute rien à ce bloc pour la commodité. Le relevé, lui, reçoit
**tout** le prompt du récit, transcription comprise : il a de quoi situer
« hier ». Son effort est `low`, ce qui suffit à une arithmétique de calendrier
— et la fenêtre du voyage rattrape le reste.

**Ce qu'on en accepte** (`parseLivedDays`, relu comme le jour d'un moment) :

- un jour hors de la fenêtre du voyage → `null` ; le modèle rend parfois
  l'année en cours là où le voyage est l'an dernier ;
- un début illisible efface la fin : « jusqu'au 30 » tout seul ne situe rien ;
- une fin **le même jour ou avant** le début n'est pas une période → `null`.
  C'est ce qui rend la règle simple partout ailleurs : une fin renseignée veut
  dire une tranche, toujours.

**Ce que ça change dans le carnet.** `entries.livedFromDay` / `livedToDay`
portent ce que le récit a dit ; `refreshTripFacts` remonte le plus ancien et le
plus récent sur `memo_steps.livedFromDay` / `livedToDay`. Un seul récit situé
suffit à dater l'étape ; deux séances qui situent deux journées font une
tranche — « une étape se raconte en plusieurs fois ». Les dates
d'enregistrement restent en base (`memo_steps.startDate`) : elles ordonnent le
carnet et datent le relevé météo, qui a besoin d'un jour même approximatif.

Et **la journée du carnet imprimé suit le jour vécu** (`groupEntriesByDay`) :
deux séances sur la même journée faisaient deux pages, datées des jours où l'on
avait parlé. Le jour vient de l'**étape** et non du souvenir — une photo ne
raconte aucun jour, et prise sur elle-même elle partirait dans une autre
journée que le récit qu'elle illustre. Sans jour vécu, la page garde la date
d'enregistrement : un carnet imprimé sans date sur une page n'a nulle part où
mettre son blanc, là où un écran peut simplement se taire.

**Depuis le 31/12/2026 (T337-D1), c'est récit par récit** (`printedDaysOf`), et
non plus au premier jour de l'étape :

- un récit daté s'imprime à son jour ; un récit sans date reste avec son étape,
  là où l'app la range (`rangedDaysOf`), et dans le fuseau du voyageur ;
- une photo suit le récit qu'elle illustre, sinon celui du jour de sa prise,
  sinon le plus proche ;
- ⚠️ **dans une étape sans date, elle garde le jour de sa prise**, comme avant,
  donc souvent loin de son récit : 116 photos sur 244 en production. Les réunir
  en ferait disparaître, parce qu'une journée ne montre qu'un nombre limité de
  photos (essai : 24 imprimées sur 40 au réglage 50 %) ;
- les notes de pertinence et les cartes de pays s'alignent sur les **journées
  imprimées**, plus sur les étapes : une étape peut en faire deux, et deux étapes
  d'un même jour une seule.

Aucune migration. Un carnet déjà composé change à sa prochaine composition.

⚠️ **`placeLabel` ne nomme plus rien.** L'en-tête d'une journée le prenait
**avant** le lieu de l'étape (T267) : c'est un écho du lieu que le carnet avait
donné à l'app, donc le lieu de l'étape **d'avant** le jour où l'on change de
ville. Il reste un contexte pour la rédaction, et plus un nom — c'est la
plainte de T280, imprimée sur soixante pages. Le champ a quitté
`StructuringEntry`.

⚠️ **Les carnets déjà en base n'ont aucun jour vécu**, et ils n'en auront pas :
la colonne naît nulle partout, et personne ne peut relire à leur place ce que
les récits disaient. Leurs étapes n'affichent donc plus de date tant que leurs
récits ne sont pas repassés par la rédaction (« Ré-analyser », ou la reprise
complète de `rewriteTrip.ts`, qui se paie). C'est assumé, et c'est le même
arbitrage que T280 sur le lieu : les dates qu'ils affichaient étaient celles de
leurs enregistrements, c'est-à-dire fausses dès qu'on avait pris du retard. Le
carnet **imprimé**, lui, garde une date dans tous les cas.

**Pas mesuré au banc** : les neuf vocaux du banc ne sont pas rejoués pour deux
champs que le relevé rend en plus, et le coût d'un passage (1 à 2 $) ne se
justifie pas ici. Ce qui est tenu par des tests, c'est la lecture défensive, le
calcul des dates d'étape, le regroupement des journées et ce que les écrans
reçoivent — pas la justesse du modèle sur « hier », qui se verra sur un vrai
carnet.

### 26/11/2026 (soir) — L'effort de réflexion, enfin mesuré

La question traînait depuis le 18/10/2026 : « l'effort n'a pas été mesuré au
banc, la clé Anthropic locale est vide ». Elle est tranchée. Trois étapes
(11-13, dont la plus coûteuse du banc), Opus 5, règles `2a7f8ef02c` :

| | `medium` | `low` |
|---|---|---|
| Temps | 40 + 28 + 52 = **120 s** | 23 + 21 + 29 = **72 s** (−40 %) |
| Jetons écrits par le récit | 6 895 | **3 599** (−48 %) |
| Jetons écrits par le relevé | 1 880 | 1 871 (inchangé) |
| Longueur des textes | 839 / 686 / 1 177 | 667 / 635 / 1 038 (−13 %) |
| Barème | L · L · XL | L · L · XL |

Le relevé ne bouge pas, et c'est normal : **il est déjà à `low`**
(`RELEVE_EFFORT`). `ANTHROPIC_REDACTION_EFFORT` ne règle que le récit.

**`low` écrit moins bien**, relecteur à l'appui :

| | intention | fluidité | fidélité | voix | français | pièges ratés |
|---|---|---|---|---|---|---|
| `medium` | 4,0 | 4,0 | 3,7 | 4,0 | 4,3 | 2 |
| `low` | **4,3** | 4,0 | **3,3** | **3,7** | **4,0** | **3** |

Il gagne en intention et perd sur les trois critères qui font un carnet qu'on
garde : la fidélité à ce qui a été dit, la voix du voyageur, le français. Les
deux ratent les deux mêmes pièges ; `low` en rate **un de plus**, et c'est un
piège de voix — « on s'est éclaté la gueule » devient « On a filé au Prime »,
et toute l'énergie de la soirée disparaît.

Et un défaut qui n'appartient qu'à `low` : il **découpe l'étape 13 en trois
moments** là où `medium` et les deux passages à `high` n'en proposent aucun, et
où le piège de la scène ne demande aucun découpage. Un découpeur qui coupe sans
raison invente — c'est le risque nommé en § 3.

**Décision : on garde `medium`.** Quarante secondes gagnées sur une étape sont
réelles, mais un carnet s'imprime : une phrase qui s'écarte de ce que le
voyageur a dit y reste pour toujours. `ANTHROPIC_REDACTION_EFFORT=low` sur
Railway suffirait à changer d'avis sans déployer, si le temps devenait le
problème le plus grave.

**Ce que ça dit du temps de la rédaction.** L'essentiel est la réflexion du
récit, et cette réflexion est précisément ce qui rend le texte fidèle et dans
la voix du voyageur. À `medium`, une étape prend 28 à 52 s au banc, contre 48 à
112 s à `high`. **La rédaction est près de son plancher** à qualité constante ;
ce qui reste à gagner est dans l'**attente perçue** — ce que l'app montre
pendant ces quarante secondes —, pas dans le modèle.

⚠️ **Un écart à surveiller, qui n'est pas celui de l'effort** : le piège de
l'étape 12 dit que « Toto Scooter » et « le Prime » sont entendus clairement et
ne doivent **jamais** être mis en doute. `medium` n'en doute que d'un, mais le
passage T307 à `high` doutait des deux — comme `low`. Ce n'est donc pas un
effet de l'effort. Noms mis en doute sur les neuf étapes : 1 avant T307, 3
après. À reprendre quand on retouchera `namesToConfirm`.


### 26/11/2026 — La fiche de cohérence ne se réécrit plus (T307)

Le schéma faisait rendre **toute** la fiche à chaque étape. Le modèle ne rend
plus que ses **ajouts** (`coherenceAdditions`) ; la fiche se recoud côté
serveur (`mergeCoherenceSheet`, `services/redaction.ts`).

**Ce que le modèle écrit de fiche**, par étape du banc des neuf vocaux de
Maxime — c'est ça qui change :

| Étape | 11 | 12 | 13 | 14 | 15 | 16 | 17 | 18 | 19 | Total |
|---|---|---|---|---|---|---|---|---|---|---|
| Avant | 1 586 | 2 145 | 2 598 | 3 185 | 3 852 | 4 410 | 5 231 | 6 017 | 7 233 | 36 257 |
| Après | 1 433 | 983 | 931 | 929 | 918 | 905 | 1 469 | 984 | 1 563 | **10 115** |

**Ce n'est pas le total qui compte, c'est la pente.** Avant, la fiche grandissait
en ligne droite : à la neuvième étape, 7 233 caractères de fiche pour 1 193
caractères de texte — six fois le livrable, et un carnet de vingt étapes aurait
doublé. Après, c'est **plat** : autour de mille caractères, quelle que soit la
longueur du carnet.

**Le temps gagné est modeste, et on sait pourquoi** : 699 s → 637 s sur les neuf
étapes, soit 9 % (`--label apres-t307` contre `apres-prenom`, Opus 5, règles
`2a7f8ef02c`, effort `high` des deux côtés). Les jetons écrits le disent — le
relevé en écrit 500 à 830 par étape, le récit 2 800 à 8 200. **Le relevé ne pèse
que 11 % de ce que le modèle écrit**, et la fiche est l'essentiel du relevé :
en couper 72 % coupe 8 % du total. La mesure et l'explication se recoupent.

Le temps d'une rédaction est donc, pour l'essentiel, **la réflexion du récit**.
`ANTHROPIC_REDACTION_EFFORT` vaut `medium` en production, le banc tourne à
`high` : la part de la fiche y est plus grande en production que ces 9 % ne le
disent. Mesurer `medium` contre `low` serait le prochain pas, et c'est un
arbitrage de qualité, pas d'ingénierie.

**La qualité ne bouge pas**, relecteur à l'appui (`--judge`) :

| | intention | fluidité | fidélité | voix | français |
|---|---|---|---|---|---|
| Avant | 4,3 | 3,9 | 3,8 | 4,1 | 4,2 |
| Après | 4,3 | 3,9 | **3,6** | 4,0 | **4,4** |

Et rien de structurel n'a bougé : 4 moments proposés dont 4 datés des deux
côtés, 2 souvenirs coupés, 9 quiz, longueur moyenne 874 → 875 caractères, zéro
tournure proscrite et zéro texte hors barème. Les noms à faire confirmer passent
de 1 à 3. ⚠️ **Un écart à regarder** : l'étape 12 perd un point de fidélité
(3 → 2), le relecteur lui reprochant un glissement de ton. Les moyennes bougent
de ±0,2 sur cinq points, et le même modèle varie de ±40 % d'un passage à
l'autre sur le simple temps de réponse : on ne peut pas distinguer ça du bruit
à neuf étapes.

**Deux champs restent rendus en entier** — `narration`, fixée pour tout le
carnet, et `voice`, un portrait de trois à six lignes qu'on affine. Voir
`CoherenceAdditions` pour le raisonnement.

**Et la fiche ne peut plus s'amputer.** « Ne retire aucune entrée, ne change
aucune graphie fixée » était une consigne dans un schéma — la seule chose qu'on
pouvait faire quand c'est le modèle qui rend la fiche. C'est désormais la forme
du code : une entrée posée ne disparaît plus, et la narration ne se fixe qu'une
fois.


### 23/11/2026 (nuit) — La règle corrigée, et mesurée

La règle de l'entrée précédente est réécrite. La fiche de cohérence fixe
désormais comment un nom **s'écrit**, jamais sous quelle **forme** il se dit :

> `people` | Une personne = une **orthographe**, fixée à sa première
> apparition — jamais une forme imposée

> ⚠️ Un prénom et son diminutif ne sont pas deux orthographes. « Thomas » et
> « Tom » sont deux **registres** du même nom, et c'est celui qui raconte qui
> choisit le sien, souvenir par souvenir : suis-le.

L'exemple est un prénom **inventé** : citer celui du banc apprendrait la
réponse au lieu de la règle (§ 3).

**Mesuré** (`--label apres-prenom`, Opus 5, règles `2a7f8ef02c`), contre le
passage du matin :

| Étape | Vocal | Avant | Après |
|---|---|---|---|
| 11 | 0 / 1 | 0 / 1 | 0 / 1 |
| 14 | 1 / 0 | 0 / 1 | **1 / 0** |
| 16 | 2 / 0 | 0 / 2 | **2 / 0** |
| 18 | 1 / 0 | 0 / 1 | **1 / 0** |
| 19 | 1 / 1 | 0 / 2 | **1 / 1** |
| **Total** « Maxime » / « Max » | **5 / 2** | 0 / 7 | **5 / 2** |

**Le texte dit exactement ce que le voyageur a dit**, étape par étape. Pas
« presque » : les cinq « Maxime » et les deux « Max » sont à leur place.

**Et rien d'autre n'a bougé**, ce qui était le risque — une règle touchée
déplace souvent autre chose :

| | Avant | Après |
|---|---|---|
| Tirets cadratins | 0 | 0 |
| Moments proposés (dont datés) | 4 (4) | 4 (4) |
| Noms à faire confirmer | 1 | 1 |
| Longueur moyenne | 866 car. | 874 car. |
| Tournures proscrites, textes hors barème | 0 | 0 |

**Ce qui n'est pas mesuré** : la note du juge. Elle coûte un second passage, et
le gain porte sur un mot — la lire demanderait de distinguer 3,6 de 3,7 sur
neuf textes, ce que cinq niveaux ne font pas bien. On la reprendra quand
plusieurs corrections se seront accumulées.

### 23/11/2026 (soir) — Le prénom figé dès le premier vocal

Le juge du banc (§ 3) donne **3,6 sur 5 en fidélité**, la plus basse des cinq
notes et la seule qui n'a pas bougé depuis le 02/10. En lisant ses reproches
étape par étape, un seul revient sous une forme mesurable : sur l'étape 14, il
note que « le prénom est devenu *Max*, un diminutif jamais prononcé ».

**Compté sur les neuf vocaux** :

| | Dans les vocaux | Dans les textes |
|---|---|---|
| « Maxime » | **5** (étapes 14, 16, 18, 19) | **0** |
| « Max » | 1 (étape 11, la première) | **7** |

Le voyageur dit « Max » **une fois**, au tout premier vocal. Le carnet ne dit
plus que ça.

**La cause est une ligne de la consigne**, § Fiche de cohérence :

> `people` | Chaque personne, sa graphie et qui elle est […] Une personne =
> **une façon de la nommer, fixée à sa première apparition**

Elle fait exactement ce qu'elle dit. Elle a été écrite pour les **orthographes**
— « Côme » et non « Kom », « Séville » et non « Sevilla » —, et elle est juste
pour elles : une graphie hésitante abîme un carnet. Mais un prénom et son
diminutif ne sont pas deux orthographes du même mot : ce sont **deux
registres**, et c'est le voyageur qui choisit lequel il emploie, souvenir par
souvenir. « Maxime a enchaîné les gin tonics » et « sieste bien méritée pour
Max » ne disent pas la même chose du même homme.

C'est le même motif que le tiret cadratin du 18/11 : le défaut ne venait pas du
modèle, mais d'une règle qui le demandait.

**Reste à mesurer.** La correction est une règle à réécrire — figer la
*graphie* d'un nom, jamais sa *forme* —, et toute règle réécrite se mesure
avant et après (décision du 02/10). L'avant est en main : c'est le passage
`t279-t282` du 23/11. L'après coûte un passage, 1 à 2 $.

### 23/11/2026 — Le banc sur la date et sur le prénom

Deux champs livrés le 20/11 reposaient sur un pari que rien ne vérifiait : que
l'écrivain **ose** situer un moment sans inventer la date (T279), et qu'il
**signale** un prénom douteux sans les signaler tous (T282). Les tests
prouvaient qu'on savait lire les champs, jamais que le modèle les écrive bien.
Un passage complet (`--label t279-t282`, Opus 5, règles `012dd30499`).

**Le relevé** : 4 moments pour 9 souvenirs — 2 souvenirs coupés en deux —,
4 moments datés, 0 situés dans la journée, 1 nom à faire confirmer.

**Les quatre dates sont justes**, et chacune se relit sur la transcription
citée en face : « Mercredi 2 septembre » → `2026-09-02`, « le jeudi
3 septembre » → `2026-09-03`, « Vendredi 4 septembre » → `2026-09-04`. La
quatrième est la plus parlante : « et puis **le lendemain** » n'est pas une
date, elle se calcule depuis la veille — et le calcul est bon. **Aucune date
inventée**, qui était le risque : un beau texte rangé au mauvais jour est pire
que l'ordre du vocal.

**Il sait aussi ne pas couper.** Le vocal « deux jours fusionnés » s'ouvre sur
« Vendredi 28 août et samedi 29 août, parce que le samedi il n'y avait pas
grand-chose à dire » : deux dates annoncées, un seul récit. Il n'a rendu aucun
moment. Couper aurait fabriqué une étape vide.

**`partOfDay` n'a jamais servi** : aucun des neuf vocaux ne situe un moment
dans la journée sans le dater. Ce champ est donc **non mesuré**, et non pas
mesuré bon — c'est un angle mort du corpus, à combler par une scène qui dise
« le soir » sans dire quel jour.

**Un seul prénom signalé, et c'est le bon.** « un super échec qui est offert
par **Fabien**, encore une fois trop forte » — l'accord féminin dit que c'est
Fanny : erreur de transcription, et il demande au lieu de graver. Le
contre-test tient dans le même passage : « **Famine** a perdu son radar »
devient « Fanny avait perdu son radar » **sans** question, parce que Fanny est
dans la fiche de cohérence. Il distingue le nom qu'il peut replacer de celui
qu'il ne connaît pas — pas d'interrogatoire, une question quand elle se
justifie.

**La prose n'a pas souffert** d'avoir deux champs de plus à produire
(`--compare apres-t266 t279-t282`, gratuit). Un progrès, même : « des
Australiens totalement **je tarbé** », laissé en doute le 18/11, se lit
« totalement **tarés** ».

⚠️ **Ce que le passage révèle en passant.** Un souvenir **non coupé** ne porte
aucune date : `askToSplit` ignore un moment seul (`moments.length < 2`). Un
vocal enregistré le lendemain pour raconter la veille reste donc classé au jour
de l'enregistrement, et son texte peut dire « hier » sous un en-tête daté
d'aujourd'hui. T279 a réglé l'ordre **à l'intérieur** d'un vocal, pas le
décalage **entre** le vocal et ce qu'il raconte. Hors du ticket, mais à savoir.

**Le banc montre, il ne note pas** : le rapport cite la transcription sous
chaque moment, et c'est en la lisant qu'on dit si « mardi » y était.

**Et le tiret cadratin est confirmé** (T266). Le 18/11 avait corrigé la
consigne et mesuré la production — 9 souvenirs sur 50, soit 18 %, en
portaient un — mais le passage de contrôle du même jour n'avait tourné que
sur **trois** étapes (`--until`). Sur les neuf :

| Passage | Souvenirs porteurs | Tirets |
|---|---|---|
| 02/10/2026 (`apres-3`) | 4 sur 9 | 6 |
| 18/11/2026 (`apres-t266`, 3 étapes) | 0 sur 3 | 0 |
| **23/11/2026 (`t279-t282`)** | **0 sur 9** | **0** |

Zéro tournure proscrite et zéro texte hors barème au même passage. Ce qui
reste de T266 — « la qualité du texte rendu » — ne se mesure plus au compte
d'un caractère : il faut relire, ou faire relire (`--judge`).

**Et le juge a relu** (`--compare apres-3 t279-t282 --judge`, 23/11/2026) :
les mêmes neuf vocaux, le même modèle, deux consignes à sept semaines
d'écart.

| Critère | 02/10 | 23/11 |
|---|---|---|
| intention | 4,0 | 4,0 |
| fluidité | 4,0 | 3,9 |
| fidélité | 3,6 | 3,6 |
| **voix** | 3,7 | **4,1** |
| français | 4,4 | 4,1 |

Pièges ratés : 7 → 6.

**La voix a gagné, le français a reculé**, et c'est très exactement l'échange
qu'on a fait en retirant le tiret cadratin et les tournures de livre composé :
le texte sonne davantage comme quelqu'un qui raconte, un peu moins comme une
page imprimée. C'est la direction voulue ; la question ouverte est de savoir
si 4,1 en français est un prix acceptable, et elle est à Hugo.

⚠️ **La fidélité est le point faible, et elle n'a pas bougé** depuis octobre
(3,6, la plus basse des cinq). C'est là qu'il faut chercher ensuite — pas dans
la ponctuation.

### 20/11/2026 — Un prénom ne se devine pas

Hugo, le 05/11 : « faire valider les noms propres, surtout ceux des amis,
quand il y a un risque ou un doute : “Kom” au lieu de “Come”. MEMO devrait
demander plutôt que d'imprimer une orthographe inventée » (T282).

**Ce qui rendait la faute durable.** Un prénom mal transcrit était imprimé,
puis entrait dans la **fiche de cohérence** comme « la graphie retenue, à
réutiliser telle quelle ». Le carnet entier le répétait ensuite — soixante
pages avec le prénom d'un ami défiguré. Et le transcripteur, à qui l'on souffle
les noms que le carnet connaît déjà (`transcriptionHintFor`), apprenait le
mauvais.

Il existait bien `doubts`, mais il ne pouvait pas servir : depuis le
16/11/2026, les doutes ne passent plus dans la bulle — les citer à chaque
souvenir « sonnait comme un refus ». Et c'est juste pour un passage écarté. Un
prénom n'est pas écarté : il est **imprimé**, et faux.

**`namesToConfirm`**, donc : les noms propres entendus sans pouvoir les écrire.
MEMO en fait une question dans le fil, à la place de la bulle « Voilà ton
texte » :

> Un prénom que je n'ai pas réussi à écrire avec certitude : j'ai entendu
> « Kom ». Tu me le réécris comme il faut ? Sinon je le garde tel quel.

**Aucune puce** : une orthographe ne se choisit pas dans une liste. La réponse
arrive donc comme une **précision** ordinaire (`disposition: context`), la
rédaction repasse avec, et la fiche de cohérence fige enfin la bonne graphie —
tout ce chemin existait déjà, il ne manquait que la question.

**Trois garde-fous**, parce que la leçon du 16/11 tient toujours :

- un nom qu'on ne **retrouve pas dans la transcription** est écarté : MEMO ne
  demande pas comment s'écrit un prénom que l'écrivain a inventé ;
- un nom que la **fiche de cohérence porte déjà** est écarté : il est réglé ;
- **un seul nom par question**, le premier. Deux, c'est un formulaire.

Et un souvenir déjà validé ne se rouvre pas pour une orthographe.

**Reste à mesurer** : le banc n'a pas tourné dessus. À quelle fréquence
l'écrivain ose-t-il douter d'un nom, et a-t-il raison quand il doute ? C'est
tout l'enjeu — la question doit rester rare.

### 20/11/2026 — On lui demandait les moments, jamais quand ils avaient eu lieu

Hugo, le 05/11 : « les souvenirs ne sont pas toujours dans l'ordre
chronologique et gardent l'ordre du vocal, qui peut être très désordonné »
(T279). Et la question qui allait avec : est-ce le modèle ?

**Non — et il n'avait rien à se reprocher.** Tout le back-end range les
souvenirs par `capturedAt`, et quand un vocal contient plusieurs moments,
c'est `entrySplit.ts` qui les date : une seconde de décalage par part, c'est-à-dire
l'ordre du récit. Son propre commentaire le disait déjà :

> Une minute aurait prétendu savoir quand chaque moment a été vécu — on ne le
> sait pas.

C'était vrai : on ne le savait pas, parce qu'on ne le demandait à personne.
L'écrivain **trouvait** les moments ; il n'a jamais eu à dire **quand**. Un
voyageur qui rattrape trois jours ne les raconte pas forcément dans l'ordre —
« hier on a fait ça… ah, et avant-hier » —, et le carnet imprimait le vocal.

**Ce qui change.** Chaque part de `moments` porte deux champs de plus :

| Champ | Ce qu'il vaut | Quand |
|---|---|---|
| `day` | `AAAA-MM-JJ` | Uniquement si le récit situe le moment, et que les dates du voyage permettent de le poser sans deviner |
| `partOfDay` | `matin`, `midi`, `apres-midi`, `soir`, `nuit` | Uniquement si le récit le dit — jamais déduit de ce qui est raconté : un musée n'est pas le matin |

Les deux valent `null` le plus souvent, et c'est voulu : un voyageur qui
raconte sa journée ne la date pas.

**Les parts, elles, restent dans l'ordre du récit.** C'est ce qui permet de
vérifier qu'elles citent sans se chevaucher — la garantie qui empêche un
découpage d'inventer. Le rangement vient des deux champs, pas de la liste.

**Trois gardes-fous**, parce qu'un modèle qui situe une date se trompe
autrement qu'un modèle qui écrit :

- un jour **hors de la fenêtre du voyage** redevient `null` (l'erreur
  classique : l'année en cours pour un voyage passé) ;
- un jour mal formé ou un moment de journée inconnu redeviennent `null` ;
- et dans les trois cas **le découpage survit** : la part garde sa place dans
  l'ordre du récit. Perdre la coupe pour sauver une date serait un mauvais
  échange.

Sans aucune date ni moment de journée, le découpage date exactement comme
avant. Le reste est dans `momentInstants` (`backend/src/services/entrySplit.ts`).

**Mesuré le 23/11/2026** (§ 4) : sur les neuf vocaux de Maxime, quatre moments
datés, **quatre dates justes, aucune inventée** — et jamais de `partOfDay`,
qu'aucun de ces vocaux n'appelait.

### 18/11/2026 — Le tiret qui faisait IA venait de la consigne

Hugo, le 05/11 : « les transcriptions portent des tirets qui font très IA »
(T266). Le coupable était une ligne de la consigne, § 8.5 Typographie :

> Tiret cadratin (—) pour l'incise, pas le trait d'union.

Écrite comme une règle de typographie correcte — et c'en est une, pour un
livre composé. Mais le carnet n'est pas un livre composé : c'est quelqu'un qui
raconte son voyage, et personne ne ponctue au tiret cadratin en racontant.

**Mesuré sur la production avant de toucher à quoi que ce soit**, sur les 50
souvenirs rédigés :

| | |
|---|---|
| souvenirs portant au moins un tiret | **9, soit 18 %** |
| tirets au total | 14, un pour **330 mots** |
| tirets dans les transcriptions brutes | **0** |

Ce dernier chiffre est celui qui tranche : aucun voyageur n'en dit un seul.
Ils venaient tous de la consigne.

**Ce qui a changé** : la règle dit maintenant l'inverse — deux virgules pour
une incise, un point ou un deux-points pour une rupture, des parenthèses pour
une parenthèse. Le tiret reste permis dans une réplique rapportée et dans un
titre.

**Ce qui n'a pas changé, et pourquoi.** La consigne contient 59 tirets dans sa
propre prose, et on aurait pu croire qu'il fallait tous les retirer : le style
d'un prompt s'imite. Vérification faite, **les exemples ✅ n'en portent aucun**
— ils ponctuent déjà comme la nouvelle règle le demande. C'était la règle qui
contredisait ses propres exemples. Une réécriture des 59 aurait été un gros
diff illisible pour un gain supposé ; on la garde en réserve si le banc montre
que le tiret revient.

**Pas de filet déterministe non plus.** Remplacer les « — » dans le texte
produit serait réécrire la sortie de l'écrivain à la regex : une incise
demande deux virgules et une rupture un point, et un seul remplacement
aveugle produirait une ponctuation fausse. On corrige la cause, pas le
symptôme.

### 02/11/2026 — La page se lit avant le carnet, et part dans le JSON

**Le constat** (Hugo). La rédaction de l'atelier ne tournait qu'à l'intérieur
de « Générer le carnet » : on ne voyait le texte qu'une fois le PDF ouvert, et
« Réécrire » sur une étape ne faisait que jeter la page en attendant la
génération suivante. Le JSON exporté, lui, ne portait que les transcriptions —
le texte écrit n'existait que dans le PDF.

**Ce qui change**

1. **Un bouton « Écrire les pages »**, sous le texte groupé : la passe seule,
   sans rien envoyer à APITemplate. C'est là qu'on relit et qu'on corrige.
2. **« Réécrire » réécrit tout de suite**, pour l'étape cliquée seulement ; les
   autres, déjà écrites, lui donnent le ton et les titres.
3. **La carte « Page écrite » est toujours là**, en pointillé tant qu'il n'y a
   pas de page : l'absence de texte se voit au lieu de se deviner.
4. **Le JSON porte `texte` et `texte_source`** (`ecrite`, `corrigee`, `brute`),
   plus `texte_doutes`. Les vocaux restent dans `souvenirs[].texte`.
5. **Un clic explicite passe outre la case des réglages** : elle gouverne la
   passe automatique de la génération, pas les boutons — sans quoi le bouton
   ne ferait rien sans dire pourquoi.

Rien ne change côté prompt, fiche de cohérence ou fournisseur : la passe du
23/10 est la même, elle est seulement déclenchable et visible.


### 19/12/2026 — L'atelier n'imprime plus de texte brut

**Le constat** (Paul). Trois étapes du carnet de Gaëlle (V7), les jours 8, 9 et
12, sont sorties telles que transcrites : « Samedi 21 novembre 2026 On arrive à
Cadix ce matin. 10h00, sur le balcon ». Le 11/12, c'étaient les jours 8, 9, 11
et 12 : l'échec bouge, il ne tient pas au texte.

**La cause.** La transcription réessayait les refus du modèle, pas la rédaction :
au premier, la page était abandonnée, l'échec se disait dans le journal et le
PDF partait. La cause du refus lui-même n'a pas été vue — le message n'a pas été
gardé. Le plus probable est le débit : une page demandée pèse environ 14 000
jetons, règles comprises, et l'atelier en enchaîne douze.

**Ce qui a été fait.** `demander` (`moteur-navigateur.js`), pour la rédaction,
l'intro et l'analyse : cinq nouveaux essais sur un refus passager, étalés sur un
peu plus de deux minutes — le quota se compte à la minute —, en suivant le délai
que le modèle annonce ; trois sur une coupure du réseau ; deux sur une réponse
illisible ou coupée ; aucun sur un compte sans crédit ou une clé refusée. Puis
`redigerEtapes` repasse une fois sur les étapes restées sans page. S'il en manque
encore une, `exigerPagesEcrites` arrête tout avant l'analyse et avant l'envoi, et
dit laquelle et pourquoi ; relancer ne refait que celle-là. Rédaction décochée,
ou sans clé de modèle, le texte brut reste un choix et le carnet se fait.
`backend/test/visual/redactionAtelier.test.ts` fait tourner l'atelier entier
devant un faux modèle qui refuse.

### 23/10/2026 — L'atelier écrit, lui aussi

**Le constat** (Hugo). Les PDF générés depuis l'atelier en ligne
(`hugo-jouffre.github.io/memo-book/`) donnaient un texte qui « ne suit pas
vraiment les consignes ». Il ne les suivait pas du tout : l'atelier n'avait
aucune étape de rédaction. La transcription Whisper traversait toute la chaîne
sans être réécrite — le découpage disait lui-même « tu ne réécris rien », et
l'analyse d'étape ne réécrit pas davantage. Les règles de cet agent ne
voyaient jamais l'atelier : seul le job `redact` les chargeait.

**Ce qui a été fait.** L'atelier écrit maintenant la page de chaque étape avant
la mise en page, avec ce même fichier en prompt système, chargé depuis `main`
sur GitHub — la version atelier de `buildRedactionPrompt` s'appelle
`consigneRedactionEtape` (`MemoBook Generator/public/partage.js`), et la boucle
`redigerEtapes` (`public/app.js`) tient la fiche de cohérence d'une étape à
l'autre, comme le job. Le récit imprimé (`recitDe`) est la page écrite quand
elle existe, la transcription brute sinon : sans clé, règles injoignables ou
modèle en échec, le carnet se fait quand même.

**Le modèle.** La rédaction a son propre fournisseur dans l'atelier, séparé de
celui du découpage : Anthropic / `claude-opus-5-6` par défaut, celui de l'app
(Hugo, 23/10/2026) — deux carnets, une seule plume. Le découpage reste sur
OpenAI, pour qu'une seule clé suffise à faire tourner l'atelier. Sans clé
Anthropic, les pages sont écrites par l'autre fournisseur plutôt que pas du
tout, et la console le dit.

**Les écarts avec le pipeline, voulus.** L'atelier ne demande ni encart ni quiz
à l'écrivain — ils viennent de son analyse d'étape, que sa mise en page lit
déjà, et deux sources donneraient deux séries de fun facts dans le même carnet.
Et il rédige **une étape = tous ses vocaux**, là où le job rédige un vocal à la
fois : l'atelier ne connaît que des étapes.

**Ce qui reste ouvert**

- Les sorties ne sont pas contraintes par un schéma côté atelier : le JSON est
  relu par `extraireJson`, comme le découpage. Un modèle qui répond à côté fait
  retomber l'étape sur sa transcription brute.
- Le banc (§ 3) ne couvre pas ce chemin : il rejoue le job, pas l'atelier.
- Une page corrigée à la main dans l'atelier ne remonte nulle part — elle vit
  dans le fichier d'avancement, pas dans `Entry.editedText`.

### 02/10/2026 — Comprendre avant d'écrire

**Le constat** (Hugo, carnet Grèce, étape du 28 août). Le vocal dit
« l'activité préférée sur l'île » — leur activité préférée du séjour ; le carnet
imprime « L'activité préférée de l'île nous attendait ». La blague sur Fanny,
« super forte en équitation sur ce super beau âne », tombe à plat entre deux
corvées. Le texte manque de fluidité : il recopie l'ordre du vocal au lieu de
raconter la journée.

**Les causes trouvées**

1. **Les règles poussaient au mot à mot.** La fidélité portait sur les mots du
   voyageur (« au moins trois marqueurs de sa voix — ses mots »), pas sur ce
   qu'il voulait dire. Rien ne demandait de comprendre le cœur d'une journée, ni
   de reconnaître une blague.
2. **Une consigne impossible.** En cas de doute : « demander une clarification à
   l'Agent Conversation ». Ce fil n'existait pas ; coincé, l'écrivain recopiait.
   Un mot mal transcrit (« starbés ») s'imprimait, et la fiche de cohérence le
   consacrait comme « mot du voyageur, dit avec affection ».
3. **Un tiers du prompt ne le concernait pas** : quiz, mot fléché, chiffres du
   carnet, protocole des dédicaces — des textes qu'il n'écrit pas.
4. **Deux plafonds contradictoires** : 420 caractères par paragraphe dans le
   code, 379 à la validation du carnet. Les paragraphes trop longs étaient coupés
   en plein milieu à l'impression.
5. **Du contexte manquant.** Il ne savait pas qui racontait (la fiche notait Max
   comme « compagnon du narrateur »), recevait la date d'envoi du vocal comme si
   c'était le jour raconté, et ne voyait jamais les encarts déjà écrits.
6. **Rien pour mesurer.** Chaque retouche du prompt était un pari.

**Ce qui a changé** — détail dans les commits de la branche
`redaction-comprend-l-intention` :

- Les règles réécrites autour de l'intention : fidèle au sens, pas aux mots ;
  une lecture du vocal avant d'écrire ; les erreurs de transcription corrigées
  quand le contexte les rend certaines, sinon tues et signalées ; les noms
  propres gardés ; aucun bon mot ajouté.
- Le contexte complet (§ 1), les doutes cités par MEMO, l'indice de noms pour le
  transcripteur, un encart trop long qui saute au lieu de casser le carnet.
- Le banc (§ 3).

**Mesuré sur le banc** — neuf vocaux de Maxime, Opus 5, relu à la main :

| | Avant | Après |
|---|---|---|
| Paragraphes au-delà du plafond | 3 | 0 |
| « Fabien », « Famine » (Fanny), « jeans toniques », « Cora » (Chora) | imprimés tels quels | corrigés |
| La journée du mercredi 2 septembre (deux jours dans un vocal) | disparue | racontée |
| La blague de Fanny et l'âne | aplatie en fait | gardée comme blague |
| « L'activité préférée sur l'île » | « l'activité préférée de l'île nous attendait » | « notre activité préférée de l'île » |

Trois versions intermédiaires ont été écartées en route : la première recopiait
encore les incohérences et mélangeait « je » et « Maxime » ; la deuxième, trop
méfiante, faisait disparaître les noms propres inconnus (Kane, Toto Scooter, le
Prime) et ajoutait des bons mots (« une sieste stratégique »).

**Ce qui reste ouvert**

- Le relecteur n'a noté que trois étapes : les crédits Anthropic se sont épuisés
  pendant la relecture. Ses notes complètes restent à faire.
- La toute dernière règle — « un détail qu'on choisit de taire n'est pas un
  doute » — n'a pas été rejouée.
- Le coût par vocal de la nouvelle version n'est pas remesuré : la lecture du
  vocal ajoute de la sortie.
- Le réglage « Fun facts » à OFF n'est lu ni par la rédaction ni par la mise en
  page.

## 5. Décisions

| Date | Décision | Par |
|---|---|---|
| 02/10/2026 | La fidélité porte sur le **sens** : un contresens est une faute aussi grave qu'une invention | Hugo, reco Claude |
| 02/10/2026 | L'écrivain établit sa lecture du vocal (`understanding`) **avant** d'écrire, dans la même réponse | reco Claude |
| 02/10/2026 | Un passage incompris ne s'imprime pas : il se cite dans la bulle « Il te convient ? », jamais dans une question de plus | reco Claude |
| 02/10/2026 | Un nom propre nouveau se garde ; seul un prénom qui ressemble à celui d'un compagnon est suspect | reco Claude |
| 02/10/2026 | Les règles des textes du carnet entier sortent du prompt, dans `agent-transcription-carnet.md` | reco Claude |
| 02/10/2026 | Un paragraphe : 379 caractères, comme la validation du carnet | reco Claude |
| 23/10/2026 | L'atelier rédige lui aussi, avec le même prompt système chargé depuis `main` — il imprimait la transcription brute | Hugo |
| 23/10/2026 | Dans l'atelier, encarts et quiz restent à l'analyse d'étape : une seule source par carnet | reco Claude |
| 23/10/2026 | La rédaction de l'atelier a son propre fournisseur : `claude-opus-5`, comme l'app, pendant que le découpage reste sur OpenAI | Hugo |
| 02/10/2026 | Toute modification des règles se mesure sur le banc, avant et après ; l'historique s'écrit ici, jamais dans le prompt | Hugo, reco Claude |
| 28/11/2026 | Le voyageur choisit **comment** il est rédigé : trois manières plus ses indications, et changer reprend tout le carnet. Une manière ne relâche aucune règle, et le défaut n'injecte rien (T292) | Hugo |
| 28/11/2026 | Les deux manières sont **mesurées** : `literary` coûte 0,4 de français et répare le cœur de l'étape 13 ; `factual` perd 1,1 de fluidité (effet de liste, 7 étapes sur 9). Les deux fiches sont corrigées, les corrections restent à mesurer (T292) | reco Claude |
| 28/11/2026 | Le témoin relu deux fois donne le **bruit du relecteur** : ±0,1 sur quatre critères, ±5 défauts. Un écart sous 0,2 ne se lit plus comme un résultat | reco Claude |
| 28/11/2026 | Combler un oubli reste **interdit** : la règle a été écrite et mesurée (−0,3 fluidité, −0,3 français, un piège de plus), et le corpus ne l'exerçait pas — elle n'entre pas dans le prompt (T291) | Hugo, reco Claude |
| 02/11/2026 | La page écrite se lit et se corrige dans l'atelier **avant** la génération, pas dans le PDF | Hugo |
| 02/11/2026 | Le texte imprimé part dans le JSON exporté (`texte`, `texte_source`), à côté des vocaux | Hugo |
| 29/11/2026 | **La correction de `factual` tient, la réserve est levée** : la fluidité passe de −1,1 à −0,1 de son témoin, soit du dixuple du bruit à l'intérieur du bruit, et la manière rate **moins** de pièges que le témoin (4 contre 6). Le fait et son appréciation sont réunis, le « mais » de la blague survit ; varier les longueurs n'a pris qu'à moitié (4 étapes hachées sur 9 au lieu de 7). Elle peut aller devant les bêta-testeurs (T292) | reco Claude |
