// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ProcessingForm } from './processing';
import { processingForm, runDetail } from './processing.fixtures';

const server = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock('../services/api', () => ({ default: server }));

import { FT_FILE, HIDDEN_WHILE_PROCESSING, ProcessingProvider } from './spexProcessing';

const SCRIPT = 'nmrproc.com';
const host = { process: vi.fn(), cancel: vi.fn() };
const at = (status: 'PENDING' | 'RUNNING' | 'COMPLETED' | 'FAILED' | 'CANCELLED', patch = {}) =>
  runDetail({ stage: 'process', status, ...patch });

const provider = (isResult = false, onLoaded = () => {}, form: ProcessingForm = processingForm()) =>
  new ProcessingProvider('p1', 'r1', host, form, isResult, onLoaded);

/** What the panel does when Execute is pressed. */
async function execute(spex: ProcessingProvider, change: (form: ProcessingForm) => void = () => {}) {
  const { params } = await spex.processingDefaults();
  const edited = structuredClone(params);
  change(edited as unknown as ProcessingForm);
  await spex.writeComScript(SCRIPT, await spex.emitProcScript(edited));
  const events: unknown[] = [];
  const job = await spex.runJob({ scriptPath: SCRIPT }, (event) => events.push(event));
  return { job, events };
}

let log: string;
beforeEach(() => {
  log = '';
  host.process.mockReset().mockResolvedValue(undefined);
  host.cancel.mockReset().mockResolvedValue(undefined);
  server.get.mockReset().mockImplementation(async (url: string, { params }) => {
    expect(url).toBe('/api/projects/p1/processing/r1/log');
    return { data: { text: log.slice(params.offset), next_offset: log.length } };
  });
});

describe("spex's processing panel", () => {
  it('starts with the values of the page and says when it has them', async () => {
    const onLoaded = vi.fn();
    const form = processingForm();
    form.y.p0 = '-90';
    const defaults = await provider(false, onLoaded, form).processingDefaults();
    expect(defaults).toMatchObject({ script: SCRIPT, params: { y: { p0: '-90' }, pseudo3d: true } });
    await vi.waitFor(() => expect(onLoaded).toHaveBeenCalled());
  });

  it('has a script only when the spectrum was made with these values', async () => {
    await expect(provider().readComScript(SCRIPT)).rejects.toMatchObject({ status: 404 });
    const spex = provider(true);
    const { text } = await spex.readComScript(SCRIPT);
    expect(await spex.parseProcScript(text)).toEqual((await spex.processingDefaults()).params);
  });

  it('hands over values, never a script, and follows the job to its end', async () => {
    const spex = provider();
    const { job, events } = await execute(spex, (form) => (form.x.p0 = '35.0'));
    const sent = host.process.mock.calls[0][0];
    expect(Object.keys(sent).sort()).toEqual(['pseudo3d', 'x', 'y']);
    expect(sent.x.p0).toBe('35.0');

    log = 'the stage before\n';
    await spex.follow(at('PENDING'));
    log = 'FT 1 of 8\rFT 2 of 8\rone\ntw';
    await spex.follow(at('RUNNING'));
    log += 'o\nlast';
    await spex.follow(at('COMPLETED'));
    expect(await job.done).toEqual({ kind: 'finished', exitCode: 0 });
    expect(events).toEqual([
      { kind: 'started' },
      { kind: 'progress', line: 'FT 1 of 8' },
      { kind: 'progress', line: 'FT 2 of 8' },
      { kind: 'log', stream: 'stdout', line: 'one' },
      { kind: 'log', stream: 'stdout', line: 'two' },
      { kind: 'log', stream: 'stdout', line: 'last' },
      { kind: 'finished', exitCode: 0 },
    ]);
    expect(await spex.listJobs()).toEqual([]);
  });

  it("hands over NMRPipe's Auto with its options, and the panel reads them back", async () => {
    const spex = provider();
    await execute(spex, (form) => {
      form.x.p0 = 'Auto';
      form.autophase = { ord: 0, xz: false, mode: 'rms' };
    });
    const sent = host.process.mock.calls[0][0];
    expect(sent).toMatchObject({ x: { p0: 'Auto' }, autophase: { mode: 'rms' } });
    const { text } = await spex.readComScript(SCRIPT);
    expect(await spex.parseProcScript(text)).toMatchObject({ x: { p0: 'Auto' }, autophase: { mode: 'rms' } });
  });

  it('cancels through the page, without the log of an earlier job', async () => {
    log = 'the stage before\n';
    const spex = provider();
    const { job, events } = await execute(spex);
    await job.cancel();
    expect(host.cancel).toHaveBeenCalledTimes(1);
    await spex.follow(at('CANCELLED'));
    expect(await job.done).toEqual({ kind: 'cancelled' });
    expect(events).toEqual([{ kind: 'started' }, { kind: 'cancelled' }]);
  });

  it('says why a job failed, also when the log cannot be read', async () => {
    const spex = provider();
    const { job } = await execute(spex);
    server.get.mockRejectedValue(new Error('offline'));
    await spex.follow(at('FAILED', { error_message: 'NMRPipe stopped with an error.' }));
    expect(await job.done).toEqual({ kind: 'failed', message: 'NMRPipe stopped with an error.' });
  });

  it('starts no job when the server refuses the values', async () => {
    host.process.mockRejectedValue(new Error('x › p0: not a number'));
    const spex = provider();
    await expect(execute(spex)).rejects.toThrow('not a number');
    expect(await spex.listJobs()).toEqual([]);
  });

  it('refuses script text, other scripts and data of another shape', async () => {
    const spex = provider(true);
    await expect(spex.writeComScript(SCRIPT, '#!/bin/csh\nrm -rf ~')).rejects.toThrow('not available');
    await expect(spex.writeComScript('fid.com', '')).rejects.toThrow('not available');
    await expect(spex.patchComPs()).rejects.toThrow('not available');
    await expect(spex.runJob({ text: 'ls', cwd: '.' }, vi.fn())).rejects.toThrow('not available');
    await expect(spex.runJob({ scriptPath: 'fid.com' }, vi.fn())).rejects.toThrow('not available');
    const { params } = await spex.processingDefaults();
    await expect(spex.emitProcScript({ ...params, exchangeYz: true })).rejects.toThrow('series');
    await expect(spex.emitProcScript({ ...params, pseudo3d: false })).rejects.toThrow('series');
    expect(host.process).not.toHaveBeenCalled();
  });

  it('opens the result under the name in the script, and may start jobs', async () => {
    vi.stubGlobal('localStorage', { getItem: () => 'abc' });
    const fetched = vi.fn(async (url: RequestInfo | URL, _init?: RequestInit) =>
      Response.json(
        String(url).endsWith('/health')
          ? { status: 'ok', version: '0.1.0', access: 'view', jobsUnsupported: null }
          : { id: 'r1', path: 'spectrum.ft2', axes: [], dims: [] },
      ),
    );
    vi.stubGlobal('fetch', fetched);
    const spex = provider();
    expect(await spex.openSpectrum(FT_FILE)).toMatchObject({ id: 'r1', path: FT_FILE });
    expect(JSON.parse(String(fetched.mock.calls[0][1]?.body))).toMatchObject({ path: 'spectrum.ft2' });
    expect(await spex.health()).toMatchObject({ access: 'full', version: '0.1.0' });
    vi.unstubAllGlobals();
  });

  it('leaves everything about scripts and shells out of the menus', () => {
    expect(HIDDEN_WHILE_PROCESSING).toEqual(
      expect.arrayContaining(['macroEdit', 'shellCommand', 'nmrPipeCommand', 'trial1D', 'autoProcess1D', 'write']),
    );
    for (const shown of ['procPanel', 'executeScript', 'cancelJob']) {
      expect(HIDDEN_WHILE_PROCESSING).not.toContain(shown);
    }
  });
});
