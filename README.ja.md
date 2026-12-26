<p align="center">
  <a href="README.md">English</a> | <a href="README.zh.md">中文</a> | <a href="README.es.md">Español</a> | <a href="README.fr.md">Français</a> | <a href="README.hi.md">हिन्दी</a> | <a href="README.it.md">Italiano</a> | <a href="README.pt-BR.md">Português (BR)</a>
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

## アーキテクチャ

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

## クイックスタート

### ゼロインストール・スタジオ

- **ブラウザ内 (GitHubページ):** [**ブラウザでスタジオを起動**](https://mcp-tool-shop-org.github.io/world-forge/app/) — *The Chapel Threshold* とスターターキットがワンクリックで利用できる、100%クライアントサイドで動作します。
- **ローカルCLI (`npx`):**

```bash
npx @world-forge/editor
# or customize host/port:
npx @world-forge/editor --port 4173 --no-open
```

### モノリポジトリ開発

```bash
npm install
npm run build
npm run dev --workspace=packages/editor
```

ローカルのVite開発サーバーを起動するには、`http://localhost:5173`を開きます。

### エディターワークフロー

1. **モードを選択** — ダンジョン、地区、世界、海、宇宙、インテリア、または荒野 — グリッドのデフォルトと接続語彙を設定します。
2. **キットから開始** — テンプレートマネージャーからスターターキットまたはジャンルテンプレートを選択するか、空白から開始します。
3. **ゾーンをペイント** — キャンバス上でドラッグしてゾーンを作成し、接続し、地区を割り当てます。
4. **エンティティを配置** — NPC、敵、商人、遭遇、アイテムをゾーンにドロップします。
5. **確認** — ヘルスステータス、コンテンツの概要、および要約エクスポート（Markdown / JSON）については、レビュータブを開きます。
6. **エクスポート** — エクスポートモーダルを開いて、ターゲットごとの準備状況を確認します（ボックスには、最も悪い状態が表示されます。すべての3つのターゲットで、ブロックされている場合は赤、アドバイスがリストされている場合は琥珀色（遭遇タイプの翻訳/ドロップ、およびエンティティの配置の欠落、マルチゾーンプロジェクトでの接続の欠落、プレイヤーテンプレートの欠落、またはUE5の標高または視差設定の欠落など）、準備が整っていて報告するものがない場合は緑色）。ターゲットオプションを設定し、AI RPG Engine、UE5、またはGodot 4パックをダウンロードします。エクスポート後のレシートには、サイズ、数、および忠実度に関する詳細が記載されます。また、プロジェクトバンドル（.wfproject.json）とレビューの概要も含まれます。

### CLIエクスポート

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

### MCPサーバー（`@world-forge/mcp`）

World Forgeを、純粋なインメモリ[モデルコンテキストプロトコル（MCP）](https://modelcontextprotocol.io/) stdioサーバー（ディスクへの書き込みなし、シェル実行なし、ネットワークアクセスなし）として実行します。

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

または、`npm run mcp`を使用してワークスペースのクローンから実行します。

## パッケージ

### @world-forge/schema

ワールド作成のためのコアTypeScriptタイプと検証。

- **空間タイプ** — `WorldMap`、`Zone`、`ZoneConnection`、`District`、`Landmark`、`SpawnPoint`、`EncounterAnchor`、`FactionPresence`、`PressureHotspot`
- **コンテンツタイプ** — `EntityPlacement`、`ItemPlacement`、`DialogueDefinition`、`PlayerTemplate`、`BuildCatalogDefinition`、`ProgressionTreeDefinition`
- **視覚レイヤー** — `AssetEntry`、`AssetPack`、`Tileset`、`TileLayer`、`PropDefinition`、`PropPlacement`、`AmbientLayer`
- **町と構造物** — `MarketNode`、`CraftingStation`、`Building`、`Hub`、`Stronghold`
- **ワールドモデリング** — `Stratum` + `StratumLink`（垂直レイヤー）、`HazardDefinition`（タイプ付きエフェクトのユニオン）、`ZoneEntryGate` + パーティの状態 `SpawnCondition` オペランド（`party-level`、`party-size`、`item`、`flag`、`member`、`class`）
- **モードシステム** — `AuthoringMode`（7つのモード）、モード固有のグリッド/接続/検証プロファイル
- **プレゼンテーション** — オプションの `WorldPresentation` を `WorldProject` に適用：アイソメトリックビュー、タイルのフットプリント、ゾーンアンカーセル、床のプレート、および各キャラクターごとの占有行。 `presentationAdvisories()` は、その中で最も重要なルール（シミュレーションで部屋内に配置された人物を、部屋の外に配置するルールを含む）など、8つの推奨ルールを適用します。
- **検証** — `validateProject()`（マップベースのO(n)検索による89の構造チェック、`warningCount`）、`advisoryValidation()`（モード固有の提案、メタデータの完全性、アセットの命名）。後で必要となる配列を省略した v4.0 JSONは、`normalizeProjectShape()` / `stampProjectSchemaVersion()` の後に受け入れられます。
- **バレル上のクローズドユニオン** — `VALID_CONNECTION_KINDS`、`VALID_ASSET_KINDS`、`VALID_ENTITY_ROLES`、`VALID_ITEM_SLOTS`、および残りの `VALID_*` セットは、`@world-forge/schema` からエクスポートされます。
- **ワイヤーエンベロープ、リビジョン、パッチ、およびスライス** — 依存関係のない `.wfproject.json`（`ProjectBundle`）および `.wfkit.json`（`KitBundleCore`）コーデック、`classifyWorldForgeEnvelope()` / `unwrapWorldProjectEnvelope()` / `hasWorldProjectEvidence()`、ブラウザで安全に使用できる同期 SHA-256 `computeWorldRevision()` および `diffWorldProjects()`、トランザクション処理 `applyWorldOperations()`（オプションの `expectedRevision` 楽観的同時実行）、および `getWorldSlice()`。
- **ユーティリティ** — `assembleSceneData()`（アセットが見つからない場合に検出する視覚的なバインディング）、`scanDependencies()`（参照グラフ分析）、`buildReviewSnapshot()`（健全性分類）

### @world-forge/export-unreal

`WorldProject`を、2.5Dゲーム用に調整されたUnreal Engine 5コンテンツパックに変換します。

- **出力** — `pack.json`、ゾーンごとおよび地区ごとのプライマリデータアセットJSON、グループ化されたアクター生成マニフェスト、接続ごとのレベルストリーミングヒント、World Partitionセルヒント、および構造化された忠実度レポート。
- **2.5Dフィールド** — `Zone.elevation`、`elevationRange`、`parallaxLayers`、`skylineRef`は保持され、UE cm / Z-up座標に変換されます。
- **座標変換** — 純粋な関数（`pixelsToUnrealCm`、`elevationToZ`、`worldForgeToUnrealAxis`、`gridToUnrealAxis`）。デフォルトのワールドスケールは、1タイル= 100cmです。
- **ラウンドトリップインポートと移行** — `importFromUnreal`は、UnrealパックからWorldProjectを再構築し、`migrateUnrealPack`（`UNREAL_PACK_FORMAT_VERSION` `1.4.0`、`1.0.0`–`1.4.0`の移行）およびオプションのプロップ/タイルHISM `InstancingHints`によってバックアップされます。ゲームプレイのみのデータ（対話、進行、ビルド）は、忠実度レポートでドロップされたものとしてフラグが立てられます。
- **CLI** — `world-forge-export-unreal`、`--out`、`--watch`、`--sign`、`--verify`、`--summary`、`--diff`、`--tile-size-cm`、`--validate-only`、`--strict`、`--verbose`。

### @world-forge/export-godot

`WorldProject`をGodot 4のコンテンツパックに変換し、`.tscn`のシーンテキストを含めます。

- **出力** — Godot 4プロジェクトのルート：`project.godot`、`world.tscn`（ExtResource `.tres`）、コピーされたテクスチャは`assets/`、`scripts/player.gd`の下に、さらに`pack.json`と`fidelity.json`。
- **CLI** — `world-forge-export-godot`、`--out`、`--watch`、`--validate-only`、`--strict`、`--include-world-tscn` / `--no-world-tscn`。
- **プレイ可能なシーン** — `buildWorldScene()`は、ナビゲート可能な`.tscn`を生成します：ゾーンごとの`StaticBody2D`コリジョン + `NavigationRegion2D`、フレーム化された`Camera2D`、`CharacterBody2D`プレイヤーポーン、およびyソート/`z_index`深度。
- **タイル + インテリア** — `TileMapLayer` + `TileSet`（ベイクされた`tile_map_data`、イメージタイルセット用）、セルごとの壁`StaticBody2D`コリジョン、およびプロップ`Node2D`配置。
- **町** — 市場 + クラフトステーション、および建物（`StaticBody2D`フットプリント）/ハブ/要塞を`Node2D`プレースホルダーとして、すべてメタデータとしてデータを持ちます。
- **ワールドモデリング** — 垂直層（ゾーンごとの`z_index`バンド + `StratumLink`コネクタ）、型付きの危険を`Area2D`領域として、およびゾーンエントリーゲートメタデータ。
- **忠実度レポート** — 損失なし、近似、およびドロップされたデータの構造化された追跡。実際のGodot 4エンジン（ヘッドレススモーク、36のアサート）に対して検証されます。
- **プレゼンテーションのアドバイス** — 作成された`presentation`ブロックは変更されずに保持され、そのアドバイスは`warnings[]`に付随するため、描画/シミュレーションの不一致は、画面上の驚きではなく、エクスポート時の発見となります。
- **フォーマットバージョン** — `GODOT_PACK_FORMAT_VERSION` 1.1.0（`files`、`zoneGates`、`migrateGodotPack`）。

### @world-forge/export-ai-rpg

`WorldProject`を、ai-rpg-engineの`ContentPack`形式に変換します。

- **エクスポート** — ゾーン、地区、エンティティ、アイテム、ダイアログ、プレイヤーテンプレート、ビルドカタログ、プログレッションツリー、エンカウンター（World Forgeのエンカウンタータイプをエンジン内の4つのタイプに変換）、派閥、ホットスポット、マニフェスト、およびパックメタデータ
- **インポート** — 8つの逆変換器が、エクスポートされたJSONからWorldProjectを再構築します。CLI `--import` / `--from-pack` が `world-project.json`（または標準出力）に書き込みます。
- **忠実度レポートとセマンティックポリシー** — 変換中に失われなかったもの、近似されたもの、または削除されたものを構造的に追跡します（`--out`がパックの横に`fidelity.json`を書き込み、`--profile debug`が`ContentPack`を汚染せずに`debug.json`を書き込みます）。さらに、4階層の`SemanticMappingPolicy`（`legacy`がデフォルト、`strict`がフェイルクローズプリセットで、7つのセマンティックマッピングIDに適用）とNode `@world-forge/export-ai-rpg/conformance`（`checkContentPackConformance`、`--conformance`）があります。
- **フォーマット検出** — WorldProject、ExportResult、ContentPack、およびProjectBundleのフォーマットを自動的に検出します。
- **CLI** — `world-forge-export`に、`--out`、`--watch`、`--import`、`--from-pack`、`--validate-only`、`--dry-run`、`--semantic-policy`、`--allow-approximation`、`--drop-approximation`、`--conformance`、`--strict`、および`--verbose`が含まれます。

### @world-forge/mcp

純粋なインメモリMCP stdioサーバー（`world-forge-mcp` / `npx @world-forge/mcp`）で、Zod v4 `outputSchema`と、すべてのツールにわたる型付きの`structuredContent`を宣言します。デフォルトで7つのステートレス読み取り専用ツールを搭載しています（`readOnlyHint: true`、`destructiveHint: false`、`idempotentHint: true`、`openWorldHint: false`）。

- **`create_starter_world`** — スキーマに準拠し、3つのエクスポートツールに対応した`WorldProject` JSON（SHA-256 `revision`を含む）を、任意のオーサリングモード（`dungeon`、`overworld`/`world`、`space`、`wilderness`、`ocean`、`district`、`interior`）に対して作成します。
- **`validate_world`** — 構造化されたエラー、アドバイザリ/プレゼンテーション警告、および健全性サマリーを使用して、`WorldProject`（または`ProjectBundle`）JSONを`@world-forge/schema`（`validateProject`）で検証します。
- **`inspect_world`** — `schemaVersion`、`revision`、オーサリング`mode`、ゾーン/地区/接続/エンティティ/エンカウンター/ダイアログ/リージョンにわたるカウントとID、およびターゲットごとのエクスポート準備状況を要約します。
- **`list_export_targets`** — サポートされているターゲット（`ai-rpg`、`godot`、`unreal`）、パッケージ/フォーマットバージョン、機能、および成果物の形状を報告します。
- **`export_world`** — `WorldProject` JSONを純粋にインメモリで`ai-rpg`、`godot`、または`unreal`にコンパイルし、`responseMode`（`full | files | pack | summary`）およびAI RPG `semanticPolicy`をサポートします。
- **`migrate_unreal_pack`** — `UnrealContentPack` JSONをインメモリで`1.4.0`に移行し、`migrateUnrealPack`を介して行います。
- **`diff_unreal_packs`** — 2つの`UnrealContentPack` JSONオブジェクトをインメモリで`diffPacks`を介して比較します。

`--workspace`（`createWorldForgeMcpServer({ workspace: true })`）を渡すと、6つの境界付きインメモリセッションツール（`open_world`、`get_world_slice`、`apply_world_operations`、`diff_workspace`、`export_workspace`、`close_workspace`。最大16個のLRUワークスペース、ディスク/サブプロセス/ネットワークI/Oはゼロ）が有効になります。

### @world-forge/renderer-2d

PixiJSベースの2Dレンダラー：パン/ズーム機能付きのビューポート、地区の色分けによるゾーンオーバーレイ、接続矢印、役割ごとのエンティティアイコン、タイルレイヤー、およびミニマップ。

自身のPixiJSアプリケーションにWorld Forgeのデータを組み込む外部コンシューマー向けに、最小限で軽量な組み込み用2D PixiJS v8ビューアーとして意図的にスコープを限定しています（2.5Dパララックス、スカイライン、およびオーサリングワークフローは`@world-forge/editor`と各エンジンエクスポーター側が担います）。**エディターはこのパッケージを使用していません** — エディターのキャンバスはCanvas2Dによる直接実装であるため、以下のエディター節に記載されているミニマップやビューポート機能はエディター独自のものであり、このパッケージのものではありません。

### @world-forge/editor

Zustandステート管理、アクションラベル付きの元に戻す/やり直す、自動保存（30秒のスロットリング、3バージョンの履歴、クラッシュからの復旧）、すべてのプロジェクト読み込みパスでのダーティステートガード、ダーク/ライトテーマの切り替え、モーダルフォーカストラップ、およびキーボード操作によるツール切り替えを備えた、React 19 + Vite Webアプリケーション。

#### ワークスペースタブ

| タブ | 目的 |
|-----|---------|
| マップ | 2Dキャンバスでのゾーン/エンティティ/地区の編集 |
| プレイヤー | ステータス、インベントリ、装備、スポーンを備えたプレイヤーテンプレート |
| ビルド | アーキタイプ、背景、特性、ディシプリン、コンボ |
| ツリー | 要件と効果を備えたプログレッションノード |
| ダイアログ | ノード編集、選択肢のリンク、スターターテンプレート、壊れた参照の検出 |
| オブジェクト | 階層的なツリー：地区 → ゾーン → エンティティ/ランドマーク/スポーン |
| プリセット | マージ/上書き機能付きの、リージョン、エンカウンター、およびゾーンレイアウトプリセットブラウザ |
| アセット | 種類でフィルタリングされた検索、ゾーンへのドラッグアンドドロップによるバインド、孤立したアセットの検出、アセットパックを備えたアセットライブラリ |
| 問題 | クリックしてフォーカスするナビゲーションを備えた、ライブでグループ化された検証 |
| 依存関係 | インラインの修復ボタンを備えた依存関係スキャナー |
| レビュー | 健全性ダッシュボード、コンテンツ概要、要約エクスポート |
| ガイド | 初回起動時のチェックリストとホットキーリファレンス（閉じるまで表示） |
| インポート | 最後のインポートの忠実度レポート（インポート後に表示されます） |
| 差分 | インポートされたスナップショットとのセマンティック差分（インポート後に表示されます） |

#### キャンバスと編集

- **ツール** — 10種類のツール：選択、エリアペイント、接続、エンティティ配置、ランドマーク、スポーン、タイルペイント、プロップ配置、エンカウンター配置、アイテム配置
- **複数選択** — シフトクリック、ボックス選択、Ctrl+A；アトミックな元に戻し機能付きのドラッグ移動
- **配置** — 6方向配置（左/右/上/下/水平中央/垂直中央）と水平/垂直方向の配置
- **スナップ** — 視覚的なガイドラインを表示し、近くのオブジェクトの端または中央にドラッグ中にスナップ
- **サイズ変更** — 各ゾーンに8つのハンドルがあり、端のスナップ、最小サイズ制限、リアルタイムプレビューが可能
- **複製** — Ctrl+Dで、ID、接続、および地区の割り当てを再マッピング
- **コピー/ペースト** — Ctrl+C / Ctrl+Vで、IDを再マッピングし、オフセットを設定可能
- **クリックサイクル** — 同じ位置を繰り返しクリックすると、重なり合ったオブジェクトが順番に選択される
- **コンテキストメニュー** — 右クリックすると、7つのコンテキストに応じたアクションが表示される（プロパティの編集はマップタブに切り替わり、選択したオブジェクト（エンティティを含む）の右側のサイドバーが展開され、削除、複製などが可能）
- **接続プレビュー** — 接続ツールを配置する際に、破線のシアン色の線が表示される
- **ミニマップ** — 200×150の概要図（右下）。ゾーンの長方形をクリックすると、選択（または`Shift+Click`で複数選択の切り替え）およびカメラの中心が設定される。または、空白をクリックすると移動する。
- **ビューポートカリング** — 視認可能な範囲内のオブジェクトのみをレンダリングする（64ピクセルのマージン）
- **パフォーマンス統計** — FPS/オブジェクト数/レンダリング時間のオーバーレイ表示を切り替える
- **オブジェクトごとの表示/非表示** — 個々のオブジェクトを表示/非表示にする（localStorageに保存される）
- **レイヤー** — 表示/非表示の切り替え（グリッド、接続、エンティティ、ランドマーク、スポーン、背景、タイル、プロップ、都市構造、環境光、標高；アイテムはアイテムレイヤーでヒットテストを行う）。さらに、ミニマップ、オブジェクトへのスナップ、パフォーマンス統計、レンダラー診断の切り替えも可能

#### ナビゲーションとショートカット

- **ビューポート** — カメラのパン/ズーム、マウスホイールによるズーム（カーソルを基準）、スペースキー／マウスの中ボタン／右クリックによるドラッグによるパン、キャンバスがゾーンを含むプロジェクトを最初に開いたとき、または「スピードパネル」の「コンテンツに合わせる」機能を使用して、コンテンツに合わせて表示、ダブルクリックで中央に表示
- **検索** — Ctrl+K を押すと、オーバーレイが表示され、あいまい検索、キーボード操作、および最近の検索履歴を使用して、名前またはIDで任意のオブジェクトを検索できます（localStorage）。
- **スピードパネル** — ポインターをキャンバス上に移動させた状態で（またはキャンバスにフォーカスし、選択または中央に固定した状態で）、`Q`（オプションで設定可能）を押すか、ダブル右クリックすると、その場で表示されるコンパクトメニューが拡張され、フローティングコマンドパレットに変わります。このパレットには、ポインターの下に2つ以上の表示オブジェクトがある場合に、ターゲットが重なり合うスコープチップが表示されます（空の検索の場合は`Tab`/`Shift+Tab`、それ以外の場合は`ArrowLeft`/`ArrowRight`、またはクリック。最後に`Canvas`が表示され、非破壊的なキャンバスのハイライトアウトラインが閉じられるとクリアされます（`Esc`）、また、適切なライブリージョンアナウンスメントが表示されます）。パレットが開くと、固定された4つのバンドレイアウトが表示されます（ターゲットに問題がある場合に、オプションで各オブジェクトに「クイックフィックス」行を視覚的に表示します。ハイライトは引き続きバンド1の最初のスロットから開始されるため、開いたときに`Enter`が実行され、`ArrowDown`の順序は変更されず、`Alt+1`～`Alt+5`は移動しません。クイックフィックスには、スロット1から`ArrowUp`をクリックするか、クリックすることでアクセスできます。また、固定されたコンテキストデッキ（ヒットタイプごとに表示）、コピー可能な並べ替え可能なピンとマクロ、切り替え可能な最近使用した機能、固定されたカタロググループが表示されます）。RPGの同義語、頭文字、タイプミス許容、文字のハイライト表示、説明付きの`"Unavailable here"`アクション、ライブホットキーまたはエディターの場所を示すバッジ、インラインの複数ステップピッカー（`Quick Fix`は、プロジェクトの状態ごとにキャッシュされた修復と「問題/依存関係/レビューで表示」ナビゲーション、`Assign District`はインラインの`+ Create District`でフィルターテキストを保持、`Apply Preset`は`Merge`/`Overwrite`、`Place Encounter Here`はライブAI RPGエクスポート互換バッジを表示します。空のフィルターまたは入力ステップの場合は、戻る操作を行います（`Backspace`））、`Tab`でアクティブ化されるインラインのスカラー値編集（`Set Elevation`用）、キャンバスに委譲された空間ピッキング（`Connect From Here`、`Tab`で種類の切り替えと`Shift+Click`でターゲットのチェーン化を行うタイプ接続、単一ゾーンの`Merge Zones`で、`Shift+Click`による複数選択と画面外ゾーン名の検索、および`Esc`によるキャンセル（以前の選択は変更されない））、説明的なラベル付きの単一エントリのアトミックアンドゥ、最大8つのセッション内で再生可能なステップから「最近のアクションからマクロを作成…」を実行し、アトミックな単一アンドゥマクロを実行し、インラインで不足している参照を置き換えるプロンプトを表示、および「最後の操作をここで繰り返す」
- **ホットキー** — ツール切り替え（V/Z/C/E/L/S/T/O/N/I）、`[` / `]` キャンバス領域の切り替え、Enter（マップタブでプロパティを開き、右側のサイドバーを展開）、P（プリセットを適用）、Shift+P（プリセットを保存）、Ctrl+C/V（コピー/ペースト）、矢印キーによる微調整（Shift = 5倍）など、31個のキーボードショートカットが含まれます。
- **アクセシビリティ** — Escキーで閉じる機能を持つモーダルフォーカストラップ、すべてのアイコンのみのボタンにARIAラベルを付与、キーボードで操作可能なオブジェクトツリー、スクリーンリーダーで読み上げられる変更インジケーター、`prefers-reduced-motion`のサポート、および数値の`X`/`Y`/`W`/`H`グリッドジオメトリ入力によるポインターを使用しない`+ New Zone`/`+ New Spawn`の作成。フリーハンドキャンバスのドラッグ操作（ボックス選択、ハンドルによるサイズ変更、接続時のゴムバンド表示、パン）は、引き続きポインターベースで行われます。

#### インポートとエクスポート

- **ContentPack** — ターゲットを認識したAI RPGエンジン、Unreal Engine 5、またはGodot 4へのエクスポート。ターゲットごとの準備状況バッジ、構成可能なオプション（タイルサイズ、シーンのプレフィックス、バンドルフィルタリング）、およびダウンロード後のレシート付き
- **プロジェクトバンドル** — 信頼性のメタデータと依存関係情報を含む、ポータブルな`.wfproject.json`ファイル
- **キットバンドル** — `.wfkit.json`のエクスポート/インポート。検証、衝突処理、および信頼性の追跡を含む
- **インポート** — 構造化された信頼性レポートで、4つの形式を自動的に検出
- **差分** — インポート以降のセマンティックな変更の追跡
- **シーンプレビュー** — すべてのゾーンの視覚的なバインディングのインラインHTML/CSSコンポジション。ライブの画像サムネイルと、破損/不足しているアセットの修復通知を表示

## オーサリングモード

World Forgeは、**ジャンル**（ファンタジー、サイバーパンク、海賊）と**モード**（ダンジョン、海洋、宇宙）を分離します。ジャンルは風味であり、モードは規模です。モードは、グリッドのデフォルト、接続の語彙、検証の提案、ガイドの文言、およびプリセットのフィルタリングを制御します。

| モード | グリッド | タイル | 主要な接続 |
|------|------|------|-----------------|
| ダンジョン | 30×25 | 32 | ドア、階段、通路、秘密の場所、危険物 |
| 地区／都市 | 50×40 | 32 | 道、ドア、通路、ポータル |
| 地域／世界 | 80×60 | 48 | 道、ポータル、通路 |
| 海 | 60×50 | 48 | 水路、ルート、ポータル、危険 |
| 宇宙 | 100×80 | 64 | ドッキング、ワープ、通路、ポータル |
| 内部 | 20×15 | 24 | ドア、階段、通路、秘密 |
| 荒野 | 60×50 | 48 | 道、道、通路、危険 |

プロジェクトを作成する際にモードが設定され、`mode?: AuthoringMode`として`WorldProject`に保存されます。各モードは、接続の種類、エンティティの役割、ゾーン名、およびスピードパネルの提案など、**スマートなデフォルト設定**を提供し、これらは自動的に調整されます。

## オーサリングサーフェス

### ワールド構造

- 空間的なレイアウト、隣接するエリア、出口、光、騒音、危険、インタラクション可能なオブジェクトを持つゾーン
- 12種類の接続タイプ（通路、ドア、階段、道、ポータル、秘密の通路、危険、チャネル、ルート、ドッキング、ワープ、トレイル）。それぞれ異なる視覚的なスタイル、エッジに固定されたルーティング、方向を示す矢印、条件付きの点線スタイルを持つ。
- 勢力による支配、経済プロファイル、メトリクススライダー、タグ、ゾーンの中心に配置された地区名ラベルを持つ地区。
- ランドマーク（ゾーン内の名前付きの興味深い場所）。
- スポーンポイント、エンカウンターアンカー（タイプに基づいた色の指定）、勢力の存在、プレッシャーホットスポット。
- **垂直層** - 離散的なレイヤー（表面/地下/空、または建物の階）。符号付きの順序、Z範囲、層間の可視性、コネクター（階段/はしご/エレベーター）を持つ。ゾーンは層に割り当てられる。
- **タイプ指定された環境の危険** - 共有の危険ライブラリ（ダメージ/ステータス/即死/発火効果、トリガータイミング、地形の移動コスト、通過可能性、視界の遮断、天候の制御）。ゾーンごとに参照される。
- **ゾーンエントリーパーティーゲート** - パーティーの状態（レベル/人数/アイテム/フラグ/メンバー/クラス）に基づいてゲートエントリーを制御する。ハードまたはアドバイザリーゲートとして機能し、「ロックを表示する」理由が設定されている。
- **プレゼンテーション占有** - 2.5Dクライアントの場合：タイルフットプリントとスパンを持つ等角投影ビュー、アンカーセル、オプションのフロアプレート（ゾーンごと）、およびアクター（プレイヤーを含む）ごとの占有行（キャラクターパック、ゾーン、セル、向き）。

### コンテンツ

- 統計、リソース、AIプロファイル、およびカスタムメタデータを持つエンティティの配置
- スロット、レア度、ステータス修正、および付与されるアクションを持つアイテムの配置
- 分岐する会話、条件、および効果を持つダイアログツリー
- キャンバス上のエンカウンターアンカー - ボス/待ち伏せ/パトロールタイプを示す赤いダイヤモンドマーカー

### 町と内部

- タイルペイント - 画像を背景にしたタイルセット（行/列でスライス）、カラー矩形のフォールバック、ドラッグブラシ、レイヤー、および壁の衝突判定のためのタイルごとの「ソリッド」歩行可能性
- 内部用のプロップ配置（パレット＋キャンバスレンダリング）、配置ツール
- 町の経済 - 市場ノード（供給カテゴリ、価格修正、違法品）、およびクラフトステーション（ステーションタイプ、レシピ）。これらはゾーンごとに編集可能
- 町の構造 - 建物（内部ゾーンへのリンクを持つ、移動可能なフットプリント）、ハブ（サービス＋接続ノード）、および拠点（要塞化された派閥の拠点）

### キャラクターシステム

- プレイヤーテンプレート（初期ステータス、インベントリ、装備、スポーンポイント）
- ビルドカタログ（アーキタイプ、背景、特性、専門分野、クロスタイトル、関係性）
- プログレッションツリー（要件と効果を持つスキル/アビリティノード）

### アセット

- アセットマニフェスト（ポートレート、スプライト、背景、アイコン、タイルセット）と、種類固有のバインディング
- アセットパック（名前付き、バージョン管理されたグループ。互換性メタデータ、テーマ、ライセンスを含む）
- シーンプレビュー（すべてのゾーンの視覚的バインディングをインラインで構成し、アセットの欠落を検出）

### ワークフロー

- リージョンプリセット（9つの組み込みプリセット、モードでフィルタリング）、およびエンカウンタープリセット（10つの組み込みプリセット）。マージ/上書きの適用、およびカスタムプリセットの作成/読み取り/更新/削除が可能
- スターターキット（7つの組み込みプリセット、モード固有）。キットのエクスポート/インポート（`.wfkit.json`）、オプションのスピードパネルピン＆マクロプリセット（`speedPanelPresets`）を既存のユーザープリセットを上書きせずにマージ、衝突処理、および出所追跡
- スピードパネルからのゾーンマージ（インタラクティブなキャンバスゾーン選択を含む。選択されたゾーンが2つ未満の場合）
- レイアウトテンプレート（`Presets → Layouts`）、ダイアログ開始テンプレート（`Dialogue → From Template…`）、バッチエンティティ配置（グリッド/ランダム/円形のパターンに沿って`Entity Properties → Batch Place…`）、および`Assets → Canvas`ドラッグ＆ドロップによる背景バインディング
- 30秒の遅延、3つのスロットを持つ復元履歴、クロスタブの衝突検出、および生のJSONダウンロードを備えた、堅牢な自動保存
- 曖昧一致と最近の履歴を使用した、すべてのオブジェクトタイプにわたるCtrl+K検索
- オーバーラップするターゲットスコープチップ（空の検索時に`Tab`/`Shift+Tab`、キャンバスの非変更ハイライト、および丁寧なライブリージョンアナウンス）、固定コンテキストデッキ（および問題のあるオブジェクトに問題がある場合に表示されるコンテキストに応じた**クイックフィックス**行）、コピー可能な並べ替え可能なお気に入り、切り替え可能な指数減衰型の最近使用アイテム、固定カタロググループ、階層化されたRPGの同義語/スペルミス検索、ライブキーバインディングバッジ、パラメータ化された最近のアクションマクロ（`Create Macro from Recent Actions…`、アトミックな単一の元に戻しと、IDの欠落に対するプロンプト）、カスタムグループ、モードの提案、インラインの複数ステップ入力と`Tab`ピル入力、オフスクリーンゾーンフィルターと`Tab`接続種類のサイクルを備えた、キャンバスの空間選択、AI RPGのエクスポートに関するアドバイス、説明的なアトミックな元に戻し、および**ここで最後の操作を繰り返す**（`wf.speedPanel.v2`）
- 29個の中央化されたキーボードショートカット（10個のツール切り替えキーを含む）
- プロジェクトメタデータエディター（作成者、ライセンス、カテゴリ、タグ）
- 統計の確認（役割の分布、接続の種類、エンカウンターの種類、地区ごとのゾーン数）
- ContentPack JSON、プロジェクトバンドル、およびレビューサマリーへのエクスポート
- 構造化された忠実度レポート、修正の提案、およびセマンティック差分追跡を備えた、4つの形式からのインポート

現在のサーフェスを証明する、Chapel Thresholdのエクスポートハンドシェイクについては、[`dogfood/WALKTHROUGH.md`](dogfood/WALKTHROUGH.md)を参照してください。

## ドッグフードディレクトリ

`dogfood/`ディレクトリには、ユニットテスト外で、オーサリングからエクスポートまでの完全なパイプラインをテストする統合テストハーネスが含まれています。Chapel Thresholdの例（`chapel-threshold.ts`）は、小さくても完全なワールドプロジェクトを構築し、エクスポートを実行し、出力を`dogfood/output/`に書き込みます。これにより、スキーマタイプ、検証、およびエクスポートパイプラインが、孤立したモックだけでなく、実際のデータを使用してエンドツーエンドで機能することが証明されます。

## エンジンとの互換性

エクスポートは、次の3つのエンジンを対象としています。

- **[ai-rpg-engine](https://github.com/mcp-tool-shop-org/ai-rpg-engine)** - ContentPack形式：エクスポートされたパックをロードし、ワールドを実行する決定論的なシミュレーションランタイム
- **Unreal Engine 5** - プライマリデータアセット、アクターの生成マニフェスト、およびワールドパーティションのヒントを備えた、2.5D対応のコンテンツパック
- **Godot 4** - ゾーンリソース、ナビゲーションリンク、およびエンティティマニフェストを備えた、`.tscn`シーン生成

### Forge→Engineのコンテンツ契約

エクスポーターが動作することと、ワールドが起動することは同じではありません。v4.6.0 は AI RPG Engine レーンにおけるそのギャップを解消し、さらに有用なことに、残りのギャップを仮定ではなく数値にします。

- **計測されたエクスポートテーブル**（`docs/c0-alignment/`） - リーフパスの差分計算により、作成されたすべてのフィールドをたどり、実際に実行時に到達するものを記録します。これは、すべてのテスト実行で生成、チェックイン、検証されるため、「エクスポートで残ったもの」は、単なる主張ではなく、監査可能です。
- **誠実なマニフェスト** - 出力されるパックには、実際のエンジンのセマンティックバージョン範囲、実際のモジュール ID、コンテンツハッシュ、およびコンパイルされた出口条件が含まれます。モジュール ID は実際のコンテンツに基づいて制限され、クラフトステーションがないパックはクラフトモジュールを要求しなくなります。
- **空間語彙の交差** - エンティティごとの配置、コンパイルされたスポーン条件、型付きの危険性、エントリーゲート、シーン記述子は、スキーマだけでなく、エンジンのコンテンツパックに到達します。
- **忠実度のレポートは契約を守ります**。各パスは、ロスレスでエクスポートされたもの、近似されたもの、または削除されたものを報告します。フィールドが移行できない場合、エクスポートはそのことを明示します。静かに成功することはありません。
- **レジストリサンプルゲート**（`packages/editor/src/__tests__/sample-gate.test.ts`） - `SAMPLE_WORLDS`、`BUILTIN_KITS`、`GENRE_TEMPLATES`、および`MODE_STARTERS`からすべてのエントリを動的にロードし、ストアのロード、`validateProject()`、AI RPGエクスポートがゼロのエンカウンターブロッカー（`exportToEngine` + `listAiRpgEncounterBlockers`）、完全な`@ai-rpg-engine/content-schema`検証（`validateGameContent`および`loadContent`）、およびUnreal Engine 5（`exportToUnreal`）とGodot 4（`exportToGodot`）のエクスポートが成功したことを確認します。
- **AI RPGエクスポートにおけるエンカウンタータイプの変換** - AI RPGエクスポートツールのみが、World Forgeの作成されたエンカウンタータイプを`@ai-rpg-engine/content-schema`の4つのタイプ（`ambush`、`patrol`、`horde`、`duel`）に変換し、`worldforge-type:<original>`を`tags[]`に保持し、`approximated`の忠実度エントリ（`encounter-type-translated`）を記録し、`hazard`と`discovery`のアンカーをパックから除外し、`dropped`の忠実度エントリ（`encounter-type-dropped`）を記録し、それでもマップされていないカスタム文字列を名前で拒否します。

| World Forge `encounterType` | AI RPG `ContentPack`出力 | 忠実度とタグ |
|---|---|---|
| `boss` | `duel` | `approximated`, `worldforge-type:boss` |
| `beast`, `haunt`, `caravan-raid` | `ambush` | `approximated`, `worldforge-type:<original>` |
| `pirate` | `patrol` | `approximated`, `worldforge-type:pirate` |
| `boarding`, `brawl` | `horde` | `approximated`, `worldforge-type:<original>` |
| `hazard`, `discovery` | `ContentPack.encounterAnchors`から省略 | `dropped` |
| `ambush`, `patrol`, `horde`, `duel` | 変更なし | 変更なし、忠実度エントリなし |
| その他のカスタム文字列 | 拒否（`exportToEngine`は、`success: false`と`listAiRpgEncounterBlockers`とともに、CLI終了コード1を返します） | ブロック |

- **AI RPGエクスポートにおけるダイアログ話者ID** - `@world-forge/export-ai-rpg`は、解決できない`dialogues[].speakers`のエントリを名前で示して拒否し（`exportToEngine`は`listAiRpgDialogueSpeakerBlockers`とともに、`speakerBlockers`を含む`success: false`を返し、エクスポートモーダルはブロックされ、CLIは`1`で終了します）、ダイアログIDと解決できない話者の両方を示します。`speaker: ''`のノードは、そのダイアログを持つすべてのエンティティ（`dialogueId`）がその記載された話者である場合、またはどのエンティティもそのダイアログを持たない場合にのみ、ダイアログに記載された唯一の話者で補完されます。そのダイアログを持つエンティティのいずれかが別のエンティティである場合は、ダイアログID、ノードID、およびそのエンティティのIDを示して拒否され、`dialogues[].speakers`のエントリが0個または複数の場合は、ダイアログIDとノードIDを示して拒否されます。空でないノードの話者は、変更されずにエクスポートされます。

`ai-rpg-engine` `^4.0.0`が必要です。

**AI RPG Engine 4.0.0 に対する既知の不具合**（2026年11月25日の起動テストに基づく）。このリリースの Chapel Threshold サンプルのエクスポートは、公開されたエンジンに読み込まれ、ゾーン間の移動も正常に動作します。ただし、以下の部分はまだ正常に動作しません。

- **ゲート付きの出口。** エンジンは `zones[].neighbors` に沿ってのみ移動します。パックを読み込む際に `zones[].exits` とパックの `connections` を削除するため、ゲート付きの出口を介してのみアクセスできるゾーンには、そこから直接アクセスできません。サンプルでは、地下納骨所とその内部のイベントが該当します。
- **カスタムの動作プロファイル。** AI RPG Engine 4.0 の `validate` と `sidecar` は、デフォルトでは（`--unresolved-ai-profile fail`）、認識していない `aiProfile` を拒否します。これは、エンジンに組み込まれたプロファイルのみを使用した起動テストではなく、エンジン 4.0 の CLI から発生します。このエクスポーターは、各ロールに対して組み込みプロファイルを書き込むため、エクスポートされたデータは正常に読み込まれます。カスタムの `ai.profileId` を割り当てたエンティティには、そのプロファイルを登録するホスト、または `--unresolved-ai-profile warn` が必要です。
- **サイドカー経由の会話。** エンジンは、パックを読み込む際に会話データを削除します。起動テストでは、エンジンに組み込まれた JSON 起動レシピを使用し、ロードゲートをオフにすることで、会話が正常に再生されました。ゲートをオンにすると、レシピはパックを拒否します。これは、マニフェストにレシピが登録していないモジュールがリストされており、プレイヤーを追加するとコンテンツハッシュが変更されるためです。
- **その他のパックデータ。** エンジンは、パックを読み込む際にこれらのデータを削除し、それぞれの理由とともに名前を付けます。ゾーンの説明と危険性、勢力の存在、圧力ホットスポット、スポーンポイント、プレイヤーテンプレート、戦利品テーブル、ランドマーク、層と層間のリンク、トランジション、クラフトステーション、マーケットノード、建物、ハブ、拠点、ビルドカタログ、および進行ツリーが含まれます。

### 描画契約

ワールドは、クライアントがどのように描画すべきかを指定することもできます。 `WorldProject.presentation` はオプションであり、追加されるものであり、ほとんどのワールドには存在せず、存在しないことによってペナルティを受けることもありません。
また、ワールドには、等角投影ビュー、タイルのフットプリント、ゾーンアンカーセル、およびゾーンごとのフロアプレート、およびアクターごとの 1 つの占有行が含まれます。

これは、2.5D ワールドが同時に 3 つのグリッドで記述され、エクスポートがそれらのグリッドのいずれにも変換しないために存在します。

| グリッド | ユニット | 所有者 | ハッシュ化 |
|---|---|---|---|
| シミュレーション占有 | ゾーン ID | エンジンの `WorldState` | はい — 権威 |
| 等角セル | 256x128 のひし形、スパン 3 | クライアントのビュー、 `presentation` 経由 | なし |
| フォージ デカルト | `gridX` / `gridY` | エディターと Godot の `.tscn` | なし |

等角セルは、 `gridX` / `gridY` から派生することはありません。また、サンドボックススケールは名前でブロックをスキップするため、絶対的なひし形セルが誤って乗算されることはありません。シミュレーションは、常に、人がどの部屋にいるかについて、最終的な決定権を持ちます。 `presentationAdvisories()` はそれを声に出して言います。 `exportToGodot` はそれを `warnings[]` に報告し、ステージフィクスチャレーンは `--strict` を使用して、それを致命的なものにすることができます。

ブロックは、Godot ステージフィクスチャの `pack.json` 上を移動します。 `export-ai-rpg` レーン上を移動することはありません。エンジンの `ContentPack` には追加のスロットがなく、ローダーは厳密であるためです。また、測定されたエクスポートテーブルは、そこに削除されたことを報告し、それ以外を示唆することはありません。

## セキュリティ

- **アクセスされたデータ:** ローカルディスク上のプロジェクトファイル（ユーザーが作成した JSON）、サーバー側のストレージはなし
- **アクセスされないデータ:** テレメトリ、分析、ローカル開発サーバーを超えたネットワークリクエストはなし
- **権限:** API キー、秘密鍵、認証情報はなし
- **ソースコードに秘密鍵、トークン、または認証情報は含まれていません**

## ライセンス

MIT

---

[MCP Tool Shop](https://mcp-tool-shop.github.io/)によって作成
