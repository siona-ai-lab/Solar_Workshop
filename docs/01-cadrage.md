# Cadrage initial du prototype de champs solaires Siona AI

Document historique de la première livraison (éditeur seul). Pour le modèle actuel et le moteur instantané, voir [modèle v2](02-modele-de-donnees.md) et [calcul instantané](04-calcul-instantane.md).

État des lieux du 13 octobre 2026. Cette première version couvre les points 1 à 3 du plan : analyse des références, modèle de projet et éditeur cartographique de plusieurs rectangles. Le moteur de réflexion solaire et l'analyse d'éblouissement restent à développer.

## 1. Références examinées

### Blendtool : fonctions visibles

L'interface publique indexée de [Blendtool](https://blendtool.ch/) porte l'intitulé v1.2.3 et présente deux modes, « Emission » et « Immission ». Les paramètres visibles sont la latitude, la longitude, l'azimut, l'inclinaison, la hauteur au-dessus du sol, l'altitude du terrain, la longueur, la largeur, l'expansion du faisceau, une plage de pertinence et l'année. Elle présente aussi des vues carte, position solaire, réflexion, tableau, analyse et export, ainsi qu'une aide et des mentions légales.

Ces observations établissent un périmètre fonctionnel de référence. Elles ne valident ni les méthodes de calcul, ni la précision, ni l'ensemble des comportements de l'application. Le présent prototype développe son propre éditeur ; il ne reprend pas de code ou de moteur de calcul de Blendtool et ne prétend pas produire des résultats équivalents.

### Carte EIE de Siona AI : éléments réutilisables

Le cadrage se réfère aux composants de cartographie et de géométrie de l’EIE Siona AI et à sa distribution locale de Leaflet.

| Élément observé dans EIE | Décision pour ce prototype |
| --- | --- |
| Leaflet 1.9.4 servi depuis `vendor/leaflet`, avec styles et images locaux | Réutiliser la distribution locale dans le nouveau dépôt, avec sa licence et sa provenance. |
| Carte nationale swisstopo, orthophoto SWISSIMAGE, fond OpenStreetMap | Reprendre la carte nationale et SWISSIMAGE avec leurs attributions ; ajouter un mode sans fond pour le travail sans réseau. |
| Carte, messages d'état, dessin et poignées Leaflet natives | Reprendre les principes d'interaction, avec des contrôles propres aux rectangles. |
| Déplacement à la souris et au clavier, placement au centre | Prévoir ces méthodes pour le champ sélectionné. |
| Une seule `projectGeometry` et une seule couche d'emprise active | Remplacer ce principe par une collection de champs avec identifiants stables et une sélection indépendante. |
| Emprise polygonale de 3 à 10 sommets dans l'état actuel du code | Ne pas recopier l'édition libre des sommets : chaque champ reste rectangulaire. |
| Géométrie métier en LV95 et dérivés WGS84 | Conserver l'idée d'une source géométrique unique, mais employer le modèle local WGS84 décrit ci-dessous pour cette V1. |
| Invalidations de rapports, communes, contraintes et calculs EIE | Garder ces traitements dans EIE ; ils n'appartiennent pas à l'éditeur solaire. |

Aucune recherche d'adresse n'a été identifiée dans la carte EIE examinée. Celle du prototype est un ajout, fondé sur le [service de recherche geo.admin.ch](https://docs.geo.admin.ch/access-data/search.html).

## 2. Modèle retenu

Un projet possède un nom et une liste `fields`. Chaque champ a son propre identifiant, son nom, un centre géographique WGS84 et une définition rectangulaire. La sélection d'un champ est un état d'interface ; elle ne remplace pas les autres champs du projet.

| Propriété de champ | Signification |
| --- | --- |
| `id` | Identifiant stable, distinct de celui des autres champs, y compris après duplication. |
| `name` | Nom modifiable par l'utilisateur. |
| `center.lat`, `center.lng` | Centre source en latitude et longitude WGS84, en degrés. |
| `lengthM` | Profondeur horizontale du rectangle, le long de l'axe orienté. |
| `widthM` | Largeur horizontale, perpendiculaire à cet axe. |
| `azimuthDeg` | Orientation de l'axe de profondeur : 0° nord, 90° est, 180° sud, 270° ouest. Cet axe peut servir de direction de pente lors d'une future modélisation. |
| `inclinationDeg` | Inclinaison déclarée ; une valeur absente reste inconnue. |
| `heightM` | Hauteur déclarée au-dessus du sol ; une valeur absente reste inconnue. |
| `terrainAltitudeM` | Altitude déclarée du terrain ; une valeur absente reste inconnue. |

Les dimensions sont celles de **l'emprise horizontale**, pas celles de la surface inclinée des panneaux. L'aire affichée est `lengthM × widthM`. Aucune surface photovoltaïque, puissance installée ou production n'en est déduite. Modifier l'inclinaison ne transforme donc pas le contour cartographique de cette version.

Les quatre coins sont dérivés du centre, des dimensions et de l'orientation ; ils ne constituent pas une seconde géométrie éditable. Les opérations métriques utilisent une approximation locale sur sphère et des transformations géodésiques directe/inverse. Elles ne reprennent pas les conversions polynomiales LV95 de l'EIE. Le prototype sert au dessin et à la préparation de projets : ses coordonnées ne constituent pas un levé de géomètre.

Deux limites techniques bornent les saisies : 200 champs par projet et des côtés de 0.5 à 2000 m. Il ne s'agit pas de seuils réglementaires ni de limites physiques des installations.

## 3. Périmètre de l'éditeur

La livraison vise les opérations suivantes :

- ajouter plusieurs rectangles, par dessin sur la carte ou placement au centre ;
- sélectionner un champ depuis la carte ou la liste des champs ;
- déplacer, redimensionner et faire pivoter le champ sélectionné ;
- saisir précisément son centre, ses dimensions et son orientation ;
- renseigner ses paramètres solaires déclaratifs ;
- le nommer, le dupliquer ou le supprimer ;
- cadrer la carte sur les champs et changer de fond ;
- rechercher une adresse ou un lieu via geo.admin.ch ;
- conserver automatiquement le projet dans le navigateur et l'enregistrer/recharger au format JSON.

Les champs restent indépendants, mais leurs emprises ne peuvent pas se chevaucher. Les contacts de bord ou de coin sont autorisés. Le contrôle utilise les quatre sommets des rectangles orientés, pas seulement leurs enveloppes englobantes. Toute création, modification ou import qui produirait un chevauchement est refusé ; la duplication recherche une position libre.

Le JSON porte une version de schéma pour permettre l'évolution du modèle. Les données importées doivent être validées avant de remplacer le projet courant : types, valeurs finies, limites dimensionnelles et identifiants. Un paramètre solaire absent ne doit pas être transformé silencieusement en zéro.

Le code applicatif est en HTML, CSS et JavaScript, sans framework ni étape de compilation. Leaflet est fourni localement. Les fonds cartographiques et la recherche d'adresse sollicitent cependant des services externes et nécessitent une connexion. Une panne de fond ou de recherche doit être affichée comme telle et ne pas être assimilée à une disparition des champs enregistrés. Le stockage du navigateur n'est pas une sauvegarde durable : l'export JSON permet de conserver un fichier indépendant.

## 4. Étapes suivantes, hors de cette livraison

La suite devra préciser la sémantique 3D de chaque champ, le point de référence de la hauteur, la pente du terrain, l'orientation des panneaux par rapport à l'emprise et le traitement de plusieurs rangées. Il faudra ensuite définir les observateurs, les dates/heures et fuseaux, le modèle solaire, les propriétés de réflexion, les obstacles et le relief, puis l'agrégation temporelle des contributions de plusieurs champs.

Cette version ne calcule aucun reflet, aucune durée d'éblouissement et aucune conformité. Elle ne contient pas non plus de rendu 3D, d'import de terrain, de backend collaboratif ou d'intégration publiée dans Siona AI. Les comparaisons scientifiques avec Blendtool appartiennent à la validation du futur moteur.

## Sources techniques

- [Blendtool — interface publique](https://blendtool.ch/) : périmètre fonctionnel visible ; consultation le 13 octobre 2026, contenu disponible via l'index du site.
- [Leaflet — sources officielles de la version 1.9.4](https://github.com/Leaflet/Leaflet/tree/v1.9.4) : distribution fournie localement dans EIE.
- [geo.admin.ch — documentation technique](https://docs.geo.admin.ch/) : services de géodonnées et cartographie.
- [geo.admin.ch — API de recherche](https://docs.geo.admin.ch/access-data/search.html) : recherche de lieux et adresses.
- [swisstopo — système national de coordonnées](https://www.swisstopo.admin.ch/en/the-swiss-coordinates-system) : contexte LV95 de l'application EIE de référence ; la V1 solaire n'emploie pas ce système comme géométrie source.

L'état de référence est celui des fichiers locaux examinés et des fonctions publiques accessibles à la date indiquée. La documentation ne constitue pas une rétro-ingénierie des algorithmes de Blendtool.
