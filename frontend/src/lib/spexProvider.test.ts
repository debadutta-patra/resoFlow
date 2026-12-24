// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RunSpectrumProvider } from './spexProvider';

describe('RunSpectrumProvider', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("asks the run's own routes, signed in as the user", async () => {
    vi.stubGlobal('localStorage', { getItem: (key: string) => (key === 'token' ? 'abc' : null) });
    const fetched = vi.fn(async (..._args: Parameters<typeof fetch>) =>
      Response.json({ status: 'ok', version: '0.1.0', access: 'view', jobsUnsupported: null }),
    );
    vi.stubGlobal('fetch', fetched);
    await new RunSpectrumProvider('p1', 'r1').health();
    const [url, init] = fetched.mock.calls[0];
    expect(new URL(String(url)).pathname).toBe('/api/projects/p1/processing/r1/viewer/api/v1/health');
    expect(new Headers(init?.headers).get('authorization')).toBe('Bearer abc');
  });

  it('tells the viewer about a new spectrum without opening a socket', () => {
    const socket = vi.fn();
    vi.stubGlobal('WebSocket', socket);
    const provider = new RunSpectrumProvider('p1', 'r1');
    const onChange = vi.fn();
    const stop = provider.subscribeFileChanges(onChange);
    provider.spectrumChanged();
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ spectrumIds: ['r1'] }));
    stop();
    provider.spectrumChanged();
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(socket).not.toHaveBeenCalled();
  });
});
