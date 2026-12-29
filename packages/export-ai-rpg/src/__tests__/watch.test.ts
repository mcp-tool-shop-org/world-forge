import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { readFileSync, type FSWatcher } from 'node:fs';
import { mkdtemp, writeFile, readFile, rename, rm, access } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import {
  formatFidelitySummary,
  printFidelityLine,
  printWarningsAndFidelityList,
  watchProjectExport,
  type WatchRebuildEvent,
} from '../watch.js';
import { buildFidelityReport } from '../fidelity.js';
import { minimalProject } from '../../../schema/src/__tests__/fixtures/minimal.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

function makeAiRpgValidProject(zoneName = 'Entrance Hall') {
  return {
    ...minimalProject,
    zones: minimalProject.zones.map((z, idx) => (idx === 0 ? { ...z, name: zoneName } : z)),
    encounterAnchors: minimalProject.encounterAnchors.map((ea) => ({
      ...ea,
      encounterType: 'patrol',
    })),
    dialogues: minimalProject.dialogues.map((d) => ({
      ...d,
      speakers: ['npc-keeper'],
    })),
  };
}

function waitForRebuild(
  events: WatchRebuildEvent[],
  predicate: (ev: WatchRebuildEvent) => boolean,
  timeoutMs = 5_000,
): { promise: Promise<WatchRebuildEvent>; notify: (ev: WatchRebuildEvent) => void } {
  let resolveFn!: (ev: WatchRebuildEvent) => void;
  let rejectFn!: (err: Error) => void;
  let done = false;
  const timer = setTimeout(() => {
    if (!done) {
      done = true;
      rejectFn(new Error(`Timed out after ${timeoutMs}ms waiting for watch rebuild (saw ${events.length} events)`));
    }
  }, timeoutMs);

  const promise = new Promise<WatchRebuildEvent>((res, rej) => {
    resolveFn = res;
    rejectFn = rej;
  });

  const checkExisting = events.find(predicate);
  if (checkExisting) {
    done = true;
    clearTimeout(timer);
    resolveFn(checkExisting);
  }

  const notify = (ev: WatchRebuildEvent) => {
    if (!done && predicate(ev)) {
      done = true;
      clearTimeout(timer);
      resolveFn(ev);
    }
  };

  return { promise, notify };
}

describe('watchProjectExport (AIR-FT-008)', () => {
  let workDir: string;

  beforeEach(async () => {
    workDir = await mkdtemp(join(tmpdir(), 'wf-watch-'));
  });

  afterEach(async () => {
    await rm(workDir, { recursive: true, force: true });
  });

  it('browser-safe barrel guardrail: src/index.ts does not import or re-export watch.ts or node:* builtins', () => {
    const indexSrc = readFileSync(join(__dirname, '..', 'index.ts'), 'utf8');
    expect(indexSrc).not.toMatch(/watch/);
    expect(indexSrc).not.toMatch(/['"]node:/);
  });

  it('fails fast when --out is an existing file or projectPath is missing/directory', async () => {
    const projectPath = join(workDir, 'project.json');
    await writeFile(projectPath, JSON.stringify(makeAiRpgValidProject(), null, 2));

    const fileOutPath = join(workDir, 'not-a-dir.txt');
    await writeFile(fileOutPath, 'file');
    const errors1: string[] = [];
    const res1 = await watchProjectExport({
      projectPath,
      outDir: fileOutPath,
      error: (...args) => errors1.push(args.join(' ')),
    });
    expect(res1.started).toBe(false);
    expect(errors1.join('\n')).toContain('already exists and is a file');

    const errors2: string[] = [];
    const res2 = await watchProjectExport({
      projectPath: join(workDir, 'missing.json'),
      outDir: join(workDir, 'out-missing'),
      error: (...args) => errors2.push(args.join(' ')),
    });
    expect(res2.started).toBe(false);
    expect(errors2.join('\n')).toContain('cannot read');

    const errors3: string[] = [];
    const res3 = await watchProjectExport({
      projectPath: workDir,
      outDir: join(workDir, 'out-dir-input'),
      error: (...args) => errors3.push(args.join(' ')),
    });
    expect(res3.started).toBe(false);
    expect(errors3.join('\n')).toContain('is a directory');
  });

  it('performs immediate initial compile, honors profile/emitSchemaVersion, and aborts cleanly', async () => {
    const projectPath = join(workDir, 'project.json');
    const outDir = join(workDir, 'out');
    await writeFile(projectPath, JSON.stringify(makeAiRpgValidProject('Initial Hall'), null, 2));

    const controller = new AbortController();
    const logs: string[] = [];
    const events: WatchRebuildEvent[] = [];

    const watchPromise = watchProjectExport({
      projectPath,
      outDir,
      signal: controller.signal,
      debounceMs: 80,
      profile: 'debug',
      emitSchemaVersion: false,
      verbose: true,
      log: (...args) => logs.push(args.join(' ')),
      error: (...args) => logs.push(args.join(' ')),
      onRebuild: (ev) => {
        events.push(ev);
        if (ev.attempt === 1) controller.abort();
      },
    });

    const summary = await watchPromise;
    expect(summary.started).toBe(true);
    expect(summary.buildsCompleted).toBe(1);
    expect(summary.buildsSucceeded).toBe(1);
    expect(events[0].trigger).toBe('initial');
    expect(events[0].success).toBe(true);

    const contentPack = JSON.parse(await readFile(join(outDir, 'content-pack.json'), 'utf8'));
    expect('_debug' in contentPack).toBe(false);
    expect(contentPack.schemaVersion).toBeUndefined();
    expect(contentPack.zones[0].name).toBe('Initial Hall');
    const debugMeta = JSON.parse(await readFile(join(outDir, 'debug.json'), 'utf8'));
    expect(debugMeta.fidelityVerbose).toBe(true);
    expect(debugMeta.schemaVersion).toBeTruthy();
    expect(logs.join('\n')).toContain('Verbose Diagnostics');
    expect(logs.join('\n')).toContain('Watch stopped.');
  });

  it('coalesces rapid burst writes with trailing debounce and updates to latest content', async () => {
    const projectPath = join(workDir, 'project.json');
    const outDir = join(workDir, 'out');
    await writeFile(projectPath, JSON.stringify(makeAiRpgValidProject('Burst-0'), null, 2));

    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const controller = new AbortController();
      const events: WatchRebuildEvent[] = [];
      let emitFsChange: ((eventType: 'rename' | 'change', filename: string) => void) | null = null;
      let watcherClosed = false;

      const fakeFsWatch = ((
        _dir: unknown,
        _opts: unknown,
        listener?: (eventType: 'rename' | 'change', filename: string) => void,
      ) => {
        emitFsChange = listener ?? null;
        return {
          close: () => {
            watcherClosed = true;
          },
          on: () => {},
        } as unknown as FSWatcher;
      }) as unknown as typeof import('node:fs').watch;

      const createRebuildGate = (predicate: (ev: WatchRebuildEvent) => boolean) => {
        let resolveFn!: (ev: WatchRebuildEvent) => void;
        let done = false;
        const promise = new Promise<WatchRebuildEvent>((res) => {
          resolveFn = res;
        });
        const existing = events.find(predicate);
        if (existing) {
          done = true;
          resolveFn(existing);
        }
        return {
          promise,
          notify: (ev: WatchRebuildEvent) => {
            if (!done && predicate(ev)) {
              done = true;
              resolveFn(ev);
            }
          },
        };
      };

      const gateInitial = createRebuildGate((e) => e.attempt === 1);
      let gateBurst: ReturnType<typeof createRebuildGate> | null = null;

      const watchPromise = watchProjectExport({
        projectPath,
        outDir,
        signal: controller.signal,
        debounceMs: 120,
        fsWatch: fakeFsWatch,
        log: () => {},
        error: () => {},
        onRebuild: (ev) => {
          events.push(ev);
          gateInitial.notify(ev);
          gateBurst?.notify(ev);
        },
      });

      await gateInitial.promise;
      expect(emitFsChange).not.toBeNull();

      gateBurst = createRebuildGate((e) => e.attempt === 2 && e.success);
      for (let i = 1; i <= 5; i++) {
        await writeFile(projectPath, JSON.stringify(makeAiRpgValidProject(`Burst-${i}`), null, 2));
        emitFsChange!('change', 'project.json');
        if (i < 5) {
          // Advance less than debounceMs between writes to verify trailing debounce resets on each write.
          vi.advanceTimersByTime(60);
        }
      }

      // Just before trailing debounce expires: still only the initial build has run.
      vi.advanceTimersByTime(119);
      await Promise.resolve();
      expect(events).toHaveLength(1);

      // Crossing the 120ms trailing window fires a single coalesced rebuild.
      vi.advanceTimersByTime(1);
      const burstEvent = await gateBurst.promise;
      expect(burstEvent.trigger).toBe('change');
      expect(burstEvent.success).toBe(true);

      // Advancing well beyond another debounce window proves no stray extra rebuilds are scheduled.
      vi.advanceTimersByTime(500);
      await Promise.resolve();
      expect(events).toHaveLength(2);

      controller.abort();
      const summary = await watchPromise;

      expect(watcherClosed).toBe(true);
      expect(summary.buildsCompleted).toBe(2);
      expect(summary.buildsSucceeded).toBe(2);
      const contentPack = JSON.parse(await readFile(join(outDir, 'content-pack.json'), 'utf8'));
      expect(contentPack.zones[0].name).toBe('Burst-5');
    } finally {
      vi.useRealTimers();
    }
  });

  it('survives atomic rename-on-save across multiple saves and prunes stale optional sidecars', async () => {
    const projectPath = join(workDir, 'project.json');
    const outDir = join(workDir, 'out');
    const withAssets = {
      ...makeAiRpgValidProject('Rename-0'),
      assets: [{ id: 'bg-1', kind: 'background', label: 'Hall', path: 'assets/hall.png', tags: [] }],
      zones: makeAiRpgValidProject('Rename-0').zones.map((z, idx) =>
        idx === 0 ? { ...z, backgroundId: 'bg-1' } : z,
      ),
    };
    await writeFile(projectPath, JSON.stringify(withAssets, null, 2));

    const controller = new AbortController();
    const events: WatchRebuildEvent[] = [];
    const wait1 = waitForRebuild(events, (e) => e.attempt === 1);
    let wait2: ReturnType<typeof waitForRebuild> | null = null;
    let wait3: ReturnType<typeof waitForRebuild> | null = null;

    const watchPromise = watchProjectExport({
      projectPath,
      outDir,
      signal: controller.signal,
      debounceMs: 60,
      log: () => {},
      error: () => {},
      onRebuild: (ev) => {
        events.push(ev);
        wait1.notify(ev);
        wait2?.notify(ev);
        wait3?.notify(ev);
      },
    });

    await wait1.promise;
    await access(join(outDir, 'assets.json'));

    // First atomic rename-on-save (removes assets -> prunes stale assets.json)
    wait2 = waitForRebuild(events, (e) => e.attempt === 2);
    const tmp1 = join(workDir, '.project.json.save1.tmp');
    await writeFile(tmp1, JSON.stringify(makeAiRpgValidProject('Rename-1'), null, 2));
    await rename(tmp1, projectPath);
    await wait2.promise;

    let assetsStillExists = true;
    try {
      await access(join(outDir, 'assets.json'));
    } catch {
      assetsStillExists = false;
    }
    expect(assetsStillExists).toBe(false);

    // Second atomic rename-on-save proves directory watcher stays alive after inode swap
    wait3 = waitForRebuild(events, (e) => e.attempt === 3);
    const tmp2 = join(workDir, '.project.json.save2.tmp');
    await writeFile(tmp2, JSON.stringify(makeAiRpgValidProject('Rename-2'), null, 2));
    await rename(tmp2, projectPath);
    await wait3.promise;

    controller.abort();
    await watchPromise;

    const contentPack = JSON.parse(await readFile(join(outDir, 'content-pack.json'), 'utf8'));
    expect(contentPack.zones[0].name).toBe('Rename-2');
  });

  it('survives bad JSON, schema validation errors, and AI RPG blockers without clobbering last-known-good outputs, then recovers', async () => {
    const projectPath = join(workDir, 'project.json');
    const outDir = join(workDir, 'out');
    await writeFile(projectPath, JSON.stringify(makeAiRpgValidProject('Good-1'), null, 2));

    const controller = new AbortController();
    const events: WatchRebuildEvent[] = [];
    const errors: string[] = [];
    const wait1 = waitForRebuild(events, (e) => e.attempt === 1);
    let currentWait: ReturnType<typeof waitForRebuild> | null = null;

    const watchPromise = watchProjectExport({
      projectPath,
      outDir,
      signal: controller.signal,
      debounceMs: 60,
      strict: true,
      log: () => {},
      error: (...args) => errors.push(args.join(' ')),
      onRebuild: (ev) => {
        events.push(ev);
        wait1.notify(ev);
        currentWait?.notify(ev);
      },
    });

    await wait1.promise;
    const goodBefore = await readFile(join(outDir, 'content-pack.json'), 'utf8');
    expect(JSON.parse(goodBefore).zones[0].name).toBe('Good-1');
    expect(errors.join('\n')).toContain('[watch:--strict]');

    // 1. Corrupt JSON
    currentWait = waitForRebuild(events, (e) => e.attempt === 2);
    await writeFile(projectPath, '{ not valid json');
    const badJsonEv = await currentWait.promise;
    expect(badJsonEv.success).toBe(false);
    expect(await readFile(join(outDir, 'content-pack.json'), 'utf8')).toBe(goodBefore);

    // 2. Schema validation error
    currentWait = waitForRebuild(events, (e) => e.attempt === 3);
    await writeFile(projectPath, JSON.stringify({ ...makeAiRpgValidProject(), zones: [] }, null, 2));
    const schemaErrEv = await currentWait.promise;
    expect(schemaErrEv.success).toBe(false);
    expect(await readFile(join(outDir, 'content-pack.json'), 'utf8')).toBe(goodBefore);

    // 3. AI RPG encounter blocker
    currentWait = waitForRebuild(events, (e) => e.attempt === 4);
    await writeFile(
      projectPath,
      JSON.stringify(
        {
          ...makeAiRpgValidProject(),
          encounterAnchors: minimalProject.encounterAnchors.map((ea) => ({ ...ea, encounterType: 'combat' })),
        },
        null,
        2,
      ),
    );
    const blockerEv = await currentWait.promise;
    expect(blockerEv.success).toBe(false);
    expect(await readFile(join(outDir, 'content-pack.json'), 'utf8')).toBe(goodBefore);

    // 4. Recover with valid edit
    currentWait = waitForRebuild(events, (e) => e.attempt === 5);
    await writeFile(projectPath, JSON.stringify(makeAiRpgValidProject('Recovered-Hall'), null, 2));
    const recoveredEv = await currentWait.promise;
    expect(recoveredEv.success).toBe(true);

    controller.abort();
    const summary = await watchPromise;
    expect(summary.buildsSucceeded).toBe(2);

    const afterPack = JSON.parse(await readFile(join(outDir, 'content-pack.json'), 'utf8'));
    expect(afterPack.zones[0].name).toBe('Recovered-Hall');
    const combinedErrors = errors.join('\n');
    expect(combinedErrors).toContain('not valid JSON');
    expect(combinedErrors).toContain('Validation failed');
    expect(combinedErrors).toContain('AI RPG export blocked');
  });

  it('F-cc3347e1: formats fidelity summary (including unmeasured) and indents multi-line fidelity entries', () => {
    const emptyReport = buildFidelityReport([]);
    expect(formatFidelitySummary(emptyReport)).toBe('unmeasured');

    const emptyLogs: string[] = [];
    printWarningsAndFidelityList([], emptyReport, (...args) => emptyLogs.push(args.join(' ')));
    expect(emptyLogs).toEqual(['Fidelity: unmeasured']);

    const observedReport = buildFidelityReport([
      {
        level: 'lossless',
        domain: 'zones',
        severity: 'info',
        message: 'Preserved zone cleanly.',
        reason: 'zone-preserved',
      },
      {
        level: 'approximated',
        domain: 'entities',
        severity: 'warning',
        message: 'First line\n  continuation line\n\nlast line',
        reason: 'entity-approx',
      },
    ]);
    expect(formatFidelitySummary(observedReport)).toBe('50% lossless (1 lossless, 1 approximated, 0 dropped of 2)');

    const logs: string[] = [];
    printWarningsAndFidelityList([], observedReport, (...args) => logs.push(args.join(' ')));
    expect(logs[0]).toBe('Fidelity:');
    expect(logs[1]).toBe('  Summary: 50% lossless (1 lossless, 1 approximated, 0 dropped of 2)');
    expect(logs[3]).toBe('  [approximated/entities] entity-approx: First line');
    expect(logs[4]).toBe('    continuation line');
    expect(logs[5]).toBe('    last line');

    const verboseLogs: string[] = [];
    printFidelityLine(observedReport.entries[1], '    ', (...args) => verboseLogs.push(args.join(' ')));
    expect(verboseLogs).toEqual([
      '    [approximated/entities] entity-approx: First line',
      '      continuation line',
      '      last line',
    ]);
  });

  it('F-c20f2acc: watch --verbose validation failure emits diagnostic summary without duplicating error lines', async () => {
    const projectPath = join(workDir, 'invalid-watch.json');
    const outDir = join(workDir, 'out-invalid-watch');
    await writeFile(projectPath, JSON.stringify({ ...makeAiRpgValidProject(), zones: [] }, null, 2));

    const controller = new AbortController();
    const errors: string[] = [];

    await watchProjectExport({
      projectPath,
      outDir,
      signal: controller.signal,
      debounceMs: 60,
      profile: 'debug',
      verbose: true,
      log: () => {},
      error: (...args) => errors.push(args.join(' ')),
      onRebuild: () => controller.abort(),
    });

    const combined = errors.join('\n');
    const [beforeVerbose, afterVerbose] = combined.split('--- Verbose Diagnostics ---');
    expect(afterVerbose).toBeDefined();
    const errorLinesBefore = beforeVerbose
      .split(/\r?\n/)
      .filter((line) => /^\s+\[.+\]\s+/.test(line));
    expect(errorLinesBefore.length).toBeGreaterThan(0);
    for (const errLine of errorLinesBefore) {
      expect(afterVerbose).not.toContain(errLine.trim());
    }
    expect(afterVerbose).toContain(`Input: ${projectPath}`);
    expect(afterVerbose).toContain('Profile: debug');
    expect(afterVerbose).toContain(`Error count: ${errorLinesBefore.length}`);
  });

  it('F-2e971b53: watchProjectExport enforces semanticPolicy strict blockers and renders --allow-approximation escape hatches', async () => {
    const projectPath = join(workDir, 'watch-strict-semantic.json');
    const outDir = join(workDir, 'out-watch-strict-semantic');
    await writeFile(projectPath, JSON.stringify(makeAiRpgValidProject(), null, 2));

    const controller = new AbortController();
    const errors: string[] = [];
    const events: WatchRebuildEvent[] = [];

    await watchProjectExport({
      projectPath,
      outDir,
      signal: controller.signal,
      debounceMs: 40,
      semanticPolicy: 'strict',
      log: () => {},
      error: (...args) => errors.push(args.join(' ')),
      onRebuild: (ev) => {
        events.push(ev);
        controller.abort();
      },
    });

    expect(events).toHaveLength(1);
    expect(events[0].success).toBe(false);
    const errText = errors.join('\n');
    expect(errText).toContain('[district.safety-to-surveillance]');
    expect(errText).toContain('--allow-approximation district.safety-to-surveillance');
  });
});
