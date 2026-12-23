# Masque des bâtiments 3D en Suisse

Le manifeste produit lors du contrôle de Sion décrit quatre tuiles JSON de 500 m de côté couvrant 1 km². En coordonnées MN95, le secteur s’étend de (2 592 000, 1 119 500) à (2 593 000, 1 120 500). Son centre est à 46,23140° N et 7,34143° E. Un disque de 300 m autour de ce point tient dans le secteur et traverse les quatre tuiles. Le pilote sert à vérifier la conversion. La carte charge les fragments du jeu national local.

**Source** ©swisstopo, [swissBUILDINGS3D 3.0 Beta](https://www.swisstopo.admin.ch/fr/modele-du-territoire-swissbuildings3d-3-0-beta), variante à éléments séparés. La [fiche STAC conservée](../scripts/batiments/sion-source.stac.json) identifie la tuile officielle 1306-12 de millésime 2020. L’archive File Geodatabase a été mise à jour le 28 janvier 2025. Le millésime du lot, l’année d’origine de chaque élément et la date de révision de l’archive ont des significations différentes. Les altitudes sont en mètres NF02 (LN02), les positions en MN95 (LV95).

| Surfaces présentes pour un même identifiant source | Objets dans le secteur |
| --- | ---: |
| Toit, façades et sol | 212 |
| Toit seul | 16 |
| Façades et sol | 10 |
| **Total après dédoublonnage** | **238** |

Les UUID relient les couches `Roof`, `Wall` et `Floor`. Des objets distincts peuvent représenter des parties voisines d’une même construction. Un toit sans sol reste un obstacle modélisé. Une façade sans toit associé ne prouve pas l’absence physique d’un toit. Ces géométries partielles restent identifiables dans les données. Les débords présents dans les faces de toit sont conservés en entier.

## Lire les tuiles

1. Lire `index.json`. Il donne les emprises [E min, N min, E max, N max], l’identifiant et le SHA-256 de l’archive source, le format et le SHA-256 de chaque fichier dérivé. Une tuile listée avec zéro objet décrit une sélection vide dans ce lot. Une zone hors emprise ou un fichier manquant relève d’une couverture inconnue.
2. Charger les fichiers recoupant la zone voulue. Un objet dont la boîte englobante touche plusieurs tuiles figure en entier dans chacune. Dédupliquer par `id` dans le lot avant tout calcul. Pour combiner plusieurs éditions, tenir compte également de la tuile et de la version source. Le secteur pilote a été extrait d’une seule tuile officielle. À la jonction de plusieurs tuiles officielles, il faudra interroger aussi les sources voisines pour inclure les objets débordants.
3. Pour la carte, utiliser `outlineXY`, une liste de polygones dont le premier anneau fermé est l’extérieur et les suivants sont les trous. Le contour provient de l’union des triangles du sol (`outlineFrom: "floor"`). Pour un toit seul, il s’agit de la projection du toit (`"roof"`), pouvant inclure les avant-toits. En l’absence de surface projetable, le tableau est vide. Ces contours servent à la représentation et à la sélection cartographiques.
4. Pour la géométrie 3D, lire `faces.roof`, `faces.wall` et `faces.floor`. Chaque triangle référence trois positions dans `vertices` (indices à partir de zéro, ordre de la source). Une clé absente indique une surface non fournie sous cet identifiant. Chaque sommet est codé par trois décalages entiers depuis `origin`, exprimée en mètres absolus. **Coordonnée en mètres = origine + décalage / unitsPerMeter**, indépendamment pour E, N et Z. La même formule s’applique aux deux axes des anneaux de `outlineXY`. En revanche, `bbox` est déjà en mètres MN95 absolus.
5. Conserver `records` pour retrouver la couche, le FID, l’année d’origine et l’EGID s’il est renseigné. Le convertisseur utilise un identifiant local `record:<couche>:<fid>` lorsqu’un enregistrement source n’a pas d’UUID. Il conserve cet élément séparément.

La maille de codage de 0,1 mm sert à restituer les coordonnées du fichier. La précision du modèle national annoncée par swisstopo est de l’ordre de 30 à 50 cm et certains petits détails de toiture sont omis. L’affichage ultérieur devra reprendre le crédit ©swisstopo. [Fiche du produit](https://www.swisstopo.admin.ch/fr/modele-du-territoire-swissbuildings3d-3-0-beta) · [Conditions de réutilisation](https://www.swisstopo.admin.ch/fr/conditions-utilisation-geodonnees-et-geoservices-gratuit)

## Reproduire et contrôler le lot

Depuis la racine du projet, avec Python 3.11 ou ultérieur, les commandes suivantes construisent le lot dans un nouveau dossier temporaire. Les dépendances Python ne servent qu’à la préparation des données.

```sh
travail_batiments=$(mktemp -d)
python3.11 -m venv "$travail_batiments/env"
py_batiments="$travail_batiments/env/bin/python"
"$py_batiments" -m pip install -r scripts/batiments/requirements.txt

curl --fail --location --output "$travail_batiments/sion.gdb.zip" \
  'https://data.geo.admin.ch/ch.swisstopo.swissbuildings3d_3_0/swissbuildings3d_3_0_2020_1306-12/swissbuildings3d_3_0_2020_1306-12_2056_5728.gdb.zip'

"$py_batiments" scripts/batiments/preparer.py \
  --stac scripts/batiments/sion-source.stac.json \
  --archive "$travail_batiments/sion.gdb.zip" \
  --bounds 2592000 1119500 2593000 1120500 --output "$travail_batiments/sion"

"$py_batiments" scripts/batiments/verifier.py \
  "$travail_batiments/sion/index.json" "$travail_batiments/sion.gdb.zip"
```

Pour préparer un autre secteur, sélectionner une fiche **Item STAC** et son archive **tuilée** `_2056_5728.gdb.zip` dans la même collection. Passer des bornes MN95 multiples de 500 m contenues dans la tuile officielle. Le convertisseur contrôle l’empreinte de l’archive avant lecture. Les polygones sont triangulés en conservant leurs sommets 3D. Une face invalide interrompt la conversion. Le dossier final est créé une fois le lot écrit.

Le contrôle livré relit indépendamment la File Geodatabase, compare la sélection géographique, les positions de tous les sommets des faces, les doublons aux bords et les empreintes des tuiles. Sur le pilote, il retrouve 9 182 triangles de toit, 18 024 de façade et 5 691 de sol. Avec Fiona 1.10.1 (GDAL 3.9.2) et Shapely 2.1.2 (GEOS 3.13.1), deux générations locales ont donné des fichiers identiques. Ce contrôle porte sur la fidélité à l’archive fournie.

## Couverture nationale locale et domaine de 300 m

Le catalogue `data/batiments/catalogue-ch.json` fixe une édition par feuille officielle (3 230 feuilles dans cet inventaire). Les fragments compressés sont conservés dans `.local-data/batiments-ch/`, hors Git. Pour relire le même catalogue, reprendre une conversion interrompue et reconstruire l’index local, utiliser l’environnement de préparation décrit dans le [README](../README.md).

```sh
.local-data/env/bin/python scripts/batiments/suisse.py data/batiments/catalogue-ch.json .local-data/batiments-ch --jobs 2
```

Le convertisseur vérifie le SHA-256 de chaque archive, puis écrit ses fragments avant de publier son manifeste. À la reprise, les fragments existants sont contrôlés. Les faces polygonales sont triangulées dans le plan où leur projection est la plus grande, avec contrôle de la surface et conservation des sommets XYZ. Une couche absente reste absente dans les objets. Un identifiant source textuel qui n’est pas un UUID est conservé avec le préfixe `source:`. Pour renouveler le catalogue, lancer `scripts/batiments/catalogue.py` avec un nouveau chemin de sortie. Pour reconstruire uniquement l’index spatial, utiliser `scripts/batiments/indexer.py CATALOGUE DOSSIER`.

Le fichier `status.json` suit la conversion. L’index national `index.json` sélectionne les blocs de 10 km puis les fragments de 500 m. Un fragment qui déborde de sa feuille source est aussi indexé sur le côté voisin. Les cellules entièrement contenues dans les emprises officielles traitées peuvent être déclarées couvertes après achèvement du catalogue. Une cellule en bordure de couverture peut donner un résultat incomplet même si le champ est en Suisse. La couverture décrit la disponibilité du modèle, sans garantir que chaque construction réelle y figure.

Depuis une page locale servie en HTTP sur localhost ou en HTTPS, l’API du point 2 est utilisable avec un projet et l’URL absolue de l’index. Les fichiers `.json.gz` doivent être servis comme fichiers gzip, sans décompression HTTP automatique, pour vérifier leurs octets contre le manifeste.

```js
const indexUrl = new URL('.local-data/batiments-ch/index.json', document.baseURI).href;
const charger = SolarBuildingDomain.nationalLoader(indexUrl);
const resultats = await SolarBuildingDomain.select(projet.fields, charger, projet.observers);
```

La case **Bâtiments 3D** active le masque pour les calculs instantané et annuel. La carte montre les objets sélectionnés pour le champ actif. Les téléchargements sont mutualisés entre champs.

Pour le trajet Soleil–panneau, la limite horizontale est à 300 m du contour du champ. Pour le trajet panneau–observateur, la sélection couvre toute l’enveloppe entre la surface du champ et le point d’observation. Le moteur teste les intersections avec les faces 3D sur le trajet lui-même. Un bâtiment situé à plus de 300 m peut ainsi intercepter le reflet. Pour le double éblouissement, la sélection ajoute un disque de 300 m autour de chaque observateur : le Soleil direct n’est déclaré visible que si la couverture y est complète.

Dans **Bâtiment porteur**, la détection automatique exclut un seul objet dont l’emprise au sol contient entièrement le champ lorsque le choix est sans ambiguïté. Son contour apparaît en orange pointillé. En cas de chevauchement ambigu, choisir un identifiant ou **Conserver tous les bâtiments**. Le choix vaut pour ce champ et est enregistré dans le projet. Une aile modélisée comme un objet distinct reste un obstacle si seul le corps principal est exclu. Si les deux partagent le même identifiant, l’exclusion porte sur l’objet entier.

Un observateur placé à l’intérieur d’un bâtiment aurait tous ses reflets masqués par son propre mur. Ce cas est détecté quand un même objet bouche le ciel et huit directions horizontales autour de l’œil. Cet objet est alors ignoré : si un autre obstacle prouve l’absence de reflet, le résultat reste `clear`, sinon il est `indeterminate`. L’interface propose de placer le point à 20 cm devant un mur, coupé à la hauteur des yeux ; les murs mitoyens sont écartés et les murs dégagés préférés aux renfoncements.

Une couverture manquante, un porteur ambigu ou une occultation partielle sans trajet libre confirmé donnent un résultat indéterminé pour une réflexion géométriquement possible. Le masque utilise les faces présentes dans les données. Le relief et la végétation ne participent pas à ce calcul.
