/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { SavedViews } from './SavedViews';
import { DEFAULT_VIEW_SPEC, setSection, type SavedView } from '../../lib/viewSpec';

afterEach(cleanup);

function view(id: string, name: string): SavedView {
  return {
    id,
    name,
    created_at: '2026-12-10T00:00:00Z',
    spec: setSection(DEFAULT_VIEW_SPEC, 'color', { palette: 'cividis' }),
  };
}

describe('SavedViews', () => {
  it('shows the empty state and disables Save without a name', () => {
    render(
      <SavedViews savedViews={[]} onSave={vi.fn()} onApply={vi.fn()} onDelete={vi.fn()} onReset={vi.fn()} />
    );

    expect(screen.getByText(/No saved views yet/i)).toBeTruthy();
    const save = screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
  });

  it('saves a trimmed name and clears the field', () => {
    const onSave = vi.fn();
    render(
      <SavedViews savedViews={[]} onSave={onSave} onApply={vi.fn()} onDelete={vi.fn()} onReset={vi.fn()} />
    );

    const input = screen.getByPlaceholderText('Name this view') as HTMLInputElement;
    fireEvent.change(input, { target: { value: '  Figure 2  ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(onSave).toHaveBeenCalledWith('Figure 2');
    expect(input.value).toBe('');
  });

  it('leaves the Enter that accepts composed text to the input method', () => {
    const onSave = vi.fn();
    render(
      <SavedViews savedViews={[]} onSave={onSave} onApply={vi.fn()} onDelete={vi.fn()} onReset={vi.fn()} />
    );
    const input = screen.getByPlaceholderText('Name this view');
    fireEvent.change(input, { target: { value: '図' } });
    fireEvent.keyDown(input, { key: 'Enter', isComposing: true });
    fireEvent.keyDown(input, { key: 'Enter', keyCode: 229 }); // Safari
    expect(onSave).not.toHaveBeenCalled();
    fireEvent.keyDown(input, { key: 'Enter', keyCode: 13 });
    expect(onSave).toHaveBeenCalledWith('図');
  });

  it('saves on Enter', () => {
    const onSave = vi.fn();
    render(
      <SavedViews savedViews={[]} onSave={onSave} onApply={vi.fn()} onDelete={vi.fn()} onReset={vi.fn()} />
    );

    const input = screen.getByPlaceholderText('Name this view');
    fireEvent.change(input, { target: { value: 'Main' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    expect(onSave).toHaveBeenCalledWith('Main');
  });

  it('lists views with their summary and applies or deletes by id', () => {
    const onApply = vi.fn();
    const onDelete = vi.fn();
    render(
      <SavedViews
        savedViews={[view('v1', 'Figure 2'), view('v2', 'Overview')]}
        onSave={vi.fn()}
        onApply={onApply}
        onDelete={onDelete}
        onReset={vi.fn()}
      />
    );

    expect(screen.getByText('Figure 2')).toBeTruthy();
    // The summary names the metric and palette of the saved spec.
    expect(screen.getAllByText(/cividis/).length).toBeGreaterThan(0);

    fireEvent.click(screen.getAllByRole('button', { name: 'Apply' })[0]);
    expect(onApply).toHaveBeenCalledWith('v1');

    fireEvent.click(screen.getByRole('button', { name: 'Delete Figure 2' }));
    expect(onDelete).toHaveBeenCalledWith('v1');
  });

  it('resets the whole view', () => {
    const onReset = vi.fn();
    render(
      <SavedViews savedViews={[]} onSave={vi.fn()} onApply={vi.fn()} onDelete={vi.fn()} onReset={onReset} />
    );

    fireEvent.click(screen.getByRole('button', { name: 'Reset view' }));
    expect(onReset).toHaveBeenCalled();
  });
});
