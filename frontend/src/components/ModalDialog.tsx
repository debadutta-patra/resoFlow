/**
 * The one way to open something over the page: a native `<dialog>` in the top layer.
 *
 * The browser keeps the page behind out of reach, keeps the focus inside, and gives it back
 * on closing. The dialog opened last is on top, whatever its place in the document, so a
 * plain `fixed` overlay would end up behind one of these: do not mix the two.
 */
import React, { useLayoutEffect, useRef } from 'react';

type Name = { 'aria-label': string } | { 'aria-labelledby': string };

type ModalDialogProps = Name & {
  'aria-describedby'?: string;
  /** Asked for with Escape. Without it the dialog stays until its parent removes it. */
  onClose?: () => void;
  /** Escape does nothing for now, for instance while something is being saved. */
  locked?: boolean;
  /** A click beside the dialog closes it too. */
  closeOnBackdrop?: boolean;
  onKeyDown?: React.KeyboardEventHandler<HTMLDialogElement>;
  /** Looks of the panel; `max-w-*` sets its width. */
  className?: string;
  children: React.ReactNode;
};

const open = (dialog: HTMLDialogElement) => {
  dialog.showModal();
  dialog.querySelector<HTMLElement>('[data-autofocus]')?.focus();
};

/**
 * Render it only while it is open. The first control gets the focus, or the one marked
 * `data-autofocus` (React's `autoFocus` acts before the dialog opens, which is too early).
 */
const ModalDialog: React.FC<ModalDialogProps> = ({
  onClose,
  locked = false,
  closeOnBackdrop = false,
  className = '',
  children,
  ...rest
}) => {
  const ref = useRef<HTMLDialogElement>(null);
  const pressedBeside = useRef(false);
  const isShown = useRef(false);
  const stays = locked || !onClose;

  useLayoutEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    open(dialog);
    isShown.current = true;
    // Closing before the element goes is what returns the focus.
    return () => {
      isShown.current = false;
      dialog.close();
    };
  }, []);

  const isBeside = (e: React.MouseEvent<HTMLDialogElement>) => {
    if (e.target !== e.currentTarget) return false;
    const box = e.currentTarget.getBoundingClientRect();
    return e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom;
  };

  return (
    <dialog
      {...rest}
      ref={ref}
      closedby={stays ? 'none' : 'closerequest'}
      // The parent decides, so the browser never closes it by itself. File fields send
      // a `cancel` of their own, which bubbles up to here.
      onCancel={(e) => {
        if (e.target !== e.currentTarget) return;
        e.preventDefault();
        if (!stays) onClose?.();
      }}
      // Chrome skips `cancel` when Escape is pressed again without a click in between, and
      // closes it. Undo that first: the parent may answer without removing the dialog.
      onClose={(e) => {
        if (e.target !== e.currentTarget || e.currentTarget.open || !isShown.current) return;
        open(e.currentTarget);
        if (!stays) onClose?.();
      }}
      // Only a press and release that are both beside it count, not the end of a text selection.
      onMouseDown={(e) => {
        pressedBeside.current = isBeside(e);
      }}
      onClick={(e) => {
        if (closeOnBackdrop && !stays && pressedBeside.current && isBeside(e)) onClose?.();
      }}
      className={`modal-dialog ${className}`}
    >
      {children}
    </dialog>
  );
};

export default ModalDialog;
