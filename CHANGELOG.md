# Journal des modifications

## 1.0.0 — 21 décembre 2026

Première version publique.

### Fonctionnalités
- **5 modes de capture** : sélection (loupe au pixel, poignées, flèches du clavier), page complète
  (défilement et assemblage automatiques, en-têtes fixes non répétés, HD selon l'écran), page visible,
  élément (bloc détouré au survol, ↑ parent / ↓ enfant) et onglet / fenêtre / écran.
- **Capture propre** : masque bandeaux cookies, fenêtres de newsletter, publicités et widgets de chat le temps de la capture.
- **Éditeur** : flèche, rectangle, texte, surligneur, flou irréversible, recadrage, annuler / rétablir, zoom ;
  annotations modifiables ; coller (<kbd>Ctrl</kbd>+<kbd>V</kbd>) ou glisser une image.
- **Export** PNG, JPG (qualité réglable), PDF, copie dans le presse-papiers, enregistrement dans `Téléchargements\SnapPage\`.
- **OCR hors ligne** (français + anglais) avec Tesseract embarqué : « Copier le texte ».
- **Historique** : par date ou par site, recherche, filtre de période, dossiers (glisser-déposer, clic droit),
  sélection multiple, suppression avec « Annuler ».
- Raccourcis : <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>S</kbd> / <kbd>F</kbd> / <kbd>V</kbd> / <kbd>E</kbd>,
  personnalisables dans `chrome://extensions/shortcuts`.

### Préparation de la publication
- Lien vers le dépôt GitHub dans le manifeste (`homepage_url`).
- Texte complet de la licence SIL OFL 1.1 ajouté pour les polices embarquées (`fonts/OFL.txt`),
  licences Lucide (ISC) et Feather (MIT) dans `THIRD_PARTY_NOTICES.md`.
