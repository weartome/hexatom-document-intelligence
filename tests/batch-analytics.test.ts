import assert from 'node:assert/strict';
import test from 'node:test';
import type { BatchJob, TabularPreview } from '../converter/types';
import {
  buildSchemaFlowTopology,
  classifyRecordErrorCategories,
  computeBatchIntegrityMetrics,
  computeBatchThroughputMetrics,
  inferDefaultSchemaMappings,
} from '../src/utils/batchAnalytics';
import {
  detectBinarySignature,
  scanAndMapTableHeaders,
  validateDroppedFiles,
} from '../src/utils/batchDropParser';

test('inferDefaultSchemaMappings classifies legacy .mdb/.xlsx clinic columns accurately', () => {
  const columns = ['visit_id', 'patient_ref', 'medicine', 'hindi_note', 'dosage_timing'];
  const sampleRows = [
    {
      visit_id: 'V-101',
      patient_ref: 'UHID-882',
      medicine: 'TAB THYROX-25',
      hindi_note: 'lqcg esa [kkyh isV',
      dosage_timing: '0-----0',
    },
  ];

  const mappings = inferDefaultSchemaMappings(columns, sampleRows);
  const byCol = new Map(mappings.map((m) => [m.sourceColumn, m.targetField]));

  assert.equal(byCol.get('visit_id'), 'record_id');
  assert.equal(byCol.get('patient_ref'), 'patient_ref');
  assert.equal(byCol.get('medicine'), 'metadata_passthrough');
  assert.equal(byCol.get('hindi_note'), 'clinical_notes');
  assert.equal(byCol.get('dosage_timing'), 'dosage_marker');
});

test('buildSchemaFlowTopology builds node-edge topology and catches missing convertible/ID warnings', () => {
  const columns = ['col_a', 'col_b', 'col_c'];
  const validTopology = buildSchemaFlowTopology(columns, [
    { sourceColumn: 'col_a', targetField: 'record_id', fontOverride: 'auto' },
    { sourceColumn: 'col_b', targetField: 'clinical_notes', fontOverride: 'devlys-020' },
    { sourceColumn: 'col_c', targetField: 'metadata_passthrough', fontOverride: 'auto' },
  ]);

  assert.equal(validTopology.edges.length, 3);
  assert.equal(validTopology.hasPrimaryKey, true);
  assert.equal(validTopology.hasConvertibleField, true);
  assert.equal(validTopology.convertibleCount, 1);
  assert.equal(validTopology.validationWarnings.length, 0);

  const invalidTopology = buildSchemaFlowTopology(columns, [
    { sourceColumn: 'col_a', targetField: 'metadata_passthrough', fontOverride: 'auto' },
    { sourceColumn: 'col_b', targetField: 'ignore', fontOverride: 'auto' },
    { sourceColumn: 'col_c', targetField: 'metadata_passthrough', fontOverride: 'auto' },
  ]);

  assert.equal(invalidTopology.hasPrimaryKey, false);
  assert.equal(invalidTopology.hasConvertibleField, false);
  assert.equal(invalidTopology.validationWarnings.length, 2);
});

test('classifyRecordErrorCategories maps warning codes and mojibake patterns deterministically', () => {
  assert.deepEqual(
    classifyRecordErrorCategories({
      status: 'review_required',
      originalValue: 'à¤¸à¥ à¤¬à¤¹',
      warningCodes: ['REVIEW_REQUIRED'],
    }),
    ['encoding_corruption']
  );

  assert.deepEqual(
    classifyRecordErrorCategories({
      status: 'partially_decoded',
      originalValue: 'xyz',
      warningCodes: ['UNRESOLVED_GLYPH', 'AMBIGUOUS_PROFILE'],
    }),
    ['missing_font_mapping', 'ambiguous_profile']
  );

  assert.deepEqual(
    classifyRecordErrorCategories({
      status: 'malformed',
      originalValue: 'bad',
      error: 'Row parse failed',
    }),
    ['extraction_error']
  );
});

test('computeBatchIntegrityMetrics & computeBatchThroughputMetrics compute throughput, success rates, and error clusters', () => {
  const job: BatchJob = {
    id: 'job_test_integrity',
    status: 'completed',
    createdAtUtc: '2026-11-25T00:00:00Z',
    updatedAtUtc: '2026-11-25T00:01:00Z',
    totalFiles: 3,
    processedFiles: 3,
    totalRecords: 100000,
    processedRecords: 100000,
    convertedRecords: 99990,
    warningRecords: 500,
    failedRecords: 10,
    progressPercent: 100,
    outputConfig: {
      namingPattern: '{stem}_unicode.{ext}',
      directoryStructure: 'by_format',
      outputFormats: ['csv', 'json'],
    },
    options: {},
    files: [
      {
        filename: 'sample_archive_records.mdb',
        format: 'mdb',
        detectedFont: 'devlys-020',
        totalRecords: 99998,
        processedRecords: 99998,
        convertedRecords: 99989,
        warningRecords: 499,
        failedRecords: 9,
        reviewRequiredRecords: 499,
        durationMs: 1200,
        status: 'completed_with_warnings',
        logs: [],
        records: [
          {
            recordIndex: 0,
            recordId: 'V-1',
            sourceColumn: 'hindi_note',
            originalValue: 'lqcg esa',
            convertedValue: 'सुबह में',
            detectedFont: 'devlys-020',
            status: 'decoded',
            warningsCount: 0,
            warningCodes: [],
            sourceSha256: 'abc',
          },
          {
            recordIndex: 1,
            recordId: 'V-2',
            sourceColumn: 'hindi_note',
            originalValue: 'à¤¸à¥ à¤¬à¤¹',
            convertedValue: 'à¤¸à¥ à¤¬à¤¹',
            detectedFont: 'preserve-raw',
            status: 'review_required',
            warningsCount: 1,
            warningCodes: ['REVIEW_REQUIRED'],
            sourceSha256: 'def',
          },
        ],
      },
      {
        filename: 'legacy_scan.pdf',
        format: 'pdf',
        detectedFont: 'Unsupported',
        totalRecords: 0,
        processedRecords: 0,
        convertedRecords: 0,
        warningRecords: 0,
        failedRecords: 1,
        reviewRequiredRecords: 0,
        durationMs: 1,
        status: 'unsupported',
        error: 'PDF extraction requires an external text extractor.',
        logs: [],
        records: [],
      },
      {
        filename: 'broken.xlsx',
        format: 'xlsx',
        detectedFont: 'Unknown',
        totalRecords: 0,
        processedRecords: 0,
        convertedRecords: 0,
        warningRecords: 0,
        failedRecords: 1,
        reviewRequiredRecords: 0,
        durationMs: 2,
        status: 'failed',
        error: 'Missing font mapping table for custom glyph range',
        logs: [],
        records: [],
      },
    ],
  };

  const metrics = computeBatchIntegrityMetrics(job);
  assert.equal(metrics.totalUnits, 100000);
  assert.equal(metrics.failedCount, 11);
  assert.equal(metrics.reviewWarningCount, 499);
  assert.equal(metrics.cleanSuccessCount, 99490);
  assert.equal(metrics.totalIssues, 3);

  const mojibake = metrics.errorBreakdown.find((e) => e.id === 'encoding_corruption');
  assert.deepEqual(mojibake?.affectedFiles, ['sample_archive_records.mdb']);
  const unsupported = metrics.errorBreakdown.find((e) => e.id === 'unsupported_format');
  assert.deepEqual(unsupported?.affectedFiles, ['legacy_scan.pdf']);
  const missingFont = metrics.errorBreakdown.find((e) => e.id === 'missing_font_mapping');
  assert.deepEqual(missingFont?.affectedFiles, ['broken.xlsx']);

  const throughput = computeBatchThroughputMetrics(job, metrics);
  assert.equal(throughput.activeErrorClusterCount, 3);
  assert.ok(throughput.overallSuccessRatePercent > 99.9);
  assert.ok(throughput.averageThroughputRecPerSec > 50000);
  assert.equal(throughput.perDocumentSeries.length, 3);
  assert.equal(throughput.perDocumentSeries[0].throughputRecPerSec, Math.round(99998 / 1.2));
  assert.equal(throughput.perDocumentSeries[1].successRatePercent, 0);
});

test('detectBinarySignature verifies Access Jet/ACE .mdb, OOXML .xlsx, SQLite, and rejects empty files', () => {
  const jetHeader = new Uint8Array(Buffer.from('\x00\x01\x00\x00Standard Jet DB\x00\x00', 'binary'));
  assert.equal(detectBinarySignature(jetHeader, 'mdb').signatureLabel, 'Access Jet DB verified');

  const aceHeader = new Uint8Array(Buffer.from('\x00\x01\x00\x00Standard ACE DB\x00\x00', 'binary'));
  assert.equal(detectBinarySignature(aceHeader, 'accdb').signatureLabel, 'Access ACE DB verified');

  const xlsxHeader = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00]);
  assert.equal(detectBinarySignature(xlsxHeader, 'xlsx').signatureLabel, 'OOXML .xlsx verified');

  const emptyCheck = detectBinarySignature(new Uint8Array([]), 'mdb');
  assert.equal(emptyCheck.valid, false);

  const { accepted, rejected } = validateDroppedFiles([
    { name: 'empty.mdb', size: 0 },
    { name: 'clinic.mdb', size: 1024 * 1024 },
  ]);
  assert.equal(accepted.length, 1);
  assert.equal(rejected.length, 1);
});

test('scanAndMapTableHeaders selects best legacy table over system tables and flags duplicate/blank headers', () => {
  const tabular: TabularPreview = {
    format: 'mdb',
    warnings: [],
    sheetsOrTables: [
      {
        name: 'MSysObjects',
        columns: ['Id', 'Name'],
        rowCount: 150,
        sampleRows: [{ Id: '1', Name: 'Tables' }],
      },
      {
        name: 'Visits',
        columns: ['visit_id', 'hindi_note', 'dosage_timing', 'hindi_note', ''],
        rowCount: 120000,
        sampleRows: [
          {
            visit_id: 'V-1',
            hindi_note: 'lqcg esa [kkyh isV',
            dosage_timing: '0--0--0',
          },
        ],
      },
    ],
  };

  const scan = scanAndMapTableHeaders(tabular);
  assert.equal(scan.recommendedTableName, 'Visits');
  assert.equal(scan.totalTables, 2);
  assert.equal(scan.totalRows, 120150);

  const visitsReport = scan.tables.find((t) => t.tableName === 'Visits')!;
  assert.deepEqual(visitsReport.duplicateHeaders, ['hindi_note']);
  assert.equal(visitsReport.blankHeaders, 1);
  assert.ok(visitsReport.legacyDetectedColumns.includes('hindi_note'));
  assert.equal(visitsReport.hasPrimaryKey, true);
  assert.ok(scan.mappingsByTable['Visits'].length === 5);
});

