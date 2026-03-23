"""Standard JSON response builders for API Gateway Lambda proxy integration."""

import json


def success_response(body: dict, status_code: int = 200) -> dict:
    """Build a standard success response.

    Args:
        body: Response payload (typically {"items": [...], "next_token": ...}).
        status_code: HTTP status code (default 200).

    Returns:
        API Gateway proxy response dict.
    """
    return {
        "statusCode": status_code,
        "headers": {
            "Content-Type": "application/json",
            "Access-Control-Allow-Origin": "*",
        },
        "body": json.dumps(body),
    }


def error_response(error_code: str, error_message: str, status_code: int) -> dict:
    """Build a standard error response.

    Args:
        error_code: Machine-readable error code (e.g. VALIDATION_ERROR).
        error_message: Human-readable error description.
        status_code: HTTP status code.

    Returns:
        API Gateway proxy response dict.
    """
    return {
        "statusCode": status_code,
        "headers": {
            "Content-Type": "application/json",
            "Access-Control-Allow-Origin": "*",
        },
        "body": json.dumps({
            "error_code": error_code,
            "error_message": error_message,
        }),
    }
