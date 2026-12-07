// import-connections.ts — ContentPack.connections → schema ZoneConnection[]

import type { ZoneConnection, ConnectionKind } from '@world-forge/schema';
import { formatConditionSpec } from '@world-forge/schema';
import type { FidelityEntry } from './fidelity.js';
import type { ExportedConnection } from './convert-connections.js';

const VALID_CONNECTION_KINDS = new Set<ConnectionKind>([
  'passage', 'door', 'stairs', 'road', 'portal', 'secret', 'hazard',
  'channel', 'route', 'docking', 'warp', 'trail',
]);

/**
 * Restore typed connections from the pack channel.
 *
 * Returns `null` when the pack has no connections channel (legacy pack) so
 * the caller can fall back to reconstructing unlabeled bidirectional pairs
 * from zone.neighbors.
 */
export function importConnections(
  exported: ExportedConnection[] | undefined,
): { connections: ZoneConnection[]; fidelity: FidelityEntry[]; fromPack: boolean } {
  const fidelity: FidelityEntry[] = [];
  if (!Array.isArray(exported)) {
    return { connections: [], fidelity, fromPack: false };
  }
  if (exported.length === 0) {
    return { connections: [], fidelity, fromPack: true };
  }

  const connections: ZoneConnection[] = [];
  for (let i = 0; i < exported.length; i++) {
    const c = exported[i];
    if (!c || typeof c !== 'object' || Array.isArray(c)) {
      fidelity.push({
        level: 'dropped', domain: 'world', severity: 'warning',
        fieldPath: `connections[${i}]`,
        message: `Connection entry at connections[${i}] is not an object — dropped on import.`,
        reason: 'malformed-connection-dropped',
      });
      continue;
    }
    const rawFrom = c.fromZoneId ?? (c as { from?: unknown }).from;
    const rawTo = c.toZoneId ?? (c as { to?: unknown }).to;
    const fromZoneId = typeof rawFrom === 'string' ? rawFrom : rawFrom !== undefined && rawFrom !== null ? String(rawFrom) : '';
    const toZoneId = typeof rawTo === 'string' ? rawTo : rawTo !== undefined && rawTo !== null ? String(rawTo) : '';
    const kind: ConnectionKind | undefined =
      typeof c.kind === 'string' && VALID_CONNECTION_KINDS.has(c.kind)
        ? c.kind
        : c.kind
          ? undefined
          : 'passage';

    const conn: ZoneConnection = {
      fromZoneId,
      toZoneId,
      bidirectional: c.bidirectional !== false,
    };
    if (kind) conn.kind = kind;
    if (typeof c.label === 'string' && c.label.length > 0) conn.label = c.label;
    if (c.condition && typeof c.condition === 'object' && !Array.isArray(c.condition)) {
      const decompiled = formatConditionSpec(c.condition);
      if (decompiled !== null) {
        conn.condition = decompiled;
      } else {
        fidelity.push({
          level: 'approximated', domain: 'world', severity: 'warning',
          fieldPath: `connections.${fromZoneId}->${toZoneId}.condition`,
          message: `Connection ${fromZoneId} → ${toZoneId} condition (type '${String(c.condition.type)}') could not be decompiled back into SpawnCondition grammar — dropped on import.`,
          reason: 'connection-condition-not-expressible-in-grammar',
        });
      }
    } else if (c.condition !== undefined && c.condition !== null) {
      fidelity.push({
        level: 'approximated', domain: 'world', severity: 'warning',
        fieldPath: `connections.${fromZoneId}->${toZoneId}.condition`,
        message: `Connection ${fromZoneId} → ${toZoneId} condition (type '${String(c.condition)}') could not be decompiled back into SpawnCondition grammar — dropped on import.`,
        reason: 'connection-condition-not-expressible-in-grammar',
      });
    }
    connections.push(conn);
  }

  if (connections.length > 0) {
    fidelity.push({
      level: 'lossless', domain: 'world', severity: 'info',
      message: `${connections.length} connection(s) restored from pack connections[] data`,
      reason: 'connections-from-pack',
    });
  }

  return { connections, fidelity, fromPack: true };
}
