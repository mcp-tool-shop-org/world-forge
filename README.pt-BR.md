<p align="center">
  <a href="README.ja.md">日本語</a> | <a href="README.zh.md">中文</a> | <a href="README.es.md">Español</a> | <a href="README.fr.md">Français</a> | <a href="README.hi.md">हिन्दी</a> | <a href="README.it.md">Italiano</a> | <a href="README.md">English</a>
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

## Arquitetura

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

## Guia de Início Rápido

### Studio sem instalação

- **No Navegador (GitHub Páginas):** [**Iniciar o Studio no Navegador**](https://mcp-tool-shop-org.github.io/world-forge/app/) — executa 100% no lado do cliente com *The Chapel Threshold* e Kits de Início prontos com um único clique.
- **CLI Local (`npx`):**

```bash
npx @world-forge/editor
# or customize host/port:
npx @world-forge/editor --port 4173 --no-open
```

### Desenvolvimento Monorepo

```bash
npm install
npm run build
npm run dev --workspace=packages/editor
```

Abra `http://localhost:5173` para iniciar o servidor de desenvolvimento Vite local.

### Fluxo de Trabalho do Editor

1. **Escolha um modo** — masmorra, distrito, mundo, oceano, espaço, interior ou região selvagem — para definir as configurações padrão da grade e o vocabulário de conexão.
2. **Comece com um kit** — escolha um kit inicial ou um modelo de gênero no Gerenciador de Modelos, ou comece com um projeto em branco.
3. **Pinte as zonas** — arraste o cursor na tela para criar zonas, conecte-as e atribua distritos.
4. **Coloque entidades** — adicione NPCs, inimigos, comerciantes, encontros e itens nas zonas.
5. **Revise** — abra a guia de revisão para verificar o status de saúde, a visão geral do conteúdo e exportar um resumo (Markdown/JSON).
6. **Exporte** — abra o modal de exportação para verificar o status de cada destino (a caixa mostra o pior estado entre todos os três destinos: vermelho quando bloqueado, amarelo com avisos listados — incluindo traduções e descartes de tipos de encontro, bem como posicionamentos de entidades ausentes, sem conexões em projetos de várias zonas, modelo de jogador ausente ou configurações de elevação ou paralaxe ausentes em UE5 — e verde quando estiver pronto, sem nada para relatar), configure as opções de destino e, em seguida, baixe o AI RPG Engine, UE5 ou os pacotes do Godot 4. Os recibos pós-exportação são agrupados por tamanho, contagem e detalhes de fidelidade. Também: pacotes de projeto (.wfproject.json) e resumos de revisão.

### Exportação via CLI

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

Execute o World Forge como um servidor stdio [Protocolo de Contexto de Modelo (MCP)](https://modelcontextprotocol.io/) puramente em memória (sem gravações em disco, sem execução de shell, sem acesso à rede):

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

Ou execute a partir de um clone de espaço de trabalho com `npm run mcp`.

## Pacotes

### @world-forge/schema

Tipos e validação TypeScript principais para a criação de mundos.

- **Tipos espaciais** — `WorldMap`, `Zone`, `ZoneConnection`, `District`, `Landmark`, `SpawnPoint`, `EncounterAnchor`, `FactionPresence`, `PressureHotspot`
- **Tipos de conteúdo** — `EntityPlacement`, `ItemPlacement`, `DialogueDefinition`, `PlayerTemplate`, `BuildCatalogDefinition`, `ProgressionTreeDefinition`
- **Camadas visuais** — `AssetEntry`, `AssetPack`, `Tileset`, `TileLayer`, `PropDefinition`, `PropPlacement`, `AmbientLayer`
- **Cidade + estruturas** — `MarketNode`, `CraftingStation`, `Building`, `Hub`, `Stronghold`
- **Modelagem de mundo** — `Stratum` + `StratumLink` (camadas verticais), `HazardDefinition` (união de efeitos tipados), `ZoneEntryGate` + operandos de estado de festa `SpawnCondition` (`party-level`, `party-size`, `item`, `flag`, `member`, `class`)
- **Sistema de modo** — `AuthoringMode` (7 modos), perfis de grade/conexão/validação específicos do modo
- **Apresentação** — opcional `WorldPresentation` em `WorldProject`: vista dimétrica, área de cobertura do tile, células de âncora de zona, placas de piso e uma linha de ocupação por ator. `presentationAdvisories()` executa oito regras de aconselhamento sobre ele, incluindo a que importa — uma pessoa desenhada em uma sala, a simulação a coloca fora dela.
- **Validação** — `validateProject()` (89 verificações estruturais com pesquisas O(n) baseadas em mapa, `warningCount`), `advisoryValidation()` (sugestões específicas do modo, integridade dos metadados, nomenclatura dos ativos). v4.0 JSON que omite arrays que serão necessários posteriormente é aceito após `normalizeProjectShape()` / `stampProjectSchemaVersion()`.
- **Uniões fechadas no conjunto** — `VALID_CONNECTION_KINDS`, `VALID_ASSET_KINDS`, `VALID_ENTITY_ROLES`, `VALID_ITEM_SLOTS` e o restante dos conjuntos `VALID_*` são exportados de `@world-forge/schema`.
- **Envelopes de fio, revisões, patches e fatias** — codecs `.wfproject.json` (`ProjectBundle`) e `.wfkit.json` (`KitBundleCore`) sem dependências, `classifyWorldForgeEnvelope()` / `unwrapWorldProjectEnvelope()` / `hasWorldProjectEvidence()`, SHA-256 `computeWorldRevision()` e `diffWorldProjects()` síncronos seguros para o navegador, `applyWorldOperations()` transacionais (com concorrência otimista opcional `expectedRevision`) e `getWorldSlice()`.
- **Utilitários** — `assembleSceneData()` (vinculações visuais com detecção de ativos ausentes), `scanDependencies()` (análise do gráfico de referência), `buildReviewSnapshot()` (classificação de saúde)

### @world-forge/export-unreal

Converte um `WorldProject` em um pacote de conteúdo Unreal Engine 5 otimizado para jogos 2.5D.

- **Saída** — `pack.json`, JSON de Ativos de Dados Primários por zona e por distrito, manifesto agrupado de geração de atores, dicas de streaming de nível por conexão, dicas de célula de Partição Mundial e um relatório de fidelidade estruturado.
- **Campos 2.5D** — `Zone.elevation`, `elevationRange`, `parallaxLayers`, `skylineRef` são preservados e convertidos em coordenadas UE cm / Z-up.
- **Transformação de coordenadas** — funções puras (`pixelsToUnrealCm`, `elevationToZ`, `worldForgeToUnrealAxis`, `gridToUnrealAxis`). A escala mundial padrão é 1 tile = 100 cm.
- **Importação e migrações de ciclo completo** — `importFromUnreal` reconstrói um WorldProject a partir de um pacote Unreal, com suporte de `migrateUnrealPack` (`UNREAL_PACK_FORMAT_VERSION` `1.4.0`, migrando `1.0.0`–`1.4.0`) e HISM de prop/tile opcional `InstancingHints`; dados apenas de jogabilidade (diálogos, progressão, construções) são marcados como descartados no relatório de fidelidade.
- **CLI** — `world-forge-export-unreal` com `--out`, `--watch`, `--sign`, `--verify`, `--summary`, `--diff`, `--tile-size-cm`, `--validate-only`, `--strict`, `--verbose`.

### @world-forge/export-godot

Converte um `WorldProject` em um pacote de conteúdo Godot 4 com texto de cena `.tscn`.

- **Saída** — uma raiz de projeto Godot 4: `project.godot`, `world.tscn` (ExtResource `.tres`), texturas copiadas sob `assets/`, `scripts/player.gd`, mais `pack.json` e `fidelity.json`
- **CLI** — `world-forge-export-godot` com `--out`, `--watch`, `--validate-only`, `--strict`, `--include-world-tscn` / `--no-world-tscn`
- **Cena jogável** — `buildWorldScene()` emite uma `.tscn` navegável: colisão `StaticBody2D` por zona + `NavigationRegion2D`, um `Camera2D` emoldurado, um ator jogador `CharacterBody2D` e classificação y / profundidade `z_index`
- **Tiles + interiores** — `TileMapLayer` + `TileSet` (`tile_map_data` assado para conjuntos de tiles de imagem), colisão de parede por célula `StaticBody2D` e posicionamentos de prop `Node2D`
- **Cidade** — mercados + estações de criação e edifícios (áreas de cobertura `StaticBody2D`) / hubs / fortalezas como espaços reservados `Node2D`, todos carregando seus dados como metadados
- **Modelagem de mundo** — estratos verticais (bandeamento `z_index` por zona + conectores `StratumLink`), perigos tipados como regiões `Area2D` e metadados de entrada de zona
- **Relatório de fidelidade** — rastreamento estruturado de dados sem perdas, aproximados e descartados, verificado em relação ao motor Godot 4 real (fumaça sem cabeça, 36 asserções)
- **Avisos de apresentação** — um bloco `presentation` criado é transmitido intacto e seus avisos são aplicados em `warnings[]`, portanto, uma divergência de desenho/simulação é uma descoberta de exportação, e não uma surpresa na tela
- **Versão do formato** — `GODOT_PACK_FORMAT_VERSION` 1.1.0 (`files`, `zoneGates`, `migrateGodotPack`)

### @world-forge/export-ai-rpg

Converte um `WorldProject` para o formato `ContentPack` do ai-rpg-engine.

- **Exportação** — zonas, distritos, entidades, itens, diálogos, modelo de jogador, catálogo de construção, árvores de progressão, encontros (traduzindo os tipos de encontro do World Forge para os quatro do motor), facções, pontos de interesse, manifesto e metadados do pacote
- **Importação** — 8 conversores reversos reconstroem um WorldProject a partir do JSON exportado; CLI `--import` / `--from-pack` grava `world-project.json` (ou stdout)
- **Relatório de fidelidade e política semântica** — rastreamento estruturado do que foi sem perdas, aproximado ou descartado durante a conversão (`--out` grava `fidelity.json` ao lado do pacote e `--profile debug` grava `debug.json` sem poluir `ContentPack`), mais uma política de 4 níveis (`SemanticMappingPolicy`, `legacy` padrão e `strict` predefinido que falha em caso de erro em 7 IDs de mapeamento semântico) e Node `@world-forge/export-ai-rpg/conformance` (`checkContentPackConformance`, `--conformance`)
- **Detecção de formato** — detecta automaticamente os formatos WorldProject, ExportResult, ContentPack e ProjectBundle
- **CLI** — `world-forge-export` com `--out`, `--watch`, `--import`, `--from-pack`, `--validate-only`, `--dry-run`, `--semantic-policy`, `--allow-approximation`, `--drop-approximation`, `--conformance`, `--strict` e `--verbose`

### @world-forge/mcp

Servidor stdio MCP puramente em memória (`world-forge-mcp` / `npx @world-forge/mcp`) declarando Zod v4 `outputSchema` + tipagem `structuredContent` em todas as ferramentas. Envia 7 ferramentas somente leitura sem estado por padrão (`readOnlyHint: true`, `destructiveHint: false`, `idempotentHint: true`, `openWorldHint: false`):

- **`create_starter_world`** — cria um esquema válido e pronto para três exportadores `WorldProject` JSON (com SHA-256 `revision`) para qualquer modo de criação (`dungeon`, `overworld`/`world`, `space`, `wilderness`, `ocean`, `district`, `interior`)
- **`validate_world`** — valida um `WorldProject` (ou `ProjectBundle`) JSON através de `@world-forge/schema` (`validateProject`) com erros estruturados, avisos/alertas informativos e resumo do estado
- **`inspect_world`** — resume `schemaVersion`, `revision`, criação `mode`, contagens e IDs em zonas/distritos/conexões/entidades/encontros/diálogos/regiões e prontidão para exportação por destino
- **`list_export_targets`** — relata destinos suportados (`ai-rpg`, `godot`, `unreal`), versões de pacotes/formatos, capacidades e formatos de artefatos
- **`export_world`** — compila um `WorldProject` JSON puramente na memória para `ai-rpg`, `godot` ou `unreal`, suportando `responseMode` (`full | files | pack | summary`) e RPG de IA `semanticPolicy`
- **`migrate_unreal_pack`** — migra um `UnrealContentPack` JSON para frente na memória para `1.4.0` através de `migrateUnrealPack`
- **`diff_unreal_packs`** — compara dois objetos `UnrealContentPack` JSON na memória através de `diffPacks`

Passe `--workspace` (`createWorldForgeMcpServer({ workspace: true })`) para habilitar 6 ferramentas de sessão na memória com recursos limitados (`open_world`, `get_world_slice`, `apply_world_operations`, `diff_workspace`, `export_workspace`, `close_workspace`; até 16 espaços de trabalho LRU, ainda com entrada/saída de disco/subprocesso/rede zero).

### @world-forge/renderer-2d

Renderizador 2D baseado em PixiJS: viewport com panorâmica/zoom, sobreposições de zona com cores de distrito, setas de conexão, ícones de entidade por função, camadas de tile e um minimapa.

Projetado intencionalmente como um visualizador 2D minimalista e leve, incorporável em PixiJS v8, para consumidores externos que incorporam dados do World Forge em seu próprio PixiJS aplicativo (paralaxe 2.5D, horizonte e fluxos de trabalho de criação permanecem em `@world-forge/editor` e nos exportadores do motor). **O editor não o utiliza** — a tela do editor é uma implementação Canvas2D direta, portanto, os recursos de minimapa e viewport listados abaixo do editor são próprios, e não deste pacote.

### @world-forge/editor

Aplicativo web React 19 + Vite com gerenciamento de estado Zustand, desfazer/refazer com rótulos de ação, salvamento automático (intervalo de 30 segundos, histórico de 3 versões, recuperação de falhas), proteções de estado "sujo" em todos os caminhos de carregamento do projeto, alternância de tema claro/escuro, armadilhas de foco modal e alternância de ferramentas acionada pelo teclado.

#### Guias da Área de Trabalho

| Guia | Finalidade |
|-----|---------|
| Mapa | Edição de zona/entidade/distrito na tela 2D |
| Jogador | Modelo de jogador com estatísticas, inventário, equipamento, ponto de surgimento |
| Construções | Arquétipos, históricos, traços, disciplinas, combinações |
| Árvores | Nós de progressão com requisitos e efeitos |
| Diálogo | Edição de nós, vinculação de escolhas, modelos iniciais, detecção de referências quebradas |
| Objetos | Árvore hierárquica: distritos → zonas → entidades/pontos de referência/pontos de surgimento |
| Predefinições | Navegador de predefinições de região, encontro e layout de zona com mesclagem/substituição |
| Ativos | Biblioteca de ativos com pesquisa filtrada por tipo, vinculação de arrastar para a zona, detecção de ativos órfãos, pacotes de ativos |
| Problemas | Validação agrupada em tempo real com navegação de clique para foco |
| Dependências | Scanner de dependências com botões de reparo embutidos |
| Revisão | Painel de saúde, visão geral do conteúdo, exportação de resumo |
| Guia | Lista de verificação de primeiro uso com referência de atalhos (exibida até ser descartada) |
| Importar | Relatório de fidelidade para a última importação (exibido após uma importação) |
| Diferença | Diferença semântica em relação ao snapshot importado (exibida após uma importação) |

#### Tela e Edição

- **Ferramentas** — 10 ferramentas: selecionar, pintar zona, conexão, colocar entidade, ponto de referência, ponto de surgimento, pintar tile, colocar objeto, colocar encontro, colocar item
- **Multisseleção** — clique com Shift, seleção de caixa, Ctrl+A; mover com arrastar com desfazer atômico
- **Alinhamento** — alinhamento de 6 vias (esquerda/direita/superior/inferior/centro-horizontal/centro-vertical) e distribuição horizontal/vertical
- **Ajuste** — ajuste durante o arrasto nas bordas/centros de objetos próximos com guias visuais
- **Redimensionamento** — 8 alças por zona com ajuste de borda, fixação de tamanho mínimo, visualização em tempo real
- **Duplicar** — Ctrl+D com IDs, conexões e atribuições de distrito remapeados
- **Copiar/Colar** — Ctrl+C / Ctrl+V com remapeamento de ID e deslocamento configurável
- **Clique cíclico** — cliques repetidos na mesma posição alternam entre objetos sobrepostos
- **Menu de contexto** — clique com o botão direito para 7 ações sensíveis ao contexto (Editar Propriedades muda para a guia Mapa e expande a barra lateral direita para o objeto selecionado, incluindo entidades, mais excluir, duplicar, etc.)
- **Visualização de conexão** — linha ciano tracejada durante o posicionamento da ferramenta de conexão
- **Minimapa** — visão geral de 200×150 (canto inferior direito), clique em um retângulo de zona para selecionar (ou `Shift+Click` para alternar a multisseleção) e centralizar a câmera, ou clique no espaço vazio para pular
- **Culling do viewport** — renderiza apenas objetos dentro dos limites visíveis (margem de 64 pixels)
- **Estatísticas de desempenho** — alternar sobreposição de FPS/contagem de objetos/tempo de renderização
- **Visibilidade por objeto** — ocultar/exibir objetos individuais (persistido em localStorage)
- **Camadas** — alternância de visibilidade (grade, conexões, entidades, pontos de referência, pontos de surgimento, fundos, tiles, objetos, estruturas da cidade, ambiente, elevação; itens fazem teste de colisão com a camada de itens), mais alternância para o minimapa, ajuste para objetos, estatísticas de desempenho e diagnósticos do renderizador

#### Navegação e Atalhos

- **Viewport** — Navegação/zoom da câmera, zoom com a roda do mouse (ancorado ao cursor), arrastar com a barra de espaço/botão do meio do mouse/clique com o botão direito, ajuste ao conteúdo quando o canvas abre um projeto com zonas (e sob demanda a partir do painel "Ajustar ao conteúdo") e clique duplo para centralizar.
- **Search** — Ctrl+K abre uma sobreposição para encontrar qualquer objeto por nome/ID com correspondência aproximada, navegação por teclado e histórico de pesquisa recente (localStorage).
- **Speed Panel** — pressione `Q` (configurável em Opções) com o ponteiro sobre o canvas (ou com o canvas em foco, ancorado na seleção ou no centro) ou clique duplo com o botão direito para expandir o menu compacto de clique único instantâneo no local para a paleta de comandos flutuante, apresentando chips de escopo de destino sobrepostos quando dois ou mais objetos visíveis estão sob o ponteiro (`Tab`/`Shift+Tab` em pesquisa vazia, `ArrowLeft`/`ArrowRight` ou clique, com `Canvas` por último, um contorno de destaque do canvas não modificador que é apagado ao fechar/`Esc`, e avisos amigáveis na região ativa), um layout fixo de quatro bandas quando aberto (uma linha opcional de **Correção Rápida** por objeto exibida visualmente acima da Banda 1 quando existem problemas no destino — o destaque ainda começa no slot 1 da Banda 1, então `Enter` ao abrir executa o slot 1, a ordem `ArrowDown` permanece inalterada e `Alt+1`–`Alt+5` nunca se movem; acesse a Correção Rápida via `ArrowUp` a partir do slot 1 ou clicando — acima de um conjunto de contexto fixo por tipo de toque, pinos e macros copiáveis e reordenáveis, recentes de frequência alternáveis, e grupos de catálogo fixos), pesquisa em camadas com sinônimos de RPG, iniciais, tolerância a erros de digitação, destaque de caracteres, ações explicadas `"Unavailable here"`, indicadores de atalho ou localização do editor em tempo real, seletores de várias etapas embutidos (`Quick Fix` reparações e navegação **Mostrar em Problemas/Dependências/Revisão** armazenadas em cache por estado do projeto, `Assign District` com texto de filtro embutido `+ Create District`, `Apply Preset` com `Merge`/`Overwrite` e `Place Encounter Here` com indicadores de compatibilidade de exportação de RPG de IA em tempo real; `Backspace` em filtro ou etapas de entrada vazias, volta), edição de valores escalares embutidos ativada por `Tab` para `Set Elevation`, seleção espacial delegada ao canvas (`Connect From Here`, conexões digitadas com `Tab` tipo de ciclo e `Shift+Click` encadeamento de destino, `Merge Zones` de zona única com `Shift+Click` seleção múltipla e pesquisa de nome de zona fora da tela e `Esc` cancela preservando a seleção anterior inalterada), anulação atômica de entrada única com rótulos descritivos, **Criar Macro a partir de Ações Recentes…** de até 8 etapas reproduzíveis na sessão com execução de macro de anulação única atômica e prompts de substituição de referência ausente embutidos, e **Repetir Última Ação Aqui**.
- **Hotkeys** — 31 atalhos de teclado, incluindo troca de ferramentas (V/Z/C/E/L/S/T/O/N/I), `[`/`]` ciclo de zona do canvas, Enter (abre as propriedades na guia Mapa e expande a barra lateral direita), P (aplica predefinição), Shift+P (salva predefinição), Ctrl+C/V (copiar/colar), ajuste com as setas (Shift = 5×).
- **Acessibilidade** — armadilhas de foco modal com Escape para fechar, rótulos ARIA em todos os botões com apenas ícones, árvore de objetos navegável por teclado, indicador de alterações anunciado pelo leitor de tela, suporte `prefers-reduced-motion` e criação sem ponteiro `+ New Zone`/`+ New Spawn` com entradas numéricas de geometria de grade `X`/`Y`/`W`/`H`. As operações de arrastar do canvas com a mão livre (seleção de caixa, redimensionamento da alça, linha de conexão, panorâmica) permanecem baseadas no ponteiro.

#### Importar e Exportar

- **ContentPack** — exportação com reconhecimento de destino para o AI RPG Engine, Unreal Engine 5 ou Godot 4, com indicadores de prontidão por destino, opções configuráveis (tamanho do tile, prefixos de cena, filtragem de pacotes) e recibos pós-download.
- **Pacotes de projeto** — arquivos `.wfproject.json` portáteis com metadados de proveniência e informações de dependência.
- **Pacotes de kit** — `.wfkit.json` exportação/importação com validação, tratamento de colisões e rastreamento de proveniência.
- **Importar** — detecta automaticamente 4 formatos com relatórios de fidelidade estruturados.
- **Diff** — rastreamento de alterações semânticas desde a importação.
- **Visualização da cena** — composição HTML/CSS embutida de todos os vínculos visuais da zona com miniaturas de imagem em tempo real e avisos de reparo de ativos quebrados/ausentes.

## Modos de Autoria

World Forge separa o **gênero** (fantasia, cyberpunk, pirata) do **modo** (masmorra, oceano, espaço). O gênero é o sabor — o modo é a escala. O modo governa os padrões de grade, o vocabulário de conexão, as sugestões de validação, a redação do guia e a filtragem de predefinições.

| Modo | Grade | Tile | Conexões-chave |
|------|------|------|-----------------|
| Masmorra | 30×25 | 32 | porta, escada, passagem, segredo, perigo |
| Distrito / Cidade | 50×40 | 32 | estrada, porta, passagem, portal |
| Região / Mundo | 80×60 | 48 | estrada, portal, passagem |
| Oceano / Mar | 60×50 | 48 | canal, rota, portal, perigo |
| Espaço | 100×80 | 64 | acoplamento, dobra, passagem, portal |
| Interior | 20×15 | 24 | porta, escada, passagem, segredo |
| Natureza Selvagem | 60×50 | 48 | trilha, estrada, passagem, perigo |

O modo é definido ao criar um projeto e armazenado como `mode?: AuthoringMode` em `WorldProject`. Cada modo fornece **padrões inteligentes** — os tipos de conexão, os papéis da entidade, os nomes das zonas e as sugestões do Painel de Velocidade se adaptam automaticamente.

## Superfície de Autoria

### Estrutura do Mundo

- Zonas com disposição espacial, vizinhos, saídas, iluminação, ruído, perigos e elementos interativos
- 12 tipos de conexão (passagem, porta, escadas, estrada, portal, segredo, perigo, canal, rota, atracação, teletransporte, trilha) com estilos visuais distintos, roteamento ancorado nas bordas, setas direcionais e estilo tracejado condicional
- Distritos com controle de facção, perfis econômicos, controles deslizantes de métricas, etiquetas e rótulos de nome de distrito nos pontos centrais das zonas
- Pontos de referência (pontos de interesse nomeados dentro das zonas)
- Pontos de geração, âncoras de encontro (coloração baseada no tipo), presenças de facção e pontos críticos de pressão
- **Estratos verticais** — camadas discretas (superfície/subterrâneo/céu ou andares de um edifício) com ordem definida, intervalo Z, visibilidade entre camadas e conectores (escadas/escadas de mão/elevadores); as zonas são atribuídas a um estrato
- **Perigos ambientais tipados** — uma biblioteca compartilhada de perigos (danos/status/morte instantânea/efeitos de ignição, tempo de ativação, custo de movimento do terreno, transitabilidade, bloqueio da visão, condições climáticas) referenciados por zona
- **Portões de entrada de zona para grupos** — entrada do portão com base no estado do grupo (nível/tamanho/itens/sinalizadores/membros/classes) como um portão rígido ou um portão de aviso com uma razão de "mostrar a fechadura" definida pelo autor
- **Ocupação de apresentação** — para clientes 2.5D: uma visualização dimétrica com uma área e extensão de bloco, uma célula âncora e uma placa de piso opcional por zona, e uma linha de ocupação (pacote de personagens, zona, célula, direção) por ator, incluindo o jogador

### Conteúdo

- Posicionamento de entidades com estatísticas, recursos, perfis de IA e metadados personalizados
- Posicionamento de itens com slot, raridade, modificadores de estatísticas e habilidades concedidas
- Árvores de diálogo com conversas ramificadas, condições e efeitos
- Âncoras de encontro na tela — marcadores de diamante vermelho com tipos de chefe/emboscada/patrulha

### Cidade e Interiores

- Pintura de blocos — conjuntos de blocos baseados em imagem (fatiados por linha/coluna) com uma alternativa de retângulo colorido, um pincel de arrastar, camadas e "Sólido" de transitabilidade por bloco para colisão de parede
- Posicionamento de objetos de cena para interiores (paleta + renderização na tela), com uma ferramenta de posicionamento
- Economia da cidade — nós de mercado (categorias de fornecimento, modificador de preço, contrabando) e estações de criação (tipo de estação, receitas), editados por zona
- Estruturas da cidade — edifícios (áreas transitáveis com um link para a zona interior), centros (nós de serviço + conectividade) e fortalezas (postos fortificados de facção)

### Sistemas de Personagens

- Modelo de jogador (estatísticas iniciais, inventário, equipamento, ponto de geração)
- Catálogo de construção (arquétipos, históricos, traços, disciplinas, títulos cruzados, relacionamentos)
- Árvores de progressão (nós de habilidade/capacidade com requisitos e efeitos)

### Ativos

- Manifesto de ativos (retratos, sprites, fundos, ícones, conjuntos de blocos) com vinculações específicas do tipo
- Pacotes de ativos (nomeados, agrupamentos com versão com metadados de compatibilidade, tema, licença)
- Visualização de cena (composição embutida de todas as vinculações visuais da zona com detecção de ativos ausentes)

### Fluxo de Trabalho

- Predefinições de região (9 integradas, filtradas por modo) e predefinições de encontro (10 integradas) com aplicação de mesclagem/substituição e predefinições personalizadas de criação, leitura, atualização e exclusão
- Kits iniciais (7 integrados, específicos do modo) com exportação/importação de kit (`.wfkit.json`), pinos opcionais do Painel de Velocidade e predefinições de macro (`speedPanelPresets`) mescladas sem substituir as predefinições existentes do usuário, tratamento de colisão e rastreamento de origem
- Mesclagem de zona a partir do Painel de Velocidade (incluindo seleção interativa de zona na tela quando menos de 2 zonas são selecionadas)
- Modelos de layout (`Presets → Layouts`), modelos de diálogo inicial (`Dialogue → From Template…`), posicionamento em lote de entidades (`Entity Properties → Batch Place…` em padrões de grade/aleatório/círculo) e vinculação de fundo de arrastar e soltar (`Assets → Canvas`)
- Salvamento automático aprimorado com intervalo de 30 segundos, restauração do histórico de recuperação de 3 slots, detecção de colisão entre guias e download de JSON de resgate bruto
- Pesquisa Ctrl+K em todos os tipos de objetos com correspondência aproximada e histórico recente
- Paleta de comandos do Painel de Velocidade com chips de escopo de destino sobreposto (`Tab`/`Shift+Tab` na pesquisa vazia, destaque da tela não mutável e anúncios educados da região ativa), decks de contexto fixos (e linha de **Correção Rápida** contextual quando existem problemas no objeto atingido), favoritos reordenáveis copiados, frequência recente de decaimento exponencial alternável, grupos de catálogo fixos, pesquisa de sinônimos/erros de digitação RPG em camadas, emblemas de vinculação de chave ativa, macros parametrizadas e recentes (`Create Macro from Recent Actions…` com um único desfazer atômico e prompts de substituição de ID ausente), grupos personalizados, sugestões de modo, entradas embutidas em várias etapas e (`Tab`), seleção espacial da tela com filtro de zona fora da tela e ciclo de tipo de conexão (`Tab`), avisos de exportação de IA RPG, desfazer atômico descritivo e **Repetir Última Ação Aqui** (`wf.speedPanel.v2`)
- 29 atalhos de teclado centralizados (incluindo 10 teclas de troca de ferramenta)
- Editor de metadados do projeto (autor, licença, categoria, etiquetas)
- Estatísticas de revisão (distribuição de funções, tipos de conexão, tipos de encontro, zonas por distrito)
- Exportar para JSON (ContentPack), pacotes de projeto e resumos de revisão
- Importar de 4 formatos com relatório de fidelidade estruturada, sugestões de reparo e rastreamento de diferenças semânticas

Consulte [`dogfood/WALKTHROUGH.md`](dogfood/WALKTHROUGH.md) para o handshake de exportação do Chapel Threshold, que comprova a superfície atual.

## Diretório de Testes

O diretório `dogfood/` contém um conjunto de testes de integração que exercita todo o pipeline de criação para exportação fora dos testes unitários. O exemplo do Chapel Threshold (`chapel-threshold.ts`) cria um pequeno, mas completo, projeto de mundo, executa-o através da exportação e grava a saída em `dogfood/output/`. Isso comprova que os tipos de esquema, a validação e o pipeline de exportação funcionam de ponta a ponta com dados reais — e não apenas com simulações isoladas.

## Compatibilidade com o Motor de Jogo

As exportações têm como alvo três motores de jogo:

- **[ai-rpg-engine](https://github.com/mcp-tool-shop-org/ai-rpg-engine)** — Formato ContentPack: o ambiente de execução de simulação determinística que carrega um pacote exportado e executa o mundo
- **Unreal Engine 5** — Pacote de conteúdo com reconhecimento de 2.5D com Ativos de Dados Primários, manifestos de geração de atores e dicas de Partição de Mundo
- **Godot 4** — Geração de cena `.tscn` com recursos de zona, links de navegação e manifestos de entidade

### O contrato de conteúdo Forge → Engine

Um exportador em execução não é a mesma coisa que um mundo que é carregado. v4.6.0 fecha essa lacuna para a linha do AI RPG Engine, e — de forma mais útil — transforma a lacuna restante em um número, em vez de uma suposição.

- **Uma tabela de exportação medida** (`docs/c0-alignment/`) — um percurso de diferença percorre
cada campo criado e registra quais realmente chegam ao tempo de execução. Ele é
gerado, registrado e verificado em cada execução de teste, para que "o que sobrevive à exportação"
possa ser auditado, em vez de apenas afirmado.
- **Um manifesto honesto** — o pacote emitido contém uma faixa de versão semântica real do engine,
IDs de módulo reais, um hash de conteúdo e condições de saída compiladas. Os IDs de módulo são
restritos ao conteúdo real: um pacote sem estações de criação não reivindica mais o
módulo de criação.
- **Os cruzamentos do vocabulário espacial** — posicionamentos por entidade com condições de geração compiladas,
perigos tipificados, portões de entrada e descritores de cena chegam ao pacote de conteúdo do engine,
não apenas ao esquema.
- **O relatório de fidelidade mantém o contrato.** Cada faixa relata o que foi sem perdas,
aproximado ou descartado. Onde um campo não pode ser transferido, a exportação informa isso —
não tem sucesso silenciosamente.
- **Portão de amostra do registro** (`packages/editor/src/__tests__/sample-gate.test.ts`) — carrega dinamicamente cada entrada de `SAMPLE_WORLDS`, `BUILTIN_KITS`, `GENRE_TEMPLATES` e `MODE_STARTERS`,
afirmando o carregamento do armazenamento, `validateProject()`, a exportação de RPG de IA sendo bem-sucedida com
zero bloqueadores de encontros (`exportToEngine` + `listAiRpgEncounterBlockers`), validação completa de `@ai-rpg-engine/content-schema` (`validateGameContent` e `loadContent`) e exportações
do Unreal Engine 5 (`exportToUnreal`) e Godot 4 (`exportToGodot`).
- **Tradução do tipo de encontro na exportação de RPG de IA** — o exportador de RPG de IA traduz
os tipos de encontro criados no World Forge para os quatro tipos de `@ai-rpg-engine/content-schema` (`ambush`, `patrol`, `horde`, `duel`),
preservando `worldforge-type:<original>` em `tags[]` e registrando uma entrada de fidelidade `approximated` (`encounter-type-translated`), deixando os
âncoras `hazard` e `discovery` fora do pacote com uma entrada de fidelidade `dropped` (`encounter-type-dropped`) e ainda recusando
strings personalizadas não mapeadas pelo nome:

| World Forge `encounterType` | Saída de RPG de IA `ContentPack` | Fidelidade e tag |
|---|---|---|
| `boss` | `duel` | `approximated`, `worldforge-type:boss` |
| `beast`, `haunt`, `caravan-raid` | `ambush` | `approximated`, `worldforge-type:<original>` |
| `pirate` | `patrol` | `approximated`, `worldforge-type:pirate` |
| `boarding`, `brawl` | `horde` | `approximated`, `worldforge-type:<original>` |
| `hazard`, `discovery` | omitido de `ContentPack.encounterAnchors` | `dropped` |
| `ambush`, `patrol`, `horde`, `duel` | inalterado | inalterado, sem entrada de fidelidade |
| qualquer outra string personalizada | recusado (`exportToEngine` retorna `success: false` juntamente com `listAiRpgEncounterBlockers`, saída CLI 1) | bloqueado |

- **IDs do falante do diálogo na exportação de RPG de IA** — `@world-forge/export-ai-rpg` recusa entradas `dialogues[].speakers` não resolvidas
pelo nome (`exportToEngine` retorna `success: false` com `speakerBlockers` juntamente com `listAiRpgDialogueSpeakerBlockers`, modal de exportação bloqueado, saída CLI `1`),
nomeando tanto o ID do diálogo quanto o falante não resolvido. Um nó com `speaker: ''` é preenchido
apenas com o único falante listado do diálogo quando cada entidade que carrega esse diálogo (`dialogueId`)
é esse falante listado ou nenhuma entidade o carrega; é recusado pelo ID do diálogo, ID do nó e
ID da entidade portadora quando qualquer portador é uma entidade diferente e é recusado pelo ID do
diálogo e ID do nó quando `dialogues[].speakers` tem zero ou várias entradas. Falantes de nós não vazios são
exportados inalterados.

Requer `ai-rpg-engine` `^4.0.0`.

**Lacunas conhecidas em relação ao AI RPG Engine 4.0.0** (de um teste de inicialização em 25/11/2026).
A exportação desta versão da amostra Chapel Threshold é carregada no engine publicado, e a
navegação entre suas zonas funciona. As seguintes partes ainda não estão prontas:

- **Saídas restritas.** O engine se move apenas ao longo de `zones[].neighbors`. Ele descarta `zones[].exits` e `connections` do pacote
quando o carrega, portanto, uma zona que você alcança apenas por meio de uma saída restrita não
pode ser acessada lá. Na amostra, é a cripta e o encontro dentro dela.
- **Perfis de comportamento personalizados.** Os `validate` e `sidecar` do AI RPG Engine 4.0 recusam um `aiProfile`
que não conhecem, por padrão (`--unresolved-ai-profile fail`). Isso vem da CLI 4.0 do engine, não do teste de inicialização,
que usou apenas perfis integrados. Este exportador grava um perfil integrado para cada função,
para que suas exportações sejam carregadas. Uma entidade à qual você atribui um `ai.profileId` personalizado
precisa de um host que registre esse perfil ou `--unresolved-ai-profile warn`.
- **Diálogos por meio do arquivo auxiliar.** O arquivo auxiliar do engine descarta os diálogos quando
carrega o pacote. No teste de inicialização, eles foram reproduzidos apenas por meio da receita de
inicialização JSON em processo do engine, com seu portão de carregamento desativado; com o portão
ativado, a receita recusou o pacote, porque o manifesto lista módulos que a receita não registra
e adicionar um jogador alterou o hash de conteúdo.
- **Outros dados do pacote.** O engine descarta esses dados quando carrega o pacote e nomeia cada um
com sua razão: descrições e perigos da zona, presenças de facção, pontos críticos de pressão,
pontos de geração, o modelo do jogador, tabelas de saque, pontos de referência, estratos e links
de estratos, transições, estações de criação, nós de mercado, edifícios, centros, fortalezas,
o catálogo de construção e as árvores de progressão.

### O contrato de desenho

Um mundo também pode dizer como um cliente deve **desenhá-lo**. `WorldProject.presentation` é opcional e aditivo — a maioria
dos mundos não tem nenhum e nunca é penalizada por isso — e contém a visualização dimétrica,
a área da célula do tile, uma célula âncora de zona e uma placa de piso por zona e uma linha de
ocupação por ator.

Ele existe porque um mundo 2.5D é descrito por três grades ao mesmo tempo, e a exportação converte
entre **nenhuma** delas:

| Grade | Unidade | Proprietário | Hash |
|---|---|---|---|
| Ocupação simulada | ID da zona | o `WorldState` do engine | sim — autoritário |
| Célula dimétrica | diamante 256x128, intervalo 3 | a visualização do cliente, por meio de `presentation` | nunca |
| Cartesiano do Forge | `gridX` / `gridY` | o editor e o Godot `.tscn` | nunca |

Uma célula dimétrica nunca é derivada de `gridX`/`gridY`, e a escala do sandbox ignora o bloco pelo nome,
para que uma célula de diamante absoluta não possa ser multiplicada acidentalmente. A simulação
sempre vence uma disputa sobre em qual sala uma pessoa está; `presentationAdvisories()` diz isso em voz alta, `exportToGodot`
relata isso em `warnings[]` e a faixa de fixação de palco pode torná-lo fatal com `--strict`.

O bloco viaja na `pack.json` da fixação de palco do Godot. Ele **não** viaja na faixa `export-ai-rpg` — o `ContentPack` do engine
não tem um slot aditivo e seu carregador é rigoroso — e a tabela de exportação medida relata isso
como descartado lá, em vez de implicar o contrário.

## Segurança

- **Dados afetados:** arquivos do projeto no disco local (JSON criado pelo usuário), sem armazenamento no servidor
- **Dados NÃO afetados:** sem telemetria, sem análise de dados, sem solicitações de rede além do servidor de desenvolvimento local
- **Permissões:** sem chaves de API, sem segredos, sem credenciais
- **Sem segredos, tokens ou credenciais no código-fonte**

## Licença

MIT

---

Criado por [MCP Tool Shop](https://mcp-tool-shop.github.io/)
