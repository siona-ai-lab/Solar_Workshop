# Vérifications du prototype

Vérifications réalisées le 13 octobre 2026, localement, avant toute publication.

## Automatisation

`node --test tests/*.test.cjs` : **37 tests réussis** après ajout du moteur instantané (23 tests existants et 14 nouveaux).

- Dimensions et perpendicularité dans le plan local pour plusieurs latitudes et rotations.
- Convention d'azimut et dessin dans les deux sens, avec cas d'antiméridien.
- Duplication sans partage d'identité ou de coordonnées mutables.
- Sauvegarde/rechargement des rectangles orientés et conservation des inconnus.
- Rejet des formats/versions non pris en charge, identifiants en doublon, géométries invalides et dates incohérentes.
- Projet Unicode de 200 champs : même budget de 5 Mo UTF-8 à l'import et à l'export.
- Chevauchements partiels, rectangles identiques, inclusions et croisements de rectangles tournés refusés.
- Contacts de bord et de coin acceptés ; intrusion de 1 mm refusée ; enveloppes englobantes communes sans intersection acceptées.
- Saisie, import et export invalides refusés sans mutation des entrées ; duplications successives dans des emplacements libres.
- Méthodes réelles de dessin, déplacement, redimensionnement et rotation exercées avec une enveloppe Leaflet simulée : aucune géométrie conflictuelle n'est appliquée.

`node --check` : syntaxe de `app.js` et `map-editor.js` valide. Toutes les ressources locales référencées par le HTML existent ; pas d'identifiant HTML dupliqué. Empreintes des sept fichiers Leaflet vérifiées avec `shasum -a 256 -c SHA256SUMS`.

## Essais dans le navigateur

Le tableau ci-dessous décrit les essais de la première livraison, avant l'ajout du contrôle d'intersection. Les nouveaux cas de collision sont couverts par les tests automatisés ci-dessus.

| Parcours | Résultat observé |
| --- | --- |
| Ouverture du projet local | Carte SWISSIMAGE et interface chargées. |
| Ajout au centre | Rectangle 20 × 30 m, aire 600 m². |
| Saisie des dimensions et orientation | Exemple 24.5 × 36 m, 145°, aire 882 m² ; liste et carte actualisées. |
| Duplication | Identifiant distinct, copie décalée, paramètres modifiables indépendamment. |
| Dessin en deux clics | Quatrième rectangle créé, dimensions issues de ses deux coins. |
| Déplacement de la poignée centrale | Champ déplacé sans modifier ses dimensions ni les autres champs. |
| Redimensionnement d'un angle | Coin opposé conservé ; aire et propriétés actualisées. |
| Rotation par poignée | Orientation actualisée, dimensions conservées. |
| Annuler / Rétablir | Rotation restaurée, puis suppression d'un champ annulée. |
| Note puis rechargement immédiat | Dernière saisie conservée sans quitter le champ avant de recharger. |
| Export JSON | Fichier téléchargé et validé par le modèle : quatre champs, paramètres et notes conservés. |
| Import du fichier exporté | Quatre champs restaurés dans l'éditeur. |
| Recherche « Lausanne » | Résultats geo.admin.ch obtenus et centrage sur un résultat. |
| Largeur nulle | Saisie refusée, message explicite ; géométrie valide précédente conservée. |
| Fond sans carte | Champs et commandes d'édition disponibles sur fond local. |
| Largeur 390 px | Contrôle DOM : absence de débordement horizontal ; ajout au centre fonctionnel. |

L'interface a été examinée visuellement à largeur normale et à 1440 px. La capture automatisée a ensuite cessé de répondre dans le navigateur intégré ; la vue étroite a été contrôlée par l'état du DOM et les interactions, sans capture visuelle finale. Aucun test sur un téléphone physique n'a été effectué.

## Livraison du calcul instantané

Les 14 nouveaux tests couvrent la migration v1/v2, les observateurs, les propriétés optiques, le contrôle solaire sur le cas publié SPA, les saisons/jour/nuit, l’année bissextile, les heures suisses ambiguës/inexistantes, la coplanarité, les axes WGS84/ENU, la réflexion vectorielle, les intersections intérieures et sur arêtes, les incidences rasantes, les inconnus, les distances hors domaine et les signatures d’entrées. Le minimum angulaire est également confronté à un balayage indépendant de 35 configurations, avec 3321 points par surface.

Essais navigateur supplémentaires du 13 octobre 2026 :

- Création d’une surface, saisie de ses paramètres, aperçu en coupe et calcul de l’aire inclinée.
- Création d’un observateur, coordonnées/altitudes/hauteur modifiables ; restauration après rechargement.
- Cas de réflexion attendu détecté ; résultat retiré immédiatement après modification de l’ouverture du faisceau.
- Deux champs et deux observateurs : quatre résultats distincts ; données manquantes affichées comme calcul incomplet.
- Suppression d’un observateur annulée ; résultats précédents invalidés.
- 29 mars 2026 à 02:30 en Suisse refusé ; 25 octobre à 02:30 calculé aux deux occurrences UTC+2 et UTC+1.
- Import d’un ancien projet v1 : paramètres conservés, confirmation 3D décochée, calcul non effectué sur une surface non confirmée.
- Import et exécution de l’exemple fictif v2 : reflet potentiel de la toiture A, toiture B hors faisceau.
- Largeur de 390 px : pas de débordement global ; le tableau dispose de son propre défilement horizontal. Contrôle visuel des panneaux, carte et contrôles.
- Aucun message d’erreur JavaScript capturé pendant ces essais.

## Portée

Ces tests vérifient l’éditeur et les contrats numériques du prototype instantané. Le contrôle d’un cas solaire publié n’est pas une certification de précision sur l’ensemble des dates et lieux. Aucune validation de terrain, comparaison complète à Blendtool, photométrie ou conclusion de conformité n’est revendiquée. Les hypothèses et limites sont documentées dans `04-calcul-instantane.md`.

Le mode sans fond a été utilisé ; aucune carte de Suisse n'est embarquée. Le fonctionnement hors réseau dépend également de l'accès préalable aux fichiers locaux et de la disponibilité du stockage du navigateur.

## Livraison annuelle — 14 octobre 2026

Commande : `node --test tests/*.test.cjs` — **53 tests réussis** (37 existants + 16 annuels). Syntaxe de tous les JS vérifiée, identifiants HTML uniques, références DOM et ressources locales contrôlées.

Couverture nouvelle : calendrier suisse 365/366 jours et journées de 23/25 h, union/soustraction d’intervalles, priorité d’un reflet connu sur l’incertitude d’un autre champ, affinement analytique des frontières, optimisation conservative comparée au moteur instantané, année réelle complète, comparaison d’une journée avec un balayage à la seconde, absence de double comptage lors de reflets simultanés, inconnus et distances hors domaine, CSV, annulation et messages tardifs, moteur de repli sans Worker et chargement effectif du script Worker. Régression UI : une année saisie ne doit pas être remplacée par l’ancienne lors d’une autre saisie.

Vérifications navigateur sur `http://127.0.0.1:8766/` :

- Exemple 2026 : progression, résultat annuel, graphique mensuel, détail quotidien et plages horaires.
- Export du bilan CSV téléchargé et contenu vérifié.
- Annulation en cours de calcul : aucun bilan affiché ; modification d’un champ pendant le calcul : arrêt et invalidation.
- Année 2024 : 29 lignes en février, puis année restaurée après rechargement ; les résultats eux-mêmes ne sont pas persistés.
- Altitude d’observateur vide : bilan explicitement partiel avec durée indéterminée, motif affiché.
- Deux observateurs : bilan indépendant pour chacun, sélection du détail, suppression invalidant les résultats.
- Petit écran 390 × 844 : pas de débordement horizontal global (largeur de page 375 px), tableaux et graphique défilants dans leurs conteneurs.
- Aucune erreur JavaScript observée dans la console lors de ces essais.

L’ouverture directe `file://` n’a pas été testée dans le navigateur : l’outil de test interdit ce protocole. Le repli découpé sans Worker a été vérifié automatiquement (annulation et identité du résultat d’un cas statique). Aucun contournement de cette restriction n’a été effectué.

Sur l’exemple fictif 2026 : environ 329.44 h de reflets détectés, 82.30 h indéterminées hors reflets, maximum quotidien détecté 244.30 min, 99 jours avec reflets. Ces nombres contrôlent le logiciel et ne décrivent pas un site réel. Une partie des incertitudes provient du traitement conservateur des éclairages rasants. Ce bilan n’est ni une comparaison validée avec Blendtool ni une conclusion réglementaire.

## Tableau de décision — 27 octobre 2026

`node --test tests/*.test.cjs` : **68 tests réussis**, dont 15 nouveaux tests du tableau de décision. Le moteur annuel n’a pas changé. Les essais décrits dans la livraison précédente restent historiques ; le graphique mensuel et les tableaux de détail sont désormais remplacés par le tableau de décision.

Vérification dans le navigateur intégré sur serveur HTTP local :

- Exemple 2026 : une ligne, surface inclinée totale 1324.05 m², distance minimale 49.99 m, rapport maximal 0.7737, angle maximal 42.30°, classes de jours 0 / 0 / 99 et durée 329.44 h. Indicateur « Critique », bilan partiel et 82.30 h indéterminées accessibles sous les diagnostics.
- Export CSV téléchargé et relu : colonnes du tableau, valeur annuelle non arrondie à l’affichage, statut partiel, inconnus, motifs et versions présents.
- Cas synthétique avec altitude de l’observateur abaissée à 450 m : observateur derrière les surfaces, zéro reflet et indicateur « Non critique » sur bilan complet.
- Altitude de l’observateur effacée : distance, rapport et angle indisponibles, temps marqués partiels et indicateur « À compléter ». Aucun indicateur vert.
- Modification d’année ou d’altitude : tableau précédent immédiatement masqué. Année et altitude de l’exemple restaurées ensuite.
- Petit écran 390 × 844 : largeur de page utile 375 px, sans débordement global ; tableau de 1080 px dans son propre conteneur de 337 px. Défilement horizontal au clavier vérifié. Boutons d’exports détaillés lisibles.

Les limites d’échantillonnage et d’interprétation restent celles des contrats annuels et du tableau. Ces vérifications contrôlent le logiciel ; elles ne constituent pas une validation de terrain.

## Altitudes automatiques — 28 octobre 2026

`node --test tests/*.test.cjs` : **85 tests réussis**, dont 17 tests du service de terrain et de son cycle de requêtes. La conversion WGS84–MN95 est confrontée à l’exemple numérique officiel de swisstopo. Les tests couvrent aussi les erreurs réseau/HTTP, les réponses invalides, le délai maximal, le cache, la couverture suisse, les choix manuels, les déplacements et les réponses tardives. Le scénario physique multi-champs préexistant renseigne désormais explicitement le terrain de son champ dupliqué : une duplication ne reprend plus l’altitude de l’emplacement initial.

Essais dans le navigateur intégré sur HTTP local, avec le service public réel :

- Création d’un champ et d’un observateur à Lausanne : altitude 492.7 m automatiquement affichée pour les deux, avec provenance « Terrain LN02 · swisstopo ».
- Correction manuelle à 510.25 m, puis bouton de retour au service : provenance manuelle puis récupération de la valeur automatique.
- Changement de coordonnées de l’observateur : altitude immédiatement vide et résultat annuel masqué ; nouvelle altitude 487.2 m. Changement du centre du champ : même retrait puis nouvelle valeur 492.3 m.
- Position étrangère testée à 46° N, 6° E : message explicite de couverture suisse et valeur vide, sans altitude LN02 inventée.
- Duplication : nouvelle altitude 493.8 m récupérée à la position de la copie, différente de celle du champ d’origine.
- Export JSON téléchargé et relu : deux champs et un observateur avec valeur, source `swisstopo`, position identique au centre actuel et date ISO de récupération. Réouverture de la page : valeurs et provenance conservées.
- Déplacement réel de la poignée centrale : centre modifié, ancienne altitude retirée et nouvelle recherche affichée. La commande Annuler restaure en une étape le centre et l’altitude précédents.
- Petit écran 390 × 844 : provenance et bouton de reprise lisibles ; largeur utile et largeur de page identiques à 375 px, sans débordement horizontal.

Syntaxe de tous les fichiers JS, références DOM, identifiants HTML uniques, présence des ressources locales et `git diff --check` vérifiés. Aucun changement n’est apporté au calcul solaire ou aux règles du tableau annuel.
