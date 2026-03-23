"""Snapshot Lambda handler – GET /snapshots.

Retrieves Redshift snapshots with optional filtering by cluster, type, tags,
and cross-account access via STS AssumeRole.
"""

import logging
from botocore.exceptions import ClientError

from common.cross_account import get_boto3_client
from common.exceptions import AppError, UpstreamError
from common.pagination import parse_pagination_params, build_paginated_response
from common.response import success_response, error_response

logger = logging.getLogger(__name__)
logger.setLevel(logging.INFO)


def handler(event, context):
    """Lambda entry point for GET /snapshots."""
    try:
        params = event.get("queryStringParameters") or {}

        cluster_id = params.get("cluster_id")
        snapshot_type = params.get("snapshot_type")
        tag_key = params.get("tag_key")
        tag_value = params.get("tag_value")
        account_id = params.get("account_id")

        page_size, next_token = parse_pagination_params(event)

        redshift = get_boto3_client("redshift", account_id=account_id)

        api_kwargs = _build_describe_kwargs(
            cluster_id, snapshot_type, tag_key, tag_value, page_size, next_token
        )

        try:
            response = redshift.describe_cluster_snapshots(**api_kwargs)
        except ClientError as exc:
            raise UpstreamError(
                f"Redshift DescribeClusterSnapshots failed: {exc.response['Error']['Message']}"
            )

        snapshots = [_map_snapshot(s) for s in response.get("Snapshots", [])]

        result_next_token = response.get("Marker")

        body = build_paginated_response(snapshots, page_size, result_next_token)
        return success_response(body)

    except AppError as exc:
        return error_response(exc.error_code, exc.message, exc.status_code)
    except Exception:
        logger.exception("Unexpected error in snapshot handler")
        return error_response("INTERNAL_ERROR", "An unexpected error occurred", 500)


def _build_describe_kwargs(
    cluster_id, snapshot_type, tag_key, tag_value, page_size, next_token
):
    """Build kwargs dict for describe_cluster_snapshots()."""
    kwargs = {"MaxRecords": page_size}

    if cluster_id:
        kwargs["ClusterIdentifier"] = cluster_id
    if snapshot_type:
        kwargs["SnapshotType"] = snapshot_type
    if tag_key or tag_value:
        tag_keys = [tag_key] if tag_key else []
        tag_values = [tag_value] if tag_value else []
        kwargs["TagKeys"] = tag_keys
        kwargs["TagValues"] = tag_values
    if next_token:
        kwargs["Marker"] = next_token

    return kwargs


def _map_snapshot(snapshot):
    """Map a Redshift API snapshot dict to the standard response format."""
    tags = {
        tag["Key"]: tag["Value"]
        for tag in snapshot.get("Tags", [])
    }

    creation_time = snapshot.get("SnapshotCreateTime")
    if creation_time is not None:
        creation_time = creation_time.isoformat()

    return {
        "snapshot_id": snapshot.get("SnapshotIdentifier", ""),
        "cluster_id": snapshot.get("ClusterIdentifier", ""),
        "creation_time": creation_time,
        "status": snapshot.get("Status", ""),
        "snapshot_type": snapshot.get("SnapshotType", ""),
        "owner_account": snapshot.get("OwnerAccount", ""),
        "size_in_mb": snapshot.get("TotalBackupSizeInMegaBytes", 0),
        "tags": tags,
    }
