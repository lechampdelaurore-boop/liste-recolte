# Format d'une liste de récolte

> **Depuis l'étape 13D (08/11/2026), les listes ne s'écrivent plus à la main** : la liste de chaque jour de récolte est calculée par l'appli depuis l'onglet Semaine (voir `README.md`, « La liste de récolte de chaque jour »), avec les mêmes champs que ci-dessous. Ce format reste celui des listes faites avant 13D, qui l'emportent pour leur date et s'ouvrent aussi par `?liste=AAAA-MM-JJ`. **Depuis le 3/12/2026, le dépôt (public) ne contient plus de liste de la ferme** : `listes/2026-11-04.json` et `listes/actuelle.json` ont été retirés ; exemple pour les tests : `tests/donnees/listes/2026-11-04.json`. Ne pas remettre de liste réelle dans le dépôt.

Un fichier par jour de récolte : `listes/AAAA-MM-JJ.json`. `listes/actuelle.json` désigne celle qui s'ouvre : `{"liste": "2026-11-04"}`.

## Exemple commenté

```jsonc
{
  "id": "2026-11-04",                       // identique au nom du fichier ; sert aussi de clé dans la base partagée
  "titre": "Récolte du mercredi 4 novembre",
  "pour": "Livraisons du jeudi 5 et marché du vendredi 6 novembre 2026",
  "source": "Cumul envoyé par François le 03/11/2026, ...",   // affiché en bas de page
  "colisages": {                             // facultatif : autres colis que les caisses, par code de caisse
    "bois": {"PB": "Petit colis bois", "PH": "Moyen colis bois", "GB": "Grand colis bois", "GH": "Grand colis bois"}
  },
  "circuits": [                              // ordre d'affichage des circuits
    {"id": "ta", "nom": "Très Allier", "court": "TA"},
    {"id": "mk", "nom": "Marché ven.", "court": "Marché"},
    {"id": "lv", "nom": "Locavore", "court": "Locavore", "colisage": "bois"}   // ce circuit part en colis bois
  ],
  "items": [
    {
      "id": "bette",                         // unique, minuscules, sans espace ni . # $ [ ] /
      "produit": "Bette",
      "zone": "Tunnel",                      // sert aux puces de zone
      "ou": "T4-2 (bette S36), sinon B2-8/9",// emplacement, texte libre
      "caisse": "GH",                        // PB, PH, GB, GH, ou null si pas de caisse
      "condit": "5 kg",                      // conditionnement d'un colis ; « N kg » permet le calcul des kg par circuit
      "circ": {                              // quantité par circuit
        "ta": 1,                             //   nombre = colis (0,5 = demi-colis) → compté dans les caisses
        "mk": 1.5,
        "ps": 3.5,
        "lv": "1 × 1 kg + 4 × 500 g"         //   texte = autre unité (sachets, bottes, pièces) → pas compté dans les caisses
      },
      "total": "6 colis + 3 kg",             // affiché en gros dans la vue Récolte
      "kg": "33 kg"                          // affiché en petit sous le total
    }
  ]
}
```

## Champs

| Champ | Obligatoire | Notes |
|---|---|---|
| `id` | oui | Date de récolte `AAAA-MM-JJ`. Changer d'`id` repart avec des cases vides. |
| `titre`, `pour`, `source` | oui | Textes affichés. `source` doit dire d'où viennent les chiffres et à quelle date. |
| `colisages` | non | Voir [Colisage par circuit](#colisage-par-circuit). |
| `circuits[]` | oui | `id` court (sert de clé dans `circ`), `nom` (puce de filtre), `court` (vue Détail, cachée depuis le 04/11/2026), `colisage` (facultatif, nom d'un colisage de `colisages`). Un circuit sans aucune quantité n'a pas de puce. |
| `items[].id` | oui | Garder le même `id` d'une semaine à l'autre pour un même produit. |
| `items[].zone` | non (masqué depuis le 04/11/2026) | Libellés : `Tunnel`, `Plein champ`, `Stock` (lieu réel, d'après les planches Ouvre ta ferme : T = tunnel, B = plein champ). Ne pas inventer d'autre regroupement. L'ordre des puces suit le premier produit de chaque zone. |
| `items[].caisse` | oui | Code du cumul. `null` pour les produits hors caisse (tomates « tout », persil en botte, courges à la pièce). |
| `items[].circ` | oui | Nombre = colis ; texte = autre unité. Un texte en kilos seuls (`"5 kg"`, hors colis) compte pour une caisse de plus. Un circuit absent ou à 0 n'est pas affiché. |
| `items[].total`, `items[].kg` | oui | Calculés à la main (colis × conditionnement, plus les autres unités). L'appli ne les recalcule pas. La barre de progression lit `kg` : écrire « N kg », « N g » ou « N mot » (bottes, bouquets, pièces…), reliés par « + ». Un texte sans nombre (« tout ») n'est pas compté. |

## Colisage par circuit

Par défaut, un colis part dans la caisse de son code (`caisse` : PB, PH, GB, GH). Un circuit qui livre dans d'autres colis porte `"colisage": "<nom>"`, et `colisages.<nom>` donne, pour chaque code de caisse, le colis à prendre à la place. Pour ce circuit, l'appli affiche et compte ce colis-là au lieu de la caisse ; les autres circuits du même produit gardent la caisse.

Au Champ de l'Aurore : Panier adéquat et Ferme Deschamps sont en colis bois (04/11/2026) ; Locavore est en caisses plastiques depuis le 18/11/2026. Recopier `colisages` et les `colisage` des circuits depuis `referentiel/conditionnements.json` (clés `colisages` et `circuits_colisage`). Un autre colisage ou une autre ferme : ajouter une entrée dans `colisages`, sans toucher à l'appli.

## Règles pour remplir

- Le type de caisse (`caisse`) et le conditionnement (`condit`) se prennent dans **`referentiel/conditionnements.json`** (73 produits, tiré de l'onglet « Liste produits » du cumul). Recopier `unite` dans `condit`. Si le produit n'y est pas, demander à François et l'ajouter au référentiel.

- Les quantités viennent du **cumul** (colis × conditionnement) et des commandes des circuits. Locavore : quantité = Qté × Format (500 g, 1 kg, 1 u).
- Ne jamais inventer une quantité ou un conditionnement : si une valeur manque (par exemple un conditionnement affiché « 0% » dans le cumul), demander à François.
- Lieu masqué dans l'appli depuis le 04/11/2026 : `zone` et `ou` sont facultatifs. Si on les remplit quand même, ils viennent de l'assolement Ouvre ta ferme ; indiquer sa date dans `source`.
- Vérifier le fichier avant d'envoyer : `python3 -c "import json;json.load(open('listes/AAAA-MM-JJ.json'))"`.
- Envoyer le fichier **par une PR**, jamais directement sur `main` (décision du 03/11/2026) : `listes/AAAA-MM-JJ.json` et `listes/actuelle.json` dans la même PR, test vert avant de fusionner.
