#!/usr/bin/env python3
"""
Hexatom Database Parser for Legacy Microsoft Access (.mdb / .accdb) and SQLite (.sqlite / .db) files.

Reads legacy clinical and archival databases strictly in read-only mode, inspects table schemas,
maps column headers to the Hexatom Unicode normalization pipeline contract, and streams rows
in bounded chunks for consistent large-scale (100,000+ row) batch processing.
"""

from __future__ import annotations

import argparse
import csv
import io
import json
import os
import re
import shutil
import sqlite3
import subprocess
import sys
import urllib.parse
from dataclasses import asdict, dataclass, field
from pathlib import Path
from typing import Any, Dict, Iterable, Iterator, List, Literal, Mapping, Optional, Sequence, Tuple

PipelineTargetField = Literal[
    "record_id",
    "clinical_notes",
    "legacy_text",
    "dosage_marker",
    "patient_ref",
    "metadata_passthrough",
    "exclude",
]

DatabaseFormat = Literal["sqlite", "mdb"]

# Mirrors Hexatom TypeScript heuristics in src/utils/batchAnalytics.ts
_RECORD_ID_PAT = re.compile(
    r"^(id|row_?id|record_?id|visit_?id|rx_?id|sr_?no|s_?no|serial|pk|uid|key)$|(_id|_no|_key)$",
    re.IGNORECASE,
)
_PATIENT_REF_PAT = re.compile(
    r"(patient|uhid|mrn|opd|ipd|reg_?no|case_?no|chart_?no|file_?no)",
    re.IGNORECASE,
)
_DOSAGE_COL_PAT = re.compile(
    r"(dosage|dose|timing|freq|schedule|od_bd|regimen|matra)",
    re.IGNORECASE,
)
_CLINICAL_NOTE_PAT = re.compile(
    r"(hindi|devlys|kruti|note|notes|instruction|advice|remark|comment|rx|prescription|"
    r"diagnosis|complaint|symptom|history|direction|sig|text|body|desc|narrative|content)",
    re.IGNORECASE,
)
_METADATA_PAT = re.compile(
    r"(date|time|created|updated|age|sex|gender|phone|mobile|email|code|drug|medicine|"
    r"med_?name|brand|qty|quantity|days|amount|fee|price|status|doctor|dept|ward|clinic)",
    re.IGNORECASE,
)
_SYSTEM_TABLE_PAT = re.compile(r"^(msys|usys|sqlite_|_sys|sys_)", re.IGNORECASE)
_DOSAGE_SYMBOL_VAL_PAT = re.compile(r"^[0-9\-\s/+xX*•●○]+$")
_DEVLYS_SAMPLE_PAT = re.compile(
    r"(\[k|lqcg|fnu|jkr|esa|ckj|xk|isV|fn\[kk|ikuh|lsou|dks|gS|dk|dh|ds\s|;k|ij\s|\{k|Hkh)"
)
_DEVANAGARI_UNICODE_PAT = re.compile(r"[\u0900-\u097F]")
_MYANMAR_ZAWGYI_PAT = re.compile(r"[\u103B\u107E-\u1084\u1060-\u107D]")


class DatabaseParserError(RuntimeError):
    """Raised when a .mdb or .sqlite file cannot be safely opened or parsed."""


@dataclass
class ColumnMapping:
    sourceColumn: str
    targetField: PipelineTargetField
    fontOverride: Optional[str] = None
    detectedSampleClass: str = "english-metadata"
    confidence: float = 0.8

    def to_hexatome_dict(self) -> Dict[str, Any]:
        payload: Dict[str, Any] = {
            "sourceColumn": self.sourceColumn,
            "targetField": self.targetField,
        }
        if self.fontOverride:
            payload["fontOverride"] = self.fontOverride
        return payload


@dataclass
class TableSchemaReport:
    table_name: str
    row_count: int
    columns: List[str]
    sample_rows: List[Dict[str, Any]]
    mappings: List[ColumnMapping]
    legacy_detected_columns: List[str]
    duplicate_headers: List[str]
    blank_headers: int
    convertible_count: int
    priority_score: float


@dataclass
class DatabaseInspectionReport:
    source_path: str
    filename: str
    format: DatabaseFormat
    signature_label: str
    byte_size: int
    recommended_table: str
    total_tables: int
    total_rows: int
    tables: List[TableSchemaReport]
    warnings: List[str] = field(default_factory=list)

    def to_dict(self) -> Dict[str, Any]:
        return {
            "sourcePath": self.source_path,
            "filename": self.filename,
            "format": self.format,
            "signatureLabel": self.signature_label,
            "byteSize": self.byte_size,
            "recommendedTable": self.recommended_table,
            "totalTables": self.total_tables,
            "totalRows": self.total_rows,
            "warnings": self.warnings,
            "tables": [
                {
                    "tableName": t.table_name,
                    "rowCount": t.row_count,
                    "columns": t.columns,
                    "sampleRows": t.sample_rows,
                    "legacyDetectedColumns": t.legacy_detected_columns,
                    "duplicateHeaders": t.duplicate_headers,
                    "blankHeaders": t.blank_headers,
                    "convertibleCount": t.convertible_count,
                    "priorityScore": round(t.priority_score, 2),
                    "columnMappings": [m.to_hexatome_dict() for m in t.mappings],
                }
                for t in self.tables
            ],
        }


@dataclass
class NormalizedBatchRecord:
    source_file: str
    source_format: DatabaseFormat
    table_name: str
    row_index: int
    record_id: str
    patient_ref: Optional[str]
    fields_to_convert: Dict[str, Dict[str, Any]]
    metadata: Dict[str, Any]

    def to_dict(self) -> Dict[str, Any]:
        return asdict(self)


def detect_database_format(path: str | os.PathLike[str]) -> Tuple[DatabaseFormat, str]:
    """
    O(1) memory binary header detection for SQLite 3 (.sqlite/.db) and Microsoft Access (.mdb/.accdb).
    Never loads the full database into memory.
    """
    file_path = Path(path)
    if not file_path.exists() or not file_path.is_file():
        raise DatabaseParserError(f"Database file not found: {file_path}")
    size = file_path.stat().st_size
    if size == 0:
        raise DatabaseParserError(f"Database file is empty (0 bytes): {file_path.name}")

    with file_path.open("rb") as fh:
        header = fh.read(32)

    if header.startswith(b"SQLite format 3\x00"):
        return "sqlite", "SQLite 3 verified"
    if b"Standard Jet DB" in header:
        return "mdb", "Access Jet DB verified"
    if b"Standard ACE DB" in header:
        return "mdb", "Access ACE DB verified"

    ext = file_path.suffix.lower().lstrip(".")
    if ext in ("sqlite", "sqlite3", "db"):
        raise DatabaseParserError(
            f"File '{file_path.name}' has .{ext} extension but lacks a valid SQLite 3 magic header."
        )
    if ext in ("mdb", "accdb"):
        raise DatabaseParserError(
            f"File '{file_path.name}' has .{ext} extension but lacks a valid Microsoft Access Jet/ACE header."
        )
    raise DatabaseParserError(
        f"Unsupported database container '{file_path.name}'. Expected .mdb, .accdb, .sqlite, or .db."
    )


def _classify_column_samples(
    col_name: str, sample_rows: Sequence[Mapping[str, Any]]
) -> Tuple[str, Optional[str]]:
    values = [
        str(row.get(col_name, "")).strip()
        for row in sample_rows
        if row.get(col_name) is not None and str(row.get(col_name, "")).strip() != ""
    ]
    if not values:
        return "empty", None

    devlys_hits = 0
    unicode_dev_hits = 0
    zawgyi_hits = 0
    rtf_hits = 0
    dosage_hits = 0

    for val in values[:25]:
        if val.startswith("{\\rtf"):
            rtf_hits += 1
        if _DEVANAGARI_UNICODE_PAT.search(val):
            unicode_dev_hits += 1
        if _MYANMAR_ZAWGYI_PAT.search(val):
            zawgyi_hits += 1
        if _DEVLYS_SAMPLE_PAT.search(val) and not _DEVANAGARI_UNICODE_PAT.search(val):
            devlys_hits += 1
        if "--" in val and _DOSAGE_SYMBOL_VAL_PAT.match(val):
            dosage_hits += 1

    if rtf_hits > 0:
        return "legacy-text", "auto"
    if devlys_hits > 0:
        return "legacy-text", "devlys-020"
    if zawgyi_hits > 0:
        return "legacy-text", "zawgyi-myanmar"
    if dosage_hits > 0:
        return "dosage-symbol", None
    if unicode_dev_hits > 0:
        return "unicode-devanagari", None
    return "english-metadata", None


def map_columns_to_hexatome(
    columns: Sequence[str],
    sample_rows: Sequence[Mapping[str, Any]] = (),
    explicit_overrides: Optional[Mapping[str, PipelineTargetField | Mapping[str, Any]]] = None,
) -> Tuple[List[ColumnMapping], List[str], List[str], int]:
    """
    Scans table column names and sample values, flags duplicate/blank headers, and maps each
    column to the standard Hexatom normalization pipeline target field.
    """
    seen_lower: set[str] = set()
    duplicate_headers: List[str] = []
    blank_headers = 0
    legacy_columns: List[str] = []
    mappings: List[ColumnMapping] = []
    id_assigned = False

    overrides = explicit_overrides or {}

    for raw_col in columns:
        normalized = str(raw_col).strip()
        if not normalized:
            blank_headers += 1
            continue
        low = normalized.lower()
        if low in seen_lower:
            if normalized not in duplicate_headers:
                duplicate_headers.append(normalized)
        seen_lower.add(low)

        sample_class, inferred_font = _classify_column_samples(raw_col, sample_rows)
        if sample_class in ("legacy-text", "dosage-symbol"):
            legacy_columns.append(raw_col)

        # Explicit user override takes highest priority
        override_entry = overrides.get(raw_col) or overrides.get(normalized)
        if override_entry is not None:
            if isinstance(override_entry, str):
                target: PipelineTargetField = override_entry  # type: ignore[assignment]
                font_override = inferred_font if target in ("clinical_notes", "legacy_text") else None
            else:
                target = override_entry.get("targetField", "metadata_passthrough")  # type: ignore[assignment]
                font_override = override_entry.get("fontOverride")
            if target == "record_id":
                id_assigned = True
            mappings.append(
                ColumnMapping(
                    sourceColumn=raw_col,
                    targetField=target,
                    fontOverride=font_override,
                    detectedSampleClass=sample_class,
                    confidence=1.0,
                )
            )
            continue

        # Heuristic mapping aligned with Hexatom pipeline semantics
        target_field: PipelineTargetField = "metadata_passthrough"
        font_override = None
        confidence = 0.75

        if not id_assigned and _RECORD_ID_PAT.search(normalized):
            target_field = "record_id"
            id_assigned = True
            confidence = 0.96
        elif _PATIENT_REF_PAT.search(normalized):
            target_field = "patient_ref"
            confidence = 0.94
        elif _DOSAGE_COL_PAT.search(normalized) or sample_class == "dosage-symbol":
            target_field = "dosage_marker"
            confidence = 0.92
        elif _CLINICAL_NOTE_PAT.search(normalized):
            target_field = "clinical_notes"
            font_override = inferred_font
            confidence = 0.93
        elif sample_class == "legacy-text":
            target_field = "legacy_text"
            font_override = inferred_font
            confidence = 0.90
        elif sample_class == "unicode-devanagari":
            target_field = "clinical_notes"
            confidence = 0.86
        elif _METADATA_PAT.search(normalized):
            target_field = "metadata_passthrough"
            confidence = 0.88

        mappings.append(
            ColumnMapping(
                sourceColumn=raw_col,
                targetField=target_field,
                fontOverride=font_override,
                detectedSampleClass=sample_class,
                confidence=confidence,
            )
        )

    # Guarantee at least one record_id column if columns exist
    if mappings and not any(m.targetField == "record_id" for m in mappings):
        first_non_convertible = next(
            (m for m in mappings if m.targetField == "metadata_passthrough"), mappings[0]
        )
        first_non_convertible.targetField = "record_id"
        first_non_convertible.confidence = 0.7

    return mappings, legacy_columns, duplicate_headers, blank_headers


def _quote_sqlite_ident(identifier: str) -> str:
    return '"' + identifier.replace('"', '""') + '"'


class SQLiteDatabaseAdapter:
    """Read-only streaming extractor for SQLite 3 (.sqlite / .db) databases."""

    def __init__(self, path: Path) -> None:
        self.path = path

    def _connect_readonly(self) -> sqlite3.Connection:
        encoded = urllib.parse.quote(str(self.path.resolve()), safe="/:")
        uri = f"file:{encoded}?mode=ro"
        conn = sqlite3.connect(uri, uri=True)
        conn.row_factory = sqlite3.Row
        return conn

    def list_tables(self) -> List[str]:
        with self._connect_readonly() as conn:
            cur = conn.execute(
                "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name"
            )
            return [str(row["name"]) for row in cur.fetchall()]

    def inspect_table(
        self, table_name: str, sample_limit: int = 8
    ) -> Tuple[int, List[str], List[Dict[str, Any]]]:
        valid_tables = set(self.list_tables())
        if table_name not in valid_tables:
            raise DatabaseParserError(f"Table '{table_name}' does not exist in {self.path.name}.")

        quoted = _quote_sqlite_ident(table_name)
        with self._connect_readonly() as conn:
            col_cur = conn.execute(f"PRAGMA table_info({quoted})")
            columns = [str(row["name"]) for row in col_cur.fetchall()]

            count_row = conn.execute(f"SELECT COUNT(*) AS cnt FROM {quoted}").fetchone()
            row_count = int(count_row["cnt"]) if count_row is not None else 0

            sample_cur = conn.execute(f"SELECT * FROM {quoted} LIMIT ?", (sample_limit,))
            sample_rows = [dict(row) for row in sample_cur.fetchall()]

        return row_count, columns, sample_rows

    def iter_table_chunks(
        self, table_name: str, chunk_size: int = 500
    ) -> Iterator[List[Dict[str, Any]]]:
        if chunk_size < 1:
            raise ValueError("chunk_size must be >= 1")
        valid_tables = set(self.list_tables())
        if table_name not in valid_tables:
            raise DatabaseParserError(f"Table '{table_name}' does not exist in {self.path.name}.")

        quoted = _quote_sqlite_ident(table_name)
        conn = self._connect_readonly()
        try:
            cur = conn.execute(f"SELECT * FROM {quoted}")
            while True:
                batch = cur.fetchmany(chunk_size)
                if not batch:
                    break
                yield [dict(row) for row in batch]
        finally:
            conn.close()


class AccessMdbAdapter:
    """
    Read-only extractor for Microsoft Access (.mdb / .accdb) databases.

    Supports three local read-only backends in priority order:
      1. `mdbtools` (`mdb-tables` / `mdb-export`) if installed on PATH
      2. Hexatom workspace Node `mdb-reader` read-only bridge (pure JS Jet/ACE parser)
      3. `pyodbc` Access ODBC driver when running on Windows/Linux with ODBC configured
    """

    def __init__(self, path: Path, password: Optional[str] = None) -> None:
        self.path = path
        self.password = password
        self._backend = self._detect_backend()

    def _workspace_node_script_ready(self) -> bool:
        node_bin = shutil.which("node")
        if not node_bin:
            return False
        repo_root = Path(__file__).resolve().parent.parent
        return (repo_root / "node_modules" / "mdb-reader").exists()

    def _detect_backend(self) -> str:
        if shutil.which("mdb-tables") and shutil.which("mdb-export"):
            return "mdbtools"
        if self._workspace_node_script_ready():
            return "node_mdb_reader"
        try:
            import pyodbc  # type: ignore[import-not-found] # noqa: F401

            return "pyodbc"
        except Exception:
            return "unavailable"

    def _run_node_mdb_bridge(
        self, action: str, table_name: Optional[str] = None, offset: int = 0, limit: int = 500
    ) -> Any:
        repo_root = Path(__file__).resolve().parent.parent
        script = r"""
const fs = require('fs');
const MDBReader = require('mdb-reader').default || require('mdb-reader');
const [filePath, action, tableName, offsetStr, limitStr, password] = process.argv.slice(1);
const buf = fs.readFileSync(filePath);
const reader = new MDBReader(buf, password ? { password } : undefined);
if (action === 'tables') {
  const names = reader.getTableNames().filter((n) => !/^MSys|^USys/i.test(n));
  process.stdout.write(JSON.stringify(names));
} else if (action === 'inspect') {
  const tbl = reader.getTable(tableName);
  const cols = tbl.getColumnNames();
  const count = tbl.rowCount;
  const sample = tbl.getData({ rowOffset: 0, rowLimit: Math.min(Number(limitStr) || 8, 50) });
  process.stdout.write(JSON.stringify({ rowCount: count, columns: cols, sampleRows: sample }));
} else if (action === 'chunk') {
  const tbl = reader.getTable(tableName);
  const rows = tbl.getData({ rowOffset: Number(offsetStr) || 0, rowLimit: Number(limitStr) || 500 });
  process.stdout.write(JSON.stringify(rows));
}
"""
        proc = subprocess.run(
            [
                "node",
                "-e",
                script,
                str(self.path.resolve()),
                action,
                table_name or "",
                str(offset),
                str(limit),
                self.password or "",
            ],
            cwd=str(repo_root),
            capture_output=True,
            text=True,
            check=False,
        )
        if proc.returncode != 0:
            raise DatabaseParserError(
                f"Access .mdb reader failed for '{self.path.name}': {(proc.stderr or proc.stdout).strip()}"
            )
        return json.loads(proc.stdout)

    def _require_backend(self) -> None:
        if self._backend == "unavailable":
            raise DatabaseParserError(
                f"Verified Access Jet/ACE container '{self.path.name}', but no local MDB backend "
                f"(mdbtools, workspace node mdb-reader, or pyodbc) is installed. "
                f"Install mdbtools or submit directly to Hexatom POST /api/jobs."
            )

    def list_tables(self) -> List[str]:
        self._require_backend()
        if self._backend == "mdbtools":
            proc = subprocess.run(
                ["mdb-tables", "-1", str(self.path)],
                capture_output=True,
                text=True,
                check=False,
            )
            if proc.returncode != 0:
                raise DatabaseParserError(proc.stderr.strip() or "mdb-tables failed.")
            return [
                line.strip()
                for line in proc.stdout.splitlines()
                if line.strip() and not _SYSTEM_TABLE_PAT.match(line.strip())
            ]
        if self._backend == "node_mdb_reader":
            return list(self._run_node_mdb_bridge("tables"))
        raise DatabaseParserError("Unsupported MDB backend configuration.")

    def inspect_table(
        self, table_name: str, sample_limit: int = 8
    ) -> Tuple[int, List[str], List[Dict[str, Any]]]:
        self._require_backend()
        if self._backend == "node_mdb_reader":
            data = self._run_node_mdb_bridge("inspect", table_name=table_name, limit=sample_limit)
            return int(data["rowCount"]), list(data["columns"]), list(data["sampleRows"])

        if self._backend == "mdbtools":
            proc = subprocess.run(
                ["mdb-export", str(self.path), table_name],
                capture_output=True,
                text=True,
                check=False,
            )
            if proc.returncode != 0:
                raise DatabaseParserError(proc.stderr.strip() or f"mdb-export failed for {table_name}.")
            reader = csv.DictReader(io.StringIO(proc.stdout))
            columns = list(reader.fieldnames or [])
            sample_rows: List[Dict[str, Any]] = []
            row_count = 0
            for row in reader:
                row_count += 1
                if len(sample_rows) < sample_limit:
                    sample_rows.append(dict(row))
            return row_count, columns, sample_rows

        raise DatabaseParserError("Unsupported MDB backend configuration.")

    def iter_table_chunks(
        self, table_name: str, chunk_size: int = 500
    ) -> Iterator[List[Dict[str, Any]]]:
        self._require_backend()
        if chunk_size < 1:
            raise ValueError("chunk_size must be >= 1")

        if self._backend == "node_mdb_reader":
            row_count, _, _ = self.inspect_table(table_name, sample_limit=1)
            offset = 0
            while offset < row_count:
                rows = self._run_node_mdb_bridge(
                    "chunk", table_name=table_name, offset=offset, limit=chunk_size
                )
                if not rows:
                    break
                yield list(rows)
                offset += len(rows)
            return

        if self._backend == "mdbtools":
            proc = subprocess.Popen(
                ["mdb-export", str(self.path), table_name],
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                text=True,
            )
            assert proc.stdout is not None
            reader = csv.DictReader(proc.stdout)
            chunk: List[Dict[str, Any]] = []
            for row in reader:
                chunk.append(dict(row))
                if len(chunk) >= chunk_size:
                    yield chunk
                    chunk = []
            if chunk:
                yield chunk
            stderr = proc.stderr.read() if proc.stderr else ""
            if proc.wait() != 0:
                raise DatabaseParserError(stderr.strip() or f"mdb-export failed for {table_name}.")
            return

        raise DatabaseParserError("Unsupported MDB backend configuration.")


class HexatomDatabaseParser:
    """
    Unified read-only parser for legacy .mdb (Access) and .sqlite/.db databases that scans table
    headers, maps columns to the Hexatom normalization pipeline, and streams normalized records.
    """

    def __init__(self, path: str | os.PathLike[str], mdb_password: Optional[str] = None) -> None:
        self.path = Path(path)
        self.mdb_password = mdb_password
        self.db_format, self.signature_label = detect_database_format(self.path)
        self.adapter: SQLiteDatabaseAdapter | AccessMdbAdapter = (
            SQLiteDatabaseAdapter(self.path)
            if self.db_format == "sqlite"
            else AccessMdbAdapter(self.path, password=mdb_password)
        )

    def inspect(
        self,
        sample_limit: int = 8,
        explicit_overrides: Optional[Mapping[str, PipelineTargetField | Mapping[str, Any]]] = None,
    ) -> DatabaseInspectionReport:
        table_names = self.adapter.list_tables()
        reports: List[TableSchemaReport] = []
        warnings: List[str] = []

        if not table_names:
            warnings.append(f"No user tables found in '{self.path.name}'.")

        for name in table_names:
            row_count, columns, sample_rows = self.adapter.inspect_table(
                name, sample_limit=sample_limit
            )
            mappings, legacy_cols, dup_headers, blank_headers = map_columns_to_hexatome(
                columns, sample_rows, explicit_overrides=explicit_overrides
            )
            convertible_count = sum(
                1
                for m in mappings
                if m.targetField in ("clinical_notes", "legacy_text", "dosage_marker")
            )
            is_system = bool(_SYSTEM_TABLE_PAT.match(name))
            priority_score = (
                (-500.0 if is_system else 0.0)
                + len(legacy_cols) * 40.0
                + convertible_count * 15.0
                + min(row_count, 50000) * 0.01
                + (10.0 if row_count > 0 else 0.0)
            )
            if dup_headers:
                warnings.append(
                    f"Table '{name}' contains duplicate headers: {', '.join(dup_headers)}."
                )
            if blank_headers > 0:
                warnings.append(f"Table '{name}' contains {blank_headers} blank header(s).")

            reports.append(
                TableSchemaReport(
                    table_name=name,
                    row_count=row_count,
                    columns=columns,
                    sample_rows=sample_rows,
                    mappings=mappings,
                    legacy_detected_columns=legacy_cols,
                    duplicate_headers=dup_headers,
                    blank_headers=blank_headers,
                    convertible_count=convertible_count,
                    priority_score=priority_score,
                )
            )

        ranked = sorted(reports, key=lambda r: r.priority_score, reverse=True)
        recommended = ranked[0].table_name if ranked else ""

        return DatabaseInspectionReport(
            source_path=str(self.path.resolve()),
            filename=self.path.name,
            format=self.db_format,
            signature_label=self.signature_label,
            byte_size=self.path.stat().st_size,
            recommended_table=recommended,
            total_tables=len(reports),
            total_rows=sum(r.row_count for r in reports),
            tables=reports,
            warnings=warnings,
        )

    def iter_normalized_chunks(
        self,
        table_name: Optional[str] = None,
        chunk_size: int = 500,
        explicit_overrides: Optional[Mapping[str, PipelineTargetField | Mapping[str, Any]]] = None,
    ) -> Iterator[List[NormalizedBatchRecord]]:
        report = self.inspect(explicit_overrides=explicit_overrides)
        target_table = table_name or report.recommended_table
        if not target_table:
            raise DatabaseParserError(f"No readable tables found in '{self.path.name}'.")

        schema = next((t for t in report.tables if t.table_name == target_table), None)
        if schema is None:
            raise DatabaseParserError(
                f"Table '{target_table}' was not found in '{self.path.name}'."
            )

        id_col = next(
            (m.sourceColumn for m in schema.mappings if m.targetField == "record_id"),
            schema.columns[0] if schema.columns else None,
        )
        patient_col = next(
            (m.sourceColumn for m in schema.mappings if m.targetField == "patient_ref"), None
        )
        convert_mappings = [
            m
            for m in schema.mappings
            if m.targetField in ("clinical_notes", "legacy_text", "dosage_marker")
        ]
        passthrough_cols = [
            m.sourceColumn for m in schema.mappings if m.targetField == "metadata_passthrough"
        ]

        row_cursor = 0
        for raw_chunk in self.adapter.iter_table_chunks(target_table, chunk_size=chunk_size):
            normalized_chunk: List[NormalizedBatchRecord] = []
            for raw_row in raw_chunk:
                row_cursor += 1
                raw_id = raw_row.get(id_col) if id_col else None
                record_id = (
                    str(raw_id).strip()
                    if raw_id is not None and str(raw_id).strip() != ""
                    else f"ROW-{row_cursor}"
                )
                raw_patient = raw_row.get(patient_col) if patient_col else None
                patient_ref = (
                    str(raw_patient).strip()
                    if raw_patient is not None and str(raw_patient).strip() != ""
                    else None
                )

                fields_to_convert: Dict[str, Dict[str, Any]] = {}
                for mapping in convert_mappings:
                    val = raw_row.get(mapping.sourceColumn)
                    text_val = "" if val is None else str(val)
                    fields_to_convert[mapping.sourceColumn] = {
                        "targetField": mapping.targetField,
                        "fontOverride": mapping.fontOverride or "auto",
                        "rawValue": text_val,
                    }

                metadata: Dict[str, Any] = {
                    col: raw_row.get(col) for col in passthrough_cols if col in raw_row
                }

                normalized_chunk.append(
                    NormalizedBatchRecord(
                        source_file=self.path.name,
                        source_format=self.db_format,
                        table_name=target_table,
                        row_index=row_cursor,
                        record_id=record_id,
                        patient_ref=patient_ref,
                        fields_to_convert=fields_to_convert,
                        metadata=metadata,
                    )
                )
            yield normalized_chunk

    def build_batch_job_payload(
        self,
        table_name: Optional[str] = None,
        explicit_overrides: Optional[Mapping[str, PipelineTargetField | Mapping[str, Any]]] = None,
        mode: str = "strict",
        legacy_font: str = "auto",
        naming_pattern: str = "{stem}_unicode.{ext}",
        directory_structure: str = "by_format",
        output_formats: Sequence[str] = ("csv", "json", "txt"),
    ) -> Dict[str, Any]:
        """Builds the exact multipart form fields expected by Hexatom POST /api/jobs."""
        report = self.inspect(explicit_overrides=explicit_overrides)
        selected = table_name or report.recommended_table
        schema = next((t for t in report.tables if t.table_name == selected), None)
        if schema is None:
            raise DatabaseParserError(f"Table '{selected}' not found in '{self.path.name}'.")

        id_col = next(
            (m.sourceColumn for m in schema.mappings if m.targetField == "record_id"), ""
        )
        convertible_cols = [
            m.sourceColumn
            for m in schema.mappings
            if m.targetField in ("clinical_notes", "legacy_text", "dosage_marker")
        ]

        return {
            "sheetOrTable": schema.table_name,
            "idColumn": id_col,
            "columns": ",".join(convertible_cols),
            "columnMappings": json.dumps([m.to_hexatome_dict() for m in schema.mappings]),
            "legacyFont": legacy_font,
            "mode": mode,
            "namingPattern": naming_pattern,
            "directoryStructure": directory_structure,
            "outputFormats": ",".join(output_formats),
        }

    def export_jsonl(
        self,
        output_path: str | os.PathLike[str],
        table_name: Optional[str] = None,
        chunk_size: int = 500,
        explicit_overrides: Optional[Mapping[str, PipelineTargetField | Mapping[str, Any]]] = None,
    ) -> int:
        """Streams normalized Hexatom batch records to a UTF-8 JSONL file."""
        out = Path(output_path)
        written = 0
        with out.open("w", encoding="utf-8") as fh:
            for chunk in self.iter_normalized_chunks(
                table_name=table_name,
                chunk_size=chunk_size,
                explicit_overrides=explicit_overrides,
            ):
                for rec in chunk:
                    fh.write(json.dumps(rec.to_dict(), ensure_ascii=False) + "\n")
                    written += 1
        return written


def _cli(argv: Optional[Sequence[str]] = None) -> int:
    parser = argparse.ArgumentParser(
        description="Hexatom read-only .mdb (Access) and .sqlite database parser & schema mapper."
    )
    sub = parser.add_subparsers(dest="command", required=True)

    p_inspect = sub.add_parser("inspect", help="Inspect tables and inferred Hexatom column mappings.")
    p_inspect.add_argument("database", help="Path to .mdb, .accdb, .sqlite, or .db file")
    p_inspect.add_argument("--password", default=None, help="Optional Access .mdb password")

    p_extract = sub.add_parser(
        "extract", help="Stream normalized records to UTF-8 JSONL for the Hexatom pipeline."
    )
    p_extract.add_argument("database", help="Path to .mdb, .accdb, .sqlite, or .db file")
    p_extract.add_argument("--table", default=None, help="Specific table name (defaults to best table)")
    p_extract.add_argument("--chunk-size", type=int, default=500, help="Rows per chunk (default 500)")
    p_extract.add_argument("--out", required=True, help="Output JSONL file path")
    p_extract.add_argument("--password", default=None, help="Optional Access .mdb password")

    args = parser.parse_args(argv)
    db = HexatomDatabaseParser(args.database, mdb_password=args.password)

    if args.command == "inspect":
        report = db.inspect()
        print(json.dumps(report.to_dict(), indent=2, ensure_ascii=False))
        return 0

    if args.command == "extract":
        count = db.export_jsonl(args.out, table_name=args.table, chunk_size=args.chunk_size)
        print(json.dumps({"status": "ok", "recordsExported": count, "output": args.out}))
        return 0

    return 1


if __name__ == "__main__":
    try:
        sys.exit(_cli())
    except DatabaseParserError as exc:
        print(json.dumps({"error": str(exc)}), file=sys.stderr)
        sys.exit(2)
