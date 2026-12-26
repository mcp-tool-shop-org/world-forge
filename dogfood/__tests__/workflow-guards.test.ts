// workflow-guards.test.ts — regression guards for CI/release workflow invariants
// (F-0551764b, F-d6c51e6a, F-be0bb5e9, F-0961bfcc, F-9bce5059).

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(__dirname, '../..');

function readRepoFile(relPath: string): string {
  return readFileSync(resolve(REPO_ROOT, relPath), 'utf-8').replace(/\r\n/g, '\n');
}

function countLeadingSpaces(line: string): number {
  let n = 0;
  while (n < line.length && line.charCodeAt(n) === 32) n += 1;
  return n;
}

function extractIndentedSection(content: string, headerLine: string, minChildIndent: number): string | null {
  const lines = content.split('\n');
  const start = lines.findIndex((l) => l === headerLine);
  if (start === -1) return null;
  const out: string[] = [];
  for (let i = start + 1; i < lines.length; i += 1) {
    const line = lines[i];
    if (line.trim() === '') {
      out.push(line);
      continue;
    }
    if (countLeadingSpaces(line) < minChildIndent) break;
    out.push(line);
  }
  return out.join('\n');
}

function getCheckoutStepBlocks(workflowContent: string): string[] {
  const lines = workflowContent.split('\n');
  const blocks: string[] = [];
  for (let i = 0; i < lines.length; i += 1) {
    const trimmed = lines[i].trimStart();
    if (trimmed.startsWith('- ') && lines[i].includes('uses: actions/checkout@')) {
      const stepIndent = countLeadingSpaces(lines[i]);
      const stepLines = [lines[i]];
      for (let j = i + 1; j < lines.length; j += 1) {
        const line = lines[j];
        if (line.trim() === '') {
          stepLines.push(line);
          continue;
        }
        if (countLeadingSpaces(line) <= stepIndent) break;
        stepLines.push(line);
      }
      blocks.push(stepLines.join('\n'));
    }
  }
  return blocks;
}

function hasPersistCredentialsFalseUnderWith(stepBlock: string): boolean {
  const lines = stepBlock.split('\n');
  for (let i = 0; i < lines.length; i += 1) {
    if (lines[i].trim() === 'with:') {
      const withIndent = countLeadingSpaces(lines[i]);
      for (let j = i + 1; j < lines.length; j += 1) {
        const child = lines[j];
        if (child.trim() === '') continue;
        if (countLeadingSpaces(child) <= withIndent) break;
        if (child.trim() === 'persist-credentials: false') return true;
      }
    }
  }
  return false;
}

describe('.github/workflows/ci.yml (F-0551764b)', () => {
  it('restricts on.push to branches: [main] while retaining paths-ignore', () => {
    const ci = readRepoFile('.github/workflows/ci.yml');
    const onSection = extractIndentedSection(ci, 'on:', 2);
    expect(onSection, 'expected top-level on: section').toBeTruthy();
    const onPushBlock = extractIndentedSection(onSection!, '  push:', 4);
    expect(onPushBlock, 'expected on.push block').toBeTruthy();
    expect(onPushBlock!).toContain('branches: [main]');
    expect(onPushBlock!).toContain('paths-ignore:');
    expect(onPushBlock!).toContain("- '**/*.md'");
  });
});

describe('actions/checkout persist-credentials hardening (F-0961bfcc)', () => {
  const workflows: Array<{ path: string; expectedCheckouts: number }> = [
    { path: '.github/workflows/ci.yml', expectedCheckouts: 4 },
    { path: '.github/workflows/pages.yml', expectedCheckouts: 1 },
    { path: '.github/workflows/release.yml', expectedCheckouts: 1 },
  ];

  for (const { path, expectedCheckouts } of workflows) {
    it(`sets persist-credentials: false on every checkout step in ${path}`, () => {
      const content = readRepoFile(path);
      const checkoutBlocks = getCheckoutStepBlocks(content);
      expect(checkoutBlocks, `expected ${expectedCheckouts} checkout step(s) in ${path}`).toHaveLength(expectedCheckouts);
      for (const block of checkoutBlocks) {
        expect(
          hasPersistCredentialsFalseUnderWith(block),
          `missing persist-credentials: false in:\n${block}`,
        ).toBe(true);
      }
    });
  }
});

describe('.github/workflows/pages.yml SVGO override gate (F-9bce5059)', () => {
  it('runs npm run test:svgo in site/ after Dependency audit and before Build site', () => {
    const pages = readRepoFile('.github/workflows/pages.yml');
    const auditIdx = pages.indexOf('- name: Dependency audit');
    const svgoIdx = pages.indexOf('- name: Verify SVGO security overrides');
    const buildSiteIdx = pages.indexOf('- name: Build site');

    expect(auditIdx).toBeGreaterThan(0);
    expect(svgoIdx).toBeGreaterThan(auditIdx);
    expect(buildSiteIdx).toBeGreaterThan(svgoIdx);

    const svgoSlice = pages.slice(svgoIdx, buildSiteIdx);
    expect(svgoSlice).toContain('working-directory: site');
    expect(svgoSlice).toContain('run: npm run test:svgo');
  });
});

describe('.github/workflows/release.yml & publish-if-missing (F-d6c51e6a / F-be0bb5e9)', () => {
  it('gives jobs.publish enough timeout-minutes for worst-case 7 * 255s polling plus build/test/e2e', () => {
    const release = readRepoFile('.github/workflows/release.yml');
    const publishJobBlock = extractIndentedSection(release, '  publish:', 4);
    expect(publishJobBlock, 'expected jobs.publish block').toBeTruthy();
    const timeoutLine = publishJobBlock!
      .split('\n')
      .find((line) => line.startsWith('    timeout-minutes:'));
    expect(timeoutLine, 'expected timeout-minutes on jobs.publish').toBeTruthy();
    const timeoutMinutes = Number.parseInt(timeoutLine!.split(':')[1].trim(), 10);
    const worstCasePollingMinutes = (7 * 255) / 60;
    expect(timeoutMinutes).toBeGreaterThanOrEqual(45);
    expect(timeoutMinutes).toBeGreaterThan(worstCasePollingMinutes + 10);

    const action = readRepoFile('.github/actions/publish-if-missing/action.yml');
    expect(action).toContain('255 s (~4m15s)');
    expect(action).not.toContain('wait about 5 minutes');
  });

  it('validates strict semver and remote git tag matching HEAD before build and npm publish', () => {
    const release = readRepoFile('.github/workflows/release.yml');
    const tagCheckIdx = release.indexOf('- name: Verify release ref is a real semver git tag');
    const buildIdx = release.indexOf('- name: Build');
    const firstPublishIdx = release.indexOf('uses: ./.github/actions/publish-if-missing');

    expect(tagCheckIdx).toBeGreaterThan(0);
    expect(buildIdx).toBeGreaterThan(tagCheckIdx);
    expect(firstPublishIdx).toBeGreaterThan(buildIdx);

    const tagCheckSlice = release.slice(tagCheckIdx, buildIdx);
    expect(tagCheckSlice).toContain('^v[0-9]+\\.[0-9]+\\.[0-9]+(-[0-9A-Za-z.-]+)?$');
    expect(tagCheckSlice).toContain('git ls-remote --exit-code --tags origin "refs/tags/${TAG}"');
    expect(tagCheckSlice).toContain('git rev-parse --verify "refs/tags/${TAG}^{commit}"');
    expect(tagCheckSlice).toContain('HEAD_COMMIT="$(git rev-parse HEAD)"');
  });
});
