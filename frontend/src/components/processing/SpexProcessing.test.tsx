// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { SpexStore } from '@spex/viewer';
import { processingForm, runDetail } from '../../lib/processing.fixtures';

let store: SpexStore;
let showFile: (path: string) => void;
const onKey = vi.fn();
// The viewer needs WebGL; its store, and where its panel's button is, are enough here.
vi.mock('@spex/viewer', async (original) => ({
  ...(await original<typeof import('@spex/viewer')>()),
  SpexViewer: (props: { store: SpexStore; onFileChange: (path: string) => void }) => {
    ({ store, onFileChange: showFile } = props);
    return (
      <main data-testid="spex-nmrdraw" ref={(plot) => plot?.addEventListener('keydown', onKey)}>
        <aside data-testid="spex-left-panel">
          <header>
            <button aria-label="Collapse processing panel" />
          </header>
        </aside>
      </main>
    );
  },
}));
vi.mock('../../context/ThemeContext', () => ({ useTheme: () => ({ theme: 'light' }) }));

import SpexProcessing from './SpexProcessing';

afterEach(cleanup);

const window = (withPanel: boolean) => (
  <SpexProcessing
    projectUuid="p1"
    run={runDetail({ stage: 'convert', status: 'COMPLETED' })}
    form={processingForm()}
    withPanel={withPanel}
    process={vi.fn()}
    cancel={vi.fn()}
  />
);

it('folds the panel without letting spex close it, which would lose its values', () => {
  const { container, rerender } = render(window(true));
  const shown = () => (container.firstChild as HTMLElement).dataset.panel;
  const press = () => act(() => store.getState().actions.setLayout({ leftPanel: { open: false } }));
  expect(shown()).toBe('open');
  press();
  expect(shown()).toBe('folded');
  expect(store.getState().layout.leftPanel.open).toBe(true);
  expect(screen.getByRole('button', { name: 'Expand processing panel' })).toBeTruthy();
  rerender(window(false));
  expect(shown()).toBe('none');
  expect(store.getState().layout.leftPanel.open).toBe(true);
  rerender(window(true));
  press();
  expect(shown()).toBe('open');
  expect(screen.getByRole('button', { name: 'Collapse processing panel' })).toBeTruthy();
});

it('opens the phasing row once, with the first data', () => {
  render(window(true));
  expect(onKey).not.toHaveBeenCalled();
  act(() => showFile('fid/test%03d.fid'));
  act(() => showFile('ft/test%03d.ft2'));
  expect(onKey).toHaveBeenCalledTimes(1);
  expect(onKey.mock.calls[0][0].key).toBe('$');
});
