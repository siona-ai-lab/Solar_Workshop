# Tableau de décision — decision-1.5

Livraison du 27 octobre 2026. Cette synthèse remplace les anciens bilans, graphique mensuel et tableaux journaliers de la page annuelle. Une ligne correspond à un observateur. Le calcul physique et l’intégration temporelle `annual-1.0` ne changent pas. Les détails journaliers et horaires restent exportables.

## Références et portée

- [Aide Blendtool, v1.2.6](https://www.blendtool.ch/#help), consultée pour cette livraison : colonnes, repères géométriques et indicateur temporel.
- [Guide Swissolar / SuisseEnergie, juin 2023, pages 41–42](https://pubdb.bfe.admin.ch/fr/publication/download/10403#page=41), accessible depuis la [page officielle sur les réflexions](https://www.swissolar.ch/fr/connaissances/exploitation-d-une-installation/reflexion).

L’adaptation à plusieurs champs est propre à Siona AI. Il ne s’agit ni d’une équivalence scientifique validée avec Blendtool, ni d’une conclusion réglementaire. Les seuils servent de repères indicatifs. Les limites du calcul annuel — échantillonnage, éclairage rasant, météo, couverture du masque des bâtiments, relief, intensité et absence d’exclusion du Soleil direct — restent applicables.

## Géométrie

Pour chaque champ confirmé, de largeur horizontale `W`, profondeur horizontale `L` et inclinaison `i` :

- profondeur de surface : `L / cos(i)` ;
- surface inclinée : `A = W × L / cos(i)` ;
- diagonale inclinée : `D = hypot(W, L / cos(i))` ;
- distance `d` : norme du vecteur Est–Nord–Haut entre le centre du champ et le point d’observation, avec leurs altitudes et hauteurs ;
- rapport : `D / d` ;
- angle indicatif en degrés : `2 × atan(D / (2 × d))`.

La surface inclinée peut différer de l’emprise horizontale affichée dans l’éditeur. L’angle est un indicateur géométrique fondé sur la diagonale, pas un angle apparent tenant compte de la projection de chaque coin selon le regard.

Le tableau affiche la somme des surfaces de tous les champs, la distance minimale, le rapport maximal et l’angle maximal. Les extrema sont calculés indépendamment et peuvent correspondre à des champs différents. Aucun rectangle englobant fictif ne remplace les champs, et aucun champ n’est omis au motif qu’il n’a pas produit de reflet détecté.

Une métrique est indisponible si elle manque pour au moins un champ : la cellule affiche `—`, sans agréger seulement les champs connus. Une distance nulle reste affichée ; rapport et angle deviennent indisponibles. La surface exige une géométrie confirmée et une inclinaison de 0 à 85°.

Les valeurs deviennent orange pour `A ≥ 10 m²`, `d ≤ 100 m`, `D/d ≥ 1/8` ou `angle ≥ 6.5°`. Ces couleurs sont indépendantes de l’indicateur temporel. Le rapport `1/8` suit explicitement l’aide Blendtool ; le guide Swissolar 2023 mentionne `1/9`. Ces repères géométriques ne sont pas des critères de conformité et ne dispensent pas du calcul annuel.

## Temps et indicateur

Les durées sont celles de l’union des reflets de tous les champs pour l’observateur, répartie par jour civil suisse. Deux reflets simultanés ne sont pas additionnés. Les comparaisons utilisent les valeurs non arrondies.

| Colonne | Durée quotidienne détectée |
| --- | --- |
| Moins de 30 min | `0 < t < 30` |
| 30 à 60 min | `30 ≤ t ≤ 60` |
| Plus de 60 min | `t > 60` |

Les jours à zéro sont exclus. Exactement 30 et 60 minutes appartiennent à la classe centrale. Le choix à 30 minutes est conservateur par rapport au guide, qui autorise jusqu’à 30 minutes sans quota de jours. Les anciennes quatre classes `dailyBins` du moteur ne sont pas réutilisées.

L’indicateur est calculé dans cet ordre :

1. **Critique** si un dépassement est établi. Les repères sont 60 heures annuelles, 60 jours dans la classe centrale, 20 jours au-delà de 60 minutes et 120 minutes sur une journée.
2. **À compléter** si les données empêchent d’établir les bornes nécessaires au classement.
3. **Critique** si un repère critique peut être franchi en comptant tout ou partie des périodes indéterminées.
4. **Peu critique** si le maximum prudent atteint 20 heures et que les seuils critiques restent hors de portée.
5. **Non critique** si même la borne prudente reste sous 20 heures et que les seuils critiques restent hors de portée.

Les quotas sont inclusifs : 60 jours centraux et 20 jours longs restent admissibles au regard de ces seuls repères. Exactement 120 minutes ne déclenche pas le critère quotidien. Le critère `>120 min un jour` est une adaptation explicite au guide Swissolar ; ce cas n’est pas détaillé dans la règle de l’indicateur de l’aide Blendtool. Le nombre de jours `>60 min` peut donc inclure des journées `>120 min`, déjà signalées par ce critère supplémentaire.

## Incertitudes comprises

Le tableau affiche les heures détectées, les heures indéterminées en dehors de ces reflets et leur somme comme maximum prudent. Une colonne d’information indique les heures de double éblouissement exclues : reflets vus à moins de l’angle choisi du Soleil direct (20° par défaut, repère Swissolar), retirés des durées et de l’indicateur. L’angle est mesuré au point le plus brillant du champ (voir le [calcul instantané](04-calcul-instantane.md)). Avec les masques, seul un Soleil prouvé visible depuis l’observateur justifie l’exclusion. Prouvé caché, le reflet est compté ; sinon la période est indéterminée et entre dans le maximum prudent. Un reflet que les masques laissent incertain est exclu lui aussi si le Soleil est prouvé visible depuis l’observateur, puisqu’il est alors soit double, soit inexistant. Elle permet de voir ce qu’une autre hypothèse sur ce critère changerait. La mention « Incertitudes comprises » signale qu’il reste des heures indéterminées et que l’indicateur a déjà retenu le cas le plus défavorable. Elle n’accompagne pas « À compléter », qui indique que les données ne suffisent pas pour classer le risque. Si un « Critique » est déjà certain alors que des données manquent, le tableau affiche « Données à vérifier ». Dans le CSV, la colonne garde son nom `bilan_partiel`.

L’angle se règle dans le formulaire de l’étude annuelle, de 0 à 20° par pas de 0,5°. Il s’applique aussi au calcul instantané et est enregistré dans le projet. Une note sous le tableau rappelle l’angle utilisé ; elle passe en orange lorsqu’il diffère de 20°. Un angle plus petit est plus prudent : moins de temps est exclu. Au-delà de 20°, la saisie est refusée.

Pour chaque jour, le total détecté fixe la borne basse et le total détecté augmenté des minutes indéterminées fixe la borne haute. Le tableau affiche le nombre de jours inévitablement dans chaque classe et le nombre qui pourraient y entrer. Les maxima des trois classes peuvent correspondre à des résolutions différentes et ne s’additionnent pas. Pour la classe centrale, un jour est certain si son intervalle entier reste entre 30 et 60 minutes. Il est possible dès que son intervalle recoupe cette classe. L’indicateur signale chaque repère critique que ces bornes permettent d’atteindre au-delà de sa valeur.

## Intégration et export

`js/solar/assessment.js` contient les fonctions pures de géométrie, comptage, décision et export. `js/annual-ui.js` vérifie la signature du projet et du résultat annuel avant la synthèse et avant le téléchargement. Les modifications du projet invalident le résultat et la synthèse ; les réponses tardives restent rejetées par le cycle existant.

Le bouton principal exporte les colonnes du tableau, le statut partiel, les heures indéterminées, les bornes prudentes annuelle et quotidienne, les fourchettes de jours, les heures de double éblouissement exclues et l’angle utilisé, les motifs et les versions du moteur et de la synthèse. L’orientation des façades s’y ajoute si le projet en contient. Les données manquantes restent vides dans le CSV. Format : UTF-8 avec BOM, séparateur point-virgule, champs entre guillemets, décimales avec point, noms échappés et préfixes de formule neutralisés. Les fichiers journaliers et horaires existants restent disponibles dans « Exports détaillés ».

## Validation

Les 15 tests de `tests/assessment.test.cjs` couvrent les formules inclinées, la distance 3D, les extrema de champs distincts, les données manquantes et distances nulles, les bornes exactes 30/60/120 minutes et 20/60 heures, les quotas, les classes partielles non monotones, les dépassements certains, l’union du moteur annuel et l’export. La suite complète compte 68 tests réussis. Voir également [les vérifications de l’interface](03-verification.md).
