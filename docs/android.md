# MemoBook sur Android — portage et parité

L'app Android fait **tout ce que fait l'app iOS**, sur le même serveur, la même
base, les mêmes comptes. Un voyageur passe de l'un à l'autre sans rien perdre :
ses voyages, ses vocaux, son abonnement le suivent, puisqu'ils sont au serveur.

Référence : iOS 0.1.0 (build 10), `main` à `5d46279`, le 21/10/2026. Les
conventions du code Android sont dans [`android/CLAUDE.md`](../android/CLAUDE.md).

## Ce qui reste, ce qui change

Natif, en Kotlin et Jetpack Compose, construit comme l'app iOS : mêmes modules,
même sens de dépendance, mêmes noms de fichiers. Compose reprend presque mot
pour mot les règles SwiftUI et MVVM du code iOS ; une base commune aux deux
plateformes demanderait de réécrire une app iOS déjà livrée.

| Sujet | iOS | Android | Serveur |
|---|---|---|---|
| API, comptes, base | Fastify sur Railway, jeton de session de 90 jours | la même ; `POST /v1/devices` accepte déjà `platform: "android"` | rien |
| Écrans | SwiftUI, `@Observable`, `RootView` | Compose, `ViewModel` + `StateFlow`, `RootView` | rien |
| Stockage local | Trousseau, Application Support, Caches, UserDefaults | jeton chiffré par le Keystore, `filesDir`, `cacheDir`, DataStore | rien |
| File des envois | `RecordingOutbox`, vidée au retour dans l'app | la même, vidée par WorkManager — elle survit aussi à l'arrière-plan | rien |
| Vocal | AAC 44,1 kHz mono, `.m4a`, `audio/mp4` | le même fichier, par `MediaRecorder` | rien |
| Transcription en direct, lecture à voix haute | `SFSpeechRecognizer`, `AVSpeechSynthesizer`, `fr-FR` | `SpeechRecognizer` sur l'appareil, `TextToSpeech`, `fr-FR` | rien |
| Connexion | Apple natif, SDK Google, e-mail | Google par Credential Manager, e-mail — pas d'Apple (22/10/2026) | B1 |
| Abonnement | StoreKit 2, `com.memobook.app.subscription.monthly`, 4,99 € | Google Play Billing, **même identifiant**, vérifié par le serveur | B4 |
| Carnet imprimé | Stripe PaymentSheet, Apple Pay | Stripe PaymentSheet Android, Google Pay | B5 |
| Notifications | APNs | Firebase Cloud Messaging, mêmes types et mêmes liens | B3 |
| Liens | `memobook://`, liens universels `/j/*` | `memobook://`, App Links `/j/*` (`assetlinks.json`) | B1 |
| Test et publication | TestFlight, App Store Connect | piste de test interne, Play Console, Play App Signing | — |
| CI | `ci-ios.yml`, macOS, Debug | `ci-android.yml`, Linux, Debug **et** Release | — |

**L'illimité pend du compte, pas du store** (`hasUnlimitedAccess`) : un abonné
de l'App Store est abonné sur Android, et inversement. Android ne propose pas
« S'abonner » à un compte illimité, et « Gérer » l'envoie au store qui a vendu
l'abonnement.

## Les phases

Dix semaines estimées jusqu'à la piste de test interne, en deux couloirs : les
phases de l'app (A) et les lots du serveur (B). L'app iOS et son serveur ont
mis douze semaines du premier commit (27/07) au build 10 ; le portage part
d'un produit, d'un serveur et d'un code déjà tranchés.

| Phase | Semaines | Contenu | Fini quand | Attend |
|---|---|---|---|---|
| **A0** Comptes et clés | 1–2 | Play Console ; client OAuth Android (SHA-1 debug, upload, signature Play) ; Firebase ; compte de service Play ; clé d'upload hors du dépôt ; téléphones de test ; `api.memo-book.com` tranché | chaque clé existe et est rangée avec celles d'iOS | Hugo |
| **A1** Socle | 1 | projet Gradle aux modules d'iOS, tokens, polices, adresse du serveur, CI | CI verte, l'app s'ouvre dans l'émulateur | — |
| **A2** Design system | 1–3 | les 36 composants `Brand…`, import des 178 images, tests de capture | un écran-catalogue montre chaque composant | — |
| **A3** Cœur, client, bac à sable | 2–3 | modèles, client des 72 routes, erreurs, jeton, connectivité, cache, `PreviewApi` et interrupteurs de debug | les tests Core et Networking portés passent | — |
| **A4** Comptes et entrée | 3–4 | lancement, accueil d'entrée, e-mail, Google, mot de passe oublié, dernières questions, déconnexion, suppression | les deux comptes de test entrent sur un Pixel ; l'e-mail de réinitialisation ouvre l'app | B1 |
| **A5** Le récit | 4–6 | accueil, nouveau carnet, rejoindre, création de voyage hors ligne, écran du voyage, conversation avec MEMO, enregistrement et crédit du jour, file des envois, cache | un vocal enregistré hors ligne sur Android arrive une fois dans le fil iPhone du même voyage | — |
| **A6** Le carnet | 6–7 | réglages du voyage, personnalisation, couvertures, composition, lecteur PDF, partage, galerie | un voyage donne le même PDF sur les deux | — |
| **A7** L'argent | 7–8 | paywall, abonnement Play, feuille d'abonnement, tunnel de commande Stripe et Google Pay, cartes, suivi | un achat de test sur Android rend illimité le même compte sur iPhone | B4, B5 |
| **A8** Profil, aide, notifications | 8–9 | profil et ses neuf feuilles, statistiques, export, aide, textes légaux, FCM | chacun des neuf types de notification ouvre son écran | B3 |
| **A9** Recette et Play | 9–10 | la recette iOS rejouée sur Android, fiche Play et sécurité des données (`fiche-play-store.md`), URL de suppression, test interne → fermé → production | Clara et Paul installent l'app depuis la piste interne | B6, A0 |

Le compte développeur Play est un compte **organisation**, créé le 21/10/2026 :
il est dispensé du test fermé (12 testeurs pendant 14 jours) qu'un compte
personnel neuf doit passer avant la production. Reste l'examen de Google à
chaque version.

## Les lots du serveur

Tous additifs : chaque build iOS en circulation continue de marcher. La base de
développement est celle de production — chaque migration part dans sa propre
PR, appliquée à la production par la Pre-deploy Command et à `memobook_test` à
la main.

| Lot | Ce qui change | Fichiers | Migration |
|---|---|---|---|
| **B1** Liens et Google — ✅ PR #143 ; `GOOGLE_WEB_CLIENT_ID` posé sur Railway et dans `gradle.properties` le 22/10 (client « MemoBook Backend ») ; le client Android (`com.memobook.app` + SHA-1 de debug) est créé, ceux des clés d'upload et de Play viennent avec la Play Console | `GOOGLE_WEB_CLIENT_ID` posé sur Railway (l'audience des jetons Android) ; `/.well-known/assetlinks.json` ; `/j/:code` et `/password/reset` savent mener au Play Store ou dans l'app, sans dire « iPhone » | `env.ts`, `invitePage.ts`, `passwordResetPage.ts` | non |
| ~~B2~~ Apple par le web — **abandonné** (Hugo, 22/10/2026) : pas d'entrée Apple sur Android. Le travail est gardé sur la branche `android-serveur-b2` | — | — | non |
| **B3** FCM — ✅ PR #146 (migration `20261022140000_jetons_fcm`, partie de la PR #145) ; reste le projet Firebase et ses variables Railway `FCM_SERVICE_ACCOUNT_JSON` et `FCM_PROJECT_ID`, sur `api` et `worker` (A0) | `push_tokens.provider` (apns ou fcm) ; `/v1/push-tokens` accepte un jeton FCM (`provider: "fcm"` ou `platform: "android"`) sans le passer en minuscules ; un expéditeur FCM HTTP v1 (compte de service, JWT RS256, sans SDK) derrière `PushSender`, qui choisit APNs ou FCM par jeton ; `UNREGISTERED` oublie le jeton ; `FCM_SERVICE_ACCOUNT_JSON`, `FCM_PROJECT_ID`, `npm run fcm:check`. Côté app : `FirebasePush.kt` et `MemoBookMessagingService`, sans `google-services` | `schema.prisma`, `routes/notifications.ts`, `services/apns.ts`, `services/fcm.ts` | oui |
| **B4** Google Play Billing — ✅ PR #146 (migration `20261022150000_abonnement_google_play`, partie de la PR #145) : `POST /v1/subscriptions/google-play`, `POST /v1/webhooks/google-play`, `subscription.store` et `manageUrl` au profil ; reste le compte de service Play (`GOOGLE_PLAY_SERVICE_ACCOUNT_JSON`) et l'abonnement Pub/Sub (`GOOGLE_PLAY_PUSH_AUDIENCE` + `GOOGLE_PLAY_PUSH_SERVICE_ACCOUNT`, ou `GOOGLE_PLAY_WEBHOOK_SECRET`) (A0) | le fournisseur `google_play` ; la route d'achat qui vérifie et **acquitte** le jeton ; le webhook des notifications temps réel ; résiliation, sérialiseurs et rappels selon le store | `schema.prisma`, `services/googlePlay.ts`, `routes/profile.ts`, `appSerializers.ts`, `subscriptionCatalog.ts` | oui |
| **B5** Google Pay et plateforme — ✅ PR #146 ; reste `GOOGLE_PAY_ENABLED=true` quand Google Pay est accepté côté Stripe et Google (A0). `X-App-Platform` est retenu sur le tour (`payload.platform`), `GOOGLE_PAY_ENABLED` → `googlePayEnabled` du ticket ; le rappel d'abonnement parle du Play Store à un abonné Play (B4) | Google Pay dans le ticket de paiement Stripe ; un en-tête `X-App-Platform` lu comme `X-Time-Zone` ; « Réglages de l'iPhone » dans le prompt de MEMO et ses appels à l'action, le lien App Store de l'e-mail de rappel | `billing.ts`, `app.ts`, `callsToAction.ts`, `conversationAnthropic.ts`, `mailer.ts` | non |
| **B6** Page de suppression — ✅ PR #143 : `/account/delete` ; reste à saisir l'URL dans la Play Console (A9) | une page publique pour demander la suppression d'un compte par e-mail, que Google Play exige de toute app qui crée des comptes | à côté de `dataExportPage.ts` | non |

Côté app, B4 rend aussi indépendant du store ce qui ne connaît qu'Apple :
`Subscription.managedByAppStore` (dire quel store tient l'abonnement), les états
`Grace` et `isInBillingRetry` (calqués sur le réessai d'Apple), et
`applePayMerchantId` dans `PaymentIntentTicket` et `OrderPayment` (B5).

**Les textes légaux : une seule version** (Clara, 02/11/2026). Les CGU
(chapitre 5), la politique de confidentialité (2.6 et 3) et trois réponses de
la FAQ parlaient de l'App Store et de l'iPhone. Elles nomment désormais les
deux stores dans la même phrase — « sur Android… sur iPhone… » — et les
fichiers Kotlin et Swift portent **mot pour mot** le même texte.
`StoreNeutralTextsTest.kt` et `StoreNeutralTextsTests.swift` tiennent la règle
des deux côtés. memo-book.com publie ce texte-là, et lui seul.

`POST /v1/profile/subscription/cancel` ne coupe plus localement un abonnement
Google Play (B4) : il note la raison, comme pour StoreKit, et la résiliation se
fait dans le Play Store (`subscription.manageUrl`).

## La liste de parité

Écran par écran, dans l'ordre des phases. ✅ porté et testé sur la JVM, vu
dans l'émulateur sur le jeu d'essai · 🔄 en cours · 🔶 porté, mais attend une
clé ou un geste hors du dépôt · ⏳ à faire. **Rien n'est encore vérifié sur un
vrai téléphone, ni contre le serveur.**
Les noms sont ceux du code iOS (`ios/Modules/Sources/MemoBookFeature`) ; le
fichier Kotlin porte le même.

### Socle (A1)

| iOS | Android | État |
|---|---|---|
| `APIConfiguration` et ses tests | `ApiConfiguration` — l'émulateur vise `10.0.2.2`, un téléphone retombe sur la production | ✅ |
| `NotificationLink`, `InviteLink`, `PasswordResetLink` | les trois lecteurs de liens, dans `:core`, et leurs tests | ✅ |
| `Tokens.swift`, `BrandFonts` | `Tokens.kt`, `BrandFonts.kt`, les six polices | ✅ |
| `StoreKitCatalog` | `PlayCatalog` — le même identifiant de produit | ✅ |
| Format du vocal (`AudioRecorder`) | `VoiceNoteFormat` | ✅ |
| `Onboarding/LaunchView` | le M s'écrit sur la courbe de la marque (`BrandMarkBackdrop`), vérifié dans l'émulateur | ✅ |
| Icône `AppIcon.icon` | icône adaptative, M crème sur vert, monochrome pour Android 13+ | ✅ |
| `ci-ios.yml` | `ci-android.yml` | ✅ |

### Design system (A2)

44 des 45 fichiers de `MemoBookDesign` — tous sauf `BrandNavigation` —, chacun sous le même nom dans
`android/design`. L'écran-catalogue (`make run ARGS="--ez designCatalogue true"`)
les montre tous, et chaque preview est une capture de référence que la CI compare.

| iOS | Android | État |
|---|---|---|
| `Tokens.swift`, `BrandFonts` | `Tokens.kt`, `BrandFonts.kt` ; l'interlettrage posé là où iOS le pose, pas partout | ✅ |
| Le catalogue d'images (178) | `make assets` : VectorDrawables et images depuis `MemoBookAssets.xcassets` ; deux tests les chargent toutes | ✅ |
| `BrandButton`, `ErrorBanner`, `BrandTagPill` (et la jauge, la carte en pointillés), `BrandSkeleton`, `BrandIconBadge`, `BrandFooterScrim`, `LucideIcon` | portés | ✅ |
| `BrandRowGroup`, `BrandOptionGroup`, `BrandDisclosureCard`, `BrandToggleCard`, `BrandSegmentedPicker`, `BrandNotice`, `BrandLimitBanner`, `BrandSlider`, `BrandGauge`, `BrandStepper` | portés ; l'interrupteur d'iOS redessiné (`BrandSwitch`) | ✅ |
| `BrandSheet`, `BrandTextField`, `BrandTextBox`, `KeyboardDismissBar`, `BrandSearchField`, `BrandCountryField`, `BrandDateField`, `BrandRangeCalendar` | portés ; la feuille se présente par `BrandSheetHost`, et se referme au glissé (poignée ou contenu), au voile, au retour | ✅ |
| `BrandMark`, `BrandMarkBackdrop`, `BrandBackdrop`, `BrandStrokes`, `BrandChatBubble`, `BrandWaveform`, `RecordButton`, `BrandScreenHeader`, `BrandSwipeDrawer`, `BrandRefreshFlash`, `BrandComingSoon`, `BrandStatusBarScrim`, `BrandFilterChip`, `BrandAvatar`, `ScrollOffsetReader` | portés ; le tiroir glisse sans voler le défilement vertical, TalkBack y trouve ses actions | ✅ |
| `DeviceScreen`, `brandScrollWithoutBounce`, `brandHorizontalFade` | portés — le rayon des coins vient d'Android, qui le donne | ✅ |
| L'app en français sur un téléphone réglé dans une autre langue | `FrenchLocale` : la langue française, la région du téléphone | ✅ |

**À vérifier sur un vrai téléphone, à côté de l'iPhone :** TalkBack sur les
champs de saisie (l'intitulé est sur un nœud voisin de la zone de saisie, et
non sur elle : il peut s'annoncer en deux temps) ; le voile (40 %), la durée
(400 ms) et le seuil de fermeture de la feuille ; l'interrupteur aux mesures
d'iOS 26 plutôt que d'avant ; l'éclairci à 70 % des boutons nus sous le doigt.
Et une règle à trancher : les jours hors plage du calendrier et un champ
« Pays » sans liste sont désactivés, comme sur iOS, quand la règle de la maison
voudrait qu'ils pâlissent et s'expliquent.

### Cœur et bac à sable (A3)

Les 44 fichiers de `MemoBookCore` et les 9 de `MemoBookNetworking`, chacun sous
son nom. 380 tests sur la JVM, portés cas pour cas des suites iOS.

| iOS | Android | État |
|---|---|---|
| Modèles de `MemoBookCore` et leur décodage (états inconnus tolérés) | `kotlinx.serialization` ; un état inconnu devient `Unknown(raw)` (`RawValueSerializer`), les `decodeIfPresent ?? défaut` d'iOS des sérialiseurs dédiés | ✅ |
| Textes : `ChatCopy`, `BookCopy`, `OrderCopy`, CGU, confidentialité, FAQ, aide | recopiés **à la main** depuis le Swift, qui fait foi. Comparés chaîne à chaîne par un test : `ChatCopy` par `ChatCopyParityTest` (110 constantes, qui lit les deux fichiers sur le disque ; les divergences voulues sont nommées dans `DELIBERATE_DIVERGENCES`), les textes légaux par `StoreNeutralTextsTest`. ⚠️ `BookCopy`, `OrderCopy`, la FAQ et l'aide **ne sont pas encore sous test** : une dérive y passe inaperçue, comme la mention de confidentialité pendant treize jours | 🔶 |
| `MemoBookAPIClient` : les routes, `APIError` et ses messages en français | `MemoBookApiClient` (OkHttp, coroutines annulables), `ApiError` ; la bascule vers l'adresse de secours ; `platform: "android"` à l'enregistrement de l'appareil | ✅ |
| `TokenStore`, `Connectivity`, `NetworkLog` | interfaces pures ; `KeystoreTokenStore` (AES-GCM, clé dans l'AndroidKeyStore), `AndroidConnectivity`, `AndroidLogSink` — **compilés par la CI seulement** | ✅ |
| `ContentCache`, `CachedSource`, `SessionRestore` | les mêmes, dans `cacheDir` ; l'empreinte des voyages est celle d'iOS | ✅ |
| `PreviewAPI`, `SandboxPersona`, `SandboxCredit`, les jeux d'essai | `PreviewSupport.kt`, `SandboxPersona.kt`, un `…Fixtures.kt` par écran ; `HomeFeed.fixture` s'écrit pareil | ✅ |
| Interrupteurs `-previewSignedIn`, `-openOrder`, `-composeBook`, `-lastQuestions`, `-resetOnboarding` | extras de lancement du même nom (`LaunchSwitches`), lus en Debug seulement | ✅ |
| `AppDependencies`, `RootView` | `AppDependencies` assemblé à la première activité, les fabriques en fonctions d'extension par écran ; `RootView` et ses deux piles en Navigation 3, routes et intentions dans `Navigation.kt` | ✅ |

`ApiError.developerDiagnostics` est posé par l'app en Debug.
`BookCustomisationPreviewManifest.kt` est une recopie de la table Swift : la
régénérer avec elle (deux tests le vérifient).

### Comptes et entrée (A4)

| iOS | État |
|---|---|
| `SessionRestore`, `LaunchView` animé | ✅ |
| `WelcomeView` et les carnets d'exemple | ✅ |
| `AuthView` (inscription, connexion), `SocialCompletionView` | ✅ |
| Google par Credential Manager — bouton masqué tant que `memobook.googleWebClientId` est vide (A0, B1) | 🔶 |
| Pas d'Apple sur Android (22/10/2026) : un compte ouvert par Apple sur l'iPhone entre par « Mot de passe oublié » | ✅ |
| `PasswordRecoverySheet`, `PasswordResetView` et le lien de l'e-mail (`memobook://` et App Link `/password/reset`) | ✅ |
| `LastQuestionsView` | ✅ |
| Déconnexion, `DeleteAccountSheet` | ✅ |

### Le récit (A5)

| iOS | État |
|---|---|
| `HomeView` : cartes, tiroir d'actions, micro, boîte hors ligne, alerte de fin de voyage (seulement pour un abonnement Google Play) | ✅ |
| `NewNotebookSheet` et son second temps `JoinTripStep` (Polarsteps reste « à venir ») | ✅ |
| `TripCreationView` : six étapes, création hors ligne, code d'accès, invitation par la feuille de partage | ✅ |
| `TripHomeView` : en-tête, étapes, validation, suppression d'étape | ✅ |
| `ChatView` : texte, vocal, photos, suggestions, appels à l'action, lecture à voix haute, photo plein écran, contexte du voyage, fil hors ligne | ✅ — **le menu d'un appui long** est arrivé le 30/11 (T321), voir plus bas |
| `RecordingSheet` : forme d'onde, pause, crédit du jour (30 s, 5 s, zéro) — **forme d'onde seule**, sans transcription en direct (voir les risques) | ✅ |
| `RecordingOutbox`, `PendingRecordingStore`, `PendingTripStore`, vidés aussi app fermée par WorkManager | ✅ |
| `PhotoFlow` : sélecteur de photos du système (sans permission), appareil photo | ✅ |

### Le carnet (A6)

| iOS | État |
|---|---|
| `TripSettingsView` et ses feuilles (dates, rythme, notifications, thème, co-voyageurs, suppression) | ✅ |
| `DailyCreditSheet`, `PageTargetChangeSheet`, `PageTargetReachSheet` | ✅ |
| `BookCustomisationView` : ratio, pages, décorations, typos, extras, aperçus de personnalisation (images du bucket public, par Coil) | ✅ |
| `CoversView`, `CoverCarouselView`, `CoverTextsView`, `CoverStatsSheet` — un seul modèle pour les quatre écrans | ✅ |
| `BookPreviewFlowView` : composition, lecteur PDF (`PdfRenderer`), plein écran | ✅ |
| `ShareBookSheet` (PDF, lien, WhatsApp), `FoundersNoteSheet` | ✅ |
| `GalleryView` | ✅ |

### L'argent (A7)

| iOS | État |
|---|---|
| `PaywallView` (premier passage, retour), `BookPreviewSheet` par-dessus | ✅ |
| Achat de l'abonnement par Google Play Billing, restauration, achats non livrés — la remise au serveur (`POST /v1/subscriptions/google-play`) existe (B4) ; reste à activer le produit dans la Play Console, et le compte de service qui laisse le serveur lire l'achat | 🔶 |
| `SubscriptionSheet` : actuel, continuer, raison, fin — et « Gérer » vers le store qui l'a vendu (Google Play, ou le renvoi vers l'iPhone pour l'App Store), lu sur `subscription.store` et `subscription.manageUrl` du serveur (B4), la lecture d'avant en repli | ✅ |
| `OrderView` : sept étapes, feuille Stripe, reprise d'un paiement abandonné, `OrderWhatsAppSheet` | ✅ |
| Google Pay dans la feuille Stripe — piloté par le serveur (`googlePayEnabled` du ticket, `GOOGLE_PAY_ENABLED`, B5) ; éteint tant que l'accès production Google Pay manque | 🔶 |
| Moyens de paiement enregistrés (CustomerSheet de Stripe) | ✅ |

### Profil, aide, notifications (A8)

| iOS | État |
|---|---|
| `ProfileView` : nom, photo, adresse, genre, notifications du compte, mot de passe, connecteurs (à venir), suivi de commande, statistiques, export | ✅ |
| `SupportView` : FAQ, votes, formulaire | ✅ |
| `LegalDocumentView` : conditions et confidentialité | ✅ |
| Textes légaux et FAQ en version Google Play (CGU chap. 5, confidentialité 2.4 et 3, trois réponses), relus par Clara ; les versions iOS ne changent pas | 🔶 |
| Notifications : permission `POST_NOTIFICATIONS` au même moment qu'iOS, `ChatNotificationsNudge`, ouverture du bon écran, accusé d'ouverture | ✅ |
| Le jeton FCM et la notification d'un message reçu (`FirebasePush.kt`, `MemoBookMessagingService`, lot B3) : `FirebaseApp` initialisé à la main depuis `memobook.firebase.*` de `gradle.properties`, sans `google-services.json` ; message de données seulement, canal « MemoBook », toucher vers `MainActivity` avec `link` et `deliveryId`. Vides tant que le projet Firebase (A0) n'existe pas : aucun jeton ne part | 🔶 |

### Recette et publication (A9)

| Sujet | État |
|---|---|
| La recette iOS rejouée : deux comptes, petit et grand téléphone, police à 200 %, TalkBack | 🔄 premier passage le 16/11/2026, voir plus bas |
| Fiche Play en français, classification, sécurité des données : textes et réponses prêts dans [`fiche-play-store.md`](fiche-play-store.md), à saisir par Hugo | 🔶 |
| URL de suppression : `/account/delete` (PR #143) | 🔶 |
| Envoi signé sur la piste interne : `.github/workflows/play-internal.yml`, attend les cinq secrets de Hugo | 🔶 |
| Piste interne → production (pas de test fermé obligatoire pour un compte organisation) | ⏳ |

#### Le premier passage de recette — 16/11/2026

Dans l'émulateur, en français, sur le bac à sable (`--ez previewSignedIn true`).
**L'app est fidèle à iOS** : accueil, écran du voyage et conversation sont
difficiles à distinguer de leurs jumeaux, polices, ombres et bulles comprises.

| Axe | Résultat |
|---|---|
| Pixel 7 (1080 × 2400, 420 dpi), fr-FR | ✅ |
| Police à 200 % | ✅ les statistiques passent en colonne, la pastille descend sous le pays, rien ne déborde |
| Petit écran (360 × 640 dp) | ✅ tout tient, les trois statistiques restent sur une ligne |

**Les deux écarts trouvés**, tous deux cosmétiques et laissés tels quels
(Hugo, 16/11/2026) :

- **Le format des dates.** `TripFormatting.kt` écrit « 26 août – 15 sept. 2026 »
  avec des espaces autour du tiret ; le formateur de Foundation, côté iOS, rend
  « 26 août–15 sept. 2026 » sans. Écrit à la main sans comparer.
- **Les unités suivent la locale de l'appareil.** Émulateur en anglais :
  « 23 mi » au lieu de « 37 km ». Correct en français, mais l'app ne parle que
  français — un Français au téléphone anglais lira des miles. Arbitrage à
  prendre, pas un bug.

⚠️ **Ce que ce passage n'a pas couvert**, et c'est la moitié qui mord :

- **tout ce qui touche au serveur** — connexion, envoi d'un vocal, composition
  d'un carnet, paiement. Le bac à sable n'appelle rien ;
- **TalkBack**, qui demande une activation à la main dans les réglages système ;
- les écrans au-delà de la conversation : carnet, profil, tunnel de commande.

Deux fausses alertes, notées pour qui recommencera : les avatars qui se
chevauchent sur la couverture sont le motif voulu (iOS fait pareil), et un
écran entièrement vide à 200 % était la lenteur de l'émulateur — des images à
quatre secondes, aucune exception dans les journaux. **Attendre 30 secondes
avant de capturer**, sans quoi on photographie une composition en cours.

#### L'émulateur, qui n'existait pas

`make emulator` pointait vers un AVD `MemoBook_Pixel` que personne n'avait
créé. Il existe maintenant. Pour le refaire ailleurs :

```bash
sdkmanager "system-images;android-36;google_apis;arm64-v8a"
avdmanager create avd -n MemoBook_Pixel -k "system-images;android-36;google_apis;arm64-v8a"
```

⚠️ L'option `-d pixel_7` échoue (« Could not load devices from … devices.xml ») :
l'AVD se crée quand même, avec un écran par défaut. Régler à la main dans
`~/.android/avd/MemoBook_Pixel.avd/config.ini` : `hw.lcd.width=1080`,
`hw.lcd.height=2400`, `hw.lcd.density=420`.

### Textes propres à Android, à relire par Clara

Tous les textes sont recopiés du Swift, à ces exceptions près, qui nomment la
plateforme :

- « Paramètres du téléphone » / « Ouvrir les Paramètres » à la place des
  « Réglages » d'iOS (micro, photos, notifications).
- La feuille de suppression du compte, pour un abonnement Google Play :
  « Ton abonnement, lui, se résilie dans le Play Store : supprimer ton compte
  ne l’arrête pas, pense à le couper dans Play Store › Paiements et
  abonnements › Abonnements. »
- La feuille d'abonnement, pour un abonnement pris sur iPhone : « Ton
  abonnement a été pris sur un iPhone : il se résilie chez Apple, dans les
  réglages de ton iPhone. MemoBook ne peut pas le couper depuis ce
  téléphone. » (et sa jumelle « il se réactive… ne peut pas le relancer »).
- Le prélèvement raté d'un abonnement Google Play : « Google Play réessaie /
  cesse de réessayer / ne le retentera pas », « dans ton compte Google Play ».
- Le paywall : « compte Google », « Play Store › Paiements et abonnements ›
  Abonnements » ; une erreur de vérification : « Le Play Store… ».

### Ce qui n'est pas porté, et qui mord — les photos et leur taille

> **C'est T320** (ouvert le 29/11/2026). **Le premier tiers est fait le
> 30/11/2026** ; les deux autres restent, et la table ci-dessous dit où en est
> chacun.

⚠️ **La chaîne de la taille des photos n'est portée qu'au premier maillon.**
Au constat du 26/11/2026, rien n'était porté : `galleryJpeg` rendait un JPEG
**inchangé**, donc pour le cas courant — une photo prise avec le téléphone et
choisie dans la galerie — il n'y avait aucun traitement du tout, pas même le
réencodage en qualité 85, seulement un garde-fou mémoire à 8 000 px qui ne
servait qu'aux HEIC.

| iOS | Android |
|---|---|
| T275 (19/11) : 2400 px au choix de la photo, parce que c'est ce que le serveur garde | **fait le 30/11** — `PhotoFlow.MAX_SIDE`, sur la galerie comme sur l'appareil photo |
| T295 (25/11) : ce qui **sort** de la file repasse par la même borne | absent |
| T309 (26/11) : un aperçu de 1 200 px part d'abord, la pleine définition suit | **fait le 30/11** |

⚠️ **La réduction se fait en deux temps ici, en un seul sur iOS.**
`kCGImageSourceThumbnailMaxPixelSize` sait décoder à la taille exacte ;
`inSampleSize` ne divise que par des puissances de deux, et demander 2400 px à
partir de 4032 donnerait 2016 — sous ce que le serveur garde, donc de la
matière perdue. Android décode donc au premier palier qui reste **au-dessus**
de la borne (`PhotoFlow.sampleSize`), puis met à l'échelle exactement
(`scaledSize`). Effet de bord utile : le côté décodé ne dépasse plus 4 800 px,
ce qui remplace le garde-fou mémoire d'avant.

Ce qui reste coûte encore ce qu'iOS a connu : un envoi de plusieurs
mégaoctets qui dépasse les 60 s du client, retombe dans la file et recommence.
C'est moins grave depuis le 30/11 — six photos de 12 Mpx font environ 7 Mo au
lieu de 17 — mais sans l'aperçu de T309, il n'y a toujours rien pour faire
patienter. Le serveur, lui, ne voit rien d'anormal : une photo sans
`lightweight` est traitée comme une pleine définition, ce qu'elle est.

**T320 est fini le 30/11/2026**, en trois PR. La borne de 2400 px au choix de
la photo, puis les pièces de l'aperçu, puis la bascule — ce découpage parce que
la boucle d'envoi est l'endroit où une erreur coûte des souvenirs, et qu'aucun
compilateur Kotlin ne tourne dans le conteneur qui l'écrit.

**La bascule, en un paragraphe.** `RecordingOutbox.deliver` remplace les photos
par leurs aperçus avant l'envoi (`previewingPhotos`), lit le reçu pour associer
chaque fichier au souvenir que le serveur a créé, et enfile la pleine
définition sous le genre `FullPhoto` (`queueFullPhotos`). Le vidage la monte par
`PUT /v1/entries/:id/photo` (`uploadFullPhoto`). Posé dans `deliver` et non aux
deux appelants : l'envoi immédiat et le vidage de la file y passent tous les
deux.

⚠️ **Les fiches `FullPhoto` ne comptent pas dans « ce qui attend »**, comme sur
iOS : la bulle est déjà dans le fil, son aperçu avec. Les compter ferait dire à
l'accueil que six souvenirs n'ont pas été envoyés alors qu'ils y sont tous.

🔴 **Un piège trouvé en les posant, et qui vaut d'être noté.** Dans
`RecordingOutbox.flush`, un tour que `turn()` ne sait pas reconstruire est
**effacé** (`store.remove(record)`) : c'est juste pour un fichier disparu. Mais
une fiche `FullPhoto` ne passe pas par le fil, donc `turn()` rend `null` pour
elle — et sans garde, le premier vidage aurait jeté la pleine définition de
chaque photo, sans un bruit. C'est exactement l'échec que la règle des deux
formats sur le disque décrit. Le vidage la **saute** désormais au lieu de la
supprimer : une fiche gardée est une photo récupérable, une fiche effacée ne
l'est pas.

⚠️ **Rien de tout ça n'a encore été mesuré sur un vrai téléphone.** Les
chiffres viennent d'une loi ajustée sur deux photos du dépôt, et le décodage
lui-même appartient à Android : les tests de la JVM ne couvrent que
l'arithmétique. À refaire comme le 26/11 côté iOS, une photo réelle passée
dans le vrai `PhotoFlow`.

### L'appui long sur une bulle — porté le 30/11/2026

> **C'est T321** (ouvert le 29/11/2026). Il porte T270 et T288 ensemble.
> **Fini le 30/11/2026**, en quatre tranches : déplacer et supprimer de la
> route au modèle, l'hôte — la feuille, le partage, la confirmation, le rotor
> —, les deux étoiles, puis les quatre gestes d'une fiche.

⚠️ **Le menu d'un appui long dans la conversation manque en entier**
(constaté le 26/11/2026). `ChatView` est marqué ✅ plus haut, et il l'est pour
tout le reste ; mais aucune bulle n'a de menu contextuel, et avec lui il manque
tous les gestes que T270 a posés sur iOS :

| iOS (`ChatMessageMenu.swift`) | Android |
|---|---|
| T270 (19/11) : copier, partager, « déplacer dans une autre étape », les deux étoiles de photo principale, supprimer (avec confirmation) | ✅ **le 30/11**, en entier |
| T288 (26/11) : les cinq gestes d'une fiche de MEMO — ré-analyser, modifier à la main, changer les dates, changer le nom du lieu, supprimer | ✅ **le 30/11**, en entier |

Ce que T288 a quand même porté, parce que ça ne dépend d'aucun menu :
`EntryEdit.livedDays` / `EntryEdit.place` (le contrat d'envoi, testé cas pour
cas), les deux drapeaux `TranscriptCard.livedDaysByHand` / `placeByHand` et
`TranscriptCard.situated(…)`. La route serveur, elle, est commune aux deux
apps : elle est déjà là.

⚠️ **« Il ne reste que l'hôte » était faux** (mesuré le 30/11/2026). Le manque
traversait quatre couches, pas une : `:core` n'avait ni `ChatContextStep` ni
`ChatContext.steps` ; `:networking` n'avait pas `moveChatMessage` ;
`ChatTransport` n'avait aucun des huit champs que ces gestes appellent ; et
`ChatModel` n'avait que `copy` et `edit`.

**Faite le 30/11** : la première tranche, déplacer et supprimer, de la route au
modèle — `ChatContextStep` et son libellé (aligné mot pour mot sur iOS, « Étape
3 · Trastevere »), `POST /v1/trips/:id/chat/:messageId/step` et son double de
bac à sable, `deleteMemory` et `moveMessage` sur le transport, puis `memories`,
`canDelete`, `canMove`, `destinations`, `move` et `delete` sur le modèle. Douze
cas portés de `ChatMessageMenuTests.swift`, cas pour cas.

**Seconde tranche faite le 30/11 : l'hôte.** Sur iOS, le menu d'appui long est
celui du **système** : l'aperçu de la bulle qui se soulève, le flou derrière,
le placement selon la place. Android n'a aucun équivalent qui tienne la règle
« **pas de Material** » du design system — un `DropdownMenu` en est un. Le menu
est donc **dessiné**, et Hugo a tranché sa forme le 30/11 : **une feuille par
le bas**, une `BrandSheet` et des `BrandRowGroup`, plutôt qu'un panneau collé à
la bulle. Les deux composants existent déjà, ils tiennent à toutes les tailles
de texte, et TalkBack les lit sans rien ajouter ; imiter le menu d'iOS aurait
demandé un nouveau composant de marque — placement près des bords,
débordement en texte très gros — pour une convention qui n'est pas celle d'ici.

⚠️ **C'est le seul endroit où les deux apps ne se ressemblent pas**, et c'est
écrit à l'endroit où ça diffère (`ChatMessageMenu.kt`).

Ce que la tranche pose : l'appui long sur la bulle (et non sur la rangée, dont
les deux commandes ont déjà leur geste), la feuille et ses lignes, « déplacer »
en **second temps de la même feuille** — une feuille ne s'empile pas —, la
confirmation de suppression en `BrandAlert`, la feuille de partage du système
(`ACTION_SEND`, les photos prêtées par le `FileProvider` depuis
`cache/chat-photos/`), et le **rotor d'actions de TalkBack**, où « déplacer »
se défait en une action par étape d'arrivée.

⚠️ **Une règle, trois lecteurs.** `ChatMessageMenu.gestures(…)` rend la liste
des gestes ; la feuille la dessine, le rotor la lit, les tests la vérifient. Sur
iOS la même règle vit dans le `body` de la vue et ne se teste pas sans écran :
c'est une divergence assumée, et le seul moyen d'avoir des tests ici.

**Troisième tranche faite le 30/11 : les deux étoiles.** Elles traversaient
cinq couches, pas deux routes : `PhotoAttachment` n'avait ni `isStepCover` ni
`isTripCover` dans `:core`, donc le fil ne savait même pas qu'une photo en
portait une. Posés : les deux drapeaux et leur décodage (absents d'un serveur
d'avant T270 valent « aucune étoile », ce qui est la vérité de ce serveur-là),
`setStepCoverPhoto` et `setTripCoverPhoto` dans `:networking`, les deux champs
du transport, le double du bac à sable, `electStepCover` / `electTripCover` sur
le modèle, les deux lignes du menu, et les pastilles sur les vignettes
(`ChatCoverStars.kt`).

⚠️ **L'étoile se pose avant la réponse, et se reprend si le serveur refuse.**
Le fil d'avant se garde **avant** de la poser : pris après, il rendrait
l'étoile au lieu de l'enlever quand l'appel échoue.

⚠️ **Le plein écran porte le geste pour les bulles à plusieurs photos**, comme
sur iOS : sur une bulle qui en porte quatre, « cette photo » ne veut rien dire.
`ChatPhotoViewing` a donc gagné l'identifiant de sa bulle, sans quoi le
visionneur ne pouvait ni relire la photo **vivante** ni connaître son étape.

⚠️ **L'étoile de la marque est un contour, et il n'en existe pas de pleine** —
iOS bascule là-bas entre les SF Symbols `star` et `star.fill`. Ici c'est le
rond du bouton qui le dit : vert quand la photo porte déjà une étoile, encre
translucide sinon.

**Quatrième tranche faite le 30/11 : les quatre gestes d'une fiche** (T288) —
ré-analyser, modifier à la main, changer les dates, changer le nom du lieu —
et leurs deux feuilles (`ChatFactsSheets.kt`). Les routes existaient déjà
(`updateEntry` et `retryRedaction`), et `EntryEdit.livedDays` / `.place` aussi
depuis T288 : il manquait les trois champs du transport, l'état `editedFacts`
et les cinq gestes du modèle, les deux feuilles, et les quatre lignes en tête
du menu.

⚠️ **La correction se pose avant la réponse et se reprend si le serveur
refuse**, comme les étoiles. Le serveur l'écrit **à côté** de ce que la
rédaction avait compris, puis la remonte sur l'étape — c'est l'étape que la
fiche affiche, d'où la relecture du fil après chaque enregistrement.

⚠️ **Les deux liens « revenir aux dates déduites » et « revenir au lieu
deviné » ne paraissent que là où une main est passée** : ailleurs ils ne
feraient rien, et un geste sans effet se lit comme une panne.

⚠️ **Le champ de date rend un `LocalDate`, pas un instant**, là où iOS
manipule des `Date` : c'est le jour **lu à l'écran** qui part au serveur, et le
modèle le pose au début de la journée dans le fuseau de l'appareil pour la
fiche, qui garde des `Instant`.

**T321 est fini.**

### Ce qui ne se porte pas

- `MemoList/` et `MemoDetail/` : plus aucune route n'y mène sur iOS — et avec
  eux `StatusBadge` et `EmptyStateView`, qu'ils sont seuls à employer.
- `BrandNavigation` : il rend sur iOS le glissé de retour qu'une barre masquée
  emporte ; Android a son geste de retour.
- Ce qui est « à venir » sur iOS l'est aussi sur Android, au même endroit :
  l'import Polarsteps, le Tricount, les six connecteurs, l'ouverture d'un carnet
  de la galerie.
- **Ce qui vit hors de l'app** (T323, T324, 02/12/2026) : `ios/Widgets/` —
  `RecordingLiveActivity` et `TellSomethingWidget` —, `RecordingActivityCenter`,
  `CurrentTripSnapshot`. Non pas parce qu'Android ne sait pas le faire, mais
  parce qu'il le fait **autrement**, et que la règle de parité s'arrête là où
  les plateformes cessent de se ressembler :

  | Sur iOS | Sur Android |
  |---|---|
  | une Live Activity dans la Dynamic Island | une notification de service au premier plan, que l'enregistrement en arrière-plan exige de toute façon |
  | une extension widget `WidgetKit` | un `AppWidgetProvider` dessiné en Glance |
  | `UIBackgroundModes: audio` | un `foregroundServiceType="microphone"` et sa permission |
  | un groupe d'app (`UserDefaults(suiteName:)`) | le même processus : un widget Android lit les `DataStore` de l'app |

  Autrement dit : **la règle se porte, pas le branchement.**
  ``RecordingActivity`` — ce que l'îlot montre, le chrono qui se déduit, la
  frise qui avance — est une règle pure de `MemoBookCore`, et elle a un jumeau
  à écrire dans `:core`. Le reste n'a pas de jumeau, et le dire ici évite de le
  chercher. ⚠️ `NotificationLink.record` **n'est pas porté** : il n'ouvre rien
  côté Android tant qu'il n'y a pas de widget pour l'émettre, et un cas mort
  dans un contrat partagé se lit comme un oubli.

## Compiler Android depuis une session cloud

**Le conteneur d'une session cloud n'a ni SDK Android ni accès au dépôt Maven
de Google**, donc Gradle n'y compilait rien : chaque ticket Android partait à
la CI sans avoir été compilé une fois. Réglé le 30/11/2026, en deux pièces
posées sur l'environnement cloud **memo-book** (personnel, pour ce dépôt) :

1. **`dl.google.com` est autorisé** sur son réseau. C'est le seul hôte qui
   manquait : `maven.google.com` redirige vers lui, et Maven Central comme le
   portail de plugins Gradle passaient déjà.
2. **Un script de démarrage** installe le SDK dans `/opt/android-sdk` —
   `cmdline-tools`, `platform-tools`, `platforms;android-37.0`,
   `build-tools;37.0.0` — et écrit `android/local.properties`. Il ne refait
   rien si le SDK est déjà là.

⚠️ **`compileSdk = 37` se sert du paquet `platforms;android-37.0`**, avec sa
version mineure : `platforms;android-37` n'existe pas, et `sdkmanager` répond
« Failed to find package » sans autre explication.

⚠️ **Le conteneur démarre en locale POSIX**, et Roborazzi y échoue sur les
noms de fichiers accentués de ses captures (« Failed to create MD5 hash for
file: …Bandeau_de_limite_?_ses_trois_?tats… »). Ce n'est pas une régression
des images : `LANG` et `LC_ALL` sont posés à `C.UTF-8` sur l'environnement, et
en attendant qu'une session reparte dessus, préfixer la commande
(`LC_ALL=C.UTF-8 ./gradlew …`).

La ligne de la CI tourne alors en entier dans le conteneur :

```bash
LC_ALL=C.UTF-8 ./gradlew assembleDebug assembleRelease testDebugUnitTest \
  :core:test :tools:test lintDebug :design:verifyRoborazziDebug
```

Ce qui reste hors de portée : **l'émulateur**. Un écran Android se regarde
toujours sur la machine de Hugo.

## Les décisions

Validées par Clara et Hugo le 22/10/2026 :

- **L'enregistrement** : forme d'onde seule, sans transcription en direct.
- **Les mots d'Android** : « téléphone », « Paramètres du téléphone », « Play
  Store » partout où iOS dit iPhone, Réglages ou App Store (l'app et MEMO, B5).
- **La suppression du compte** : la page `/account/delete` (B6) supprime sous
  30 jours.
- **Pas d'Apple sur Android** : ni bouton ni lot B2 ; un compte Apple de
  l'iPhone entre par « Mot de passe oublié ».

## Les risques

- **Un micro, deux écoutes.** Sur iOS, la transcription en direct lit le son de
  l'enregistreur. Le `SpeechRecognizer` d'Android ouvre le micro lui-même, et
  seul Android 13+ lui laisse lire un flux fourni par l'app. Piste : enregistrer
  par `AudioRecord` et un encodeur AAC, nourrir la reconnaissance sur Android
  13+, n'afficher que la forme d'onde avant. La transcription affichée n'est
  qu'un retour visuel ; celle du serveur ne change pas. **Porté en forme
  d'onde seule** (l'option recommandée de `android-reprise.md`) ; l'interface
  du transcripteur est en place pour l'option Android 13+ si Clara la choisit
  (`SpeechTranscriber.kt` dit comment). Clara et Hugo ont validé la forme
  d'onde seule le 22/10/2026.
- **Un compte Apple de l'iPhone sur Android.** Android n'a pas d'entrée Apple :
  la personne choisit « Mot de passe oublié » avec l'adresse de son compte (le
  relais `privaterelay.appleid.com` si elle l'a masquée : il transfère
  l'e-mail), et le serveur l'envoie même à un compte sans mot de passe
  (`services/passwordReset.ts`). À vérifier en A4 avec un compte Apple masqué.
- **Payer deux fois.** Voir plus haut : Android masque « S'abonner » à tout
  compte illimité, quel que soit le store.
- **Material contre le papier.** Les composants Material tirent les écrans hors
  de la marque. Les écrans n'emploient que des `Brand…`.
- **Deux apps qui divergent.** Chaque lot iOS fusionné après aujourd'hui creuse
  l'écart. Les PR portent les étiquettes `ios`, `android`, `backend`, et disent
  ce que l'autre plateforme doit reprendre ; cette liste en garde la trace.
