/**
 * How the spectrum viewer reaches a processing run.
 *
 * The viewer is spex's own component (vendor/README.md). Its requests go to the run's
 * read-only routes (backend routers/processing_viewer.py), which know no other file than the
 * run's spectrum and FIDs. Only this module and spexProcessing.ts know how spex talks to its server.
 */
import { HttpDataProvider } from '@spex/viewer/http';
import type { MenuCommand } from '@spex/viewer';
import { processingUrl } from './processing';

export const SPECTRUM_FILE = 'spectrum.ft2';
export const FID_FILE = 'fid/test%03d.fid';

type OnFileChange = Parameters<HttpDataProvider['subscribeFileChanges']>[0];

export class RunSpectrumProvider extends HttpDataProvider {
  private readonly runUuid: string;
  private readonly onChange = new Set<OnFileChange>();

  constructor(projectUuid: string, runUuid: string) {
    const base = import.meta.env.VITE_API_URL || window.location.origin;
    super({
      baseUrl: `${base}${processingUrl(projectUuid, runUuid)}/viewer`,
      headers: () => {
        const token = localStorage.getItem('token');
        return token ? { Authorization: `Bearer ${token}` } : ({} as Record<string, string>);
      },
    });
    this.runUuid = runUuid;
  }

  /** spex would listen on a socket for this; the page knows itself when a run has finished. */
  override subscribeFileChanges(onChange: OnFileChange): () => void {
    this.onChange.add(onChange);
    return () => void this.onChange.delete(onChange);
  }

  /** The run was processed again: the viewer reads the spectrum anew. */
  spectrumChanged(): void {
    for (const notify of this.onChange) {
      notify({ path: SPECTRUM_FILE, mtimeMs: Date.now(), byteLen: 0, spectrumIds: [this.runUuid] });
    }
  }
}

/** Everything that would open, write or run something. The server refuses these as well. */
export const HIDDEN_COMMANDS: MenuCommand[] = [
  'selectFile',
  'previousData',
  'convert',
  'calibrateAxis',
  'macroEdit',
  'write',
  'shellCommand',
  'quit',
  'procPanel',
  'autoProcess1D',
  'nmrPipeCommand',
  'trial1D',
  'executeScript',
  'cancelJob',
  'nmrPipeFolder',
  'toggleDock',
  'extract2DH',
  'extract2DV',
  'extract2DHA',
  'extract2DVA',
  'extract2DZA',
  'peakDetection',
  'peakEdit',
  'peakPick',
  'drawLabels',
  'eraseLabels',
  'lightTheme',
];
