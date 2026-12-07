// F-b774d186: the browser `'.'` entry and export.ts must not statically import
// node:fs or node:path. Node filesystem probing lives on `./copy-assets`
// (copy-assets-node.ts) and is injected by cli.ts.

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const srcDir = join(dirname(fileURLToPath(import.meta.url)), '..');

const STATIC_FROM_RE =
    /(?:^|\n)\s*(?:import|export)\s+(?!type\b)[\s\S]*?from\s+['"]([^'"]+)['"]/g;

function staticImportSpecifiers(source: string): string[] {
    const out: string[] = [];
    const re = new RegExp(STATIC_FROM_RE.source, 'g');
    let match: RegExpExecArray | null;
    while ((match = re.exec(source)) !== null) {
        out.push(match[1]);
    }
    return out;
}

function walkStaticGraph(entry: string): string[] {
    const seen = new Set<string>();
    const files: string[] = [];
    const queue = [entry];
    while (queue.length > 0) {
        const file = queue.pop()!;
        if (seen.has(file)) continue;
        seen.add(file);
        files.push(file);
        const src = readFileSync(file, 'utf8');
        for (const spec of staticImportSpecifiers(src)) {
            if (!spec.startsWith('.')) continue;
            const resolved = spec.endsWith('.js') ? spec.slice(0, -3) + '.ts' : spec;
            queue.push(join(dirname(file), resolved));
        }
    }
    return files;
}

describe('F-b774d186: browser entry import graph is free of Node builtins', () => {
    it('static graph from index.ts and export.ts contains no node:fs, node:path, or copy-assets-node', () => {
        for (const entry of ['index.ts', 'export.ts']) {
            const files = walkStaticGraph(join(srcDir, entry));
            expect(files.some((f) => f.endsWith('copy-assets-node.ts'))).toBe(false);
            expect(files.some((f) => f.endsWith('cli.ts'))).toBe(false);
            for (const file of files) {
                const src = readFileSync(file, 'utf8');
                expect(src, file).not.toMatch(/from\s+['"]node:(?:fs(?:\/promises)?|path|url|os|child_process)['"]/);
            }
        }
    });
});
