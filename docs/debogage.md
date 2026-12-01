# Quand quelque chose ne marche pas

Un écran vide, une phrase sur le réseau, un bouton qui ne fait rien : trois
symptômes, une seule question — **est-ce l'app, le serveur, ou la base ?**

Ce document dit où regarder pour trancher, dans cet ordre. La règle générale :
on ne devine pas, on lit une ligne de log.

---

## 1. Le serveur : le suspect n°1

**Neuf fois sur dix, c'est lui.** Le back-end tourne en local, en `tsx watch` :
il redémarre à chaque fichier sauvegardé, et un redémarrage peut échouer.

### Le lancer là où on le voit

```bash
cd backend && npm run dev
```

**Dans un terminal ouvert, pas en arrière-plan.** Lancé avec `&` ou `nohup`, sa
sortie part dans un fichier que personne ne relit : il peut mourir sans que rien
ne le dise, et le seul symptôme visible sera un « Connexion impossible » dans
l'app, qui accuse le réseau. C'est exactement ce qui s'est produit le 08/09/2026.

Une fois lancé, chaque requête écrit deux lignes JSON — l'arrivée, puis le code
de statut et la durée :

```json
{"reqId":"req-18","req":{"method":"GET","url":"/v1/home"},"msg":"incoming request"}
{"reqId":"req-18","res":{"statusCode":200},"responseTime":387,"msg":"request completed"}
```

Pour les lire confortablement :

```bash
npm run dev | npx pino-pretty
```

### Est-il vivant ?

```bash
curl -s -o /dev/null -w "%{http_code}\n" localhost:3000/v1/showcases/welcome
```

`200` : il répond. `000` : rien n'écoute — relance-le.

### Ce qu'on trouve dans sa sortie

| Ce qu'on lit | Ce que ça veut dire |
|---|---|
| `EADDRINUSE ... :3000` | un autre process tient le port. `lsof -nP -iTCP:3000 -sTCP:LISTEN` dit lequel |
| `statusCode: 401` | jeton absent ou expiré — l'app va se faire déconnecter |
| `statusCode: 400` | corps de requête refusé par Zod ; la ligne dit quel champ |
| `statusCode: 500` | vraie erreur serveur ; la pile est juste au-dessus |
| `PrismaClientKnownRequestError` | la base a refusé. Migration manquante, ou `DATABASE_URL` qui pointe ailleurs |
| « `APPLE_BUNDLE_ID` n'est pas configuré » / « Aucun client OAuth Google configuré » | « Continuer avec Apple/Google » répond 500 : le `.env` n'a pas les deux variables, qu'un `.env` plus ancien que `.env.example` n'a jamais reçues. Les recopier depuis `.env.example`, puis relancer |
| `EMAXCONNSESSION` / « max clients reached » | le pooler est plein. La ligne dit quoi faire — voir § 4 |
| « La file de travaux n'a pas démarré » | l'API répond, mais rien ne se transcrit ni ne se génère. Même cause |
| plus rien du tout | il est mort. La **dernière ligne** avant le silence est la cause |

> **Deux garde-fous travaillent dans cette sortie, et leurs messages ne sont pas
> des pannes.**
>
> « Port encore occupé » : le redémarrage de `tsx watch` envoie un `SIGTERM`
> **sans attendre la sortie** du process précédent, et le nouveau tombait sur un
> `EADDRINUSE` qui tuait le serveur. `src/server.ts` réessaie pendant 5 s en
> développement.
>
> « La file de travaux n'a pas démarré — l'API répond quand même » : le port
> s'ouvre désormais **avant** la file, et la file se rebranche toute seule quand
> la base la laisse passer. Avant, une base indisponible remontait jusqu'en haut
> et sortait en code 1 — et comme `tsx watch` ne relance pas un process mort, le
> serveur restait éteint **en silence** jusqu'à la prochaine sauvegarde de
> fichier. On le découvrait depuis l'app, sur un « Connexion impossible » qui
> accusait le réseau.

---

## 2. L'app : la trace réseau

L'app écrit **une ligne par appel** dans le journal unifié d'Apple, en build de
développement uniquement (`#if DEBUG`, voir `NetworkLog`).

### Depuis Xcode

Lance avec ⌘R : les lignes défilent dans la console en bas (⌘⇧C si elle est
cachée). C'est le chemin le plus simple, et le seul qui donne aussi les points
d'arrêt.

### Sans Xcode

```bash
xcrun simctl spawn booted log stream --level debug --style compact \
  --predicate 'subsystem == "com.memobook.app"'
```

`--level debug` est **indispensable** : sans lui, seuls les échecs sortent, pas
les appels réussis.

Ce que ça donne :

```
→ POST /v1/auth/signin
← 200 POST /v1/auth/signin (810 ms)
→ GET /v1/home
← 200 GET /v1/home (1327 ms)
✗ POST /v1/auth/signin (1948 ms) — connexion refusée (rien n'écoute)
```

- `→` la requête part
- `←` le serveur a répondu ; un code hors 2xx/3xx sort en rouge
- `✗` l'appel n'a jamais abouti, et la fin de ligne dit pourquoi

**Deux lectures immédiates.** Aucune ligne `→` du tout : l'app n'a rien
demandé — le bug est dans l'écran, pas dans le réseau. Un `→` sans `←` : c'est
le serveur.

---

## 3. Ce que l'app raconte elle-même

En développement, l'app ne dit plus « Connexion impossible. Vérifie ton
réseau » : elle nomme la panne et donne la commande. Voir
`APIError.developerDiagnosis`.

| À l'écran | Cause | Geste |
|---|---|---|
| « Rien n'écoute sur localhost:3000 » | serveur arrêté **et** pas de secours — un build sans clé de production. Depuis le 16/09/2026, le simulateur bascule sur la production au premier appel refusé (ligne « ↪︎ » dans la trace) au lieu d'afficher cette phrase | `cd backend && npm run dev`, ou `make project` si la clé manque |
| « Ce build parle à localhost:3000 depuis un iPhone » | un build de téléphone vise une boucle locale — les deux garde-fous de `Debug.xcconfig` et `APIConfiguration.effective` ont sauté | `make project`, rebuild ; ou l'IP du Mac dans `Secrets.xcconfig` avec `[sdk=iphoneos*]` |
| « La connexion s'est coupée en cours de route » | serveur mort **pendant** l'appel | lire la fin de sa sortie |
| « n'a pas répondu à temps » | serveur bloqué, souvent sur la base | vérifier `DATABASE_URL` |
| « Pas de réseau » | là, c'est vraiment le wifi | — |
| « bloqué par ATS » | appel en clair refusé | `NSAllowsLocalNetworking`, dans `project.yml` |
| « Réponse inattendue du serveur » + un champ | le modèle Swift et `appSerializers.ts` ont divergé | aligner les deux — voir la règle dans `ios/CLAUDE.md` |

En build de production, ces phrases redeviennent la phrase neutre : elles ne
servent qu'à nous.

---

## 4. La base

```bash
cd backend && npx prisma studio      # parcourir les tables
npm run db:seed                      # tout remettre à plat
```

Le seed pose les deux comptes de test et leurs voyages. Après un `db:seed`, les
identifiants des voyages changent : une page de voyage ouverte avant renverra un
404, ce qui est normal.

### « Je n'ai pas réussi à finir cette fiche », ou un carnet qui ne se compose jamais

```bash
railway run --service worker -- npm run redaction:epaves
```

Une rédaction peut rester **en épave** : l'entrée annonce `pending` ou
`processing`, et plus aucun job ne la pousse — pg-boss fait expirer celui que
personne n'a dépilé, puis l'archive. Rien ne le dit : pas de ligne d'erreur, et
`entries.redactionError` reste vide puisque le job n'a jamais tourné.

Ça ne s'arrête pas à la fiche. `jobs/structure.ts` attend trois minutes les
rédactions en cours avant de renoncer : **une seule épave suffit à empêcher la
composition de tout son carnet**, et l'aperçu n'annonce qu'un échec générique.
Le 04/11/2026 il y en avait trente et une, la plus ancienne du 29 octobre ;
aucune rédaction n'avait abouti depuis le 30, et on a cherché deux jours du
côté du PDF.

Le script les compte ; `--relancer` les remet en file, `--max` borne la
dépense — chaque relance est une rédaction payée. Depuis le 04/11/2026 la route
`POST /v1/entries/:id/redaction` les reprend aussi, passé un quart d'heure
(`REDACTION_STRANDED_AFTER_MS`) : avant, elle rendait 200 sans rien faire et
l'app croyait avoir relancé.

> ⚠️ Pour lire ce que le serveur sait d'un échec, c'est `entries.redactionError`
> en base : ce champ **ne part pas dans l'app**, qui n'affiche qu'une phrase
> générique.

### « Notre serveur a rencontré un problème inattendu » partout : les quinze connexions

Le pooler Supabase, en **mode session** (port 5432), n'accorde que **15 clients
au total** — pour tout ce qui parle à cette base, l'API déployée comprise. Quand
il n'en reste plus, *tout* échoue d'un coup et rien ne dit pourquoi : les routes
répondent 500, et la cause est deux étages plus bas.

```bash
cd backend && npm run db:sessions          # qui les tient, et depuis quand
npm run db:sessions -- --reap              # ferme celles que plus personne ne tient
```

Le compte est vite fait : un serveur prend **quatre** connexions pour Prisma
(`connection_limit` sur l'URL) et **deux** pour pg-boss. Trois process — l'API
déployée, son worker, le serveur local — et la limite est atteinte. Un
`prisma studio` ou un script laissé ouvert suffit alors à faire basculer le
reste.

⚠️ **La production et le développement partagent la même base.** C'est ce qui
rend la limite si serrée, et `--reap` ne peut rien contre un serveur déployé qui
tient légitimement ses connexions — il ne ferme que l'inactif. Les deux vraies
sorties sont de relever le *Pool Size* du pooler dans la console Supabase, ou de
donner au développement sa propre base.

---

## 5. Le back-end dans une session cloud

**Le conteneur d'une session cloud n'a pas de grappe Postgres**, et sans elle
`npm test` ne démarre pas : `memobook_test` manque, et 563 cas échouent d'un
coup sur la même erreur. Réglé le 01/12/2026 par le script de démarrage de
l'environnement cloud **memo-book**, qui monte la grappe sur le **port 5433**,
crée `memobook` et `memobook_test`, applique les migrations aux deux, sème la
première et écrit `backend/.env`.

Une session qui y démarre peut donc, sans rien installer :

```bash
cd backend && npm test          # les 1632 cas, contre une vraie base
npx tsx src/server.ts           # le serveur, en mode `fake`
```

⚠️ **Aucune clé n'y est posée**, et c'est voulu : `PIPELINE_MODE` reste au
mode `fake`, qui suffit à tester et ne coûte rien. Ce qui demande un vrai
modèle se mesure autrement.

⚠️ **La grappe ne survit pas au conteneur.** Elle est remontée à chaque
démarrage à neuf, jamais sur une reprise — si `psql -p 5433` ne répond pas
dans une session reprise, c'est qu'elle a été relancée sans elle :
`su postgres -c "/usr/lib/postgresql/16/bin/pg_ctl -D /var/lib/postgresql/memobook -o '-p 5433' -w start"`.

C'est ce montage qui a permis de mesurer l'ouverture de la conversation
(T269) : 40 ms côté serveur, 200 ko sur le fil, et une API qui ne compressait
rien.

## 6. Les trois commandes qui répondent le plus vite

```bash
curl -s -o /dev/null -w "%{http_code}\n" localhost:3000/v1/showcases/welcome
```
Le serveur répond-il ?

```bash
lsof -nP -iTCP:3000 -sTCP:LISTEN
```
Qui tient le port ?

```bash
cd backend && npm run db:sessions
```
Reste-t-il des connexions à la base ? Zéro place libre, et tout tombe en même
temps sans que rien ne le dise.

```bash
curl -s localhost:3000/v1/auth/signin -H 'content-type: application/json' \
  -d '{"email":"demo@memo-book.com","password":"memobook2026"}'
```
La chaîne complète — serveur, base, mot de passe — en un appel. Un `token` en
retour, et le problème est dans l'app ; une erreur, et il est en dessous.
