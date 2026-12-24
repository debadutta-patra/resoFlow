/**
 * The finished spectrum in spex's viewer, with its phasing sliders, or the converted FIDs.
 *
 * The viewer never processes anything. A phase found with the sliders is copied into the
 * form, and the spectrum is processed again with it. Loaded lazily: it brings its own
 * WebAssembly and editor code.
 */
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { SpexViewer, createSpexStore, type SpexStore } from '@spex/viewer';
import { useTheme } from '../../context/ThemeContext';
import { formPhase, isPhased, type AxisKey, type Phase } from '../../lib/processing';
import { FID_FILE, HIDDEN_COMMANDS, RunSpectrumProvider, SPECTRUM_FILE } from '../../lib/spexProvider';
import { PRIMARY_BUTTON, SECONDARY_BUTTON } from './fields';
import './SpectrumPanel.css';

interface Props {
  projectUuid: string;
  runUuid: string;
  /** Show the FIDs instead of the spectrum. */
  fids?: boolean;
  /** Changes when the run was processed again; null while that is going on. */
  version: string | null;
  /** Without it the phases cannot be used, as in a finished run. */
  onUsePhase?: (axis: AxisKey, phase: Phase) => void;
}

const NO_PHASE = { p0: 0, p1: 0, pivotPpm: null };

function newStore(): SpexStore {
  const store = createSpexStore();
  // Its processing panel and script dock are not used here (see SpectrumPanel.css).
  store.getState().actions.setLayout({ leftPanel: { open: false }, dock: { open: false } });
  return store;
}

/** The axis being phased, as the form's axis with what its header says. */
function phasedAxis(store: SpexStore) {
  const { activeId, spectra, plane, nmrdraw } = store.getState();
  const index = nmrdraw.phase.axis === 0 ? plane.xAxis : plane.yAxis;
  const axis = activeId ? spectra[activeId]?.axes[index] : undefined;
  return axis && index < 2 ? { key: (index === 0 ? 'x' : 'y') as AxisKey, axis } : null;
}

export default function SpectrumPanel({ projectUuid, runUuid, fids = false, version, onUsePhase }: Props) {
  const { theme } = useTheme();
  const [provider] = useState(() => new RunSpectrumProvider(projectUuid, runUuid));
  const [store] = useState(newStore);
  const row = useSyncExternalStore(
    store.subscribe,
    useCallback(() => store.getState().nmrdraw.phase, [store]),
  );

  const shown = useRef(version);
  useEffect(() => {
    if (version === null || shown.current === version) return;
    shown.current = version;
    // The new spectrum has the phase already.
    store.getState().actions.setPhase(NO_PHASE);
    provider.spectrumChanged();
  }, [version, provider, store]);

  const target = isPhased(row) ? phasedAxis(store) : null;
  const phase = target && formPhase(target.axis, row);

  return (
    <div className="flex flex-col h-full min-h-0">
      <div className="spex-host flex-1 min-h-0">
        <SpexViewer
          provider={provider}
          store={store}
          file={fids ? FID_FILE : SPECTRUM_FILE}
          workspaces={['nmrDraw']}
          hiddenCommands={HIDDEN_COMMANDS}
          theme={theme}
          documentTitle={false}
          confirmUnload={false}
        />
      </div>
      {fids && (
        <p className="flex-none px-4 py-2 border-t border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-200">
          The converted data before processing. Z chooses the plane of the series; Mouse ▸ 1D
          Horizontal shows the FID of one increment.
        </p>
      )}
      {onUsePhase && (
        <div className="flex-none flex flex-wrap items-center gap-3 px-4 py-2 border-t border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-200">
          {target && phase ? (
            <>
              <span>
                {target.key.toUpperCase()} phase with this correction:{' '}
                <strong>
                  P0 {phase.p0}°, P1 {phase.p1}°
                </strong>
              </span>
              <button
                type="button"
                className={PRIMARY_BUTTON}
                onClick={() => {
                  onUsePhase(target.key, phase);
                  store.getState().actions.setPhase(NO_PHASE);
                }}
              >
                Use for {target.key.toUpperCase()}
              </button>
              <button
                type="button"
                className={SECONDARY_BUTTON}
                onClick={() => store.getState().actions.setPhase(NO_PHASE)}
              >
                Reset sliders
              </button>
            </>
          ) : (
            <span>
              To correct the phase by hand, choose Proc ▸ Phasing row and move the sliders. Its axis menu
              switches between the two dimensions; Mouse ▸ 1D Horizontal or 1D Vertical picks
              another slice.
            </span>
          )}
        </div>
      )}
    </div>
  );
}
