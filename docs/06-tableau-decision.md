# Tableau de décision — decision-1.0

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

1. **Critique** si plus de 60 heures annuelles, plus de 60 jours dans la classe centrale, plus de 20 jours au-delà de 60 minutes, ou plus de 120 minutes sur une journée.
2. **À compléter** si le bilan temporel ou la géométrie est incomplet sans dépassement certain.
3. **Peu critique** de 20 à 60 heures incluses, sans autre dépassement.
4. **Non critique** sous 20 heures, sans autre dépassement.

Les quotas sont inclusifs : 60 jours centraux et 20 jours longs restent admissibles au regard de ces seuls repères. Exactement 120 minutes ne déclenche pas le critère quotidien. Le critère `>120 min un jour` est une adaptation explicite au guide Swissolar ; ce cas n’est pas détaillé dans la règle de l’indicateur de l’aide Blendtool. Le nombre de jours `>60 min` peut donc inclure des journées `>120 min`, déjà signalées par ce critère supplémentaire.

## Bilans partiels

Les périodes indéterminées ne deviennent jamais des absences de reflet. Les nombres de jours et les heures portent un astérisque lorsque le temps est incomplet. Les jours d’une classe intermédiaire peuvent changer de classe après résolution des inconnus : ces comptages ne sont pas présentés comme des bornes minimales.

Un dépassement déjà certain reste critique : plus de 60 heures détectées, plus de 20 jours déjà au-delà de 60 minutes ou une journée déjà au-delà de 120 minutes. Pour le quota de la classe centrale, seuls les jours satisfaisant `durée détectée ≥ 30` et `durée détectée + durée inconnue ≤ 60` établissent un dépassement certain dans un bilan partiel. Un simple comptage de 61 jours partiels à 30–60 minutes ne suffit pas : ils pourraient ensuite quitter cette classe.

Un bilan partiel ne reçoit jamais les labels « Non critique » ou « Peu critique ». Les motifs et heures indéterminées restent accessibles sous « Données à vérifier » et dans l’export CSV. Les avertissements affichés ne constituent pas une mesure probabiliste du risque.

## Intégration et export

`js/solar/assessment.js` contient les fonctions pures de géométrie, comptage, décision et export. `js/annual-ui.js` vérifie la signature du projet et du résultat annuel avant la synthèse et avant le téléchargement. Les modifications du projet invalident le résultat et la synthèse ; les réponses tardives restent rejetées par le cycle existant.

Le bouton principal exporte les colonnes du tableau, le statut partiel, les heures indéterminées, les motifs et les versions du moteur et de la synthèse. Les données manquantes restent vides dans le CSV. Format : UTF-8 avec BOM, séparateur point-virgule, champs entre guillemets, décimales avec point, noms échappés et préfixes de formule neutralisés. Les fichiers journaliers et horaires existants restent disponibles dans « Exports détaillés ».

## Validation

Les 15 tests de `tests/assessment.test.cjs` couvrent les formules inclinées, la distance 3D, les extrema de champs distincts, les données manquantes et distances nulles, les bornes exactes 30/60/120 minutes et 20/60 heures, les quotas, les classes partielles non monotones, les dépassements certains, l’union du moteur annuel et l’export. La suite complète compte 68 tests réussis. Voir également [les vérifications de l’interface](03-verification.md).
