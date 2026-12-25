// ModalFrame.tsx — shared modal shell consuming design-system tokens
//
// Provides: backdrop, card, title row with close button.
// ED-A-025: role="dialog", aria-modal, focus trap, Escape-to-close.
// Usage:
//   <ModalFrame title="Export" width={600} onClose={onClose}>
//     {/* modal body */}
//   </ModalFrame>

import type { CSSProperties, ReactNode } from 'react';
import { useEffect, useRef, useCallback } from 'react';
import { overlayBackdrop, modalCard, modalTitleRow, modalTitle, closeButton } from '../ui/styles.js';

interface Props {
  title: string;
  width?: number;
  onClose: () => void;
  children: ReactNode;
  /** Extra styles applied to the card container */
  cardStyle?: CSSProperties;
}

/** Focusable element selector for focus trap. */
const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * F-f8b5111f: Focus-trap Tab handler for ModalFrame dialogs.
 * Prevents Tab when the modal has no focusable children, wraps Shift+Tab from
 * either the first focusable element OR the dialog container card itself to the
 * last focusable element, and wraps forward Tab from the last element or
 * outside/container back to the first focusable element.
 */
export function handleModalFrameTabKey(
  e: Pick<KeyboardEvent, 'key' | 'shiftKey' | 'preventDefault'>,
  card: Pick<HTMLElement, 'querySelectorAll' | 'contains'> | null,
  activeElement: Element | null = typeof document !== 'undefined' ? document.activeElement : null,
): boolean {
  if (e.key !== 'Tab' || !card) return false;
  const focusable = Array.from(card.querySelectorAll<HTMLElement>(FOCUSABLE));
  if (focusable.length === 0) {
    e.preventDefault();
    return true;
  }
  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  const onCardOrOutside = !activeElement || activeElement === card || !card.contains(activeElement);
  if (e.shiftKey) {
    if (activeElement === first || onCardOrOutside) {
      e.preventDefault();
      last.focus();
      return true;
    }
  } else if (activeElement === last || onCardOrOutside) {
    e.preventDefault();
    first.focus();
    return true;
  }
  return false;
}

export function ModalFrame({ title, width = 520, onClose, children, cardStyle }: Props) {
  const cardRef = useRef<HTMLDivElement>(null);

  // Focus trap: cycle Tab within the modal card
  const handleKeyDown = useCallback((e: React.KeyboardEvent) => {
    // F-340b4aff: stop every key from bubbling past this modal — Canvas's
    // global `window` hotkey listener must never see a keystroke intended
    // for this modal, whether focus is on a form field, the Close button, or
    // nothing in particular. Previously only Escape stopped propagation, so
    // e.g. Delete/Ctrl+A/Ctrl+D/arrow keys/tool shortcuts pressed while a
    // Close button was focused bubbled straight through to the canvas
    // underneath. This is defense-in-depth alongside Canvas.tsx's own
    // modal-aware keydown guard — either one alone closes the hole.
    e.stopPropagation();
    if (e.key === 'Escape') { onClose(); return; }
    handleModalFrameTabKey(e, cardRef.current);
  }, [onClose]);

  // Auto-focus the card on mount, restore focus on unmount
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    cardRef.current?.focus();
    return () => { prev?.focus(); };
  }, []);

  return (
    <div style={overlayBackdrop} onClick={onClose}>
      <div
        ref={cardRef}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        style={{ ...modalCard(width), ...cardStyle }}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
      >
        <div style={modalTitleRow}>
          <h2 style={modalTitle}>{title}</h2>
          {/* ED-B-004: icon-only close button needs an accessible label. */}
          <button
            onClick={onClose}
            style={closeButton}
            aria-label={`Close ${title} dialog`}
            tabIndex={0}
          >
            &times;
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
