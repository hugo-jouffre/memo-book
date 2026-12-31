# MemoBook

🇫🇷 **MemoBook** vous permet de capturer et de préserver vos souvenirs, simplement en enregistrant votre voix. Grâce à l'intelligence artificielle, vos récits oraux sont transcrits, enrichis et transformés en un carnet personnalisé, prêt à être partagé et imprimé !

🇬🇧 **MemoBook** lets you capture and preserve your memories, simply by recording your voice. Powered by artificial intelligence, your spoken stories are transcribed, enriched, and transformed into a personalized book, ready to be shared and printed!

Ce repo contient le code des **apps natives MemoBook** — iOS en Swift, Android en Kotlin —, développées avec l'aide de Claude Code, ainsi que le back-end et le template du carnet.

## Structure du dépôt

| Dossier | Rôle |
|---|---|
| `ios/` | L'app iOS (SwiftUI). [Documentation](ios/README.md) |
| `android/` | L'app Android (Jetpack Compose), jumelle de l'app iOS. [Documentation](android/README.md) ; où en est le portage : [`docs/android.md`](docs/android.md) |
| `backend/` | L'API et le pipeline `transcrire → rédiger → relire → mettre en page → imprimer`. [Documentation](backend/README.md) |
| `MemoBook Generator/templates/travel-journal/` | Le template PDF et les schémas qui décrivent le format du carnet. **Source de vérité** : le back-end les lit, il ne les duplique pas |
| `agents/` | Configuration des agents IA et référence du design system. **Source de vérité** : `agent-transcription.md` est chargé tel quel comme prompt système de la rédaction, `agent-conversation.md` comme celui de MEMO dans le chat. Leur historique et leurs décisions : `docs/redaction.md` et `docs/conversation.md` |
| `MemoBook Generator/` | Le générateur de carnets : l'outil de composition à la main, en attendant l'app. Vocaux WhatsApp transcrits, récit découpé en étapes, JSON et PDF générés. [Documentation](MemoBook%20Generator/README.md) |
| `docs/` | Documentation transverse : [`modeles-ia.md`](docs/modeles-ia.md) pour quel modèle fait quoi et ce que ça coûte, [`ui-development.md`](docs/ui-development.md) pour les règles des écrans et ce qui reste à régler, [`reglages-utilisateur.md`](docs/reglages-utilisateur.md) pour ce que le voyageur peut régler dans son carnet et qui l'applique, [`ratio-texte-photo.md`](docs/ratio-texte-photo.md) pour la part de surface qu'occupent les photos — le calcul, les layouts de chaque palier et les cas limites, [`notifications.md`](docs/notifications.md) pour les notifications — ce qui part, à qui, quel jour, [`vocabulaire.md`](docs/vocabulaire.md) pour les mots — écran, feuille, parcours, fonctionnalité — et ce qu'ils désignent dans le code |

Clara et Paul n'ont rien à installer : tout se lit sur GitHub, et l'app se teste via TestFlight — et, à la fin du portage, via la piste de test interne du Play Store.

[![Architecture diagram of hugo-jouffre/memo-book](https://gitdiagram.com/hugo-jouffre/memo-book/diagram.png)](https://gitdiagram.com/hugo-jouffre/memo-book?utm_source=readme&utm_medium=picture)

## Équipe

| Rôle | Personne | Responsabilité |
|---|---|---|
| Lead produit | Clara | Specs, design, tenue du board de tickets |
| Lead technique | Hugo | Pilote les sessions Claude Code, build et publication TestFlight et Play Console |
| QA | Paul | Tests et remontée de bugs via TestFlight et le test interne du Play Store |
| Développement | Claude | Code, documentation technique, audits |

Le repo GitHub est la source de vérité du projet. Clara et Paul n'ont besoin ni d'Xcode ni d'Android Studio : ils lisent le code sur GitHub et testent l'app via TestFlight sur iPhone. Les builds et l'envoi TestFlight passent par le Mac de Hugo.

## Stack technique

> Décisions d'architecture prises en Phase 2 du projet (voir [Roadmap](#roadmap) ci-dessous) — certaines sont encore en cours de validation.

- **UI** : SwiftUI, architecture **MVVM** avec `@Observable`
- **Concurrence** : Swift Concurrency (async/await), Swift 6 en concurrence stricte
- **Cible** : iOS 17 minimum
- **Xcode** : **26.6**, version de référence partagée par toute l'équipe. En changer se décide ensemble : une autre toolchain modifie les règles de concurrence stricte et casse le build d'une machine à l'autre
- **Projet Xcode** : généré par **XcodeGen** depuis `ios/project.yml`. Le `.xcodeproj` n'est pas versionné — pas de conflit Git sur le pbxproj, et la structure du projet reste lisible en revue de code
- **Android** : Kotlin et Jetpack Compose, Android 8.0+ (API 26), les mêmes modules et les mêmes noms de fichiers que l'app iOS — conventions dans [`android/CLAUDE.md`](android/CLAUDE.md). AGP, Kotlin et Gradle sont figés dans `android/gradle/` : on en change ensemble, comme d'Xcode
- **Backend** : ✅ **tranché — Node/TypeScript (Fastify) + PostgreSQL**, plutôt que Supabase ou Firebase. Le pipeline enchaîne des tâches longues (transcription d'un vocal, appel LLM, génération PDF) qui demandent une vraie file d'attente avec reprise sur échec ; c'est ce qu'un BaaS rend le plus pénible. La file est adossée à Postgres (pg-boss) : rien de plus à opérer
- **Transcription** : API OpenAI (`gpt-4o-transcribe`), langue forcée en français. Hybride avec le framework Speech d'Apple encore possible plus tard
- **Rédaction** : API Anthropic (`claude-opus-5-6`), pilotée par `agents/agent-transcription.md`. Passe distincte de la mise en page : le texte est écrit souvenir par souvenir et relu par l'utilisateur avant d'entrer dans le carnet
- **Conversation** : API Anthropic (`claude-opus-5-6`), pilotée par `agents/agent-conversation.md`. C'est MEMO, dans le chat : il écoute, reformule, pose **une** question et classe ce qu'on lui dit. Un moteur de règles répond à sa place quand il se tait — le fil n'est jamais muet ([`docs/conversation.md`](docs/conversation.md))
- **Génération de PDF** : APITemplate, sur le template de `MemoBook Generator/templates/travel-journal/`
- **Paiements** : StoreKit 2 pour l'abonnement mensuel (4,99 €, récit illimité ; sans lui, chaque voyage raconte 5 minutes par jour) ; Stripe pour le carnet imprimé et la cagnotte — voir [`docs/paiements.md`](docs/paiements.md). Sur Android, Google Play Billing vendra le même abonnement (lot B4 de [`docs/android.md`](docs/android.md))
- **CI** : GitHub Actions — typecheck, lint et tests du back-end à chaque PR (`.github/workflows/ci-backend.yml`), compilation et tests de l'app iOS sur un runner macOS (`.github/workflows/ci-ios.yml`), et de l'app Android sur Linux (`.github/workflows/ci-android.yml`). La CI iOS compile en Debug seulement : une archive Release peut casser sur du code qu'elle n'a jamais vu. La CI Android compile les deux, pour cette raison

Les clés API (OpenAI, APITemplate, etc.) ne vivent **jamais** dans l'app ni dans ce repo — uniquement côté serveur.

## Fonctionnalités (V1)

Développement module par module, chaque module = une branche, une PR, un ticket, une session de QA :

1. **Onboarding** — présentation du concept, demande de permission micro au bon moment — 🔄 *écran d'entrée, mot des fondateurs et dernières questions en place*
2. **Authentification** — Sign in with Apple, Google, e-mail et mot de passe, suppression de compte — 🔄 *en place ; reste la délivrabilité des e-mails (T204)*
3. **Enregistrement audio** — cœur de l'app : forme d'onde en temps réel, sauvegarde locale immédiate, reprise après crash — 🔄 *socle posé : capture, forme d'onde, upload. Reste la sauvegarde locale et la reprise après crash*
4. **Gestion des souvenirs** — liste, lecture, transcription, édition, synchronisation en arrière-plan — 🔄 *socle posé : liste, transcription, statuts. Reste l'édition et la synchro en arrière-plan*
5. **Génération et visualisation du carnet** — composition, génération serveur, prévisualisation PDF — 🔄 *socle posé, de bout en bout*
6. **Partage et export** — export PDF, lien de partage, sauvegarde dans Fichiers — 🔄 *partage du PDF en place*
7. **Paywall et achats intégrés** — StoreKit 2, abonnement mensuel, crédit du jour — 🔄 *en place dans l'app et sur le serveur ; reste le produit mensuel dans App Store Connect (T250)*
8. **Réglages et compte** — profil, abonnement, confidentialité, suppression de compte — 🔄 *en place ; tickets ouverts dans `docs/ui-development.md`*

## Roadmap

Développement mené en 8 phases avec Claude Code :

| Phase | Contenu | Statut |
|---|---|---|
| 0 · Prérequis | Environnement, repo GitHub, identifiants | ✅ Fait |
| 1 · Cadrage et design | Specs, user stories, Figma, prototypes | 🔄 En cours |
| 2 · Architecture | SwiftUI/MVVM, backend, transcription, paiements, modèle de données | 🔄 En cours |
| 3 · Setup Xcode | Projet, design system, navigation, secrets, CI | 🔄 En cours |
| 4 · Fonctionnalités | Les 8 modules de la V1 | 🔄 En cours |
| 5 · Backend et intégrations | OpenAI, APITemplate, push, analytics | 🔄 En cours |
| 6 · Tests et TestFlight | Tests auto, QA, beta élargie | ⏳ À venir |
| 7 · App Store | Fiche, conformité, soumission, lancement | ⏳ À venir |

### Où on en est

Le **cœur produit** est posé de bout en bout : on enregistre un vocal, il est transcrit,
structuré en carnet, et le PDF est généré. C'est le chemin critique de l'app — le reste
s'accroche autour.

Autour, les écrans de la V1 sont en place : entrée et comptes, accueil, conversation
avec MEMO, réglages et personnalisations du carnet, couvertures, paywall et crédit du jour,
profil, commande et cagnotte. Ce qui **attend encore une réponse** — écran par écran — est
dans [`docs/ui-development.md`](docs/ui-development.md).

### Android

Le portage a commencé le 21/10/2026 : l'app Android fera tout ce que fait
l'app iOS, sur le même serveur, la même base et les mêmes comptes. Dix phases
côté app (A0 à A9), six lots côté serveur (B1 à B6), et la liste de parité
écran par écran : [`docs/android.md`](docs/android.md).

## Workflow Git

- Le code vit sur `main`, branche **protégée**
- Une branche `feature/*` par ticket, **PR obligatoire** avant merge
- CI GitHub Actions : vérification de compilation à chaque PR
- Tout travail passe par un ticket (base "Tickets · App iOS MemoBook" dans Notion)

## Sécurité et vie privée

Les données vocales sont des données personnelles (RGPD) :
- Consentement micro explicite, demandé au bon moment (pas pendant l'onboarding)
- Suppression de compte obligatoire (guideline Apple 5.1.1) ; Google Play exige en plus une page web pour la demander (lot B6 de [`docs/android.md`](docs/android.md))
- Clés API et secrets jamais commités dans ce repo
- Une revue sécurité/RGPD par un développeur externe est recommandée avant le lancement

## Documentation

- [`docs/ui-development.md`](docs/ui-development.md) — **les règles des écrans** (R1 à
  R12) et **ce qui reste à régler** : les tickets ouverts écran par écran, et la dernière
  recette. À lire avant de toucher à un écran. Les fiches écran, lots et décisions passées
  sont dans [`docs/archive/ui-development-journal.md`](docs/archive/ui-development-journal.md)
- [`docs/vocabulaire.md`](docs/vocabulaire.md) — **le vocabulaire** : comment on nomme les
  pages, écrans, feuilles, étapes, parcours, fonctionnalités, lots… en français, en anglais
  et en Swift, et ce que « voyage », « carnet » et `memo` désignent selon l'endroit
- [`agents/design.md`](agents/design.md) — le design system (palette et sémantique)
- [`docs/transcription-whatsapp.md`](docs/transcription-whatsapp.md) — transcrire un
  dossier de vocaux WhatsApp en un fichier texte, depuis le terminal
  (`MemoBook Generator/transcribe-whatsapp.sh`)

La documentation technique détaillée (stack figée, conventions de code Swift, ADR, workflow Git complet) est tenue à jour dans le [Notion MemoBook](https://app.notion.com/p/MemoBook-2a3401e7bdc1805f99c7f6e8be99575e), au fil des phases du projet.
