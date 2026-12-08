import { createStore, useStore } from 'zustand';

export type Toast = { id: number; text: string; action?: { label: string; run: () => void } };
export const toastState = createStore<{ toast: Toast | null }>(() => ({ toast: null }));
export const useToast = () => useStore(toastState, (s) => s.toast);

let timer: ReturnType<typeof setTimeout> | undefined;
let seq = 0;
/** Show a short message at the bottom of the canvas, with an optional action such as Undo. */
export function showToast(text: string, action?: Toast['action'], ms = 4000) {
  clearTimeout(timer);
  toastState.setState({ toast: { id: ++seq, text, action } });
  timer = setTimeout(() => toastState.setState({ toast: null }), ms);
}
export const dismissToast = () => toastState.setState({ toast: null });
