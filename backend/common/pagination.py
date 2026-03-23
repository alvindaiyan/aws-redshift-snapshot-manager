"""Pagination parameter parsing and response formatting."""

from common.exceptions import ValidationError

DEFAULT_PAGE_SIZE = 50
MAX_PAGE_SIZE = 100


def parse_pagination_params(event: dict, default_page_size: int = DEFAULT_PAGE_SIZE) -> tuple[int, str | None]:
    """Extract page_size and next_token from API Gateway query string parameters.

    Args:
        event: API Gateway Lambda proxy event.
        default_page_size: Default page size if not specified.

    Returns:
        Tuple of (page_size, next_token).

    Raises:
        ValidationError: If page_size is not a positive integer or exceeds MAX_PAGE_SIZE.
    """
    params = event.get("queryStringParameters") or {}

    next_token = params.get("next_token")

    page_size_str = params.get("page_size")
    if page_size_str is None:
        return default_page_size, next_token

    try:
        page_size = int(page_size_str)
    except (ValueError, TypeError):
        raise ValidationError(f"page_size must be a positive integer, got: {page_size_str}")

    if page_size < 1:
        raise ValidationError("page_size must be at least 1")
    if page_size > MAX_PAGE_SIZE:
        raise ValidationError(f"page_size must not exceed {MAX_PAGE_SIZE}")

    return page_size, next_token


def build_paginated_response(items: list, page_size: int, next_token_value: str | None = None) -> dict:
    """Build a paginated response body.

    Args:
        items: List of result items (already trimmed to page_size).
        page_size: Requested page size.
        next_token_value: Token for the next page, or None if no more pages.

    Returns:
        Dict with "items" and "next_token" keys.
    """
    return {
        "items": items[:page_size],
        "next_token": next_token_value,
    }
