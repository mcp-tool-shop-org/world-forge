<p align="center">
  <a href="README.ja.md">日本語</a> | <a href="README.zh.md">中文</a> | <a href="README.md">English</a> | <a href="README.fr.md">Français</a> | <a href="README.hi.md">हिन्दी</a> | <a href="README.it.md">Italiano</a> | <a href="README.pt-BR.md">Português (BR)</a>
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

## Arquitectura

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

## Guía de inicio rápido

### Entorno de desarrollo sin instalación

- **En el navegador (GitHub páginas):** [**Iniciar el entorno de desarrollo en el navegador**](https://mcp-tool-shop-org.github.io/world-forge/app/) — se ejecuta 100% en el lado del cliente con *The Chapel Threshold* y kits de inicio listos con un solo clic.
- **CLI local (`npx`):**

```bash
npx @world-forge/editor
# or customize host/port:
npx @world-forge/editor --port 4173 --no-open
```

### Desarrollo en un monorepositorio

```bash
npm install
npm run build
npm run dev --workspace=packages/editor
```

Abra `http://localhost:5173` para iniciar el servidor de desarrollo Vite local.

### Flujo de trabajo del editor

1. **Elija un modo:** mazmorra, distrito, mundo, océano, espacio, interior o naturaleza, para establecer los valores predeterminados de la cuadrícula y el vocabulario de conexión.
2. **Comience con un kit:** elija un kit de inicio o una plantilla de género del Administrador de plantillas, o comience con un proyecto en blanco.
3. **Pinte zonas:** arrastre sobre el lienzo para crear zonas, conéctelas y asígneles distritos.
4. **Coloque entidades:** agregue PNJ, enemigos, comerciantes, encuentros y objetos a las zonas.
5. **Revise:** abra la pestaña de revisión para ver el estado de salud, la descripción general del contenido y la exportación resumida (Markdown/JSON).
6. **Exporte:** abra el modal de exportación para inspeccionar la preparación por destino (el cuadro muestra el peor estado de los tres destinos: rojo cuando está bloqueado, ámbar con las advertencias enumeradas, incluidas las traducciones y los descartes de tipos de encuentro, así como las entidades faltantes, sin conexiones en los proyectos de múltiples zonas, plantilla de jugador faltante o configuración de elevación o paralaje faltante de UE5, y verde cuando está listo y no hay nada que informar), configure las opciones de destino y luego descargue los paquetes de AI RPG Engine, UE5 o Godot 4. Los recibos posteriores a la exportación se acumulan con detalles de tamaño, recuento y fidelidad. También: paquetes de proyectos (.wfproject.json) y resúmenes de revisión.

### Exportación mediante CLI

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

### Servidor MCP (`@world-forge/mcp`)

Ejecute World Forge como un servidor stdio puro en memoria [Protocolo de contexto de modelo (MCP)](https://modelcontextprotocol.io/) (sin escrituras en disco, sin ejecución de shell, sin acceso a la red):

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

O ejecútelo desde un clon de espacio de trabajo con `npm run mcp`.

## Paquetes

### @world-forge/schema

Tipos TypeScript y validación principales para la creación de mundos.

- **Tipos espaciales:** `WorldMap`, `Zone`, `ZoneConnection`, `District`, `Landmark`, `SpawnPoint`, `EncounterAnchor`, `FactionPresence`, `PressureHotspot`
- **Tipos de contenido:** `EntityPlacement`, `ItemPlacement`, `DialogueDefinition`, `PlayerTemplate`, `BuildCatalogDefinition`, `ProgressionTreeDefinition`
- **Capas visuales:** `AssetEntry`, `AssetPack`, `Tileset`, `TileLayer`, `PropDefinition`, `PropPlacement`, `AmbientLayer`
- **Ciudad + estructuras:** `MarketNode`, `CraftingStation`, `Building`, `Hub`, `Stronghold`
- **Modelado del mundo:** `Stratum` + `StratumLink` (capas verticales), `HazardDefinition` (unión de efectos tipados), `ZoneEntryGate` + operandos de estado de fiesta `SpawnCondition` (`party-level`, `party-size`, `item`, `flag`, `member`, `class`)
- **Sistema de modo:** `AuthoringMode` (7 modos), perfiles de cuadrícula/conexión/validación específicos del modo
- **Presentación:** opcional `WorldPresentation` en `WorldProject`: vista dimétrica, huella de mosaico, celdas de anclaje de zona, planos de piso y una fila de ocupación por actor. `presentationAdvisories()` ejecuta ocho reglas de asesoramiento sobre ella, incluida la que importa: una persona dibujada en una habitación, la simulación la coloca fuera de ella.
- **Validación:** `validateProject()` (89 comprobaciones estructurales con búsquedas O(n) basadas en mapas, `warningCount`), `advisoryValidation()` (sugerencias específicas del modo, integridad de los metadatos, nomenclatura de los activos). Se acepta el JSON v4.0 que omite los arreglos requeridos más adelante después de `normalizeProjectShape()` / `stampProjectSchemaVersion()`.
- **Uniones cerradas en el conjunto:** `VALID_CONNECTION_KINDS`, `VALID_ASSET_KINDS`, `VALID_ENTITY_ROLES`, `VALID_ITEM_SLOTS` y el resto de los conjuntos `VALID_*` se exportan desde `@world-forge/schema`.
- **Envolventes de cable, revisiones, parches y fragmentos:** códecs sin dependencias `.wfproject.json` (`ProjectBundle`) y `.wfkit.json` (`KitBundleCore`), `classifyWorldForgeEnvelope()` / `unwrapWorldProjectEnvelope()` / `hasWorldProjectEvidence()`, sincronización segura para el navegador SHA-256 `computeWorldRevision()` y `diffWorldProjects()`, transaccional `applyWorldOperations()` (con concurrencia optimista opcional `expectedRevision`) y `getWorldSlice()`.
- **Utilidades:** `assembleSceneData()` (enlaces visuales con detección de activos faltantes), `scanDependencies()` (análisis del gráfico de referencias), `buildReviewSnapshot()` (clasificación de la salud)

### @world-forge/export-unreal

Convierte un `WorldProject` en un paquete de contenido de Unreal Engine 5 optimizado para juegos 2.5D.

- **Salida:** `pack.json`, JSON de activos de datos primarios por zona y por distrito, manifiesto de generación de actores agrupados, sugerencias de transmisión de niveles por conexión, sugerencias de celdas de partición mundial y un informe de fidelidad estructurado.
- **Campos 2.5D:** `Zone.elevation`, `elevationRange`, `parallaxLayers`, `skylineRef` se conservan y se convierten en coordenadas UE cm / Z-up.
- **Transformación de coordenadas:** funciones puras (`pixelsToUnrealCm`, `elevationToZ`, `worldForgeToUnrealAxis`, `gridToUnrealAxis`). La escala mundial predeterminada es 1 mosaico = 100 cm.
- **Importación y migraciones de ciclo completo:** `importFromUnreal` reconstruye un WorldProject a partir de un paquete de Unreal, respaldado por `migrateUnrealPack` (`UNREAL_PACK_FORMAT_VERSION` `1.4.0`, migrando `1.0.0`–`1.4.0`) y HISM de accesorios/mosaicos opcional `InstancingHints`; los datos solo para el juego (diálogos, progreso, construcciones) se marcan como eliminados en el informe de fidelidad.
- **CLI:** `world-forge-export-unreal` con `--out`, `--watch`, `--sign`, `--verify`, `--summary`, `--diff`, `--tile-size-cm`, `--validate-only`, `--strict`, `--verbose`.

### @world-forge/export-godot

Convierte un `WorldProject` en un paquete de contenido de Godot 4 con texto de escena `.tscn`.

- **Salida:** una raíz de proyecto de Godot 4: `project.godot`, `world.tscn` (ExtResource `.tres`), texturas copiadas en `assets/`, `scripts/player.gd`, más `pack.json` y `fidelity.json`
- **CLI:** `world-forge-export-godot` con `--out`, `--watch`, `--validate-only`, `--strict`, `--include-world-tscn` / `--no-world-tscn`
- **Escena jugable:** `buildWorldScene()` emite una `.tscn` navegable: colisión `StaticBody2D` por zona + `NavigationRegion2D`, un `Camera2D` enmarcado, un `CharacterBody2D` de jugador y ordenación y profundidad `z_index`.
- **Mosaicos + interiores:** `TileMapLayer` + `TileSet` (`tile_map_data` horneado para conjuntos de mosaicos de imagen), colisión de pared por celda `StaticBody2D` y colocación de accesorios `Node2D`
- **Ciudad:** mercados + estaciones de artesanía y edificios (huellas `StaticBody2D`) / centros / fortalezas como marcadores de posición `Node2D`, todos los cuales llevan sus datos como metadatos
- **Modelado del mundo:** estratos verticales (bandas `z_index` por zona + `StratumLink` conectores), peligros tipados como regiones `Area2D` y metadatos de entrada de zona
- **Informes de fidelidad:** seguimiento estructurado de datos sin pérdidas, aproximados y eliminados, verificados con el motor real de Godot 4 (humo sin conexión, 36 aserciones)
- **Asesoramiento de presentación:** un bloque `presentation` creado se transmite sin cambios y sus asesoramientos se aplican a `warnings[]`, por lo que una discrepancia de dibujo/simulación es un hallazgo de exportación en lugar de una sorpresa en la pantalla
- **Versión del formato:** `GODOT_PACK_FORMAT_VERSION` 1.1.0 (`files`, `zoneGates`, `migrateGodotPack`)

### @world-forge/export-ai-rpg

Convierte un `WorldProject` en el formato `ContentPack` de ai-rpg-engine.

- **Exportación:** zonas, distritos, entidades, elementos, diálogos, plantilla de jugador, catálogo de construcciones, árboles de progreso, encuentros (traduciendo los tipos de encuentro de World Forge a los cuatro del motor), facciones, puntos calientes, manifiesto y metadatos del paquete
- **Importación:** 8 convertidores inversos reconstruyen un WorldProject a partir del JSON exportado; CLI `--import` / `--from-pack` escribe `world-project.json` (o stdout)
- **Informes de fidelidad y política semántica:** seguimiento estructurado de lo que fue sin pérdidas, aproximado o eliminado durante la conversión (`--out` escribe `fidelity.json` junto al paquete y `--profile debug` escribe `debug.json` sin contaminar `ContentPack`), más una política de 4 niveles `SemanticMappingPolicy` (`legacy` preestablecido predeterminado y `strict` que falla de forma segura en 7 ID de mapeo semántico) y Nodo `@world-forge/export-ai-rpg/conformance` (`checkContentPackConformance`, `--conformance`)
- **Detección de formato:** detecta automáticamente los formatos WorldProject, ExportResult, ContentPack y ProjectBundle
- **CLI:** `world-forge-export` con `--out`, `--watch`, `--import`, `--from-pack`, `--validate-only`, `--dry-run`, `--semantic-policy`, `--allow-approximation`, `--drop-approximation`, `--conformance`, `--strict` y `--verbose`

### @world-forge/mcp

Servidor stdio MCP puro en memoria (`world-forge-mcp` / `npx @world-forge/mcp`) que declara Zod v4 `outputSchema` + tipado `structuredContent` en cada herramienta. Envía 7 herramientas solo de lectura sin estado de forma predeterminada (`readOnlyHint: true`, `destructiveHint: false`, `idempotentHint: true`, `openWorldHint: false`):

- **`create_starter_world`** — crea un esquema válido y prepara un `WorldProject` JSON con tres exportadores (con SHA-256 `revision`) para cualquier modo de creación (`dungeon`, `overworld`/`world`, `space`, `wilderness`, `ocean`, `district`, `interior`).
- **`validate_world`** — valida un `WorldProject` (o `ProjectBundle`) JSON mediante `@world-forge/schema` (`validateProject`), con errores estructurados, advertencias informativas/de presentación y un resumen del estado.
- **`inspect_world`** — resume `schemaVersion`, `revision`, la creación `mode`, los recuentos y los ID en zonas/distritos/conexiones/entidades/encuentros/diálogos/regiones, y la preparación para la exportación por objetivo.
- **`list_export_targets`** — informa sobre los objetivos admitidos (`ai-rpg`, `godot`, `unreal`), las versiones de paquetes/formatos, las capacidades y las formas de los artefactos.
- **`export_world`** — compila un `WorldProject` JSON puramente en memoria para `ai-rpg`, `godot` o `unreal`, admitiendo `responseMode` (`full | files | pack | summary`) y RPG con IA `semanticPolicy`.
- **`migrate_unreal_pack`** — migra un `UnrealContentPack` JSON en memoria a `1.4.0` mediante `migrateUnrealPack`.
- **`diff_unreal_packs`** — compara dos objetos `UnrealContentPack` JSON en memoria mediante `diffPacks`.

Pase `--workspace` (`createWorldForgeMcpServer({ workspace: true })`) para habilitar 6 herramientas de sesión en memoria con límites (`open_world`, `get_world_slice`, `apply_world_operations`, `diff_workspace`, `export_workspace`, `close_workspace`; hasta 16 espacios de trabajo LRU, con cero E/S de disco/subproceso/red).

### @world-forge/renderer-2d

Renderizador 2D basado en PixiJS: ventana con desplazamiento/zoom, superposiciones de zona con coloración de distrito, flechas de conexión, iconos de entidad por rol, capas de mosaicos y un minimapa.

Diseñado intencionalmente como un visor 2D minimalista y ligero que se puede integrar fácilmente PixiJS v8 para que los usuarios externos puedan integrar datos de World Forge en su propia PixiJS aplicación (la paralaje 2.5D, el horizonte y los flujos de trabajo de creación permanecen en `@world-forge/editor` y en los exportadores del motor). **El editor no lo utiliza**; el lienzo del editor es una implementación Canvas2D directa, por lo que las funciones de minimapa y ventana de visualización que se enumeran a continuación para el editor son propias de este y no de este paquete.

### @world-forge/editor

Aplicación web React 19 + Vite con gestión de estado de Zustand, deshacer/rehacer con etiquetas de acción, guardado automático (intervalo de 30 segundos, historial de 3 versiones, recuperación en caso de fallo), protecciones de estado "sucio" en todos los caminos de carga del proyecto, alternancia de temas claro/oscuro, trampas de enfoque modal y conmutación de herramientas controlada por teclado.

#### Pestañas del espacio de trabajo

| Pestaña | Propósito |
|-----|---------|
| Mapa | Edición de zonas/entidades/distritos en el lienzo 2D |
| Jugador | Plantilla de jugador con estadísticas, inventario, equipo, punto de aparición |
| Construcciones | Arquetipos, orígenes, rasgos, disciplinas, combinaciones |
| Árboles | Nodos de progresión con requisitos y efectos |
| Diálogo | Edición de nodos, enlace de opciones, plantillas iniciales, detección de referencias rotas |
| Objetos | Árbol jerárquico: distritos → zonas → entidades/puntos de referencia/puntos de aparición |
| Preajustes | Navegador de preajustes de región, encuentro y diseño de zona con fusión/reescritura |
| Activos | Biblioteca de activos con búsqueda filtrada por tipo, enlace de arrastrar a la zona, detección de elementos huérfanos, paquetes de activos |
| Problemas | Validación agrupada en vivo con navegación de clic para enfocar |
| Dependencias | Escáner de dependencias con botones de reparación en línea |
| Revisión | Panel de control de estado, resumen del contenido, exportación resumida |
| Guía | Lista de verificación de primer uso con referencia de teclas de acceso rápido (se muestra hasta que se descarta) |
| Importar | Informe de fidelidad para la última importación (se muestra después de una importación) |
| Diferencia | Diferencia semántica con respecto a la instantánea importada (se muestra después de una importación) |

#### Lienzo y edición

- **Herramientas** — 10 herramientas: seleccionar, pintar zona, conexión, colocar entidad, punto de referencia, punto de aparición, pintar mosaicos, colocar objeto, colocar encuentro, colocar objeto
- **Multiselección** — clic con Mayús., selección con el ratón, Ctrl+A; mover arrastrando con deshacer atómico
- **Alineación** — alineación de 6 vías (izquierda/derecha/arriba/abajo/centro horizontal/centro vertical) y distribución horizontal/vertical
- **Ajuste** — ajuste durante el arrastre a los bordes/centros de los objetos cercanos con líneas guía visuales
- **Redimensionar** — 8 controladores por zona con ajuste de borde, limitación del tamaño mínimo, vista previa en vivo
- **Duplicar** — Ctrl+D con ID, conexiones y asignaciones de distrito reasignados
- **Copiar/Pegar** — Ctrl+C / Ctrl+V con reasignación de ID y desplazamiento configurable
- **Ciclo de clics** — clics repetidos en la misma posición para recorrer los objetos superpuestos
- **Menú contextual** — clic derecho para 7 acciones sensibles al contexto (Editar propiedades cambia a la pestaña Mapa y expande la barra lateral derecha para el objeto seleccionado, incluidas las entidades, más eliminar, duplicar, etc.)
- **Vista previa de la conexión** — línea cian discontinua durante la colocación de la herramienta de conexión
- **Minimapa** — vista general de 200×150 (esquina inferior derecha), haga clic en un rectángulo de zona para seleccionar (o `Shift+Click` para alternar la multiselección) y centrar la cámara, o haga clic en el espacio vacío para saltar
- **Eliminación de la ventana** — solo se representan los objetos dentro de los límites visibles (margen de 64 píxeles)
- **Estadísticas de rendimiento** — alternar la superposición de FPS/recuento de objetos/tiempo de renderizado
- **Visibilidad por objeto** — ocultar/mostrar objetos individuales (persiste en localStorage)
- **Capas** — alternar la visibilidad (cuadrícula, conexiones, entidades, puntos de referencia, puntos de aparición, fondos, mosaicos, objetos, estructuras de la ciudad, ambiente, elevación; los objetos interactúan con la capa de objetos), más alternar el minimapa, el ajuste a objetos, las estadísticas de rendimiento y los diagnósticos del renderizador

#### Navegación y atajos

- **Viewport** — cámara de panorámica/zoom, zoom con la rueda del ratón (anclado al cursor), arrastrar con la barra espaciadora/botón central del ratón/clic derecho, ajuste al contenido cuando el lienzo abre por primera vez un proyecto con zonas (y a petición desde el panel de velocidad, mediante la función "Ajustar al contenido"), doble clic para centrar.
- **Search** — Ctrl+K abre una superposición para encontrar cualquier objeto por nombre/ID con coincidencia aproximada, navegación por teclado y historial de búsquedas recientes (localStorage).
- **Speed Panel** — presione `Q` (configurable en Opciones) con el puntero sobre el lienzo (o con el lienzo enfocado, anclado a la selección o al centro) o haga doble clic con el botón derecho para expandir el menú compacto de un solo clic en el lugar, convirtiéndolo en la paleta de comandos flotante, que presenta indicadores de ámbito de destino superpuestos cuando dos o más objetos visibles se encuentran debajo del puntero (`Tab`/`Shift+Tab` en una búsqueda vacía, `ArrowLeft`/`ArrowRight`, o haga clic, con `Canvas` como último, un contorno de resaltado del lienzo que no modifica y se borra al cerrar/`Esc`, y anuncios informativos de la región activa), una disposición fija de cuatro bandas al abrir (una fila opcional de **Quick Fix** por objeto que se muestra visualmente por encima de la Banda 1 cuando existen problemas en el objetivo; el resaltado aún comienza en la ranura 1 de la Banda 1, por lo que `Enter` al abrir ejecuta la ranura 1, el orden de `ArrowDown` no cambia y `Alt+1`–`Alt+5` nunca se desplazan; acceda a Quick Fix a través de `ArrowUp` desde la ranura 1 o haciendo clic; por encima de una plataforma de contexto fija por tipo de interacción, pines y macros copiables y reordenables, opciones de frecuencia recientes, y grupos de catálogo fijos), búsqueda jerárquica con sinónimos de RPG, iniciales, tolerancia a errores tipográficos, resaltado de caracteres, acciones explicadas `"Unavailable here"`, insignias de acceso directo o ubicación del editor en tiempo real, selectores multietapa en línea (`Quick Fix` reparaciones y navegación **Mostrar en Problemas/Dependencias/Revisión** almacenada en caché por estado del proyecto, `Assign District` con texto de filtro en línea `+ Create District`, `Apply Preset` con `Merge`/`Overwrite`, y `Place Encounter Here` con insignias de compatibilidad de exportación de RPG con IA en tiempo real; `Backspace` en un filtro o pasos de entrada vacíos, vuelve atrás), edición en línea de valores escalares activada por `Tab` para `Set Elevation`, selección espacial delegada al lienzo (`Connect From Here`, conexiones tipificadas con `Tab` para cambiar el tipo y `Shift+Click` para encadenar destinos, `Merge Zones` de una sola zona con `Shift+Click` para selección múltiple y búsqueda del nombre de la zona fuera de la pantalla, y `Esc` para cancelar, conservando la selección anterior intacta), anulación atómica de una sola entrada con etiquetas descriptivas, **Crear macro a partir de acciones recientes…** a partir de hasta 8 pasos reproducibles en la sesión con ejecución de macro atómica de una sola anulación y avisos de reemplazo de referencias faltantes en línea, y **Repetir la última acción aquí**.
- **Hotkeys** — 31 atajos de teclado, que incluyen cambio de herramienta (V/Z/C/E/L/S/T/O/N/I), `[`/`]` para cambiar de zona del lienzo, Enter (abre las propiedades en la pestaña Mapa y expande la barra lateral derecha), P (aplicar preajuste), Shift+P (guardar preajuste), Ctrl+C/V (copiar/pegar), ajuste con las flechas (Shift = 5×).
- **Accessibility** — trampas de enfoque modales con Escape para cerrar, etiquetas ARIA en todos los botones que solo tienen iconos, árbol de objetos navegable con el teclado, indicador de cambios anunciado por el lector de pantalla, soporte para `prefers-reduced-motion` y creación sin puntero de `+ New Zone`/`+ New Spawn` con entradas numéricas de geometría de cuadrícula `X`/`Y`/`W`/`H`. Las operaciones de arrastre del lienzo con el dedo (selección con el cuadro, cambio de tamaño del controlador, línea de conexión, panorámica) siguen siendo basadas en el puntero.

#### Importar y exportar

- **ContentPack** — exportación con conocimiento del objetivo a AI RPG Engine, Unreal Engine 5 o Godot 4 con insignias de preparación por objetivo, opciones configurables (tamaño de la tesela, prefijos de la escena, filtrado de paquetes) y recibos posteriores a la descarga.
- **Paquetes de proyecto** — archivos `.wfproject.json` portátiles con metadatos de procedencia e información de dependencias.
- **Paquetes de kit** — `.wfkit.json` exportación/importación con validación, manejo de colisiones y seguimiento de la procedencia.
- **Importar** — detecta automáticamente 4 formatos con informes de fidelidad estructurados.
- **Diff** — seguimiento de cambios semánticos desde la importación.
- **Vista previa de la escena** — composición HTML/CSS en línea de todos los enlaces visuales de la zona con miniaturas de imágenes en vivo y avisos de reparación de activos dañados o faltantes.

## Modos de creación

World Forge separa el **género** (fantasía, ciberpunk, pirata) del **modo** (mazmorra, océano, espacio). El género es el sabor; el modo es la escala. El modo rige los valores predeterminados de la cuadrícula, el vocabulario de las conexiones, las sugerencias de validación, la redacción de la guía y el filtrado de los preajustes.

| Modo | Cuadrícula | Tesela | Conexiones clave |
|------|------|------|-----------------|
| Mazmorra | 30×25 | 32 | puerta, escaleras, pasaje, secreto, peligro |
| Distrito/Ciudad | 50×40 | 32 | carretera, puerta, pasaje, portal |
| Región/Mundo | 80×60 | 48 | carretera, portal, pasaje |
| Océano/Mar | 60×50 | 48 | canal, ruta, portal, peligro |
| Espacio | 100×80 | 64 | acoplamiento, salto, pasaje, portal |
| Interior | 20×15 | 24 | puerta, escaleras, pasaje, secreto |
| Tierra salvaje | 60×50 | 48 | sendero, carretera, pasaje, peligro |

El modo se establece al crear un proyecto y se guarda como `mode?: AuthoringMode` en `WorldProject`. Cada modo proporciona **valores predeterminados inteligentes**: los tipos de conexión, los roles de las entidades, los nombres de las zonas y las sugerencias del panel de velocidad se adaptan automáticamente.

## Superficie de creación

### Estructura del mundo

- Zonas con diseño espacial, vecinos, salidas, iluminación, ruido, peligros y elementos interactivos.
- 12 tipos de conexión (pasaje, puerta, escalera, camino, portal, secreto, peligro, canal, ruta, muelle, teletransporte, sendero) con estilos visuales distintos, enrutamiento anclado a los bordes, flechas direccionales y estilos discontinuos condicionales.
- Distritos con control de facciones, perfiles económicos, controles deslizantes de métricas, etiquetas y etiquetas de nombre de distrito en los centroides de las zonas.
- Puntos de referencia (puntos de interés con nombre dentro de las zonas).
- Puntos de aparición, anclajes de encuentros (coloreado basado en el tipo), presencia de facciones y puntos críticos de presión.
- **Estratos verticales:** capas discretas (superficie/subterráneo/cielo, o pisos de un edificio) con orden definido, rango Z, visibilidad entre capas y conectores (escaleras/escaleras de mano/ascensores); las zonas se asignan a un estrato.
- **Peligros ambientales tipificados:** una biblioteca de peligros compartida (efectos de daño/estado/muerte instantánea/ignición, tiempo de activación, costo de movimiento del terreno, transitabilidad, bloqueo de la visión, condiciones climáticas) referenciada por zona.
- **Puertas de entrada de zona para grupos:** entrada de puerta basada en el estado del grupo (nivel/tamaño/objetos/indicadores/miembros/clases) como una puerta rígida o una puerta de advertencia con una razón de "mostrar la cerradura" definida.
- **Ocupación de presentación:** para clientes 2.5D: una vista dimétrica con una huella de mosaico y un rango, una celda de anclaje y una placa de piso opcional por zona, y una fila de ocupación (paquete de personajes, zona, celda, orientación) por actor, incluido el jugador.

### Contenido

- Colocación de entidades con estadísticas, recursos, perfiles de IA y metadatos personalizados.
- Colocación de objetos con ranura, rareza, modificadores de estadísticas y habilidades otorgadas.
- Árboles de diálogo con conversaciones ramificadas, condiciones y efectos.
- Anclajes de encuentros en el lienzo: marcadores de diamante rojo con tipos de jefe/emboscada/patrulla.

### Ciudad e Interiores

- Pintura de mosaicos: conjuntos de mosaicos basados en imágenes (división por fila/columna) con una alternativa de rectángulo de color, un pincel de arrastre, capas y "Sólido" de transitabilidad por mosaico para la colisión de paredes.
- Colocación de accesorios para interiores (paleta + renderizado en el lienzo), con una herramienta de colocación.
- Economía de la ciudad: nodos de mercado (categorías de suministro, modificador de precio, contrabando) y estaciones de creación (tipo de estación, recetas), editados por zona.
- Estructuras de la ciudad: edificios (huellas transitables con un enlace a la zona interior), centros (nodos de servicio y conectividad) y fortalezas (sedes de facciones fortificadas).

### Sistemas de Personajes

- Plantilla de jugador (estadísticas iniciales, inventario, equipo, punto de aparición).
- Catálogo de construcción (arquetipos, antecedentes, rasgos, disciplinas, títulos cruzados, relaciones).
- Árboles de progresión (nodos de habilidad/capacidad con requisitos y efectos).

### Activos

- Manifiesto de activos (retratos, sprites, fondos, iconos, conjuntos de mosaicos) con enlaces específicos del tipo.
- Paquetes de activos (agrupaciones con nombre y versión con metadatos de compatibilidad, tema, licencia).
- Vista previa de la escena (composición en línea de todos los enlaces visuales de la zona con detección de activos faltantes).

### Flujo de trabajo

- Conjuntos de ajustes predefinidos para regiones (9 integrados, filtrados por modo) y encuentros (10 integrados) con aplicación de fusión/reemplazo y funciones CRUD personalizadas para los ajustes predefinidos
- Kits de inicio (7 integrados, específicos para cada modo) con exportación/importación de kits (`.wfkit.json`), ajustes opcionales para el panel de velocidad y macros (`speedPanelPresets`) que se fusionan sin sobrescribir los ajustes predefinidos existentes del usuario, gestión de colisiones y seguimiento del origen
- Fusión de zonas desde el panel de velocidad (incluida la selección interactiva de zonas en el lienzo cuando se seleccionan menos de 2 zonas)
- Plantillas de diseño (`Presets → Layouts`), plantillas de inicio de diálogo (`Dialogue → From Template…`), colocación por lotes de entidades (`Entity Properties → Batch Place…` en patrones de cuadrícula/aleatorio/círculo) y enlace de fondo mediante arrastrar y soltar (`Assets → Canvas`)
- Guardado automático reforzado con un intervalo de 30 segundos, restauración de 3 entradas en el historial de recuperación, detección de colisiones entre pestañas y descarga del archivo JSON original
- Búsqueda con Ctrl+K en todos los tipos de objetos con coincidencia aproximada e historial reciente
- Paleta de comandos del panel de velocidad con indicadores de ámbito de destino superpuestos (`Tab`/`Shift+Tab` en búsquedas vacías, resaltado del lienzo que no modifica, y anuncios discretos en la región activa), conjuntos de contexto fijos (y fila de **corrección rápida** contextual cuando existen problemas en el objeto seleccionado), favoritos reorganizables copiados, ajustes recientes de frecuencia con decaimiento exponencial que se pueden activar/desactivar, grupos de catálogo fijos, búsqueda jerárquica de sinónimos/errores tipográficos para juegos de rol, indicadores de enlace de teclas en tiempo real, macros parametrizadas y de acciones recientes (`Create Macro from Recent Actions…` con una única anulación atómica y mensajes de sustitución de ID faltantes), grupos personalizados, sugerencias de modo, entradas en línea de varios pasos e entradas de `Tab`, selección espacial del lienzo con filtro de zona fuera de la pantalla y ciclo de tipo de conexión `Tab`, avisos de exportación de juegos de rol con IA, anulación atómica descriptiva y **repetir la última acción aquí** (`wf.speedPanel.v2`)
- 29 atajos de teclado centralizados (incluidas 10 teclas para cambiar de herramienta)
- Editor de metadatos del proyecto (autor, licencia, categoría, etiquetas)
- Estadísticas de revisión (distribución de roles, tipos de conexión, tipos de encuentro, zonas por distrito)
- Exportación a ContentPack JSON, paquetes de proyecto y resúmenes de revisión
- Importación desde 4 formatos con informes de fidelidad estructurados, sugerencias de reparación y seguimiento de diferencias semánticas

Consulte [`dogfood/WALKTHROUGH.md`](dogfood/WALKTHROUGH.md) para el protocolo de enlace de exportación de Chapel Threshold que prueba la superficie actual.

## Directorio de Pruebas Internas

El directorio `dogfood/` contiene un conjunto de pruebas de integración que ejercita todo el flujo de trabajo de creación a exportación fuera de las pruebas unitarias. El ejemplo de Chapel Threshold (`chapel-threshold.ts`) construye un proyecto de mundo pequeño pero completo, lo ejecuta a través de la exportación y escribe la salida en `dogfood/output/`. Esto demuestra que los tipos de esquema, la validación y el flujo de trabajo de exportación funcionan de extremo a extremo con datos reales, no solo con simulacros aislados.

## Compatibilidad con el Motor

Las exportaciones tienen como objetivo tres motores:

- **[ai-rpg-engine](https://github.com/mcp-tool-shop-org/ai-rpg-engine)** — Formato ContentPack: el entorno de ejecución de simulación determinista que carga un paquete exportado y ejecuta el mundo.
- **Unreal Engine 5:** paquete de contenido compatible con 2.5D con activos de datos primarios, manifiestos de aparición de actores y sugerencias de partición mundial.
- **Godot 4:** generación de escenas `.tscn` con recursos de zona, enlaces de navegación y manifiestos de entidades.

### El contrato de contenido de Forge → Engine

Un exportador en funcionamiento no es lo mismo que un mundo que se inicia. v4.6.0 cierra esa brecha para la vía de AI RPG Engine, y —de manera más útil— convierte la brecha restante en un número en lugar de una suposición.

- **Una tabla de exportación medida** (`docs/c0-alignment/`): un recorrido de diferencias por la ruta de las hojas que examina cada campo creado y registra cuáles llegan realmente al entorno de ejecución. Se genera, se incluye y se verifica en cada ejecución de prueba, por lo que "lo que sobrevive a la exportación" puede ser auditado en lugar de simplemente afirmado.
- **Un manifiesto honesto:** el paquete emitido contiene un rango de versiones semánticas de motor real, identificadores de módulos reales, un hash de contenido y condiciones de salida compiladas. Los identificadores de módulos están restringidos al contenido real: un paquete sin estaciones de fabricación ya no reclama el módulo de fabricación.
- **Las referencias del vocabulario espacial se cruzan:** las ubicaciones por entidad con condiciones de generación compiladas, peligros tipificados, puertas de entrada y descriptores de escena llegan al paquete de contenido del motor, no solo al esquema.
- **El informe de fidelidad se mantiene en el contrato:** cada canal informa qué fue sin pérdidas, aproximado o eliminado. Cuando un campo no puede pasar, la exportación lo indica; no tiene éxito silenciosamente.
- **Puerta de muestra del registro** (`packages/editor/src/__tests__/sample-gate.test.ts`): carga dinámicamente cada entrada de `SAMPLE_WORLDS`, `BUILTIN_KITS`, `GENRE_TEMPLATES` y `MODE_STARTERS`, afirmando la carga del almacén, `validateProject()`, que la exportación de AI RPG tiene éxito con cero bloqueos de encuentros (`exportToEngine` + `listAiRpgEncounterBlockers`), validación completa de `@ai-rpg-engine/content-schema` (`validateGameContent` y `loadContent`) y exportaciones de Unreal Engine 5 (`exportToUnreal`) y Godot 4 (`exportToGodot`).
- **Traducción del tipo de encuentro en la exportación de AI RPG:** solo el exportador de AI RPG traduce los tipos de encuentro creados de World Forge a los cuatro de `@ai-rpg-engine/content-schema` (`ambush`, `patrol`, `horde`, `duel`), conservando `worldforge-type:<original>` en `tags[]` y registrando una entrada de fidelidad de `approximated` (`encounter-type-translated`), dejando los anclajes de `hazard` y `discovery` fuera del paquete con una entrada de fidelidad de `dropped` (`encounter-type-dropped`) y aún así rechazando las cadenas personalizadas no mapeadas por su nombre:

| World Forge `encounterType` | Salida de AI RPG `ContentPack` | Fidelidad y etiqueta |
|---|---|---|
| `boss` | `duel` | `approximated`, `worldforge-type:boss` |
| `beast`, `haunt`, `caravan-raid` | `ambush` | `approximated`, `worldforge-type:<original>` |
| `pirate` | `patrol` | `approximated`, `worldforge-type:pirate` |
| `boarding`, `brawl` | `horde` | `approximated`, `worldforge-type:<original>` |
| `hazard`, `discovery` | omitido de `ContentPack.encounterAnchors` | `dropped` |
| `ambush`, `patrol`, `horde`, `duel` | sin cambios | sin cambios, sin entrada de fidelidad |
| cualquier otra cadena personalizada | rechazado (`exportToEngine` devuelve `success: false` junto con `listAiRpgEncounterBlockers`, salida de la CLI 1) | bloqueado |

- **Identificadores de oradores de diálogo en la exportación del juego de rol de IA:** `@world-forge/export-ai-rpg` rechaza las entradas de `dialogues[].speakers` no resueltas por nombre (`exportToEngine` devuelve `success: false` con `speakerBlockers` junto con `listAiRpgDialogueSpeakerBlockers`, el modal de exportación bloqueado, la salida de la CLI `1`), nombrando tanto el identificador de diálogo como el orador no resuelto. Un nodo con `speaker: ''` se completa a partir del único orador listado del diálogo solo cuando cada entidad que contiene ese diálogo (`dialogueId`) es ese orador listado o ninguna entidad lo contiene; se rechaza por el identificador de diálogo, el identificador de nodo y el identificador de entidad portadora cuando cualquier portador es una entidad diferente, y se rechaza por el identificador de diálogo y el identificador de nodo cuando `dialogues[].speakers` tiene cero o múltiples entradas. Los oradores de nodo no vacíos se exportan sin cambios.

Requiere `ai-rpg-engine` `^4.0.0`.

**Limitaciones conocidas en comparación con AI RPG Engine 4.0.0** (a partir de una prueba de inicio el 25 de noviembre de 2026). La exportación de esta versión de la muestra Chapel Threshold se carga en el motor publicado, y moverse entre sus zonas funciona. Estas partes aún no se muestran en el juego:

- **Salidas restringidas:** el motor solo se mueve a lo largo de `zones[].neighbors`. Elimina `zones[].exits` y el `connections` del paquete cuando lo carga, por lo que una zona a la que solo se puede llegar a través de una salida restringida no se puede ingresar allí. En la muestra, esa es la cripta y el encuentro en su interior.
- **Perfiles de comportamiento personalizados:** los `validate` y `sidecar` de AI RPG Engine 4.0 rechazan un `aiProfile` que no conocen, de forma predeterminada (`--unresolved-ai-profile fail`). Esto proviene de la CLI 4.0 del motor, no de la prueba de inicio, que solo utilizó perfiles integrados. Este exportador escribe un perfil integrado para cada rol, por lo que sus exportaciones se cargan. Una entidad a la que le asignas un `ai.profileId` personalizado necesita un host que registre ese perfil, o `--unresolved-ai-profile warn`.
- **Diálogos a través del archivo adjunto:** el archivo adjunto del motor elimina los diálogos cuando carga el paquete. En la prueba de inicio, solo se reproducían a través de la receta de inicio JSON en proceso del motor con su puerta de carga desactivada; con la puerta activada, la receta rechazó el paquete, porque el manifiesto enumera los módulos que la receta no registra y agregar un jugador cambió el hash de contenido.
- **Otros datos del paquete:** el motor los elimina cuando carga el paquete y nombra cada uno con su motivo: descripciones y peligros de la zona, presencia de facciones, puntos críticos de presión, puntos de generación, la plantilla del jugador, tablas de botín, puntos de referencia, estratos y enlaces de estratos, transiciones, estaciones de fabricación, nodos de mercado, edificios, centros, fortalezas, el catálogo de construcción y los árboles de progresión.

### El contrato de dibujo

Un mundo también puede indicar cómo un cliente debe **dibujarlo**. `WorldProject.presentation` es opcional y aditivo; la mayoría de los mundos no tienen ninguno y nunca se ven penalizados por ello, y contiene la vista dimétrica, la huella de la baldosa, una celda de anclaje de zona y una placa de piso por zona, y una fila de ocupación por actor.

Existe porque un mundo 2.5D se describe mediante tres cuadrículas a la vez, y la exportación convierte entre **ninguna** de ellas:

| Cuadrícula | Unidad | Propietario | Hash |
|---|---|---|---|
| Ocupación simulada | ID de zona | el `WorldState` del motor | sí, autoritativo |
| Celda dimétrica | Diamante de 256x128, expansión 3 | la vista del cliente, a través de `presentation` | nunca |
| Cartesiano de Forge | `gridX` / `gridY` | el editor y el Godot `.tscn` | nunca |

Una celda dimétrica nunca se deriva de `gridX`/`gridY`, y la escala del sandbox omite el bloque por su nombre para que una celda de diamante absoluta no se multiplique accidentalmente. La simulación siempre gana una disputa sobre en qué habitación se encuentra una persona; `presentationAdvisories()` lo dice en voz alta, `exportToGodot` lo informa en `warnings[]` y el canal de accesorios de escenario puede hacerlo fatal con `--strict`.

El bloque viaja en el `pack.json` del accesorio de escenario de Godot. **No** viaja por el canal `export-ai-rpg`; el `ContentPack` del motor no tiene una ranura aditiva y su cargador es estricto, y la tabla de exportación medida lo informa como eliminado allí en lugar de implicar lo contrario.

## Seguridad

- **Datos afectados:** archivos de proyecto en el disco local (JSON creado por el usuario), sin almacenamiento en el servidor
- **Datos NO afectados:** sin telemetría, sin análisis, sin solicitudes de red más allá del servidor de desarrollo local
- **Permisos:** sin claves API, sin secretos, sin credenciales
- **No hay secretos, tokens ni credenciales en el código fuente**

## Licencia

MIT

---

Creado por [MCP Tool Shop](https://mcp-tool-shop.github.io/)
