import { afterEach } from 'vitest';

/**
 * jsdom knows `<dialog>` but not how to open it. This adds what the app relies on: opening
 * and closing, the focus, and Escape asking the topmost dialog to close.
 */
if (typeof HTMLDialogElement !== 'undefined' && !HTMLDialogElement.prototype.showModal) {
  const opened: { dialog: HTMLDialogElement; focused: Element | null }[] = [];

  HTMLDialogElement.prototype.showModal = function () {
    if (this.open) throw new DOMException('The dialog is already open.', 'InvalidStateError');
    opened.push({ dialog: this, focused: document.activeElement });
    this.open = true;
    this.querySelector<HTMLElement>('button, input:not([type=hidden]), select, textarea, a[href]')?.focus();
  };

  HTMLDialogElement.prototype.close = function () {
    if (!this.open) return;
    this.open = false;
    const at = opened.findIndex(({ dialog }) => dialog === this);
    const [entry] = at < 0 ? [] : opened.splice(at, 1);
    if (entry?.focused instanceof HTMLElement) entry.focused.focus();
    queueMicrotask(() => this.dispatchEvent(new Event('close')));
  };

  window.addEventListener('keydown', (e) => {
    const top = opened.filter(({ dialog }) => dialog.isConnected).at(-1)?.dialog;
    if (e.key !== 'Escape' || e.defaultPrevented || !top) return;
    if (top.getAttribute('closedby') === 'none') return;
    if (top.dispatchEvent(new Event('cancel', { cancelable: true }))) top.close();
  });
}

// Pages keep their open step in the address. It must not reach the next test.
afterEach(() => {
  if (typeof window !== 'undefined') window.history.replaceState(null, '', '/');
});
