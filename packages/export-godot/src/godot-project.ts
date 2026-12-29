/**
 * godot-project.ts — Godot 4 project.godot + default player pawn script.
 *
 * CLI --out must be a loadable Godot 4 project (File>Open Project), not a
 * sidecar pack of JSON + files/. ResourceLoader.load("res://…") resolves
 * against this project root.
 */

/** Stamped path of the pawn move script written next to world.tscn. */
export const PLAYER_SCRIPT_PATH = 'res://scripts/player.gd';
export const WORLD_RUNTIME_SCRIPT_PATH = 'res://scripts/world_runtime.gd';

/**
 * Minimal CharacterBody2D controller. Bound on the exported Player node so
 * F5 / headless run of world.tscn as main_scene is a walkable actor, not a
 * frozen camera over gizmos.
 */
export const PLAYER_MOVE_SCRIPT = `extends CharacterBody2D

const SPEED := 200.0

func _physics_process(_delta: float) -> void:
	var direction := Input.get_vector("ui_left", "ui_right", "ui_up", "ui_down")
	velocity = direction * SPEED
	move_and_slide()
`;

/**
 * F-54831eeb / F-b8bb537a: shipped runtime consumer for hazards & gated zones.
 * Registered under [autoload] in project.godot; connects wf_hazards Area2Ds
 * and indexes entry_gate metadata from wf_gated_zones / zone nodes.
 */
export const WORLD_RUNTIME_SCRIPT = `extends Node

var _gated_zones: Dictionary = {}
var _bound_scene: Node = null

func _ready() -> void:
	var tree := get_tree()
	if not tree.node_added.is_connected(_on_node_added):
		tree.node_added.connect(_on_node_added)
	call_deferred("_bind_scene_nodes")

func _process(_delta: float) -> void:
	var current := get_tree().current_scene
	if current != _bound_scene:
		_bind_scene_nodes()

func _bind_scene_nodes() -> void:
	var tree := get_tree()
	var root := tree.current_scene
	if root != _bound_scene:
		_gated_zones.clear()
		_bound_scene = root
	for child in tree.get_nodes_in_group("wf_hazards"):
		_wire_hazard(child)
	for gate_area in tree.get_nodes_in_group("wf_gate_areas"):
		_wire_gate_area(gate_area)
	for node in tree.get_nodes_in_group("wf_gated_zones"):
		_register_gated_zone(node)
		if node is Area2D:
			_wire_gate_area(node)
	if root != null:
		for node in root.get_children():
			if node.has_meta("entry_gate"):
				_register_gated_zone(node)
				if node is Area2D:
					_wire_gate_area(node)

func _on_node_added(node: Node) -> void:
	if node.is_in_group("wf_hazards"):
		_wire_hazard(node)
	if node.is_in_group("wf_gate_areas"):
		_wire_gate_area(node)
	if node.is_in_group("wf_gated_zones") or node.has_meta("entry_gate"):
		_register_gated_zone(node)
		if node is Area2D:
			_wire_gate_area(node)

func _wire_hazard(node: Node) -> void:
	if not (node is Area2D):
		return
	var cb := _on_hazard_entered.bind(node)
	if not node.body_entered.is_connected(cb):
		node.body_entered.connect(cb)

func _wire_gate_area(node: Node) -> void:
	if not (node is Area2D):
		return
	var cb := _on_gate_entered.bind(node)
	if not node.body_entered.is_connected(cb):
		node.body_entered.connect(cb)

func _register_gated_zone(node: Node) -> void:
	var gate := str(node.get_meta("entry_gate", ""))
	if gate == "":
		return
	var zid := str(node.get_meta("zone_id", node.name))
	if _gated_zones.has(zid):
		return
	_gated_zones[zid] = {
		"conditions": gate,
		"mode": str(node.get_meta("entry_gate_mode", "hard")),
		"reason": str(node.get_meta("entry_gate_reason", "")),
	}

func get_zone_gate(zone_id: String) -> Dictionary:
	return _gated_zones.get(zone_id, {})

func _on_hazard_entered(body: Node, area: Area2D) -> void:
	if body == null:
		return
	var effects := str(area.get_meta("effects", ""))
	if effects != "":
		print("[world_runtime] hazard ", area.name, " effects=", effects)

func _on_gate_entered(body: Node, area: Area2D) -> void:
	if body == null:
		return
	var zid := str(area.get_meta("zone_id", ""))
	if zid == "" and area.get_parent() != null:
		zid = str(area.get_parent().get_meta("zone_id", area.get_parent().name))
	var gate_info: Dictionary = _gated_zones.get(zid, {})
	var conditions := str(gate_info.get("conditions", area.get_meta("entry_gate", "")))
	if conditions == "" and area.get_parent() != null:
		conditions = str(area.get_parent().get_meta("entry_gate", ""))
	if conditions == "":
		return
	var mode := str(gate_info.get("mode", area.get_meta("entry_gate_mode", "hard")))
	var reason := str(gate_info.get("reason", area.get_meta("entry_gate_reason", "")))
	var target_name: String = zid if zid != "" else str(area.name)
	var msg: String = "[world_runtime] gate " + target_name + " mode=" + mode + " conditions=" + conditions
	if reason != "":
		msg += " reason=" + reason
	print(msg)
`;

/** Godot Key enum values used by the generated InputMap. */
const KEY = {
    left: 4194319,
    up: 4194320,
    right: 4194321,
    down: 4194322,
    a: 65,
    d: 68,
    s: 83,
    w: 87,
} as const;

function inputEventKey(keycode: number, physicalKeycode: number = 0): string {
    return (
        'Object(InputEventKey,"resource_local_to_scene":false,"resource_name":"",' +
        `"device":-1,"window_id":0,"alt_pressed":false,"shift_pressed":false,` +
        `"ctrl_pressed":false,"meta_pressed":false,"pressed":false,` +
        `"keycode":${keycode},"physical_keycode":${physicalKeycode},"key_label":0,` +
        `"unicode":0,"location":0,"echo":false,"script":null)`
    );
}

function inputAction(name: string, events: string[]): string {
    return (
        `${name}={\n` +
        `"deadzone": 0.5,\n` +
        `"events": [${events.join(', ')}]\n` +
        `}`
    );
}

function escapeCfg(s: string): string {
    return s
        .replace(/\\/g, '\\\\')
        .replace(/"/g, '\\"')
        .replace(/\r\n?/g, ' ')
        .replace(/\n/g, ' ')
        .replace(/\t/g, '\\t')
        // eslint-disable-next-line no-control-regex
        .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, (ch) =>
            `\\u${ch.charCodeAt(0).toString(16).padStart(4, '0')}`,
        );
}

export const DEFAULT_GODOT_VERSION = '4.4';
const GODOT_VERSION_RE = /^\d+\.\d+$/;

function resolveGodotVersion(raw: string | undefined): string {
    const trimmed = typeof raw === 'string' ? raw.trim() : '';
    return GODOT_VERSION_RE.test(trimmed) ? trimmed : DEFAULT_GODOT_VERSION;
}

export interface ProjectGodotOptions {
    /** config/name */
    name: string;
    /** run/main_scene — omit when --no-world-tscn. */
    mainScene?: string;
    /** Numeric Godot major.minor version for config/features (default "4.4"). */
    godotVersion?: string;
}

/**
 * Minimal Godot 4 `project.godot` (config_version=5). InputMap covers
 * ui_left/right/up/down (arrows + WASD) so the pawn script works on F5.
 */
export function buildProjectGodot(options: ProjectGodotOptions): string {
    const name = escapeCfg(options.name.trim() || 'World Forge');
    const godotVersion = resolveGodotVersion(options.godotVersion);
    const lines: string[] = [
        '; Engine configuration file.',
        '; Generated by @world-forge/export-godot.',
        '',
        'config_version=5',
        '',
        '[application]',
        '',
        `config/name="${name}"`,
        `config/features=PackedStringArray("${godotVersion}", "GL Compatibility")`,
    ];
    if (options.mainScene) {
        lines.push(`run/main_scene="${escapeCfg(options.mainScene)}"`);
    }
    lines.push('');
    lines.push('[autoload]');
    lines.push('');
    lines.push(`WorldRuntime="*${WORLD_RUNTIME_SCRIPT_PATH}"`);
    lines.push('');
    lines.push('[input]');
    lines.push('');
    lines.push(inputAction('ui_left', [inputEventKey(KEY.left), inputEventKey(KEY.a, KEY.a)]));
    lines.push(inputAction('ui_right', [inputEventKey(KEY.right), inputEventKey(KEY.d, KEY.d)]));
    lines.push(inputAction('ui_up', [inputEventKey(KEY.up), inputEventKey(KEY.w, KEY.w)]));
    lines.push(inputAction('ui_down', [inputEventKey(KEY.down), inputEventKey(KEY.s, KEY.s)]));
    lines.push('');
    lines.push('[rendering]');
    lines.push('');
    lines.push('renderer/rendering_method="gl_compatibility"');
    lines.push('');
    return lines.join('\n');
}
