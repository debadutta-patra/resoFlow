/** What the scripts printed, and the scripts themselves. Both are for reading only. */
import { useEffect, useState } from 'react';
import api from '../../services/api';
import { apiErrorText } from '../../lib/processing';
import { afterDelayWhenVisible } from '../../lib/polling';

const PRE =
  'max-h-80 overflow-auto p-3 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-xs font-mono text-slate-900 dark:text-slate-200 whitespace-pre-wrap break-words';

/** NMRPipe counts by writing over the same line; only the last count is worth showing. */
const withoutProgress = (text: string): string => text.replace(/[^\r\n]*\r(?=[^\r\n])/g, '');

/** Mount it with a `key` per stage: every stage starts a new log. */
export function RunLog({ url, active }: { url: string; active: boolean }) {
  const [text, setText] = useState('');
  const [offset, setOffset] = useState(0);
  const [turn, setTurn] = useState(0);

  useEffect(() => {
    let current = true;
    let cancel = () => {};
    const next = () => {
      cancel = afterDelayWhenVisible(() => setTurn((n) => n + 1), 1500);
    };
    api
      .get<{ text: string; next_offset: number }>(`${url}/log`, { params: { offset } })
      .then((res) => {
        if (!current) return;
        if (res.data.next_offset !== offset) {
          // A smaller offset: a new stage started the log again.
          const again = res.data.next_offset < offset;
          setText((shown) => (again ? '' : shown) + res.data.text);
          setOffset(res.data.next_offset);
        } else if (active) {
          next();
        }
      })
      .catch(() => {
        if (current && active) next();
      });
    return () => {
      current = false;
      cancel();
    };
  }, [url, offset, active, turn]);

  return (
    <pre className={PRE} aria-label="Log" tabIndex={0}>
      {withoutProgress(text) || (active ? 'Waiting for output…' : 'The log is empty.')}
    </pre>
  );
}

export function RunScripts({ url }: { url: string }) {
  const [scripts, setScripts] = useState<Record<string, string> | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let current = true;
    api
      .get<Record<string, string>>(`${url}/scripts`)
      .then((res) => current && setScripts(res.data))
      .catch((err) => current && setError(apiErrorText(err, 'The scripts could not be loaded.')));
    return () => {
      current = false;
    };
  }, [url]);

  if (error) return <p className="text-sm text-red-700 dark:text-red-500">{error}</p>;
  if (!scripts) return <p className="text-sm text-slate-900 dark:text-slate-200">Loading…</p>;
  return (
    <div className="space-y-4">
      <p className="text-sm text-slate-900 dark:text-slate-200">
        spex wrote these scripts from the values in the forms.
      </p>
      {Object.entries(scripts).map(([name, script]) => (
        <section key={name}>
          <h3 className="text-sm font-medium text-slate-900 dark:text-white mb-1">{name}</h3>
          <pre className={PRE} aria-label={name} tabIndex={0}>
            {script}
          </pre>
        </section>
      ))}
    </div>
  );
}
