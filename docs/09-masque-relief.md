# Masque du relief

La case **Relief** dans la barre de la carte applique le terrain nu aux calculs instantané et annuel. Le réglage est indépendant de **Bâtiments 3D** et est conservé dans le projet. Les hauteurs de panneaux et d’observateurs restent exprimées à partir de leur altitude terrain saisie ou récupérée.

## Préparation locale

```sh
python3 -m venv .local-data/relief-env
.local-data/relief-env/bin/pip install -r scripts/relief/requirements.txt
.local-data/relief-env/bin/python scripts/relief/preparer.py --jobs 12
```

Exécuter la préparation depuis la racine, puis servir la racine de l’atelier sur localhost. Le catalogue swissALTI3D sélectionne le millésime à 2 m le plus récent par kilomètre carré au moment de son inventaire. Le GeoTIFF swissALTIRegio est lu par fenêtres de sa grille à 10 m. Les sorties compactes et vérifiées par SHA-256 se trouvent dans `.local-data/relief`. La préparation reprend à partir des entrées déjà publiées dans l’index. Utiliser `--layer near` ou `--layer far` pour relancer une source seule. Pour mesurer le temps et la taille sur un secteur, utiliser `--bounds xmin ymin xmax ymax` en MN95.

Sources et attribution. [swissALTI3D](https://www.swisstopo.admin.ch/fr/modele-altimetrique-swissalti3d), [swissALTIRegio et attribution des modèles étrangers](https://www.swisstopo.admin.ch/fr/modele-altimetrique-swissaltiregio).

## Domaine et décision

- Le trajet vers l’observateur traverse les cellules à 2 m sur toute la longueur du segment, avec la limite optique habituelle de 2 km depuis le centre du champ.
- Le trajet vers le Soleil interroge la grille à 2 m jusqu’à 5 km du contour du champ, puis le modèle régional jusqu’à 100 km du point de départ. Jusqu’en décembre 2026, la grille à 2 m s’arrêtait à 2 km. Une crête à 2 à 5 km tombait alors dans des cellules de 100 m dont les bornes pouvaient s’écarter de plus de 100 m, et les passages du Soleil sur la crête restaient indéterminés. Sur un cas près de Sion (2025, un observateur), la durée indéterminée est passée de 21,15 à 2,42 h/an ; elle ne baisse plus au-delà de 5 km. Les tuiles régionales conservent le minimum et le maximum des valeurs sources à 10 m par cellule de 100 m, bordures comprises. Cela conserve la présence des crêtes étroites dans les bornes. Un rayon qui passe entre ces deux bornes peut rester indéterminé.
- La preuve d’un Soleil masqué exige que toutes les cellules sous une section du faisceau soient au-dessus d’elle. Elle parcourt d’abord des blocs de 10 × 10 cellules, avec leur borne basse, puis les seules cellules des blocs non conclusifs. Une section de 2 m à plusieurs kilomètres reste ainsi vérifiable ; au-delà de 4 096 blocs, la preuve est abandonnée et le résultat reste ouvert.
- Ces preuves ne portent que sur la partie utile de chaque face : les points dont la direction vers l’œil reste dans le faisceau du reflet. Vue de l’œil, cette zone est un cône ; le moteur découpe la face par une pyramide circonscrite à 12 plans, ce qui garde un sur-ensemble convexe de la zone. Une crête qui cache le Soleil à cette seule partie exclut donc le reflet, même si le Soleil éclaire encore le reste d’un grand champ. Un trajet rasant vers l’observateur n’est plus signalé quand le Soleil n’atteint de toute façon pas le point testé. Sur le cas de Sion, la durée indéterminée est passée de 2,42 à 1,07 h/an ; le reste correspond aux minutes où l’ombre de la crête traverse la partie utile.
- Les calculs utilisent une grille MN95, une approximation locale de la convergence de la grille, une correction de courbure terrestre et les conventions optiques actuelles sans réfraction. Le modèle prend une marge de travail de 1,25 m sur le terrain proche sous 2 000 m, de 3 m au-dessus et de 15 m sur le modèle régional, y compris là où les cotes étrangères conservent leur référence d’origine. Ces marges sont des hypothèses de calcul. Une mesure de site reste nécessaire pour les conclusions dépendant de quelques mètres. L’approximation locale de la grille a été comparée à une conversion ellipsoïdale exacte suivie de la projection MN95 : l’écart horizontal reste sous 4 cm à 5 km (Sion, Plateau, Saint-Gall, Genève), contre moins de 1 cm à 2 km.
- Le terrain situé à moins de 3 m à l’horizontale du point de départ sur le panneau et de l’observateur n’est pas testé. Leurs altitudes viennent du projet, alors qu’une cellule de 2 m et sa marge ne décrivent pas le sol juste en dessous. Sans cette exclusion, un observateur à moins de 1,25 m du sol, comme un automobiliste, ne recevait jamais de trajet confirmé, même sur un terrain plat. Un obstacle dans cette zone, comme un talus ou une altitude saisie trop basse, est donc ignoré. Le reflet est alors conservé, jamais effacé à tort. Au-delà de 3 m, un trajet qui reste dans la marge du terrain reste indéterminé.
- Ces marges supposent des tuiles préparées avec `scripts/relief/preparer.py` à partir de swissALTI3D à 2 m. Un relief local préparé à partir d’une autre source peut demander d’autres marges.
- Un rayon admissible doit passer les deux trajets au même point du panneau et à travers tous les masques activés. Un masquage certain repose sur la couverture de toute l’enveloppe admissible. Les lacunes de raster et les passages rasants sans conclusion restent indéterminés. Un horizon régional supérieur par secteurs de deux degrés écarte les crêtes trop basses. Quand ce filtre ne suffit pas, le moteur descend aux blocs de la grille et aux cellules traversées. L’année réemploie ces bornes et le test géométrique de l’instantané.

Pour diagnostiquer une direction indépendamment des propriétés du panneau, lancer `node scripts/relief/horizon.cjs latitude longitude altitude_LN02 [limite_m] [pas_deg] [distance_depart_m]`. Les deux angles du CSV bornent l’horizon à la distance indiquée. Une borne supérieure très haute peut signaler une couverture incomplète dans cette direction.

## Contrôles de terrain

Les comparaisons suivantes utilisent des coupes calculées en Python avec Rasterio et sa transformation EPSG:4326 → EPSG:2056, directement à partir des GeoTIFF sources. Les angles de référence sont arrondis à 0,01°.

| Secteur et azimut vrai | Portée | Angle de référence | Bornes du moteur |
|---|---:|---:|---:|
| Sion, nord | 1,8 km | 10,08° | 9,94 à 10,21° |
| Sion, ouest | 1,8 km | 19,50° | 19,29 à 19,66° |
| Plateau près de Payerne, est | 1,8 km | 0,56° | 0,52 à 0,61° |
| Plateau près de Payerne, sud-est | 1,8 km | 0,88° | 0,83 à 0,92° |
| Vers le Salève depuis Perly, sud-est | 2,2 à 8,5 km | 6,58° | 6,34 à 6,87° |

Les hauteurs de départ sont de 615 m LN02 à Sion (46,2314 N, 7,3414 E) de 478 m LN02 sur le Plateau (46,82 N, 6,93 E) et de 490 m LN02 à Perly (46,15 N, 6,09 E). Ces coupes valident le profil local à cette distance. La recette d’un trajet alpin de 100 km, d’un profil frontalier complet et des durées annuelles réelles utilise la couverture nationale préparée.

Sur les lots partiels de recette, le bilan 2026 à un champ et un observateur a pris environ 16 s à Sion et sur le Plateau, et 13 s à Perly. Les grilles chargées occupaient respectivement 13 Mo, 11,5 Mo et 0,48 Mo. Les résultats sont incomplets sur ces trois lots. Depuis l’extension à 5 km, un projet d’un champ charge environ 110 tuiles à 2 m (environ 18 Mo compressés, 56 Mo en mémoire) au lieu d’environ 24. Sur le cas de Sion, l’année complète a pris 14 s au lieu de 20 s, car les passages sur la crête sont tranchés plus tôt.
