<p align="center">
  <img src="assets/icons/icon128.png" width="96" alt="SnapPage">
</p>

<h1 align="center">SnapPage</h1>

<p align="center">
  <b>Capture tout. En un clic.</b><br>
  Captures d'écran de pages web (sélection, page complète, page visible, élément, onglet), annotation, export et historique.<br>
  <b>100 % local</b> : aucun compte, aucun serveur, aucune image envoyée.
</p>

<p align="center">
  <img alt="Version" src="https://img.shields.io/badge/version-1.0.1-2D5BFF">
  <img alt="Manifest V3" src="https://img.shields.io/badge/Manifest-V3-7C3AED">
  <img alt="Navigateurs" src="https://img.shields.io/badge/Chrome%20%7C%20Edge%20%7C%20Brave-compatible-FFC400">
  <img alt="Licence MIT" src="https://img.shields.io/badge/licence-MIT-22c55e">
</p>

<p align="center">
  <img src="docs/screenshots/hero.png" alt="SnapPage : l'éditeur et la fenêtre de l'extension" width="820">
</p>

> *Les captures d'écran de ce guide sont faites sur des pages de démonstration avec des données fictives.*

---

## Sommaire

- [Fonctionnalités](#-fonctionnalités)
- [Installation (5 minutes)](#-installation-5-minutes)
- [Les 5 modes de capture](#-les-5-modes-de-capture)
- [L'éditeur](#️-léditeur)
- [L'historique](#️-lhistorique)
- [Raccourcis clavier](#️-raccourcis-clavier)
- [Confidentialité et permissions](#-confidentialité-et-permissions)
- [Problèmes fréquents et limites](#-problèmes-fréquents-et-limites)
- [Mettre à jour](#-mettre-à-jour)
- [Pour les développeurs](#️-pour-les-développeurs)
- [English](#-english)

---

## ✨ Fonctionnalités

| | |
|---|---|
| ✂️ **Sélection** | Tracez un cadre avec une loupe au pixel près, ajustez-le avec les poignées ou les flèches du clavier. |
| 📜 **Page complète** | Défilement et assemblage automatiques : toute la page en une seule image, en HD sur les écrans haute densité. <kbd>Échap</kbd> arrête en route et garde ce qui est déjà capturé. |
| 🖥️ **Page visible** | Exactement ce que l'écran affiche, en un raccourci. |
| 🧩 **Élément** | Survolez un bloc de la page : il est détouré, un clic le capture seul. |
| 🪟 **Onglet / fenêtre** | Capture d'un onglet, d'une fenêtre ou de l'écran, même hors du navigateur. |
| 🧹 **Capture propre** | Masque bandeaux cookies, fenêtres de newsletter, publicités et widgets de chat le temps de la capture. |
| ✏️ **Éditeur** | Flèche, rectangle, texte, surligneur, **flou** pour les données sensibles, recadrage — tout reste modifiable. |
| 📤 **Export** | PNG, JPG, PDF d'une seule page ou en **pages A4** prêtes à imprimer, copie dans le presse-papiers ; le dernier format est mémorisé. |
| 🔤 **OCR hors ligne** | « Copier le texte » lit le texte de la capture (français + anglais), sans connexion. |
| 🗂️ **Historique** | Par date ou par site, recherche, dossiers, sélection multiple, suppression avec « Annuler ». |

---

## 📥 Installation (5 minutes)

L'extension n'est pas (encore) sur le Chrome Web Store : on l'installe en « mode développeur ».
C'est officiel, gratuit et sans risque — Chrome le propose pour les extensions téléchargées hors boutique.

### 1. Télécharger

- **Méthode conseillée :** ouvrez la page [**Releases**](https://github.com/iamfkmpro2024/snappage/releases/latest)
  et téléchargez le fichier **`snappage-v1.0.1.zip`**.
- *Autre méthode :* en haut de cette page, bouton vert **Code** → **Download ZIP**.

### 2. Installer

1. Ouvrez un nouvel onglet et tapez l'adresse **`chrome://extensions`** (ou **`edge://extensions`** dans Edge).
2. Activez **Mode développeur** (interrupteur en haut à droite ; colonne de gauche dans Edge).
3. Décompressez le ZIP : clic droit → **Extraire tout…** Rangez le dossier obtenu dans un endroit stable
   (par exemple `Documents\Extensions\`) : **le navigateur l'utilise en permanence, ne le supprimez pas.**
4. Cliquez sur **Charger l'extension non empaquetée** (dans Edge : **Charger l'extension décompressée**)
   et choisissez ce dossier, celui qui contient directement `manifest.json`.

<p align="center"><img src="docs/screenshots/00-chrome-extensions.png" alt="Page chrome://extensions avec le mode développeur activé" width="820"></p>

### 3. Épingler l'icône

Cliquez sur l'icône puzzle 🧩 à droite de la barre d'adresse, puis sur l'épingle 📌 à côté de **SnapPage**.

> **Pages locales (`file://`)** : dans `chrome://extensions`, ouvrez **Détails** de SnapPage
> et activez **Autoriser l'accès aux URL de fichier**.

### Autres navigateurs

| Navigateur | Adresse à ouvrir | Remarque |
|---|---|---|
| **Microsoft Edge** | `edge://extensions` | « Mode développeur » est dans la colonne de gauche ; le bouton s'appelle « Charger l'extension décompressée ». |
| **Brave** | `brave://extensions` | Même procédure que Chrome. |
| **Opera** | `opera://extensions` | Même procédure que Chrome. |

> Version minimale : Chrome / Edge **114** ou plus récent.

---

## 📸 Les 5 modes de capture

Cliquez sur l'icône de SnapPage : le mode **Sélection** est en tête, les quatre autres en dessous.

<p align="center"><img src="docs/screenshots/01-popup.png" alt="La fenêtre de SnapPage" width="320"></p>

| Mode | Raccourci | Ce qui se passe |
|---|---|---|
| **Sélection** — dessiner un cadre | <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>S</kbd> | La page se fige, vous tracez un cadre : loupe au pixel, dimensions en direct, poignées, flèches du clavier. <kbd>Entrée</kbd> capture, <kbd>Échap</kbd> annule. |
| **Page complète** | <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>F</kbd> | Défilement automatique, capture par morceaux, assemblage en une seule image. Les en-têtes fixes ou collants ne sont pas répétés, les images différées sont attendues, les pages qui s'allongent sont suivies, les applications à défilement interne sont détectées. <kbd>Échap</kbd> (ou **Arrêter ici** dans la popup) garde ce qui est déjà capturé : pratique sur un fil sans fin. |
| **Page visible** | <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>V</kbd> | Exactement ce que l'écran affiche (sans la barre de défilement). |
| **Élément** | (popup) | Survolez un bloc : il est détouré ; clic = capture de ce bloc seul. <kbd>↑</kbd> parent, <kbd>↓</kbd> enfant. Un bloc plus haut que l'écran est assemblé. |
| **Onglet / fenêtre** | (popup) | Le sélecteur du navigateur s'ouvre : onglet, fenêtre ou écran entier. Seul mode possible sur les pages protégées (`chrome://`, Chrome Web Store…). |

| Sélection : loupe et dimensions en direct | Élément : le bloc survolé est détouré |
|:---:|:---:|
| <img src="docs/screenshots/02-selection.png" width="400" alt="Sélection d'une zone avec la loupe"> | <img src="docs/screenshots/03-element.png" width="400" alt="Mode élément"> |

Dans la popup :
- **Format d'export** : PNG, JPG ou PDF, utilisé par le bouton de téléchargement de l'éditeur ;
- **Capture propre** : masque les bandeaux cookies, fenêtres de consentement ou de newsletter, publicités
  et widgets de chat avant la capture, puis remet la page à l'identique ;
- **Dernières captures** : un clic rouvre la capture dans l'éditeur ; **Tout voir** ouvre l'historique.

> La **HD** suit la densité de votre écran : 2x sur un écran Retina ou à 200 %, 1,5x ou 1,25x ailleurs.

---

## ✏️ L'éditeur

Il s'ouvre après chaque capture : outils à gauche, image au centre, export à droite.

<p align="center"><img src="docs/screenshots/04-editeur.png" alt="L'éditeur de SnapPage avec des annotations" width="820"></p>

| Outil | Touche | Usage |
|---|---|---|
| Sélection | <kbd>V</kbd> | Déplacer, redimensionner, recolorer ou supprimer une annotation ; double-clic sur un texte pour le modifier |
| Flèche | <kbd>A</kbd> | Montrer un détail |
| Rectangle | <kbd>R</kbd> | Encadrer une zone |
| Texte | <kbd>T</kbd> | Écrire (option *Étiquette* pour un fond), <kbd>Ctrl</kbd>+<kbd>Entrée</kbd> pour valider |
| Surligneur | <kbd>H</kbd> | Mettre un passage en valeur |
| Flou | <kbd>B</kbd> | Masquer des données sensibles (e-mails, noms…) : le flou est **irréversible** dans l'image exportée |
| Recadrer | <kbd>C</kbd> | Garder une partie de la capture |

- Couleurs, épaisseur / taille / intensité dans la barre du haut ; annuler / rétablir <kbd>Ctrl</kbd>+<kbd>Z</kbd> / <kbd>Ctrl</kbd>+<kbd>Y</kbd>.
- Zoom : <kbd>Ctrl</kbd>+molette, <kbd>+</kbd> / <kbd>-</kbd>, <kbd>0</kbd> ajuster, <kbd>1</kbd> taille réelle ; maintenir <kbd>Espace</kbd> pour se déplacer.
- **Export** : **Télécharger** (PNG, JPG avec qualité réglable, ou PDF), **Copier l'image** dans le presse-papiers,
  **Copier le texte (OCR)**.
- **PDF** : une seule page à la taille de la capture, ou des **pages A4** pour imprimer ou envoyer. SnapPage change de page
  dans un espace vide, pas au milieu d'une ligne de texte, et inscrit en bas le site, la date et le numéro de page.

<p align="center"><img src="docs/screenshots/06-pdf-a4.png" alt="Panneau d'export : PDF en pages A4" width="272"></p>

- Vous pouvez aussi **coller** une image (<kbd>Ctrl</kbd>+<kbd>V</kbd>) ou la **glisser** dans l'éditeur pour l'annoter.

Les fichiers téléchargés arrivent dans **Téléchargements → `SnapPage`**.

---

## 🗂️ L'historique

Bouton **Historique** dans l'éditeur ou dans la popup.

<p align="center"><img src="docs/screenshots/05-historique.png" alt="L'historique des captures avec un dossier" width="820"></p>

- Regroupement **par date** ou **par site**, **recherche** (site, titre, adresse, date comme `21/12/2026`), filtre de période ;
- **Dossiers** : créez-en avec **Nouveau dossier**, rangez les captures par glisser-déposer ou clic droit ;
- **Sélectionner** pour agir sur plusieurs captures ; suppression en un clic avec **Annuler** ; **Tout effacer** ;
- les captures hors dossier sont limitées aux **300 plus récentes** (les plus anciennes partent d'abord) ;
  celles rangées dans un dossier sont toujours conservées.

---

## ⌨️ Raccourcis clavier

| Raccourci | Action |
|---|---|
| <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>S</kbd> | Sélection |
| <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>F</kbd> | Page complète |
| <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>V</kbd> | Page visible |
| <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>E</kbd> | Rouvrir la dernière capture dans l'éditeur |
| *(à choisir)* | Historique |

Chrome limite à quatre les raccourcis proposés par une extension : celui de l'**Historique** est à attribuer
dans **`chrome://extensions/shortcuts`** (le lien **Raccourcis** de la popup y mène). Tous les raccourcis y sont modifiables.

---

## 🔒 Confidentialité et permissions

- **Aucun serveur, aucun compte, aucune télémétrie, aucune requête réseau** : polices, icônes et OCR sont embarqués.
- Les captures restent dans le stockage de l'extension, sur votre appareil.

| Permission | Pourquoi |
|---|---|
| `activeTab` | Capturer l'onglet actif, seulement quand vous cliquez ou utilisez un raccourci |
| `scripting` | Injecter, à la demande, le script de capture ou de sélection dans cet onglet |
| `storage` | Préférences, index de l'historique, dossiers |
| `downloads` | Enregistrer les exports PNG, JPG ou PDF |
| `clipboardWrite` | Copier une capture dans le presse-papiers |
| `'wasm-unsafe-eval'` (CSP) | Exécuter le module WebAssembly de l'OCR local (aucun code distant) |

Détails : [PRIVACY.md](PRIVACY.md).

---

## ❓ Problèmes fréquents et limites

**« Cette page est protégée par le navigateur ».**
Les pages `chrome://`, le Chrome Web Store et certaines visionneuses internes ne peuvent pas être capturées directement :
SnapPage ouvre alors l'éditeur sur **Onglet / fenêtre**, qui fonctionne partout.

**Le raccourci ne fait rien.**
Un autre programme ou une autre extension utilise peut-être la même combinaison : changez-la dans `chrome://extensions/shortcuts`.

**Page complète : une barre n'apparaît qu'une fois, ou pas du tout.**
C'est voulu. Un en-tête fixe est montré en haut, une barre du bas en bas, une barre collante à sa place dans la page.
Ce qui ne surgit que pendant le défilement (bouton « haut de page », barre tardive) est laissé de côté.

**La page est très longue, ou n'a pas de fin.**
Appuyez sur <kbd>Échap</kbd>, ou cliquez sur **Arrêter ici** dans la popup : la partie déjà parcourue est gardée.
Sans cela, la capture s'arrête à 60 000 px de hauteur. Les pages extrêmement longues sont réduites pour tenir
dans les limites du navigateur. L'éditeur l'indique dans les deux cas.

**La capture page complète s'est arrêtée.**
Changer d'onglet pendant une page complète interrompt proprement la capture (la page est remise à l'identique) : relancez-la.

**L'OCR lit mal certains textes.**
Le texte clair sur un fond coloré très saturé est difficile à lire pour l'OCR ; recadrez sur la zone utile avant de copier.

**Chrome affiche « Désactivez les extensions en mode développeur ».**
C'est un simple rappel de Chrome pour les extensions installées hors boutique : cliquez sur la croix, l'extension continue de fonctionner.

Autre problème ? Ouvrez une [issue](https://github.com/iamfkmpro2024/snappage/issues).

---

## 🔄 Mettre à jour

1. Téléchargez la nouvelle version depuis [Releases](https://github.com/iamfkmpro2024/snappage/releases).
2. Décompressez-la et remplacez le contenu de votre dossier par les nouveaux fichiers.
3. Dans `chrome://extensions`, cliquez sur l'icône ↻ (*Actualiser* ; **Recharger** dans Edge) de la carte SnapPage.

Votre historique et vos réglages sont conservés (même dossier = même extension).

---

## 🛠️ Pour les développeurs

Extension **Manifest V3** en JavaScript pur (modules ES), sans étape de compilation.

```
manifest.json      déclaration de l'extension
background.js      service worker : modes de capture, assemblage de la page complète, raccourcis
content.js         dans la page : sélection, mode élément, défilement, « capture propre »
popup/             fenêtre de l'extension
editor/            éditeur (scène, outils, historique, export, OCR)
shared/            stockage (IndexedDB + chrome.storage), PDF, utilitaires
lib/ocr/           Tesseract.js + modèles français / anglais (OCR hors ligne)
fonts/, assets/    polices embarquées, icônes et logo
```

Pour tester une modification : `chrome://extensions` → ↻ sur la carte de l'extension, puis rechargez la page à capturer.
Contributions bienvenues : ouvrez une *issue* ou une *pull request*.

## 📄 Licence

[MIT](LICENSE) © 2026 FKMPro — composants tiers (polices, Tesseract.js, icônes) : voir [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

---

## 🇬🇧 English

**SnapPage** is a free, open-source Chrome / Edge extension (Manifest V3) for web page screenshots: region selection
with a pixel loupe, full page (automatic scrolling and stitching, HiDPI, sticky headers shown once, <kbd>Esc</kbd> to stop and keep what is done),
visible area, single element and tab / window / screen.
The built-in editor adds arrows, boxes, text, highlights, irreversible blur and crop, then exports to PNG, JPG, PDF
(single page or printable A4 pages) or the clipboard; offline OCR (French + English) copies the text of a capture. A searchable history with folders keeps your captures.
**Everything stays on your device**: no account, no server, no network request. The interface is in French.

**Install:** download `snappage-v1.0.1.zip` from [Releases](https://github.com/iamfkmpro2024/snappage/releases/latest),
unzip it, open `chrome://extensions`, enable **Developer mode**, click **Load unpacked** and select the folder that contains `manifest.json`.

**Shortcuts:** <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>S</kbd> selection, <kbd>F</kbd> full page, <kbd>V</kbd> visible area,
<kbd>E</kbd> last capture in the editor (customizable in `chrome://extensions/shortcuts`).
