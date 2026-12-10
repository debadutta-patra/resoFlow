"""CSV exporter: the residue mapping exactly as the table shows it."""

from __future__ import annotations

import csv
import io
from typing import Dict

from .base import ScriptExporter
from .model import ResolvedExport

#: Column order is part of the contract (the old CSV is a prefix of this one).
COLUMNS = [
    "nmr_key",
    "nmr_res_num",
    "nmr_symbol",
    "chain",
    "struct_res_num",
    "struct_ins_code",
    "struct_res_name",
    "nmr_res_name",
    "value",
    "error",
    "has_data",
    "scope",
    "probe",
    "analysis_name",
    "analysis_uuid",
    "step",
    "metric_key",
    "metric_label",
    "metric_unit",
    "status",
    "auth_res_num",
    "label_res_num",
]


class CsvExporter(ScriptExporter):
    key = "csv"
    label = "CSV"

    def build(self, resolved: ResolvedExport) -> Dict[str, bytes]:
        output = io.StringIO()
        # Explicit LF: the default CRLF differs between platforms and would
        # make the golden files (and any diff of them) noisy.
        writer = csv.writer(output, lineterminator="\n")
        writer.writerow(COLUMNS)

        for residue in resolved.residues:
            writer.writerow([
                residue.nmr_key,
                residue.nmr_res_num,
                residue.nmr_symbol or "",
                residue.chain,
                residue.struct_res_num,
                residue.ins_code or "",
                residue.res_name,
                residue.nmr_res_name or "",
                "" if residue.value is None else residue.value,
                "" if residue.error is None else residue.error,
                residue.has_data,
                residue.scope,
                residue.probe,
                resolved.analysis_name,
                resolved.analysis_uuid,
                resolved.step,
                resolved.metric_key,
                resolved.metric_label,
                resolved.metric_unit,
                residue.status,
                "" if residue.auth_res_num is None else residue.auth_res_num,
                "" if residue.label_res_num is None else residue.label_res_num,
            ])

        return {f"{resolved.metric_key}.csv": output.getvalue().encode("utf-8")}
