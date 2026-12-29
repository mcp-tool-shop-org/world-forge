/**
 * tres-serializer.ts — Serialize Godot resource data to .tres text format.
 *
 * Godot 4's .tres format is a plain-text serialization for custom resources.
 * We use it for zone data, districts, dialogues, loot tables, and items —
 * anything that isn't a scene node but needs to be loadable as a Resource.
 *
 * Format:
 *   [gd_resource type="Resource" script_class="<ClassName>" load_steps=2 format=3]
 *   [ext_resource type="Script" path="res://scripts/resources/<script>.gd" id="1_script"]
 *   [resource]
 *   script = ExtResource("1_script")
 *   key = value
 *   nested/key = value
 */

export interface TresField {
    key: string;
    value: TresValue;
}

export type TresPrimitive = string | number | boolean | null;
export type TresValue = TresPrimitive | TresPrimitive[] | TresValue[] | { [key: string]: TresValue };

const TRES_CLASS_NAME_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;
const TRES_FIELD_KEY_RE = /^[A-Za-z_][A-Za-z0-9_/]*$/;
// eslint-disable-next-line no-control-regex
const TRES_UNSAFE_PATH_RE = /[\x00-\x1f\x7f"]/;

/**
 * Serialize a set of fields into a .tres resource file body.
 * @param className The GDScript class_name for this resource type.
 * @param fields Key-value pairs to serialize.
 * @param scriptPath Optional res:// path to the backing GDScript Resource class.
 *                   When provided, emits `load_steps=2`, `[ext_resource type="Script" ...]`,
 *                   and `script = ExtResource("1_script")` so Godot 4 preserves all properties.
 */
export function serializeTres(className: string, fields: TresField[], scriptPath?: string): string {
    if (!TRES_CLASS_NAME_RE.test(className)) {
        throw new Error(`Invalid .tres script_class identifier: ${JSON.stringify(className)}`);
    }
    const lines: string[] = [];
    if (scriptPath !== undefined) {
        if (typeof scriptPath !== 'string' || scriptPath.trim().length === 0 || TRES_UNSAFE_PATH_RE.test(scriptPath)) {
            throw new Error(`Invalid .tres script resource path: ${JSON.stringify(scriptPath)}`);
        }
        lines.push(`[gd_resource type="Resource" script_class="${className}" load_steps=2 format=3]`);
        lines.push('');
        lines.push(`[ext_resource type="Script" path="${escapeString(scriptPath)}" id="1_script"]`);
        lines.push('');
        lines.push('[resource]');
        lines.push('script = ExtResource("1_script")');
    } else {
        lines.push(`[gd_resource type="Resource" script_class="${className}" format=3]`);
        lines.push('');
        lines.push('[resource]');
    }

    for (const field of fields) {
        if (!TRES_FIELD_KEY_RE.test(field.key) || field.key.endsWith('/') || field.key.includes('//')) {
            throw new Error(`Invalid .tres field key: ${JSON.stringify(field.key)}`);
        }
        lines.push(`${field.key} = ${formatValue(field.value)}`);
    }

    return lines.join('\n') + '\n';
}

function formatValue(value: TresValue | undefined): string {
    if (value === null || value === undefined) return 'null';
    if (typeof value === 'string') return `"${escapeString(value)}"`;
    if (typeof value === 'number') {
        if (!Number.isFinite(value)) {
            throw new Error(`Cannot serialize non-finite number (${value}) to .tres`);
        }
        return Number.isInteger(value) ? String(value) : value.toFixed(6);
    }
    if (typeof value === 'boolean') return value ? 'true' : 'false';
    if (Array.isArray(value)) {
        if (value.length === 0) return '[]';
        const inner = value.map(formatValue).join(', ');
        return `[${inner}]`;
    }
    // Dictionary — skip undefined entries so optional nested fields (exit.condition)
    // don't blow up Object.entries or emit spurious nulls, and sort keys for
    // byte-identical output regardless of input object key order.
    const entries = Object.entries(value)
        .filter(([, v]) => v !== undefined)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([k, v]) => `"${escapeString(k)}": ${formatValue(v as TresValue)}`);
    return `{${entries.join(', ')}}`;
}

function escapeString(s: string): string {
    return s
        .replace(/\\/g, '\\\\')
        .replace(/"/g, '\\"')
        .replace(/\r/g, '\\r')
        .replace(/\n/g, '\\n')
        .replace(/\t/g, '\\t')
        // eslint-disable-next-line no-control-regex
        .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, (ch) =>
            `\\u${ch.charCodeAt(0).toString(16).padStart(4, '0')}`,
        );
}

/**
 * Convenience: convert any JSON-serializable object to TresField array.
 */
export function objectToTresFields(obj: Record<string, unknown>): TresField[] {
    const fields: TresField[] = [];
    for (const [key, value] of Object.entries(obj)) {
        if (value === undefined) continue;
        fields.push({ key, value: value as TresValue });
    }
    return fields;
}

const TRES_SKIP_KEYS = new Set(['resourcePath', 'nodeName']);

/**
 * Serialize a converted resource object into a .tres body, omitting
 * scene-only fields (`resourcePath`, `nodeName`).
 */
export function serializeResource(
    className: string,
    obj: Record<string, unknown>,
    scriptPath?: string,
): string {
    const fields: TresField[] = [];
    for (const [key, value] of Object.entries(obj)) {
        if (value === undefined || TRES_SKIP_KEYS.has(key)) continue;
        fields.push({ key, value: value as TresValue });
    }
    return serializeTres(className, fields, scriptPath);
}
