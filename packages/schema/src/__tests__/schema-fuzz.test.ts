// schema-fuzz.test.ts — Property-based fuzz tests (fast-check) for @world-forge/schema

import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import {
  advisoryValidation,
  AUTHORING_MODES,
  buildReviewSnapshot,
  createEmptyProject,
  formatSpawnCondition,
  MODE_GRID_DEFAULTS,
  normalizeProjectShape,
  parseSpawnCondition,
  scanDependencies,
  SCHEMA_VERSION,
  stampProjectSchemaVersion,
  VALID_CONNECTION_KINDS,
  VALID_DIFFICULTIES,
  VALID_GENRES,
  VALID_TONES,
  validateProject,
  validateSpawnCondition,
  WORLD_PROJECT_REQUIRED_ARRAY_FIELDS,
  type AuthoringMode,
  type ConnectionKind,
  type WorldProject,
} from '../index.js';

const CONNECTION_KIND_LIST = [...VALID_CONNECTION_KINDS] as ConnectionKind[];

const safeIdArb = fc
  .stringMatching(/^[a-z][a-z0-9-]{1,15}$/)
  .filter((s) => s !== '__proto__' && s !== 'constructor' && s !== 'prototype');

const validWorldProjectArb: fc.Arbitrary<WorldProject> = fc
  .record({
    mode: fc.constantFrom(...AUTHORING_MODES),
    id: safeIdArb,
    name: fc.string({ minLength: 1, maxLength: 32 }).filter((s) => s.trim().length > 0),
    genre: fc.constantFrom(...VALID_GENRES),
    tone: fc.constantFrom(...VALID_TONES),
    difficulty: fc.constantFrom(...VALID_DIFFICULTIES),
    zoneCount: fc.integer({ min: 1, max: 4 }),
    connectionKind: fc.constantFrom(...CONNECTION_KIND_LIST),
    includeDistrict: fc.boolean(),
    elevation: fc.integer({ min: -5, max: 10 }),
  })
  .map((cfg) => {
    const mode: AuthoringMode = cfg.mode;
    const grid = MODE_GRID_DEFAULTS[mode];
    const base = createEmptyProject(mode);
    const zoneW = Math.max(2, Math.floor(grid.width / (cfg.zoneCount + 1)));
    const zoneH = Math.max(2, Math.min(8, Math.floor(grid.height / 2)));

    const districtId = cfg.includeDistrict ? `dist-${cfg.id}` : undefined;
    const zones = Array.from({ length: cfg.zoneCount }, (_, idx) => {
      const zid = `z-${idx + 1}`;
      const nextId = idx + 1 < cfg.zoneCount ? `z-${idx + 2}` : undefined;
      const prevId = idx > 0 ? `z-${idx}` : undefined;
      const neighbors = [prevId, nextId].filter((x): x is string => x !== undefined);
      const exits = neighbors.map((targetZoneId) => ({ targetZoneId, label: `to ${targetZoneId}` }));
      return {
        id: zid,
        name: `Zone ${idx + 1}`,
        tags: [mode],
        description: `Generated zone ${idx + 1}`,
        gridX: Math.min(grid.width - zoneW, idx * zoneW),
        gridY: 0,
        gridWidth: zoneW,
        gridHeight: zoneH,
        neighbors,
        exits,
        light: 5,
        noise: 2,
        hazards: [],
        interactables: [],
        ...(districtId ? { parentDistrictId: districtId } : {}),
        elevation: cfg.elevation + idx,
        elevationRange: { floor: cfg.elevation + idx, ceiling: cfg.elevation + idx + 2 },
      };
    });

    const connections = [];
    for (let i = 0; i + 1 < zones.length; i += 1) {
      connections.push({
        fromZoneId: zones[i].id,
        toZoneId: zones[i + 1].id,
        label: `link-${i}`,
        bidirectional: true,
        kind: cfg.connectionKind,
      });
    }

    const districts = districtId
      ? [
          {
            id: districtId,
            name: 'Fuzzed District',
            zoneIds: zones.map((z) => z.id),
            tags: ['generated'],
            baseMetrics: { commerce: 50, morale: 50, safety: 50, stability: 50 },
            economyProfile: { supplyCategories: [], scarcityDefaults: {} },
          },
        ]
      : [];

    return {
      ...base,
      id: cfg.id,
      name: cfg.name,
      schemaVersion: SCHEMA_VERSION,
      genre: cfg.genre,
      tones: [cfg.tone],
      difficulty: cfg.difficulty,
      mode,
      zones,
      connections,
      districts,
      spawnPoints: [
        {
          id: 'sp-fuzz-start',
          zoneId: zones[0].id,
          gridX: zones[0].gridX,
          gridY: zones[0].gridY,
          isDefault: true,
        },
      ],
    };
  });

const spawnConditionStringArb: fc.Arbitrary<string> = fc.oneof(
  fc.constant('always'),
  fc.constant('never'),
  fc.constantFrom('day', 'night', 'dawn', 'dusk').map((t) => `time:${t}`),
  fc.integer({ min: 1, max: 99 }).map((n) => `random:${(n / 100).toFixed(2)}`),
  fc.tuple(fc.constantFrom('>', '<', '>=', '<=', '=='), fc.integer({ min: 1, max: 50 })).map(
    ([op, n]) => `level:${op}${n}`,
  ),
  fc.tuple(fc.constantFrom('>', '<', '>=', '<=', '=='), fc.integer({ min: 1, max: 50 })).map(
    ([op, n]) => `party-level:${op}${n}`,
  ),
  fc.tuple(fc.constantFrom('>', '<', '>=', '<=', '=='), fc.integer({ min: 1, max: 8 })).map(
    ([op, n]) => `party-size:${op}${n}`,
  ),
  safeIdArb.map((id) => `item:${id}`),
  safeIdArb.map((id) => `flag:${id}`),
  safeIdArb.map((id) => `member:${id}`),
  safeIdArb.map((id) => `class:${id}`),
);

describe('@world-forge/schema property-based fuzz tests (fast-check)', () => {
  it('validateProject never throws and obeys result invariants for arbitrary JSON inputs', () => {
    fc.assert(
      fc.property(fc.jsonValue(), (raw) => {
        const result = validateProject(raw as unknown as WorldProject);
        expect(typeof result.valid).toBe('boolean');
        expect(Array.isArray(result.errors)).toBe(true);
        expect(result.errorCount).toBe(result.errors.length);
        expect(result.warningCount).toBe(result.errors.length);
        expect(result.valid).toBe(result.errors.length === 0);
        expect(result.schemaVersion).toBe(SCHEMA_VERSION);
      }),
      { numRuns: 100 },
    );
  });

  it('normalizeProjectShape backfills all required arrays and never causes validateProject to throw', () => {
    fc.assert(
      fc.property(fc.dictionary(fc.string({ maxLength: 24 }), fc.jsonValue()), (rawObj) => {
        // Without allowBareObject, arbitrary dictionaries either fail evidence check (null) or normalize cleanly.
        const strictNormalized = normalizeProjectShape(rawObj);
        if (strictNormalized !== null) {
          for (const field of WORLD_PROJECT_REQUIRED_ARRAY_FIELDS) {
            expect(Array.isArray(strictNormalized[field])).toBe(true);
          }
        }

        const normalized = normalizeProjectShape(rawObj, { allowBareObject: true });
        expect(normalized).not.toBeNull();
        if (!normalized) return;

        for (const field of WORLD_PROJECT_REQUIRED_ARRAY_FIELDS) {
          expect(Array.isArray(normalized[field])).toBe(true);
        }
        expect(normalized.map.gridWidth).toBeGreaterThan(0);
        expect(normalized.map.gridHeight).toBeGreaterThan(0);
        expect(normalized.map.tileSize).toBeGreaterThan(0);

        const stampedOnce = stampProjectSchemaVersion(normalized);
        const stampedTwice = stampProjectSchemaVersion(stampedOnce);
        expect(stampedTwice.schemaVersion).toBe(stampedOnce.schemaVersion);

        const validation = validateProject(stampedOnce);
        expect(validation.schemaVersion).toBe(SCHEMA_VERSION);
        expect(validation.errorCount).toBe(validation.errors.length);
      }),
      { numRuns: 75 },
    );
  });

  it('generated valid WorldProjects preserve validity and review invariants across JSON round-trips', () => {
    fc.assert(
      fc.property(validWorldProjectArb, (project) => {
        const direct = validateProject(project);
        expect(direct.valid).toBe(true);
        expect(direct.errors).toEqual([]);

        const roundTripped = JSON.parse(JSON.stringify(project)) as WorldProject;
        const afterRoundTrip = validateProject(roundTripped);
        expect(afterRoundTrip.valid).toBe(true);
        expect(afterRoundTrip.errorCount).toBe(0);

        const snapshot = buildReviewSnapshot(roundTripped, { suppressUnknownPrefixWarnings: true });
        expect(snapshot.validation.valid).toBe(true);
        expect(snapshot.counts.zones).toBe(project.zones.length);
        expect(snapshot.counts.connections).toBe(project.connections.length);
        expect(snapshot.schemaVersion).toBe(SCHEMA_VERSION);

        const advisory = advisoryValidation(roundTripped);
        expect(Array.isArray(advisory.items)).toBe(true);

        const deps = scanDependencies(roundTripped);
        expect(deps.summary.broken).toBe(0);
      }),
      { numRuns: 75 },
    );
  });

  it('parseSpawnCondition and validateSpawnCondition never throw on arbitrary strings and round-trip canonical conditions', () => {
    fc.assert(
      fc.property(fc.string(), (arbitrary) => {
        const parsed = parseSpawnCondition(arbitrary);
        const err = validateSpawnCondition(arbitrary);
        expect(err === null || typeof err === 'string').toBe(true);
        if (parsed !== null) {
          expect(typeof parsed.type).toBe('string');
          expect(err).toBeNull();
        }
      }),
      { numRuns: 100 },
    );

    fc.assert(
      fc.property(spawnConditionStringArb, (cond) => {
        const parsed = parseSpawnCondition(cond);
        expect(parsed).not.toBeNull();
        if (!parsed) return;
        const formatted = formatSpawnCondition(parsed);
        expect(typeof formatted).toBe('string');
        const reparsed = parseSpawnCondition(formatted);
        expect(reparsed).toEqual(parsed);
      }),
      { numRuns: 75 },
    );
  });
});
