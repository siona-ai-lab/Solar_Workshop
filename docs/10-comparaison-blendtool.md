# Comparaison avec Blendtool

Cette page explique pourquoi l’Atelier et Blendtool (v1.2.6, décembre 2026) peuvent donner des durées différentes pour une même installation, sans masques. Le détail des six cas de test, les projets et les chiffres se trouvent dans [comparaison-blendtool/](../comparaison-blendtool/LISEZMOI.md).

## Même principe

Les deux outils construisent le contour du champ incliné tel qu’il est vu depuis l’observateur, l’élargissent de la moitié de l’élargissement du faisceau (2,5° pour 5°) et comptent les minutes où le reflet du Soleil tombe dans ce contour. Le calcul de Blendtool s’exécute dans le navigateur ; il a été réécrit pour la comparaison et cette réécriture retrouve ses résultats à 1 % près.

## Pourquoi l’Atelier compte un peu plus

Sur une géométrie identique, l’Atelier donne environ **10 à 15 % de plus** sur les cas courants :

1. **Disque solaire.** Blendtool traite le Soleil comme un point. L’Atelier tient compte de son rayon apparent (environ 0,27°) : un reflet commence dès que le bord du disque atteint le contour. C’est la cause principale de l’écart. C’est un choix **prudent** : au début et à la fin d’un épisode, seule une partie du disque se reflète et l’éblouissement est plus faible.
2. **Comptage des minutes.** Blendtool compte une suite de n minutes comme n − 1 minutes, soit environ une minute de moins par jour avec reflet. L’Atelier mesure la durée de chaque épisode, avec un affinement des bords à la seconde.
3. **Angles.** Blendtool élargit le contour dans un plan azimut/élévation, sans corriger l’azimut selon l’élévation. L’écart grandit quand l’observateur voit le champ de haut.
4. **Position du Soleil.** Blendtool utilise une formule approchée calculée pour l’année 2005. L’effet mesuré est inférieur à 1 %.

## Reflets impossibles

Blendtool ne vérifie pas de quel côté du plan du panneau se trouve l’observateur. Un observateur placé sous le plan d’un toit, derrière sa face réfléchissante, peut ainsi recevoir des heures de reflet dans Blendtool alors qu’aucun rayon ne peut l’atteindre. L’Atelier exclut ces cas. Dans la comparaison, un tel cas donne 16,6 h/an dans Blendtool et 0 h dans l’Atelier.

## Points à vérifier avant de comparer

- **Dimensions.** Dans Blendtool, la *longueur* est le côté parallèle au faîte et la *largeur* se mesure le long de la pente. Dans l’Atelier, la *largeur* est le côté horizontal et la *longueur* l’emprise **au sol** dans le sens de la pente : largeur Blendtool = longueur Atelier ÷ cos(inclinaison).
- **Altitude du champ.** Blendtool prend toujours l’altitude du terrain swissALTI3D au centre du champ, même si un token en indique une autre. Utilisez la même altitude dans l’Atelier.
- **Double éblouissement.** Blendtool compare le Soleil à la direction du rayon réfléchi, et demande que l’écart d’azimut **et** l’écart d’élévation soient tous deux inférieurs à l’angle choisi. L’Atelier mesure un vrai angle, depuis l’œil, entre le Soleil et le point le plus brillant du champ. Les deux directions diffèrent d’environ 3° au maximum pour un faisceau de 5°. Le tableau de Blendtool **inclut** le double éblouissement dans ses durées ; l’Atelier l’affiche à part. Comparez donc les totaux.
- **Inclinaison.** L’Atelier accepte 0 à 85° ; Blendtool va jusqu’à 90°.

## Portée

Ces constats reposent sur six installations fictives et sur la lecture du code public de Blendtool. Ils expliquent les écarts entre les deux modèles ; ils ne remplacent pas une validation sur le terrain. Les résultats de l’Atelier restent indicatifs et ne constituent pas une conclusion de conformité.
