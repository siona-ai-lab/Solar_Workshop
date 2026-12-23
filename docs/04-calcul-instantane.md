# Réflexion instantanée — moteur instant-1.11

Livraison du 13 octobre 2026 : surfaces planes continues, observateurs fixes, position du Soleil et détection à un instant choisi. Calcul local et déterministe, sans requête réseau ni bibliothèque solaire externe. Aucun code SPA ou Blendtool copié.

## Surface 3D et repère

La source reste le centre, les dimensions et l’azimut du champ. Dans son repère Est–Nord–Haut, l’axe de largeur est `(cos A, −sin A, 0)` et celui de profondeur `(sin A, cos A, 0)`. Les coins sont définis à ± largeur/2 et ± profondeur/2. Leur cote relative vaut `z = −tan(B) * profondeurSignée` : l’azimut pointe vers le côté bas. La normale est `(sin B sin A, sin B cos A, cos B)`.

Le centre a pour altitude terrain + hauteur au centre. La surface physique vaut largeur × profondeur / cos(inclinaison). Ses dimensions sont exactes dans ce plan local. Les coins cartographiques restent une approximation géodésique sphérique de la même définition, déjà employée par l’éditeur. Aucun second jeu de coins éditables n’est sauvegardé ; ce n’est pas un levé.

Les observateurs sont convertis en ENU par la géométrie de l’ellipsoïde WGS84. Le moteur utilise la différence d’altitude LN02 avec le centre, en supposant le décalage du géoïde localement constant. Il n’injecte pas l’altitude absolue LN02 comme altitude ellipsoïdale. Cette approximation n’est pas une transformation altimétrique officielle : variations du géoïde et déviation de la verticale ne sont pas modélisées. Les couples à plus de 2 km horizontalement sont hors domaine.

Un coin plus bas que le terrain au centre entraîne un avertissement de contrôle : le terrain réel sous ce coin est inconnu. Les inclinaisons supérieures à 85° restent conservées, mais exclues du calcul pour éviter des surfaces démesurées définies par leur projection horizontale.

## Soleil et temps

`sun.js` implémente les équations solaires de type Meeus présentées par NOAA : jour julien, longitude/anomalie moyennes, excentricité, centre, obliquité, déclinaison, équation du temps. Le vecteur est géocentrique exprimé en ENU local ; l’élévation est géométrique, sans réfraction atmosphérique ni parallaxe topocentrique. Le rayon solaire varie selon la distance Terre–Soleil.

Calcul borné à 1901–2099. Le cas publié SPA A5.1 sert de contrôle indépendant : azimut 194.34024°, déclinaison géocentrique −9.31434°, angle horaire 11.105900°, à 39.742476° N / −105.1786° le 17 octobre 2003 à 19:30:30 UTC. La hauteur géométrique attendue est déduite de cette déclinaison et de cet angle horaire. Tolérance du test : 0.01°. Un seul cas ne démontre pas cette précision sur tout le domaine ; le moteur ne revendique pas la précision de SPA.

La saisie suisse est résolue en UTC avec `Intl` / `Europe/Zurich`. Une heure inexistante au printemps est refusée. Les deux occurrences d’automne sont proposées ; l’UTC choisie est persistée. Le fuseau du système n’affecte pas le calcul.

## Réflexion et surface finie

Avec `s` le vecteur surface → Soleil et `n` la normale unitaire, `r = 2(n·s)n − s`. L’observateur doit être devant la face réfléchissante et la face doit être éclairée.

L’enveloppe circulaire a pour demi-angle `beamSpreadDeg / 2 + rayonSolaireDeg`. L’ouverture du matériau suppose une source parallèle : le disque solaire est ajouté une seule fois. Les 5° proposés sont une hypothèse modifiable, pas une propriété certifiée de tous les panneaux ni une preuve d’équivalence avec Blendtool. Une dispersion circulaire constante ne représente pas toutes les distributions optiques réelles.

La détection recherche le minimum de l’angle entre `r` et `(O−P)/|O−P|` pour tout point P de la surface. Elle teste l’intersection du rayon inverse avec le plan et l’appartenance à la surface. Sinon, elle évalue les coins et les extrema angulaires intérieurs de chaque arête. Pour l’arête vue depuis O, `v(t)=a+t e`, les extrema de `(r·v)/|v|` sont calculables analytiquement. Le cas intérieur est indépendant : un faisceau entièrement contenu dans la surface ne peut pas être perdu faute de sommet dans le faisceau.

Au lever ou au coucher et en incidence rasante, le faisceau du disque entier permet un premier rejet. Pour les cas restants, une direction incidente doit appartenir au disque solaire, être au-dessus de l’horizon géométrique (0°) et se trouver devant la face du panneau. La direction réfléchie doit pouvoir atteindre l’observateur depuis un point du rectangle, à la demi-ouverture du matériau près. Le rayon du disque intervient une seule fois.

Le calcul ramène les directions panneau–observateur dans l’espace des directions incidentes par la réflexion inverse. Elles forment un quadrilatère sphérique. Sa dilatation par la demi-ouverture du matériau est l’union de son intérieur, de quatre bandes le long des arêtes et de quatre calottes centrées sur les sommets. Chaque région est découpée par les deux plans de visibilité. Pour y trouver la direction la plus proche du centre solaire, le moteur examine le centre, les points les plus proches sur les cercles de frontière et les intersections de ces cercles. Cette recherche traite aussi une fine portion de disque, sans grille de rayons. Le simple contact extérieur du disque avec l’horizon ou le plan d’incidence, sans portion éclairante, est exclu ; le bord du faisceau est inclus pour une portion éclairante.

Le résultat vaut pour un horizon horizontal sans réfraction atmosphérique. Une crête, un bâtiment ou de la végétation peuvent masquer ce disque sur le site réel. Un observateur dans le plan à 1 mm près est aussi indéterminé. Ni face arrière ni réflexions multiples.

## Fenêtre en façade

Un observateur peut porter `facadeAzimuthDeg`, l’azimut vers lequel son mur regarde. Le mur est un plan vertical infini qui passe par l’œil. Le moteur garde la partie du champ vue à 95° au plus de cet azimut, soit 5° de marge de chaque côté. Ce secteur est l’union de deux demi-plans : le champ est découpé en une ou deux parties convexes, et chaque test (faisceau, disque partiel, masques, point le plus brillant) porte sur ces parties. Si aucune ne reste, le résultat est `clear`.

Pour le double éblouissement, le mur compte comme un masque. À 85° au plus de l’azimut, le Soleil est devant le mur ; à 95° au moins, il est caché et le reflet compte ; entre les deux, rien n’est prouvé et le reflet est `indeterminate`. Les masques activés s’ajoutent à ce test.

Le mur n’est pas un obstacle pour les autres observateurs. Avant-toits, embrasures et étendue réelle du bâtiment sont ignorés. Le diagramme des directions signale un champ entièrement derrière la façade ; la carte des zones ne tient pas compte des façades.

## Résultats et interface

Chaque résultat contient instant UTC, version moteur, signature des entrées et une ligne par couple champ–observateur :

- `potential` : réflexion géométriquement possible ;
- `double` : réflexion possible, mais l’observateur voit le point le plus brillant du champ à moins de l’angle de double éblouissement du Soleil direct (`simulation.doubleGlareDeg`, 20° par défaut selon Swissolar, réglable de 0 à 20° ; 0° n’exclut rien). Ce point est celui du champ le plus proche de la direction du miroir, cherché dans la partie que les masques laissent visible ; l’angle est mesuré en 3D depuis l’œil. C’est la définition du [guide Swissolar / SuisseEnergie, juin 2023, page 39](https://pubdb.bfe.admin.ch/fr/publication/download/10403#page=39) : l’angle entre le rayon du Soleil et le rayon aveuglant. Jusqu’à la version instant-1.9, l’angle était mesuré au centre du champ, ce qui pouvait fausser le tri de plusieurs degrés pour un grand champ proche. La réflexion `double` est exclue de l’évaluation. Sans masque, le test ignore si le Soleil lui-même est caché à l’observateur. Avec les masques activés, l’absence de données ne vaut plus exclusion. Trois cas : le Soleil est prouvé visible depuis l’œil de l’observateur, la réflexion est `double` ; il est prouvé caché, elle garde l’état `potential` ; sinon elle devient `indeterminate` et entre dans le maximum prudent. Une réflexion laissée indéterminée par les masques le reste, sauf si le Soleil est prouvé visible depuis l’œil : elle devient alors `double`, car le reflet est soit du double éblouissement, soit inexistant, et ne compte dans aucun cas. C’est souvent le cas lorsque le Soleil passe une crête et que le trajet Soleil–panneau frôle le relief. « Caché » exige qu’un même triangle de bâtiment couvre les quatre directions qui encadrent le disque, ou que le relief coupe toute la section du faisceau (sol exclu à moins de 3 m de l’œil). « Visible » exige un rayon du disque (centre ou bord haut) libre de bâtiments à moins de 300 m de l’œil, avec une couverture des bâtiments connue dans ce rayon, et libre de relief sur tout son trajet. Comme pour le trajet Soleil–panneau, un bâtiment au-delà de 300 m n’est pas testé. Le bâtiment porteur, exclu pour le champ, compte pour ce test. Un masque qui prouve le trajet bloqué donne `clear` ;
- `clear` : pas de réflexion à cet instant sous les hypothèses affichées, avec motif ;
- `incomplete` : paramètre absent ou géométrie non confirmée/non calculable ;
- `unsupported` : distance supérieure à 2 km ;
- `indeterminate` : observateur situé dans le plan des panneaux à la tolérance du moteur, ou à l’intérieur d’un bâtiment 3D quand ce masque est activé.

Le résumé signale les couples non résolus, même si d’autres sont positifs ou négatifs. Modifications, imports, annulations et débuts de déplacement retirent les résultats précédents. La signature couvre géométrie, orientation, optique, observateurs, instant et version ; un changement de fond de carte ne l’altère pas.

Les directions cartographiques sont des projections horizontales de longueur illustrative. La liaison champ–observateur identifie le couple ; ce n’est pas le trajet exact depuis le point réfléchissant. La coupe du panneau est indicative, sans profil de terrain réel.

## Portée et suite

Les sorties sont des possibilités géométriques. La case **Bâtiments 3D** applique le [masque des bâtiments](08-batiments-3d.md) aux deux trajets optiques. Elles ne donnent ni intensité, ni risque oculaire, ni durée annuelle, ni conformité. La case **Relief** applique le [masque du terrain](09-masque-relief.md). Les rangées non coplanaires, interstices, trackers et la végétation restent hors du modèle. L’instant se calcule sur le fil principal ; le moteur annuel est maintenant décrit dans `05-calcul-annuel.md`.

Le moteur annuel ajoute l’échantillonnage temporel, l’affinement des transitions détectées, l’union des intervalles entre champs et les vues annuelles. La photométrie demandera séparément propriétés optiques, distribution angulaire mesurée et rayonnement incident.

## Sources

- [NOAA — détails du calcul solaire](https://gml.noaa.gov/grad/solcalc/calcdetails.html) : équations de Meeus et réfraction. Le calculateur NOAA n’est plus activement maintenu ; notre implémentation indépendante est testée localement.
- [Reda & Andreas — SPA révisé 2008](https://www.nlr.gov/docs/fy08osti/34302.pdf) : table A5.1 et équation 41, référence numérique. Aucun code C SPA redistribué.
- [Sandia — SGHAT, manuel 2015](https://www.sandia.gov/app/uploads/sites/167/2022/03/SGHAT_Technical_Reference-v6.pdf) : fondements vectoriels et distinction occurrence/effets oculaires. Notre recherche angulaire finie est indépendante.
- [SuisseEnergie — étude 2024](https://pubdb.bfe.admin.ch/de/publication/download/11996) : dispersion et limites d’un cône circulaire constant.
- [swisstopo — références suisses](https://www.swisstopo.admin.ch/en/local-swiss-reference-frames) : distinction des altitudes nationales.
