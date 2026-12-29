// use-shallow.ts — Zustand shallow-equality selector hook using React's named
// `useRef` import so it works identically in React 19 production builds and
// partial `vi.mock('react')` unit test harnesses.

import { useRef } from 'react';
import { shallow } from 'zustand/vanilla/shallow';

export function useShallow<S, U>(selector: (state: S) => U): (state: S) => U {
  const prev = useRef<U>(undefined as U);
  return (state: S) => {
    const next = selector(state);
    if (!prev || typeof prev !== 'object') return next;
    return shallow(prev.current, next) ? prev.current : (prev.current = next);
  };
}
