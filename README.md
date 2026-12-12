# Atelier solaire · Siona AI

**[Essayer l’Atelier solaire en ligne](https://siona-ai.web.app/atelier-solaire/index.html?lang=fr)** · [Open Solar Workshop online](https://siona-ai.web.app/atelier-solaire/index.html?lang=en)

La version en ligne ne comprend pas les masques des bâtiments 3D et du relief, qui demandent des données préparées localement (voir plus bas). Tout le reste y est identique.

Version bêta autonome en **HTML, CSS et JavaScript**, avec **Leaflet 1.9.4 inclus localement**. Cette version comprend l’éditeur multi-champs, les surfaces réfléchissantes 3D, plusieurs observateurs, un calcul de réflexion à un instant choisi et une étude annuelle des durées par observateur. La photométrie reste à développer.

## Lancer l’Atelier en local

Depuis la racine du dépôt, lancer le serveur local avec Python 3.

```sh
python3 -m http.server 8765 --bind 127.0.0.1
```

Ouvrir ensuite [http://127.0.0.1:8765/](http://127.0.0.1:8765/). Arrêter le serveur avec `Ctrl+C`. Aucun `npm install` ni compilation nécessaire. Le site peut être servi tel quel par un hébergement statique.

Le sélecteur **Français / English** change la langue de l’interface et des exports CSV, y compris après un calcul. Ouvrir `index.html?lang=en` pour accéder directement à **Solar Workshop**. Les dates de l’étude utilisent l’heure suisse dans les deux langues.

## Données suisses pour activer les masques

L’éditeur et les calculs instantané et annuel fonctionnent dès le clonage avec les cases **Bâtiments 3D** et **Relief** décochées. Pour tenir compte des obstacles, télécharger et convertir les données suisses ci-dessous. Les scripts récupèrent les sources officielles et produisent les tuiles au format de l’Atelier.

| Option | Données à télécharger chez swisstopo | Dossier attendu après préparation |
| --- | --- | --- |
| **Bâtiments 3D** | [swissBUILDINGS3D 3.0 Beta](https://www.swisstopo.admin.ch/fr/modele-du-territoire-swissbuildings3d-3-0-beta), géométries des toits et des façades | `.local-data/batiments-ch/` |
| **Relief** | [swissALTI3D](https://www.swisstopo.admin.ch/fr/modele-altimetrique-swissalti3d) à 2 m pour le terrain proche et [swissALTIRegio](https://www.swisstopo.admin.ch/fr/modele-altimetrique-swissaltiregio) à 10 m pour les crêtes lointaines | `.local-data/relief/` |

La conversion nationale se lance depuis la racine du dépôt, avec Python 3.11 et une connexion Internet.

```sh
python3.11 -m venv .local-data/env
.local-data/env/bin/python -m pip install -r scripts/batiments/requirements.txt -r scripts/relief/requirements.txt
.local-data/env/bin/python scripts/batiments/suisse.py data/batiments/catalogue-ch.json .local-data/batiments-ch --jobs 2
.local-data/env/bin/python scripts/relief/preparer.py --jobs 12
```

Si les tuiles sont déjà préparées, copier les deux dossiers dans `.local-data/` à la racine, ouvrir l’Atelier via le serveur local, puis cocher le masque souhaité. Une couverture manquante peut laisser la visibilité indéterminée. [Fonctionnement du masque des bâtiments](docs/08-batiments-3d.md) · [Fonctionnement du masque du relief](docs/09-masque-relief.md)

## Utilisation

1. Rechercher une adresse ou une localité suisse, ou déplacer la carte.
2. Cliquer sur **Dessiner un champ**, puis sur deux coins opposés. Sur écran tactile, toucher les deux coins. **Ajouter au centre de la carte** fournit un rectangle de 20 × 30 m ajustable au clavier.
3. Sélectionner un rectangle sur la carte ou dans la liste.
4. Déplacer la poignée centrale, les poignées d'angle ou la poignée ronde de rotation. Les dimensions, l'orientation et les coordonnées sont également modifiables dans les propriétés.
5. Nommer, dupliquer ou supprimer chaque champ. **Annuler/Rétablir** restaure les changements durant la session ; les boutons et `Ctrl/⌘ Z`, `Ctrl/⌘ Maj Z` sont disponibles hors des champs de saisie.
6. Renseigner inclinaison, hauteur au centre et élargissement total du faisceau (5° proposés par champ). L’altitude terrain LN02 est récupérée automatiquement au centre du champ en Suisse et reste modifiable. La flèche indique le sens descendant de la pente. Confirmer ces conventions pour les anciens projets.
7. Placer les observateurs sur la carte (ou au centre), puis saisir la hauteur du point observé. L’altitude terrain est récupérée automatiquement à sa position et reste modifiable. Déplacer un marqueur ou modifier ses coordonnées pour l’ajuster.
8. Dans **Soleil et réflexions**, choisir la date et l’heure suisses, puis **Calculer les réflexions**. Les heures inexistantes sont refusées ; les heures répétées demandent de choisir l’occurrence. Toute modification invalide les résultats précédents.
9. Dans **Étude annuelle**, choisir l’année et lancer le calcul. Consulter le tableau de décision par observateur et exporter le tableau CSV au besoin. Les durées journalières et les plages horaires restent disponibles sous « Exports détaillés ». Les périodes simultanées entre champs sont fusionnées. Le calcul peut être annulé ; les périodes indéterminées restent distinctes des reflets détectés.
10. Exporter un fichier `.siona-solar.json`, puis le rouvrir avec **Ouvrir un projet**.

Les rectangles ne peuvent pas se chevaucher. Le contact des bords ou des coins est autorisé. Le dessin, les poignées, les saisies numériques et l'import appliquent cette règle, y compris aux rectangles tournés. Une opération invalide conserve la dernière géométrie valide ; la duplication cherche une place libre à l'est. Les paramètres solaires sont facultatifs ; une case vide est une valeur inconnue (`null`), distincte de zéro.

## Stockage et réseau

- Sauvegarde automatique du dernier projet dans le navigateur (`siona.solar.project.v2` ; lecture de la v1 en l’absence de v2, sans écraser la clé v1). Les données ne sont pas envoyées à Siona AI ou à un backend applicatif. Les positions des champs et observateurs sont transmises à geo.admin.ch pour récupérer les altitudes du terrain ; les noms, notes et résultats ne font pas partie de ces requêtes.
- La sauvegarde dépend du navigateur, de l'origine et du port. Elle ne remplace pas un export JSON ; le mode privé et l'effacement des données du navigateur peuvent la supprimer.
- Si une sauvegarde existante est invalide, notamment parce qu'elle contient d'anciens chevauchements, elle n'est ni chargée ni écrasée silencieusement. **Récupérer la sauvegarde** télécharge son contenu original. **Nouveau** permet de repartir avec une nouvelle sauvegarde locale. Un fichier récupéré contenant des intersections doit être corrigé avant de pouvoir être importé.
- La bibliothèque Leaflet, les scripts, les styles et les icônes sont locaux. SWISSIMAGE, la carte nationale, la recherche geo.admin.ch et les altitudes automatiques nécessitent Internet ; les services cartographiques reçoivent les requêtes de tuiles et de recherche habituelles.
- **Sans fond** permet de continuer à dessiner et modifier hors ligne après ouverture des fichiers locaux. Aucune carte hors ligne de Suisse n'est fournie.

## Géométrie et limites

Les dimensions sont celles de **l'emprise horizontale au sol**. La profondeur suit l'orientation : 0° nord, 90° est, 180° sud, 270° ouest. Largeur et profondeur restent perpendiculaires. Une source unique (centre WGS84, dimensions, orientation) produit les quatre sommets.

Le modèle utilise un plan métrique local sur sphère et des géodésiques directe/inverse. Cette approximation convient à l'éditeur de préparation, mais ne constitue ni une précision de géomètre ni une validation topographique du site. Le moteur définit une surface plane continue depuis les dimensions, l’azimut et l’inclinaison, ancrée en hauteur au centre. L’affichage géographique reste approximatif ; les dimensions physiques du rectangle en repère local sont exactes. Les observateurs sont convertis en Est–Nord–Haut sur WGS84 avec différences d’altitude dans une référence commune et approximation locale du géoïde. Voir les conventions et limites dans `docs/04-calcul-instantane.md`. L'aire cumulée additionne les emprises sans chevauchement.

Limites techniques : 200 champs, 100 observateurs, distance champ–observateur de 2 km pour le moteur, inclinaison calculable de 0 à 85° (les anciennes valeurs jusqu’à 90° restent conservées), côtés de 0.5 à 2000 m, fichiers JSON UTF-8 de 5 Mo au maximum. Imports validés avant remplacement, identifiants uniques et version de schéma contrôlée.

## Organisation

La case **Bâtiments 3D** active le masque sur les 300 m autour du contour du champ pour le Soleil incident et sur tout le trajet vers l’observateur pour le reflet. Le porteur exclu est réglable par champ.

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
tests/assessment.test.cjs   Seuils, géométrie, bilans partiels et CSV décisionnel
docs/05-calcul-annuel.md    Contrat, méthode et limites du calcul annuel
docs/06-tableau-decision.md Repères et adaptation du tableau multi-champs
docs/10-comparaison-blendtool.md Écarts avec Blendtool et leurs causes
comparaison-blendtool/      Six cas comparés avec Blendtool
```

## Vérifier

Avec Node.js 18 ou ultérieur :

```sh
node --test tests/*.test.cjs
node --check js/app.js
node --check js/map-editor.js
```

Les tests couvrent dimensions/rotation, dessin dans les deux sens, duplication indépendante, inconnus, import/export, validation et limites UTF-8. Les tests solaires comprennent une comparaison au cas publié SPA, un balayage indépendant de la surface et les changements d’heure. Le bilan des essais manuels est dans `docs/03-verification.md`.

L'inspiration fonctionnelle est [Blendtool](https://blendtool.ch/) ; les principes cartographiques viennent de l'EIE Siona AI. Aucun fichier du projet EIE n'est modifié. Leaflet conserve sa licence BSD 2-Clause.

## Étude annuelle

Années 1902–2099, pas de 1 minute et affinement des transitions détectées à environ 1 seconde. Des événements courts entre échantillons peuvent être manqués. Le bilan distingue durées détectées et périodes indéterminées ; il ne fournit pas de conclusion de conformité. Les masques des bâtiments et du relief sont optionnels. Le calcul ignore la météo et l’intensité. Comme dans Blendtool, les reflets vus à moins de 20° du Soleil direct (double éblouissement, repère Swissolar) sont exclus de l’évaluation ; l’angle est réglable de 0 à 20° dans l’étude annuelle ; leur durée est affichée à part. Avec les masques, l’exclusion exige que le Soleil direct soit prouvé visible depuis l’observateur ; sinon le reflet est compté (Soleil caché) ou indéterminé (données insuffisantes). Le tableau présente surface totale, distance minimale, rapport et angle maximaux, trois classes de durées quotidiennes, heures annuelles et indicateur de risque. Le tableau distingue les reflets détectés, les heures indéterminées et le maximum prudent. Pour un bilan partiel, l’indicateur retient la classe la plus sévère compatible avec les bornes annuelles et journalières. Voir [le contrat annuel](docs/05-calcul-annuel.md) et [les repères de décision](docs/06-tableau-decision.md). Les écarts avec Blendtool sont expliqués dans [la comparaison avec Blendtool](docs/10-comparaison-blendtool.md). Les résultats ne sont pas sauvegardés automatiquement : conservez les CSV et le projet JSON.

## Zones de reflets

Le bouton **Zones de reflets** de la carte colore la zone de 2 km autour des champs, sans placer d’observateur. Une case est orange si au moins un champ peut y renvoyer le Soleil pendant l’année choisie, à la hauteur des yeux indiquée, et verte sinon. Comme le diagramme des directions de Blendtool, c’est un repérage prudent, sans masques, sans durées et sans retrait du double éblouissement. Toute la case est testée, pas seulement son centre : elle n’est verte que si aucun de ses points ne peut recevoir de reflet. Avec la case **Relief** activée, chaque case suit l’altitude réelle du terrain (marge du modèle comprise) ; sinon, le sol est supposé plat à l’altitude du terrain de chaque champ. Les cases orange sont à vérifier en y plaçant des observateurs ; le calcul annuel donne alors le verdict. Méthode dans `js/solar/zones.js`.

## Directions des reflets

Dans les propriétés d’un champ, le volet **Directions des reflets** affiche un diagramme polaire, comme le diagramme des directions de Blendtool. Il montre la direction du reflet central pendant l’année choisie, vue du centre du champ : nord en haut, zénith au centre, horizon en trait clair, directions descendantes au-delà. La bande orange regroupe une trajectoire tous les trois jours ; sa largeur correspond à l’ouverture du faisceau et au disque solaire. Les trajectoires du 21 juin, des équinoxes et du 21 décembre sont tracées par-dessus. Chaque observateur y est placé et classé avec le même test prudent que la carte des zones, taille du champ comprise : reflet possible, aucun reflet ou derrière la face. C’est un repérage sans masques ni durées ; le calcul annuel donne le verdict. Méthode dans `js/solar/directions.js`.

## Relief et altitudes du terrain

La case **Relief** active le masque du terrain nu pour les deux trajets optiques. Les données doivent être préparées localement. [Préparation et domaine du masque du relief](docs/09-masque-relief.md)

Lors de la création ou du déplacement d’un champ ou d’un observateur, l’altitude est recherchée sur geo.admin.ch. Une valeur déplacée est retirée immédiatement en attendant la nouvelle réponse. Une duplication recherche sa propre altitude. Les recherches sont temporisées après saisie des coordonnées et effectuées à la fin du déplacement des poignées.

Les valeurs manuelles ou déjà présentes dans un projet ouvert sont conservées à la même position. Le bouton **Utiliser l’altitude automatique** permet de revenir au service ou de réessayer après un échec. Une saisie laissée volontairement vide reste inconnue et n’est pas remplacée automatiquement. La provenance et la date de récupération sont conservées dans le JSON.

Ce service donne le terrain ; renseignez toujours la hauteur des panneaux et du point observé au-dessus de ce terrain. La conversion des coordonnées a une précision métrique et les terrains très pentus demandent une vérification. Le mode automatique est limité au territoire suisse pour conserver la référence LN02. Voir [le contrat des altitudes](docs/07-altitudes-terrain.md).
