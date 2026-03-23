"""Table Lambda handler – GET /snapshots/{snapshotId}/tables.

Retrieves tables from a Redshift snapshot. First checks the SnapshotTables
DynamoDB cache (populated by the Catalog Lambda at snapshot creation time).
Falls back to querying the source cluster via the Redshift Data API if no
cached data exists. The live query requires the source cluster to be running.
"""

import logging
import os
import time

import boto3
from botocore.exceptions import ClientError

from common.cross_account import get_boto3_client
from common.exceptions import AppError, NotFoundError, UpstreamError
from common.pagination import parse_pagination_params, build_paginated_response
from common.response import success_response, error_response

logger = logging.getLogger(__name__)
logger.setLevel(logging.INFO)

DEFAULT_DATABASE = "dev"
POLL_INTERVAL_SECONDS = 0.5
MAX_POLL_ATTEMPTS = 120
SNAPSHOT_TABLES_TABLE = os.environ.get("SNAPSHOT_TABLES_TABLE", "")

TABLE_QUERY = (
    "SELECT schemaname, tablename FROM pg_catalog.pg_tables "
    "WHERE schemaname NOT IN ('pg_catalog', 'information_schema')"
)


def handler(event, context):
    """Lambda entry point for GET /snapshots/{snapshotId}/tables."""
    try:
        path_params = event.get("pathParameters") or {}
        snapshot_id = path_params.get("snapshotId")
        if not snapshot_id:
            raise NotFoundError("Snapshot identifier is required")

        params = event.get("queryStringParameters") or {}
        database = params.get("database")
        page_size, next_token = parse_pagination_params(event, default_page_size=100)

        query_database = database or DEFAULT_DATABASE

        # Try DynamoDB cache first
        cached = _get_cached_tables(snapshot_id)
        if cached is not None:
            logger.info("Using cached tables for snapshot %s (%d tables)", snapshot_id, len(cached))
            items = [
                {
                    "database_name": query_database,
                    "schema_name": row["schema_name"],
                    "table_name": row["table_name"],
                }
                for row in cached
            ]
        else:
            logger.info("No cached tables for snapshot %s, querying live cluster", snapshot_id)
            cluster_id = _get_cluster_identifier(snapshot_id)
            tables = _query_tables(cluster_id, query_database)
            items = [
                {
                    "database_name": query_database,
                    "schema_name": row["schema_name"],
                    "table_name": row["table_name"],
                }
                for row in tables
            ]

        # Apply manual pagination via next_token (offset-based)
        start_index = 0
        if next_token:
            try:
                start_index = int(next_token)
            except (ValueError, TypeError):
                start_index = 0

        end_index = start_index + page_size
        page_items = items[start_index:end_index]
        result_next_token = str(end_index) if end_index < len(items) else None

        body = build_paginated_response(page_items, page_size, result_next_token)
        return success_response(body)

    except AppError as exc:
        return error_response(exc.error_code, exc.message, exc.status_code)
    except Exception:
        logger.exception("Unexpected error in table handler")
        return error_response("INTERNAL_ERROR", "An unexpected error occurred", 500)


def _get_cached_tables(snapshot_id: str) -> list[dict] | None:
    """Check DynamoDB SnapshotTables cache for pre-captured table list.

    Returns:
        List of table dicts if found, None if not cached.
    """
    if not SNAPSHOT_TABLES_TABLE:
        return None

    try:
        dynamodb = boto3.resource("dynamodb")
        table = dynamodb.Table(SNAPSHOT_TABLES_TABLE)
        response = table.get_item(Key={"snapshot_id": snapshot_id})
        item = response.get("Item")
        if item and "tables" in item:
            return item["tables"]
    except Exception:
        logger.warning("Failed to read from SnapshotTables cache, falling back to live query", exc_info=True)

    return None


def _get_cluster_identifier(snapshot_id: str) -> str:
    """Look up the source cluster identifier for a snapshot.

    Args:
        snapshot_id: The Redshift snapshot identifier.

    Returns:
        The cluster identifier associated with the snapshot.

    Raises:
        NotFoundError: If the snapshot does not exist.
        UpstreamError: If the Redshift API call fails.
    """
    redshift = get_boto3_client("redshift")

    try:
        response = redshift.describe_cluster_snapshots(
            SnapshotIdentifier=snapshot_id,
        )
    except ClientError as exc:
        error_code = exc.response["Error"]["Code"]
        if error_code == "ClusterSnapshotNotFound":
            raise NotFoundError(f"Snapshot '{snapshot_id}' not found")
        raise UpstreamError(
            f"Redshift DescribeClusterSnapshots failed: {exc.response['Error']['Message']}"
        )

    snapshots = response.get("Snapshots", [])
    if not snapshots:
        raise NotFoundError(f"Snapshot '{snapshot_id}' not found")

    return snapshots[0]["ClusterIdentifier"]


def _query_tables(cluster_id: str, database: str) -> list[dict]:
    """Query tables from a running Redshift cluster using the Data API.

    Args:
        cluster_id: The Redshift cluster identifier.
        database: The database to query.

    Returns:
        List of dicts with schema_name and table_name.

    Raises:
        AppError (409): If the cluster is not running.
        UpstreamError: If the Data API call fails.
    """
    data_client = get_boto3_client("redshift-data")

    try:
        exec_response = data_client.execute_statement(
            ClusterIdentifier=cluster_id,
            Database=database,
            Sql=TABLE_QUERY,
        )
    except ClientError as exc:
        error_code = exc.response["Error"]["Code"]
        error_message = exc.response["Error"]["Message"]
        if "cluster is not available" in error_message.lower() or error_code == "ClusterNotFound":
            raise AppError(
                f"Cluster '{cluster_id}' is not running. The source cluster must be running to browse tables.",
                status_code=409,
                error_code="CONFLICT",
            )
        raise UpstreamError(f"Redshift Data API execute_statement failed: {error_message}")

    statement_id = exec_response["Id"]

    _wait_for_statement(data_client, statement_id)

    return _fetch_results(data_client, statement_id)


def _wait_for_statement(data_client, statement_id: str) -> None:
    """Poll describe_statement() until the query completes.

    Args:
        data_client: The redshift-data boto3 client.
        statement_id: The statement execution ID.

    Raises:
        UpstreamError: If the statement fails or times out.
    """
    for _ in range(MAX_POLL_ATTEMPTS):
        response = data_client.describe_statement(Id=statement_id)
        status = response["Status"]

        if status == "FINISHED":
            return
        if status in ("FAILED", "ABORTED"):
            error = response.get("Error", "Unknown error")
            raise UpstreamError(f"Redshift Data API query failed: {error}")

        time.sleep(POLL_INTERVAL_SECONDS)

    raise UpstreamError("Redshift Data API query timed out waiting for results")


def _fetch_results(data_client, statement_id: str) -> list[dict]:
    """Fetch all result rows from a completed statement.

    Args:
        data_client: The redshift-data boto3 client.
        statement_id: The statement execution ID.

    Returns:
        List of dicts with schema_name and table_name.

    Raises:
        UpstreamError: If the get_statement_result call fails.
    """
    tables = []
    next_token = None

    while True:
        kwargs = {"Id": statement_id}
        if next_token:
            kwargs["NextToken"] = next_token

        try:
            response = data_client.get_statement_result(**kwargs)
        except ClientError as exc:
            raise UpstreamError(
                f"Redshift Data API get_statement_result failed: {exc.response['Error']['Message']}"
            )

        for record in response.get("Records", []):
            # Each record is a list of Field dicts: [{"stringValue": "schema"}, {"stringValue": "table"}]
            schema_name = record[0].get("stringValue", "")
            table_name = record[1].get("stringValue", "")
            tables.append({
                "schema_name": schema_name,
                "table_name": table_name,
            })

        next_token = response.get("NextToken")
        if not next_token:
            break

    return tables
