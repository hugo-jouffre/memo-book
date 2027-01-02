import Foundation

// Tout ce que le chat écrit : les libellés de l'interface **et** les phrases de
// MEMO, dans un seul fichier.
//
// Les deux ensemble, et non deux fichiers, parce que la frontière ne tient pas :
// « Ça me convient » est un libellé de puce que le voyageur envoie comme
// message, et « Retranscription du contexte » est un titre de fiche que le
// répondeur produit. Un seul endroit, donc, pour que la voix de MEMO se relise
// d'un trait — et pour que R8 (« tous les libellés passent par des constantes
// localisables ») ait un endroit unique à tenir.
//
// **Les conventions typographiques de l'app**, vérifiées dans les écrans déjà
// livrés : apostrophe typographique `’` (U+2019) partout, espace simple avant
// `?` et `!`, points de suspension `…` (U+2026).
//
// Les deux coquilles de la maquette dans ``opening`` — « pourrais tu » sans
// trait d'union, « tous le long » — sont **corrigées** dans l'app (Hugo,
// 17/09/2026, T49) ; Figma reste à reprendre.
//
// Le vouvoiement de ``greetingMessage``, lui, est **corrigé** : Hugo a tranché
// (D9), et R9 l'emportait de toute façon sur R8 pour cette phrase.
public enum ChatCopy {

    // MARK: - Le petit livre, et la bannière qu'il remplace

    /// **Le petit livre qui dépasse du bord** (T297, Hugo, 28/11/2026) : ce
    /// que VoiceOver lit à sa place, et l'étiquette de sa couverture à venir.
    ///
    /// La capsule « Ton carnet prend forme » lui a laissé la place — deux
    /// portes vers le même écran à vingt points l'une de l'autre se lisent
    /// comme une seule. Son titre reste ici : c'est lui que VoiceOver annonce
    /// sur le livre, et le mot est juste.
    public enum BookDoor {
        /// Ce que l'étiquette dit tant que la couverture n'est pas là. Elle
        /// décompte, et disparaît d'elle-même à l'arrivée de la photo.
        public static func coverAfter(steps: Int) -> String {
            steps <= 1
                ? "Ta couverture après une étape avec photos"
                : "Ta couverture après \(steps) étapes avec photos"
        }

        /// Le livre nu, pour VoiceOver : il mène au carnet quand même.
        public static let bareBook = "Ton carnet, sans couverture pour l’instant"
    }

    /// « Votre Carnet » dans la maquette : tutoyé, comme tout le reste (R9).
    public static let previewTitle = "Ton carnet prend forme"

    /// « 5 Souvenirs - 10 pages composées ».
    ///
    /// ⚠️ Le S majuscule de « Souvenirs » et le tiret entouré d'espaces sont
    /// ceux de la maquette (R8). Les pluriels, en revanche, sont accordés : la
    /// maquette ne montre qu'un carnet bien rempli, et « 1 Souvenirs » se verrait
    /// au premier lancement.
    public static func previewSubtitle(memories: Int, pages: Int) -> String {
        let souvenirs = memories == 1 ? "1 Souvenir" : "\(memories) Souvenirs"
        let composed = pages == 1 ? "1 page composée" : "\(pages) pages composées"
        return "\(souvenirs) - \(composed)"
    }

    // MARK: - Hors ligne

    /// Le fil s'est ouvert sans le serveur — voir `ChatModel.isOffline`. Même
    /// phrase que la boîte de l'accueil, et le même gras : ce qui est garanti
    /// malgré la panne.
    public static let offline =
        "Tu sembles hors ligne. **Ce que tu racontes est gardé sur ton téléphone**, et partira dès ta reconnexion."

    /// Au-dessus de la barre d'envoi, dès qu'un message part dans la file au
    /// lieu du serveur (Hugo, 12/10/2026) : on peut continuer, rien n'est
    /// perdu, et ça partira tout seul.
    public static let queuedOffline =
        "Tu es hors ligne, mais tu peux continuer à raconter : **tes messages sont gardés sur ton téléphone**, et partiront dès que la connexion reviendra."

    // MARK: - Le serveur qui travaille (T318)

    /// **Le réseau va bien, c'est le serveur qui met du temps** (T318, Hugo,
    /// 08/11/2026 — « “Hors ligne” s'affiche après un vocal alors que le
    /// réseau va bien »).
    ///
    /// Un vocal de quatre minutes passe par la transcription puis la
    /// rédaction, et le client abandonne à 60 s : le tour retombe dans la
    /// file, exactement comme sans réseau. Les deux situations ne se disent
    /// pourtant pas pareil — l'une se répare en cherchant du réseau, l'autre
    /// en attendant.
    public static let queuedWhileServerWorks =
        "Le serveur met du temps à répondre. **Ce que tu viens de raconter est gardé sur ton téléphone**, et repart tout seul — tu peux continuer."

    /// Le même cas, mais en tête du fil : il n'a pas pu se lire, et ce n'est
    /// pas le réseau.
    public static let threadWhileServerWorks =
        "Le serveur met du temps à répondre. **Ce que tu racontes est gardé sur ton téléphone**, et partira dès qu'il aura repris."

    // MARK: - La mention de confidentialité

    /// Le premier mot du fil, en gris au-dessus de toute bulle (01/10/2026) :
    /// on y raconte des choses intimes, et il faut le savoir à l'abri.
    ///
    /// ⚠️ **« Et tes co-voyageurs », pas « toi seul ».** Sur un voyage partagé,
    /// le fil est commun — chaque bulle y porte le prénom de celui qui parle
    /// (FAQ, `ChatContext.memberCount`) —, et un fil solo le devient dès
    /// qu'on invite quelqu'un. La phrase reste vraie dans les deux cas.
    /// **Deux phrases, deux lignes** (Hugo, 28/10/2026). Elles tenaient dans
    /// une seule, séparées par un deux-points : la seconde — qui dit *qui*
    /// peut lire — se perdait au milieu de la première. Le cadenas se pose
    /// au-dessus des deux (``ChatPrivacyNote``).
    public static let privacyNote = "Ta conversation est privée."

    /// La seconde ligne, sous ``privacyNote``.
    public static let privacyNoteDetail = "Seuls toi et tes co-voyageurs pouvez la lire."

    // MARK: - L'accueil d'une conversation vide

    /// « Nouveau voyage à Rome ! 🇮🇹 » — le drapeau vient de ``Destination/flag``,
    /// jamais d'un emoji écrit en dur.
    public static func greetingTitle(place: String, flag: String?) -> String {
        let title = "Nouveau voyage à \(place) !"
        return flag.map { "\(title) \($0)" } ?? title
    }

    /// Le voyage n'a pas de destination nommée. La maquette ne le dessine pas —
    /// écart signalé dans la fiche écran.
    public static let greetingTitleWithoutPlace = "Nouveau carnet de voyage !"

    /// La maquette vouvoyait sur la dernière phrase (« Comment souhaitez-vous
    /// commencer aujourd’hui ? ») au milieu d'un paragraphe qui tutoie.
    /// **Corrigé sur arbitrage de Hugo** (D9) : R9 ne souffre pas d'exception,
    /// et la phrase se contredisait elle-même. À reprendre dans Figma.
    public static let greetingMessage = """
        Je suis là pour transformer tes anecdotes, photos et enregistrements \
        vocaux en un magnifique récit structuré. Comment souhaites-tu \
        commencer aujourd’hui ?
        """

    // MARK: - L'ouverture de MEMO

    /// La première bulle blanche, celle que la maquette dessine en entier.
    ///
    /// Deux coquilles de la maquette corrigées ici (T49) : « pourrais-tu » et
    /// « tout le long ».
    public static let opening = """
        Bonjour 👋
        Je suis MEMO, ton assistant pour t’aider à construire ton carnet de voyage.

        Je suis là pour transformer ce que tu me racontes en un récit fluide.

        Je m’adapte à ton style : tu peux me dicter ta journée, ta semaine, ton \
        expérience à l’oral ou l’écrire, comme tu préfères.

        Avant de commencer pourrais-tu me faire un contexte global de ton \
        voyage ? Cela m’aidera à garder de la cohérence tout le long du récit.
        """

    /// La réponse à « Je te raconte le contexte de mon voyage » — au caractère
    /// près de `tripContext.ts` (`CONTEXT_INVITATION`).
    public static let contextInvitation =
        "Avec plaisir ! Raconte-moi ton voyage comme à un ami : d’où tu pars, à combien vous " +
        "êtes et leurs prénoms, les dates, et quel genre de voyage c’est. À l’oral ou au " +
        "clavier, comme tu préfères."

    /// La réponse à « Commencer mon carnet » : une invitation à raconter, sans
    /// reproposer les puces d'ouverture à qui vient de commencer.
    public static let openingWithoutPrompt =
        "Raconte-moi ta journée, à l’oral ou au clavier. Je m’occupe du reste."

    // MARK: - La fiche de retranscription

    /// L'intitulé d'une fiche que le serveur n'a pas numérotée (jeu d'essai,
    /// moteur local). Le vrai fil dit « Retranscription étape 2 » —
    /// `transcriptTitle` dans `backend/src/services/conversationCopy.ts`.
    public static let transcriptTitle = "Retranscription étape 1"

    /// La mention « généré par IA » qu'exige `docs/reglages-utilisateur.md`.
    public static let transcriptFootnote = "Texte proposé par MEMO — tu peux le corriger."

    /// La fiche s'affiche avec ce qu'on sait (date, lieu, durée) même sans
    /// récit : on ne cache pas une fiche réelle derrière une attente.
    public static let transcriptPending = "J’écoute ton vocal…"

    /// Le brut est arrivé, la rédaction écrit : seul dans sa petite bulle la
    /// première fois (T335), au-dessus du texte en gris quand on réécrit une
    /// fiche déjà lue (`docs/conversation.md` § 5).
    public static let transcriptWriting = "Je rédige…"

    /// **La transcription a échoué** : il n'y a rien à lire. C'est la seule
    /// panne de la fiche qui mérite du rouge.
    public static let transcriptFailed =
        "Je n’ai pas réussi à écouter ce vocal. Tu peux l’écrire à la main, ou le réenregistrer."

    /// **La rédaction a échoué, pas la transcription** (Hugo, 04/11/2026).
    ///
    /// Les deux cas tenaient dans la même phrase rouge, et la fiche disait
    /// « Je n'ai pas réussi à finir cette fiche » au-dessus d'un texte
    /// complet : alarmant, et faux. Ici le mot-pour-mot est là, et c'est lui
    /// qui part dans le carnet — rien n'est perdu, il manque la mise en
    /// forme. Ton neutre, donc, et « Ré-analyser » juste en dessous
    /// (``Transcript/reanalyse``) pour la redemander.
    public static let transcriptUnwritten =
        "Je n’ai pas réussi à mettre ton vocal en forme. Voici ce que tu as dit, mot pour mot — tu peux le garder, le corriger, ou me faire réessayer."

    /// **Les deux versions d'un souvenir** (Hugo, 28/10/2026) : ce que MEMO a
    /// rédigé, et ce qu'on a dit mot pour mot. La fiche passe de l'une à
    /// l'autre ; c'est le seul moyen de voir si l'IA a inventé ou perdu
    /// quelque chose.
    public enum Transcript {
        /// Le texte rédigé — celui qui part au carnet par défaut.
        public static let written = "Rédigé"

        /// La transcription littérale, mot pour mot.
        public static let raw = "Mot pour mot"

        /// Garder **celle qu'on regarde** pour le carnet.
        public static let keepThisOne = "Garder celle-ci"

        /// Redemander une rédaction : l'IA relit le vocal et en tire
        /// généralement une version plus complète.
        public static let reanalyse = "Ré-analyser"

        /// Ce que le carnet imprimera, dit sous la bascule — sans quoi
        /// regarder une version laisserait croire qu'on l'a choisie.
        public static let keepingWritten = "C’est le texte rédigé qui ira dans ton carnet."
        public static let keepingRaw = "C’est le mot pour mot qui ira dans ton carnet."
    }

    /// Ce que le voyageur « dit » en envoyant une correction au clavier : la
    /// bulle bleue d'une commande silencieuse, à laquelle MEMO accuse réception.
    public static let editedByHand = "J’ai retouché le texte à la main."

    public static let transcriptUnavailable = """
        Je n’ai pas encore la transcription de ce vocal. Tu peux me le réécrire \
        ici, ou attendre que je l’aie.
        """

    public static let seeMore = "Voir plus"
    public static let seeLess = "Voir moins"

    /// La relance qui suit une fiche remplie.
    public static let afterTranscript = """
        Voilà ce que j’ai compris de ton vocal. Je le garde tel quel pour ton \
        carnet, ou tu veux le retoucher ?
        """

    // MARK: - Les relances de MEMO, par famille
    //
    // Une famille = un signal détecté dans le message du voyageur. La priorité
    // qui les départage vit dans ``LocalMemoResponder`` ; ici, seulement les
    // mots. Chaque phrase se termine par **une** question : `agents/agent-
    // conversation.md` interdit le formulaire déguisé.

    /// Le voyageur ne veut plus répondre. « Ne jamais insister » est la règle la
    /// plus dure du contrat de l'agent.
    public static let refusal = """
        Très bien, on s’arrête là. Ce que tu m’as raconté est gardé, tu \
        reprendras quand tu voudras.
        """

    public static let acknowledged = "C’est enregistré. Ton carnet compte une étape de plus."

    public static let handingOver = """
        Je te laisse la main. Ta version fait autorité sur la mienne, je n’y \
        retouche plus.
        """

    public static let listening = "Je t’écoute. Reprends-le comme tu le dirais à quelqu’un."

    /// Les six sujets sur lesquels MEMO sait légitimement répondre, plus le
    /// repli honnête. Répondre à une question par une question est le pire des
    /// aveux : il prouve que rien n'a été lu.
    public enum Answer {
        public static let book = """
            Ton carnet se met en page tout seul à partir de ce que tu racontes. \
            Tu le relis en aperçu, et rien ne part à l’impression sans que tu \
            l’aies validé.
            """

        /// La réponse à toute question sur le prix, l'abonnement ou la limite
        /// du jour. **La même phrase que le serveur** (`ANSWERS.subscription`,
        /// `conversationCopy.ts`), au caractère près (Hugo, 03/10/2026) : elle
        /// renvoie à « Découvrir l’abonnement », la ligne que tout le monde a
        /// dans son profil — « Mon abonnement » n'existait que pour un abonné.
        public static let subscription = """
            Chaque voyage a 2 minutes de récit par jour, partagées entre les \
            co-voyageurs qui ne sont pas abonnés : l’écrit compte aussi, pas les \
            photos, et le crédit se recharge à minuit. L’abonnement, à 4,99 € par \
            mois, rend ton récit illimité ; tu le trouves dans ton profil, à \
            « Découvrir l’abonnement ».
            """

        public static let photos =
            "Ajoute tes photos quand tu veux : je les range avec le souvenir du jour."

        public static let corrections = """
            Tout se corrige. Tu relis chaque texte avant l’impression, et ta \
            version fait autorité sur la mienne.
            """

        public static let pace = """
            Je te relance au rythme réglé pour ce voyage. Tu le changes dans les \
            paramètres du voyage.
            """

        public static let unknown = """
            Je ne sais pas répondre à ça pour l’instant. Ce que je sais faire, \
            c’est écouter ton voyage et en tirer ton carnet — tu me racontes la \
            suite ?
            """
    }

    /// Une émotion difficile s'accuse **avant** toute demande, et la demande
    /// reste optionnelle.
    public static let negativeMood = [
        """
        Ça n’a pas dû être simple. Si tu veux le garder dans le carnet, \
        raconte-moi ce qui t’a remis d’aplomb.
        """,
        """
        Je note la journée telle qu’elle a été, sans l’enjoliver. Tu veux qu’on \
        s’arrête là pour aujourd’hui ?
        """,
    ]

    public static let positiveMood = """
        On sent que tu y étais. Donne-moi le détail qui rendra bien à \
        l’impression : une odeur, un bruit, une phrase que quelqu’un a dite.
        """

    /// Un message trop court : MEMO **dit** qu'il n'a pas compris, en
    /// recopiant ce qu'il a reçu, et demande la suite sans en choisir le sujet
    /// (Hugo, 08/10/2026) — le jumeau de `tooShort` dans
    /// `backend/src/services/conversationCopy.ts`.
    public static func tooShort(_ received: String) -> [String] {
        let quote = shortQuote(received)
        return [
            "« \(quote) » : c’est un peu court, je n’ai pas compris ce que tu voulais me dire. Tu peux m’en dire un peu plus ?",
            "Je n’ai pas réussi à en tirer un souvenir : « \(quote) », c’est trop court pour moi. Raconte-moi ce qui s’est passé, avec tes mots.",
        ]
    }

    /// Quarante signes au plus, les espaces resserrés.
    private static func shortQuote(_ received: String) -> String {
        let trimmed = received
            .split(whereSeparator: \.isWhitespace)
            .joined(separator: " ")
        guard trimmed.count > 40 else { return trimmed }
        return String(trimmed.prefix(39)).trimmingCharacters(in: .whitespaces) + "…"
    }

    public static let missingPlace = "Tu me dis où ça se passait ? Un quartier ou un nom de rue me suffit."

    /// Le lieu est recopié **verbatim** du message : MEMO ne complète pas un nom
    /// propre, il le répète.
    public static func foundPlace(_ place: String) -> String {
        "\(place), je note. Qu’est-ce qui t’a marqué là-bas ?"
    }

    public static let missingDate = "Ça date de quand ? Si c’était hier, je le range à la bonne journée du carnet."

    /// Première apparition d'un prénom dans le fil. **Tournure sans genre** : le
    /// moteur ne sait pas si Camille est une femme ou un homme, et un accord
    /// faux se voit immédiatement.
    public static func newPerson(_ name: String) -> String {
        "\(name) apparaît pour la première fois dans ton carnet. Tu me dis en deux mots qui c’est ?"
    }

    public static func knownPerson(_ name: String) -> String {
        "Et \(name) ? Raconte-moi ce que vous avez fait ensemble."
    }

    /// Le chiffre est recopié tel quel. MEMO ne convertit ni n'additionne : une
    /// métadonnée fausse est pire qu'absente.
    public static func figure(_ figure: String) -> String {
        "\(figure), c’est noté : ça ira dans les compteurs du voyage. Ça t’a pris combien de temps ?"
    }

    /// Des photos viennent d'arriver. MEMO recompte ce qu'il a reçu — un
    /// chiffre se recopie — et demande ce qu'on y voit : il n'a pas regardé les
    /// images, et prétendre le contraire serait inventer un fait.
    public static func photosReceived(count: Int) -> String {
        count == 1
            ? "Une photo, je la range avec le souvenir du jour. Qu’est-ce qu’on y voit ?"
            : "\(count) photos, je les range avec le souvenir du jour. Qu’est-ce qu’on y voit ?"
    }

    public static let longMessage = """
        Il y a de quoi faire deux pages là-dedans. Je découpe en deux étapes, ou \
        tu préfères que ça reste d’un seul tenant ?
        """

    /// La rotation neutre, quand aucun signal ne ressort.
    ///
    /// Les trois premières sont la rose, l'épine et la graine, que
    /// `docs/reglages-utilisateur.md` veut « demandé dans le chat, pas imprimé
    /// comme bloc à remplir » ; les quatrième et cinquième sont recopiées mot
    /// pour mot des exemples de relances d'`agents/agent-conversation.md` ; les
    /// cinq dernières les complètent.
    ///
    /// **Dix et pas cinq**, parce que c'est le nombre de soirs ternes qu'un
    /// voyage peut compter. Le moteur écarte toute relance déjà dite dans le
    /// fil et descend d'un cran : une liste trop courte le force à se répéter
    /// avant la fin de la semaine, et rien ne trahit plus vite une machine.
    public static let rotation = [
        "Le meilleur moment de ta journée, c’était lequel ?",
        "Et ce qui t’a agacé aujourd’hui, tu veux qu’on le garde ou qu’on le laisse de côté ?",
        "Qu’est-ce que tu attends le plus, pour demain ?",
        "Tu as une photo de ce moment-là, ou on en cherche une qui lui ressemble dans ta pellicule ?",
        "On regroupe ce souvenir avec la journée d’avant, ou il mérite sa propre page ?",
        "Qu’est-ce que tu as mangé, et où ? Ça donne toujours de bonnes pages.",
        "Tu as croisé quelqu’un dont tu te souviendras ?",
        "Si tu devais donner un titre à cette journée, ce serait quoi ?",
        "Qu’est-ce qui t’a surpris, par rapport à ce que tu imaginais ?",
        "Il te reste quelque chose à raconter sur aujourd’hui, ou on s’arrête là ?",
    ]

    // MARK: - Les suggestions
    //
    // Une puce n'est pas un raccourci d'interface : c'est une phrase que le
    // voyageur envoie, et la maquette la montre bien posée en bulle bleue dans
    // le fil. Ce qui change d'une intention à l'autre, c'est l'outil qu'elle
    // ouvre derrière. Deux ou trois par tour, jamais quatre, et aucune
    // ponctuation finale.

    /// La pastille et la fiche du contexte du voyage — ``ChatTripContext``.
    public enum TripContext {
        public static let title = "Contexte du voyage"
        public static let gatheringSubtitle =
            "Ce que MEMO a compris de ton voyage. Raconte-lui ce qui manque dans la conversation."
        public static let doneSubtitle =
            "Ce que MEMO sait de ton voyage. Pour corriger une ligne, dis-le-lui dans la conversation."
        public static let extrasTitle = "En plus"
        public static let missingValue = "À raconter"
        public static let accessibilityHint = "Montre ce que MEMO a compris de ton voyage"

        public static func accessibilityLabel(filled: Int, of total: Int) -> String {
            "\(title), \(filled) sur \(total)"
        }
    }

    public enum Suggest {
        // **Chaque proposition porte un émoji devant** — c'est la maquette de
        // Hugo (`3520:35958`), et il est porté à part du libellé : il ne part
        // pas dans le message envoyé, et VoiceOver ne le lit pas.

        /// Le trio de la maquette, sous une fiche qui porte du **vrai** texte.
        public static let accept = "Ça me convient"
        public static let acceptSymbol = "👌"
        public static let editByHand = "J’aimerais faire des modifications à la main"
        public static let editByHandSymbol = "✍️"
        public static let editByVoice = "J’aimerais faire des modifications à l’oral"
        public static let editByVoiceSymbol = "🎙"

        /// Sous une fiche sans récit : le trio n'a rien à valider.
        public static let rewrite = "Je te le réécris ici"
        public static let rewriteSymbol = "✍️"
        public static let recordAgain = "Je réenregistre"
        public static let recordAgainSymbol = "🎙"

        /// L'écran vide, tel que la maquette l'écrit — emoji de tête compris,
        /// porté séparément pour qu'il ne partre pas dans le message.
        public static let start = "Commencer mon carnet"
        public static let startSymbol = "🚀"

        /// **La** puce d'ouverture tant que le contexte du voyage n'est pas
        /// posé : on raconte d'où l'on part, avec qui, quand, et quel genre
        /// de voyage, avant la première étape (Paul, 28/09/2026). Au
        /// caractère près de `conversationCopy.ts`.
        public static let tellContext = "Je te raconte le contexte de mon voyage"
        public static let tellContextSymbol = "🧭"
        public static let contextLater = "Je compléterai plus tard"
        public static let contextLaterSymbol = "⏭️"
        public static let importPhotos = "Importer des photos"
        public static let importPhotosSymbol = "📷"
        public static let dictate = "Raconter à l’oral"
        public static let dictateSymbol = "🎙"

        public static let tellByVoice = "Je te raconte à l’oral"
        public static let tellByVoiceSymbol = "🎙"
        public static let preferWriting = "Je préfère écrire"
        public static let preferWritingSymbol = "✍️"
        public static let later = "Plus tard"
        public static let laterSymbol = "⏰"
        public static let tomorrow = "On en reparle demain"
        public static let tomorrowSymbol = "🌙"
        public static let somethingElse = "Je te raconte autre chose"
        public static let somethingElseSymbol = "💬"
        public static let clear = "C’est clair, merci"
        public static let clearSymbol = "👍"
        public static let anotherQuestion = "J’ai une autre question"
        public static let anotherQuestionSymbol = "❓"
        public static let resume = "Je reprends mon récit"
        public static let resumeSymbol = "📖"
        public static let splitInTwo = "Découpe en deux étapes"
        public static let splitInTwoSymbol = "✂️"
        public static let keepAsOne = "Garde d’un seul tenant"
        public static let keepAsOneSymbol = "🧩"
    }

    // MARK: - Les commandes de l'écran

    public static let backToBottom = "Retourner en bas"

    /// « Record » dans la maquette, en anglais au milieu d'une app française :
    /// traduit (Hugo, 17/09/2026, T51).
    public static let record = "Enregistrer"

    public static let composerPlaceholder = "Raconte-moi…"

    // MARK: - Le crédit du jour

    /// Ce que la barre du chat dit du crédit du jour, en plus de
    /// ``DailyCreditCopy`` — les phrases que la barre seule prononce (Hugo,
    /// 03/10/2026).
    public enum Credit {
        /// Le rappel discret sous une minute de crédit, au-dessus du champ.
        /// « Environ » : le compte se fait en scalaires Unicode, et personne
        /// ne compte ainsi ses lettres.
        public static func charactersLeft(_ count: Int) -> String {
            "Encore environ \(DailyCreditCopy.characters(count)) aujourd’hui"
        }

        /// Ce que VoiceOver annonce quand l'enregistrement s'arrête net : ce
        /// qui a été dit est gardé, il faut le savoir sans le voir. « Gardé »,
        /// pas « envoyé » : hors ligne, il attend encore dans la file.
        public static let stoppedAnnouncement =
            "Limite du jour atteinte. Ton vocal est gardé."

        /// L'indice du bandeau « Crédit du jour épuisé », qui ouvre l'offre.
        public static let exhaustedHint = "Ouvre l’offre illimitée"

        /// Ce que VoiceOver annonce quand le micro ou le clavier pâlis sont
        /// touchés : le bandeau paraît ailleurs dans la pile, et rien ne le
        /// dirait sans cette annonce. À chaque toucher, pas seulement au
        /// premier (03/10/2026).
        public static let exhaustedAnnouncement =
            "\(DailyCreditCopy.exhaustedTitle). \(DailyCreditCopy.exhaustedDetail)"
    }

    // MARK: - Le bouton sous une bulle de MEMO

    /// La carte d'appel à l'action — ``ChatCallToAction``.
    public enum CallToAction {
        /// L'étoile manuscrite devant l'en-tête de la carte (maquette
        /// `3653:17090`).
        public static let star = "✦"
        public static let dismiss = "Ignorer"
        /// Ce que VoiceOver dit d'un bouton déjà touché, passé au bleu.
        public static let followed = "Déjà ouvert"

        /// Ce que « Compléter l'étape manquante » **envoie** — le seul bouton
        /// qui parle au lieu d'ouvrir un écran (19/10/2026).
        ///
        /// ⚠️ Au caractère près le libellé du catalogue serveur
        /// (`fill-missing-day`, `services/conversationCopy.ts`) : c'est sur
        /// cette égalité que le serveur reconnaît une commande et ne la
        /// décompte pas du crédit du jour.
        public static let fillMissingDayId = "fill-missing-day"
        public static let fillMissingDay = "Compléter l’étape manquante"
    }

    /// Ce que MEMO répond quand on accepte de combler une journée — dans le
    /// **bac à sable** seulement. En vrai, c'est le serveur qui nomme la
    /// journée qu'il a trouvée (`missingDayListening`,
    /// `services/conversationCopy.ts`) ; ici, celle du jeu d'essai.
    public static let missingDayListening =
        "Je t’écoute : raconte-moi ta journée du mercredi 26 août, à l’oral ou au clavier."

    // MARK: - Les photos

    /// Ce que le sélecteur de photos propose. Les libellés d'une
    /// `confirmationDialog` iOS, en français comme le reste de l'app.
    public enum Photos {
        public static let title = "Ajouter une photo"
        public static let takeOne = "Prendre une photo"
        /// Retirer la photo de profil — la feuille de choix du profil seulement.
        public static let remove = "Supprimer la photo"
        public static let fromLibrary = "Choisir dans la galerie"
        public static let cancel = "Annuler"

        /// L'appareil photo n'existe pas — un simulateur, un iPad sans caméra.
        public static let cameraUnavailable =
            "Cet appareil n’a pas d’appareil photo. Choisis une image dans ta galerie."

        /// L'accès aux photos a été refusé. Comme pour le micro, iOS ne
        /// redemande pas : le seul recours est l'app Réglages.
        public static let libraryDenied = """
            MemoBook a besoin de tes photos pour les ranger dans ton carnet. \
            Autorise l’accès dans Réglages.
            """

        public static let cameraDenied = """
            MemoBook a besoin de l’appareil photo pour prendre une photo. \
            Autorise l’accès dans Réglages.
            """

        /// **La question posée à une photo sans mémoire** (T315) : une photo
        /// passée par une messagerie n'a plus ni date de prise de vue ni
        /// position — voir ``PhotoFilename``. Sans elles, le carnet la range
        /// au jour où elle est arrivée sur le téléphone.
        public enum Origin {
            public static let title = "Où et quand ?"

            /// Ce que la feuille explique avant de demander. Elle dit le
            /// défaut **et** ce qu'il coûte : sans ça, la question a l'air
            /// d'une formalité qu'on passe.
            public static func lead(_ count: Int) -> String {
                guard count > 1 else {
                    return "Cette photo est passée par une autre app : sa date et son lieu "
                        + "sont restés en route. Sans eux, MemoBook la rangera au jour où "
                        + "elle est arrivée sur ton téléphone."
                }
                return "\(count) de ces photos sont passées par une autre app : leur date "
                    + "et leur lieu sont restés en route. Sans eux, MemoBook les rangera au "
                    + "jour où elles sont arrivées sur ton téléphone."
            }

            public static let day = "Le jour de la photo"
            public static let place = "L’endroit"
            public static let placePlaceholder = "Une ville, un quartier, un lieu-dit"

            /// Le libellé dit **ce qui se passe** : les photos partent, et
            /// elles partent à leur place.
            public static let confirm = "Ranger et envoyer"

            /// La sortie, et elle est honnête : les photos partent quand
            /// même, c'est leur rangement qui restera approximatif.
            public static let skip = "Envoyer sans préciser"
        }
    }

    // MARK: - Les échecs

    /// Les images choisies n'ont pas pu être écrites sur l'appareil — disque
    /// plein, ou fichier illisible.
    public static let photosUnreadable =
        "Je n’ai pas réussi à ouvrir ces photos. Réessaie, ou choisis-en d’autres."

    public static let notSent = "Non envoyé"
    public static let retry = "Réessayer"

    /// **Les pastilles que l'app décide elle-même** (T296).
    ///
    /// Toutes les autres viennent du serveur avec leur libellé
    /// (``ChatReaction``) : lui seul sait s'il a lu le tour, et ce que le
    /// récit raconte. Les deux d'ici sont celles qu'il n'a pas pu voir — un
    /// tour qui n'est pas encore parti, et le 👍 posé à l'instant, avant son
    /// aller-retour.
    public enum Reaction {
        /// Le tour attend le réseau, sur le téléphone.
        public static let waitingForNetwork = ChatReaction(
            emoji: "⬆️",
            label: "Partira au retour du réseau"
        )

        /// Le 👍 qu'on vient de poser, le temps que le serveur le confirme.
        /// Le même libellé que le sien : la bulle ne doit pas changer de
        /// phrase quand la réponse arrive.
        public static let validated = ChatReaction(emoji: "👍", label: "Tu as validé ce texte")

        /// Le bouton qui propose de réagir, sous une bulle qui attend une
        /// validation. Il porte le même glyphe, en creux.
        public static let validateHint = "Valider d’un pouce"
    }

    /// Sous une bulle que le serveur a refusée faute de crédit du jour : elle
    /// attend sur le téléphone et repart toute seule à minuit. Gris, sans
    /// « Réessayer » : il n'y a rien à faire (Hugo, 03/10/2026).
    public static let leavesTomorrow = "Partira demain"

    /// Sous une bulle qui coûte plus qu'une journée entière de crédit — un
    /// vocal de plus de 2 minutes, un texte de plus de 1 600 caractères :
    /// demain n'y changerait rien. Tapable, suivi de
    /// ``DailyCreditCopy/unlimitedCallToAction`` : elle ouvre l'offre, et la
    /// bulle part dès que le compte raconte sans limite (03/10/2026).
    public static let tooLongForADay = "Trop long pour une journée"

    /// « Supprimer », à côté de « Passer en illimité » sous une bulle « Trop
    /// long pour une journée » (03/10/2026) : sans abonnement, rien ne la
    /// ferait jamais partir, et elle se reposait à chaque ouverture du fil.
    /// Une confirmation d'abord — c'est un souvenir qui n'existe encore que
    /// sur ce téléphone.
    public enum DiscardWaiting {
        public static let action = "Supprimer"
        public static let voiceTitle = "Supprimer ce vocal ?"
        public static let textTitle = "Supprimer ce message ?"
        public static let body =
            "Il n’est pas encore parti : supprimé, il ne rejoindra jamais ton carnet. C’est sans retour."
        public static let confirm = "Supprimer"
        public static let keep = "Le garder"
        /// Ce que VoiceOver dit du lien, en plus de son libellé.
        public static let hint = "Le retire de ton téléphone sans l’envoyer"
    }

    /// La croix rouge, pendant un vocal (T340). Une croix ressemble à une
    /// sortie : au-delà de dix secondes, elle demande avant de jeter. Un essai
    /// de quelques secondes, lui, part sans question.
    public enum DiscardRecording {
        public static let asksBeyondSeconds: TimeInterval = 10
        public static let title = "Jeter ce vocal ?"
        public static let body = "Ce que tu viens de raconter sera perdu. C’est sans retour."
        public static let confirm = "Jeter"
        public static let keep = "Le garder"

        public static func asks(elapsed: TimeInterval) -> Bool { elapsed > asksBeyondSeconds }
    }

    /// **Le menu d'un appui long sur une bulle** (T270) — `ChatMessageMenu`.
    ///
    /// Des verbes à l'infinitif, comme tout menu du système : c'est une liste
    /// de gestes possibles, pas une phrase qu'on adresse à quelqu'un. D'où le
    /// seul endroit de l'app où le tutoiement ne s'entend pas — la
    /// confirmation, elle, parle bien au voyageur.
    public enum Menu {
        public static let copy = "Copier"
        public static let share = "Partager"
        public static let move = "Déplacer dans une autre étape"
        public static let delete = "Supprimer"

        /// Les deux étoiles (T270). « Principale » et non « de couverture » :
        /// la photo sert à la carte de l'étape et à la mise en page autant
        /// qu'aux couvertures, et le mot doit valoir pour les trois.
        public static let stepCover = "Photo principale de l’étape"
        public static let unsetStepCover = "Ne plus être la photo de l’étape"
        public static let tripCover = "Photo principale du voyage"
        public static let unsetTripCover = "Ne plus être la photo du voyage"

        /// Ce que VoiceOver dit d'une bulle dont une photo porte une étoile.
        public static let spokenStepCover = "Photo principale de l’étape"
        public static let spokenTripCover = "Photo principale du voyage"
        public static let spokenBothCovers = "Photo principale de l’étape et du voyage"

        /// L'action du rotor VoiceOver, où « Déplacer » n'a pas de sous-menu :
        /// « Déplacer dans Étape 2 · Trastevere ».
        public static func moveTo(_ step: String) -> String { "Déplacer dans \(step)" }

        /// La confirmation. Elle dit ce qu'on perd — le carnet, pas seulement
        /// le fil : c'est la différence avec « Supprimer » sous une bulle qui
        /// n'est pas encore partie (``DiscardWaiting``), qui ne retire qu'un
        /// envoi du téléphone.
        public static let deleteTitle = "Supprimer ce souvenir ?"
        public static let deletePhotosTitle = "Supprimer ces photos ?"
        public static let deleteBody =
            "Il quitte la conversation et ton carnet, pour tous les voyageurs. C’est sans retour."
        public static let deletePhotosBody =
            "Elles quittent la conversation et ton carnet, pour tous les voyageurs. C’est sans retour."
        public static let deleteConfirm = "Supprimer"
        public static let deleteKeep = "Annuler"

        /// Ce que VoiceOver dit d'une bulle qui a un menu, en plus de son
        /// contenu : l'appui long ne s'annonce pas tout seul.
        public static let hint = "Appui long pour copier, partager ou supprimer"

        /// **Les gestes d'une fiche de MEMO** (T288) : son appui long à elle.
        ///
        /// « Ré-analyser » et « Modifier à la main » existent aussi **sur** la
        /// fiche, en petit : le menu ne les remplace pas, il réunit au même
        /// endroit tout ce qu'on peut faire d'un souvenir — c'est ce que
        /// demande le ticket.
        public static let reanalyse = "Ré-analyser"
        public static let editByHand = "Modifier à la main"
        public static let changeDates = "Changer les dates"
        public static let changePlace = "Changer le nom du lieu"
    }

    /// **Les deux feuilles des gestes d'une fiche** (T288) — « changer les
    /// dates », « changer le nom du lieu ».
    public enum Facts {
        public static let datesTitle = "Les jours racontés"
        public static let datesLead = """
            Ces dates sont déduites de ton récit. Si elles tombent à côté, pose \
            les bonnes : ce sont elles que ton carnet portera.
            """
        public static let from = "Le jour raconté"
        public static let to = "Jusqu’au, si ça couvre plusieurs jours"

        /// Retirer la main : la rédaction reprend la parole. Proposé seulement
        /// quand une main est passée — sinon il ne ferait rien.
        public static let revertDates = "Revenir aux dates déduites"

        public static let placeTitle = "Le nom du lieu"
        public static let placeLead = """
            Il vient de ce que ton récit nomme. Écris-le comme tu le dis : \
            c’est ce nom qui titrera l’étape.
            """
        public static let place = "Le lieu"
        public static let placePlaceholder = "Apollonas"
        public static let revertPlace = "Revenir au lieu deviné"

        public static let save = "Enregistrer"
    }

    // MARK: - Ce que VoiceOver annonce
    //
    // Tout élément interactif sans libellé visible en porte un, en français et
    // en tutoiement (R7, R9).

    /// La photo du fil en plein écran — ``ChatPhotoViewer``.
    public enum PhotoViewer {
        public static let close = "Fermer la photo"
        public static let photo = "Photo envoyée dans le fil"
        /// Le bouton étoile de la visionneuse (T270).
        public static let chooseCover = "Choisir cette photo comme principale"
        public static let hint = "Ouvre les photos en plein écran"
        /// « 2 / 5 » — la photo regardée, parmi celles de la bulle.
        public static func position(_ index: Int, of count: Int) -> String { "\(index) / \(count)" }
    }

    public enum Voice {
        public static let back = "Revenir au voyage"
        public static let settings = "Paramètres du voyage"
        public static let map = "Voir le voyage sur la carte"
        public static let openPreview = "Ouvrir l’aperçu de ton carnet"
        public static let readAloud = "Lire ce message à voix haute"
        public static let stopReading = "Arrêter la lecture à voix haute"
        public static let copy = "Copier ce message"
        public static let copied = "Message copié"
        public static let edit = "Modifier ce message"
        /// La bulle en retrait : ce que VoiceOver dit à la place de la
        /// transparence.
        public static let sending = "Envoi en cours"
        /// La coche seule sous un message à soi : il est gardé sur le
        /// téléphone, pas encore arrivé (08/10/2026).
        public static let storedOnPhone = "Gardé sur ton téléphone"
        /// Les deux coches : le serveur l'a reçu, la retranscription commence.
        public static let delivered = "Bien reçu"
        /// **L'oreille posée sur un vocal qu'on transcrit** (T316). L'emoji
        /// est séparé de ce que VoiceOver annonce : lu tel quel, il se dirait
        /// « oreille », ce qui ne dit pas ce qui se passe.
        public static let listeningEar = "👂"
        public static let listening = "MEMO écoute ton vocal"
        /// La bulle « Partira demain », dite en entier.
        public static let leavesTomorrow =
            "Gardé sur ton téléphone : partira demain, quand le crédit du jour se rechargera"
        /// La bulle « Trop long pour une journée », dite en entier.
        public static let tooLongForADay =
            "Trop long pour le crédit d’une journée. Gardé sur ton téléphone : il partira dès que tu passeras en illimité"
        public static let collapse = "Revenir aux trois boutons"
        public static let camera = "Ajouter une photo"
        public static let keyboard = "Écrire au clavier"
        public static let microphone = "Enregistrer un vocal"
        public static let microphoneDenied = "Micro refusé — ouvrir les Réglages"
        public static let pauseRecording = "Mettre l’enregistrement en pause"
        public static let resumeRecording = "Reprendre l’enregistrement"
        public static let discardRecording = "Jeter cet enregistrement"
        public static let stopRecording = "Arrêter l’enregistrement"
        public static let send = "Envoyer"
        public static let thinking = "MEMO réfléchit"
        public static let play = "Écouter ce vocal"
        public static let pause = "Mettre ce vocal en pause"
        public static let validated = "Souvenir validé"

        public static func voiceNote(duration: String) -> String {
            "Vocal de \(duration)"
        }

        public static func transcript(title: String, day: String) -> String {
            "\(title), \(day)"
        }

        public static func photos(count: Int) -> String {
            count == 1 ? "Une photo" : "\(count) photos"
        }

        /// Ce qu'une bulle de photos promet à VoiceOver : la toucher les
        /// ouvre en grand (Hugo, 15/10/2026).
        public static let openPhoto = "Voir en grand"
    }
}
