# Contrat : barre « Préparé » à la place des caisses dans l'onglet Préparation (étape 57)

*Rédigé le 16/12/2026, à la demande de François. Maquette cliquable validée par François le 16/12 à 21 h 20 (« Ok, je valide, tu rédiges le contrat et tu codes », version « Proposition »), puis « tu mets en ligne ». Ce fichier ne change rien à l'appli : le code suit dans une PR à part.*

## Ce que veut François

Message du 16/12 : « Dans l'onglet Préparation, on retrouve de nouveau la barre de remplissage récoltée […] et on retrouve aussi les caisses à remplir. Je voudrais qu'on enlève toute la partie caisse à remplir et qu'on la remplace par une barre de chargement, mais qui soit identique à récolter, qui fonctionne de la même façon, mais pour la préparation de commandes. »

Maquette validée : https://claude.ai/artifact/GfTVhbG44h7oGstQgdoNdi (captures dans les fichiers du projet, `barre-preparation/`). Elle a été faite sur la vraie appli, avec la liste d'exemple des tests, jamais avec les données de la ferme.

## Le contrat

**C1. Les caisses quittent l'onglet Préparation.** La carte « Caisses · … à remplir » (avec son détail, les rappels « Élastiques » et « Emballages », la case « Une caisse par circuit » et les notes) n'est plus affichée dans l'onglet Préparation. **Elle reste telle quelle dans l'onglet Récolte** : rien ne change dans son calcul ni dans son affichage là-bas.

**C2. Une barre « Préparé » à sa place.** Sous la barre « Récolté », une carte « Préparé » **faite exactement comme la barre « Récolté »** : titre et pourcentage, barre, « X sur Y kg, A sur B unités » ; la flèche ouvre deux petites barres « Unités » et « Kilos », chacune avec son pourcentage et « Reste : … », puis une note. Mêmes styles, en classique et en pixel art.

**C3. Même calcul que la barre « Récolté », ligne par ligne.** Chaque ligne de la Préparation (un produit pour un client) compte pour sa quantité de ce client, lue comme la barre « Récolté » lit la sienne : les kilos (et les grammes) dans « Kilos », tout autre « nombre + mot » (bottes, bouquets, pièces…) dans « Unités » ; la barre du haut additionne kilos et unités (1 unité compte comme 1 kg, décision du 04/11/2026). La quantité d'un colis est son contenu (« 2 colis » de 5 kg = 10 kg ; « 1 petit colis bois » de 10 bouquets = 10 bouquets), des unités au poids moyen comptent leurs kilos. Une ligne sans quantité lisible (tomates « tout ») n'est pas comptée et la note la nomme. Sur une même liste, les totaux des deux barres sont donc les mêmes (sauf ces lignes non lisibles).

**C4. Ce qui fait avancer la barre.** Une ligne compte comme « préparée » dès qu'elle est cochée dans l'onglet Préparation (`prep/<client>/<produit>`, partagé entre les téléphones). La coche « Commande prête » d'un client ne change pas la barre : seules les lignes comptent. Les coches de récolte ne la changent pas non plus.

**C5. Annulations.** Une ligne dont la récolte est annulée, ou qui est annulée pour ce client, sort du total (comme une récolte annulée sort de la barre « Récolté ») ; la note les nomme.

**C6. Sans filtre.** Comme la barre « Récolté », la barre « Préparé » compte toutes les commandes du jour, même quand un seul client est choisi dans les puces de circuit. La note le dit.

**C7. La barre « Récolté » reste** au-dessus, dans l'onglet Préparation (version « Proposition » de la maquette, choisie par François ; la variante « sans la barre Récolté » n'est pas retenue).

**C8. Ouverte ou fermée sur cet appareil.** La flèche de la barre « Préparé » s'ouvre et se ferme comme celle de « Récolté », et l'appareil s'en souvient (réglage d'affichage local, jamais dans la base), indépendamment de « Récolté ».

**C9. Rien d'autre ne change.** Aucune écriture nouvelle dans la base, aucune règle, aucune donnée de la ferme touchée, aucune migration. La page du magasin, l'onglet Récolte, la Semaine et les Réglages sont inchangés. Pas de nouveau flux en direct.

**C10. Plusieurs fermes (règle 15).** Rien de propre à cette ferme : la barre lit les clients, produits et conditionnements de la liste du jour, quels qu'ils soient.

**C11. Vérifications.** Nouveau test `tests/barre-preparation.cjs` (téléphone et ordinateur, classique et `APPARENCE=pixel`) : plus de caisses dans Préparation et toujours dans Récolte ; barre à 0 %, puis avance à chaque ligne cochée, d'un téléphone à l'autre ; « Commande prête » sans effet ; lignes annulées hors du total ; mêmes totaux que « Récolté » sur la liste d'exemple ; filtre sans effet ; flèche gardée après rechargement ; base inchangée hors coches. Toute la suite d'`AGENTS.md` relancée, en classique et en pixel art. `CACHE` de `sw.js` changé.

## Modèle et effort

Code en **Opus 5.5 · Élevé** (ligne 57 de `docs/ROADMAP.md`). Ce contrat : Opus 5.5 (le fil avait été passé en Opus 5.5 par François).
