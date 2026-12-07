// ImportKitModal.tsx — import a .wfkit.json kit bundle

import { useState, useRef, useCallback, useEffect } from 'react';
import { useKitStore, StoragePersistError } from '../kits/index.js';
import { pushToast } from '../ui/Toast.js';
import { prepareKitImport } from '../kits/bundle.js';
import type { ImportKitResult } from '../kits/bundle.js';
import { countContent } from './TemplateManager.js';
import { ModalFrame } from '../ui/ModalFrame.js';
import { buttonBase, buttonPrimary, modalFooter } from '../ui/styles.js';
import { validateJsonUploadFile } from '../file-load.js';
import { readerOutcomeMessage } from './import-kit-modal-helpers.js';
import { jsonFileParseError } from './import-modal-helpers.js';

interface Props { onClose: () => void; initialResult?: ImportKitResult | null }

export function ImportKitModal({ onClose, initialResult = null }: Props) {
  const fileInput = useRef<HTMLInputElement>(null);
  const { kits, importKit } = useKitStore();

  const [fileName, setFileName] = useState('');
  const [reading, setReading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ImportKitResult | null>(initialResult);
  const [collision, setCollision] = useState<{ existingId: string; isBuiltIn: boolean } | null>(null);

  // F-005: mirrors ImportModal.tsx's ED-B-011 hardening — abort the previous
  // in-flight FileReader so back-to-back file picks can't resolve out of
  // order (a second, smaller kit resolving before a first, larger one would
  // otherwise silently win and overwrite `result`).
  const activeReaderRef = useRef<FileReader | null>(null);
  useEffect(() => () => {
    activeReaderRef.current?.abort();
    activeReaderRef.current = null;
  }, []);

  const handleFile = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    // F-ca164509: reset so the same path can be re-picked after an edit/error.
    e.target.value = '';
    if (!file) return;
    if (activeReaderRef.current) {
      try { activeReaderRef.current.abort(); } catch { /* ignore */ }
      activeReaderRef.current = null;
    }
    setFileName(file.name);
    setError(null);
    setResult(null);
    setCollision(null);
    const sizeErr = validateJsonUploadFile(file);
    if (sizeErr) {
      setReading(false);
      setError(sizeErr);
      pushToast(sizeErr, 'error', 5000);
      return;
    }
    setReading(true);

    const reader = new FileReader();
    activeReaderRef.current = reader;
    const clearActive = () => {
      if (activeReaderRef.current === reader) activeReaderRef.current = null;
    };
    reader.onload = () => {
      if (activeReaderRef.current !== reader) return;
      clearActive();
      setReading(false);
      try {
        const data = JSON.parse(reader.result as string);
        const res = prepareKitImport(data);
        if (!res.ok) {
          setError(res.error);
          return;
        }
        setResult(res);
        // Name collision check (case-insensitive)
        const existing = kits.find((k) => k.name.toLowerCase() === res.kit.name.toLowerCase());
        if (existing) {
          setCollision({ existingId: existing.id, isBuiltIn: existing.builtIn });
        }
      } catch (err) {
        setError(jsonFileParseError(err, file.name));
      }
    };
    // F-005: surface read errors/aborts instead of leaving the modal looking
    // stuck (fileName updates but result/error never populate).
    reader.onerror = () => {
      if (activeReaderRef.current !== reader) return;
      clearActive();
      setReading(false);
      setError(readerOutcomeMessage('error', false, reader.error?.message));
    };
    reader.onabort = () => {
      const supplanted = activeReaderRef.current !== reader;
      clearActive();
      if (!supplanted) setReading(false);
      const message = readerOutcomeMessage('abort', supplanted);
      if (message) setError(message);
    };
    reader.readAsText(file);
  }, [kits]);

  const persistImport = useCallback((run: () => void) => {
    try {
      run();
      onClose();
    } catch (err) {
      const msg = err instanceof StoragePersistError
        ? 'Could not import kit — browser storage is full or blocked.'
        : (err instanceof Error ? err.message : 'Could not import kit.');
      pushToast(msg, 'error', 4000);
    }
  }, [onClose]);

  const handleImportAsCopy = useCallback(() => {
    if (!result) return;
    const kit = { ...result.kit, name: `${result.kit.name} (imported)` };
    persistImport(() => { importKit(kit); });
  }, [result, importKit, persistImport]);

  const handleReplace = useCallback(() => {
    if (!result || !collision) return;
    persistImport(() => { importKit(result.kit, collision.existingId); });
  }, [result, collision, importKit, persistImport]);

  const handleImport = useCallback(() => {
    if (!result) return;
    persistImport(() => { importKit(result.kit); });
  }, [result, importKit, persistImport]);

  const c = result && result.isValid ? countContent(result.kit.project) : null;
  const allWarnings = result
    ? [...result.parseWarnings, ...result.validationWarnings]
    : [];

  return (
    <ModalFrame title="Import Starter Kit" width={480} onClose={onClose}>
      <div aria-busy={reading || undefined}>

        {/* File picker */}
        <input ref={fileInput} type="file" accept=".wfkit.json,.json" onChange={handleFile} style={{ display: 'none' }} disabled={reading} />
        <button onClick={() => fileInput.current?.click()} style={buttonBase} disabled={reading}>
          {reading ? `Reading ${fileName}…` : (fileName || 'Choose .wfkit.json file\u2026')}
        </button>

        {/* Error */}
        {error && (
          <div role="alert" aria-live="assertive" style={{ marginTop: 12, padding: 8, background: 'var(--wf-danger-bg, color-mix(in srgb, var(--wf-danger) 18%, var(--wf-bg-panel)))', border: '1px solid var(--wf-danger-text)', borderRadius: 4, color: 'var(--wf-danger-text)', fontSize: 12 }}>
            {error}
          </div>
        )}

        {/* Validation errors */}
        {result && result.validationErrors.length > 0 && (
          <div style={{ marginTop: 12, padding: 8, background: 'var(--wf-danger-bg, color-mix(in srgb, var(--wf-danger) 18%, var(--wf-bg-panel)))', border: '1px solid var(--wf-danger-text)', borderRadius: 4, color: 'var(--wf-danger-text)', fontSize: 12 }}>
            <strong>Validation errors:</strong>
            <ul style={{ margin: '4px 0 0', paddingLeft: 16 }}>
              {result.validationErrors.map((e, i) => <li key={i}>{e}</li>)}
            </ul>
          </div>
        )}

        {/* Preview */}
        {result && result.isValid && c && (
          <div style={{ marginTop: 12, padding: 10, background: 'var(--wf-bg-app)', border: '1px solid var(--wf-border-default)', borderRadius: 4 }}>
            <div style={{ fontWeight: 600, color: 'var(--wf-text-primary)', marginBottom: 4 }}>
              {result.kit.icon} {result.kit.name}
            </div>
            {result.kit.description && (
              <div style={{ fontSize: 11, color: 'var(--wf-text-muted)', marginBottom: 6 }}>{result.kit.description}</div>
            )}
            <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginBottom: 6 }}>
              {result.kit.modes.map((m) => (
                <span key={m} style={modeBadgeStyle}>{m}</span>
              ))}
            </div>
            <div style={{ fontSize: 10, color: 'var(--wf-text-muted)' }}>
              {c.zones} zones &middot; {c.entities} entities &middot; {c.dialogues} dialogues &middot; {c.trees} trees &middot; {c.items} items
              {result.kit.speedPanelPresets && (
                <> &middot; {result.kit.speedPanelPresets.pins.length} Speed Panel pins &middot; {result.kit.speedPanelPresets.macros.length} macros</>
              )}
            </div>
          </div>
        )}

        {/* Warnings */}
        {allWarnings.length > 0 && (
          <div style={{ marginTop: 8, padding: 8, background: 'color-mix(in srgb, var(--wf-warning) 18%, var(--wf-bg-panel))', border: '1px solid var(--wf-warning)', borderRadius: 4, color: 'var(--wf-warning-text)', fontSize: 11 }}>
            <strong>Warnings:</strong>
            <ul style={{ margin: '4px 0 0', paddingLeft: 16 }}>
              {allWarnings.map((w, i) => <li key={i}>{w}</li>)}
            </ul>
          </div>
        )}

        {/* Collision UI */}
        {result && result.isValid && collision && (
          <div style={{ marginTop: 12, padding: 10, background: 'color-mix(in srgb, var(--wf-warning) 18%, var(--wf-bg-panel))', border: '1px solid var(--wf-warning)', borderRadius: 4, color: 'var(--wf-warning-text)', fontSize: 12 }}>
            A kit named &ldquo;{result.kit.name}&rdquo; already exists.
          </div>
        )}

        {/* Action buttons */}
        <div style={modalFooter}>
          {result && result.isValid && collision && (
            <>
              <button type="button" onClick={handleImportAsCopy} style={buttonPrimary} disabled={reading}>Import as Copy</button>
              {!collision.isBuiltIn && (
                <button type="button" onClick={handleReplace} style={{ ...buttonBase, color: 'var(--wf-warning-text)' }} disabled={reading}>Replace Existing</button>
              )}
            </>
          )}
          {result && result.isValid && !collision && (
            <button type="button" onClick={handleImport} style={buttonPrimary} disabled={reading}>Import</button>
          )}
          <button type="button" onClick={onClose} style={buttonBase}>Cancel</button>
        </div>
      </div>
    </ModalFrame>
  );
}

const modeBadgeStyle: React.CSSProperties = {
  fontSize: 9, padding: '1px 6px', borderRadius: 4,
  background: 'var(--wf-bg-control)', color: 'var(--wf-text-muted)', border: '1px solid var(--wf-border-default)',
};
