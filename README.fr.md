<p align="center">
  <a href="README.ja.md">日本語</a> | <a href="README.zh.md">中文</a> | <a href="README.es.md">Español</a> | <a href="README.md">English</a> | <a href="README.hi.md">हिन्दी</a> | <a href="README.it.md">Italiano</a> | <a href="README.pt-BR.md">Português (BR)</a>
</p>

<p align="center">
  <img src="./assets/logo.png" alt="World Forge" width="400">
</p>

<p align="center">
  <img src="./site/public/screenshots/editor-canvas.jpg" alt="World Forge editor with the Chapel Threshold sample open and the Speed Panel showing actions for a zone" width="720">
</p>

<p align="center">
  <a href="https://github.com/mcp-tool-shop-org/world-forge/actions/workflows/ci.yml"><img src="https://github.com/mcp-tool-shop-org/world-forge/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="https://www.npmjs.com/package/@world-forge/schema"><img src="https://img.shields.io/npm/v/@world-forge/schema?label=npm" alt="npm"></a>
  <a href="https://scorecard.dev/viewer/?uri=github.com/mcp-tool-shop-org/world-forge"><img src="https://api.scorecard.dev/projects/github.com/mcp-tool-shop-org/world-forge/badge" alt="OpenSSF Scorecard"></a>
  <a href="https://www.bestpractices.dev/projects/17687"><img src="https://www.bestpractices.dev/projects/17687/badge" alt="OpenSSF Best Practices"></a>
  <a href="https://m8ven.ai/mcp/mcp-tool-shop-org/world-forge?s=readme"><img src="https://m8ven.ai/badge/mcp/mcp-tool-shop-org/world-forge" alt="M8ven Score"></a>
  <a href="https://opensource.org/licenses/MIT"><img src="https://img.shields.io/badge/License-MIT-yellow.svg" alt="MIT License"></a>
  <a href="https://mcp-tool-shop-org.github.io/world-forge/"><img src="https://img.shields.io/badge/Landing_Page-live-blue" alt="Landing Page"></a>
  <a href="https://mcp-tool-shop-org.github.io/world-forge/app/"><img src="https://img.shields.io/badge/Launch_Studio-in_Browser-34d399" alt="Launch Studio in Browser"></a>
</p>

<p align="center">2D / 2.5D world authoring studio with peer export lanes for <a href="https://github.com/mcp-tool-shop-org/ai-rpg-engine">AI RPG Engine</a>, <a href="https://www.unrealengine.com/">Unreal Engine 5</a>, and <a href="https://godotengine.org/">Godot 4</a>.<br>One editor, many modes — paint zones, place entities, define districts, export a complete content pack for your engine of choice.</p>

<!-- version:start -->
<p align="center"><strong>v5.4.0</strong> — 4330 tests, 7 shipping packages, 7 authoring modes, a pure in-memory MCP stdio server (<code>@world-forge/mcp</code>), tiles + interiors + town authoring + world modeling (vertical strata, typed hazards, party-gated zones), three export targets (AI RPG Engine, Unreal Engine 5, Godot 4), a measured Forge→Engine content contract, and an authored drawing contract for 2.5D clients</p>
<!-- version:end -->

## Architecture

```
packages/
  schema/          @world-forge/schema         — spatial types, validation, 2.5D fields
  export-ai-rpg/   @world-forge/export-ai-rpg  — AI RPG Engine export pipeline + CLI
  export-unreal/   @world-forge/export-unreal  — Unreal Engine 5 export pipeline + CLI (2.5D aware)
  export-godot/    @world-forge/export-godot   — Godot 4 export pipeline + .tscn scene generation
  mcp/             @world-forge/mcp            — pure in-memory MCP stdio server (7 stateless + 6 opt-in --workspace tools)
  renderer-2d/     @world-forge/renderer-2d    — PixiJS 2D canvas renderer
  editor/          @world-forge/editor         — React web authoring app
```

## Démarrage rapide

### Studio sans installation

- **Dans le navigateur (GitHub pages) :** [**Lancer le studio dans le navigateur**](https://mcp-tool-shop-org.github.io/world-forge/app/) — s’exécute à 100 % côté client avec *The Chapel Threshold* et des kits de démarrage prêts en un seul clic.
- **CLI local (`npx`) :**

```bash
npx @world-forge/editor
# or customize host/port:
npx @world-forge/editor --port 4173 --no-open
```

### Développement monorepo

```bash
npm install
npm run build
npm run dev --workspace=packages/editor
```

Ouvrez `http://localhost:5173` pour lancer le serveur de développement Vite local.

### Flux de travail de l’éditeur

1. **Choisissez un mode** (donjon, quartier, monde, océan, espace, intérieur ou nature) pour définir les paramètres par défaut de la grille et le vocabulaire des connexions.
2. **Commencez à partir d’un kit** : choisissez un kit de démarrage ou un modèle de genre dans le gestionnaire de modèles, ou commencez avec une feuille blanche.
3. **Définissez des zones** : faites glisser le curseur sur la zone de travail pour créer des zones, connectez-les et attribuez-leur des quartiers.
4. **Placez des entités** : déposez des PNJ, des ennemis, des marchands, des rencontres et des objets dans les zones.
5. **Vérifiez** : ouvrez l’onglet Vérification pour consulter l’état de santé, l’aperçu du contenu et exporter un résumé (Markdown/JSON).
6. **Exportez** : ouvrez la fenêtre d’exportation pour vérifier la préparation de chaque cible (la case indique l’état le plus critique parmi les trois cibles : rouge si bloqué, orange avec les avertissements répertoriés, y compris les traductions et omissions de types de rencontre, ainsi que les entités manquantes, l’absence de connexions dans les projets multi-zones, l’absence de modèle de joueur ou l’absence de paramètres d’élévation ou de parallaxe UE5, et vert si prêt, sans rien à signaler), configurez les options de cible, puis téléchargez AI RPG Engine, UE5 ou les packs Godot 4. Les reçus post-exportation sont regroupés par taille, nombre et détails de fidélité. Également : les ensembles de projets (.wfproject.json) et les résumés de vérification.

### Exportation CLI

```bash
# AI RPG Engine (accepts WorldProject .json or .wfproject.json bundles)
npx world-forge-export project.json --out ./my-pack
npx world-forge-export project.json --out ./my-pack --conformance
npx world-forge-export project.json --out ./my-pack --semantic-policy strict
npx world-forge-export project.json --out ./my-pack --watch
npx world-forge-export project.json --validate-only
npx world-forge-export --import ./my-pack --out ./round-trip

# Unreal Engine 5 (accepts WorldProject .json or .wfproject.json bundles)
npx world-forge-export-unreal project.json --out ./UnrealPack --sign
npx world-forge-export-unreal project.json --out ./UnrealPack --watch
npx world-forge-export-unreal --summary ./UnrealPack

# Godot 4 — writes a loadable project root (project.godot + world.tscn)
npx world-forge-export-godot project.json --out ./GodotPack
npx world-forge-export-godot project.json --out ./GodotPack --watch
npx world-forge-export-godot project.json --validate-only
```

### Serveur MCP (`@world-forge/mcp`)

Exécutez World Forge en tant que serveur stdio [Model Context Protocol (MCP)](https://modelcontextprotocol.io/) purement en mémoire (aucune écriture sur disque, aucune exécution de script shell, aucun accès réseau) :

```bash
npx @world-forge/mcp
npx @world-forge/mcp --workspace
npx @world-forge/mcp --version
npx @world-forge/mcp --help

# Optional: emit a @mcptoolshop/tool-compass (v2.6+) progressive gateway config or client snippet to stdout
npx @world-forge/mcp compass > compass_config.json
npx @world-forge/mcp compass --workspace > compass_config.json
npx @world-forge/mcp compass --embedder npu > compass_config.json
npx @world-forge/mcp compass --client antigravity --config-path ./compass_config.json
```

Ou exécutez-le à partir d’un clone d’espace de travail avec `npm run mcp`.

## Packages

### @world-forge/schema

Types TypeScript et validation principaux pour la création de mondes.

- **Types spatiaux** — `WorldMap`, `Zone`, `ZoneConnection`, `District`, `Landmark`, `SpawnPoint`, `EncounterAnchor`, `FactionPresence`, `PressureHotspot`
- **Types de contenu** — `EntityPlacement`, `ItemPlacement`, `DialogueDefinition`, `PlayerTemplate`, `BuildCatalogDefinition`, `ProgressionTreeDefinition`
- **Couches visuelles** — `AssetEntry`, `AssetPack`, `Tileset`, `TileLayer`, `PropDefinition`, `PropPlacement`, `AmbientLayer`
- **Ville + structures** — `MarketNode`, `CraftingStation`, `Building`, `Hub`, `Stronghold`
- **Modélisation du monde** — `Stratum` + `StratumLink` (couches verticales), `HazardDefinition` (union d’effets typés), `ZoneEntryGate` + opérandes d’état de partie `SpawnCondition` (`party-level`, `party-size`, `item`, `flag`, `member`, `class`)
- **Système de mode** — `AuthoringMode` (7 modes), profils de grille/connexion/validation spécifiques au mode
- **Présentation** — `WorldPresentation` facultatif sur `WorldProject` : vue dimétrique, empreinte de tuile, cellules d’ancrage de zone, plans de sol et une ligne d’occupation par acteur. `presentationAdvisories()` exécute huit règles de conseil, dont celle qui compte : une personne dessinée dans une pièce est placée à l’extérieur de cette pièce dans la simulation.
- **Validation** — `validateProject()` (89 vérifications structurelles avec recherches O(n) basées sur une carte, `warningCount`), `advisoryValidation()` (suggestions spécifiques au mode, exhaustivité des métadonnées, nommage des ressources). Le JSON v4.0 qui omet les tableaux requis ultérieurement est accepté après `normalizeProjectShape()` / `stampProjectSchemaVersion()`.
- **Unions fermées sur le tronc** — `VALID_CONNECTION_KINDS`, `VALID_ASSET_KINDS`, `VALID_ENTITY_ROLES`, `VALID_ITEM_SLOTS` et le reste des ensembles `VALID_*` sont exportés à partir de `@world-forge/schema`.
- **Enveloppes de câbles, révisions, correctifs et tranches** — codecs `.wfproject.json` (`ProjectBundle`) et `.wfkit.json` (`KitBundleCore`) sans dépendances, `classifyWorldForgeEnvelope()` / `unwrapWorldProjectEnvelope()` / `hasWorldProjectEvidence()`, SHA-256 `computeWorldRevision()` et `diffWorldProjects()` synchrones et sécurisés pour le navigateur, `applyWorldOperations()` transactionnel (avec concurrence optimiste facultative `expectedRevision`) et `getWorldSlice()`.
- **Utilitaires** — `assembleSceneData()` (liaisons visuelles avec détection d’actifs manquants), `scanDependencies()` (analyse du graphe de référence), `buildReviewSnapshot()` (classification de la santé)

### @world-forge/export-unreal

Convertit un `WorldProject` en un pack de contenu Unreal Engine 5 optimisé pour les jeux 2,5D.

- **Sortie** — `pack.json`, fichier JSON des données primaires par zone et par district, manifeste groupé des points d’apparition des acteurs, indications sur le chargement progressif par connexion, indications sur les cellules de la partition du monde, et un rapport structuré sur la fidélité.
- **Champs 2,5D** — `Zone.elevation`, `elevationRange`, `parallaxLayers`, `skylineRef` sont conservés et convertis en coordonnées UE cm / Z-up.
- **Transformation des coordonnées** — fonctions pures (`pixelsToUnrealCm`, `elevationToZ`, `worldForgeToUnrealAxis`, `gridToUnrealAxis`). L’échelle par défaut du monde est de 1 tuile = 100 cm.
- **Import et migrations en aller-retour** — `importFromUnreal` reconstruit un WorldProject à partir d’un pack Unreal, en s’appuyant sur `migrateUnrealPack` (`UNREAL_PACK_FORMAT_VERSION` `1.4.0`, migration de `1.0.0` à `1.4.0`) et un HISM optionnel pour les éléments/tuiles `InstancingHints` ; les données relatives uniquement au gameplay (dialogues, progression, constructions) sont marquées comme étant supprimées dans le rapport de fidélité.
- **CLI** — `world-forge-export-unreal` avec `--out`, `--watch`, `--sign`, `--verify`, `--summary`, `--diff`, `--tile-size-cm`, `--validate-only`, `--strict`, `--verbose`.

### @world-forge/export-godot

Convertit un `WorldProject` en un pack de contenu Godot 4 avec du texte de scène `.tscn`.

- **Sortie** — un répertoire racine du projet Godot 4 : `project.godot`, `world.tscn` (ExtResource `.tres`), textures copiées sous `assets/`, `scripts/player.gd`, plus `pack.json` et `fidelity.json`
- **CLI** — `world-forge-export-godot` avec `--out`, `--watch`, `--validate-only`, `--strict`, `--include-world-tscn` / `--no-world-tscn`
- **Scène jouable** — `buildWorldScene()` émet une scène `.tscn` navigable : collision `StaticBody2D` par zone + `NavigationRegion2D`, un `Camera2D` encadré, un acteur joueur `CharacterBody2D` et tri en Y / profondeur `z_index`
- **Tuiles + intérieurs** — `TileMapLayer` + `TileSet` (`tile_map_data` cuits pour les jeux de tuiles d’image), collision des murs par cellule `StaticBody2D` et placements des accessoires `Node2D`
- **Ville** — marchés + stations d’artisanat et bâtiments (empreintes `StaticBody2D`) / centres / bastions en tant que marqueurs de position `Node2D`, tous transportant leurs données sous forme de métadonnées
- **Modélisation du monde** — strates verticales (bandes par zone `z_index` + connecteurs `StratumLink`), dangers typés en tant que régions `Area2D` et métadonnées de porte d’entrée de zone
- **Rapport de fidélité** — suivi structuré des données sans perte, approximées et supprimées, vérifié par rapport au moteur Godot 4 réel (fumée sans tête, 36 assertions)
- **Conseils de présentation** — un bloc `presentation` créé est conservé tel quel et ses conseils sont associés à `warnings[]`, de sorte qu’un désaccord entre le dessin et la simulation est une découverte d’exportation plutôt qu’une surprise à l’écran.
- **Version du format** — `GODOT_PACK_FORMAT_VERSION` 1.1.0 (`files`, `zoneGates`, `migrateGodotPack`)

### @world-forge/export-ai-rpg

Convertit un `WorldProject` au format `ContentPack` d’ai-rpg-engine.

- **Exportation** — zones, districts, entités, objets, dialogues, modèle de joueur, catalogue de constructions, arbres de progression, rencontres (traduction des types de rencontre de World Forge aux quatre types du moteur), factions, points chauds, manifeste et métadonnées du pack
- **Importation** — 8 convertisseurs inverses reconstruisent un WorldProject à partir du JSON exporté ; `--import` / `--from-pack` CLI écrit `world-project.json` (ou stdout)
- **Rapport de fidélité et politique sémantique** — suivi structuré de ce qui a été sans perte, approximé ou supprimé pendant la conversion (`--out` écrit `fidelity.json` à côté du pack, et `--profile debug` écrit `debug.json` sans polluer `ContentPack`), plus une politique sémantique à 4 niveaux (`SemanticMappingPolicy`, `legacy` par défaut et préréglage `strict` qui échoue en toute sécurité sur 7 ID de mappage sémantique) et nœud `@world-forge/export-ai-rpg/conformance` (`checkContentPackConformance`, `--conformance`)
- **Détection du format** — détecte automatiquement les formats WorldProject, ExportResult, ContentPack et ProjectBundle
- **CLI** — `world-forge-export` avec `--out`, `--watch`, `--import`, `--from-pack`, `--validate-only`, `--dry-run`, `--semantic-policy`, `--allow-approximation`, `--drop-approximation`, `--conformance`, `--strict` et `--verbose`

### @world-forge/mcp

Serveur stdio MCP purement en mémoire (`world-forge-mcp` / `npx @world-forge/mcp`) déclarant Zod v4 `outputSchema` + typé `structuredContent` pour chaque outil. Il est livré avec 7 outils en lecture seule et sans état par défaut (`readOnlyHint: true`, `destructiveHint: false`, `idempotentHint: true`, `openWorldHint: false`) :

- **`create_starter_world`** — crée un schéma valide et prêt pour trois exportations `WorldProject` JSON (avec SHA-256 `revision`) pour n’importe quel mode d’édition (`dungeon`, `overworld`/`world`, `space`, `wilderness`, `ocean`, `district`, `interior`)
- **`validate_world`** — valide un `WorldProject` (ou `ProjectBundle`) JSON via `@world-forge/schema` (`validateProject`) avec des erreurs structurées, des avertissements d’aide/de présentation et un résumé de l’état
- **`inspect_world`** — résume `schemaVersion`, `revision`, l’édition `mode`, les décomptes et les identifiants dans les zones/districts/connexions/entités/rencontres/dialogues/régions, et la préparation à l’exportation par cible
- **`list_export_targets`** — affiche les cibles prises en charge (`ai-rpg`, `godot`, `unreal`), les versions des packages/formats, les capacités et les formes des artefacts
- **`export_world`** — compile un `WorldProject` JSON purement en mémoire pour `ai-rpg`, `godot` ou `unreal`, en prenant en charge `responseMode` (`full | files | pack | summary`) et les RPG basés sur l’IA `semanticPolicy`
- **`migrate_unreal_pack`** — migre un `UnrealContentPack` JSON en mémoire vers `1.4.0` via `migrateUnrealPack`
- **`diff_unreal_packs`** — compare deux objets `UnrealContentPack` JSON en mémoire via `diffPacks`

Passez `--workspace` (`createWorldForgeMcpServer({ workspace: true })`) pour activer 6 outils de session en mémoire limités (`open_world`, `get_world_slice`, `apply_world_operations`, `diff_workspace`, `export_workspace`, `close_workspace` ; jusqu’à 16 espaces de travail LRU, toujours zéro E/S disque/sous-processus/réseau).

### @world-forge/renderer-2d

Rendu 2D basé sur PixiJS : zone de visualisation avec panoramique/zoom, superposition de zones avec coloration des districts, flèches de connexion, icônes d’entités par rôle, calques de tuiles et une mini-carte.

Conçu intentionnellement comme un visualiseur 2D minimal et léger, pouvant être intégré PixiJS v8, pour les utilisateurs externes qui souhaitent intégrer des données World Forge dans leur propre PixiJS application (la parallaxe 2,5D, le rendu du paysage et les flux de travail de création restent dans `@world-forge/editor` et sont gérés par les exportateurs du moteur). **L’éditeur ne l’utilise pas** ; la zone de travail de l’éditeur est une implémentation directe Canvas2D, de sorte que les fonctionnalités de la mini-carte et de la fenêtre d’affichage mentionnées ci-dessous pour l’éditeur sont propres à celui-ci et non à ce paquet.

### @world-forge/editor

Application web React 19 + Vite avec gestion de l’état Zustand, annulation/rétablissement avec étiquettes d’action, sauvegarde automatique (limite de 30 secondes, historique de 3 versions, récupération en cas de plantage), protections d’état « sale » sur tous les chemins de chargement du projet, basculement entre les thèmes clair et sombre, pièges de focus modal et commutation des outils pilotée par le clavier.

#### Onglets de l’espace de travail

| Onglet | Objectif |
|-----|---------|
| Carte | Édition des zones/entités/districts sur la zone de dessin 2D |
| Joueur | Modèle de joueur avec statistiques, inventaire, équipement, point d’apparition |
| Constructions | Archétypes, antécédents, traits, disciplines, combinaisons |
| Arbres | Nœuds de progression avec exigences et effets |
| Dialogue | Édition des nœuds, liaison des choix, modèles de départ, détection des références rompues |
| Objets | Arbre hiérarchique : districts → zones → entités/points de repère/points d’apparition |
| Préréglages | Navigateur de préréglages de région, de rencontre et de disposition de zone avec fusion/remplacement |
| Ressources | Bibliothèque de ressources avec recherche filtrée par type, liaison par glisser-déposer vers la zone, détection des ressources orphelines, packs de ressources |
| Problèmes | Validation groupée en direct avec navigation par clic pour cibler |
| Dépendances | Analyseur de dépendances avec boutons de réparation en ligne |
| Examen | Tableau de bord de l’état, aperçu du contenu, exportation du résumé |
| Guide | Liste de contrôle de premier démarrage avec référence des raccourcis (affichée jusqu’à ce qu’elle soit ignorée) |
| Importation | Rapport de fidélité pour la dernière importation (affiché après une importation) |
| Diff | Diff sémantique par rapport au cliché importé (affiché après une importation) |

#### Zone de dessin et édition

- **Outils** — 10 outils : sélection, peinture de zone, connexion, placement d’entité, point de repère, point d’apparition, peinture de tuiles, placement d’accessoires, placement de rencontre, placement d’objet
- **Multi-sélection** — clic avec touche Maj, sélection par boîte, Ctrl+A ; déplacement par glisser-déposer avec annulation atomique
- **Alignement** — alignement à 6 voies (gauche/droite/haut/bas/centre-horizontal/centre-vertical) et distribution horizontale/verticale
- **Encliquetage** — encliquetage pendant le glissement sur les bords/centres des objets voisins avec lignes de guidage visuelles
- **Redimensionnement** — 8 poignées par zone avec encliquetage des bords, limitation de la taille minimale, aperçu en direct
- **Duplication** — Ctrl+D avec ID, connexions et affectations de district remappés
- **Copier/Coller** — Ctrl+C / Ctrl+V avec remappage des ID et décalage configurable
- **Clic cyclique** — clics répétés à la même position pour parcourir les objets qui se chevauchent
- **Menu contextuel** — clic droit pour 7 actions sensibles au contexte (Modifier les propriétés ouvre l’onglet Carte et développe la barre latérale droite pour l’objet sélectionné, y compris les entités, plus supprimer, dupliquer, etc.)
- **Aperçu de la connexion** — ligne cyan en pointillés pendant le placement de l’outil de connexion
- **Mini-carte** — aperçu 200×150 (en bas à droite), cliquez sur un rectangle de zone pour sélectionner (ou `Shift+Click` pour activer/désactiver la multi-sélection) et centrer la caméra, ou cliquez sur un espace vide pour effectuer un saut
- **Suppression de la zone de visualisation** — ne rend que les objets dans les limites visibles (marge de 64 pixels)
- **Statistiques de performance** — bascule de la superposition du nombre d’images par seconde/d’objets/temps de rendu
- **Visibilité par objet** — masquer/afficher les objets individuels (conservé dans localStorage)
- **Calques** — bascules de visibilité (grille, connexions, entités, points de repère, points d’apparition, arrière-plans, tuiles, accessoires, structures de ville, ambiance, élévation ; les objets interagissent avec le calque des objets), plus bascules pour la mini-carte, l’encliquetage aux objets, les statistiques de performance et les diagnostics du moteur de rendu

#### Navigation et raccourcis

- **Zone d’affichage** — panoramique/zoom de la caméra, zoom avec la molette de la souris (curseur ancré), panoramique par glissement avec la barre d’espace/le bouton du milieu de la souris/clic droit, ajustement au contenu lors de l’ouverture d’un projet avec des zones (et à la demande à partir du panneau « Ajuster au contenu »), double-clic pour centrer
- **Recherche** — Ctrl+K ouvre une superposition pour trouver n’importe quel objet par nom/ID avec une correspondance approximative, navigation au clavier et historique des recherches récentes (localStorage)
- **Panneau de vitesse** — appuyez sur `Q` (configurable dans les options) avec le pointeur sur la zone de travail (ou avec la zone de travail sélectionnée, ancrée à la sélection ou au centre) ou double-cliquez avec le bouton droit pour développer le menu compact instantané en un panneau de commandes flottant, avec des indicateurs de portée superposés lorsque deux objets ou plus sont visibles sous le pointeur (`Tab`/`Shift+Tab` lors d’une recherche vide, `ArrowLeft`/`ArrowRight`, ou en cliquant, avec `Canvas` en dernier, un contour de mise en surbrillance de la zone de travail non modifiant qui disparaît à la fermeture/`Esc`, et des annonces conviviales pour les régions actives), une disposition fixe à quatre bandes lors de l’ouverture (une ligne facultative « Correction rapide » par objet affichée visuellement au-dessus de la bande 1 lorsque des problèmes existent sur la cible — la mise en surbrillance commence toujours sur la case 1 de la bande 1, de sorte que `Enter` lors de l’ouverture exécute la case 1, l’ordre `ArrowDown` reste inchangé et `Alt+1`–`Alt+5` ne se déplace jamais ; accédez à « Correction rapide » via `ArrowUp` à partir de la case 1 ou en cliquant — au-dessus d’un ensemble de contexte fixe par type de clic, des épingles et des macros réorganisables, des fréquences récentes basculables et des groupes de catalogue fixes), une recherche à plusieurs niveaux avec des synonymes RPG, des initiales, une tolérance aux fautes de frappe, une mise en surbrillance des caractères, des actions expliquées `"Unavailable here"`, des badges de raccourci ou d’emplacement de l’éditeur en direct, des sélecteurs à plusieurs étapes intégrés (`Quick Fix` réparations et navigation « Afficher dans les problèmes/dépendances/revues » mises en cache par état du projet, `Assign District` avec texte de filtre intégré `+ Create District`, `Apply Preset` avec `Merge`/`Overwrite` et `Place Encounter Here` avec des badges de compatibilité d’exportation RPG IA en direct ; `Backspace` sur un filtre ou des étapes d’entrée vides, retour en arrière), édition de valeurs scalaires intégrées activée par `Tab` pour `Set Elevation`, sélection spatiale déléguée à la zone de travail (`Connect From Here`, connexions typées avec `Tab` pour faire défiler les types et `Shift+Click` pour enchaîner les cibles, `Merge Zones` pour une seule zone avec `Shift+Click` pour une sélection multiple et une recherche du nom de la zone hors écran, et `Esc` pour annuler tout en préservant la sélection précédente), annulation atomique à une seule entrée avec des étiquettes descriptives, « Créer une macro à partir des actions récentes… » à partir d’un maximum de 8 étapes rejouables en session avec une exécution de macro atomique à une seule annulation et des invites de remplacement de référence manquante intégrées, et « Répéter la dernière action ici »
- **Raccourcis** — 31 raccourcis clavier, notamment le changement d’outil (V/Z/C/E/L/S/T/O/N/I), `[`/`]` pour faire défiler les zones de la zone de travail, Entrée (ouvrir les propriétés dans l’onglet « Carte » et développer la barre latérale droite), P (appliquer un préréglage), Maj+P (enregistrer un préréglage), Ctrl+C/V (copier/coller), flèches pour ajuster (Maj = 5×)
- **Accessibilité** — pièges de focus modal avec Échap pour fermer, étiquettes ARIA sur tous les boutons avec uniquement des icônes, arbre d’objets navigable au clavier, indicateur d’état modifié annoncé par un lecteur d’écran, prise en charge de `prefers-reduced-motion` et création sans pointeur de `+ New Zone`/`+ New Spawn` avec des entrées de géométrie numérique `X`/`Y`/`W`/`H`. Les opérations de glissement de la zone de travail à main levée (sélection par boîte, redimensionnement de la poignée, ligne de connexion, panoramique) restent basées sur le pointeur

#### Importation et exportation

- **ContentPack** — exportation prenant en compte la cible vers AI RPG Engine, Unreal Engine 5 ou Godot 4 avec des badges d’état par cible, des options configurables (taille des tuiles, préfixes de scène, filtrage des ensembles) et des reçus après le téléchargement
- **Ensembles de projet** — fichiers `.wfproject.json` portables avec des métadonnées de provenance et des informations sur les dépendances
- **Ensembles de kits** — `.wfkit.json` exportation/importation avec validation, gestion des collisions et suivi de la provenance
- **Importation** — détecte automatiquement 4 formats avec un rapport de fidélité structuré
- **Diff** — suivi des modifications sémantiques depuis l’importation
- **Aperçu de la scène** — composition HTML/CSS intégrée de tous les liens visuels de la zone avec des miniatures d’images en direct et des notifications de réparation des éléments manquants ou corrompus

## Modes d’édition

World Forge sépare le **genre** (fantaisie, cyberpunk, pirate) du **mode** (donjon, océan, espace). Le genre est une question de style, le mode est une question d’échelle. Le mode régit les valeurs par défaut de la grille, le vocabulaire des connexions, les suggestions de validation, la formulation des guides et le filtrage des préréglages.

| Mode | Grille | Tuile | Connexions clés |
|------|------|------|-----------------|
| Donjon | 30×25 | 32 | porte, escalier, passage, secret, danger |
| District/Ville | 50×40 | 32 | route, porte, passage, portail |
| Région/Monde | 80×60 | 48 | route, portail, passage |
| Océan/Mer | 60×50 | 48 | canal, route, portail, danger |
| Espace | 100×80 | 64 | amarrage, saut, passage, portail |
| Intérieur | 20×15 | 24 | porte, escalier, passage, secret |
| Nature sauvage | 60×50 | 48 | sentier, route, passage, danger |

Le mode est défini lors de la création d’un projet et stocké sous forme de `mode?: AuthoringMode` dans `WorldProject`. Chaque mode fournit des **valeurs par défaut intelligentes** : les types de connexion, les rôles des entités, les noms des zones et les suggestions du panneau de vitesse s’adaptent automatiquement.

## Surface d’édition

### Structure du monde

- Zones dotées d’une disposition spatiale, de voisins, d’issues, de lumière, de bruit, de dangers et d’éléments interactifs.
- 12 types de connexion (passage, porte, escalier, route, portail, secret, danger, canal, itinéraire, zone d’amarrage, téléportation, sentier) avec des styles visuels distincts, un routage ancré aux bords, des flèches directionnelles et un style en pointillés conditionnel.
- Districts dotés d’un contrôle de faction, de profils économiques, de curseurs de métriques, d’étiquettes et d’étiquettes de nom de district au niveau des centroïdes des zones.
- Points de repère (points d’intérêt nommés à l’intérieur des zones).
- Points d’apparition, points d’ancrage des rencontres (coloration basée sur le type), présence de factions et points chauds de pression.
- **Strates verticales** — couches discrètes (surface/souterrain/ciel, ou étages d’un bâtiment) avec un ordre défini, une plage Z, une visibilité inter-couches et des connecteurs (escaliers/échelles/ascenseurs) ; les zones sont assignées à une strate.
- **Dangers environnementaux typés** — une bibliothèque de dangers partagée (effets de dégâts/statut/mort instantanée/incendie, temporisation du déclenchement, coût de déplacement sur le terrain, possibilité de passage, blocage de la vision, conditions météorologiques) référencée par zone.
- **Portes d’entrée de zone pour les groupes** — entrée de porte basée sur l’état du groupe (niveau/taille/objets/indicateurs/membres/classes) en tant que porte stricte ou indicative, avec une raison d’affichage du verrouillage définie.
- **Occupation visuelle** — pour les clients 2,5D : une vue dimétrique avec une empreinte de tuile et une portée, une cellule d’ancrage et une plaque de sol facultative par zone, et une ligne d’occupation (ensemble de personnages, zone, cellule, orientation) par acteur, y compris le joueur.

### Contenu

- Placements d’entités avec des statistiques, des ressources, des profils d’IA et des métadonnées personnalisées.
- Placements d’objets avec emplacement, rareté, modificateurs de statistiques et compétences accordées.
- Arbres de dialogue avec des conversations ramifiées, des conditions et des effets.
- Points d’ancrage des rencontres sur la toile — marqueurs en losange rouge avec des types de boss/embuscade/patrouille.

### Ville et intérieurs

- Peinture de tuiles — ensembles de tuiles basés sur des images (découpe par ligne/colonne) avec une couleur de secours rectangulaire, un pinceau de glissement, des calques et une « solidité » de marche par tuile pour la collision avec les murs.
- Placement d’accessoires pour les intérieurs (palette + rendu sur la toile), avec un outil de placement.
- Économie de la ville — nœuds de marché (catégories d’approvisionnement, modificateur de prix, contrebande) et stations d’artisanat (type de station, recettes), modifiés par zone.
- Structures de la ville — bâtiments (empreintes accessibles avec un lien vers une zone intérieure), centres (nœuds de service et de connectivité) et forteresses (sièges de faction fortifiés).

### Systèmes de personnages

- Modèle de joueur (statistiques de départ, inventaire, équipement, point d’apparition).
- Catalogue de construction (archétypes, antécédents, traits, disciplines, titres croisés, relations).
- Arbres de progression (nœuds de compétences/capacités avec exigences et effets).

### Ressources

- Manifeste d’actifs (portraits, sprites, arrière-plans, icônes, ensembles de tuiles) avec des liaisons spécifiques au type.
- Packs d’actifs (groupements nommés et versionnés avec des métadonnées de compatibilité, un thème et une licence).
- Aperçu de la scène (composition en ligne de toutes les liaisons visuelles de la zone avec détection des actifs manquants).

### Flux de travail

- Préréglages de région (9 intégrés, filtrés par mode) et préréglages de rencontre (10 intégrés) avec application de fusion/remplacement et création/lecture/mise à jour/suppression de préréglages personnalisés.
- Kits de démarrage (7 intégrés, spécifiques au mode) avec exportation/importation de kit (`.wfkit.json`), épingle facultative du panneau de vitesse et préréglages de macro (`speedPanelPresets`) fusionnés sans écraser les préréglages utilisateur existants, gestion des collisions et suivi de la provenance.
- Fusion de zones à partir du panneau de vitesse (y compris la sélection interactive de la zone sur la toile lorsque moins de 2 zones sont sélectionnées).
- Modèles de disposition (`Presets → Layouts`), modèles de démarrage de dialogue (`Dialogue → From Template…`), placement d’entités par lots (`Entity Properties → Batch Place…` selon des motifs de grille/aléatoire/cercle) et liaison d’arrière-plan par glisser-déposer (`Assets → Canvas`).
- Sauvegarde automatique renforcée avec un délai de 30 secondes, une restauration de l’historique de 3 emplacements, une détection des collisions entre les onglets et un téléchargement du fichier JSON brut.
- Recherche Ctrl+K dans tous les types d’objets avec une correspondance approximative et un historique récent.
- Palette de commandes du panneau de vitesse avec des puces de portée de cible superposée (`Tab`/`Shift+Tab` lors d’une recherche vide, surlignement non modifiant de la toile et annonces polies dans la région en direct), des jeux de contexte fixes (et une ligne de **correction rapide** contextuelle lorsque des problèmes existent sur l’objet ciblé), des favoris réorganisables copiés, des récents à fréquence de décroissance exponentielle basculables, des groupes de catalogue fixes, une recherche RPG à plusieurs niveaux de synonymes/fautes de frappe, des badges de liaison de touches en direct, des macros paramétrées et des actions récentes (`Create Macro from Recent Actions…` avec une seule annulation atomique et des invites de remplacement d’ID manquants), des groupes personnalisés, des suggestions de mode, des entrées en ligne à plusieurs étapes et des entrées à pilule (`Tab`), une sélection spatiale de la toile avec un filtre de zone hors écran et une rotation des types de connexion (`Tab`), des conseils d’exportation RPG d’IA, une annulation atomique descriptive et une fonction **Répéter la dernière action ici** (`wf.speedPanel.v2`).
- 29 raccourcis clavier centralisés (dont 10 touches de commutation d’outils).
- Éditeur de métadonnées de projet (auteur, licence, catégorie, balises).
- Statistiques d’examen (distribution des rôles, types de connexion, types de rencontres, zones par district).
- Exportation vers JSON (ContentPack), paquets de projet et résumés d’examen.
- Importation à partir de 4 formats avec un rapport de fidélité structuré, des suggestions de réparation et un suivi des différences sémantiques.

Voir [`dogfood/WALKTHROUGH.md`](dogfood/WALKTHROUGH.md) pour le protocole d’échange d’exportation Chapel Threshold qui prouve la surface actuelle.

## Répertoire Dogfood

Le répertoire `dogfood/` contient un ensemble de tests d’intégration qui mettent à l’épreuve l’ensemble du pipeline d’édition à l’exportation en dehors des tests unitaires. L’exemple Chapel Threshold (`chapel-threshold.ts`) crée un petit projet de monde complet, l’exécute via l’exportation et écrit la sortie dans `dogfood/output/`. Cela prouve que les types de schéma, la validation et le pipeline d’exportation fonctionnent de bout en bout avec des données réelles, et pas seulement avec des simulations isolées.

## Compatibilité du moteur

Les exportations ciblent trois moteurs :

- **[ai-rpg-engine](https://github.com/mcp-tool-shop-org/ai-rpg-engine)** — Format ContentPack : l’environnement d’exécution de simulation déterministe qui charge un paquet exporté et exécute le monde.
- **Unreal Engine 5** — Pack de contenu compatible 2,5D avec des actifs de données principaux, des manifestes d’apparition d’acteurs et des indications de partitionnement du monde.
- **Godot 4** — Génération de scène `.tscn` avec des ressources de zone, des liens de navigation et des manifestes d’entités.

### Le contrat de contenu Forge → Moteur

Un exporteur en fonctionnement n’est pas la même chose qu’un monde qui démarre. v4.6.0 comble cet écart pour la voie AI RPG Engine, et — de manière plus utile — transforme l’écart restant en un nombre plutôt qu’en une supposition.

- **Une table d’export mesurée** (`docs/c0-alignment/`) — une exploration de chemin feuille parcourt
chaque champ créé et enregistre ceux qui atteignent réellement l’environnement d’exécution. Elle est
générée, enregistrée et vérifiée à chaque exécution de test, de sorte que « ce qui survit à l’export »
peut être vérifié plutôt que simplement affirmé.
- **Un manifeste honnête** — le paquet émis contient une plage de versions sémantiques du moteur réelle,
des identifiants de module réels, un hachage de contenu et des conditions de sortie compilées. Les identifiants de module sont
conditionnés par le contenu réel : un paquet sans stations d’artisanat ne prétend plus posséder le
module d’artisanat.
- **Les croisements de vocabulaire spatial** — les placements par entité avec des conditions de génération compilées,
des dangers typés, des portes d’entrée et des descripteurs de scène atteignent le paquet de contenu du moteur, et pas seulement le schéma.
- **Le rapport de fidélité reste valable pour le contrat.** Chaque voie signale ce qui a été sans perte,
approximé ou supprimé. Lorsqu’un champ ne peut pas être transféré, l’export le signale ; il ne réussit pas silencieusement.
- **Validation d’échantillon de registre** (`packages/editor/src/__tests__/sample-gate.test.ts`) — charge dynamiquement chaque entrée à partir de `SAMPLE_WORLDS`, `BUILTIN_KITS`, `GENRE_TEMPLATES` et `MODE_STARTERS`, en vérifiant le chargement du stockage, `validateProject()`, la réussite de l’export AI RPG avec zéro bloqueur d’interaction (`exportToEngine` + `listAiRpgEncounterBlockers`), une validation complète `@ai-rpg-engine/content-schema` (`validateGameContent` et `loadContent`), et les exports Unreal Engine 5 (`exportToUnreal`) et Godot 4 (`exportToGodot`).
- **Traduction du type d’interaction lors de l’export AI RPG** — l’exportateur AI RPG seul traduit les types d’interaction créés dans World Forge vers les quatre types de `@ai-rpg-engine/content-schema` (`ambush`, `patrol`, `horde`, `duel`), en préservant `worldforge-type:<original>` sur `tags[]` et en enregistrant une entrée de fidélité `approximated` (`encounter-type-translated`), en laissant les ancres `hazard` et `discovery` hors du paquet avec une entrée de fidélité `dropped` (`encounter-type-dropped`), et en refusant toujours les chaînes personnalisées non mappées par leur nom :

| World Forge `encounterType` | Sortie AI RPG `ContentPack` | Fidélité et balise |
|---|---|---|
| `boss` | `duel` | `approximated`, `worldforge-type:boss` |
| `beast`, `haunt`, `caravan-raid` | `ambush` | `approximated`, `worldforge-type:<original>` |
| `pirate` | `patrol` | `approximated`, `worldforge-type:pirate` |
| `boarding`, `brawl` | `horde` | `approximated`, `worldforge-type:<original>` |
| `hazard`, `discovery` | omise de `ContentPack.encounterAnchors` | `dropped` |
| `ambush`, `patrol`, `horde`, `duel` | inchangée | inchangée, aucune entrée de fidélité |
| toute autre chaîne personnalisée | refusée (`exportToEngine` renvoie `success: false` en plus de `listAiRpgEncounterBlockers`, sortie CLI 1) | bloquée |

- **Identifiants des locuteurs de dialogue lors de l’export AI RPG** — `@world-forge/export-ai-rpg` refuse les entrées `dialogues[].speakers` non résolues par leur nom (`exportToEngine` renvoie `success: false` avec `speakerBlockers` en plus de `listAiRpgDialogueSpeakerBlockers`, mode d’export bloqué, sortie CLI `1`), en nommant à la fois l’identifiant du dialogue et le locuteur non résolu. Un nœud avec `speaker: ''` est rempli à partir du seul locuteur répertorié du dialogue uniquement lorsque chaque entité portant ce dialogue (`dialogueId`) est ce locuteur répertorié ou qu’aucune entité ne le porte ; il est refusé par l’identifiant du dialogue, l’identifiant du nœud et l’identifiant de l’entité porteuse lorsqu’une entité porteuse est une entité différente, et il est refusé par l’identifiant du dialogue et l’identifiant du nœud lorsque `dialogues[].speakers` a zéro ou plusieurs entrées. Les locuteurs de nœud non vides sont exportés sans modification.

Nécessite `ai-rpg-engine` `^4.0.0`.

**Lacunes connues par rapport à AI RPG Engine 4.0.0** (à partir d’un test de démarrage du 2026-11-25). L’export de cette version de l’échantillon Chapel Threshold se charge dans le moteur publié, et le déplacement entre ses zones fonctionne. Les parties suivantes ne sont pas encore disponibles :

- **Sorties conditionnées.** Le moteur se déplace uniquement le long de `zones[].neighbors`. Il supprime `zones[].exits` et le `connections` du paquet lorsqu’il charge le paquet, de sorte qu’une zone que vous ne pouvez atteindre qu’en passant par une sortie conditionnée ne peut pas y être entrée. Dans l’échantillon, il s’agit de la crypte et de l’interaction qui s’y trouve.
- **Profils de comportement personnalisés.** Les `validate` et `sidecar` d’AI RPG Engine 4.0 refusent un `aiProfile` qu’ils ne connaissent pas, par défaut (`--unresolved-ai-profile fail`). Cela provient de la CLI 4.0 du moteur, et non du test de démarrage, qui n’utilisait que des profils intégrés. Cet exportateur écrit un profil intégré pour chaque rôle, de sorte que ses exports se chargent. Une entité à laquelle vous attribuez un `ai.profileId` personnalisé a besoin d’un hôte qui enregistre ce profil, ou `--unresolved-ai-profile warn`.
- **Dialogues via le fichier annexe.** Le fichier annexe du moteur supprime les dialogues lorsqu’il charge le paquet. Lors du test de démarrage, ils ne se sont joués qu’en utilisant la recette de démarrage JSON intégrée du moteur avec sa porte de chargement désactivée ; avec la porte activée, la recette a refusé le paquet, car le manifeste répertorie des modules que la recette n’enregistre pas et l’ajout d’un joueur a modifié le hachage du contenu.
- **Autres données du paquet.** Le moteur les supprime lorsqu’il charge le paquet, et nomme chacune d’entre elles avec sa raison : descriptions et dangers des zones, présences de factions, points chauds de pression, points de génération, modèle du joueur, tables de butin, points de repère, strates et liens de strates, transitions, stations d’artisanat, nœuds de marché, bâtiments, centres, forteresses, catalogue de construction et arbres de progression.

### Le contrat de dessin

Un monde peut également indiquer comment un client doit le **dessiner**. `WorldProject.presentation` est facultatif et additif — la plupart des mondes n’en ont pas et ne sont jamais pénalisés pour cela — et il contient la vue dimétrique, l’empreinte de tuile, une cellule d’ancrage de zone et une plaque de sol par zone, et une ligne d’occupation par acteur.

Il existe parce qu’un monde 2,5D est décrit par trois grilles à la fois, et l’export effectue une conversion entre **aucune** d’entre elles :

| Grille | Unité | Propriétaire | Hachée |
|---|---|---|---|
| Occupation simulée | ID de zone | le `WorldState` du moteur | oui — faisant autorité |
| Cellule dimétrique | diamant 256x128, portée 3 | la vue du client, via `presentation` | jamais |
| Cartésien Forge | `gridX` / `gridY` | l’éditeur et le Godot `.tscn` | jamais |

Une cellule dimétrique n’est jamais dérivée de `gridX`/`gridY`, et l’échelle du bac à sable ignore le bloc par son nom, de sorte qu’une cellule de diamant absolue ne peut pas être multipliée accidentellement. La simulation gagne toujours un différend sur la pièce dans laquelle se trouve une personne ; `presentationAdvisories()` le dit à haute voix, `exportToGodot` le signale sur `warnings[]`, et la voie de fixation de scène peut le rendre fatal avec `--strict`.

Le bloc se déplace sur la `pack.json` de la fixation de scène Godot. Il ne se déplace **pas** sur la voie `export-ai-rpg` — le `ContentPack` du moteur n’a pas de slot additif et son chargeur est strict — et la table d’export mesurée le signale comme supprimé là plutôt que de laisser entendre le contraire.

## Sécurité

- **Données concernées :** fichiers de projet sur le disque local (fichiers JSON créés par l’utilisateur), aucun stockage côté serveur
- **Données non concernées :** aucune télémétrie, aucune analyse, aucune requête réseau autre que vers le serveur de développement local
- **Autorisations :** aucune clé d’API, aucun secret, aucune information d’identification
- **Aucun secret, aucun jeton ou aucune information d’identification dans le code source**

## Licence

MIT

---

Créé par [MCP Tool Shop](https://mcp-tool-shop.github.io/)
