/*
 * Moteur « navigateur » — l'atelier sans serveur, pour la version en ligne.
 *
 * En local, c'est `scripts/transcribe-whatsapp.sh` qui transcrit, et le
 * serveur qui relaie les appels de modèle. Sur un hébergement statique, il n'y
 * a ni shell ni serveur : la page appelle les APIs directement, avec la clé du
 * visiteur, qui ne quitte jamais son navigateur.
 *
 * Ce fichier réimplémente donc le strict nécessaire du script — renommage,
 * ordre, limite de 25 Mo, cache, réessais — et rien de plus. Le script reste la
 * référence : quand les deux divergent, c'est lui qui a raison.
 */
(function () {
  "use strict";

  const BASE_OPENAI = "https://api.openai.com/v1";
  const BASE_ANTHROPIC = "https://api.anthropic.com/v1";

  const attendre = (ms) => new Promise((ok) => setTimeout(ok, ms));

  function dateLisible(horodatage) {
    if (!horodatage) return "inconnue";
    const d = new Date(horodatage);
    const deuxChiffres = (n) => String(n).padStart(2, "0");
    return (
      `${d.getFullYear()}-${deuxChiffres(d.getMonth() + 1)}-${deuxChiffres(d.getDate())} ` +
      `${deuxChiffres(d.getHours())}:${deuxChiffres(d.getMinutes())}`
    );
  }

  /**
   * Trois tentatives : les 429 (débit) et les 5xx passent presque toujours au
   * deuxième essai, et une transcription à moitié perdue coûte une relance
   * complète du lot. Même politique que le script.
   */
  async function avecReessais(appel, noter) {
    let delai = 2000;
    for (let tentative = 1; tentative <= 3; tentative++) {
      const reponse = await appel();
      if (reponse.ok) return reponse;
      const recuperable = reponse.status === 429 || reponse.status >= 500;
      if (!recuperable || tentative === 3) return reponse;
      noter(`    HTTP ${reponse.status} — nouvelle tentative dans ${delai / 1000}s (${tentative}/3)`, "err");
      await attendre(delai);
      delai *= 2;
    }
    throw new Error("inatteignable");
  }

  /**
   * La patience avec un modèle qui écrit ou qui analyse (Paul, 19/12/2026 :
   * trois étapes du carnet de Gaëlle imprimées en texte brut). Une page
   * demandée pèse 14 000 jetons, règles d'écriture comprises ; l'atelier en
   * enchaîne douze, et un compte limité à 30 000 jetons par minute en refuse
   * dès la troisième. La transcription réessayait, pas la rédaction : au
   * premier refus, la page était abandonnée.
   *
   * Le quota se compte à la minute : les attentes, en secondes, en couvrent
   * deux. Le délai que le modèle annonce l'emporte.
   */
  const PATIENCE = { delais: [4, 12, 25, 40, 60], plafond: 90 };

  /** Ce qui passera en réessayant : trop de demandes, panne, coupure — pas un compte sans crédit ni une clé refusée. */
  const passager = (statut, message) =>
    (statut === 408 || statut === 409 || statut === 429 || statut >= 500) && !/insufficient_quota|exceeded your current quota|credit balance|billing/i.test(message);

  /** Le délai annoncé, en secondes : l'en-tête `retry-after`, ou « try again in 12.3s » dans le message. */
  function delaiAnnonce(reponse, message) {
    const entete = Number(reponse?.headers?.get("retry-after"));
    if (entete > 0) return entete;
    const m = /try again in (?:(\d+)m)?([\d.]+)(ms|s)/i.exec(message || "");
    return m ? Number(m[1] || 0) * 60 + (m[3] === "ms" ? Number(m[2]) / 1000 : Number(m[2])) : 0;
  }

  /**
   * Appelle un modèle et rend l'objet JSON de sa réponse, en réessayant ce qui
   * est passager : un refus, une coupure du réseau, une réponse illisible ou
   * coupée en route. `surAttente(secondes, raison)` est prévenu avant chaque
   * attente, pour que l'écran le dise.
   */
  /**
   * La réponse d'une requête Anthropic diffusée (`stream: true`), remise dans
   * la forme d'une réponse simple : `content` (le texte) et `stop_reason`. Une
   * diffusion qui s'arrête sans dire pourquoi, ou sur un événement `error`,
   * est une réponse coupée en route : `demander` la réessaie.
   */
  async function lireDiffusion(reponse) {
    const lecteur = reponse.body.getReader();
    const decodeur = new TextDecoder();
    const textes = [];
    let tampon = "";
    let stopReason = null;
    let erreur = null;
    const traiter = (bloc) => {
      const donnees = bloc
        .split("\n")
        .filter((l) => l.startsWith("data:"))
        .map((l) => l.slice(5).trim())
        .join("");
      if (!donnees) return;
      let ev;
      try {
        ev = JSON.parse(donnees);
      } catch {
        return;
      }
      if (ev.type === "content_block_delta" && ev.delta?.type === "text_delta") textes.push(ev.delta.text);
      else if (ev.type === "message_delta" && ev.delta?.stop_reason) stopReason = ev.delta.stop_reason;
      else if (ev.type === "error") erreur = ev.error?.message || "erreur pendant la réponse du modèle";
    };
    for (;;) {
      const { value, done } = await lecteur.read();
      if (value) tampon += decodeur.decode(value, { stream: true });
      tampon = tampon.replace(/\r\n/g, "\n");
      let fin;
      while ((fin = tampon.indexOf("\n\n")) >= 0) {
        traiter(tampon.slice(0, fin));
        tampon = tampon.slice(fin + 2);
      }
      if (done) break;
    }
    tampon += decodeur.decode();
    if (tampon.trim()) traiter(tampon);
    if (erreur) throw new Error(erreur);
    if (!stopReason) throw new Error("la réponse du modèle s'est interrompue en route");
    return { stop_reason: stopReason, content: [{ type: "text", text: textes.join("") }] };
  }

  /**
   * Le plafond de sortie d'une rédaction ou d'une analyse chez Anthropic.
   *
   * **La réflexion du modèle se compte dedans**, avec le texte produit, et
   * `claude-opus-5-6` réfléchit à chaque appel. À 16 000, elle absorbait le budget :
   * le jour 8 du carnet de Gaëlle (19 vocaux, 1 750 signes) sortait « coupé
   * avant la fin » à chaque génération, et l'atelier refusait d'envoyer le
   * carnet (Paul, 21/12/2026). Le back-end a buté sur le même mur le
   * 17/11/2026 et est passé à 64 000 (`RECIT_MAX_TOKENS`, `redaction.ts`) :
   * même valeur ici. Un plafond large ne coûte rien en soi — seuls les jetons
   * produits sont facturés.
   *
   * Il impose la **diffusion** (`stream: true`, `lireDiffusion`) : une réponse
   * aussi longue ne doit pas dépendre d'un délai de requête.
   */
  const MAX_TOKENS_ANTHROPIC = 64000;

  async function demander(anthropic, url, init, surAttente = () => {}, diffusion = false) {
    for (let essai = 0; ; essai += 1) {
      let erreur;
      let annonce = 0;
      // Une réponse illisible a été payée : deux autres essais, pas cinq. Une
      // coupure du réseau, trois.
      let essais = PATIENCE.delais.length;
      try {
        const reponse = await fetch(url, init).catch((e) => {
          essais = 3;
          throw new Error(`le modèle n'a pas pu être joint (${e.message})`);
        });
        if (reponse.ok) {
          essais = 2;
          const donnees = diffusion ? await lireDiffusion(reponse) : await reponse.json();
          const coupee = (anthropic ? donnees.stop_reason === "max_tokens" : donnees.choices?.[0]?.finish_reason === "length");
          if (coupee) throw new Error("la réponse du modèle est coupée avant la fin");
          return globalThis.extraireJson(
            anthropic
              ? donnees.content.filter((b) => b.type === "text").map((b) => b.text).join("\n")
              : donnees.choices?.[0]?.message?.content || "",
          );
        }
        const message = await messageErreur(reponse);
        erreur = new Error(message);
        if (!passager(reponse.status, message)) essais = 0;
        annonce = delaiAnnonce(reponse, message);
      } catch (e) {
        erreur = e;
      }
      if (essai >= essais) throw erreur;
      const secondes = Math.min(PATIENCE.plafond, Math.max(PATIENCE.delais[essai], Math.ceil(annonce)));
      surAttente(secondes, erreur.message);
      await attendre(secondes * 1000);
    }
  }

  async function messageErreur(reponse) {
    const brut = await reponse.text().catch(() => "");
    try {
      return JSON.parse(brut)?.error?.message || `HTTP ${reponse.status}`;
    } catch {
      return brut.slice(0, 200) || `HTTP ${reponse.status}`;
    }
  }

  /**
   * Transcrit une liste de vocaux et rend le fichier groupé au format du
   * script, pour que la suite de la chaîne ne sache pas qui a travaillé.
   */
  async function transcrire({ vocaux, reglages, force, noter }) {
    const cle = (reglages.cleOpenai || "").trim();
    if (!cle) throw new Error("Aucune clé OpenAI : colle-la dans le champ « Clé API OpenAI ».");

    // WhatsApp nomme tous les vocaux « Voice message » : le tri par date de
    // fichier suit l'ordre réel des téléchargements, là où l'alphabétique
    // placerait (10) avant (2). C'est le `--sort time` du script.
    const tries = [...vocaux].sort(
      (a, b) => (a.fichier?.lastModified || 0) - (b.fichier?.lastModified || 0),
    );

    noter(`${tries.length} fichier(s) audio — modèle ${reglages.modeleTranscription}, langue ${reglages.langue}, tri par date`);

    let echecs = 0;
    const pieces = [];

    for (const [index, entree] of tries.entries()) {
      const numero = `[${String(index + 1).padStart(2, "0")}/${tries.length}]`;
      const octets = entree.fichier?.size || 0;
      noter(`${numero} ${entree.nom} (${Math.round(octets / 1024)} ko, ${dateLisible(entree.fichier?.lastModified)})`);

      if (octets > globalThis.MAX_OCTETS) {
        noter(`    Ignoré : ${Math.round(octets / 1024 / 1024)} Mo dépasse la limite de 25 Mo de l'API.`, "err");
        echecs += 1;
        pieces.push({ nom: entree.nom, dateLisible: dateLisible(entree.fichier?.lastModified), texte: "" });
        continue;
      }

      // Le cache du script, en mémoire : relancer ne refacture pas ce qui est
      // déjà transcrit. Il ne survit pas au rechargement de la page, lui.
      if (entree.texte && !force) {
        noter("    Déjà transcrit, ignoré (« Refaire les transcrits » pour refaire).");
        pieces.push({ nom: entree.nom, dateLisible: dateLisible(entree.fichier?.lastModified), texte: entree.texte });
        continue;
      }

      const formulaire = new FormData();
      // C'est ici que le renommage compte : le fichier part sous « .ogg ».
      formulaire.append("file", entree.fichier, entree.nom);
      formulaire.append("model", reglages.modeleTranscription);
      formulaire.append("language", reglages.langue);
      formulaire.append("response_format", "text");
      if (reglages.vocabulaire?.trim()) formulaire.append("prompt", reglages.vocabulaire.trim());

      let reponse;
      try {
        reponse = await avecReessais(
          () =>
            fetch(`${BASE_OPENAI}/audio/transcriptions`, {
              method: "POST",
              headers: { authorization: `Bearer ${cle}` },
              body: formulaire,
            }),
          noter,
        );
      } catch (erreur) {
        noter(`    Réseau injoignable : ${erreur.message}`, "err");
        echecs += 1;
        pieces.push({ nom: entree.nom, dateLisible: dateLisible(entree.fichier?.lastModified), texte: "" });
        continue;
      }

      if (!reponse.ok) {
        noter(`    Échec : ${await messageErreur(reponse)}`, "err");
        echecs += 1;
        pieces.push({ nom: entree.nom, dateLisible: dateLisible(entree.fichier?.lastModified), texte: "" });
        continue;
      }

      const texte = (await reponse.text()).trim();
      entree.texte = texte;
      noter(`    → ${texte.length} caractères`);
      pieces.push({ nom: entree.nom, dateLisible: dateLisible(entree.fichier?.lastModified), texte });
    }

    const texteGroupe = globalThis.construireTexteGroupe(pieces, [
      `Transcriptions — ${pieces.length} fichier(s)`,
      `modèle ${reglages.modeleTranscription}, langue ${reglages.langue}, tri par date`,
      `Généré le ${dateLisible(Date.now())}`,
      "",
      "Les dates sont celles des fichiers (téléchargement WhatsApp),",
      "pas forcément celles de l'enregistrement.",
    ]);

    return {
      texteGroupe,
      blocs: globalThis.decouperTexteGroupe(texteGroupe),
      partiel: echecs > 0,
      echecs,
    };
  }

  /** Le découpage, appelé directement chez le fournisseur choisi. */
  async function decouper(corps) {
    const anthropic = corps.fournisseur === "anthropic";
    const cle = ((anthropic ? corps.cleAnthropic : corps.cleOpenai) || "").trim();
    if (!cle) throw new Error(`Aucune clé ${anthropic ? "Anthropic" : "OpenAI"}`);

    const modele = corps.modele || (anthropic ? "claude-opus-5-6" : "gpt-4o");
    const consigne = globalThis.consigneDecoupage(
      corps.blocs,
      corps.indications,
      corps.dejaTitrees,
      corps.dejaConnus,
    );

    const reponse = anthropic
      ? await fetch(`${BASE_ANTHROPIC}/messages`, {
          method: "POST",
          headers: {
            "x-api-key": cle,
            "anthropic-version": "2023-06-01",
            // Sans cet en-tête, l'API refuse les appels venus d'une page.
            "anthropic-dangerous-direct-browser-access": "true",
            "content-type": "application/json",
          },
          body: JSON.stringify({
            model: modele,
            max_tokens: 8000,
            messages: [{ role: "user", content: consigne }],
          }),
        })
      : await fetch(`${BASE_OPENAI}/chat/completions`, {
          method: "POST",
          headers: { authorization: `Bearer ${cle}`, "content-type": "application/json" },
          body: JSON.stringify({
            model: modele,
            messages: [{ role: "user", content: consigne }],
            response_format: { type: "json_object" },
          }),
        });

    if (!reponse.ok) throw new Error(await messageErreur(reponse));
    const donnees = await reponse.json();
    const brut = anthropic
      ? donnees.content.filter((b) => b.type === "text").map((b) => b.text).join("\n")
      : donnees.choices?.[0]?.message?.content || "";

    const lu = globalThis.extraireJson(brut);
    return {
      carnet: Array.isArray(lu) ? {} : lu.carnet || {},
      etapes: Array.isArray(lu) ? lu : lu.etapes || [],
      modele,
      cle: "la page",
    };
  }

  /**
   * La rédaction d'une étape, appelée directement chez le fournisseur choisi.
   *
   * Seul appel de l'atelier à porter un **prompt système** : les règles
   * d'écriture (`agents/agent-transcription.md`) font autorité et ne se
   * mélangent pas au récit du voyageur. Côté Anthropic elles sont mises en
   * cache — identiques d'une étape à l'autre, elles ne sont facturées plein
   * tarif qu'à la première de la série.
   */
  async function rediger(corps) {
    const anthropic = corps.fournisseur === "anthropic";
    const cle = ((anthropic ? corps.cleAnthropic : corps.cleOpenai) || "").trim();
    if (!cle) throw new Error(`Aucune clé ${anthropic ? "Anthropic" : "OpenAI"}`);
    const modele = corps.modele || (anthropic ? "claude-opus-5-6" : "gpt-4o");

    const [url, init] = anthropic
      ? [`${BASE_ANTHROPIC}/messages`, {
          method: "POST",
          headers: {
            "x-api-key": cle,
            "anthropic-version": "2023-06-01",
            "anthropic-dangerous-direct-browser-access": "true",
            "content-type": "application/json",
          },
          body: JSON.stringify({
            model: modele,
            // La réflexion et la lecture du vocal comptent dans ce plafond : un
            // texte coupé au milieu d'une phrase est pire qu'une erreur franche
            // (`MAX_TOKENS_ANTHROPIC`).
            max_tokens: MAX_TOKENS_ANTHROPIC,
            stream: true,
            system: [
              { type: "text", text: corps.systeme, cache_control: { type: "ephemeral" } },
            ],
            messages: [{ role: "user", content: corps.message }],
          }),
        }]
      : [`${BASE_OPENAI}/chat/completions`, {
          method: "POST",
          headers: { authorization: `Bearer ${cle}`, "content-type": "application/json" },
          body: JSON.stringify({
            model: modele,
            messages: [
              { role: "system", content: corps.systeme },
              { role: "user", content: corps.message },
            ],
            response_format: { type: "json_object" },
          }),
        }];
    return demander(anthropic, url, init, corps.surAttente, anthropic);
  }

  /**
   * Analyse d'une étape pour la mise en page : la consigne, puis chaque photo
   * précédée de son identifiant. Mêmes fournisseurs et mêmes clés que le
   * découpage ; le corps des messages est construit par `messagesAnalyse`,
   * partagé avec le serveur local.
   */
  async function analyser(corps) {
    const anthropic = corps.fournisseur === "anthropic";
    const cle = ((anthropic ? corps.cleAnthropic : corps.cleOpenai) || "").trim();
    if (!cle) throw new Error(`Aucune clé ${anthropic ? "Anthropic" : "OpenAI"}`);
    const modele = corps.modele || (anthropic ? "claude-opus-5-6" : "gpt-4o");
    const contenu = globalThis.messagesAnalyse(corps.consigne, corps.images, anthropic);

    const [url, init] = anthropic
      ? [`${BASE_ANTHROPIC}/messages`, {
          method: "POST",
          headers: {
            "x-api-key": cle,
            "anthropic-version": "2023-06-01",
            "anthropic-dangerous-direct-browser-access": "true",
            "content-type": "application/json",
          },
          body: JSON.stringify({ model: modele, max_tokens: MAX_TOKENS_ANTHROPIC, stream: true, messages: [{ role: "user", content: contenu }] }),
        }]
      : [`${BASE_OPENAI}/chat/completions`, {
          method: "POST",
          headers: { authorization: `Bearer ${cle}`, "content-type": "application/json" },
          body: JSON.stringify({
            model: modele,
            messages: [{ role: "user", content: contenu }],
            response_format: { type: "json_object" },
          }),
        }];
    return demander(anthropic, url, init, corps.surAttente, anthropic);
  }

  /** Une illustration de couverture, directement depuis la page (`genererImage`, `partage.js`). */
  function image(corps) {
    return globalThis.genererImage({
      cle: (corps.cleOpenai || "").trim(),
      base: BASE_OPENAI,
      prompt: corps.prompt,
      taille: corps.taille,
      ...(corps.qualite ? { qualite: corps.qualite } : {}),
      transparent: corps.transparent,
      references: corps.references || [],
    });
  }

  globalThis.MoteurNavigateur = { transcrire, decouper, rediger, analyser, image, PATIENCE, MAX_TOKENS_ANTHROPIC };
})();
