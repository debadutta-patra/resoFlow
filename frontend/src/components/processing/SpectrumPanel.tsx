/**
 * The spectrum of a run that is finished, in spex's viewer. Its raw data is gone, so there is
 * nothing to process any more. Loaded lazily, as spex's window for processing.
 */
import { useState } from 'react';
import { SpexViewer, createSpexStore, type SpexStore } from '@spex/viewer';
import { useTheme } from '../../context/ThemeContext';
import { HIDDEN_COMMANDS, RunSpectrumProvider, SPECTRUM_FILE } from '../../lib/spexProvider';
import './SpectrumPanel.css';

interface Props {
  projectUuid: string;
  runUuid: string;
}

function newStore(): SpexStore {
  const store = createSpexStore();
  // Its processing panel and script dock are not used here (see SpectrumPanel.css).
  store.getState().actions.setLayout({ leftPanel: { open: false }, dock: { open: false } });
  return store;
}

export default function SpectrumPanel({ projectUuid, runUuid }: Props) {
  const { theme } = useTheme();
  const [provider] = useState(() => new RunSpectrumProvider(projectUuid, runUuid));
  const [store] = useState(newStore);
  return (
    <div className="spex-host h-full min-h-0">
      <SpexViewer
        provider={provider}
        store={store}
        file={SPECTRUM_FILE}
        workspaces={['nmrDraw']}
        hiddenCommands={HIDDEN_COMMANDS}
        theme={theme}
        documentTitle={false}
        confirmUnload={false}
      />
    </div>
  );
}
