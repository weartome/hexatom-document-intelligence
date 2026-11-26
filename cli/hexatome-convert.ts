#!/usr/bin/env node
import fs from 'fs';
import path from 'path';
import {
  batchManager,
  convertBuffer,
  exportBatchJob,
  exportBatchPackageZip,
  exportConversionResultAsync,
  extractDocumentFromBuffer,
  normalizeOutputConfig,
  type BatchDirectoryStructure,
  type BatchOutputFormat,
  type ExportFormat,
  type LegacyFontProfileId,
} from '../converter/index';

function printUsage() {
  console.log(`Hexatom Universal Document Intelligence CLI

Usage:
  npx tsx cli/hexatome-convert.ts <input-file-or-dir> [options]

Options:
  --inspect               Inspect tables/sheets, row counts, and columns (great for .mdb / .xlsx / .sqlite)
  --output, -o <path>     Output file or directory path
  --format, -f <fmt>      txt | html | csv | json | jsonl | xlsx | zip | report (default: txt)
  --formats <list>        Comma-separated formats for ZIP/directory bundle (e.g. csv,json,txt)
  --naming-pattern <pat>  Output naming pattern (default: {stem}_unicode.{ext})
  --dir-structure <mode>  flat | by_format | by_status | mirror_source (default: flat)
  --profile, -p <id>      auto | devlys-020 | devlys-010 | kruti-dev-010 | myanmar-zawgyi | preserve-raw
  --mode <mode>           strict | readability (default: strict)
  --column <name>         Target column name(s) for MDB/CSV/XLSX/SQLite (comma-separated)
  --sheet, --table <name> Target Excel sheet or MDB/SQLite table name
  --id-column <name>      Record ID column name to preserve provenance
  --mdb-password <pw>     Optional password for encrypted Access .mdb files
  --recursive, -r         Process directory recursively
  --help, -h              Show this help
`);
}

function walkDir(dir: string, recursive: boolean): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (recursive) out.push(...walkDir(full, true));
    } else if (entry.isFile()) {
      out.push(full);
    }
  }
  return out;
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length === 0 || args.includes('--help') || args.includes('-h')) {
    printUsage();
    process.exit(0);
  }

  let inputPath = '';
  let outputPath = '';
  let format: ExportFormat | 'zip' = 'txt';
  let bundleFormats: BatchOutputFormat[] | undefined;
  let namingPattern: string | undefined;
  let directoryStructure: BatchDirectoryStructure | undefined;
  let profile: LegacyFontProfileId = 'auto';
  let mode: 'strict' | 'readability' = 'strict';
  let columns: string[] | undefined;
  let sheetOrTable: string | undefined;
  let idColumn: string | undefined;
  let mdbPassword: string | undefined;
  let recursive = false;
  let inspectOnly = false;

  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--inspect') inspectOnly = true;
    else if (a === '--output' || a === '-o') outputPath = args[++i] ?? '';
    else if (a === '--format' || a === '-f') format = (args[++i] as ExportFormat | 'zip') ?? 'txt';
    else if (a === '--formats') {
      bundleFormats = (args[++i] ?? '')
        .split(',')
        .map((s) => s.trim().toLowerCase())
        .filter((s): s is BatchOutputFormat => ['csv', 'json', 'txt', 'jsonl', 'xlsx'].includes(s));
    } else if (a === '--naming-pattern') namingPattern = args[++i];
    else if (a === '--dir-structure') directoryStructure = args[++i] as BatchDirectoryStructure;
    else if (a === '--profile' || a === '-p') profile = (args[++i] as LegacyFontProfileId) ?? 'auto';
    else if (a === '--mode') mode = args[++i] === 'readability' ? 'readability' : 'strict';
    else if (a === '--column') columns = (args[++i] ?? '').split(',').map((s) => s.trim()).filter(Boolean);
    else if (a === '--sheet' || a === '--table') sheetOrTable = args[++i];
    else if (a === '--id-column') idColumn = args[++i];
    else if (a === '--mdb-password') mdbPassword = args[++i];
    else if (a === '--recursive' || a === '-r') recursive = true;
    else if (!a.startsWith('-') && !inputPath) inputPath = a;
  }

  if (!inputPath || !fs.existsSync(inputPath)) {
    console.error(`Error: Input path not found: "${inputPath}"`);
    process.exit(2);
  }

  const stat = fs.statSync(inputPath);
  const ext = path.extname(inputPath).toLowerCase();

  if (inspectOnly && stat.isFile()) {
    const buf = new Uint8Array(fs.readFileSync(inputPath));
    const inspected = await extractDocumentFromBuffer(buf, path.basename(inputPath), 'auto', mdbPassword);
    console.log(
      JSON.stringify(
        {
          filename: inspected.filename,
          format: inspected.format,
          supported: inspected.supported,
          unsupportedReason: inspected.unsupportedReason,
          detectedEncoding: inspected.detectedEncoding,
          warnings: inspected.warnings,
          tablesOrSheets: inspected.tabular?.sheetsOrTables.map((t) => ({
            name: t.name,
            rowCount: t.rowCount,
            columns: t.columns,
            sampleRows: t.sampleRows.slice(0, 3),
          })),
        },
        null,
        2
      )
    );
    process.exit(inspected.supported ? 0 : 3);
  }

  // Directory batch mode OR tabular (.mdb / .sqlite / .xlsx / .csv) batch mode
  if (
    stat.isDirectory() ||
    columns ||
    sheetOrTable ||
    ext === '.mdb' ||
    ext === '.accdb' ||
    ext === '.sqlite' ||
    ext === '.db' ||
    format === 'zip'
  ) {
    const files = stat.isDirectory() ? walkDir(inputPath, recursive) : [inputPath];
    if (files.length === 0) {
      console.error('Error: No files found in input directory.');
      process.exit(2);
    }

    const inputs = files.map((fp) => ({
      filename: path.relative(stat.isDirectory() ? inputPath : path.dirname(fp), fp) || path.basename(fp),
      buffer: new Uint8Array(fs.readFileSync(fp)),
    }));

    const outputConfig = normalizeOutputConfig({
      namingPattern,
      directoryStructure,
      outputFormats: bundleFormats,
    });

    const job = await batchManager.runJobSync(inputs, {
      legacyFont: profile,
      mode,
      columns,
      sheetOrTable,
      idColumn,
      mdbPassword,
      outputConfig,
    });

    const exported =
      format === 'zip'
        ? await exportBatchPackageZip(job)
        : exportBatchJob(
            job,
            format === 'csv' || format === 'jsonl' || format === 'xlsx' || format === 'txt' || format === 'report'
              ? format
              : 'json'
          );

    if (outputPath) {
      fs.mkdirSync(path.dirname(path.resolve(outputPath)), { recursive: true });
      fs.writeFileSync(outputPath, exported.content);
      console.log(
        JSON.stringify({
          status: job.status,
          filesProcessed: job.processedFiles,
          recordsConverted: job.convertedRecords,
          warnings: job.warningRecords,
          failed: job.failedRecords,
          outputConfig: job.outputConfig,
          output: outputPath,
        })
      );
    } else {
      process.stdout.write(typeof exported.content === 'string' ? exported.content : exported.content.toString('utf8'));
    }

    process.exit(job.failedRecords > 0 ? 1 : 0);
  }

  // Single document mode
  const buffer = new Uint8Array(fs.readFileSync(inputPath));
  const result = await convertBuffer(buffer, path.basename(inputPath), {
    legacyFont: profile,
    mode,
  });
  const exported = await exportConversionResultAsync(result, format);

  if (outputPath) {
    fs.mkdirSync(path.dirname(path.resolve(outputPath)), { recursive: true });
    fs.writeFileSync(outputPath, exported.content);
    console.log(
      JSON.stringify({
        filename: result.metadata.filename,
        status: result.status,
        evidenceLabel: result.evidenceLabel,
        warningsCount: result.warnings.length,
        sourceSha256: result.metadata.sourceSha256,
        outputSha256: result.metadata.outputSha256,
        output: outputPath,
      })
    );
  } else if (typeof exported.content === 'string') {
    process.stdout.write(exported.content + '\n');
  } else {
    process.stdout.write(exported.content);
  }

  process.exit(result.status === 'unsupported' ? 3 : 0);
}

main().catch((err) => {
  console.error('CLI failure:', err instanceof Error ? err.message : String(err));
  process.exit(1);
});
