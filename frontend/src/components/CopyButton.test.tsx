// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CopyButton } from './CopyButton';

function clipboard(writeText?: () => Promise<void>) {
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: writeText && { writeText } });
}

// jsdom has no execCommand; this one records what is selected, as the browser would copy it.
let selected: string | null;
function olderWay(works: boolean) {
  document.execCommand = vi.fn(() => {
    selected = (document.activeElement as HTMLTextAreaElement).value;
    return works;
  });
}

const press = () => fireEvent.click(screen.getByRole('button'));
const announced = () => screen.getByRole('status').textContent;

beforeEach(() => {
  selected = null;
});
afterEach(cleanup);

describe('CopyButton', () => {
  it('copies the text and says so', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    const onCopied = vi.fn();
    clipboard(writeText);
    render(<CopyButton text={() => 'log'} label="Copy" onCopied={onCopied} />);
    press();
    await vi.waitFor(() => expect(announced()).toBe('Copied'));
    expect(writeText).toHaveBeenCalledWith('log');
    expect(onCopied).toHaveBeenCalledOnce();
  });

  it('copies over plain HTTP, where the browser has no clipboard API', async () => {
    clipboard(undefined);
    olderWay(true);
    render(<CopyButton text="log" label="Copy" />);
    screen.getByRole('button').focus();
    press();
    await vi.waitFor(() => expect(announced()).toBe('Copied'));
    expect(selected).toBe('log');
    expect(document.querySelector('textarea')).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('button'));
  });

  it('says that copying failed, also on a button without words', async () => {
    clipboard(() => Promise.reject(new Error('refused')));
    olderWay(false);
    const onCopied = vi.fn();
    render(<CopyButton text="log" ariaLabel="Copy method.toml" onCopied={onCopied} />);
    press();
    await vi.waitFor(() => expect(announced()).toBe('Copy failed'));
    expect(screen.getByRole('button').textContent).toBe('Copy failed');
    expect(onCopied).not.toHaveBeenCalled();
  });
});
