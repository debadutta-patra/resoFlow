import React, { useEffect, useMemo, useState } from 'react';
import { AlertCircle, FlaskConical, Info, X } from 'lucide-react';
import { useSdmSetup } from '../hooks/useSdmSetup';
import {
  filterResidues,
  includedResidues,
  sortResidues,
  type SortKey,
  type SourceAnalysisOption,
} from '../lib/spectralDensity';
import api from '../services/api';
import { SdmMultiFieldResults } from './sdm/SdmMultiFieldResults';
import { ExperimentalBadge } from './sdm/SdmParts';
import { CorrelationPlot, ProfilePlots } from './sdm/SdmPlots';
import { SdmResidueTable } from './sdm/SdmResidueTable';
import { SdmSetupPanel } from './sdm/SdmSetupPanel';
import { SdmSummaryCard } from './sdm/SdmSummaryCard';
import { sectionCls } from './sdm/styles';
import type { MultiFieldResultsShape, SdmAnalysis } from './sdm/types';

interface SdmAnalysisManagerProps {
  /** The SDM analysis row, created the standard way via POST /analysis. */
  analysis: { analysis_uuid: string; name: string; status: string; parameters?: string | null; experimental?: boolean };
  projectUuid: string;
  /** Every analysis in the project; sources are filtered out of this. */
  analyses: SourceAnalysisOption[];
  onUpdate?: () => void;
}

export const SdmAnalysisManager: React.FC<SdmAnalysisManagerProps> = ({
  analysis,
  projectUuid,
  analyses,
  onUpdate,
}) => {
  const [selected, setSelected] = useState<SdmAnalysis | null>(null);
  const [excludedResidues, setExcludedResidues] = useState<string[]>([]);
  // Applied server-side on read, so changing it needs no re-run.
  const [noeThreshold, setNoeThreshold] = useState<string>('0.65');
  const [isRunning, setIsRunning] = useState(false);
  const [error, setError] = useState('');
  const [rexEnabled, setRexEnabled] = useState(false);
  const [rexFlagName, setRexFlagName] = useState('');

  const setup = useSdmSetup(analyses);
  const { restore } = setup;

  const [query, setQuery] = useState('');
  const [flaggedOnly, setFlaggedOnly] = useState(false);
  const [sortKey, setSortKey] = useState<SortKey>('res_num');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');

  useEffect(() => {
    // Absent keys mean "disabled", so an older server never enables a
    // control the backend would reject.
    api
      .get('/api/capabilities')
      .then((res) => {
        setRexEnabled(Boolean(res.data?.features?.experimental_sdm_rex));
        setRexFlagName(String(res.data?.flags?.experimental_sdm_rex ?? ''));
      })
      .catch(() => setRexEnabled(false));
  }, []);

  // Restore the saved configuration and exclusions, the way every other
  // analysis module reads its own analysis.parameters.
  useEffect(() => {
    if (!analysis.parameters) return;
    try {
      const params = JSON.parse(analysis.parameters);
      setExcludedResidues(params.excludedResidues || []);
      if ('noeThreshold' in params) {
        setNoeThreshold(params.noeThreshold == null ? '' : String(params.noeThreshold));
      }
      restore(params);
    } catch {
      // A malformed parameters blob should not stop the panel rendering.
    }
  }, [analysis.parameters, restore]);

  const fetchResults = React.useCallback(() => {
    if (analysis.status !== 'COMPLETED') return;
    api
      .get(`/api/projects/${projectUuid}/analysis/${analysis.analysis_uuid}/sdm/results`)
      .then((res) => setSelected(res.data))
      .catch(() => undefined);
  }, [projectUuid, analysis.analysis_uuid, analysis.status]);

  useEffect(() => {
    fetchResults();
  }, [fetchResults]);

  const handleToggleResidueExclusion = async (assignment: string) => {
    try {
      const params = JSON.parse(analysis.parameters || '{}');
      const current: string[] = params.excludedResidues || [];
      const next = current.includes(assignment)
        ? current.filter((a) => a !== assignment)
        : [...current, assignment];
      params.excludedResidues = next;
      await api.put(`/api/projects/${projectUuid}/analysis/${analysis.analysis_uuid}`, {
        parameters: JSON.stringify(params),
      });
      setExcludedResidues(next);
      // Exclusions are applied server-side on read, so refetching brings back
      // a summary that matches the residues now shown.
      const res = await api.get(
        `/api/projects/${projectUuid}/analysis/${analysis.analysis_uuid}/sdm/results`,
      );
      setSelected(res.data);
      onUpdate?.();
    } catch (err) {
      setError('Could not update the excluded residues');
    }
  };

  const applyNoeThreshold = async (raw: string) => {
    setNoeThreshold(raw);
    const trimmed = raw.trim();
    const value = trimmed === '' ? null : Number(trimmed);
    if (value !== null && !Number.isFinite(value)) return;
    try {
      const params = JSON.parse(analysis.parameters || '{}');
      params.noeThreshold = value;
      await api.put(`/api/projects/${projectUuid}/analysis/${analysis.analysis_uuid}`, {
        parameters: JSON.stringify(params),
      });
      const res = await api.get(
        `/api/projects/${projectUuid}/analysis/${analysis.analysis_uuid}/sdm/results`,
      );
      setSelected(res.data);
      onUpdate?.();
    } catch {
      setError('Could not update the hetNOE threshold');
    }
  };

  const handleRun = async () => {
    setIsRunning(true);
    setError('');
    try {
      const body = {
        ...setup.requestBody(rexEnabled),
        name: analysis.name,
        noe_threshold: noeThreshold.trim() === '' ? null : Number(noeThreshold),
      };
      const res = await api.post(
        `/api/projects/${projectUuid}/analysis/${analysis.analysis_uuid}/sdm/run`,
        body,
      );
      setSelected(res.data);
      onUpdate?.();
    } catch (err: any) {
      const detail = err.response?.data?.detail;
      setError(typeof detail === 'string' ? detail : detail?.message || 'Mapping failed');
    } finally {
      setIsRunning(false);
    }
  };

  const results = selected?.results ?? null;
  const isExperimental = Boolean(selected?.experimental);
  const isMultiField =
    (results as unknown as { mode?: string } | null)?.mode === 'multi_field';

  const visibleResidues = useMemo(() => {
    if (!results || isMultiField) return [];
    return sortResidues(filterResidues(results.residues, query, flaggedOnly), sortKey, sortDir);
  }, [results, isMultiField, query, flaggedOnly, sortKey, sortDir]);

  // Plots draw only the included residues, so what is drawn matches the
  // summary above it. The table keeps the excluded rows, greyed out.
  const plottedResidues = useMemo(
    () => (results && !isMultiField ? includedResidues(results.residues) : []),
    [results, isMultiField],
  );

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) setSortDir(sortDir === 'asc' ? 'desc' : 'asc');
    else {
      setSortKey(key);
      setSortDir('asc');
    }
  };

  return (
    <div className="space-y-8">
      {error && (
        <div className="p-4 bg-red-50 dark:bg-red-900/30 border border-red-200 dark:border-red-800 rounded-xl flex items-start justify-between text-red-700 dark:text-red-500 text-sm">
          <div className="flex items-start space-x-3 flex-1">
            <AlertCircle className="w-5 h-5 shrink-0 mt-0.5 text-red-500" />
            <div className="font-medium leading-relaxed">{error}</div>
          </div>
          <button onClick={() => setError('')} className="p-1 text-red-500 dark:text-red-500 hover:text-red-600">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      <SdmSetupPanel
        setup={setup}
        analyses={analyses}
        rexEnabled={rexEnabled}
        rexFlagName={rexFlagName}
        isRunning={isRunning}
        onRun={handleRun}
      />

      {/* ---------------- Results ---------------- */}
      {results && (
        <>
          {isExperimental && (
            <div className="p-4 rounded-xl border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-900/30 flex items-start gap-3">
              <FlaskConical className="w-5 h-5 shrink-0 mt-0.5 text-amber-800 dark:text-amber-700" />
              <div className="text-sm text-amber-900 dark:text-amber-400">
                <strong>Experimental analysis.</strong> {results.experimental_notice}
              </div>
            </div>
          )}

          {isMultiField ? (
            <SdmMultiFieldResults results={results as unknown as MultiFieldResultsShape} />
          ) : (
            <>
              <SdmSummaryCard results={results} experimental={isExperimental} />

          <section className={sectionCls}>
            <div className="flex items-center justify-between mb-2">
              <h3 className="text-sm font-black text-slate-900 dark:text-white uppercase tracking-widest">
                Spectral densities
              </h3>
              {isExperimental && <ExperimentalBadge />}
            </div>
            <ProfilePlots residues={plottedResidues} />
          </section>

          <section className={sectionCls}>
            <div className="flex items-center justify-between mb-2">
              <h3 className="text-sm font-black text-slate-900 dark:text-white uppercase tracking-widest">
                J(0) vs J(ω<sub>N</sub>)
              </h3>
              {isExperimental && <ExperimentalBadge />}
            </div>
            {/* The caveat sits next to the plot, not only in the docs: J(0) is
                where exchange lands and what users over-interpret. */}
            <div className="mb-4 p-3.5 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-start gap-2.5">
              <Info className="w-4 h-4 shrink-0 mt-0.5 text-slate-900 dark:text-slate-200" />
              <p className="text-xs text-slate-900 dark:text-slate-200 leading-relaxed">
                {results.j0_caveat}
              </p>
            </div>
            <CorrelationPlot
              residues={plottedResidues}
              omegaN={Number(results.physics_snapshot?.omega_n_rad_s ?? 0)}
              fit={results.summary.correlation_fit ?? null}
              tauCNs={results.summary.tau_c_estimate_ns}
            />
            <p className="mt-2 text-[11px] text-slate-900 dark:text-slate-200">
              Ellipses are 1σ contours from the full covariance, not independent error
              bars — J(0) and J(ω<sub>N</sub>) are correlated by construction.
            </p>
          </section>

              <SdmResidueTable
                residues={visibleResidues}
                total={results.residues.length}
                excluded={results.excluded_residues}
                flagDescriptions={results.summary.flag_descriptions}
                query={query}
                onQuery={setQuery}
                flaggedOnly={flaggedOnly}
                onFlaggedOnly={setFlaggedOnly}
                sortKey={sortKey}
                sortDir={sortDir}
                onSort={toggleSort}
                experimental={isExperimental}
                projectUuid={projectUuid}
                analysisUuid={analysis.analysis_uuid}
                excludedResidues={excludedResidues}
                onToggleExclusion={handleToggleResidueExclusion}
                noeThreshold={noeThreshold}
                onNoeThreshold={applyNoeThreshold}
              />
            </>
          )}
        </>
      )}
    </div>
  );
};

export default SdmAnalysisManager;
