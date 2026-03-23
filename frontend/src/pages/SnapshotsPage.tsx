import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import Table from '@cloudscape-design/components/table';
import Header from '@cloudscape-design/components/header';
import TextFilter from '@cloudscape-design/components/text-filter';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import { api, Snapshot } from '../api';

export default function SnapshotsPage() {
  const navigate = useNavigate();
  const [snapshots, setSnapshots] = useState<Snapshot[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [filterText, setFilterText] = useState('');

  const load = () => {
    setLoading(true);
    setError('');
    api.getSnapshots()
      .then(r => setSnapshots(r.items))
      .catch(e => setError(e.message))
      .finally(() => setLoading(false));
  };

  useEffect(load, []);

  const filtered = snapshots.filter(s =>
    !filterText ||
    s.snapshot_id.toLowerCase().includes(filterText.toLowerCase()) ||
    s.cluster_id.toLowerCase().includes(filterText.toLowerCase())
  );

  return (
    <Table
      header={
        <Header
          variant="h1"
          actions={<Button iconName="refresh" onClick={load} />}
        >
          Snapshots
        </Header>
      }
      items={filtered}
      loading={loading}
      loadingText="Loading snapshots..."
      empty={<Box textAlign="center">{error || 'No snapshots found.'}</Box>}
      filter={
        <TextFilter
          filteringText={filterText}
          filteringPlaceholder="Filter snapshots"
          onChange={({ detail }) => setFilterText(detail.filteringText)}
        />
      }
      columnDefinitions={[
        {
          id: 'snapshot_id', header: 'Snapshot ID',
          cell: s => (
            <Button variant="link" onClick={() => navigate(`/snapshots/${s.snapshot_id}/tables`)}>
              {s.snapshot_id}
            </Button>
          ),
          sortingField: 'snapshot_id',
        },
        { id: 'cluster_id', header: 'Cluster', cell: s => s.cluster_id, sortingField: 'cluster_id' },
        { id: 'status', header: 'Status', cell: s => s.status },
        { id: 'type', header: 'Type', cell: s => s.snapshot_type },
        { id: 'size', header: 'Size (MB)', cell: s => s.size_in_mb },
        { id: 'created', header: 'Created', cell: s => new Date(s.creation_time).toLocaleString() },
        { id: 'account', header: 'Account', cell: s => s.owner_account },
      ]}
      sortingDisabled
    />
  );
}
