"""
Parameter Reports Parser (§1.5).
Custom comment-preserving grammar parser for fitted.toml, fixed.toml, constrained.toml.
Never rescales covariance errors by reduced chi-square.
"""

from __future__ import annotations

import math
import re
from pathlib import Path
from typing import Optional

from .models import (
    ParameterReportModel,
    StructuredWarning,
    UncertaintyValue,
)

# A quoted name may hold brackets: ["KEX_AB, T->25.0C, [P]->1.000E-03M"].
RE_SECTION = re.compile(r"^\s*\[(?P<section>\"[^\"]+\"|'[^']+'|[^\]]+)\]\s*$")
RE_KEY_VALUE = re.compile(
    r"^\s*(?P<key>\"[^\"]+\"|'[^']+'|[^\s=]+)\s*=\s*(?P<value>[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][-+]?\d+)?|nan|inf|-inf)(?:\s*#\s*(?P<comment>.*))?$",
    re.IGNORECASE,
)
# ChemEx 2026.9 puts a remark after an error near a bound: "±<err> (<remark>)" in fitted.toml,
# "±<err> (<remark>); (<expr>)" in constrained.toml. An expression has no semicolon.
RE_STDERR = re.compile(
    r"^[±\+\-]\s*(?P<stderr>[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][-+]?\d+)?)"
    r"(?:\s*\((?P<remark>[^;]*)\)\s*;)?(?:\s*\((?P<text>.*)\))?$"
)
RE_BOUNDARY_REMARK = re.compile(r"^\s*boundary\b", re.IGNORECASE)
RE_EXPR_ONLY = re.compile(r"^\s*\((?P<expr>.*)\)\s*$")
RE_FIXED = re.compile(r"^\s*\(fixed\)\s*$", re.IGNORECASE)
RE_NOT_CALCULATED = re.compile(r"^\s*\(error\s+not\s+calculated\)\s*$", re.IGNORECASE)
# ChemEx 2026.9: "(error unavailable: <why>)" in fitted.toml, or
# "error unavailable: <why>; (<expr>)" in constrained.toml. <why> can hold brackets:
# "boundary limited (active relaxation-PSD boundary)".
RE_UNAVAILABLE = re.compile(
    r"^\s*(?:\(\s*error\s+unavailable\s*:\s*(?P<reason>[^;]*?)\s*\)"
    r"|error\s+unavailable\s*:\s*(?P<reason_bare>[^;]*?)\s*(?:;\s*(?:\((?P<expr>.*)\))?)?)\s*$",
    re.IGNORECASE,
)


def _clean_token(token: str) -> str:
    token = token.strip()
    if (token.startswith('"') and token.endswith('"')) or (token.startswith("'") and token.endswith("'")):
        return token[1:-1]
    return token


def _parse_comment(
    comment_raw: Optional[str],
    status: str,
) -> tuple[Optional[float], bool, Optional[str], Optional[str], bool]:
    """
    Parse trailing comment into (stderr, has_stderr, error_reason, expression, near_boundary).

    Only constrained parameters have an expression; in fitted.toml text in brackets is a remark.
    """
    if not comment_raw:
        return (None, False, None if status != "fitted" else "NO_COMMENT", None, False)

    comment = comment_raw.strip()

    if status == "fixed" or RE_FIXED.match(comment):
        return (None, False, "FIXED", None, False)

    if RE_NOT_CALCULATED.match(comment):
        return (None, False, "NOT_CALCULATED", None, False)

    m_unavail = RE_UNAVAILABLE.match(comment)
    if m_unavail:
        reason = (m_unavail.group("reason") or m_unavail.group("reason_bare") or "").strip()
        code = "WITHHELD" if reason.lower().startswith("withheld") else "UNAVAILABLE"
        expr = m_unavail.group("expr")
        return (None, False, f"{code}: {reason}" if reason else code, expr.strip() if expr else None, False)

    m_err = RE_STDERR.match(comment)
    if m_err:
        try:
            err_val = float(m_err.group("stderr"))
            remark, text = m_err.group("remark"), m_err.group("text")
            if status == "fitted" and remark is None:
                remark, text = text, None
            near_boundary = bool(remark and RE_BOUNDARY_REMARK.match(remark))
            return (err_val, True, None, text.strip() if text else None, near_boundary)
        except (ValueError, TypeError):
            pass

    m_expr = RE_EXPR_ONLY.match(comment)
    if m_expr and status != "fitted":
        expr = m_expr.group("expr")
        return (None, False, "EXPRESSION_ONLY" if status == "constrained" else None, expr.strip() if expr else None, False)

    return (None, False, f"UNRECOGNIZED: {comment}", None, False)


def parse_parameter_file(
    file_path: Path,
    status: str,  # "fitted" | "fixed" | "constrained"
    warnings: list[StructuredWarning],
) -> dict[str, dict[str, UncertaintyValue]]:
    """
    Parse a single comment-annotated parameter TOML file.
    Returns mapping of section -> key -> UncertaintyValue.
    """
    if not file_path.exists() or not file_path.is_file():
        return {}

    try:
        lines = file_path.read_text(encoding="utf-8").splitlines()
    except Exception as exc:
        warnings.append(
            StructuredWarning(
                code="UNREADABLE_PARAMETER_FILE",
                message=f"Failed to read {file_path.name}: {exc}",
                path=str(file_path),
            )
        )
        return {}

    current_section = "GLOBAL"
    result: dict[str, dict[str, UncertaintyValue]] = {}

    for line_idx, raw_line in enumerate(lines, start=1):
        line = raw_line.strip()
        if not line or line.startswith("#"):
            continue

        # Check section header
        m_sec = RE_SECTION.match(line)
        if m_sec:
            current_section = _clean_token(m_sec.group("section"))
            if current_section not in result:
                result[current_section] = {}
            continue

        # Check key-value line
        m_kv = RE_KEY_VALUE.match(line)
        if not m_kv:
            warnings.append(
                StructuredWarning(
                    code="MALFORMED_PARAMETER_LINE",
                    message=f"Line {line_idx} does not match parameter grammar: {raw_line!r}",
                    path=str(file_path),
                    details={"line_number": line_idx, "content": raw_line},
                )
            )
            continue

        raw_key = m_kv.group("key")
        key = _clean_token(raw_key)
        val_str = m_kv.group("value")
        comment_str = m_kv.group("comment")

        try:
            val = float(val_str)
        except ValueError:
            val = None

        stderr, has_stderr, error_reason, expr, near_boundary = _parse_comment(comment_str, status)

        name = f"[{current_section}]/{key}" if current_section != "GLOBAL" else key
        is_fixed = (status == "fixed" or error_reason == "FIXED")
        is_constrained = (status == "constrained" or bool(expr))

        if current_section not in result:
            result[current_section] = {}

        result[current_section][key] = UncertaintyValue(
            name=name,
            section=current_section,
            key=key,
            value=val,
            stderr=stderr,
            has_stderr=has_stderr,
            error_reason=error_reason,
            expression=expr,
            is_fixed=is_fixed,
            is_constrained=is_constrained,
            near_boundary=near_boundary,
        )

        # Handle B9 alias: KD_APP <-> KD_EFF
        alias_key = None
        if key.upper() == "KD_APP":
            alias_key = "KD_EFF"
        elif key.upper() == "KD_EFF":
            alias_key = "KD_APP"
        if alias_key:
            alias_name = f"[{current_section}]/{alias_key}" if current_section != "GLOBAL" else alias_key
            result[current_section][alias_key] = UncertaintyValue(
                name=alias_name,
                section=current_section,
                key=alias_key,
                value=val,
                stderr=stderr,
                has_stderr=has_stderr,
                error_reason=error_reason,
                expression=expr,
                is_fixed=is_fixed,
                is_constrained=is_constrained,
                near_boundary=near_boundary,
            )

    return result


def parse_parameters_directory(
    parameters_dir: Path,
    warnings: list[StructuredWarning],
) -> ParameterReportModel:
    """
    Parse Parameters/ directory containing fitted.toml, fixed.toml, constrained.toml.
    """
    fitted = parse_parameter_file(parameters_dir / "fitted.toml", "fitted", warnings)
    fixed = parse_parameter_file(parameters_dir / "fixed.toml", "fixed", warnings)
    constrained = parse_parameter_file(parameters_dir / "constrained.toml", "constrained", warnings)

    return ParameterReportModel(
        fitted=fitted,
        fixed=fixed,
        constrained=constrained,
    )
