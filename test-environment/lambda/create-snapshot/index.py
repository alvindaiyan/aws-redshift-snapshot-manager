"""
Lambda function for creating a manual Redshift snapshot after data seeding.
Used as a CDK cr.Provider onEvent handler — return a dict, don't use cfnresponse.
"""
import json
import time
import boto3

redshift = boto3.client('redshift')

SNAPSHOT_ID = 'test-snapshot-001'
POLL_INTERVAL = 10
POLL_TIMEOUT = 600  # 10 minutes


def wait_for_snapshot(snapshot_id, timeout=POLL_TIMEOUT):
    """Poll describe_cluster_snapshots until the snapshot is available or times out."""
    elapsed = 0
    while elapsed < timeout:
        resp = redshift.describe_cluster_snapshots(
            SnapshotIdentifier=snapshot_id,
        )
        snapshots = resp.get('Snapshots', [])
        if snapshots:
            status = snapshots[0].get('Status', '')
            print(f"  Snapshot '{snapshot_id}' status: {status} (elapsed {elapsed}s)")
            if status == 'available':
                return
            if status == 'failed':
                raise RuntimeError(f"Snapshot '{snapshot_id}' failed")
        time.sleep(POLL_INTERVAL)
        elapsed += POLL_INTERVAL
    raise RuntimeError(f"Snapshot '{snapshot_id}' timed out after {timeout}s")


def handler(event, context):
    """CDK cr.Provider onEvent handler for creating a manual Redshift snapshot.

    Returns a dict — the Provider framework handles CloudFormation responses.
    Raise an exception to signal failure.
    """
    print(f"Event: {json.dumps(event)}")
    request_type = event.get('RequestType', '')
    cluster_id = event['ResourceProperties']['ClusterIdentifier']

    if request_type == 'Create':
        print(f"Creating snapshot '{SNAPSHOT_ID}' for cluster '{cluster_id}'")
        redshift.create_cluster_snapshot(
            SnapshotIdentifier=SNAPSHOT_ID,
            ClusterIdentifier=cluster_id,
            Tags=[
                {'Key': 'Environment', 'Value': 'test'},
                {'Key': 'Project', 'Value': 'redshift-backup-manager'},
            ],
        )
        print(f"Waiting for snapshot '{SNAPSHOT_ID}' to become available...")
        wait_for_snapshot(SNAPSHOT_ID)
        print(f"Snapshot '{SNAPSHOT_ID}' is available.")
        return {'SnapshotIdentifier': SNAPSHOT_ID}

    elif request_type == 'Delete':
        try:
            print(f"Deleting snapshot '{SNAPSHOT_ID}'")
            redshift.delete_cluster_snapshot(
                SnapshotIdentifier=SNAPSHOT_ID,
            )
            print(f"Snapshot '{SNAPSHOT_ID}' deleted.")
        except redshift.exceptions.ClusterSnapshotNotFoundException:
            print(f"Snapshot '{SNAPSHOT_ID}' not found, nothing to delete.")
        except Exception as e:
            print(f"Error deleting snapshot (non-fatal): {e}")
        return {'Message': 'Snapshot cleanup completed'}

    else:
        print(f"RequestType is '{request_type}', no action needed.")
        return {'Message': f'No action needed for {request_type}'}
