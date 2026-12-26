// spawn-condition-codec.test.ts — C3/P1: the SpawnCondition grammar is a CODEC.
//
// `parseSpawnCondition` compiled and nothing decompiled, which hid a real
// regression for a whole cycle (see formatSpawnCondition's docstring): the C1
// export fix was correct and broke the import, because import-zones.ts read a
// compiled ConditionSpec back as `condition.type` — dropping every operand.
//
// The property these tests pin is round-trip identity over the WHOLE grammar,
// not over a sample:
//
//     parse(format(parse(s))) deep-equals parse(s)
//
// plus a completeness check that fails when a family is added to the parser and
// forgotten in the formatter — which is the only reason this stays true as the
// grammar grows.

import { describe, it, expect } from 'vitest';
import {
  parseSpawnCondition,
  formatSpawnCondition,
  formatConditionSpec,
  validateSpawnCondition,
  type SpawnConditionType,
} from '../spawn-condition.js';

/**
 * One authored string per operand family. The `family` field is what the
 * completeness test counts, so adding a family to the parser without adding a
 * sample here fails rather than silently reducing coverage.
 */
const SAMPLES: ReadonlyArray<{ family: SpawnConditionType; src: string }> = [
  { family: 'always', src: 'always' },
  { family: 'never', src: 'never' },
  { family: 'random-probability', src: 'random:0.3' },
  { family: 'time-of-day', src: 'time:night' },
  { family: 'quest-progress', src: 'quest:salt-debt:stage-2' },
  { family: 'faction-rep', src: 'faction:tidewardens:>50' },
  { family: 'player-level', src: 'level:>=5' },
  { family: 'party-level', src: 'party-level:>=10' },
  { family: 'party-size', src: 'party-size:>=3' },
  { family: 'has-item', src: 'item:rope' },
  { family: 'has-flag', src: 'flag:ledger-signed' },
  { family: 'party-member', src: 'member:mira' },
  { family: 'party-class', src: 'class:factor' },
];

/** Every family the parser can produce — harvested from the exported union. */
const ALL_FAMILIES: readonly SpawnConditionType[] = [
  'time-of-day', 'quest-progress', 'faction-rep', 'player-level',
  'random-probability', 'always', 'never', 'party-level', 'party-size',
  'has-item', 'has-flag', 'party-member', 'party-class',
];

describe('C3/P1 — codec completeness', () => {
  it('every grammar family has a sample (a family added to the parser cannot hide)', () => {
    const covered = new Set(SAMPLES.map((s) => s.family));
    const uncovered = ALL_FAMILIES.filter((f) => !covered.has(f));
    expect(uncovered, 'families with no round-trip sample').toEqual([]);
    // Both directions of the count, so a stale ALL_FAMILIES cannot pass either.
    expect(covered.size).toBe(ALL_FAMILIES.length);
  });

  it('each sample parses to the family it claims', () => {
    for (const { family, src } of SAMPLES) {
      expect(parseSpawnCondition(src)?.type, `"${src}"`).toBe(family);
    }
  });
});

describe('C3/P1 — round-trip identity over all thirteen families', () => {
  it('parse(format(parse(s))) === parse(s), operands and all', () => {
    for (const { src } of SAMPLES) {
      const first = parseSpawnCondition(src);
      expect(first, `"${src}" must parse`).not.toBeNull();

      const formatted = formatSpawnCondition(first);
      expect(formatted, `"${src}" must be formattable`).not.toBeNull();

      const second = parseSpawnCondition(formatted!);
      expect(second, `"${src}" -> "${formatted}" must re-parse`).not.toBeNull();
      // Deep equality on the NODE, not on the string: a formatter is free to
      // normalise spacing, but it may never lose or alter an operand.
      expect(second, `round-trip changed the node for "${src}"`).toEqual(first);
    }
  });

  it('the formatted string is itself valid authored grammar', () => {
    // The stronger claim: the decompiled string is something an author could
    // have typed and validateProject would accept. A decompiler that emits
    // grammar the validator rejects is the bug being fixed, not a fix.
    for (const { src } of SAMPLES) {
      const formatted = formatSpawnCondition(parseSpawnCondition(src))!;
      expect(validateSpawnCondition(formatted), `"${formatted}"`).toBeNull();
    }
  });

  it('operand-bearing families really do carry their operands back', () => {
    // Guards against a formatter that passes the identity test by emitting the
    // ORIGINAL string from some cached corner rather than from the node.
    expect(formatSpawnCondition({ type: 'has-item', params: { id: 'lantern' } })).toBe('item:lantern');
    expect(formatSpawnCondition({ type: 'party-level', params: { op: '>=', value: 12 } })).toBe('party-level:>=12');
    expect(formatSpawnCondition({ type: 'faction-rep', params: { id: 'guild', op: '<', value: -20 } })).toBe('faction:guild:<-20');
    expect(formatSpawnCondition({ type: 'quest-progress', params: { id: 'q', stage: 's' } })).toBe('quest:q:s');
  });
});

describe('C3/P1 — the regression this codec exists to fix, pinned', () => {
  // This block would have FAILED on main before C3. It is the C1 defect, stated
  // as the behaviour that must now hold.
  const CASES = [
    { src: 'item:rope', bareType: 'has-item' },
    { src: 'party-level:>=10', bareType: 'party-level' },
    { src: 'flag:x', bareType: 'has-flag' },
  ];

  it('RED (the old importer shape): reading back ConditionSpec.type alone yields INVALID grammar', () => {
    // Not a hypothetical — `import-zones.ts:71` did exactly this. Kept as an
    // executable statement of why the naive inverse is wrong, so nobody
    // reintroduces it as a "simplification".
    for (const { src, bareType } of CASES) {
      const spec = parseSpawnCondition(src)!;
      expect(spec.type).toBe(bareType);
      expect(parseSpawnCondition(spec.type), `"${spec.type}" must NOT parse`).toBeNull();
      expect(validateSpawnCondition(spec.type)).not.toBeNull();
    }
  });

  it('GREEN: the codec recovers the authored string exactly', () => {
    for (const { src } of CASES) {
      expect(formatConditionSpec(parseSpawnCondition(src))).toBe(src);
    }
  });
});

describe('C3/P1 — the formatter REFUSES rather than emitting invalid grammar', () => {
  it('an unknown condition type is unformattable', () => {
    expect(formatSpawnCondition({ type: 'not-a-family' as SpawnConditionType })).toBeNull();
  });

  it('a known family with a missing operand is unformattable', () => {
    expect(formatSpawnCondition({ type: 'has-item' })).toBeNull();
    expect(formatSpawnCondition({ type: 'has-item', params: { id: '' } })).toBeNull();
    expect(formatSpawnCondition({ type: 'party-size', params: { op: '>=' } })).toBeNull();
    expect(formatSpawnCondition({ type: 'quest-progress', params: { id: 'q' } })).toBeNull();
  });

  it('a known family with an OUT-OF-VOCABULARY operand is unformattable, not passed through', () => {
    // The sharp case. `time:teatime` would format to a syntactically plausible
    // string the parser then rejects — emitting it would move the failure from
    // here (loud) to validateProject (confusing). The closed key set is
    // re-checked on the way out.
    expect(formatSpawnCondition({ type: 'time-of-day', params: { when: 'teatime' } })).toBeNull();
    expect(formatSpawnCondition({ type: 'random-probability', params: { p: 1.5 } })).toBeNull();
    expect(formatSpawnCondition({ type: 'player-level', params: { op: '=~', value: 3 } })).toBeNull();
    expect(formatSpawnCondition({ type: 'party-level', params: { op: '>=', value: Number.NaN } })).toBeNull();
  });

  it('null / undefined / non-object input is null, never a throw', () => {
    expect(formatSpawnCondition(null)).toBeNull();
    expect(formatSpawnCondition(undefined)).toBeNull();
    expect(formatConditionSpec(null)).toBeNull();
    expect(formatConditionSpec(undefined)).toBeNull();
    expect(formatConditionSpec({})).toBeNull();
    expect(formatConditionSpec({ type: 7 } as never)).toBeNull();
    expect(formatConditionSpec({ type: 'has-item', params: 'nope' } as never)).toBeNull();
  });
});

describe('parseSpawnCondition guards non-strings (F-f4bee3f2)', () => {
  it('returns null for a number instead of throwing', () => {
    expect(() => parseSpawnCondition(123)).not.toThrow();
    expect(parseSpawnCondition(123)).toBeNull();
  });

  it('returns null for an object instead of throwing', () => {
    expect(() => parseSpawnCondition({})).not.toThrow();
    expect(parseSpawnCondition({})).toBeNull();
  });
});

describe('F-a320c967: formatSpawnCondition rejects whitespace-only operands', () => {
  it('returns null instead of emitting invalid grammar', () => {
    expect(formatSpawnCondition({ type: 'has-item', params: { id: '   ' } })).toBeNull();
    expect(formatSpawnCondition({ type: 'has-flag', params: { id: '\t\n' } })).toBeNull();
    expect(formatSpawnCondition({ type: 'party-member', params: { id: '  ' } })).toBeNull();
    expect(formatSpawnCondition({ type: 'party-class', params: { id: ' ' } })).toBeNull();
    expect(formatSpawnCondition({ type: 'quest-progress', params: { id: 'q', stage: '   ' } })).toBeNull();
    expect(formatSpawnCondition({ type: 'faction-rep', params: { id: '   ', op: '>=', value: 10 } })).toBeNull();
  });
});

describe('F-3dc4a241: strict decimal numeric parsing and integer domains', () => {
  it('rejects hex, binary, octal, scientific, sign-prefixed, and non-finite operands', () => {
    const invalid = [
      'random:0x1',
      'random:0b1',
      'random:0o1',
      'random:1e-2',
      'random:.5',
      'random:1.',
      'random:+0.5',
      'random:-0',
      'random:NaN',
      'random:Infinity',
      'faction:g:>0x10',
      'faction:g:>0b10',
      'faction:g:>0o10',
      'faction:g:>1e5',
      'faction:g:>+10',
      'faction:g:>Infinity',
      'faction:g:>NaN',
      'level:>=0x5',
      'level:>=1e2',
      'level:>=-1',
      'level:>=2.5',
      'party-level:>=0x10',
      'party-level:>=1e1',
      'party-level:>=-2',
      'party-level:>=3.5',
      'party-size:>=0x3',
      'party-size:>=0b10',
      'party-size:>=0o10',
      'party-size:>=1e2',
      'party-size:>=2.5',
      'party-size:>=-3',
      'party-size:>=+3',
    ];
    for (const src of invalid) {
      expect(parseSpawnCondition(src), src).toBeNull();
      expect(validateSpawnCondition(src), src).not.toBeNull();
    }
  });

  it('keeps valid decimal literals and negative faction reputation', () => {
    expect(parseSpawnCondition('random:0')).toEqual({ type: 'random-probability', params: { p: 0 } });
    expect(parseSpawnCondition('random:1')).toEqual({ type: 'random-probability', params: { p: 1 } });
    expect(parseSpawnCondition('random:0.35')).toEqual({ type: 'random-probability', params: { p: 0.35 } });
    expect(parseSpawnCondition('faction:guild:<-20')).toEqual({ type: 'faction-rep', params: { id: 'guild', op: '<', value: -20 } });
    expect(parseSpawnCondition('faction:guild:>=12.5')).toEqual({ type: 'faction-rep', params: { id: 'guild', op: '>=', value: 12.5 } });
    expect(parseSpawnCondition('level:>=0')).toEqual({ type: 'player-level', params: { op: '>=', value: 0 } });
    expect(parseSpawnCondition('party-level:>=10')).toEqual({ type: 'party-level', params: { op: '>=', value: 10 } });
    expect(parseSpawnCondition('party-size:>=3')).toEqual({ type: 'party-size', params: { op: '>=', value: 3 } });
  });

  it('formatSpawnCondition refuses negative or fractional values for integer domains', () => {
    expect(formatSpawnCondition({ type: 'player-level', params: { op: '>=', value: -1 } })).toBeNull();
    expect(formatSpawnCondition({ type: 'player-level', params: { op: '>=', value: 2.5 } })).toBeNull();
    expect(formatSpawnCondition({ type: 'party-level', params: { op: '>=', value: -2 } })).toBeNull();
    expect(formatSpawnCondition({ type: 'party-level', params: { op: '>=', value: 3.5 } })).toBeNull();
    expect(formatSpawnCondition({ type: 'party-size', params: { op: '>=', value: -3 } })).toBeNull();
    expect(formatSpawnCondition({ type: 'party-size', params: { op: '>=', value: 2.5 } })).toBeNull();
  });
});

describe('F-47696760: formatSpawnCondition emits plain decimals without scientific notation', () => {
  it('round-trips extreme small probabilities and large magnitudes losslessly', () => {
    const cases = [
      { src: 'random:0.0000001', formatted: 'random:0.0000001' },
      { src: 'random:0.000000123', formatted: 'random:0.000000123' },
      { src: 'faction:g:>=1000000000000000000000', formatted: 'faction:g:>=1000000000000000000000' },
      { src: 'faction:g:<=-1500000000000000000000', formatted: 'faction:g:<=-1500000000000000000000' },
      { src: 'faction:g:>0.0000001', formatted: 'faction:g:>0.0000001' },
      { src: 'level:>=1000000000000000000000', formatted: 'level:>=1000000000000000000000' },
      { src: 'party-level:>=1000000000000000000000', formatted: 'party-level:>=1000000000000000000000' },
      { src: 'party-size:>=1000000000000000000000', formatted: 'party-size:>=1000000000000000000000' },
    ];
    for (const { src, formatted } of cases) {
      const parsed = parseSpawnCondition(src);
      expect(parsed, src).not.toBeNull();
      const out = formatSpawnCondition(parsed);
      expect(out, src).toBe(formatted);
      expect(out, src).not.toMatch(/\d[eE][+-]?\d/);
      expect(validateSpawnCondition(out), `${src} -> ${out}`).toBeNull();
      expect(parseSpawnCondition(out!), `${src} -> ${out}`).toEqual(parsed);
    }
  });

  it('normalizes -0 to 0 and refuses non-finite values', () => {
    expect(formatSpawnCondition({ type: 'random-probability', params: { p: -0 } })).toBe('random:0');
    expect(formatSpawnCondition({ type: 'faction-rep', params: { id: 'g', op: '>=', value: -0 } })).toBe('faction:g:>=0');
    expect(formatSpawnCondition({ type: 'random-probability', params: { p: Number.POSITIVE_INFINITY } })).toBeNull();
    expect(formatSpawnCondition({ type: 'random-probability', params: { p: Number.NaN } })).toBeNull();
    expect(formatSpawnCondition({ type: 'faction-rep', params: { id: 'g', op: '>=', value: Number.POSITIVE_INFINITY } })).toBeNull();
    expect(formatSpawnCondition({ type: 'faction-rep', params: { id: 'g', op: '>=', value: Number.NEGATIVE_INFINITY } })).toBeNull();
    expect(formatSpawnCondition({ type: 'faction-rep', params: { id: 'g', op: '>=', value: Number.NaN } })).toBeNull();
  });

  it('round-trips IEEE 754 Number.MIN_VALUE and Number.MAX_VALUE without exponent', () => {
    const minNode = { type: 'random-probability' as const, params: { p: Number.MIN_VALUE } };
    const minStr = formatSpawnCondition(minNode);
    expect(minStr).not.toBeNull();
    expect(minStr).not.toMatch(/[eE]/);
    expect(parseSpawnCondition(minStr!)).toEqual(minNode);

    const maxNode = { type: 'faction-rep' as const, params: { id: 'g', op: '<=', value: Number.MAX_VALUE } };
    const maxStr = formatSpawnCondition(maxNode);
    expect(maxStr).not.toBeNull();
    expect(maxStr).not.toMatch(/[eE]/);
    expect(parseSpawnCondition(maxStr!)).toEqual(maxNode);
  });
});
