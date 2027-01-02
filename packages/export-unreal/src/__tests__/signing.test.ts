import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { exportToUnreal } from '../export.js';
import {
  signMeta,
  composeSignedMeta,
  signPackDirectory,
  collectPackPayloadDigests,
  collectPackPayloadDigestsSync,
  verifyPackSignature,
  verifyPackPayloadOnDisk,
  canonicalize,
} from '../signing.js';
import { createHash } from 'node:crypto';
import type { UnrealPackMeta } from '../export.js';
import { minimalProject } from '../../../schema/src/__tests__/fixtures/minimal.js';

function exportSigned() {
  const result = exportToUnreal(minimalProject);
  if (!result.success) throw new Error('export failed');
  return {
    ...result,
    contentPack: {
      ...result.contentPack,
      Meta: composeSignedMeta(result.contentPack.Meta),
    },
  };
}

function baseMeta(): UnrealPackMeta {
  return {
    Id: 'pack-x',
    Name: 'Pack X',
    Description: 'x',
    Version: '1.0.0',
    SourceProjectId: 'pack-x',
    TileSizeCm: 100,
    SourceTileSizePx: 32,
    FormatVersion: '1.1.0',
  };
}

describe('signMeta', () => {
  it('produces a stable hex digest for the same meta', () => {
    const meta = baseMeta();
    const a = signMeta(meta);
    const b = signMeta(meta);
    expect(a.algorithm).toBe('sha256');
    expect(a.value).toBe(b.value);
    expect(a.value).toMatch(/^[0-9a-f]{64}$/);
    expect(a.signedFields.length).toBeGreaterThan(0);
    expect(a.signedFields).not.toContain('Signature');
  });

  it('produces a different digest when any signed field changes', () => {
    const a = signMeta(baseMeta());
    const b = signMeta({ ...baseMeta(), Name: 'Pack Y' });
    expect(a.value).not.toBe(b.value);
  });
});

describe('composeSignedMeta', () => {
  it('attaches a Signature field that matches signMeta', () => {
    const meta = baseMeta();
    const composed = composeSignedMeta(meta);
    expect(composed.Signature).toBeDefined();
    expect(composed.Signature?.algorithm).toBe('sha256');
    expect(composed.Signature?.value).toBe(signMeta(meta).value);
  });

  it('is deterministic — composing twice yields the same signature value', () => {
    const meta = baseMeta();
    const a = composeSignedMeta(meta);
    const b = composeSignedMeta(meta);
    expect(a.Signature?.value).toBe(b.Signature?.value);
  });
});

describe('verifyPackSignature', () => {
  it('returns valid=true on an untouched signed meta', () => {
    const signed = composeSignedMeta(baseMeta());
    const result = verifyPackSignature(signed);
    expect(result.valid).toBe(true);
  });

  it('returns valid=false with a reason on tampered meta', () => {
    const signed = composeSignedMeta(baseMeta());
    // Tamper: change the name after signing.
    const tampered: UnrealPackMeta = { ...signed, Name: 'Tampered Name' };
    const result = verifyPackSignature(tampered);
    expect(result.valid).toBe(false);
    expect(result.reason).toContain('mismatch');
  });

  it('returns valid=false when there is no Signature', () => {
    const result = verifyPackSignature(baseMeta());
    expect(result.valid).toBe(false);
    expect(result.reason).toContain('no Signature');
  });

  it('rejects unsupported algorithm', () => {
    const signed = composeSignedMeta(baseMeta());
    const weird = {
      ...signed,
      Signature: { ...signed.Signature!, algorithm: 'md5' as unknown as 'sha256' },
    } as UnrealPackMeta;
    const result = verifyPackSignature(weird);
    expect(result.valid).toBe(false);
  });
});

describe('exportToUnreal signing integration', () => {
  it('has no Signature when signing option is omitted (backward compat)', () => {
    const result = exportToUnreal(minimalProject);
    if (!result.success) throw new Error('export failed');
    expect(result.contentPack.Meta.Signature).toBeUndefined();
  });

  it('attaches a Signature when composeSignedMeta is applied after export (F-36785d5f)', () => {
    const result = exportSigned();
    const sig = result.contentPack.Meta.Signature;
    expect(sig).toBeDefined();
    expect(sig?.algorithm).toBe('sha256');
    expect(sig?.value).toMatch(/^[0-9a-f]{64}$/);
    expect(sig?.signedFields.length).toBeGreaterThan(0);
  });

  it('verifyPackSignature succeeds on a freshly exported signed pack', () => {
    const result = exportSigned();
    expect(verifyPackSignature(result.contentPack.Meta).valid).toBe(true);
  });

  it('tampering with an exported signed pack fails verification', () => {
    const result = exportSigned();
    const tampered: UnrealPackMeta = { ...result.contentPack.Meta, Name: 'Different Name' };
    expect(verifyPackSignature(tampered).valid).toBe(false);
  });

  it('signature shape is stable across two exports of the same project', () => {
    const a = exportSigned();
    const b = exportSigned();
    expect(a.contentPack.Meta.Signature?.value).toBe(b.contentPack.Meta.Signature?.value);
  });

  it('F-36785d5f: exportToUnreal itself does not attach a Signature (browser-safe)', () => {
    const result = exportToUnreal(minimalProject, { signing: { algorithm: 'sha256' } });
    if (!result.success) throw new Error('export failed');
    expect(result.contentPack.Meta.Signature).toBeUndefined();
    expect(result.warnings.some((w) => w.includes('signing'))).toBe(true);
  });
});

describe('on-disk signing safety (F-385f9fbd, F-97058e91)', () => {
  let tmpDir: string;

  beforeAll(async () => {
    tmpDir = await mkdtemp(join(tmpdir(), 'wf-ue-signing-'));
  });

  afterAll(async () => {
    await rm(tmpDir, { recursive: true, force: true });
  });

  it('F-97058e91: rejects Meta-only signatures when verifying against a pack directory', async () => {
    const packDir = join(tmpDir, 'meta-only-pack');
    await mkdir(join(packDir, 'zones'), { recursive: true });
    await writeFile(join(packDir, 'zones', 'z.json'), '{"tampered":true}');
    const metaOnly = composeSignedMeta(baseMeta());

    // Pure in-memory Meta-only check still passes.
    expect(verifyPackSignature(metaOnly).valid).toBe(true);

    // On-disk checks fail closed by default.
    const syncRes = verifyPackSignature(metaOnly, { packDir });
    expect(syncRes.valid).toBe(false);
    expect(syncRes.reason).toMatch(/Meta-only|Signature\.files/i);

    const asyncRes = await verifyPackPayloadOnDisk(metaOnly, packDir);
    expect(asyncRes.valid).toBe(false);
    expect(asyncRes.reason).toMatch(/Meta-only|Signature\.files/i);

    // Explicit opt-in preserves legacy acceptance for callers that ask for it.
    expect(verifyPackSignature(metaOnly, { packDir, allowMetaOnly: true }).valid).toBe(true);
    expect((await verifyPackPayloadOnDisk(metaOnly, packDir, { allowMetaOnly: true })).valid).toBe(true);
  });

  it('F-385f9fbd: fails closed on symlinked directories or payload files inside packDir', async () => {
    const packDir = join(tmpDir, 'symlink-pack');
    const outsideDir = join(tmpDir, 'outside-zones');
    await mkdir(packDir, { recursive: true });
    await mkdir(outsideDir, { recursive: true });
    await writeFile(join(outsideDir, 'evil.json'), '{"injected":true}');
    await writeFile(join(packDir, 'connections.json'), '[]');

    const linkType = process.platform === 'win32' ? 'junction' : 'dir';
    try {
      await symlink(outsideDir, join(packDir, 'zones'), linkType);
    } catch {
      return;
    }

    await expect(collectPackPayloadDigests(packDir)).rejects.toThrow(/symlink/i);
    expect(() => collectPackPayloadDigestsSync(packDir)).toThrow(/symlink/i);

    const signed = await signPackDirectory(baseMeta(), tmpDir).catch(() => composeSignedMeta(baseMeta(), { files: {} }));
    const verifySync = verifyPackSignature(signed, { packDir });
    expect(verifySync.valid).toBe(false);
    expect(verifySync.reason).toMatch(/symlink/i);

    const verifyAsync = await verifyPackPayloadOnDisk(signed, packDir);
    expect(verifyAsync.valid).toBe(false);
    expect(verifyAsync.reason).toMatch(/symlink/i);
  });

  it('F-385f9fbd: fails closed on symlinked packDir root itself', async () => {
    const realPack = join(tmpDir, 'real-pack-root');
    const linkPack = join(tmpDir, 'link-pack-root');
    await mkdir(join(realPack, 'zones'), { recursive: true });
    await writeFile(join(realPack, 'connections.json'), '[]');

    const linkType = process.platform === 'win32' ? 'junction' : 'dir';
    try {
      await symlink(realPack, linkPack, linkType);
    } catch {
      return;
    }

    const signed = await signPackDirectory(baseMeta(), realPack);
    expect((await verifyPackPayloadOnDisk(signed, realPack)).valid).toBe(true);
    expect((await verifyPackPayloadOnDisk(signed, linkPack)).valid).toBe(false);
    expect(verifyPackSignature(signed, { packDir: linkPack }).valid).toBe(false);
  });

  it('F-3783ebbd: rejects colons (Windows drive prefixes / ADS) and control characters in Signature.files paths', () => {
    const validHash = 'a'.repeat(64);
    for (const badPath of [
      'C:/Windows/win.ini',
      'zones/foo:stream.json',
      'zones/null\x00byte.json',
      'zones/line\nbreak.json',
    ]) {
      const signed = composeSignedMeta(baseMeta(), { files: { [badPath]: validHash } });
      const res = verifyPackSignature(signed);
      expect(res.valid, `expected rejection for ${JSON.stringify(badPath)}`).toBe(false);
      expect(res.reason).toMatch(/malformed/i);
    }
  });

  it('4c492560: collectPackPayloadDigests hashes in parallel and honors precomputedDigests while hashing remaining files', async () => {
    const packDir = join(tmpDir, 'parallel-digests-pack');
    await mkdir(join(packDir, 'zones'), { recursive: true });
    await writeFile(join(packDir, 'connections.json'), '[]');
    const precomputed: Record<string, string> = {};
    for (let i = 0; i < 24; i++) {
      const rel = `zones/zone-${String(i).padStart(2, '0')}.json`;
      const body = JSON.stringify({ Id: `zone-${i}`, Index: i });
      await writeFile(join(packDir, 'zones', `zone-${String(i).padStart(2, '0')}.json`), body);
      if (i < 12) {
        precomputed[rel] = createHash('sha256').update(body, 'utf8').digest('hex');
      }
    }

    const syncDigests = collectPackPayloadDigestsSync(packDir);
    const asyncDigests = await collectPackPayloadDigests(packDir);
    const mixedDigests = await collectPackPayloadDigests(packDir, 'sha256', precomputed);

    expect(Object.keys(asyncDigests)).toHaveLength(25);
    expect(asyncDigests).toEqual(syncDigests);
    expect(mixedDigests).toEqual(syncDigests);
  });
});

describe('F-2b499885: verifyPackSignature downgrade and malformed-digest hardening', () => {
  const hashFor = (meta: UnrealPackMeta, fields: string[]) =>
    createHash('sha256').update(canonicalize(meta, fields)).digest('hex');

  it('rejects duplicate field names in signedFields', () => {
    const meta = baseMeta();
    const fields = ['FormatVersion', 'Id', 'SourceProjectId', 'TileSizeCm', 'Id'];
    const signed: UnrealPackMeta = {
      ...meta,
      Signature: { algorithm: 'sha256', value: hashFor(meta, fields), signedFields: fields },
    };
    const res = verifyPackSignature(signed);
    expect(res.valid).toBe(false);
    expect(res.reason).toMatch(/duplicate/i);
  });

  it('rejects "Signature" inside signedFields', () => {
    const meta = baseMeta();
    const fields = ['FormatVersion', 'Id', 'SourceProjectId', 'TileSizeCm', 'Signature'];
    const signed: UnrealPackMeta = {
      ...meta,
      Signature: { algorithm: 'sha256', value: hashFor(meta, fields), signedFields: fields },
    };
    const res = verifyPackSignature(signed);
    expect(res.valid).toBe(false);
    expect(res.reason).toMatch(/Signature/);
  });

  it('rejects signedFields subsets omitting required downgrade-protection fields', () => {
    const meta = baseMeta();
    const cases: Array<[string, string[]]> = [
      ['FormatVersion', ['Id', 'SourceProjectId', 'TileSizeCm']],
      ['Id', ['FormatVersion', 'SourceProjectId', 'TileSizeCm']],
      ['SourceProjectId', ['FormatVersion', 'Id', 'TileSizeCm']],
      ['TileSizeCm', ['FormatVersion', 'Id', 'SourceProjectId']],
      ['minimal Name-only', ['Name']],
    ];
    for (const [missing, fields] of cases) {
      const signed: UnrealPackMeta = {
        ...meta,
        Signature: { algorithm: 'sha256', value: hashFor(meta, fields), signedFields: fields },
      };
      const res = verifyPackSignature(signed);
      expect(res.valid, `expected rejection when omitting ${missing}`).toBe(false);
      expect(res.reason).toMatch(/missing required field/i);
    }
  });

  it('rejects non-hex or wrong-length Signature.value', () => {
    const signed = composeSignedMeta(baseMeta());
    for (const badValue of ['', 'deadbeef', 'z'.repeat(64), 'a'.repeat(63), 'a'.repeat(65)]) {
      const tampered: UnrealPackMeta = {
        ...signed,
        Signature: { ...signed.Signature!, value: badValue },
      };
      const res = verifyPackSignature(tampered);
      expect(res.valid, `expected rejection for value=${JSON.stringify(badValue)}`).toBe(false);
      expect(res.reason).toMatch(/malformed|64-character hex/i);
    }
  });

  it('accepts uppercase valid 64-character hex Signature.value', () => {
    const signed = composeSignedMeta(baseMeta());
    const upper: UnrealPackMeta = {
      ...signed,
      Signature: { ...signed.Signature!, value: signed.Signature!.value.toUpperCase() },
    };
    const res = verifyPackSignature(upper);
    expect(res.valid).toBe(true);
  });
});
