"""Restore Lambda handler – POST/GET /restore-jobs.

Manages Redshift table restore operations: creating restore jobs,
listing jobs, and querying individual job status with live sync
from the Redshift DescribeTableRestoreStatus API.
"""

import json
import logging
import os
import uuid
from datetime import datetime, timezone

from botocore.exceptions import ClientError

from common.cross_account import get_boto3_client
from common.exceptions import AppError, NotFoundError, UpstreamError
from common.pagination import parse_pagination_params, build_paginated_response
from common.response import success_response, error_response
from common.validation import validate_required_fields

logger = logging.getLogger(__name__)
logger.setLevel(logging.INFO)

RESTORE_JOBS_TABLE = os.environ.get("RESTORE_JOBS_TABLE", "RestoreJobs")

REQUIRED_RESTORE_FIELDS = [
    "snapshot_id",
    "source_database",
    "source_schema",
    "source_table",
    "target_cluster_id",
    "target_database",
    "target_schema",
    "target_table",
]

# Map Redshift API status values to our internal status values
REDSHIFT_STATUS_MAP = {
    "PENDING": "PENDING",
    "IN_PROGRESS": "IN_PROGRESS",
    "SUCCEEDED": "SUCCEEDED",
    "FAILED": "FAILED",
    "CANCELED": "CANCELED",
}


def handler(event, context):
    """Lambda entry point for /restore-jobs endpoints."""
    try:
        http_method = event.get("httpMethod", "")
        path_params = event.get("pathParameters") or {}
        job_id = path_params.get("jobId")

        if http_method == "POST" and not job_id:
            return _create_restore_job(event)
        elif http_method == "GET" and job_id:
            return _get_restore_job(job_id)
        elif http_method == "GET" and not job_id:
            return _list_restore_jobs(event)
        else:
            return error_response("VALIDATION_ERROR", f"Unsupported method: {http_method}", 400)

    except AppError as exc:
        return error_response(exc.error_code, exc.message, exc.status_code)
    except Exception:
        logger.exception("Unexpected error in restore handler")
        return error_response("INTERNAL_ERROR", "An unexpected error occurred", 500)


def _extract_requested_by(event: dict) -> str:
    """Extract the user identifier from JWT claims in the API Gateway event.

    The Cognito authorizer places claims in
    event['requestContext']['authorizer']['claims'].

    Args:
        event: API Gateway Lambda proxy event.

    Returns:
        The 'sub' claim value, or 'unknown' if not available.
    """
    try:
        claims = event["requestContext"]["authorizer"]["claims"]
        return claims.get("sub", "unknown")
    except (KeyError, TypeError):
        return "unknown"


def _create_restore_job(event: dict) -> dict:
    """Handle POST /restore-jobs – create a new table restore job.

    Validates the request body, calls the Redshift restore API,
    persists a job record to DynamoDB, and returns the job ID.
    """
    body = json.loads(event.get("body") or "{}")
    validate_required_fields(body, REQUIRED_RESTORE_FIELDS)

    account_id = body.get("account_id")
    requested_by = _extract_requested_by(event)

    snapshot_id = body["snapshot_id"]
    source_database = body["source_database"]
    source_schema = body["source_schema"]
    source_table = body["source_table"]
    target_cluster_id = body["target_cluster_id"]
    target_database = body["target_database"]
    target_schema = body["target_schema"]
    target_table = body["target_table"]

    redshift = get_boto3_client("redshift", account_id=account_id)

    try:
        restore_response = redshift.restore_table_from_cluster_snapshot(
            ClusterIdentifier=target_cluster_id,
            SnapshotIdentifier=snapshot_id,
            SourceDatabaseName=source_database,
            SourceSchemaName=source_schema,
            SourceTableName=source_table,
            TargetDatabaseName=target_database,
            TargetSchemaName=target_schema,
            NewTableName=target_table,
        )
    except ClientError as exc:
        raise UpstreamError(
            f"Redshift RestoreTableFromClusterSnapshot failed: {exc.response['Error']['Message']}"
        )

    request_id = restore_response.get("TableRestoreStatus", {}).get(
        "TableRestoreRequestId", ""
    )

    now = datetime.now(timezone.utc).isoformat()
    job_id = str(uuid.uuid4())

    job_record = {
        "job_id": {"S": job_id},
        "created_at": {"S": now},
        "snapshot_id": {"S": snapshot_id},
        "source_database": {"S": source_database},
        "source_schema": {"S": source_schema},
        "source_table": {"S": source_table},
        "target_cluster_id": {"S": target_cluster_id},
        "target_database": {"S": target_database},
        "target_schema": {"S": target_schema},
        "target_table": {"S": target_table},
        "status": {"S": "PENDING"},
        "error_message": {"NULL": True},
        "updated_at": {"S": now},
        "request_id": {"S": request_id},
        "requested_by": {"S": requested_by},
    }

    dynamodb = get_boto3_client("dynamodb")
    try:
        dynamodb.put_item(TableName=RESTORE_JOBS_TABLE, Item=job_record)
    except ClientError as exc:
        logger.error("DynamoDB put_item failed: %s", exc)
        raise UpstreamError(f"Failed to persist restore job: {exc.response['Error']['Message']}")

    return success_response(
        {"job_id": job_id, "status": "PENDING"},
        status_code=201,
    )


def _list_restore_jobs(event: dict) -> dict:
    """Handle GET /restore-jobs – list all restore jobs sorted by created_at descending."""
    page_size, next_token = parse_pagination_params(event, default_page_size=20)

    dynamodb = get_boto3_client("dynamodb")

    # Scan the table and sort client-side since DynamoDB Scan doesn't support
    # sorted results across partitions. For production scale, a GSI with a
    # fixed partition key and created_at sort key would be preferred.
    scan_kwargs = {
        "TableName": RESTORE_JOBS_TABLE,
        "Limit": page_size,
    }
    if next_token:
        # next_token is a JSON-encoded ExclusiveStartKey
        try:
            scan_kwargs["ExclusiveStartKey"] = json.loads(next_token)
        except (json.JSONDecodeError, TypeError):
            pass

    try:
        response = dynamodb.scan(**scan_kwargs)
    except ClientError as exc:
        raise UpstreamError(f"DynamoDB scan failed: {exc.response['Error']['Message']}")

    items = [_dynamo_to_job(item) for item in response.get("Items", [])]
    # Sort by created_at descending
    items.sort(key=lambda x: x.get("created_at", ""), reverse=True)

    result_next_token = None
    last_key = response.get("LastEvaluatedKey")
    if last_key:
        result_next_token = json.dumps(last_key)

    body = build_paginated_response(items, page_size, result_next_token)
    return success_response(body)


def _get_restore_job(job_id: str) -> dict:
    """Handle GET /restore-jobs/{jobId} – get job details with live status sync."""
    dynamodb = get_boto3_client("dynamodb")

    try:
        response = dynamodb.query(
            TableName=RESTORE_JOBS_TABLE,
            KeyConditionExpression="job_id = :jid",
            ExpressionAttributeValues={":jid": {"S": job_id}},
            Limit=1,
        )
    except ClientError as exc:
        raise UpstreamError(f"DynamoDB query failed: {exc.response['Error']['Message']}")

    db_items = response.get("Items", [])
    if not db_items:
        raise NotFoundError(f"Restore job '{job_id}' not found")

    item = db_items[0]
    job = _dynamo_to_job(item)

    # Sync status from Redshift if we have a request_id and job isn't terminal
    request_id = job.get("request_id", "")
    if request_id and job["status"] not in ("SUCCEEDED", "FAILED", "CANCELED"):
        _sync_job_status(dynamodb, item, job)

    return success_response(job)


def _sync_job_status(dynamodb, dynamo_item: dict, job: dict) -> None:
    """Sync the restore job status from the Redshift API and update DynamoDB if changed.

    Args:
        dynamodb: The DynamoDB boto3 client.
        dynamo_item: The raw DynamoDB item (for key extraction).
        job: The parsed job dict (mutated in place with updated status).
    """
    target_cluster_id = job.get("target_cluster_id", "")
    request_id = job.get("request_id", "")

    if not target_cluster_id or not request_id:
        return

    redshift = get_boto3_client("redshift")

    try:
        response = redshift.describe_table_restore_status(
            ClusterIdentifier=target_cluster_id,
            TableRestoreRequestId=request_id,
        )
    except ClientError as exc:
        logger.warning("Failed to sync restore status: %s", exc)
        return

    statuses = response.get("TableRestoreStatusDetails", [])
    if not statuses:
        return

    redshift_status = statuses[0].get("Status", "")
    mapped_status = REDSHIFT_STATUS_MAP.get(redshift_status.upper(), job["status"])
    error_message = statuses[0].get("Message", "")

    if mapped_status == job["status"]:
        return

    now = datetime.now(timezone.utc).isoformat()
    job["status"] = mapped_status
    job["updated_at"] = now
    if error_message:
        job["error_message"] = error_message

    # Update DynamoDB record
    update_expr = "SET #s = :status, updated_at = :updated_at"
    expr_values = {
        ":status": {"S": mapped_status},
        ":updated_at": {"S": now},
    }
    expr_names = {"#s": "status"}

    if error_message:
        update_expr += ", error_message = :err"
        expr_values[":err"] = {"S": error_message}

    try:
        dynamodb.update_item(
            TableName=RESTORE_JOBS_TABLE,
            Key={
                "job_id": dynamo_item["job_id"],
                "created_at": dynamo_item["created_at"],
            },
            UpdateExpression=update_expr,
            ExpressionAttributeNames=expr_names,
            ExpressionAttributeValues=expr_values,
        )
    except ClientError as exc:
        logger.warning("Failed to update job status in DynamoDB: %s", exc)


def _dynamo_to_job(item: dict) -> dict:
    """Convert a raw DynamoDB item to the restore job response format.

    Args:
        item: DynamoDB item with typed attribute values.

    Returns:
        Dict matching the Restore Job Response format.
    """
    return {
        "job_id": item.get("job_id", {}).get("S", ""),
        "snapshot_id": item.get("snapshot_id", {}).get("S", ""),
        "source_database": item.get("source_database", {}).get("S", ""),
        "source_schema": item.get("source_schema", {}).get("S", ""),
        "source_table": item.get("source_table", {}).get("S", ""),
        "target_cluster_id": item.get("target_cluster_id", {}).get("S", ""),
        "target_database": item.get("target_database", {}).get("S", ""),
        "target_schema": item.get("target_schema", {}).get("S", ""),
        "target_table": item.get("target_table", {}).get("S", ""),
        "status": item.get("status", {}).get("S", ""),
        "error_message": item.get("error_message", {}).get("S") if "S" in item.get("error_message", {}) else None,
        "created_at": item.get("created_at", {}).get("S", ""),
        "updated_at": item.get("updated_at", {}).get("S", ""),
        "request_id": item.get("request_id", {}).get("S", ""),
        "requested_by": item.get("requested_by", {}).get("S", ""),
    }
