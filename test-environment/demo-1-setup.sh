#!/bin/bash
# Demo Part 1: Create table, insert data, create snapshot
# Run this first, then go to the console to show the snapshot/data
set -e

CLUSTER_ID="${1:?Usage: ./demo-1-setup.sh <cluster-id>}"
DB="dev"
TABLE_NAME="orders"
SNAPSHOT_ID="demo-snapshot-$(date +%s)"

echo "=== 1. Create $TABLE_NAME table ==="
STMT_ID=$(aws redshift-data execute-statement \
  --cluster-identifier $CLUSTER_ID \
  --database $DB \
  --sql "CREATE TABLE public.$TABLE_NAME (
    order_id INT,
    customer_name VARCHAR(100),
    product VARCHAR(100),
    quantity INT,
    total_price DECIMAL(10,2),
    order_date DATE
  );" \
  --query 'Id' --output text)

echo "  Waiting for completion..."
sleep 5
STATUS=$(aws redshift-data describe-statement --id $STMT_ID --query 'Status' --output text)
echo "  Status: $STATUS"

echo ""
echo "=== 2. Insert mock data ==="
STMT_ID=$(aws redshift-data execute-statement \
  --cluster-identifier $CLUSTER_ID \
  --database $DB \
  --sql "INSERT INTO public.$TABLE_NAME VALUES
    (1, 'Alice', 'Laptop', 1, 1299.99, '2026-03-01'),
    (2, 'Bob', 'Mouse', 3, 59.97, '2026-03-02'),
    (3, 'Charlie', 'Keyboard', 2, 139.98, '2026-03-03'),
    (4, 'Diana', 'Monitor', 1, 499.99, '2026-03-04'),
    (5, 'Eve', 'Headset', 2, 179.98, '2026-03-05'),
    (6, 'Frank', 'Webcam', 1, 89.99, '2026-03-06'),
    (7, 'Grace', 'USB Hub', 4, 119.96, '2026-03-07'),
    (8, 'Hank', 'SSD 1TB', 1, 109.99, '2026-03-08'),
    (9, 'Ivy', 'RAM 16GB', 2, 139.98, '2026-03-09'),
    (10, 'Jack', 'Charger', 3, 74.97, '2026-03-10');" \
  --query 'Id' --output text)

sleep 5
STATUS=$(aws redshift-data describe-statement --id $STMT_ID --query 'Status' --output text)
echo "  Insert status: $STATUS"

echo ""
echo "=== 3. Verify data ==="
STMT_ID=$(aws redshift-data execute-statement \
  --cluster-identifier $CLUSTER_ID \
  --database $DB \
  --sql "SELECT COUNT(*) as cnt FROM public.$TABLE_NAME;" \
  --query 'Id' --output text)
sleep 5
COUNT=$(aws redshift-data get-statement-result --id $STMT_ID --query 'Records[0][0].longValue' --output text)
echo "  $TABLE_NAME has $COUNT rows"

echo ""
echo "=== 4. Create snapshot: $SNAPSHOT_ID ==="
aws redshift create-cluster-snapshot \
  --cluster-identifier $CLUSTER_ID \
  --snapshot-identifier $SNAPSHOT_ID \
  --query 'Snapshot.{Id:SnapshotIdentifier,Status:Status}' --output table

echo "  Waiting for snapshot to become available..."
aws redshift wait snapshot-available --snapshot-identifier $SNAPSHOT_ID
echo "  Snapshot ready"

echo ""
echo "=========================================="
echo "  Part 1 complete"
echo "=========================================="
echo "  Snapshot ID:  $SNAPSHOT_ID"
echo "  Cluster ID:   $CLUSTER_ID"
echo "  Table:        public.$TABLE_NAME (10 rows)"
echo ""
echo "  Go check the console, then run part 2:"
echo "  ./demo-2-drop-table.sh $CLUSTER_ID $SNAPSHOT_ID"
echo "=========================================="
