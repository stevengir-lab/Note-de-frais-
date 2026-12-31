# Notes de frais

Appli web (PWA) pour faire ses notes de frais depuis son téléphone : photo de chaque ticket, lecture automatique du montant HT, de la TVA et du TTC, puis génération de l'Excel du mois et d'un zip des justificatifs.

- Les données et les photos restent sur le téléphone (rien n'est envoyé sur un serveur, sauf la photo du ticket à l'API Anthropic pour la lecture).
- Au premier lancement, remplir les Réglages : société, agence, nom, matricule, destinataires, clé API Anthropic.
- Sur iPhone : ouvrir le lien dans Safari, Partager, puis « Sur l'écran d'accueil ».

Hébergement : GitHub Pages (Settings → Pages → Deploy from a branch → main / root).
