import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import Table from '@cloudscape-design/components/table';
import Header from '@cloudscape-design/components/header';
import BreadcrumbGroup from '@cloudscape-design/components/breadcrumb-group';
import SpaceBetween from '@cloudscape-design/components/space-between';
import Button from '@cloudscape-design/components/button';
import Box from '@cloudscape-design/components/box';
import Modal from '@cloudscape-design/components/modal';
import FormField from '@cloudscape-design/components/form-field';
import Input from '@cloudscape-design/components/input';
import Form from '@cloudscape-design/components/form';
import Flashbar, { FlashbarProps } from '@cloudscape-design/components/flashbar';
import { useNavigate } from 'react-router-dom';
import { api, TableInfo } from '../api';

export default function TablesPage() {
  const { snapshotId } = useParams<{ snapshotId: string }>();
  const navigate = useNavigate();
  const [tables, setTables] = useState<TableInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState<TableInfo[]>([]);
  const [showRestore, setShowRestore] = useState(false);
  const [flash, setFlash] = useState<FlashbarProps.MessageDefinition[]>([]);

  // Restore form state
  const [targetCluster, setTargetCluster] = useState('');
  const [targetDatabase, setTargetDatabase] = useState('');
  const [targetSchema, setTargetSchema] = useState('');
  const [targetTable, setTargetTable] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!snapshotId) return;
    setLoading(true);
    api.getTables(snapshotId)
      .then(r => setTables(r.items))
      .catch(e => setError(e.message))
      .finally(() => setLoading(false));
  }, [snapshotId]);

  const openRestore = () => {
    if (selected.length !== 1) return;
    const t = selected[0];
    setTargetDatabase(t.database_name);
    setTargetSchema(t.schema_name);
    setTargetTable(`${t.table_name}_restored`);
    setShowRestore(true);
  };

  const submitRestore = async () => {
    if (!snapshotId || selected.length !== 1) return;
    const t = selected[0];
    setSubmitting(true);
    try {
      const result = await api.createRestoreJob({
        snapshot_id: snapshotId,
        source_database: t.database_name,
        source_schema: t.schema_name,
        source_table: t.table_name,
        target_cluster_id: targetCluster,
        target_database: targetDatabase,
        target_schema: targetSchema,
        target_table: targetTable,
      });
      setFlash([{ type: 'success', content: `Restore job created: ${result.job_id}`, dismissible: true, onDismiss: () => setFlash([]) }]);
      setShowRestore(false);
    } catch (e: any) {
      setFlash([{ type: 'error', content: e.message, dismissible: true, onDismiss: () => setFlash([]) }]);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <SpaceBetween size="l">
      <BreadcrumbGroup
        items={[
          { text: 'Snapshots', href: '/' },
          { text: snapshotId || '', href: '#' },
        ]}
        onFollow={e => { e.preventDefault(); navigate(e.detail.href); }}
      />
      <Flashbar items={flash} />
      <Table
        header={
          <Header
            variant="h1"
            actions={
              <Button disabled={selected.length !== 1} onClick={openRestore}>
                Restore table
              </Button>
            }
          >
            Tables in {snapshotId}
          </Header>
        }
        items={tables}
        loading={loading}
        loadingText="Loading tables..."
        empty={<Box textAlign="center">{error || 'No tables found.'}</Box>}
        selectionType="single"
        selectedItems={selected}
        onSelectionChange={({ detail }) => setSelected(detail.selectedItems)}
        columnDefinitions={[
          { id: 'database', header: 'Database', cell: t => t.database_name },
          { id: 'schema', header: 'Schema', cell: t => t.schema_name },
          { id: 'table', header: 'Table', cell: t => t.table_name },
        ]}
        sortingDisabled
      />
      <Modal
        visible={showRestore}
        onDismiss={() => setShowRestore(false)}
        header="Restore table"
        footer={
          <Box float="right">
            <SpaceBetween direction="horizontal" size="xs">
              <Button variant="link" onClick={() => setShowRestore(false)}>Cancel</Button>
              <Button variant="primary" loading={submitting} onClick={submitRestore}>Restore</Button>
            </SpaceBetween>
          </Box>
        }
      >
        <Form>
          <SpaceBetween size="m">
            <FormField label="Target cluster ID">
              <Input value={targetCluster} onChange={({ detail }) => setTargetCluster(detail.value)} placeholder="e.g. my-cluster" />
            </FormField>
            <FormField label="Target database">
              <Input value={targetDatabase} onChange={({ detail }) => setTargetDatabase(detail.value)} />
            </FormField>
            <FormField label="Target schema">
              <Input value={targetSchema} onChange={({ detail }) => setTargetSchema(detail.value)} />
            </FormField>
            <FormField label="Target table name">
              <Input value={targetTable} onChange={({ detail }) => setTargetTable(detail.value)} />
            </FormField>
          </SpaceBetween>
        </Form>
      </Modal>
    </SpaceBetween>
  );
}
