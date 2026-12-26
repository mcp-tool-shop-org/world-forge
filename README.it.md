<p align="center">
  <a href="README.ja.md">日本語</a> | <a href="README.zh.md">中文</a> | <a href="README.es.md">Español</a> | <a href="README.fr.md">Français</a> | <a href="README.hi.md">हिन्दी</a> | <a href="README.md">English</a> | <a href="README.pt-BR.md">Português (BR)</a>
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

## Architettura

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

## Guida rapida

### Studio senza installazione

- **Nel browser (GitHub pagine):** [**Avvia lo studio nel browser**](https://mcp-tool-shop-org.github.io/world-forge/app/) — funziona al 100% lato client con *The Chapel Threshold* e kit di avvio pronti con un solo clic.
- **CLI locale (`npx`):**

```bash
npx @world-forge/editor
# or customize host/port:
npx @world-forge/editor --port 4173 --no-open
```

### Sviluppo monorepo

```bash
npm install
npm run build
npm run dev --workspace=packages/editor
```

Apri `http://localhost:5173` per avviare il server di sviluppo Vite locale.

### Flusso di lavoro dell'editor

1. **Scegli una modalità** (dungeon, distretto, mondo, oceano, spazio, interno o ambiente selvaggio) per impostare le impostazioni predefinite della griglia e il vocabolario delle connessioni.
2. **Inizia con un kit:** scegli un kit di partenza o un modello di genere dal Gestore dei modelli, oppure inizia con un progetto vuoto.
3. **Dipingi le zone:** trascina sulla tela per creare zone, connetterle e assegnare i distretti.
4. **Posiziona le entità:** trascina NPC, nemici, mercanti, incontri e oggetti sulle zone.
5. **Verifica:** apri la scheda di verifica per lo stato di salute, la panoramica dei contenuti e l'esportazione riepilogativa (Markdown/JSON).
6. **Esporta:** apri la finestra modale di esportazione per controllare lo stato di preparazione per ciascun target (la casella mostra lo stato peggiore tra tutti e tre i target: rosso quando è bloccato, giallo con avvisi elencati, incluse le traduzioni e le omissioni dei tipi di incontro, nonché il posizionamento mancante delle entità, l'assenza di connessioni nei progetti multi-zona, il modello giocatore mancante o le impostazioni di elevazione o parallasse mancanti di UE5, e verde quando è pronto e non ci sono problemi), configura le opzioni di target, quindi scarica AI RPG Engine, UE5 o i pacchetti Godot 4. Le ricevute post-esportazione vengono raggruppate per dimensione, conteggio e dettagli di fedeltà. Inoltre: pacchetti di progetto (.wfproject.json) e riepiloghi di verifica.

### Esportazione CLI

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

### Server MCP (`@world-forge/mcp`)

Esegui World Forge come server stdio [Model Context Protocol (MCP)](https://modelcontextprotocol.io/) puramente in memoria (nessuna scrittura su disco, nessuna esecuzione di script, nessun accesso alla rete):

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

Oppure esegui da una copia di un'area di lavoro con `npm run mcp`.

## Pacchetti

### @world-forge/schema

Tipi TypeScript principali e validazione per la creazione di mondi.

- **Tipi spaziali** — `WorldMap`, `Zone`, `ZoneConnection`, `District`, `Landmark`, `SpawnPoint`, `EncounterAnchor`, `FactionPresence`, `PressureHotspot`
- **Tipi di contenuto** — `EntityPlacement`, `ItemPlacement`, `DialogueDefinition`, `PlayerTemplate`, `BuildCatalogDefinition`, `ProgressionTreeDefinition`
- **Livelli visivi** — `AssetEntry`, `AssetPack`, `Tileset`, `TileLayer`, `PropDefinition`, `PropPlacement`, `AmbientLayer`
- **Città + strutture** — `MarketNode`, `CraftingStation`, `Building`, `Hub`, `Stronghold`
- **Modellazione del mondo** — `Stratum` + `StratumLink` (livelli verticali), `HazardDefinition` (unione di effetti tipizzati), `ZoneEntryGate` + operandi di stato della festa `SpawnCondition` (`party-level`, `party-size`, `item`, `flag`, `member`, `class`)
- **Sistema di modalità** — `AuthoringMode` (7 modalità), profili di griglia/connessione/validazione specifici per la modalità
- **Presentazione** — opzionale `WorldPresentation` su `WorldProject`: vista dimetrica, impronta della tessera, celle di ancoraggio della zona, pannelli del pavimento e una riga di occupazione per ogni personaggio. `presentationAdvisories()` esegue otto regole di controllo su di essa, inclusa quella più importante: una persona disegnata in una stanza, la simulazione la posiziona all'esterno.
- **Validazione** — `validateProject()` (89 controlli strutturali con ricerche O(n) basate su mappa, `warningCount`), `advisoryValidation()` (suggerimenti specifici per la modalità, completezza dei metadati, denominazione delle risorse). Il JSON v4.0 che omette gli array richiesti in seguito viene accettato dopo `normalizeProjectShape()` / `stampProjectSchemaVersion()`.
- **Unioni chiuse sul "barrel"** — `VALID_CONNECTION_KINDS`, `VALID_ASSET_KINDS`, `VALID_ENTITY_ROLES`, `VALID_ITEM_SLOTS` e il resto dei set `VALID_*` vengono esportati da `@world-forge/schema`.
- **Involucri di fili, revisioni, patch e sezioni** — codec `.wfproject.json` (`ProjectBundle`) e `.wfkit.json` (`KitBundleCore`) senza dipendenze, `classifyWorldForgeEnvelope()` / `unwrapWorldProjectEnvelope()` / `hasWorldProjectEvidence()`, sincronizzazione sicura per il browser SHA-256 `computeWorldRevision()` e `diffWorldProjects()`, transazionale `applyWorldOperations()` (con concorrenza ottimistica opzionale `expectedRevision`) e `getWorldSlice()`.
- **Utilità** — `assembleSceneData()` (collegamenti visivi con rilevamento di risorse mancanti), `scanDependencies()` (analisi del grafico di riferimento), `buildReviewSnapshot()` (classificazione dello stato di salute)

### @world-forge/export-unreal

Converte un `WorldProject` in un pacchetto di contenuti Unreal Engine 5 ottimizzato per giochi 2.5D.

- **Output** — `pack.json`, JSON di asset dati primari per zona e per distretto, manifesto di generazione di attori raggruppati, suggerimenti di streaming a livello per connessione, suggerimenti di celle di World Partition e un rapporto di fedeltà strutturato.
- **Campi 2.5D** — `Zone.elevation`, `elevationRange`, `parallaxLayers`, `skylineRef` vengono preservati e convertiti in coordinate UE cm / Z-up.
- **Trasformazione delle coordinate** — funzioni pure (`pixelsToUnrealCm`, `elevationToZ`, `worldForgeToUnrealAxis`, `gridToUnrealAxis`). La scala del mondo predefinita è 1 tessera = 100 cm.
- **Importazione e migrazioni a ciclo completo** — `importFromUnreal` ricostruisce un WorldProject da un pacchetto Unreal, supportato da `migrateUnrealPack` (`UNREAL_PACK_FORMAT_VERSION` `1.4.0`, migrazione di `1.0.0`–`1.4.0`) e HISM di oggetti/tessere opzionale `InstancingHints`; i dati solo di gioco (dialoghi, progressione, build) vengono contrassegnati come eliminati nel rapporto di fedeltà.
- **CLI** — `world-forge-export-unreal` con `--out`, `--watch`, `--sign`, `--verify`, `--summary`, `--diff`, `--tile-size-cm`, `--validate-only`, `--strict`, `--verbose`.

### @world-forge/export-godot

Converte un `WorldProject` in un pacchetto di contenuti Godot 4 con testo della scena `.tscn`.

- **Output** — una directory principale del progetto Godot 4: `project.godot`, `world.tscn` (ExtResource `.tres`), texture copiate in `assets/`, `scripts/player.gd`, più `pack.json` e `fidelity.json`
- **CLI** — `world-forge-export-godot` con `--out`, `--watch`, `--validate-only`, `--strict`, `--include-world-tscn` / `--no-world-tscn`
- **Scena giocabile** — `buildWorldScene()` emette una scena `.tscn` navigabile: collisione `StaticBody2D` per zona + `NavigationRegion2D`, un `Camera2D` incorniciato, un personaggio giocatore `CharacterBody2D` e ordinamento y / profondità `z_index`
- **Tessere + interni** — `TileMapLayer` + `TileSet` (`tile_map_data` precalcolate per set di tessere di immagini), collisione della parete per cella `StaticBody2D` e posizionamenti di oggetti `Node2D`
- **Città** — mercati + stazioni di creazione e edifici (impronte `StaticBody2D`) / hub / fortezze come segnaposto `Node2D`, tutti con i loro dati come metadati
- **Modellazione del mondo** — strati verticali (banding per zona `z_index` + connettori `StratumLink`), pericoli tipizzati come regioni `Area2D` e metadati di ingresso della zona
- **Rapporto di fedeltà** — tracciamento strutturato di dati senza perdite, approssimati o eliminati, verificato rispetto al motore Godot 4 reale (fumo senza testa, 36 asserzioni)
- **Avvisi di presentazione** — un blocco `presentation` creato viene trasmesso intatto e i suoi avvisi vengono visualizzati su `warnings[]`, quindi una discrepanza tra disegno e simulazione è un risultato dell'esportazione piuttosto che una sorpresa sullo schermo
- **Versione del formato** — `GODOT_PACK_FORMAT_VERSION` 1.1.0 (`files`, `zoneGates`, `migrateGodotPack`)

### @world-forge/export-ai-rpg

Converte un `WorldProject` nel formato `ContentPack` di ai-rpg-engine.

- **Esportazione** — zone, distretti, entità, oggetti, dialoghi, modello del giocatore, catalogo di build, alberi di progressione, incontri (traduzione dei tipi di incontro di World Forge nei quattro del motore), fazioni, punti caldi, manifesto e metadati del pacchetto
- **Importazione** — 8 convertitori inversi ricostruiscono un WorldProject dal JSON esportato; CLI `--import` / `--from-pack` scrive `world-project.json` (o stdout)
- **Rapporto di fedeltà e politica semantica** — tracciamento strutturato di ciò che è stato senza perdite, approssimato o eliminato durante la conversione (`--out` scrive `fidelity.json` accanto al pacchetto e `--profile debug` scrive `debug.json` senza inquinare `ContentPack`), più un `SemanticMappingPolicy` a 4 livelli (`legacy` predefinito e preimpostazione `strict` che fallisce in caso di errore su 7 ID di mappatura semantica) e Node `@world-forge/export-ai-rpg/conformance` (`checkContentPackConformance`, `--conformance`)
- **Rilevamento del formato** — rileva automaticamente i formati WorldProject, ExportResult, ContentPack e ProjectBundle
- **CLI** — `world-forge-export` con `--out`, `--watch`, `--import`, `--from-pack`, `--validate-only`, `--dry-run`, `--semantic-policy`, `--allow-approximation`, `--drop-approximation`, `--conformance`, `--strict` e `--verbose`

### @world-forge/mcp

Server stdio MCP puramente in memoria (`world-forge-mcp` / `npx @world-forge/mcp`) che dichiara Zod v4 `outputSchema` + tipi `structuredContent` in tutti gli strumenti. Fornisce 7 strumenti in stato di sola lettura per impostazione predefinita (`readOnlyHint: true`, `destructiveHint: false`, `idempotentHint: true`, `openWorldHint: false`):

- **`create_starter_world`** — crea uno schema valido e pronto per tre esportatori `WorldProject` JSON (con SHA-256 `revision`) per qualsiasi modalità di creazione (`dungeon`, `overworld`/`world`, `space`, `wilderness`, `ocean`, `district`, `interior`)
- **`validate_world`** — convalida un `WorldProject` (o `ProjectBundle`) JSON tramite `@world-forge/schema` (`validateProject`) con errori strutturati, avvisi informativi/di presentazione e riepilogo dello stato
- **`inspect_world`** — riassume `schemaVersion`, `revision`, la creazione `mode`, conteggi e ID in tutte le zone/distretti/connessioni/entità/incontri/dialoghi/regioni e la preparazione all'esportazione per ciascun target
- **`list_export_targets`** — fornisce un report sui target supportati (`ai-rpg`, `godot`, `unreal`), versioni di pacchetti/formati, funzionalità e formati degli artefatti
- **`export_world`** — compila un `WorldProject` JSON esclusivamente in memoria per `ai-rpg`, `godot` o `unreal`, supportando `responseMode` (`full | files | pack | summary`) e l'AI RPG `semanticPolicy`
- **`migrate_unreal_pack`** — migra un `UnrealContentPack` JSON in avanti in memoria a `1.4.0` tramite `migrateUnrealPack`
- **`diff_unreal_packs`** — confronta due oggetti `UnrealContentPack` JSON in memoria tramite `diffPacks`

Passa `--workspace` (`createWorldForgeMcpServer({ workspace: true })`) per abilitare 6 strumenti di sessione in memoria con funzionalità limitate (`open_world`, `get_world_slice`, `apply_world_operations`, `diff_workspace`, `export_workspace`, `close_workspace`; fino a 16 spazi di lavoro LRU, comunque senza I/O su disco/sottoprocesso/rete).

### @world-forge/renderer-2d

Renderer 2D basato su PixiJS: viewport con panoramica/zoom, sovrapposizioni di zona con colorazione dei distretti, frecce di connessione, icone di entità in base al ruolo, livelli di tile e una minimappa.

Progettato specificamente per essere un visualizzatore 2D minimale e leggero, integrabile esternamente PixiJS v8, per consentire a terzi di incorporare i dati di World Forge nelle proprie PixiJS applicazioni. Le funzionalità 2.5D (parallasse, skyline e flussi di lavoro di creazione) rimangono all’interno di `@world-forge/editor` e degli esportatori del motore. **L’editor non lo utilizza**; la tela dell’editor è un’implementazione diretta Canvas2D, quindi le funzionalità della minimappa e della finestra di visualizzazione elencate di seguito sono specifiche dell’editor e non di questo pacchetto.

### @world-forge/editor

App web React 19 + Vite con gestione dello stato di Zustand, annulla/ripeti con etichette di azione, salvataggio automatico (intervallo di 30 secondi, cronologia di 3 versioni, ripristino in caso di crash), protezioni dello stato "sporco" su tutti i percorsi di caricamento del progetto, alternanza del tema chiaro/scuro, trappole di focus modali e commutazione degli strumenti tramite tastiera.

#### Schede dell'area di lavoro

| Scheda | Scopo |
|-----|---------|
| Mappa | Modifica di zone/entità/distretti sulla tela 2D |
| Giocatore | Modello del giocatore con statistiche, inventario, equipaggiamento, punto di generazione |
| Costruzioni | Archetipi, background, tratti, discipline, combinazioni |
| Alberi | Nodi di progressione con requisiti ed effetti |
| Dialogo | Modifica dei nodi, collegamento delle scelte, modelli iniziali, rilevamento di riferimenti interrotti |
| Oggetti | Albero gerarchico: distretti → zone → entità/punti di riferimento/punti di generazione |
| Preset | Browser di preset per regioni, incontri e layout di zona con unione/sovrascrittura |
| Risorse | Libreria di risorse con ricerca filtrata per tipo, associazione tramite trascinamento nella zona, rilevamento di risorse orfane, pacchetti di risorse |
| Problemi | Validazione raggruppata in tempo reale con navigazione tramite clic per la messa a fuoco |
| Dipendenze | Scanner di dipendenze con pulsanti di correzione inline |
| Revisione | Dashboard sullo stato di salute, panoramica dei contenuti, esportazione del riepilogo |
| Guida | Checklist di avvio con riferimento alle scorciatoie da tastiera (visualizzata fino alla sua chiusura) |
| Importazione | Report sulla fedeltà per l'ultima importazione (visualizzato dopo un'importazione) |
| Differenza | Differenza semantica rispetto all'istantanea importata (visualizzata dopo un'importazione) |

#### Tela e modifica

- **Strumenti** — 10 strumenti: selezione, pittura di zona, connessione, posizionamento di entità, punto di riferimento, punto di generazione, pittura di tile, posizionamento di oggetti, posizionamento di incontri, posizionamento di oggetti
- **Selezione multipla** — clic con il tasto Maiusc, selezione tramite rettangolo, Ctrl+A; spostamento tramite trascinamento con annullamento atomico
- **Allineamento** — allineamento a 6 vie (sinistra/destra/alto/basso/centro orizzontale/centro verticale) e distribuzione orizzontale/verticale
- **Aggancio** — aggancio durante il trascinamento ai bordi/centri degli oggetti vicini con linee guida visive
- **Ridimensionamento** — 8 maniglie per zona con aggancio ai bordi, limitazione delle dimensioni minime, anteprima in tempo reale
- **Duplicazione** — Ctrl+D con ID, connessioni e assegnazioni di distretto rimappati
- **Copia/Incolla** — Ctrl+C / Ctrl+V con rimappatura degli ID e offset configurabile
- **Ciclo di clic** — ripetuti clic nella stessa posizione per passare attraverso gli oggetti sovrapposti
- **Menu contestuale** — clic con il pulsante destro del mouse per 7 azioni specifiche del contesto (Modifica proprietà passa alla scheda Mappa ed espande la barra laterale destra per l'oggetto selezionato, comprese le entità, più elimina, duplica, ecc.)
- **Anteprima della connessione** — linea tratteggiata ciano durante il posizionamento dello strumento di connessione
- **Minimappa** — panoramica 200×150 (in basso a destra), clic su un rettangolo di zona per selezionare (o `Shift+Click` per attivare/disattivare la selezione multipla) e centrare la telecamera, oppure clic sullo spazio vuoto per saltare
- **Culling della viewport** — vengono renderizzati solo gli oggetti all'interno dei limiti visibili (margine di 64 pixel)
- **Statistiche sulle prestazioni** — attiva/disattiva la sovrapposizione di FPS/conteggio oggetti/tempo di rendering
- **Visibilità per oggetto** — nasconde/mostra singoli oggetti (memorizzata in localStorage)
- **Livelli** — interruttori di visibilità (griglia, connessioni, entità, punti di riferimento, punti di generazione, sfondi, tile, oggetti, strutture cittadine, ambiente, elevazione; gli oggetti interagiscono con il livello degli oggetti), più interruttori per la minimappa, l'aggancio agli oggetti, le statistiche sulle prestazioni e la diagnostica del renderer

#### Navigazione e scorciatoie

- **Viewport** — panoramica/zoom della telecamera, zoom con la rotellina del mouse (ancorato al cursore), trascinamento con la barra spaziatrice/tasto centrale del mouse/clic destro, adattamento al contenuto quando la tela apre per la prima volta un progetto con zone (e su richiesta dal pannello "Velocità", tramite l'opzione "Adatta al contenuto"), doppio clic per centrare
- **Ricerca** — Ctrl+K apre una sovrapposizione per trovare qualsiasi oggetto per nome/ID con corrispondenza approssimativa, navigazione tramite tastiera e cronologia delle ricerche recenti (localStorage)
- **Pannello Velocità** — premere `Q` (configurabile nelle Opzioni) con il puntatore sopra la tela (o con la tela selezionata, ancorato alla selezione o al centro) oppure fare doppio clic con il tasto destro per espandere il menu compatto attivato con un singolo clic con il tasto destro, trasformandolo in una tavolozza di comandi fluttuante, con suggerimenti di ambito sovrapposti quando due o più oggetti visibili si trovano sotto il puntatore (`Tab`/`Shift+Tab` in caso di ricerca vuota, `ArrowLeft`/`ArrowRight`, oppure clic, con `Canvas` per ultimo, un contorno di evidenziazione della tela non modificabile che scompare alla chiusura/`Esc`, e annunci informativi in tempo reale), un layout fisso a quattro bande quando si apre (una riga opzionale di **Correzioni rapide** per oggetto visualizzata sopra la Banda 1 quando si verificano problemi sull'oggetto di destinazione: l'evidenziazione inizia comunque nella posizione 1 della Banda 1, quindi `Enter` all'apertura attiva la posizione 1, l'ordine di `ArrowDown` rimane invariato e `Alt+1`–`Alt+5` non si spostano; accedere alle Correzioni rapide tramite `ArrowUp` dalla posizione 1 o facendo clic: sopra una serie fissa di opzioni per tipo di operazione, con pin e macro riordinabili, opzioni per le ricerche recenti e gruppi di catalogo fissi), ricerca a più livelli con sinonimi RPG, iniziali, tolleranza agli errori di battitura, evidenziazione dei caratteri, azioni spiegate `"Unavailable here"`, badge in tempo reale per le scorciatoie da tastiera o la posizione nell'editor, selettori multilivello inline (`Quick Fix` per le correzioni e navigazione **Mostra in Problemi/Dipendenze/Revisioni** memorizzata in base allo stato del progetto, `Assign District` con filtro inline `+ Create District`, `Apply Preset` con `Merge`/`Overwrite` e `Place Encounter Here` con badge di compatibilità per l'esportazione AI RPG in tempo reale; `Backspace` in caso di filtro o passaggi di input vuoti, si torna indietro), modifica inline dei valori scalari attivata con `Tab` per `Set Elevation`, selezione spaziale delegata alla tela (`Connect From Here`, connessioni tipizzate con `Tab` per cambiare tipo e `Shift+Click` per concatenare gli obiettivi, selezione in una singola zona `Merge Zones` con `Shift+Click` per la selezione multipla e ricerca del nome della zona al di fuori dello schermo, e `Esc` per annullare mantenendo la selezione precedente), annullamento atomico con etichette descrittive, **Crea macro dalle azioni recenti…** da un massimo di 8 passaggi ripetibili durante la sessione, con esecuzione di macro di annullamento singolo e suggerimenti inline per la sostituzione di riferimenti mancanti, e **Ripeti l'ultima azione qui**
- **Scorciatoie da tastiera** — 31 scorciatoie da tastiera, tra cui la selezione degli strumenti (V/Z/C/E/L/S/T/O/N/I), `[` / `]` per scorrere le zone della tela, Invio (apre le proprietà nella scheda Mappa ed espande la barra laterale destra), P (applica un preset), Maiusc+P (salva un preset), Ctrl+C/V (copia/incolla), frecce per spostare (Maiusc = 5×)
- **Accessibilità** — trappole di focus modali con Esc per chiudere, etichette ARIA su tutti i pulsanti con solo icone, albero di oggetti navigabile tramite tastiera, indicatore di modifiche annunciato da un lettore di schermo, supporto per `prefers-reduced-motion` e creazione senza puntatore di `+ New Zone` / `+ New Spawn` con input numerici per la geometria della griglia `X`/`Y`/`W`/`H`. Le operazioni di trascinamento della tela (selezione tramite riquadro, ridimensionamento della maniglia, linea di connessione, panoramica) rimangono basate sul puntatore

#### Importazione ed esportazione

- **ContentPack** — esportazione con consapevolezza dell'obiettivo verso AI RPG Engine, Unreal Engine 5 o Godot 4 con badge di prontezza per ogni obiettivo, opzioni configurabili (dimensione delle tessere, prefissi delle scene, filtri per i pacchetti) e ricevute post-download
- **Pacchetti di progetto** — file `.wfproject.json` portatili con metadati di provenienza e informazioni sulle dipendenze
- **Pacchetti di risorse** — esportazione/importazione `.wfkit.json` con convalida, gestione delle collisioni e tracciamento della provenienza
- **Importazione** — rileva automaticamente 4 formati con report di fedeltà strutturati
- **Differenze** — tracciamento delle modifiche semantiche dall'importazione
- **Anteprima della scena** — composizione HTML/CSS inline di tutti i collegamenti visivi delle zone con miniature di immagini in tempo reale e avvisi di riparazione per risorse mancanti o danneggiate

## Modalità di creazione

World Forge separa il **genere** (fantasy, cyberpunk, pirata) dalla **modalità** (dungeon, oceano, spazio). Il genere è un elemento di stile, la modalità definisce la scala. La modalità regola le impostazioni predefinite della griglia, il vocabolario delle connessioni, i suggerimenti di convalida, la formulazione delle guide e i filtri dei preset.

| Modalità | Griglia | Tessera | Connessioni chiave |
|------|------|------|-----------------|
| Dungeon | 30×25 | 32 | porta, scala, passaggio, segreto, pericolo |
| Distretto / Città | 50×40 | 32 | strada, porta, passaggio, portale |
| Regione / Mondo | 80×60 | 48 | strada, portale, passaggio |
| Oceano / Mare | 60×50 | 48 | canale, percorso, portale, pericolo |
| Spazio | 100×80 | 64 | attracco, salto, passaggio, portale |
| Interno | 20×15 | 24 | porta, scala, passaggio, segreto |
| Natura selvaggia | 60×50 | 48 | sentiero, strada, passaggio, pericolo |

La modalità viene impostata durante la creazione di un progetto e memorizzata come `mode?: AuthoringMode` su `WorldProject`. Ogni modalità fornisce **impostazioni predefinite intelligenti**: i tipi di connessione, i ruoli delle entità, i nomi delle zone e i suggerimenti del pannello Velocità si adattano automaticamente.

## Superficie di creazione

### Struttura del mondo

- Zone con disposizione spaziale, elementi adiacenti, uscite, illuminazione, rumore, pericoli ed elementi interattivi
- 12 tipi di connessione (passaggio, porta, scala, strada, portale, segreto, pericolo, canale, percorso, punto di attracco, salto dimensionale, sentiero) con stili visivi distinti, instradamento ancorato ai bordi, frecce direzionali e stile tratteggiato condizionale
- Distretti con controllo di fazioni, profili economici, cursori di metriche, tag ed etichette con il nome del distretto nei centroidi delle zone
- Punti di riferimento (punti di interesse nominati all'interno delle zone)
- Punti di generazione, ancoraggi per incontri (colorazione basata sul tipo), presenza di fazioni e punti caldi di pressione
- **Strati verticali**: livelli discreti (superficie/sotterraneo/cielo, o piani di un edificio) con ordine definito, intervallo Z, visibilità tra i livelli e connettori (scale/scale a pioli/ascensori); le zone vengono assegnate a uno strato
- **Pericoli ambientali tipizzati**: una libreria condivisa di pericoli (effetti di danno/stato/uccisione istantanea/incendio, tempistica di attivazione, costo di movimento del terreno, transitabilità, blocco della visuale, condizioni meteorologiche) a cui si fa riferimento per ogni zona
- **Porte di accesso alle zone**: accesso tramite porte in base allo stato del gruppo (livello/dimensione/oggetti/flag/membri/classi) come porta rigida o porta di avviso con una motivazione "mostra la serratura" definita dall'autore
- **Occupazione della presentazione**: per client 2.5D: una vista dimetrica con un'impronta e un'estensione di tile, una cella di ancoraggio e una piastra di pavimento opzionale per zona, e una riga di occupazione (pacchetto di personaggi, zona, cella, orientamento) per ogni attore, incluso il giocatore

### Contenuti

- Posizionamento di entità con statistiche, risorse, profili di intelligenza artificiale e metadati personalizzati
- Posizionamento di oggetti con slot, rarità, modificatori di statistiche e abilità concesse
- Alberi di dialogo con conversazioni ramificate, condizioni ed effetti
- Ancoraggi per incontri sulla tela: marcatori a forma di diamante rosso con tipi di boss/imboscata/pattuglia

### Città e interni

- Pittura di tile: set di tile basati su immagini (suddivisione per riga/colonna) con fallback di rettangolo colorato, pennello trascinabile, livelli e "Solidità" per tile per la collisione con i muri
- Posizionamento di oggetti di scena per interni (palette + rendering sulla tela), con uno strumento di posizionamento
- Economia della città: nodi di mercato (categorie di approvvigionamento, modificatore di prezzo, merce di contrabbando) e stazioni di creazione (tipo di stazione, ricette), modificati per zona
- Strutture della città: edifici (impronte accessibili con un collegamento alla zona interna), hub (nodi di servizio e connettività) e fortezze (sedi fortificate delle fazioni)

### Sistemi dei personaggi

- Modello del giocatore (statistiche iniziali, inventario, equipaggiamento, punto di generazione)
- Catalogo di build (archetipi, background, tratti, discipline, titoli incrociati, relazioni)
- Alberi di progressione (nodi di abilità con requisiti ed effetti)

### Risorse

- Manifest degli asset (ritratti, sprite, sfondi, icone, set di tile) con binding specifici per tipo
- Pacchetti di asset (raggruppamenti nominati e con versioni, con metadati di compatibilità, tema e licenza)
- Anteprima della scena (composizione inline di tutti i binding visivi delle zone con rilevamento di asset mancanti)

### Flusso di lavoro

- Preset regionali (9 predefiniti, filtrati per modalità) e preset per gli incontri (10 predefiniti) con applicazione di unione/sovrascrittura e funzionalità CRUD personalizzate per i preset
- Kit di avvio (7 predefiniti, specifici per modalità) con esportazione/importazione del kit (`.wfkit.json`), opzionali preset per il pannello di controllo e le macro (`speedPanelPresets`) uniti senza sovrascrivere i preset utente esistenti, gestione delle collisioni e tracciamento della provenienza
- Unione di zone dal pannello di controllo (inclusa la selezione interattiva delle zone sulla tela quando sono selezionate meno di 2 zone)
- Modelli di layout (`Presets → Layouts`), modelli per l’avvio dei dialoghi (`Dialogue → From Template…`), posizionamento in batch di entità (`Entity Properties → Batch Place…` su griglia/modello casuale/circolare) e `Assets → Canvas` funzionalità di assegnazione dello sfondo tramite trascinamento
- Salvataggio automatico avanzato con intervallo di 30 secondi, ripristino della cronologia con 3 slot, rilevamento delle collisioni tra schede e download del file JSON originale
- Ricerca con Ctrl+K su tutti i tipi di oggetti con corrispondenza approssimativa e cronologia recente
- Palette dei comandi del pannello di controllo con indicatori di ambito per obiettivi sovrapposti (`Tab`/`Shift+Tab` in caso di ricerca vuota, evidenziazione non modificante della tela e annunci educati per le aree dinamiche), set di contesto fissi (e riga **Correzione rapida** contestuale quando si verificano problemi sull’oggetto selezionato), preferiti copiabili e riordinabili, frequenza recente con decadimento esponenziale attivabile/disattivabile, gruppi di catalogo fissi, ricerca gerarchica di sinonimi/errori di battitura per giochi di ruolo, badge per le scorciatoie da tastiera, macro parametrizzate e per azioni recenti (`Create Macro from Recent Actions…` con annullamento atomico singolo e richieste di sostituzione dell’ID mancante), gruppi personalizzati, suggerimenti per le modalità, input inline multi-step e `Tab`, selezione spaziale sulla tela con filtro per le zone al di fuori dello schermo e `Tab` per la selezione del tipo di connessione, avvisi per l’esportazione di giochi di ruolo basati sull’intelligenza artificiale, annullamento atomico descrittivo e **Ripeti l’ultima azione qui** (`wf.speedPanel.v2`)
- 29 scorciatoie da tastiera centralizzate (incluse 10 per la selezione degli strumenti)
- Editor dei metadati del progetto (autore, licenza, categoria, tag)
- Statistiche di revisione (distribuzione dei ruoli, tipi di connessione, tipi di incontro, zone per distretto)
- Esportazione in ContentPack JSON, pacchetti di progetto e riepiloghi di revisione
- Importazione da 4 formati con segnalazione strutturata della fedeltà, suggerimenti per la correzione e tracciamento delle differenze semantiche

Vedi [`dogfood/WALKTHROUGH.md`](dogfood/WALKTHROUGH.md) per l'handshake di esportazione Chapel Threshold che dimostra la superficie corrente.

## Directory Dogfood

La directory `dogfood/` contiene un set di test di integrazione che esegue l'intero flusso di lavoro dall'autore all'esportazione al di fuori dei test unitari. L'esempio Chapel Threshold (`chapel-threshold.ts`) crea un piccolo ma completo progetto di mondo, lo esegue attraverso l'esportazione e scrive l'output in `dogfood/output/`. Ciò dimostra che i tipi di schema, la convalida e il flusso di lavoro di esportazione funzionano end-to-end con dati reali, non solo con simulacri isolati.

## Compatibilità con il motore

Le esportazioni sono destinate a tre motori:

- **[ai-rpg-engine](https://github.com/mcp-tool-shop-org/ai-rpg-engine)**: formato ContentPack: l'ambiente di runtime di simulazione deterministica che carica un pacchetto esportato ed esegue il mondo
- **Unreal Engine 5**: pacchetto di contenuti consapevole del 2.5D con Asset dati primari, manifesti di generazione di attori e suggerimenti di World Partition
- **Godot 4**: generazione di scene `.tscn` con risorse di zona, collegamenti di navigazione e manifesti di entità

### Il contratto di contenuto Forge → Engine

Un esportatore in esecuzione non è la stessa cosa di un mondo che viene avviato. v4.6.0 colma
questa lacuna per la linea di AI RPG Engine e, cosa ancora più utile, trasforma la lacuna rimanente
in un numero anziché in un'ipotesi.

- **Una tabella di esportazione controllata** (`docs/c0-alignment/`) — un algoritmo di confronto basato sul percorso ad albero analizza ogni campo definito e registra quali di essi vengono effettivamente utilizzati in fase di esecuzione. Viene generata, verificata e convalidata in ogni esecuzione di test, in modo che ciò che "sopravvive all'esportazione" possa essere verificato, anziché semplicemente affermato.
- **Un manifesto trasparente** — il pacchetto generato contiene un intervallo di versioni semantiche reale del motore, ID di moduli reali, un hash del contenuto e condizioni di uscita compilate. Gli ID dei moduli sono legati al contenuto reale: un pacchetto che non contiene stazioni di creazione non può più affermare di includere il modulo di creazione.
- **Il vocabolario spaziale viene applicato** — i posizionamenti per entità, con condizioni di generazione compilate, tipi di pericoli, porte di accesso e descrittori di scena, vengono trasferiti al pacchetto di contenuti del motore, e non solo allo schema.
- **La segnalazione della fedeltà mantiene la coerenza.** Ogni elemento segnala cosa è stato trasferito senza perdite, approssimato o eliminato. Se un campo non può essere trasferito, l'esportazione lo indica esplicitamente; non lo fa in modo silenzioso.
- **Controllo di esempio del registro** (`packages/editor/src/__tests__/sample-gate.test.ts`) — carica dinamicamente ogni elemento da `SAMPLE_WORLDS`, `BUILTIN_KITS`, `GENRE_TEMPLATES` e `MODE_STARTERS`, verificando il caricamento dello store, `validateProject()`, e il successo dell'esportazione AI RPG con zero elementi che bloccano l'interazione (`exportToEngine` + `listAiRpgEncounterBlockers`), la convalida completa di `@ai-rpg-engine/content-schema` (`validateGameContent` e `loadContent`) e le esportazioni per Unreal Engine 5 (`exportToUnreal`) e Godot 4 (`exportToGodot`).
- **Traduzione del tipo di interazione durante l'esportazione AI RPG** — l'esportatore AI RPG traduce i tipi di interazione definiti in World Forge nei quattro tipi di `@ai-rpg-engine/content-schema` (`ambush`, `patrol`, `horde`, `duel`), preservando `worldforge-type:<original>` su `tags[]` e registrando una voce di fedeltà `approximated` (`encounter-type-translated`), escludendo gli ancoraggi `hazard` e `discovery` dal pacchetto con una voce di fedeltà `dropped` (`encounter-type-dropped`) e rifiutando comunque le stringhe personalizzate non mappate per nome.

| World Forge `encounterType` | Output AI RPG `ContentPack` | Fedeltà e tag |
|---|---|---|
| `boss` | `duel` | `approximated`, `worldforge-type:boss` |
| `beast`, `haunt`, `caravan-raid` | `ambush` | `approximated`, `worldforge-type:<original>` |
| `pirate` | `patrol` | `approximated`, `worldforge-type:pirate` |
| `boarding`, `brawl` | `horde` | `approximated`, `worldforge-type:<original>` |
| `hazard`, `discovery` | omesso da `ContentPack.encounterAnchors` | `dropped` |
| `ambush`, `patrol`, `horde`, `duel` | invariato | invariato, nessuna voce di fedeltà |
| qualsiasi altra stringa personalizzata | rifiutato (`exportToEngine` restituisce `success: false` insieme a `listAiRpgEncounterBlockers`, uscita CLI 1) | bloccato |

- **ID degli oratori del dialogo nell'esportazione AI RPG:** `@world-forge/export-ai-rpg` rifiuta le voci `dialogues[].speakers` non risolte per nome (`exportToEngine` restituisce `success: false` con `speakerBlockers` insieme a `listAiRpgDialogueSpeakerBlockers`, la finestra modale di esportazione viene bloccata, l'interfaccia a riga di comando termina con codice `1`), indicando sia l'ID del dialogo che l'oratore non risolto. Un nodo con `speaker: ''` viene popolato solo dall'unico oratore elencato nel dialogo quando ogni entità che contiene quel dialogo (`dialogueId`) è l'oratore elencato o nessuna entità lo contiene; viene rifiutato per ID del dialogo, ID del nodo e ID dell'entità portante quando una qualsiasi entità portante è un'entità diversa e viene rifiutato per ID del dialogo e ID del nodo quando `dialogues[].speakers` ha zero o più voci. Gli oratori dei nodi non vuoti vengono esportati invariati.

Richiede `ai-rpg-engine` `^4.0.0`.

**Lacune note rispetto a AI RPG Engine 4.0.0** (da un test di avvio del 2026-11-25). L'esportazione di questa versione dell'esempio Chapel Threshold viene caricata nell'engine pubblicato e il passaggio tra le sue zone funziona. Queste parti non sono ancora attive:

- **Uscite controllate.** Il motore si muove solo lungo `zones[].neighbors`. Elimina `zones[].exits` e le `connections` del pacchetto quando carica il pacchetto, quindi un'area che si raggiunge solo attraverso un'uscita controllata non può essere raggiunta da lì. Nell'esempio, si tratta della cripta e dell'incontro al suo interno.
- **Profili di comportamento personalizzati.** I `validate` e `sidecar` di AI RPG Engine 4.0 rifiutano, per impostazione predefinita (`--unresolved-ai-profile fail`), un `aiProfile` che non conoscono. Questo deriva dalla CLI 4.0 del motore, non dal test di avvio, che utilizzava solo profili predefiniti. Questo esportatore scrive un profilo predefinito per ogni ruolo, quindi le sue esportazioni vengono caricate. Un'entità a cui si assegna un `ai.profileId` personalizzato necessita di un host che registri tale profilo, oppure `--unresolved-ai-profile warn`.
- **Dialoghi tramite il file ausiliario.** Il file ausiliario del motore elimina i dialoghi quando carica il pacchetto. Nel test di avvio, questi venivano riprodotti solo tramite la ricetta di avvio JSON integrata nel motore, con il controllo del caricamento disattivato; con il controllo attivato, la ricetta rifiutava il pacchetto, perché il manifesto elencava moduli che la ricetta non registra e l'aggiunta di un giocatore modificava l'hash del contenuto.
- **Altri dati del pacchetto.** Il motore elimina questi dati quando carica il pacchetto e assegna a ciascuno di essi un nome che ne indica la ragione: descrizioni e pericoli delle aree, presenza delle fazioni, punti critici di pressione, punti di generazione, modello del giocatore, tabelle di bottino, punti di riferimento, strati e collegamenti tra strati, transizioni, stazioni di creazione, nodi di mercato, edifici, hub, fortezze, catalogo di costruzione e alberi di progressione.

### Il contratto di disegno

Un mondo può anche specificare come un client dovrebbe **disegnarlo**. `WorldProject.presentation` è opzionale e additivo: la maggior parte dei mondi non ne hanno e non vengono penalizzati per questo, e contiene la vista dimetrica, l'impronta della tessera, una cella di ancoraggio della zona e una piastra del pavimento per zona e una riga di occupazione per ogni attore.

Esiste perché un mondo 2.5D è descritto da tre griglie contemporaneamente e l'esportazione converte tra **nessuna** di esse:

| Griglia | Unità | Proprietario | Hash |
|---|---|---|---|
| Occupazione simulata | ID zona | l'engine `WorldState` | sì, autorevole |
| Cella dimetrica | diamante 256x128, estensione 3 | la vista del client, tramite `presentation` | mai |
| Cartesiano di Forge | `gridX` / `gridY` | l'editor e il Godot `.tscn` | mai |

Una cella dimetrica non deriva mai da `gridX`/`gridY` e la scala della sandbox salta il blocco per nome, quindi una cella di diamante assoluta non può essere moltiplicata accidentalmente. La simulazione vince sempre una disputa su quale stanza si trova una persona; `presentationAdvisories()` lo dice ad alta voce, `exportToGodot` lo segnala su `warnings[]` e il percorso di fissaggio della scena può renderlo fatale con `--strict`.

Il blocco si sposta sul `pack.json` del fissaggio della scena di Godot. **Non** si sposta sul percorso `export-ai-rpg`: l'engine `ContentPack` non ha uno slot additivo e il suo caricatore è rigoroso, e la tabella di esportazione misurata lo segnala come eliminato lì, piuttosto che suggerire il contrario.

## Sicurezza

- **Dati toccati:** file di progetto sul disco locale (JSON creato dall'utente), nessun archivio sul server
- **Dati NON toccati:** nessun telemetria, nessuna analisi, nessuna richiesta di rete oltre al server di sviluppo locale
- **Autorizzazioni:** nessuna chiave API, nessun segreto, nessuna credenziale
- **Nessun segreto, token o credenziale nel codice sorgente**

## Licenza

MIT

---

Creato da [MCP Tool Shop](https://mcp-tool-shop.github.io/)
