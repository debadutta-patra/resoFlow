/**
 * @vitest-environment jsdom
 */
import { StrictMode, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import ModalDialog from './ModalDialog';
import { isDialogOpen } from '../lib/openDialog';

afterEach(cleanup);

const escape = () => fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
const dialog = (name: string) => screen.getByRole('dialog', { name }) as HTMLDialogElement;

/** jsdom lays nothing out, so the panel is given a place. */
const place = (element: HTMLElement) => {
  element.getBoundingClientRect = () => new DOMRect(100, 100, 200, 200);
};
const click = (element: HTMLElement, from: [number, number], to = from) => {
  fireEvent.mouseDown(element, { clientX: from[0], clientY: from[1] });
  fireEvent.click(element, { clientX: to[0], clientY: to[1] });
};

const Page = () => {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <>
      <button onClick={() => setIsOpen(true)}>Open</button>
      {isOpen && (
        <ModalDialog aria-label="Outer" onClose={() => setIsOpen(false)}>
          <button>First</button>
          <button data-autofocus>Safe</button>
        </ModalDialog>
      )}
    </>
  );
};

describe('ModalDialog', () => {
  it('takes the focus, closes on Escape and gives the focus back', async () => {
    render(<StrictMode><Page /></StrictMode>);
    const opener = screen.getByText('Open');
    opener.focus();
    fireEvent.click(opener);
    await act(async () => {}); // the close event of the rehearsal of StrictMode
    expect(dialog('Outer').open).toBe(true);
    expect(isDialogOpen()).toBe(true);
    expect(document.activeElement?.textContent).toBe('Safe');
    escape();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(isDialogOpen()).toBe(false);
    expect(document.activeElement).toBe(opener);
  });

  it('closes only the dialog on top', () => {
    const outer = vi.fn();
    const inner = vi.fn();
    render(
      <>
        <ModalDialog aria-label="Outer" onClose={outer}>a</ModalDialog>
        <ModalDialog aria-label="Inner" onClose={inner}>b</ModalDialog>
      </>
    );
    escape();
    expect(inner).toHaveBeenCalledTimes(1);
    expect(outer).not.toHaveBeenCalled();
  });

  it('stays without onClose and while it is locked, even if the browser closes it', async () => {
    const onClose = vi.fn();
    render(
      <>
        <ModalDialog aria-label="Must">a</ModalDialog>
        <ModalDialog aria-label="Busy" locked onClose={onClose}>b</ModalDialog>
      </>
    );
    for (const name of ['Must', 'Busy']) {
      expect(dialog(name).getAttribute('closedby')).toBe('none');
      expect(fireEvent(dialog(name), new Event('cancel', { cancelable: true }))).toBe(false);
      await act(async () => dialog(name).close());
      expect(dialog(name).open).toBe(true);
    }
    expect(onClose).not.toHaveBeenCalled();
  });

  it('asks its parent when the browser closes it without asking', async () => {
    const onClose = vi.fn();
    render(<ModalDialog aria-label="Outer" onClose={onClose}>a</ModalDialog>);
    await act(async () => dialog('Outer').close());
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(dialog('Outer').open).toBe(true); // the parent kept it
  });

  it('is not closed by a file field whose picker is cancelled', () => {
    const onClose = vi.fn();
    render(<ModalDialog aria-label="Outer" onClose={onClose}><input type="file" aria-label="File" /></ModalDialog>);
    fireEvent(screen.getByLabelText('File'), new Event('cancel', { bubbles: true }));
    expect(onClose).not.toHaveBeenCalled();
  });

  it('closes on a click beside it only where that is wanted', () => {
    const onClose = vi.fn();
    const { rerender } = render(<ModalDialog aria-label="Outer" onClose={onClose}>a</ModalDialog>);
    place(dialog('Outer'));
    click(dialog('Outer'), [10, 10]);
    expect(onClose).not.toHaveBeenCalled();

    rerender(<ModalDialog aria-label="Outer" onClose={onClose} closeOnBackdrop>a</ModalDialog>);
    click(dialog('Outer'), [150, 150]); // its own padding
    click(dialog('Outer'), [150, 150], [10, 10]); // a text selection that ends outside
    expect(onClose).not.toHaveBeenCalled();
    click(dialog('Outer'), [10, 10]);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
