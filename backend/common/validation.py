"""Request parameter validation helpers."""

from common.exceptions import ValidationError


def validate_required_fields(data: dict, required_fields: list[str]) -> None:
    """Validate that all required fields are present and non-empty.

    Args:
        data: Request body or parameters dict.
        required_fields: List of field names that must be present and non-empty.

    Raises:
        ValidationError: If any required fields are missing or empty.
    """
    missing = []
    empty = []

    for field in required_fields:
        if field not in data:
            missing.append(field)
        elif not isinstance(data[field], str) or not data[field].strip():
            empty.append(field)

    errors = []
    if missing:
        errors.append(f"Missing required fields: {', '.join(missing)}")
    if empty:
        errors.append(f"Empty required fields: {', '.join(empty)}")

    if errors:
        raise ValidationError("; ".join(errors))
