// workflow-guards.test.ts — regression guards for CI/release workflow invariants
// (F-0551764b, F-d6c51e6a, F-be0bb5e9).

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(__dirname, '../..');

function readRepoFile(relPath: string): string {
  return readFileSync(resolve(REPO_ROOT, relPath), 'utf-8').replace(/\r\n/g, '\n');
}

describe('.github/workflows/ci.yml (F-0551764b)', () => {
  it('restricts on.push to branches: [main] while retaining paths-ignore', () => {
    const ci = readRepoFile('.github/workflows/ci.yml');
    const onPushMatch = ci.match(/^on:\n {2}push:\n((?: {4}.*\n?)+)/m);
    expect(onPushMatch, 'expected on.push block').toBeTruthy();
    const onPushBlock = onPushMatch![1];
    expect(onPushBlock).toContain('branches: [main]');
    expect(onPushBlock).toContain('paths-ignore:');
    expect(onPushBlock).toContain("- '**/*.md'");
  });
});

describe('.github/workflows/release.yml & publish-if-missing (F-d6c51e6a / F-be0bb5e9)', () => {
  it('gives jobs.publish enough timeout-minutes for worst-case 7 * 255s polling plus build/test/e2e', () => {
    const release = readRepoFile('.github/workflows/release.yml');
    const publishJobMatch = release.match(/^ {2}publish:\n((?: {4}.*\n?|\n)*)/m);
    expect(publishJobMatch, 'expected jobs.publish block').toBeTruthy();
    const timeoutMatch = publishJobMatch![1].match(/^ {4}timeout-minutes:\s*(\d+)/m);
    expect(timeoutMatch, 'expected timeout-minutes on jobs.publish').toBeTruthy();
    const timeoutMinutes = Number(timeoutMatch![1]);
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
