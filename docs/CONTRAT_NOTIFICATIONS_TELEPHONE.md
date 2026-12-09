# Contrat : notification sur le téléphone quand le magasin saisit son stock (étape 26)

*Rédigé le 9/12/2026 (Sonnet 5.5 · Moyen), à la demande de François (« Sur l'application du cumul, est-ce que c'est possible d'avoir des notifications push sur le téléphone quand le magasin fait un stock ? », puis « vas-y »). **Documentation seulement : aucun code, aucun service créé.** Ce contrat réalise l'étape 26 de la roadmap (reportée le 12/11 « après la cloche », la cloche étant faite). Faits à revérifier à la source au moment du code : marqués « non vérifié ».*

## Ce que veut François

- Quand le magasin a saisi son stock, **les téléphones de la ferme reçoivent une notification**, application fermée.
- Texte voulu : **« Le magasin a saisi son stock »**.
- **François et Aurore ont chacun un Android** : c'est là que les essais réels se font. L'iPhone reste possible (l'outil doit servir à d'autres fermes), mais il ne sera pas essayé : « non vérifié ».
- Un réglage pour l'éteindre.

## Ce qui existe déjà (dépôt, étape 25)

Le magasin ne prévient pas à chaque produit : il écrit **une** notification `stock-fini` dans la base (`notifs/ferme/<id>`), soit par le bouton « Envoyer une notification », soit automatiquement 15 minutes après sa dernière saisie (texte « incomplet » s'il manque des quantités). La cloche de la ferme la lit toutes les 15 s, **appli ouverte seulement**. Le contrat ne change rien à cela : **la notification sur le téléphone est un double de cette même notification**, donc jamais une par produit, jamais deux pour la même.

## Le contrat

**C1. Qui reçoit.** Chaque téléphone de la ferme (comptes profil `ferme`) qui a **accepté** les notifications. Le magasin ne reçoit rien (son sens ferme → magasin, « liste mise à jour », n'est pas dans ce contrat ; même mécanisme, à décider plus tard).

**C2. Ce que dit la notification.** Titre : **« Le magasin a saisi son stock »**. Ligne du dessous : le débouché, la semaine et le nombre de produits (« Très Allier · semaine 50 · 12 produits »). **Aucune quantité ni prénom** (l'écran verrouillé est lisible par tous). Envoi automatique « incomplet » : titre **« Le stock du magasin est incomplet »**, ligne « Très Allier · semaine 50 · 2 produits sans quantité ». Un appui ouvre le Cumul sur l'onglet Semaine de la bonne semaine ; si le Cumul est déjà ouvert et visible, pas de notification système (la cloche suffit). Icône : celle de l'appli.

**C3. Accord de chaque téléphone.** Réglages → **Compte**, nouveau cadre « Notifications du stock sur ce téléphone » : bouton **« Activer »** (le navigateur demande l'autorisation, une fois), état affiché (« Activées » / « Refusées dans le navigateur » / « Non disponibles sur cet appareil »), bouton **« Essayer »** (envoie une notification d'essai à ce téléphone seulement). Jamais demandé tout seul à l'ouverture.

**C4. Réglage pour l'éteindre.** Le même cadre : bouton **« Désactiver »** (par téléphone). Il retire l'abonnement du téléphone et de la base. Réglage **par appareil**, comme l'apparence ; rien n'est coupé pour les autres téléphones. Pas d'heures de silence (non demandé).

**C5. Android et iPhone.** Android (Chrome) : ça marche directement. iPhone (iOS 16.4 ou plus) : seulement si le Cumul est **ajouté à l'écran d'accueil** (« Partager » puis « Sur l'écran d'accueil ») ; sinon le cadre le dit en une phrase, sans bouton. Sur un navigateur qui ne sait pas faire : « Non disponibles sur cet appareil ». Essais réels : Android seulement.

**C6. Qui envoie : une porte Cloudflare, sans clé dans le dépôt.** Une Pages Function `functions/push/[[chemin]].js` (même modèle que la porte de l'agent : un fichier, sans dépendance, servie avec l'appli sous `/push/…`, donc **aucun nouveau site** ni changement des en-têtes `_headers`). Elle chiffre et signe l'envoi (Web Push, VAPID, clé de signature ECDSA P-256) avec les fonctions du navigateur de Cloudflare, sans bibliothèque ; **le code du rappel du matin de Farm tasks fait déjà la même chose et sert de modèle** (à relire et adapter, pas à réinventer). Gratuit pour cette ferme (très en dessous des limites gratuites, non vérifié à la source). **C'est un service sur l'hébergeur : « vas-y » exprès de François au moment du code.**

**C7. Qui la déclenche, sans pouvoir la tromper.** Dès qu'une page (magasin, ou ferme pour l'envoi automatique) a **écrit** la notification `stock-fini`, elle appelle la porte avec **seulement l'identifiant** de la notification. La porte **relit elle-même la notification dans la base** (avec son propre compte), vérifie qu'elle existe et n'a pas déjà été envoyée, puis envoie. Un faux appel avec un identifiant inventé ne fait rien. Une page hors ligne appelle la porte au retour du réseau, après l'écriture.

**C8. Jamais deux fois.** La porte note chaque identifiant envoyé (`push/envoyes/<id>`, écriture une seule fois) ; l'identifiant sert aussi d'étiquette à la notification, pour que le téléphone remplace une copie au lieu d'en montrer deux.

**C9. Où sont les téléphones abonnés.** Dans la base, `push/abonnements/<identifiant>` : adresse du service de notification du navigateur, clés de chiffrement, appareil, date, personne. Écrit par le téléphone lui-même (profil `ferme`), lu et effacé par la porte seulement (un abonnement mort, réponse 404 ou 410 du service, est effacé). Nouveau nœud de premier niveau : il rejoint la sauvegarde de nuit (règle d'`AGENTS.md`, `tests/regles.cjs` le vérifie). Un abonnement seul ne permet pas d'envoyer : il faut la clé privée. Le nœud `push` est exclu de la sauvegarde pour sa partie `cles`.

**C10. Comptes et secrets (règle 13 : Claude ne les voit jamais).** Même méthode que le rappel du matin de Farm tasks (`aurore-task`, `functions/rappel/`, déjà en service et essayé sur Android le 20/11) : (a) un compte Firebase `push@ferme.invalid`, profil `push` (François crée le compte, Claude pose le profil dans la console avec son accord, François colle les règles) ; (b) **un seul secret** dans Cloudflare, saisi par François : le mot de passe de ce compte (`PUSH_MDP`) ; (c) la **paire de clés d'envoi est créée par la porte elle-même** au premier appel et gardée dans la base (`push/cles`, lue et écrite par le profil `push` seulement, **exclue de la sauvegarde de nuit** comme `rappel/`) : ni François ni Claude ne la voient ni ne la saisissent. La clé publique est publique (servie aux téléphones par la porte). Pas de page de fabrication de clés.

**C11. Plusieurs fermes (règle 15).** Rien de propre à cette ferme dans le code : compte, adresse de la base, clé publique et texte du débouché viennent de la configuration et des réglages ; chaque ferme a ses propres clés et sa porte. Le titre « Le magasin a saisi son stock » est générique ; le nom du débouché vient des Réglages.

**C12. Les deux apparences.** Le cadre des Réglages est habillé en classique et en pixel art (bloc `PIXEL-ART-DEBUT`…`FIN`) ; tests relancés avec `APPARENCE=pixel`. Pas de changement de la page du magasin, sauf l'appel de la porte après l'écriture (C7).

**C13. Hors ligne et appli.** `sw.js` reçoit l'événement de notification (affichage, appui) ; `CACHE` change. Aucun flux en direct de plus (toujours quatre au plus).

## Ce que ce contrat ne fait pas

- Pas d'envoi si **personne** ne rouvre ni ne déclenche : l'envoi automatique de 15 minutes est toujours écrit par une page ouverte (magasin ou ferme). Si le magasin saisit puis ferme tout sans appuyer, la notification n'arrive qu'à la prochaine ouverture d'une page. **Option au code** (accord de François, car elle touche l'horloge Cloudflare déjà en service) : l'horloge appelle la porte toutes les 5 minutes pour regarder la dernière saisie et envoyer le filet à l'heure exacte.
- Pas de notification pour chaque produit. Pas de quantités dans le texte. Pas de sens ferme → magasin. Aucune donnée existante modifiée ni effacée (règle 14) : le nœud `push` est nouveau.

## Découpage et réglage (d'après `docs/ROADMAP.md`)

1. **PR de code** : Opus 5.5 · Élevé (touche l'hébergeur, le chiffrement, la base et deux pages) : porte, cadre des Réglages, `sw.js`, appel dans les deux pages, règles (`fermees.json`, retour arrière `fermees-sans-push.json`), nouveau test `tests/push.cjs` (faux service de notification qui **déchiffre** l'envoi ; refus d'un identifiant inventé ; pas de doublon ; abonnement mort effacé ; Réglages en classique et pixel art), `tests/regles.cjs`, suite d'`AGENTS.md`.
2. **Mise en service, à François** : création du compte, saisie du mot de passe, collage des règles, « vas-y » pour la porte (rien n'est créé chez Cloudflare avant). Pas-à-pas `docs/PAS_A_PAS_PUSH.md` écrit avec le code.
3. **Essai réel** : François, puis Aurore, sur leurs Android (« Activer », « Essayer », puis un vrai stock du magasin).

## Points confirmés par François le 9/12/2026 (cartes de décision, selon les recommandations)

1. **Texte « incomplet »** (C2) : « Le stock du magasin est incomplet » pour l'envoi automatique ; recommandé, car dire « a saisi son stock » alors qu'il manque des quantités tromperait.
2. **Porte dans l'appli (Pages Function), plutôt qu'un Worker à part** (C6) : recommandé (aucun site de plus, pas de changement de `_headers`) ; contrepartie : pas de minuterie propre, d'où l'option de l'horloge.
3. **Filet de l'horloge toutes les 5 minutes** (limites) : recommandé de **ne pas** le faire d'abord, et de le décider après l'essai réel.
