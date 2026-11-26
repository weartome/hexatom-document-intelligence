import json
import sqlite3
import tempfile
import unittest
from pathlib import Path

from engine.database_parser import (
    DatabaseParserError,
    HexatomDatabaseParser,
    detect_database_format,
    map_columns_to_hexatome,
)


class DatabaseParserTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tmpdir = tempfile.TemporaryDirectory()
        self.tmp = Path(self.tmpdir.name)

    def tearDown(self) -> None:
        self.tmpdir.cleanup()

    def _create_sample_sqlite(self) -> Path:
        db_path = self.tmp / "clinic_legacy.sqlite"
        conn = sqlite3.connect(db_path)
        try:
            conn.execute(
                """
                CREATE TABLE LookupCodes (
                    code TEXT PRIMARY KEY,
                    label TEXT
                )
                """
            )
            conn.execute("INSERT INTO LookupCodes VALUES ('A1', 'OPD')")

            conn.execute(
                """
                CREATE TABLE PatientVisits (
                    visit_id TEXT PRIMARY KEY,
                    patient_uhid TEXT,
                    medicine_name TEXT,
                    hindi_instruction TEXT,
                    dosage_timing TEXT,
                    visit_date TEXT
                )
                """
            )
            rows = [
                ("V-1001", "UHID-8821", "TAB THYROX-25", "lqcg esa [kkyh isV", "0-----0", "2026-10-21"),
                ("V-1002", "UHID-8822", "TAB DOLOPAR-500", "fnu esa rhu ckj", "0--0--0", "2026-10-21"),
                ("V-1003", "UHID-8823", "CAP PAN-D", "सुबह में खाली पेट", "1--0--0", "2026-10-22"),
                ("V-1004", "UHID-8824", "TAB BILANTA-M", "jkr esa [kkus ds ckn", "0--0--1", "2026-10-22"),
                ("V-1005", "UHID-8825", "SYP SUCRAL", "[kkus ls igys", "1--1--1", "2026-10-23"),
            ]
            conn.executemany(
                "INSERT INTO PatientVisits VALUES (?, ?, ?, ?, ?, ?)",
                rows,
            )
            conn.commit()
        finally:
            conn.close()
        return db_path

    def test_detects_sqlite_and_access_magic_headers_and_rejects_corrupt(self) -> None:
        sqlite_path = self._create_sample_sqlite()
        fmt, label = detect_database_format(sqlite_path)
        self.assertEqual(fmt, "sqlite")
        self.assertIn("SQLite 3", label)

        mdb_path = self.tmp / "legacy_clinic.mdb"
        mdb_path.write_bytes(b"\x00\x01\x00\x00Standard Jet DB\x00" + b"\x00" * 32)
        fmt_mdb, label_mdb = detect_database_format(mdb_path)
        self.assertEqual(fmt_mdb, "mdb")
        self.assertIn("Jet DB", label_mdb)

        accdb_path = self.tmp / "modern_clinic.accdb"
        accdb_path.write_bytes(b"\x00\x01\x00\x00Standard ACE DB\x00" + b"\x00" * 32)
        fmt_ace, label_ace = detect_database_format(accdb_path)
        self.assertEqual(fmt_ace, "mdb")
        self.assertIn("ACE DB", label_ace)

        bad_path = self.tmp / "corrupt.mdb"
        bad_path.write_bytes(b"NOT A REAL ACCESS DATABASE")
        with self.assertRaises(DatabaseParserError):
            detect_database_format(bad_path)

        empty_path = self.tmp / "empty.sqlite"
        empty_path.write_bytes(b"")
        with self.assertRaises(DatabaseParserError):
            detect_database_format(empty_path)

    def test_map_columns_to_hexatome_detects_legacy_fields_and_header_anomalies(self) -> None:
        columns = ["visit_id", "patient_uhid", "hindi_note", "dosage_timing", "hindi_note", "   "]
        samples = [
            {
                "visit_id": "V-1",
                "patient_uhid": "UHID-1",
                "hindi_note": "lqcg esa [kkyh isV",
                "dosage_timing": "0-----0",
            }
        ]
        mappings, legacy_cols, dup_headers, blank_headers = map_columns_to_hexatome(
            columns, samples
        )
        by_col = {m.sourceColumn: m for m in mappings}
        self.assertEqual(by_col["visit_id"].targetField, "record_id")
        self.assertEqual(by_col["patient_uhid"].targetField, "patient_ref")
        self.assertEqual(by_col["hindi_note"].targetField, "clinical_notes")
        self.assertEqual(by_col["hindi_note"].fontOverride, "devlys-020")
        self.assertEqual(by_col["dosage_timing"].targetField, "dosage_marker")
        self.assertIn("hindi_note", legacy_cols)
        self.assertEqual(dup_headers, ["hindi_note"])
        self.assertEqual(blank_headers, 1)

    def test_sqlite_inspect_chunked_streaming_and_payload_generation(self) -> None:
        sqlite_path = self._create_sample_sqlite()
        parser = HexatomDatabaseParser(sqlite_path)
        report = parser.inspect()

        self.assertEqual(report.format, "sqlite")
        self.assertEqual(report.recommended_table, "PatientVisits")
        self.assertEqual(report.total_tables, 2)
        self.assertEqual(report.total_rows, 6)

        chunks = list(parser.iter_normalized_chunks(chunk_size=2))
        self.assertEqual(len(chunks), 3)  # 5 rows split as 2 + 2 + 1
        first = chunks[0][0]
        self.assertEqual(first.record_id, "V-1001")
        self.assertEqual(first.patient_ref, "UHID-8821")
        self.assertIn("hindi_instruction", first.fields_to_convert)
        self.assertEqual(first.fields_to_convert["hindi_instruction"]["fontOverride"], "devlys-020")
        self.assertIn("dosage_timing", first.fields_to_convert)
        self.assertEqual(first.metadata["medicine_name"], "TAB THYROX-25")

        payload = parser.build_batch_job_payload()
        self.assertEqual(payload["sheetOrTable"], "PatientVisits")
        self.assertEqual(payload["idColumn"], "visit_id")
        parsed_mappings = json.loads(payload["columnMappings"])
        self.assertEqual(len(parsed_mappings), 6)

        jsonl_out = self.tmp / "normalized.jsonl"
        written = parser.export_jsonl(jsonl_out, chunk_size=2)
        self.assertEqual(written, 5)
        lines = jsonl_out.read_text(encoding="utf-8").strip().splitlines()
        self.assertEqual(len(lines), 5)
        self.assertIn("सुबह में खाली पेट", lines[2])

    def test_rejects_unknown_or_injected_table_name(self) -> None:
        sqlite_path = self._create_sample_sqlite()
        parser = HexatomDatabaseParser(sqlite_path)
        with self.assertRaises(DatabaseParserError):
            list(parser.iter_normalized_chunks(table_name='PatientVisits"; DROP TABLE PatientVisits;--'))


if __name__ == "__main__":
    unittest.main()
