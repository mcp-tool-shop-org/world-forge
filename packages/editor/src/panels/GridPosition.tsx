import { useState } from 'react';
import { buttonBase, inputCompact } from '../ui/styles.js';

type Props = {
  x: number;
  y: number;
  label: string;
  onApply: (x: number, y: number) => void;
};

/** Commit both coordinates as one undoable edit. Controlled string drafts let
 * authors type an intermediate minus sign or clear a field without moving,
 * preserve focus across submits, and revert rejected coordinates to the saved
 * position. */
export function GridPosition({ x, y, label, onApply }: Props) {
  const [draft, setDraft] = useState(() => ({
    x: String(x),
    y: String(y),
    propX: x,
    propY: y,
  }));

  const synced = Object.is(draft.propX, x) && Object.is(draft.propY, y);
  if (!synced) {
    setDraft({ x: String(x), y: String(y), propX: x, propY: y });
  }

  const currentX = synced ? draft.x : String(x);
  const currentY = synced ? draft.y : String(y);

  return (
    <form aria-label={label} style={{ marginBlock: 6 }} onSubmit={e => {
      e.preventDefault();
      const rawX = currentX.trim();
      const rawY = currentY.trim();
      const nextX = Number(rawX);
      const nextY = Number(rawY);
      setDraft({ x: String(x), y: String(y), propX: x, propY: y });
      if (rawX === '' || rawY === '' || !Number.isSafeInteger(nextX) || !Number.isSafeInteger(nextY)) {
        return;
      }
      onApply(nextX, nextY);
    }}>
      <div style={{ display: 'flex', gap: 6 }}>
        {(['x', 'y'] as const).map(axis => (
          <label key={axis} style={{ flex: 1, minWidth: 0, fontSize: 11 }}>
            Grid {axis.toUpperCase()}
            <input
              type="number"
              name={axis}
              required
              step={1}
              min={Number.MIN_SAFE_INTEGER}
              max={Number.MAX_SAFE_INTEGER}
              value={axis === 'x' ? currentX : currentY}
              onChange={e => {
                const value = e.target.value;
                setDraft(prev => {
                  const prevSynced = Object.is(prev.propX, x) && Object.is(prev.propY, y);
                  return {
                    x: axis === 'x' ? value : (prevSynced ? prev.x : String(x)),
                    y: axis === 'y' ? value : (prevSynced ? prev.y : String(y)),
                    propX: x,
                    propY: y,
                  };
                });
              }}
              style={{ ...inputCompact, width: '100%', boxSizing: 'border-box' }}
            />
          </label>
        ))}
      </div>
      <button type="submit" style={{ ...buttonBase, marginTop: 4, width: '100%' }}>{label}</button>
    </form>
  );
}
