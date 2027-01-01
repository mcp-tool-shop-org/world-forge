import { buttonBase, inputCompact } from '../ui/styles.js';

type Props = {
  x: number;
  y: number;
  label: string;
  onApply: (x: number, y: number) => void;
};

/** Commit both coordinates as one undoable edit. Native validation permits
 * typing an intermediate minus sign or clearing a field without moving. */
export function GridPosition({ x, y, label, onApply }: Props) {
  return (
    <form aria-label={label} key={x + ',' + y} style={{ marginBlock: 6 }} onSubmit={e => {
      e.preventDefault();
      const fields = new FormData(e.currentTarget);
      onApply(Number(fields.get('x')), Number(fields.get('y')));
    }}>
      <div style={{ display: 'flex', gap: 6 }}>
        {(['x', 'y'] as const).map(axis => (
          <label key={axis} style={{ flex: 1, minWidth: 0, fontSize: 11 }}>
            Grid {axis.toUpperCase()}
            <input type="number" name={axis} required step={1} min={Number.MIN_SAFE_INTEGER}
              max={Number.MAX_SAFE_INTEGER} defaultValue={axis === 'x' ? x : y}
              style={{ ...inputCompact, width: '100%', boxSizing: 'border-box' }} />
          </label>
        ))}
      </div>
      <button type="submit" style={{ ...buttonBase, marginTop: 4, width: '100%' }}>{label}</button>
    </form>
  );
}
