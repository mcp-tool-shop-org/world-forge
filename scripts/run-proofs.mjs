#!/usr/bin/env node
// run-proofs.mjs — F-973863f9 / F-e9fd8f2b / F-6d4ede4b: one command for the five proof runners.
// Missing Godot is SKIPPED (exit 0); engine-fail is fail.

import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';

const thisFile = fileURLToPath(import.meta.url);
const root = join(dirname(thisFile), '..');
const PROOF_TIMEOUT_MS = 120_000;

export const runners = [
  { id: 'multi-target', file: 'dogfood/multi-target-export-proof.ts' },
  { id: 'multi-mode', file: 'dogfood/multi-mode-export-proof.ts' },
  { id: 'unreal-smoke', file: 'dogfood/run-unreal-smoke.ts' },
  { id: 'ai-rpg-smoke', file: 'dogfood/run-ai-rpg-smoke.ts' },
  { id: 'godot-smoke', file: 'dogfood/run-godot-smoke.ts', godotOptional: true },
];

export const USAGE = `Usage:
  node scripts/run-proofs.mjs
    Run all five export/engine smoke proof runners (multi-target, multi-mode,
    unreal-smoke, ai-rpg-smoke, godot-smoke). Exits 0 when all pass (missing
    Godot binary is reported as SKIPPED; set GODOT_BIN or add godot to PATH
    to execute it), or 1 if any runner fails.

  node scripts/run-proofs.mjs --help
    Print this help and exit 0.`;

function resolveTsxBin() {
  try {
    const tsxPkgPath = fileURLToPath(import.meta.resolve('tsx/package.json'));
    const tsxPkg = JSON.parse(readFileSync(tsxPkgPath, 'utf8'));
    const tsxBinRel = typeof tsxPkg.bin === 'string' ? tsxPkg.bin : tsxPkg.bin?.tsx ?? './dist/cli.mjs';
    if (typeof tsxBinRel !== 'string' || !tsxBinRel) {
      throw new Error('tsx package.json does not declare a valid bin entry');
    }
    const tsxBin = join(dirname(tsxPkgPath), tsxBinRel);
    if (!existsSync(tsxBin)) {
      throw new Error(`resolved tsx binary does not exist: ${tsxBin}`);
    }
    return tsxBin;
  } catch (err) {
    console.error(`[run-proofs] could not resolve tsx binary: ${err instanceof Error ? err.message : err}`);
    process.exit(2);
  }
}

export function evaluateProofRunnerResult(runner, result) {
  const stdout = result.stdout ?? '';
  const stderr = result.stderr ?? '';
  const out = `${stdout}\n${stderr}`;
  if (runner.godotOptional && result.status === 2 && /godot/i.test(out)) {
    return {
      id: runner.id,
      verdict: 'SKIPPED',
      detail: 'Godot binary missing (set GODOT_BIN or add godot to PATH to run)',
      stdout: '',
      stderr: '',
      errorMessage: '',
    };
  }
  if (result.status === 0) {
    return { id: runner.id, verdict: 'PASS', detail: '', stdout: '', stderr: '', errorMessage: '' };
  }
  const detail = result.status === null
    ? (result.error?.code === 'ETIMEDOUT' ? `timeout (${PROOF_TIMEOUT_MS}ms)` : `signal ${result.signal ?? 'unknown'}`)
    : `exit ${result.status}`;
  return {
    id: runner.id,
    verdict: 'FAIL',
    detail,
    stdout,
    stderr,
    errorMessage: result.error ? result.error.message : '',
  };
}

function runOne(tsxBin, runner) {
  const result = spawnSync(process.execPath, [tsxBin, runner.file], {
    cwd: root,
    encoding: 'utf8',
    env: process.env,
    timeout: PROOF_TIMEOUT_MS,
  });
  const evaluated = evaluateProofRunnerResult(runner, result);
  if (evaluated.verdict === 'FAIL') {
    if (evaluated.stdout.trim()) process.stdout.write(`[${runner.id}] stdout:\n${evaluated.stdout}\n`);
    if (evaluated.stderr.trim()) process.stderr.write(`[${runner.id}] stderr:\n${evaluated.stderr}\n`);
    if (evaluated.errorMessage) process.stderr.write(`[${runner.id}] error: ${evaluated.errorMessage}\n`);
  }
  return { id: evaluated.id, verdict: evaluated.verdict, detail: evaluated.detail };
}

export function formatProofTable(rows) {
  const lines = [`${'id'.padEnd(16)} ${'verdict'.padEnd(8)} detail`];
  for (const r of rows) {
    lines.push(
      r.detail
        ? `${r.id.padEnd(16)} ${r.verdict.padEnd(8)} ${r.detail}`
        : `${r.id.padEnd(16)} ${r.verdict}`,
    );
  }
  return lines;
}

function runCli() {
  const argv = process.argv.slice(2);
  if (argv.includes('--help') || argv.includes('-h')) {
    console.log(USAGE);
    process.exit(0);
  }
  const unknownFlags = argv.filter((a) => a.startsWith('-'));
  if (unknownFlags.length > 0) {
    console.error(`[run-proofs] unknown flag: ${unknownFlags.join(', ')}`);
    console.error(USAGE);
    process.exit(2);
  }
  if (argv.length > 0) {
    console.error(`[run-proofs] unexpected argument (runner filtering is not supported): ${argv.join(', ')}`);
    console.error(USAGE);
    process.exit(2);
  }

  const tsxBin = resolveTsxBin();
  const rows = runners.map((r) => runOne(tsxBin, r));
  for (const line of formatProofTable(rows)) {
    console.log(line);
  }
  if (rows.some((r) => r.verdict === 'FAIL')) process.exit(1);
  process.exit(0);
}

function isExecutedDirectly() {
  if (!process.argv[1]) return false;
  try {
    return realpathSync(resolve(process.argv[1])) === realpathSync(thisFile);
  } catch {
    return resolve(process.argv[1]) === resolve(thisFile);
  }
}

if (isExecutedDirectly()) {
  runCli();
}
