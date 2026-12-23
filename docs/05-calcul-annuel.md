# Calcul annuel — annual-1.12

Livraison du 14 octobre 2026 : simulation annuelle, fusion entre champs, exécution annulable, restitution et exports. HTML/CSS/JS local, sans nouvelle dépendance. Le moteur physique reste celui de `04-calcul-instantane.md` ; aucune équivalence scientifique avec Blendtool n’est revendiquée.

## Temps et résolution

- Année civile suisse : de minuit le 1er janvier inclus à minuit le 1er janvier suivant exclu, dans `Europe/Zurich`.
- Années admises : 1902–2099. La borne 1902 garantit que le début de l’année suisse, situé dans l’année UTC précédente, reste dans le domaine 1901–2099 du moteur solaire.
- Échantillons aux milieux des minutes UTC successives : 525600 minutes pour une année ordinaire, 527040 pour une année bissextile. Pas de journées artificielles de 24 heures : les jours de changement d’heure ont 23 ou 25 heures réelles.
- Deux échantillons de même état sont reliés par cet état. Si leurs états diffèrent, une subdivision binaire recherche les transitions jusqu’à une largeur de 1 seconde au maximum. Le début et la fin de l’année utilisent l’état du premier/dernier échantillon jusqu’à la frontière (30 secondes).
- **Limite importante :** un épisode ou un trou entièrement compris entre deux échantillons de même état peut être manqué. L’affinement des transitions observées n’est pas une garantie de détection de tous les épisodes, ni une précision physique d’une seconde. Il ne corrige pas l’incertitude du modèle solaire ou optique.
- Intervalles stockés en millisecondes UTC, sous forme `[début, fin[`. La durée est calculée avant arrondi. L’affichage suisse et les CSV horaires portent le décalage UTC, pour distinguer les deux occurrences d’automne.

L’aide publique de [Blendtool](https://www.blendtool.ch/#help), consultée le 13 octobre 2026 (v1.2.6), indique un intervalle de calcul d’une minute, les heures locales avec changements d’heure, des résultats sans correction météo et sans intensité lumineuse. Cela motive notre pas d’échantillonnage ; notre recherche de frontières et notre traitement multi-champs sont indépendants.

## États et fusion entre champs

Chaque couple champ–observateur conserve trois listes : `potential` (reflets détectés), `double` (reflets vus à moins de l’angle de double éblouissement du Soleil direct, 20° par défaut, exclus de l’évaluation) et `unknown` (périodes non résolues). Les transitions entre reflet ordinaire et double éblouissement sont affinées comme les autres. Les périodes `clear` ne sont pas stockées. Les paramètres manquants, conventions non confirmées, surfaces hors modèle, distances > 2 km et observateurs coplanaires restent explicitement non résolus. Les erreurs statiques rendent conservativement toute l’année indéterminée pour le couple ; on ne déduit pas des périodes nocturnes en l’absence d’une géométrie calculable. En éclairage rasant, le moteur exclut les couples hors du faisceau maximal du disque solaire entier. Pour les autres couples calculables, il teste la portion du disque au-dessus de l’horizon géométrique et devant le panneau, avec la même géométrie que le moteur instantané. Les plages détectées alimentent les durées annuelles ordinaires.

Pour chaque observateur :

1. Réunir les intervalles de réflexion de tous les champs, trier, puis fusionner recouvrements et contacts.
2. Réunir de même les intervalles indéterminés.
3. Retirer de cette deuxième union les périodes déjà couvertes par une réflexion détectée.
4. Réunir les intervalles de double éblouissement et retirer les périodes déjà couvertes par une réflexion ordinaire d’un autre champ. Le résultat, `doubleMinutes`, est affiché à titre d’information et n’entre ni dans les durées évaluées ni dans l’indicateur.
5. Répartir les unions résultantes entre les jours civils suisses, puis calculer cumuls annuels, maximum quotidien détecté et nombre de jours avec reflets.

Deux champs produisant chacun un reflet de 10:00 à 10:15 donnent 15 minutes d’exposition, et non 30. Un champ indéterminé n’annule pas une réflexion détectée sur un autre champ ; il empêche en revanche de déclarer exhaustif le reste du bilan.

`lowerBoundMinutes` est le cumul détecté, avant d’éventuelles contributions supplémentaires des périodes non résolues. Ce nom interne désigne une borne par rapport aux inconnus du modèle échantillonné, **pas une borne mathématique du temps réel** (l’échantillonnage reste approximatif). `unknownMinutes` est la durée non résolue hors reflets détectés. `complete` signifie uniquement que les intervalles échantillonnés sont tous résolus ; il ne constitue ni validation terrain, ni conformité, ni assurance qu’un événement court n’a pas été manqué.

## Exécution et cycle des résultats

- Sur HTTP(S), `annual-worker.js` exécute les calculs dans un Web Worker. Géométrie, conversion des observateurs et normales sont préparées une fois ; la position solaire est partagée entre les observateurs d’un même champ pour chaque instant.
- Une enveloppe angulaire conservative de la surface rejette rapidement les directions manifestement trop éloignées. Si l’observateur est dans la sphère englobante, ce raccourci est désactivé. Les cas restants utilisent le minimum exact sur la surface finie du moteur instantané.
- En ouverture directe `file://`, ou sans Worker disponible, le même générateur s’exécute par tranches d’environ 25 ms, séparées par des retours à la boucle du navigateur. Une unité de travail peut dépasser cette cible sur un très grand projet ; HTTP local est recommandé.
- Progression affichée, annulation immédiate par terminaison du Worker ou abandon du générateur. Aucun résultat annuel partiel n’est publié après annulation ou erreur.
- Chaque lancement reçoit un numéro de génération. Les messages d’une ancienne génération sont ignorés, même s’ils étaient déjà en attente lors de l’annulation.
- Toute modification du projet, import, annulation/rétablissement ou début de déplacement invalide les résultats et arrête le calcul. L’interface invalide aussi lors d’une saisie momentanément invalide. Navigation de carte et sélection seule n’invalident pas.
- La signature annuelle couvre moteur, année, résolution et entrées physiques. L’instant de la vue ponctuelle, le fond de carte et les noms n’entrent pas dans la signature physique. L’interface invalide néanmoins conservativement les résultats lors des modifications de ces données de projet (hors navigation de carte).
- Au-delà de 500000 intervalles intermédiaires conservés, le calcul s’arrête avec une erreur explicite. Le nombre de champs et d’observateurs influe fortement sur le temps de calcul ; la limite de stockage de projet n’est pas une promesse de calcul rapide à 200 × 100 couples.

## Restitution

Depuis la livraison `decision-1.0`, le tableau par observateur présente surface totale inclinée, distance minimale, rapport et angle maximaux, jours de moins de 30 minutes, de 30 à 60 minutes incluses, de plus de 60 minutes, heures annuelles et indicateur de risque. Le graphique mensuel et les tableaux de détail ont été retirés de la page ; les exports détaillés restent accessibles dans une section repliée.

Les trois classes sont recalculées depuis les durées quotidiennes fusionnées, avant arrondi. Les anciennes quatre classes `dailyBins` restent internes au moteur pour compatibilité et ne servent pas à la nouvelle décision. Les règles, bornes, inconnus et adaptations multi-champs sont décrits dans [le contrat du tableau](06-tableau-decision.md).

L’indicateur est une aide indicative fondée sur les durées, sans conclusion de conformité. Un résultat incomplet ne donne jamais « Non critique » ou « Peu critique » ; un dépassement déjà établi peut rester « Critique ». Le double éblouissement est exclu et affiché à part (voir l’étape 4). Avec les masques activés, il n’est exclu que si le Soleil direct est prouvé visible depuis l’observateur ; prouvé caché, le reflet est compté ; sinon la période est indéterminée. Un reflet laissé indéterminé par les masques est lui aussi exclu dès que le Soleil est prouvé visible depuis l’observateur : il est soit double, soit inexistant.

## Exports et persistance

Trois CSV UTF-8 avec BOM, séparateur `;`, champs entre guillemets et décimales avec point :

- `summary` : nouveau tableau de décision de tous les observateurs (`SolarAssessment.csv`), avec statut partiel, durée indéterminée et motifs pour conserver le contexte ;
- `daily` : tous les jours et tous les observateurs, y compris jours sans reflet détecté et périodes indéterminées ;
- `intervals` : unions par observateur **et** périodes de chaque couple, distinguées par la colonne `portee` (`union` / `champ`). Les lignes de portées différentes ne doivent pas être additionnées. Débuts/fins UTC et suisses, durée et motifs statiques d’indétermination.

Tous les exports portent la version du moteur et l’année. Le CSV journalier indique aussi le maximum prudent et le double éblouissement exclu en minutes ; le CSV par observateur l’indique en heures et le CSV des intervalles le marque par l’état `double`. Les exports détaillés conservent le pas en secondes ; le tableau porte la version de synthèse `decision-1.5`. Chaque export se termine par la colonne `angle_double_eblouissement_deg`, avant les colonnes de façade et de masques. `orientation_facade_deg` n’apparaît que si au moins un observateur est une fenêtre en façade ; elle reste vide pour les points libres. L’ancienne API `SolarAnnual.csv(result, "summary")` reste disponible pour compatibilité mais n’est plus appelée par le bouton du tableau. Les noms sont échappés pour préserver CSV et texte. Les résultats restent en mémoire et ne sont pas inclus dans le JSON natif ; le projet conserve l’année choisie via `simulation.annualYear` et doit être recalculé à la réouverture. Un ancien v2 sans cette propriété reçoit par défaut l’année UTC de son instant, ramenée à 1902 si nécessaire.

## Validation et limites

Tests numériques : union et soustraction, absence de double comptage, répartition à minuit, changements d’heure et bissextile, frontières analytiques, optimisation confrontée au moteur instantané, année complète, journée physique comparée à un balayage indépendant à une seconde, inconnus, exports, annulation/réponses tardives et chargement du script Worker. Ces vérifications sont des contrôles logiciels, pas une certification du modèle.

Le calcul annuel reprend le [masque des bâtiments](08-batiments-3d.md) et le choix du porteur pour chaque champ. Les périodes de réflexion possible dont la visibilité reste incertaine apparaissent dans les durées indéterminées.

Le [masque du relief](09-masque-relief.md) peut aussi être activé.

Toujours exclus : végétation, météo, intensité lumineuse, propriétés optiques mesurées, trackers, masques de façade et conclusion réglementaire. Sans masque, le double éblouissement est exclu sans vérifier si le Soleil direct est caché à l’observateur, comme dans Blendtool.
