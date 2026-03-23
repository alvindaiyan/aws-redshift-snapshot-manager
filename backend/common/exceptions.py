"""Custom exception classes mapped to HTTP status codes."""


class AppError(Exception):
    """Base application error with HTTP status code and error code."""

    def __init__(self, message: str, status_code: int, error_code: str):
        super().__init__(message)
        self.message = message
        self.status_code = status_code
        self.error_code = error_code


class ValidationError(AppError):
    """Raised when request parameters are missing or invalid."""

    def __init__(self, message: str):
        super().__init__(message, status_code=400, error_code="VALIDATION_ERROR")


class NotFoundError(AppError):
    """Raised when a requested resource does not exist."""

    def __init__(self, message: str):
        super().__init__(message, status_code=404, error_code="NOT_FOUND")


class UpstreamError(AppError):
    """Raised when an upstream AWS API call fails."""

    def __init__(self, message: str):
        super().__init__(message, status_code=502, error_code="UPSTREAM_ERROR")


class AccessDeniedError(AppError):
    """Raised when cross-account AssumeRole fails."""

    def __init__(self, message: str):
        super().__init__(message, status_code=403, error_code="ACCESS_DENIED")
