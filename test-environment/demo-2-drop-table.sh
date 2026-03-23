#!/bin/bash
# Demo Part 2: Drop the table, then restore it via the UI
# Usage: ./demo-2-drop-table.sh <snapshot-id>
set -e

CLUSTER_ID="${1:?Usage: ./demo-2-drop-table.sh <cluster-id> <snapshot-id>}"
DB="dev"
TABLE_NAME="orders"
SNAPSHOT_ID="${2:?Usage: ./demo-2-drop-table.sh <cluster-id> <snapshot-id>}"

echo "=== Dropping $TABLE_NAME table ==="
STMT_ID=$(aws redshift-data execute-statement \
  --cluster-identifier $CLUSTER_ID \
  --database $DB \
  --sql "DROP TABLE public.$TABLE_NAME;" \
  --query 'Id' --output text)

sleep 5
STATUS=$(aws redshift-data describe-statement --id $STMT_ID --query 'Status' --output text)
echo "  Drop status: $STATUS"

echo ""
echo "=== Verify table is gone ==="
STMT_ID=$(aws redshift-data execute-statement \
  --cluster-identifier $CLUSTER_ID \
  --database $DB \
  --sql "SELECT tablename FROM pg_tables WHERE schemaname='public' AND tablename='$TABLE_NAME';" \
  --query 'Id' --output text)
sleep 5
ROWS=$(aws redshift-data get-statement-result --id $STMT_ID --query 'TotalNumRows' --output text)
echo "  Matching rows: $ROWS (should be 0)"

echo ""
echo "=========================================="
echo "  Table dropped. Ready for UI restore."
echo "=========================================="
echo "  UI: Check CloudFront distribution URL in CDK outputs"
echo "  Snapshot: $SNAPSHOT_ID"
echo "  Restore params:"
echo "    Source: database=dev, schema=public, table=$TABLE_NAME"
echo "    Target: cluster=$CLUSTER_ID, database=dev, schema=public, table=$TABLE_NAME"
echo "=========================================="
