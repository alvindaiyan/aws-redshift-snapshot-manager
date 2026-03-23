"""Cross-account STS AssumeRole helper for boto3 client creation."""

import boto3
from common.exceptions import AccessDeniedError

CROSS_ACCOUNT_ROLE_NAME = "RedshiftBackupManagerCrossAccountRole"


def get_boto3_client(service_name: str, account_id: str | None = None):
    """Return a boto3 client, optionally assuming a cross-account role.

    Args:
        service_name: AWS service name (e.g. "redshift", "redshift-data").
        account_id: Target AWS account ID. If provided, assumes the
            Cross_Account_Role in that account via STS.

    Returns:
        A boto3 client for the requested service.

    Raises:
        AccessDeniedError: If the STS AssumeRole call fails.
    """
    if account_id is None:
        return boto3.client(service_name)

    role_arn = f"arn:aws:iam::{account_id}:role/{CROSS_ACCOUNT_ROLE_NAME}"

    try:
        sts = boto3.client("sts")
        response = sts.assume_role(
            RoleArn=role_arn,
            RoleSessionName="RedshiftBackupManagerSession",
        )
        credentials = response["Credentials"]
        return boto3.client(
            service_name,
            aws_access_key_id=credentials["AccessKeyId"],
            aws_secret_access_key=credentials["SecretAccessKey"],
            aws_session_token=credentials["SessionToken"],
        )
    except Exception as e:
        raise AccessDeniedError(
            f"Failed to assume role {role_arn} for account {account_id}: {str(e)}"
        )
