# Pas-à-pas : mettre en service la notification du stock sur le téléphone (étape 26)

*Écrit le 9/12/2026 avec le code (`functions/push/[[chemin]].js`, contrat `docs/CONTRAT_NOTIFICATIONS_TELEPHONE.md`). Sept actions. Le mot de passe du compte `push` est un secret : **François le choisit et le saisit lui-même**, dans Firebase et dans Cloudflare (règle 13) ; Claude ne le voit jamais. Claude peut ouvrir les bonnes pages dans le navigateur de l'appli Claude, faire ce qui n'est pas un secret (le profil de l'action 3), et vérifier à la fin. Même méthode que le rappel du matin de Farm tasks (20/11).*

## Ce que fait ce programme, en bref

- Quand le magasin a saisi son stock, **les téléphones de la ferme qui l'ont activé reçoivent une notification, appli fermée** : « Le magasin a saisi son stock » (ou « Le stock du magasin est incomplet » pour l'envoi automatique quand des produits n'ont pas de quantité), avec en dessous le débouché, la semaine et le nombre de produits. Aucune quantité ni prénom. Un appui ouvre le Cumul sur l'onglet Semaine, page Stock.
- C'est le **double sur le téléphone de la notification de la cloche** (étape 25) : jamais une par produit, jamais deux fois la même. Si le Cumul est déjà ouvert à l'écran, pas de notification du téléphone : la cloche suffit.
- Un petit programme servi **avec l'appli, sur le même site Cloudflare**, seulement aux adresses `https://liste-recolte.pages.dev/push/…`. Aucun nouveau site, aucun changement des en-têtes de sécurité.
- Il se connecte à la base avec un compte au profil `push`, qui lit seulement les notifications du magasin et le nom des débouchés, et ses propres données (`push/`). Il ne peut rien écrire dans la semaine, les listes ou le magasin.
- La **paire de clés d'envoi** est créée par le programme lui-même au premier appel et gardée dans la base (`push/cles`), que seul le compte `push` lit, **exclue de la sauvegarde de nuit**. Personne n'a de clé à copier.
- **Tant que les actions 1 à 5 ne sont pas faites**, le programme répond « pas encore installées » et rien ne change : la cloche marche comme avant, le bouton « Activer » de Réglages → Compte dit que le programme n'est pas encore installé.
- Coût : 0 € (offre gratuite de Cloudflare : 100 000 appels par jour ; ici quelques appels par semaine ; non vérifié à la source le 9/12).

## Action 1 : sauvegarder la base (console Firebase)

Règle 14 : une sauvegarde avant de changer les règles. Console Firebase, **Realtime Database**, onglet **Données**, menu **⋮**, **Exporter au format JSON**. Le fichier va dans vos Téléchargements. (La sauvegarde de chaque nuit existe aussi, mais celle-ci est juste avant le changement.)

## Action 2 : créer le compte `push` (console Firebase)

1. **Authentication**, onglet **Utilisateurs**, **Ajouter un utilisateur**.
2. Adresse : `push@ferme.invalid` (ce n'est pas une vraie adresse, comme `rappel@ferme.invalid`).
3. Mot de passe : **un mot de passe long, choisi par vous**, gardé dans votre gestionnaire de mots de passe (il ne sert qu'à l'action 5). Ne l'envoyez pas à Claude.
4. Le compte apparaît avec un **UID** (suite de lettres et de chiffres). L'UID n'est pas un secret : vous pouvez le donner à Claude pour l'action 3.

## Action 3 : donner au compte le profil `push` (console Firebase)

**Realtime Database**, onglet **Données**, sous `profils`, ajouter une entrée : clé = l'UID de l'action 2, valeur = `push`. Claude peut le faire dans le navigateur avec votre accord.

## Action 4 : publier les règles (console Firebase)

1. **Realtime Database**, onglet **Règles** : copier le texte actuel dans un fichier (retour arrière). Il doit être identique à `docs/regles-base/fermees-sans-push.json` ; sinon, s'arrêter et le dire à Claude.
2. Effacer **tout** le texte, coller exactement `docs/regles-base/fermees.json`, **Publier**.
3. Ce que ces règles ajoutent, et seulement cela :
   - un nœud `push/` : `push/abonnements/<id>` (chaque téléphone de la ferme y écrit ou efface son propre abonnement ; seul le compte `push` les lit et efface ceux qui ne répondent plus), `push/envoyes/<id>` (le compte `push` note chaque notification envoyée, une seule fois : c'est ce qui empêche un doublon), `push/cles` (clés d'envoi, compte `push` seulement) ;
   - le compte `push` **lit** `notifs/ferme` (les notifications du magasin) et `listes/reglages/debouches` (pour le nom du débouché) ;
   - la sauvegarde de nuit lit `push/abonnements` et `push/envoyes`, **jamais** `push/cles`.
   Aucune donnée existante n'est modifiée.

## Action 5 : saisir le mot de passe et redéployer (tableau de bord Cloudflare)

1. **Workers & Pages**, projet **liste-recolte**, **Paramètres** (*Settings*), **Variables et secrets**, environnement **Production**.
2. **Ajouter**, type **Secret** : nom `PUSH_MDP`, valeur : le mot de passe de l'action 2. **Enregistrer**. Le nom s'écrit exactement ainsi.
3. Onglet **Déploiements**, dernier déploiement de **Production**, menu **⋯**, **Réessayer le déploiement**. Attendre qu'il soit vert (le secret ne sert qu'aux déploiements faits après sa saisie).

## Action 6 : vérifier (n'importe quel navigateur ; Claude peut le faire)

Ouvrir **https://liste-recolte.pages.dev/push/etat**. Attendu :

```
réglage Cloudflare PUSH_MDP : saisi
compte « push » : connecté
clés d'envoi : prêtes
notifications du magasin : lisibles
téléphones abonnés : 0
PUSH PRÊT
```

Sinon, la page dit ce qui manque : « PUSH_MDP : manquant » (action 5), « identifiant ou mot de passe refusé » (mots de passe différents entre les actions 2 et 5), « la base refuse » (action 3 ou 4). Cette page ne montre aucune donnée de la ferme. Ensuite, Claude fait mettre à jour la sauvegarde de nuit (dépôt `outils-de-la-ferme` : ajouter `push/abonnements` et `push/envoyes`) : **seulement après l'action 4**, sinon la sauvegarde serait refusée.

## Action 7 : activer chaque téléphone, puis essayer pour de vrai

1. Sur le téléphone Android de François : ouvrir le Cumul, **Réglages → Compte**, cadre « Notifications du stock sur ce téléphone », **Activer**. Chrome demande l'autorisation une fois : **Autoriser**. Le cadre dit « Activées sur ce téléphone ».
2. **Essayer** : une notification « Essai · Le magasin a saisi son stock » arrive dans les secondes qui suivent (même appli ouverte).
3. Même chose sur le téléphone d'Aurore (avec son compte).
4. Essai réel : le magasin saisit son stock et touche « Envoyer une notification » (ou attend l'envoi automatique 15 minutes après sa dernière saisie, page ouverte). Le Cumul fermé, les téléphones reçoivent « Le magasin a saisi son stock ».
5. Pour arrêter sur un téléphone : **Désactiver** (les autres téléphones ne changent pas).

iPhone (non essayé) : il faut d'abord ajouter le Cumul à l'écran d'accueil (« Partager », puis « Sur l'écran d'accueil »), l'ouvrir depuis son icône, puis Réglages → Compte. Le cadre l'explique.

## Revenir en arrière

- **Tout couper** : supprimer le secret `PUSH_MDP` dans Cloudflare puis redéployer : le programme répond « pas encore installées », plus rien ne part. La cloche marche comme avant.
- **Couper le compte** : désactiver `push@ferme.invalid` dans Firebase (Authentication).
- **Règles** : recoller `docs/regles-base/fermees-sans-push.json` et **Publier**. Les données de `push/` restent dans la base sans servir.

## Ce qui a été vérifié (9/12/2026)

- `tests/push.cjs` sur les **émulateurs officiels de Firebase** avec les vraies règles et un faux service de notification qui **déchiffre** chaque envoi, en classique et en pixel art : textes (« a saisi son stock », « incomplet », sans quantité ni prénom), clés créées une seule fois, identifiant inventé refusé, jamais deux fois la même (même à deux appels en même temps), téléphone disparu effacé, notification de plus d'un jour pas envoyée, essai, 60 appels par minute au plus, mauvais mot de passe et règles pas publiées signalés ; droits de chaque compte sur `push/` ; dans la vraie appli : Activer, Essayer, Désactiver, refusées, iPhone, non disponibles ; l'envoi automatique de l'appli de la ferme et « Envoyer une notification » de la page du magasin arrivent sur le téléphone ; l'appui ouvre l'onglet Semaine, page Stock ; le service du téléphone (`sw.js`) ne montre rien quand le Cumul est à l'écran.
- `tests/regles.cjs` : la sauvegarde lit `push/abonnements` et `push/envoyes`, jamais `push/cles`.
- **Non vérifié** : le vrai Cloudflare et le vrai service de notification de Chrome (le navigateur des tests n'en a pas : son abonnement est simulé), les vrais téléphones, l'iPhone, les limites gratuites de Cloudflare.
