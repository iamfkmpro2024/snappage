# Journal des modifications

## 1.0.1 — 22 décembre 2026

### Page complète, corrigée sur de vraies pages
- **Barres collantes** : elles étaient recopiées à chaque écran (l'en-tête « README » de GitHub, un en-tête de tableau…)
  et cachaient du texte. Elles apparaissent maintenant une seule fois, à leur place dans la page.
- **Barres apparues pendant le défilement** (menu tardif, bouton « haut de page ») : absentes de l'image.
- **Applications dont tout l'écran est fixe** : seul le premier écran était capturé, le reste était blanc.
- **Fonds de page fixes** : présents du haut en bas, au lieu de disparaître après le premier écran.
- **Blocs qui se révèlent au défilement** : pris une fois affichés, plus à moitié transparents.
- **Colonnes latérales collantes plus hautes que l'écran** : entières.
- En-têtes placés dans des composants web : reconnus, même fermés.
- Pages qui s'allongent beaucoup pendant la capture : le bas n'est plus perdu.
- **Capture propre** : une fenêtre de newsletter déclenchée par le défilement est masquée elle aussi.
- La page capturée est rendue exactement comme elle était.

### Nouveautés
- **Arrêter une longue capture** avec <kbd>Échap</kbd> ou **Arrêter ici** dans la popup : la partie déjà parcourue est gardée,
  en pleine netteté.
- **PDF en pages A4** : pages prêtes à imprimer, coupées entre deux lignes, avec le site, la date et le numéro de page.
- Les images différées sont demandées dès le départ et attendues quelques secondes si la connexion est lente.
- Capture d'une longue page environ un tiers plus rapide.
- Une erreur s'affiche dans la page, avec son explication, et non plus seulement par un « ! » sur l'icône.
- Une page encore en chargement n'est plus annoncée comme « protégée ».

### Éditeur
- Changer d'outil, annuler ou redimensionner la fenêtre ne ramène plus en haut de l'image et ne change plus le zoom.
- Un raccourci tapé juste après la validation d'un texte est bien pris en compte.
- Libellés : **Recadrer**, « Toute l'image » ; l'aide des outils n'est plus coupée.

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
