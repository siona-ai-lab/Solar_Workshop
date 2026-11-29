# Altitudes automatiques du terrain

Livraison du 28 octobre 2026. HTML/CSS/JavaScript, sans serveur applicatif ni dépendance supplémentaire. L’interface récupère l’altitude du terrain au centre de chaque champ et à la position de chaque observateur. La hauteur des panneaux et celle du point observé restent des paramètres distincts à renseigner.

## Services et référence

- [Get Point Height, geo.admin.ch](https://docs.geo.admin.ch/access-data/get-point-height.html) : `GET https://api3.geo.admin.ch/rest/services/height?easting=…&northing=…&sr=2056`, réponse JSON `{ "height": "…" }`.
- [Identification géographique](https://docs.geo.admin.ch/access-data/identify-features.html) sur `ch.swisstopo.swissboundaries3d-land-flaeche.fill`, avec tolérance nulle : une réponse valide contenant le pays `CH` est exigée avant la demande d’altitude.
- [swissALTI3D](https://www.swisstopo.admin.ch/fr/modele-altimetrique-swissalti3d) : terrain sans bâtiments ni végétation, référencé MN95 / NF02 (LV95 / LN02). La précision et l’âge dépendent des données locales ; la maille de 0.5 ou 2 m du produit ne constitue pas une garantie de précision du point renvoyé par l’API.

Le service de hauteur couvre aussi des territoires étrangers avec d’autres modèles. Les références altimétriques d’origine peuvent y être conservées : voir [swissALTIRegio](https://www.swisstopo.admin.ch/en/height-model-swissaltiregio). L’application limite donc le remplissage automatique au territoire suisse. Une liste de pays vide et valide signifie « hors territoire suisse » ; un schéma invalide, une réponse HTTP en erreur ou une panne reste une indisponibilité. Aucun de ces états ne produit une altitude nulle par défaut.

Les appels sont effectués depuis le navigateur, sans clé ni identifiants, avec les coordonnées du point. Ni noms, ni notes, ni paramètres optiques, ni résultats ne sont transmis dans ces appels. Les services sont accessibles gratuitement selon leurs [conditions d’utilisation](https://docs.geo.admin.ch/get-started/overview.html). Les altitudes déjà sauvegardées restent utilisables sans réseau.

## Conversion et limites

La carte conserve des coordonnées WGS84. `SolarTerrain.lv95` les convertit localement avec les [formules approchées officielles de swisstopo, décembre 2016, page 3](https://www.swisstopo.admin.ch/dam/en/sd-web/KLRCX9XIdXDu/ch1903wgs84-EN.pdf). Leur précision horizontale annoncée est de l’ordre du mètre. Aucune conversion d’altitude ellipsoïdale n’est appliquée : l’altitude provient directement du service de terrain.

Cette approximation convient au prototype et doit être prise en compte sur les pentes fortes, murs de soutènement, ruptures de terrain et à proximité immédiate de la frontière. Le contrôle de pays utilise la position ainsi convertie. La récupération d’un nombre avec une décimale ne prouve pas une exactitude décimétrique. Une altitude issue d’un relevé vérifié peut être saisie manuellement.

## Déclenchement et cycle des données

- Création et duplication : recherche à la nouvelle position. Une copie ne conserve pas l’altitude du champ d’origine.
- Déplacement d’un observateur, du centre d’un champ, ou redimensionnement déplaçant ce centre : retrait immédiat de l’altitude précédente et de sa provenance ; recherche à la fin du déplacement.
- Rotation ou modification de dimensions conservant exactement le centre : pas de nouvelle requête de terrain.
- Saisie des coordonnées : attente de 350 ms après la dernière modification valide. Les recherches antérieures sont annulées.
- Ouverture/restauration : les altitudes connues restent conservées. Les valeurs inconnues sans choix manuel sont recherchées. Un champ volontairement laissé vide en mode manuel reste vide.
- Correction manuelle : annulation de toute recherche pour cet objet, y compris pendant une saisie momentanément invalide. Le bouton « Utiliser l’altitude automatique » retire le choix manuel et lance une recherche ; il permet également de réessayer après une erreur.

Chaque requête appartient à un objet, un projet et une position exacte. Une réponse tardive après déplacement, suppression, import, nouveau projet ou annulation/rétablissement ne peut pas modifier le nouvel état. Les recherches sont suspendues pendant les glissements de poignées et de marqueurs, puis reprises à leur fin, y compris lorsqu’un déplacement est refusé.

Trois recherches d’altitude sont actives au maximum. Chaque recherche comprend le contrôle du pays puis la hauteur. Le délai maximal total est de 12 secondes. Les réussites seules sont conservées dans un cache mémoire de 600 positions maximum pendant 24 heures, avec leur date initiale de récupération. Une erreur n’entraîne pas de boucle de nouvelles tentatives.

Le retour d’une altitude complète la modification qui l’a déclenché, sans créer une étape indépendante dans l’historique. Les modifications manuelles, déplacements et remplacements de projet restent annulables. L’application conserve sa validation commune des imports et des collisions avant de lancer les recherches.

## Sauvegarde et calculs

`terrainAltitudeM` conserve la valeur terrain LN02 utilisée par les moteurs. L’extension compatible `terrainAltitudeInfo` conserve la source, la date et la position d’une récupération automatique, ou le choix manuel. Les anciens v1/v2 restent lisibles ; leur provenance n’est pas inventée. Le détail du contrat figure dans [le modèle de données](02-modele-de-donnees.md).

Toute nouvelle valeur terrain invalide les calculs instantané et annuel. Pendant une recherche ou après un échec sans saisie de remplacement, la valeur reste `null` et les moteurs gardent leur traitement des données incomplètes. Le téléchargement et la sauvegarde ne sérialisent pas les requêtes, les erreurs ni les caches.

## Validation

Les tests de `tests/terrain.test.cjs` confrontent la projection à l’exemple numérique publié par swisstopo et couvrent le service, les schémas invalides, les erreurs réseau et HTTP, le délai maximal, la couverture, le cache, la provenance, les déplacements, les réponses tardives, la saisie manuelle, les imports/remplacements, la suspension pendant les glissements et la limite de concurrence. Les vérifications visuelles sont décrites dans [le journal des essais](03-verification.md).
