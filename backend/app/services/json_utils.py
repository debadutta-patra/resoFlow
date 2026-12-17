"""Helpers for producing JSON-compatible result payloads."""

import math
from typing import Any


def sanitize_floats_for_json(obj: Any) -> Any:
    """Recursively replace inf and nan float values with None for JSON compliance."""
    if isinstance(obj, float):
        if math.isinf(obj) or math.isnan(obj):
            return None
        return obj
    elif isinstance(obj, dict):
        return {k: sanitize_floats_for_json(v) for k, v in obj.items()}
    elif isinstance(obj, list):
        return [sanitize_floats_for_json(item) for item in obj]
    return obj
