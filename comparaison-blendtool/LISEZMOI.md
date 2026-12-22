# Comparaison avec Blendtool

Six installations **fictives**, placées en plaine du Rhône près de Sion, pour comparer l’Atelier solaire et Blendtool sur les mêmes géométries. Les cas couvrent : toit incliné, champ au sol vu d’un coteau, façade quasi verticale, toit est, deux pans est-ouest (plusieurs champs) et reflets rasants. Dans deux cas (C1, C6), tous les reflets tombent à moins de 20° du Soleil : ils testent le double éblouissement.

Les projets se trouvent dans `projets/` et s’ouvrent dans l’Atelier avec « Ouvrir un projet ».

## Conditions communes

- Année 2026, heure suisse, sol plat, **sans masques** (bâtiments 3D et relief décochés), sans réfraction.
- Ouverture du faisceau 5°, angle de double éblouissement 20°.
- Hauteurs : la hauteur d’un champ est celle de son **centre** au-dessus du terrain ; celle d’un observateur, celle des yeux.
- Azimut de l’Atelier : nord 0°, est 90°, sud 180°, ouest 270°, dans le sens **descendant** de la pente. **Vérifier la convention de Blendtool** avant la saisie (certains outils comptent le sud à 0°).
- Dimensions : la « largeur » de l’Atelier est le côté horizontal (parallèle au faîte) ; sa « longueur » est l’emprise **au sol** dans le sens de la pente. Dans Blendtool, la **longueur** est le côté parallèle au faîte et la **largeur** se mesure le long de la pente. Les colonnes Blendtool ci-dessous sont déjà converties.

## Comment comparer

1. Saisir chaque cas dans Blendtool avec les valeurs ci-dessous (coordonnées, dimensions, orientation, hauteurs).
2. Dans l’onglet Analyse de Blendtool, relever pour l’observateur : heures par an, nombre de jours avec reflet, durée maximale par jour, premier et dernier jour, et la part de double éblouissement.
3. Reporter les valeurs dans `fiche-saisie.csv` (colonnes `blendtool_…`).
4. Pour C5, relever les deux pans **séparément** dans Blendtool : l’Atelier donne le cumul, sans double compte des reflets simultanés.

Écarts attendus, à noter plutôt qu’à corriger : pas de temps différent (l’Atelier affine les transitions à la seconde), Soleil traité comme un disque, et définition du double éblouissement.

## C1 · Toit sud 30°, fenêtre à l’ouest

| Champ | Centre (lat, lng) | Atelier : largeur × longueur au sol | Blendtool : longueur × largeur | Azimut | Inclinaison | Hauteur du centre | Terrain |
|---|---|---|---|---|---|---|---|
| Toit sud | 46.229, 7.36 | 20 × 10 m | 20 × 11.55 m | 180° | 30° | 8 m | 495 m |

| Observateur | Position (lat, lng) | Hauteur des yeux | Terrain | Distance et direction depuis le champ |
|---|---|---|---|---|
| Fenêtre étage | 46.2289551, 7.3591559 | 6 m | 495 m | 65 m, azimut 266° |

**Atelier, avec les altitudes du projet :** 0.0 h/an évaluées, 21.9 h/an de double éblouissement exclues (total 21.9 h/an), 89 jours avec reflet, au plus 16 min par jour, du 2026-03-15 au 2026-09-29.

**Blendtool :** voir les résultats plus bas, calculés avec les altitudes de Blendtool.

## C2 · Champ au sol sud 20°, maison sur le coteau

| Champ | Centre (lat, lng) | Atelier : largeur × longueur au sol | Blendtool : longueur × largeur | Azimut | Inclinaison | Hauteur du centre | Terrain |
|---|---|---|---|---|---|---|---|
| Champ au sol | 46.221, 7.33 | 60 × 20 m | 60 × 21.28 m | 180° | 20° | 1 m | 490 m |

| Observateur | Position (lat, lng) | Hauteur des yeux | Terrain | Distance et direction depuis le champ |
|---|---|---|---|---|
| Maison coteau | 46.2219432, 7.3279875 | 4 m | 560 m | 187 m, azimut 304° |

**Atelier, avec les altitudes du projet :** 3.0 h/an évaluées, 2.5 h/an de double éblouissement exclues (total 5.5 h/an), 55 jours avec reflet, au plus 7 min par jour, du 2026-01-01 au 2026-12-31.

**Blendtool :** voir les résultats plus bas, calculés avec les altitudes de Blendtool.

## C3 · Façade quasi verticale (85°) ouest, route à l’ouest

| Champ | Centre (lat, lng) | Atelier : largeur × longueur au sol | Blendtool : longueur × largeur | Azimut | Inclinaison | Hauteur du centre | Terrain |
|---|---|---|---|---|---|---|---|
| Façade ouest | 46.235, 7.38 | 15 × 0.7 m | 15 × 8.03 m | 270° | 85° | 6 m | 500 m |

| Observateur | Position (lat, lng) | Hauteur des yeux | Terrain | Distance et direction depuis le champ |
|---|---|---|---|---|
| Conducteur route | 46.2347754, 7.3785065 | 1.5 m | 500 m | 118 m, azimut 258° |

**Atelier, avec les altitudes du projet :** 68.7 h/an évaluées, 0.0 h/an de double éblouissement exclues (total 68.7 h/an), 130 jours avec reflet, au plus 55 min par jour, du 2026-04-17 au 2026-08-24.

**Blendtool :** voir les résultats plus bas, calculés avec les altitudes de Blendtool.

## C4 · Toit est 15°, immeuble à l’est

| Champ | Centre (lat, lng) | Atelier : largeur × longueur au sol | Blendtool : longueur × largeur | Azimut | Inclinaison | Hauteur du centre | Terrain |
|---|---|---|---|---|---|---|---|
| Toit est | 46.226, 7.345 | 30 × 12 m | 30 × 12.42 m | 90° | 15° | 7 m | 495 m |

| Observateur | Position (lat, lng) | Hauteur des yeux | Terrain | Distance et direction depuis le champ |
|---|---|---|---|---|
| Immeuble 4e étage | 46.2261347, 7.3461037 | 13 m | 495 m | 86 m, azimut 80° |

**Atelier, avec les altitudes du projet :** 110.4 h/an évaluées, 0.0 h/an de double éblouissement exclues (total 110.4 h/an), 157 jours avec reflet, au plus 46 min par jour, du 2026-04-04 au 2026-09-07.

**Blendtool :** voir les résultats plus bas, calculés avec les altitudes de Blendtool.

## C5 · Deux toits est-ouest 15°, observateur en hauteur

| Champ | Centre (lat, lng) | Atelier : largeur × longueur au sol | Blendtool : longueur × largeur | Azimut | Inclinaison | Hauteur du centre | Terrain |
|---|---|---|---|---|---|---|---|
| Pan est | 46.232, 7.3701039 | 30 × 8 m | 30 × 8.28 m | 90° | 15° | 6 m | 500 m |
| Pan ouest | 46.232, 7.3698961 | 30 × 8 m | 30 × 8.28 m | 270° | 15° | 6 m | 500 m |

| Observateur | Position (lat, lng) | Hauteur des yeux | Terrain | Distance et direction depuis le champ |
|---|---|---|---|---|
| Balcon nord | 46.2329652, 7.3695437 | 25 m | 500 m | 116 m, azimut 338° |

**Atelier, avec les altitudes du projet :** 15.8 h/an évaluées, 0.0 h/an de double éblouissement exclues (total 15.8 h/an), 40 jours avec reflet, au plus 33 min par jour, du 2026-01-01 au 2026-12-31. Par pan : Pan est 0.0 h ; Pan ouest 15.8 h.

**Blendtool :** voir les résultats plus bas, calculés avec les altitudes de Blendtool.

## C6 · Champ au sol faible pente 10°, reflets rasants vers une route au sud-ouest

| Champ | Centre (lat, lng) | Atelier : largeur × longueur au sol | Blendtool : longueur × largeur | Azimut | Inclinaison | Hauteur du centre | Terrain |
|---|---|---|---|---|---|---|---|
| Champ plat | 46.218, 7.315 | 50 × 30 m | 50 × 30.46 m | 180° | 10° | 1.5 m | 488 m |

| Observateur | Position (lat, lng) | Hauteur des yeux | Terrain | Distance et direction depuis le champ |
|---|---|---|---|---|
| Route sud-ouest | 46.2168771, 7.3125982 | 1.5 m | 488 m | 223 m, azimut 236° |

**Atelier, avec les altitudes du projet :** 0.0 h/an évaluées, 11.4 h/an de double éblouissement exclues (total 11.4 h/an), 40 jours avec reflet, au plus 21 min par jour, du 2026-06-02 au 2026-07-11.

**Blendtool :** voir les résultats plus bas, calculés avec les altitudes de Blendtool.


## Résultats relevés le 11 décembre 2026 (Blendtool v1.2.6)

Les cas ont été chargés dans Blendtool par token. **Blendtool remplace alors l’altitude du terrain du champ par celle de swissALTI3D** (il garde celle de l’observateur) : les altitudes du champ utilisées ci-dessous sont donc celles de Blendtool, et l’Atelier a été recalculé avec elles. Largeur arrondie à 0,1 m (pas de saisie de Blendtool). Durées totales, double éblouissement compris.

| Cas | Terrain du champ (Blendtool) | Atelier h/an | Blendtool h/an | Atelier jours | Blendtool jours |
|---|---|---|---|---|---|
| C1 Toit sud | 496.8 m | 0 | 16.6 | 0 | 84 |
| C2 Champ au sol | 480.7 m | 19.33 | 12.25 | 61 | 55 |
| C3 Façade ouest | 490.7 m | 50.8 | 44.35 | 89 | 83 |
| C4 Toit est | 483.3 m | 100.44 | 90.38 | 131 | 128 |
| C5 Pan est | 486.3 m | 0 | 0 | 0 | 0 |
| C5 Pan ouest | 486.2 m | 58.35 | 50.28 | 91 | 87 |
| C6 Champ plat | 479.3 m | 3.3 | 1.2 | 21 | 13 |

## D’où viennent les écarts

Le calcul de Blendtool s’exécute dans le navigateur ; son code (fichier public `assets/index-3489a98e.js`) a été lu et réécrit pour la comparaison. Cette réécriture retrouve les résultats de Blendtool à 1 % près pour C2, C3, C4 et C5.

**Même principe dans les deux outils.** Blendtool construit le contour réel du champ incliné vu depuis l’observateur, l’élargit de la moitié de l’« élargissement du faisceau » (2,5° pour 5°), et compte chaque minute où le reflet du Soleil tombe dedans. C’est le principe de l’Atelier, et 5° y désignent aussi l’ouverture totale.

**Différences de méthode, qui expliquent l’essentiel de l’écart restant :**

1. **Disque solaire.** Blendtool traite le Soleil comme un point ; l’Atelier tient compte de son rayon (environ 0,27°). C’est la principale cause : par exemple C3 passe de 44,5 h à 49,4 h avec le disque, C4 de 90,7 h à 97,6 h.
2. **Comptage des minutes.** Blendtool compte une série de n minutes comme n − 1 minutes et ignore la dernière série de l’année. Cela retire environ une minute par jour avec reflet (≈ 1,5 h/an pour C3).
3. **Contour en degrés d’azimut.** Blendtool élargit le contour dans un plan azimut/élévation, sans corriger l’azimut par le cosinus de l’élévation. L’effet grandit quand l’observateur voit le champ de haut (C2, environ 20 à 27°).
4. **Position du Soleil.** Blendtool utilise une formule approchée et toujours l’année 2005 ; l’effet mesuré est négligeable (moins de 1 %).

**Un cas où Blendtool compte un reflet impossible : C1.** Avec l’altitude de Blendtool, l’observateur se trouve sous le plan du toit, derrière sa face réfléchissante. Aucun reflet ne peut l’atteindre : l’Atelier donne 0 h. Blendtool ne vérifie pas de quel côté du plan se trouve l’observateur et compte 16,6 h.

**Reflets rasants (C6).** Les durées sont très faibles (1 à 3 h/an) et sensibles aux détails ; l’écart relatif n’y est pas significatif.

**Pièges pour comparer les deux outils :**

- dans Blendtool, la **longueur** est le côté parallèle au faîte et la **largeur** se mesure le long de la pente ; dans l’Atelier, la **longueur** est l’emprise **au sol** dans le sens de la pente ;
- l’altitude du terrain du champ vient toujours de swissALTI3D dans Blendtool ;
- le double éblouissement de Blendtool est une « boîte » (écart d’azimut **et** d’élévation inférieurs à 20°), autour du rayon réfléchi ; celui de l’Atelier est un angle de 20° mesuré depuis l’œil au point le plus brillant du champ (au centre du champ avant annual-1.11).

**Conclusion.** Sur une même géométrie, les deux outils concordent sur le fond. L’Atelier compte un peu plus (environ +10 à +15 % sur les cas courants), surtout parce qu’il tient compte du disque solaire, ce qui va dans le sens de la prudence. Il évite en outre les reflets comptés derrière la face.
