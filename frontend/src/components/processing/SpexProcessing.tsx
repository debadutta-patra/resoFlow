/**
 * spex's window for processing, after nmrDraw: its form, the phasing row, Execute and Cancel
 * beside the FIDs and the spectrum. Its jobs are resoFlow's (lib/spexProcessing.ts).
 *
 * It starts with the values given when it is mounted. A phase set with the sliders goes into
 * its form at once. Beside the forms of the other steps its panel is hidden, which keeps the
 * values in it. Loaded lazily: it brings its own WebAssembly and editor code.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { SpexViewer, createSpexStore, type SpexStore, type SpexViewerHandle } from '@spex/viewer';
import { useTheme } from '../../context/ThemeContext';
import {
  hasSpectrum,
  isActive,
  sameProcessing,
  type ProcessingForm,
  type ProcessingRunDetail,
} from '../../lib/processing';
import {
  FT_FILE,
  HIDDEN_WHILE_PROCESSING,
  ProcessingProvider,
  type ProcessingHost,
} from '../../lib/spexProcessing';
import { FID_FILE } from '../../lib/spexProvider';
import './SpexProcessing.css';

interface Props extends ProcessingHost {
  projectUuid: string;
  run: ProcessingRunDetail;
  form: ProcessingForm;
  withPanel: boolean;
}

/** The boxes for numbers in spex's phasing row, by their labels. */
const PHASE_BOXES = ['P0 degrees', 'P1 degrees'];

const FOLD_BUTTON = "[data-testid='spex-left-panel'] > header > button";

/** The key for the phasing row in each of spex's keymaps. spex has no setting to start with it. */
const PHASING_KEYS = { classic: '$', modern: 'p' };

const shownFile = (store: SpexStore) => {
  const { activeId, spectra } = store.getState();
  return activeId ? spectra[activeId] : undefined;
};

export default function SpexProcessing({
  projectUuid,
  run,
  form,
  withPanel,
  process,
  cancel,
}: Props) {
  const { theme } = useTheme();
  const viewer = useRef<SpexViewerHandle>(null);
  const [store] = useState(createSpexStore);
  const host = useRef<ProcessingHost>({ process, cancel });
  useEffect(() => {
    host.current = { process, cancel };
  });
  const [isFormLoaded, setIsFormLoaded] = useState(false);
  const [path, setPath] = useState<string | null>(null);
  const [provider] = useState(
    () =>
      new ProcessingProvider(
        projectUuid,
        run.run_uuid,
        {
          process: (values) => host.current.process(values),
          cancel: () => host.current.cancel(),
        },
        form,
        hasSpectrum(run) && !!run.recipe.processing && sameProcessing(form, run.recipe.processing),
        () => setIsFormLoaded(true),
      ),
  );

  useEffect(() => {
    void provider.follow(run);
  }, [provider, run]);

  // A panel that spex closes comes back without its values. So it stays open, and what would
  // close it (its button, Proc ▸ Processing panel) folds or unfolds it here.
  const [isFolded, setIsFolded] = useState(false);
  useEffect(
    () =>
      store.subscribe(() => {
        const { layout, actions } = store.getState();
        if (layout.leftPanel.open) return;
        actions.setLayout({ leftPanel: { open: true } });
        setIsFolded((folded) => !folded);
      }),
    [store],
  );
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const button = root.current?.querySelector(FOLD_BUTTON);
    button?.setAttribute('aria-label', `${isFolded ? 'Expand' : 'Collapse'} processing panel`);
    button?.setAttribute('title', `${isFolded ? 'Show' : 'Fold'} the processing panel`);
  }, [isFolded]);

  // The phasing row is there from the start. Closed by hand it stays closed.
  const isPhasingShown = useRef(false);
  useEffect(() => {
    if (path === null || isPhasingShown.current) return;
    isPhasingShown.current = true;
    const key = PHASING_KEYS[store.getState().keymapMode];
    root.current
      ?.querySelector("[data-testid='spex-nmrdraw']")
      ?.dispatchEvent(new KeyboardEvent('keydown', { key, cancelable: true }));
  }, [store, path]);

  /** Reads the spectrum again. Its header then has the phase, so the sliders go back to 0. */
  const readAgain = useCallback(() => {
    const before = shownFile(store);
    const stop = store.subscribe(() => {
      const now = shownFile(store);
      if (now === before) return;
      stop();
      if (now?.path !== before?.path) return;
      // A box with the cursor in it keeps its number, and Enter would add that phase once more.
      const focused = document.activeElement;
      if (focused instanceof HTMLElement && PHASE_BOXES.includes(focused.ariaLabel ?? '')) {
        focused.blur();
      }
      const { nmrdraw, actions } = store.getState();
      if (nmrdraw.phase.p0 !== 0 || nmrdraw.phase.p1 !== 0) actions.setPhase({ p0: 0, p1: 0, pivotPpm: null });
    });
    provider.spectrumChanged();
    return stop;
  }, [provider, store]);

  // The panel takes its values when the FIDs are opened. The spectrum follows, then and after
  // every run; without one there are only the FIDs.
  const active = isActive(run);
  const version = hasSpectrum(run) ? run.completed_at : null;
  /** The result the viewer has read. */
  const read = useRef<string | null>(null);
  useEffect(() => {
    if (!isFormLoaded || active) return;
    if (version === null) {
      if (path === FT_FILE) viewer.current?.openFile(FID_FILE);
    } else if (read.current !== version) {
      if (path === FT_FILE) {
        read.current = version;
        return readAgain();
      }
      // Opened for the first time it is read anyway; later the viewer may still have old planes.
      read.current ??= version;
      viewer.current?.openFile(FT_FILE);
    }
  }, [isFormLoaded, active, version, path, readAgain]);

  return (
    <div
      ref={root}
      className="spex-processing h-full min-h-0"
      data-panel={!withPanel ? 'none' : isFolded ? 'folded' : 'open'}
      data-busy={active && path === FT_FILE ? '' : undefined}
    >
      <SpexViewer
        ref={viewer}
        provider={provider}
        store={store}
        file={FID_FILE}
        onFileChange={setPath}
        workspaces={['nmrDraw']}
        hiddenCommands={HIDDEN_WHILE_PROCESSING}
        theme={theme}
        documentTitle={false}
        confirmUnload={false}
      />
    </div>
  );
}
