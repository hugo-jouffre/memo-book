# syntax=docker/dockerfile:1

# L'image de l'API et du worker MemoBook. Les deux process sortent de la même
# image : seule la commande change (voir le bas du fichier).
#
# ⚠️ Le contexte de build est la **racine du dépôt**, pas `backend/` :
#
#     docker build -f backend/Dockerfile -t memobook-api .
#
# `src/lib/templates.ts` résout `MemoBook Generator/templates/` et `agents/`
# en remontant de trois crans depuis `dist/lib/`, c'est-à-dire à la racine du
# dépôt. Une image construite depuis `backend/` se construirait sans broncher
# et tomberait au premier carnet, faute de gabarit et de règles de rédaction.

# ---------------------------------------------------------------- construction

FROM node:22-slim AS build
WORKDIR /app/backend

# Prisma engendre puis charge son client en passant par OpenSSL : absent de
# l'image slim, et le client ne se génère pas.
RUN apt-get update \
    && apt-get install -y --no-install-recommends openssl \
    && rm -rf /var/lib/apt/lists/*

COPY backend/package.json backend/package-lock.json ./
RUN npm ci

# `prisma generate` avant la compilation : le client engendré est ce que
# `@prisma/client` charge, et rien ne le recrée tout seul.
COPY backend/prisma ./prisma
RUN npx prisma generate

COPY backend/tsconfig.json backend/tsconfig.build.json ./
COPY backend/src ./src
RUN npm run build

# -------------------------------------------------------------------- exécution

FROM node:22-slim AS runtime
ENV NODE_ENV=production
WORKDIR /app/backend

RUN apt-get update \
    && apt-get install -y --no-install-recommends openssl \
    && rm -rf /var/lib/apt/lists/*

COPY backend/package.json backend/package-lock.json ./
# `prisma` — le CLI — est une dépendance d'exécution, pas de développement :
# Railway lance `prisma migrate deploy` **dans cette image** avant chaque
# déploiement (la « Pre-deploy Command » des deux services, réglée dans
# Railway : voir docs/deploiement.md). Sans lui, le code partait en production
# avant son schéma, et l'API rendait 500 (les 22/09, 27/09 et 01/10/2026).
RUN npm ci --omit=dev && npm cache clean --force

# Le client Prisma engendré vit dans `node_modules` et ne survit pas au
# `npm ci` ci-dessus : on le reprend de l'étape de construction.
COPY --from=build /app/backend/node_modules/.prisma ./node_modules/.prisma
COPY --from=build /app/backend/dist ./dist
COPY backend/prisma ./prisma
# Le certificat racine d'Apple, lu par `services/appStore.ts` pour vérifier
# chaque achat d'abonnement. Absent, le serveur démarre mais refuse tous les
# achats — en toutes lettres, pas en 500.
COPY backend/certs ./certs

# Ce que le code lit à la racine du dépôt : voir l'avertissement en tête de
# fichier. Trois chemins aujourd'hui — `MemoBook Generator/templates/` et
# `agents/` par `lib/templates.ts`, `assets/maps/countries.json` par
# `services/mapSvg.ts`.
#
# `assets/` est copié en entier (2,5 Mo) plutôt que le seul `maps/` : le
# couplage à la racine a déjà surpris trois fois, et une copie exhaustive coûte
# moins cher qu'un quatrième chemin découvert en production.
#
# `.dockerignore` exclut le reste de `MemoBook Generator/` (l'app front-end
# n'a rien à faire dans l'image du back-end) mais laisse passer `templates/`.
#
# ⚠️ Un chemin à espace ne passe **que** par la forme JSON. La forme courte
# coupe la ligne aux espaces avant de lire les guillemets : `COPY "MemoBook
# Generator/…"` a fait échouer tous les builds de l'API et du worker du 29 au
# 30/09/2026 (« unexpected end of statement while looking for matching
# double-quote »), et la production est restée sur la PR #61.
COPY ["MemoBook Generator/templates", "/app/MemoBook Generator/templates"]
# Le composeur de mise en page de l'atelier : l'app compose son carnet avec le
# même code (`src/services/bookComposer.ts`, Hugo 13/10/2026).
#
# ⚠️ **Ses `require` voyagent avec lui.** `voyage.js` manquait depuis le
# 08/10/2026 (`6941f81`, les chiffres du voyage) : l'image partait sans lui,
# et **toute composition échouait en production** sur « Cannot find module
# './voyage.js' » — à l'import, avant même de structurer. Rien ne pouvait le
# voir : ça compile, ça teste, ça se déploie, et ça ne casse qu'au premier
# vrai carnet. `test/composeurEmbarque.test.ts` relit ce fichier et refuse
# qu'un `require` du composeur n'y soit pas copié.
COPY ["MemoBook Generator/public/mise-en-page.js", "/app/MemoBook Generator/public/mise-en-page.js"]
COPY ["MemoBook Generator/public/voyage.js", "/app/MemoBook Generator/public/voyage.js"]
# Le composeur y lit une seule chose : `motsReprisAuRecit`, pour écarter un
# encart qui redit le récit de son étape. C'est le bundle que l'atelier
# charge dans le navigateur — les deux côtés comptent donc à l'identique.
COPY ["MemoBook Generator/public/validateur-payload.js", "/app/MemoBook Generator/public/validateur-payload.js"]
COPY agents /app/agents
COPY assets /app/assets

USER node
EXPOSE 3000

# L'API. Le worker, c'est la même image avec `node dist/worker.js` — c'est
# l'hébergeur qui pose la commande du second process.
CMD ["node", "dist/server.js"]
