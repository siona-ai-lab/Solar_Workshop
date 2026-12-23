# Modèle de données v2

Le JSON natif est validé avant tout remplacement du projet. Les propriétés étrangères sont écartées ; une version inconnue est refusée.

## Structure

Le projet conserve `format: "siona-solar-project"`, `id`, `name`, `createdAt`, `updatedAt`, `map`, `fields`. La version est désormais `2`. Il ajoute :

```json
{
  "observers": [{
    "id": "observer-example",
    "name": "Fenêtre",
    "center": { "lat": 46.52, "lng": 6.63 },
    "terrainAltitudeM": null,
    "heightM": null
  }],
  "simulation": { "instantUTC": "2026-03-20T12:00:00.000Z", "annualYear": 2026 }
}
```

Chaque champ conserve `id`, `name`, `color`, `center`, `widthM`, `lengthM`, `azimuthDeg`, `inclinationDeg`, `heightM`, `terrainAltitudeM`, `notes`. Il ajoute `beamSpreadDeg` (ouverture totale du matériau sous illumination parallèle, 5° à la création) et `geometryConfirmed` (booléen).

Le tableau facultatif `measurements` conserve les mesures de la carte. Chaque segment contient deux points WGS84 `{ lat, lng }` dans l’ordre des clics. L’éditeur calcule la distance en mètres à partir de ces points. Les anciens projets s’ouvrent avec une liste vide.

## Conventions

- Centre en latitude/longitude WGS84. Largeur et profondeur en mètres horizontaux.
- `azimuthDeg` : nord 0°, est 90°, sud 180°, ouest 270°. L’axe de profondeur indique le sens descendant de la pente. Une rotation de 180° conserve l’emprise mais inverse la pente et change le résultat physique.
- `inclinationDeg` : angle par rapport à l’horizontale. Surface continue, coplanaire, sans interstices ni rangées indépendantes.
- Champ : `heightM` est la hauteur du centre de la surface au-dessus du terrain à son centre. Observateur : hauteur du point réellement observé au-dessus de son propre terrain.
- Observateur : `facadeAzimuthDeg`, facultatif, est l’azimut extérieur du mur d’une fenêtre (0° nord, 90° est). Absent, l’observateur est un point libre. Une version plus ancienne de l’Atelier ignore ce champ et traite la fenêtre comme un point libre.
- Toutes les altitudes terrain sont déclarées en LN02. L’interface peut récupérer ces valeurs sur geo.admin.ch ; le moteur utilise les altitudes enregistrées sans appel réseau. Ne pas les mélanger avec des altitudes ellipsoïdales GPS.
- Valeurs inconnues : `null`, jamais zéro par défaut. `0` est une valeur réelle. Le dessin reste possible avec des données incomplètes ; les couples concernés ne sont pas déclarés sans reflet.
- `beamSpreadDeg` est une ouverture totale : son demi-angle vaut la moitié. Le rayon angulaire solaire est ajouté séparément. Zéro représente un miroir idéal sous un Soleil étendu.
- Dates de sauvegarde et de simulation en ISO UTC. Saisie et restitution en `Europe/Zurich`. Le choix de l’occurrence d’automne est résolu en UTC avant sauvegarde.
- Coordonnées 3D, résultats, sélection et historique sont dérivés ou temporaires, non enregistrés dans le JSON. Recalculer après réouverture.

L’année annuelle est indépendante de l’instant ponctuel. `simulation.annualYear` est un entier 1902–2099. Si absente dans un ancien v2 ou une v1, elle est initialisée avec l’année UTC de l’instant, ramenée à 1902 au minimum. Les résultats annuels ne sont pas persistés dans le projet ; les CSV servent à les conserver.

`simulation.doubleGlareDeg` règle l’angle de double éblouissement, en degrés, de 0 à 20. La propriété n’est écrite que si l’angle diffère de 20° (repère Swissolar) ; absente, elle vaut 20°. 0° désactive l’exclusion. Le plafond de 20° empêche d’exclure plus de temps que le repère.

## Migration et sauvegarde

Une v1 est copiée et validée sans mutation de l’objet d’origine. Ses champs, identités, paramètres et inconnus sont préservés. Elle reçoit `observers: []`, `beamSpreadDeg: 5`, `geometryConfirmed: false` ; l’instant initial est son `updatedAt`. L’utilisateur confirme la nouvelle signification 3D avant simulation. Les anciens champs à 90° restent ouvrables, mais non calculables avec ce modèle.

La sauvegarde locale utilise `siona.solar.project.v2`. À défaut de v2, l’application peut lire `siona.solar.project.v1`, qui reste intacte. Une sauvegarde invalide n’est pas écrasée ; le bouton de récupération télécharge l’original. Les exports v2 ne sont pas destinés à l’ancien éditeur v1.

## Validation commune

| Élément | Limites |
| --- | --- |
| Champs / observateurs | 200 / 100 ; identités uniques entre tous les objets |
| Dimensions | 0.5 à 2000 m |
| Latitude / longitude | −80 à 80° / −180 à 180° |
| Inclinaison stockée | `null` ou 0 à 90° ; calcul limité à 85° |
| Hauteur | `null` ou 0 à 200 m |
| Altitude terrain | `null` ou −500 à 9000 m |
| Ouverture du matériau | 0 à 90° ; obligatoire en v2 |
| Date de simulation UTC | années 1901 à 2099 |
| Nom projet / objet / notes | 160 / 120 / 4000 caractères |
| Fichier JSON | 5 000 000 octets UTF-8, import et export |

Les chevauchements des emprises restent interdits indépendamment des hauteurs. Les contacts de bord/coin sont autorisés. Le contrôle existant utilise les coins des rectangles orientés dans un plan Mercator commun, avec tolérance numérique de 0.000001 m. Ces bornes sont techniques, sans portée réglementaire.

## Provenance des altitudes — extension compatible de la v2

Chaque champ et observateur peut porter `terrainAltitudeInfo` :

- `null` ou propriété absente : provenance non renseignée ; une valeur existante est conservée lors de l’ouverture ;
- `{ "source": "manual" }` : choix manuel, y compris `terrainAltitudeM: null` pour une saisie volontairement vide ;
- `{ "source": "swisstopo", "center": { "lat": 46.52, "lng": 6.63 }, "retrievedAt": "2026-10-27T12:00:00.000Z" }` : altitude automatique récupérée à cette position et à cette date.

La provenance automatique exige une altitude finie, un centre identique à celui de l’objet et une date ISO UTC valide. Une autre source est refusée. Les anciens projets restent lisibles sans inventer une provenance. Les données en attente, erreurs et contrôleurs réseau ne sont pas sérialisés. Un déplacement ou une duplication remet altitude et provenance à `null`, puis l’interface recherche la nouvelle valeur. Voir [le contrat des altitudes](07-altitudes-terrain.md).
