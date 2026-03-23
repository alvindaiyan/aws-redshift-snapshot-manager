"""Catalog Lambda handler – EventBridge trigger for Redshift snapshot creation.

When a manual or automated snapshot completes, this Lambda queries the source
cluster's tables via the Redshift Data API and stores the snapshot_id → tables
mapping in the SnapshotTables DynamoDB table.
"""

import json
import logging
import os
import time
from datetime import datetime, timezone

import boto3
from botocore.exceptions import ClientError

logger = logging.getLogger(__name__)
logger.setLevel(logging.INFO)

SNAPSHOT_TABLES_TABLE = os.environ.get("SNAPSHOT_TABLES_TABLE", "")
POLL_INTERVAL_SECONDS = 0.5
MAX_POLL_ATTEMPTS = 120
DEFAULT_DATABASE = "dev"

TABLE_QUERY = (
    "SELECT schemaname, tablename FROM pg_catalog.pg_tables "
    "WHERE schemaname NOT IN ('pg_catalog', 'information_schema')"
)


def handler(event, context):
    """Lambda entry point – triggered by EventBridge Redshift snapshot events."""
    logger.info("Received event: %s", json.dumps(event))

    try:
        detail = event.get("detail", {})

        # CloudTrail events nest identifiers under requestParameters
        request_params = detail.get("requestParameters", {})
        snapshot_id = request_params.get("snapshotIdentifier") or detail.get("snapshotIdentifier")
        cluster_id = request_params.get("clusterIdentifier") or detail.get("clusterIdentifier")

        if not snapshot_id or not cluster_id:
            logger.warning("Missing snapshotIdentifier or clusterIdentifier in event detail=%s", json.dumps(detail)[:500])
            return {"status": "skipped", "reason": "missing identifiers"}

        logger.info("Cataloging tables for snapshot=%s cluster=%s", snapshot_id, cluster_id)

        tables = _query_tables(cluster_id, DEFAULT_DATABASE)
        _store_tables(snapshot_id, cluster_id, tables)

        logger.info("Stored %d tables for snapshot %s", len(tables), snapshot_id)
        return {"status": "success", "snapshot_id": snapshot_id, "table_count": len(tables)}

    except Exception:
        logger.exception("Failed to catalog snapshot tables")
        return {"status": "error"}


def _query_tables(cluster_id: str, database: str) -> list[dict]:
    """Query tables from a running Redshift cluster using the Data API."""
    data_client = boto3.client("redshift-data")

    try:
        exec_response = data_client.execute_statement(
            ClusterIdentifier=cluster_id,
            Database=database,
            Sql=TABLE_QUERY,
        )
    except ClientError as exc:
        logger.error("execute_statement failed: %s", exc)
        raise

    statement_id = exec_response["Id"]

    for _ in range(MAX_POLL_ATTEMPTS):
        response = data_client.describe_statement(Id=statement_id)
        status = response["Status"]
        if status == "FINISHED":
            break
        if status in ("FAILED", "ABORTED"):
            raise RuntimeError(f"Query failed: {response.get('Error', 'Unknown')}")
        time.sleep(POLL_INTERVAL_SECONDS)
    else:
        raise RuntimeError("Query timed out")

    tables = []
    next_token = None
    while True:
        kwargs = {"Id": statement_id}
        if next_token:
            kwargs["NextToken"] = next_token
        result = data_client.get_statement_result(**kwargs)
        for record in result.get("Records", []):
            tables.append({
                "schema_name": record[0].get("stringValue", ""),
                "table_name": record[1].get("stringValue", ""),
            })
        next_token = result.get("NextToken")
        if not next_token:
            break

    return tables


def _store_tables(snapshot_id: str, cluster_id: str, tables: list[dict]) -> None:
    """Write the snapshot → tables mapping to DynamoDB."""
    dynamodb = boto3.resource("dynamodb")
    table = dynamodb.Table(SNAPSHOT_TABLES_TABLE)

    table.put_item(Item={
        "snapshot_id": snapshot_id,
        "cluster_id": cluster_id,
        "database": DEFAULT_DATABASE,
        "tables": tables,
        "captured_at": datetime.now(timezone.utc).isoformat(),
    })
