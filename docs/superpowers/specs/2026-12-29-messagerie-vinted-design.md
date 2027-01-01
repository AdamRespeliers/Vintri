# Messagerie Vinted : tri, suppression multiple, masquage

**But :** désencombrer la messagerie Vinted et retrouver vite les conversations utiles (extension Firefox, usage personnel).

## Comportement
- Barre au-dessus de la liste : tri, « Voir les masquées (n) », « Tout sélectionner », Masquer, Supprimer ; une case par conversation.
- Tri : plus récentes, plus anciennes, non lues d'abord, nom de membre. Porte sur les conversations déjà chargées.
- Suppression : confirmation avec le nombre, une par une avec une courte pause, arrêt au premier échec avec affichage de ce qui reste. Irréversible, de notre côté seulement.
- Masquage : réversible, stocké localement dans Firefox. **Une conversation masquée réapparaît dès qu'un nouveau message arrive** (décision utilisateur).

## Contraintes
- Uniquement sur Vinted, aucune donnée envoyée ailleurs.
- Pas d'API documentée : la requête de suppression doit être vérifiée sur un vrai compte.

## Approches
1. **Barre ajoutée dans la page Vinted (retenue)** : on garde l'interface habituelle ; dépend de la structure du site.
2. Page séparée de l'extension : moins fragile visuellement, mais il faut refaire toute la messagerie.
3. Simuler les clics ⓘ > Supprimer : sans requête directe, mais lent et fragile.

## Ajouts 1.7.0
- Mode sombre : active le thème sombre déjà présent dans les styles de Vinted, sur tout le site ; actif par défaut, bouton ◐ dans la barre.
- Firefox pour Android : même extension, zones tactiles agrandies, actions de sélection en bas de l'écran. L'appli Vinted officielle ne peut pas être modifiée. Tags et réglages propres à chaque appareil.

## Hors périmètre
Synchronisation mobile, réponses automatiques, publication sur addons.mozilla.org.
