# Atelier solaire · Siona AI

**[Essayer l’Atelier solaire en ligne](https://siona-ai.web.app/atelier-solaire/index.html?lang=fr)** · [Open Solar Workshop online](https://siona-ai.web.app/atelier-solaire/index.html?lang=en)

L’Atelier solaire dessine des champs solaires sur une carte de la Suisse et calcule où et quand leurs reflets peuvent atteindre un observateur. Il étudie plusieurs champs et plusieurs observateurs dans un même projet. Quand deux champs renvoient un reflet vers le même observateur en même temps, la durée n’est comptée qu’une fois.

Cette version bêta est écrite en **HTML, CSS et JavaScript**. Il n’y a pas de bibliothèque à télécharger : **Leaflet 1.9.4 est inclus**. L’Atelier comprend :

- un éditeur de champs solaires, avec leurs surfaces en 3D ;
- un calcul des reflets à un instant choisi ;
- une étude annuelle des durées pour chaque observateur.

L’intensité des reflets (la photométrie) n’est pas encore calculée.

La version en ligne ne propose pas les masques des bâtiments 3D et du relief, car ils demandent des données à préparer sur votre ordinateur. Tout le reste est identique.

## Lancer l’Atelier sur votre ordinateur

Depuis la racine du dépôt, lancez le serveur local avec Python 3 :

```sh
python3 -m http.server 8765 --bind 127.0.0.1
```

Ouvrez ensuite [http://127.0.0.1:8765/](http://127.0.0.1:8765/). Pour arrêter le serveur, faites `Ctrl+C`. Il n’y a rien à installer avec npm ni à compiler. N’importe quel hébergement statique peut servir le site tel quel.

Le sélecteur **Français / English** change la langue de l’interface et des exports CSV, même après un calcul. L’adresse `index.html?lang=en` ouvre directement la version anglaise, **Solar Workshop**. Les dates de l’étude suivent l’heure suisse dans les deux langues.

## Préparer les données suisses pour les masques

Sans ces données, l’éditeur et les deux calculs fonctionnent dès le clonage : laissez simplement les cases **Bâtiments 3D** et **Relief** décochées. Pour tenir compte des obstacles, préparez les données ci-dessous. Les scripts téléchargent les sources officielles et les convertissent au format de l’Atelier.

| Option | Données téléchargées chez swisstopo | Dossier obtenu |
| --- | --- | --- |
| **Bâtiments 3D** | [swissBUILDINGS3D 3.0 Beta](https://www.swisstopo.admin.ch/fr/modele-du-territoire-swissbuildings3d-3-0-beta) : toits et façades | `.local-data/batiments-ch/` |
| **Relief** | [swissALTI3D](https://www.swisstopo.admin.ch/fr/modele-altimetrique-swissalti3d) à 2 m pour le terrain proche, [swissALTIRegio](https://www.swisstopo.admin.ch/fr/modele-altimetrique-swissaltiregio) à 10 m pour les crêtes lointaines | `.local-data/relief/` |

La préparation couvre toute la Suisse. Elle demande Python 3.11 et une connexion Internet. Depuis la racine du dépôt :

```sh
python3.11 -m venv .local-data/env
.local-data/env/bin/python -m pip install -r scripts/batiments/requirements.txt -r scripts/relief/requirements.txt
.local-data/env/bin/python scripts/batiments/suisse.py data/batiments/catalogue-ch.json .local-data/batiments-ch --jobs 2
.local-data/env/bin/python scripts/relief/preparer.py --jobs 12
```

Si vous avez déjà les données préparées, copiez les deux dossiers dans `.local-data/`, à la racine du dépôt. Ouvrez ensuite l’Atelier avec le serveur local et cochez le masque voulu. Là où des données manquent, la visibilité peut rester indéterminée.

## Utilisation

1. Recherchez une adresse ou une localité suisse, ou déplacez la carte.
2. Cliquez sur **Dessiner un champ**, puis sur deux coins opposés. Sur un écran tactile, touchez les deux coins. Vous pouvez aussi utiliser **Ajouter au centre de la carte**, qui place un rectangle de 20 × 30 m à ajuster au clavier.
3. Sélectionnez un rectangle sur la carte ou dans la liste.
4. Déplacez-le avec la poignée centrale, redimensionnez-le avec les poignées d’angle et tournez-le avec la poignée ronde. Vous pouvez aussi saisir les dimensions, l’orientation et les coordonnées dans les propriétés.
5. Nommez, dupliquez ou supprimez chaque champ. **Annuler** et **Rétablir** fonctionnent pendant toute la session. Les raccourcis `Ctrl/⌘ Z` et `Ctrl/⌘ Maj Z` marchent aussi, sauf dans un champ de saisie.
6. Indiquez l’inclinaison, la hauteur au centre et l’élargissement total du faisceau (5° proposés par champ). La flèche montre le sens descendant de la pente. En Suisse, l’altitude du terrain (LN02) est recherchée automatiquement au centre du champ, et vous pouvez la modifier. Pour un ancien projet, confirmez ces conventions.
7. Placez les observateurs sur la carte ou au centre, puis saisissez la hauteur du point observé. L’altitude du terrain est recherchée automatiquement et reste modifiable. Pour ajuster la position, déplacez le marqueur ou modifiez ses coordonnées.
   Pour une fenêtre, choisissez **Fenêtre en façade** et indiquez l’orientation du mur (voir plus bas).
8. Dans **Soleil et réflexions**, choisissez la date et l’heure suisses, puis cliquez sur **Calculer les réflexions**. Au changement d’heure, une heure qui n’existe pas est refusée. Si une heure existe deux fois, l’Atelier vous demande laquelle choisir. Si vous modifiez ensuite une donnée du calcul, les résultats sont effacés : relancez alors le calcul.
9. Dans **Étude annuelle**, choisissez l’année et lancez le calcul, que vous pouvez annuler. Le tableau de décision donne une ligne par observateur et s’exporte en CSV. Les durées par jour et les plages horaires se trouvent sous **Exports détaillés**. Les périodes indéterminées restent séparées des reflets détectés.
10. Exportez un fichier `.siona-solar.json`. Vous pourrez le rouvrir avec **Ouvrir un projet**.

Deux rectangles ne peuvent pas se chevaucher, même tournés, mais leurs bords et leurs coins peuvent se toucher. Cette règle vaut pour le dessin, les poignées, la saisie et l’import. Si une opération n’est pas valide, le champ garde sa dernière géométrie valide. Une copie se place sur un emplacement libre à l’est.

Les paramètres solaires sont facultatifs. Une case vide signifie « inconnu » (`null`), et non zéro.

## Stockage et réseau

- **Sauvegarde automatique.** Le dernier projet est enregistré dans le navigateur (`siona.solar.project.v2`). S’il n’y a pas de sauvegarde v2, l’Atelier lit la v1 sans l’écraser.
- **Données envoyées.** Le projet n’est envoyé ni à Siona AI ni à un serveur applicatif. Les positions des champs et des observateurs sont transmises à geo.admin.ch pour obtenir l’altitude du terrain. Les noms, les notes et les résultats ne font pas partie de ces requêtes.
- **Export conseillé.** La sauvegarde dépend du navigateur, de l’adresse et du port. La navigation privée ou l’effacement des données du navigateur peuvent la supprimer. Gardez donc un export JSON.
- **Sauvegarde invalide.** Une sauvegarde peut être refusée, par exemple si elle contient d’anciens chevauchements. Elle n’est alors ni chargée ni écrasée sans vous prévenir. **Récupérer la sauvegarde** télécharge son contenu d’origine et **Nouveau** repart d’une nouvelle sauvegarde. Corrigez les chevauchements du fichier récupéré avant de l’importer.
- **Connexion Internet.** Leaflet, les scripts, les styles et les icônes sont locaux. SWISSIMAGE, la carte nationale, la recherche d’adresses et les altitudes automatiques ont besoin d’Internet. Les services cartographiques reçoivent les requêtes habituelles de tuiles et de recherche.
- **Hors ligne.** Une fois les fichiers locaux ouverts, **Sans fond** permet de continuer à dessiner et à modifier sans connexion. Aucune carte hors ligne de la Suisse n’est fournie.

## Géométrie et limites

Les dimensions sont celles de **l’emprise horizontale au sol**. La profondeur suit l’orientation : 0° nord, 90° est, 180° sud, 270° ouest. La largeur lui est toujours perpendiculaire. Les quatre sommets sont calculés à partir du centre (WGS84), des dimensions et de l’orientation. L’aire cumulée additionne les emprises, qui ne se chevauchent pas.

L’éditeur utilise un plan métrique local sur une sphère et des géodésiques directe et inverse. Cette approximation convient pour préparer une étude. Elle n’a pas la précision d’un géomètre et ne valide pas la topographie du site. Les dimensions du rectangle sont exactes dans son repère local, mais son affichage sur la carte reste approximatif.

Pour le calcul, chaque champ est une surface plane et continue, définie par ses dimensions, son azimut, son inclinaison et sa hauteur au centre. Les observateurs sont convertis en Est–Nord–Haut sur WGS84. Les différences d’altitude sont prises dans une référence commune, avec une approximation locale du géoïde. Les conventions et les limites sont décrites dans [le calcul instantané](docs/04-calcul-instantane.md).

| Limite technique | Valeur |
| --- | --- |
| Champs | 200 |
| Observateurs | 100 |
| Distance entre un champ et un observateur | 2 km |
| Inclinaison calculable | 0 à 85° (les anciennes valeurs jusqu’à 90° sont conservées) |
| Côtés d’un champ | 0.5 à 2000 m |
| Fichier JSON | UTF-8, 5 Mo au maximum |

Un fichier importé est validé avant de remplacer le projet. Ses identifiants doivent être uniques et sa version de schéma est contrôlée.

## Étude annuelle

L’étude couvre les années 1902 à 2099. Le calcul avance minute par minute, puis précise le début et la fin des reflets détectés à environ 1 seconde près. Un reflet très court, entre deux minutes calculées, peut être manqué.

**Ce que le calcul ne fait pas.** Il ignore la météo et l’intensité des reflets. Il ne conclut pas à une conformité.

**Double éblouissement.** Un reflet vu à moins de 20° du Soleil direct n’est pas compté (repère Swissolar). L’angle est mesuré depuis l’œil de l’observateur, entre le Soleil et le point le plus brillant du champ. Sa durée est affichée à part. L’angle se règle de 0 à 20° dans l’étude annuelle.

**Masques.** Les masques des bâtiments et du relief sont facultatifs. Quand ils sont activés, un reflet n’est exclu pour double éblouissement que s’il est prouvé que l’observateur voit le Soleil. Si le Soleil est caché, le reflet compte. Si les données ne suffisent pas pour trancher, il reste indéterminé.

**Tableau de décision.** Pour chaque observateur, il donne la surface totale, la distance minimale, le rapport et l’angle maximaux, trois classes de durées par jour, les heures annuelles et un indicateur de risque. Il sépare les reflets détectés, les heures indéterminées et le maximum prudent. La mention « Incertitudes comprises » signale que des heures n’ont pas pu être tranchées : l’indicateur en tient compte et retient le cas le plus défavorable, d’après les seuils annuels et journaliers.

Les résultats ne sont pas sauvegardés automatiquement. Conservez les CSV et le projet JSON.

Pour aller plus loin : [méthode du calcul annuel](docs/05-calcul-annuel.md), [repères de décision](docs/06-tableau-decision.md) et [écarts avec Blendtool](docs/10-comparaison-blendtool.md).

## Fenêtre en façade

Par défaut, un observateur est un **Point libre** qui voit tout autour de lui. Avec **Fenêtre en façade**, il ne voit que devant son mur. L’orientation est la direction vers laquelle la fenêtre regarde : 180° pour une façade sud. Sur la carte, le trait est le mur et la pointe montre l’extérieur.

- Les reflets venus de derrière le mur ne comptent pas.
- Si le mur cache le Soleil, le reflet n’est pas du double éblouissement : il compte.
- Une marge de 5° de chaque côté évite d’écarter un reflet à cause d’une orientation imprécise.

La façade fonctionne sans les données de bâtiments. Si **Bâtiments 3D** est activé, l’Atelier propose l’orientation du mur le plus proche. Il signale aussi un point placé à l’intérieur d’un bâtiment et peut le mettre devant un mur. Vérifiez alors que c’est la bonne fenêtre. Tant que le point reste à l’intérieur, ses reflets possibles sont indéterminés.

Le mur ne fait pas d’ombre aux autres observateurs. Les avant-toits et l’épaisseur du mur sont ignorés. Pour une pièce d’angle, placez un observateur par façade.

## Zones de reflets

Le bouton **Zones de reflets** colore la carte jusqu’à 2 km autour des champs, sans placer d’observateur. Une case est orange si au moins un champ peut y renvoyer le Soleil pendant l’année choisie, à la hauteur des yeux indiquée. Sinon, elle est verte. Toute la case est testée, pas seulement son centre : elle n’est verte que si aucun de ses points ne peut recevoir de reflet.

Avec la case **Relief**, chaque case suit l’altitude réelle du terrain, marge du modèle comprise. Sans elle, le sol est supposé plat, à l’altitude du terrain de chaque champ.

Comme le diagramme des directions de Blendtool, c’est un repérage prudent. Il ne tient compte ni des masques ni des durées, et il ne retire pas le double éblouissement. Placez des observateurs dans les cases orange, puis lancez le calcul annuel pour obtenir le résultat. La méthode se trouve dans `js/solar/zones.js`.

## Directions des reflets

Dans les propriétés d’un champ, le volet **Directions des reflets** affiche un diagramme polaire, comme celui de Blendtool. Il montre où part le reflet central pendant l’année choisie, vu du centre du champ. Le nord est en haut, le zénith au centre et l’horizon en trait clair. Au-delà de ce trait, le reflet descend.

La bande orange regroupe une trajectoire tous les trois jours. Sa largeur correspond à l’ouverture du faisceau et au disque solaire. Les trajectoires du 21 juin, des équinoxes et du 21 décembre sont tracées par-dessus.

Chaque observateur apparaît sur le diagramme avec son classement : reflet possible, aucun reflet ou derrière la face. Le test est le même que pour la carte des zones et tient compte de la taille du champ. Là aussi, c’est un repérage sans masques ni durées, et c’est le calcul annuel qui donne le résultat. La méthode se trouve dans `js/solar/directions.js`.

## Relief, bâtiments et altitudes

**Relief.** La case **Relief** tient compte du terrain nu sur les deux trajets de la lumière : du Soleil au champ, puis du champ à l’observateur. Les données doivent être préparées sur votre ordinateur. Voir [le masque du relief](docs/09-masque-relief.md).

**Bâtiments 3D.** La case **Bâtiments 3D** tient compte des bâtiments à moins de 300 m du contour du champ pour la lumière du Soleil, et sur tout le trajet vers l’observateur pour le reflet. Le bâtiment qui porte le champ n’est pas compté comme obstacle ; il se choisit champ par champ. Voir [le masque des bâtiments](docs/08-batiments-3d.md).

**Altitude du terrain.** Quand vous créez ou déplacez un champ ou un observateur, l’Atelier demande l’altitude à geo.admin.ch. L’ancienne valeur est retirée tout de suite, en attendant la réponse. Une copie fait sa propre recherche. La recherche part peu après la saisie des coordonnées, ou à la fin du déplacement d’une poignée.

Une altitude saisie à la main, ou déjà présente dans un projet ouvert, est conservée tant que la position ne change pas. **Utiliser l’altitude automatique** relance la recherche, par exemple après un échec. Une case que vous videz volontairement reste inconnue et n’est pas remplie automatiquement. Le JSON garde la provenance et la date de chaque altitude.

Ce service donne l’altitude du sol. Indiquez toujours la hauteur des panneaux et du point observé au-dessus de ce sol. Les coordonnées sont converties au mètre près : vérifiez l’altitude si le terrain est très pentu. La recherche automatique se limite à la Suisse, pour garder la référence LN02. Voir [les altitudes du terrain](docs/07-altitudes-terrain.md).

## Organisation du dépôt

```text
index.html                 Interface et aide
css/styles.css             Mise en page adaptative
js/app.js                  État du projet, formulaires, historique et sauvegarde
js/map-editor.js           Carte Leaflet, dessin et poignées
js/geometry.js             Géométrie pure, sans dépendance Leaflet
js/project.js              Modèle v2, migration, validation et sérialisation
js/terrain.js              Altitudes swisstopo, couverture et suivi des requêtes
js/solar/sun.js            Position solaire et heure suisse
js/solar/reflection.js     Surfaces 3D, réflexion et intersection finie
js/solar/facade.js         Fenêtre en façade et mur 3D le plus proche
js/solar/annual.js         Temps, intervalles, unions et exports CSV
js/solar/annual-worker.js  Calcul annuel en arrière-plan
js/solar/annual-runner.js  Annulation et repli découpé en mode fichier
js/solar/assessment.js     Géométrie, classes journalières et indicateur de risque
js/annual-ui.js            Tableau de décision et téléchargements
vendor/leaflet/            Distribution locale, licence et empreintes
docs/01-cadrage.md          Analyse des références et périmètre
docs/02-modele-de-donnees.md Contrat du projet et conventions
tests/core.test.cjs         Tests de géométrie et de données
tests/terrain.test.cjs      Projection, service, provenance et réponses tardives
tests/intersections.test.cjs Tests de collisions et de poignées
tests/solar.test.cjs        Cas physiques, migration, horaires et inconnus
tests/annual.test.cjs       Intégration temporelle, unions, Worker et exports
tests/facade.test.cjs       Champ et Soleil vus d’une façade, point dans un bâtiment
tests/assessment.test.cjs   Seuils, géométrie, incertitudes et CSV décisionnel
docs/05-calcul-annuel.md    Contrat, méthode et limites du calcul annuel
docs/06-tableau-decision.md Repères et adaptation du tableau multi-champs
docs/10-comparaison-blendtool.md Écarts avec Blendtool et leurs causes
comparaison-blendtool/      Six cas comparés avec Blendtool
```

## Vérifier

Avec Node.js 18 ou une version plus récente :

```sh
node --test tests/*.test.cjs
node --check js/app.js
node --check js/map-editor.js
```

Les tests couvrent les dimensions et la rotation, le dessin dans les deux sens, la copie d’un champ, les valeurs inconnues, l’import et l’export, la validation et la taille des fichiers UTF-8. Les tests solaires comparent le moteur au cas publié SPA et à un balayage indépendant de la surface. Ils vérifient aussi les changements d’heure. Les essais manuels sont décrits dans [la vérification](docs/03-verification.md).

## Origine et licences

Les fonctions s’inspirent de [Blendtool](https://blendtool.ch/) et les principes cartographiques viennent de l’EIE de Siona AI. Aucun fichier du projet EIE n’est modifié. Leaflet garde sa licence BSD 2-Clause.
