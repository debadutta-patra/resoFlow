import React, { useEffect, useRef } from 'react';
import { isJobActive, jobPercent, type FittingJob } from '../../lib/spectrumSteps';
import { RunLogPanel } from '../analysis/RunLogPanel';
import { StatCard, StatRow } from '../analysis/StatCard';
import { formatRunStatus } from '../chemex/styles';

interface FittingLogTabProps {
  spectrumName: string;
  job: FittingJob | null;
  logs: string;
}

/** The last fit of all clusters: how far it is, and what it wrote. */
const FittingLogTab: React.FC<FittingLogTabProps> = ({ spectrumName, job, logs }) => {
  const logRef = useRef<HTMLPreElement>(null);
  useEffect(() => {
    if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight;
  }, [logs]);

  return (
    <div className="space-y-3">
      {job && (
        <StatRow>
          <StatCard label="Fitting job">#{job.id}</StatCard>
          <StatCard label="Status">{formatRunStatus(job.status)}</StatCard>
          <StatCard label="Clusters processed">{job.status === 'COMPLETED' ? job.total_clusters : job.completed_clusters} / {job.total_clusters}</StatCard>
          <StatCard label="Processors">{job.processors}</StatCard>
          <StatCard label="Started">{new Date(job.created_at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}</StatCard>
        </StatRow>
      )}
      <RunLogPanel
        analysis={{ name: spectrumName }}
        status={job?.status ?? 'NOT_STARTED'}
        isRunning={isJobActive(job)}
        logs={logs}
        logRef={logRef}
        progressInfo={job && { kind: 'fit', message: job.status === 'PENDING' ? 'Waiting for a worker...' : 'Fitting in progress...', percent: jobPercent(job) }}
        error={job?.status === 'FAILED' ? job.error_message || undefined : undefined}
        engine="peakfit"
        runLabel="Fit All Clusters"
      />
    </div>
  );
};

export default FittingLogTab;
