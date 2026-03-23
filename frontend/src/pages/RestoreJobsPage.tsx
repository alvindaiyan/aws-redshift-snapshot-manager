import { useEffect, useState, useCallback } from 'react';
import Table from '@cloudscape-design/components/table';
import Header from '@cloudscape-design/components/header';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import Button from '@cloudscape-design/components/button';
import Box from '@cloudscape-design/components/box';
import { api, RestoreJob } from '../api';

const STATUS_MAP: Record<string, 'success' | 'error' | 'in-progress' | 'pending' | 'stopped'> = {
  SUCCEEDED: 'success',
  FAILED: 'error',
  IN_PROGRESS: 'in-progress',
  PENDING: 'pending',
  CANCELED: 'stopped',
};

export default function RestoreJobsPage() {
  const [jobs, setJobs] = useState<RestoreJob[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(() => {
    setLoading(true);
    setError('');
    api.getRestoreJobs()
      .then(r => setJobs(r.items))
      .catch(e => setError(e.message))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    load();
    const interval = setInterval(load, 30000);
    return () => clearInterval(interval);
  }, [load]);

  return (
    <Table
      header={
        <Header variant="h1" actions={<Button iconName="refresh" onClick={load} />}>
          Restore Jobs
        </Header>
      }
      items={jobs}
      loading={loading}
      loadingText="Loading restore jobs..."
      empty={<Box textAlign="center">{error || 'No restore jobs found.'}</Box>}
      columnDefinitions={[
        { id: 'job_id', header: 'Job ID', cell: j => j.job_id.slice(0, 8) + '...' },
        {
          id: 'status', header: 'Status',
          cell: j => <StatusIndicator type={STATUS_MAP[j.status] || 'pending'}>{j.status}</StatusIndicator>,
        },
        { id: 'source', header: 'Source Table', cell: j => `${j.source_schema}.${j.source_table}` },
        { id: 'target', header: 'Target Table', cell: j => `${j.target_schema}.${j.target_table}` },
        { id: 'snapshot', header: 'Snapshot', cell: j => j.snapshot_id },
        { id: 'cluster', header: 'Target Cluster', cell: j => j.target_cluster_id },
        { id: 'created', header: 'Created', cell: j => new Date(j.created_at).toLocaleString() },
        { id: 'error', header: 'Error', cell: j => j.error_message || '-' },
      ]}
      sortingDisabled
    />
  );
}
