import React, { useMemo, useState } from 'react';
import { BookOpen, Check, ChevronDown, ChevronUp, Code2, Copy, Download } from 'lucide-react';
import type {
  BatchDirectoryStructure,
  BatchOutputFormat,
  ConversionMode,
  LegacyFontProfileId,
  SchemaColumnMapping,
} from '../../converter/types';

interface Props {
  namingPattern: string;
  directoryStructure: BatchDirectoryStructure;
  directoryPattern: string;
  outputFormats: BatchOutputFormat[];
  sheetOrTable?: string;
  legacyFont: LegacyFontProfileId;
  mode: ConversionMode;
  columnMappings: SchemaColumnMapping[];
}

type SnippetTab = 'curl' | 'json' | 'python' | 'node';

const API_ENDPOINTS = [
  {
    method: 'GET',
    path: '/api/health',
    purpose: 'Verify local engine readiness, parser/mapping version, and offline status.',
  },
  {
    method: 'POST',
    path: '/api/convert/file',
    purpose: 'Upload an .mdb, .xlsx, .csv, or .rtf with inspectOnly=true to discover tables & columns.',
  },
  {
    method: 'POST',
    path: '/api/jobs',
    purpose: 'Start an asynchronous chunked batch job (100,000+ rows) with schema mappings & output config.',
  },
  {
    method: 'GET',
    path: '/api/jobs/:id',
    purpose: 'Poll live progress percent, per-document counts, throughput (rec/sec), and ETA.',
  },
  {
    method: 'GET',
    path: '/api/jobs/:id/logs',
    purpose: 'Fetch per-file stdout/stderr execution logs (?file=...&stream=stderr&format=txt|json).',
  },
  {
    method: 'GET',
    path: '/api/jobs/:id/results',
    purpose: 'Download converted output package (?format=zip|csv|json|txt|jsonl|xlsx).',
  },
  {
    method: 'GET',
    path: '/api/jobs/:id/report',
    purpose: 'Download structured JSON audit manifest with SHA-256 provenance and warning counts.',
  },
];

export const PipelineIntegrationGuide: React.FC<Props> = ({
  namingPattern,
  directoryStructure,
  directoryPattern,
  outputFormats,
  sheetOrTable,
  legacyFont,
  mode,
  columnMappings,
}) => {
  const [expanded, setExpanded] = useState(true);
  const [activeTab, setActiveTab] = useState<SnippetTab>('curl');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const baseUrl =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'http://localhost:3000';

  const effectiveTable = sheetOrTable || 'Visits';
  const effectiveFormats = outputFormats.length > 0 ? outputFormats.join(',') : 'csv,json,txt';
  const sampleMappings: SchemaColumnMapping[] = useMemo(
    () =>
      columnMappings.length > 0
        ? columnMappings
        : [
            { sourceColumn: 'visit_id', targetField: 'record_id' },
            { sourceColumn: 'hindi_note', targetField: 'clinical_notes', fontOverride: 'devlys-020' },
            { sourceColumn: 'dosage_timing', targetField: 'dosage_marker' },
          ],
    [columnMappings]
  );

  const snippets = useMemo(() => {
    const mappingsJson = JSON.stringify(sampleMappings);
    const customDirLine =
      directoryStructure === 'custom'
        ? `  -F "directoryPattern=${directoryPattern || '{date}/{table}/{ext}'}" \\\n`
        : '';

    const curl = `# 1. Start chunked bulk batch job (multipart/form-data)
curl -X POST "${baseUrl}/api/jobs" \\
  -F "files=@/path/to/sample_archive_records.mdb" \\
  -F "sheetOrTable=${effectiveTable}" \\
  -F "legacyFont=${legacyFont}" \\
  -F "mode=${mode}" \\
  -F "namingPattern=${namingPattern}" \\
  -F "directoryStructure=${directoryStructure}" \\
${customDirLine}  -F "outputFormats=${effectiveFormats}" \\
  -F 'columnMappings=${mappingsJson}'

# 2. Poll real-time status & check stderr execution logs
curl "${baseUrl}/api/jobs/<JOB_ID>"
curl "${baseUrl}/api/jobs/<JOB_ID>/logs?stream=stderr&format=txt"

# 3. Download packaged ZIP bundle or structured CSV report
curl -o recovered_bundle.zip "${baseUrl}/api/jobs/<JOB_ID>/results?format=zip"
curl -o audit_report.json "${baseUrl}/api/jobs/<JOB_ID>/report"`;

    const json = JSON.stringify(
      {
        endpoint: `POST ${baseUrl}/api/jobs (multipart/form-data fields)`,
        fields: {
          files: ['sample_archive_records.mdb', 'ward_visits.xlsx'],
          sheetOrTable: effectiveTable,
          legacyFont,
          mode,
          namingPattern,
          directoryStructure,
          ...(directoryStructure === 'custom' ? { directoryPattern } : {}),
          outputFormats: outputFormats.length > 0 ? outputFormats : ['csv', 'json', 'txt'],
          columnMappings: sampleMappings,
        },
        singleTextEndpoint: {
          url: `POST ${baseUrl}/api/convert/text`,
          body: {
            source: '{\\rtf1\\ansi{\\fonttbl{\\f0 DevLys 020;}}\\f0 lqcg esa [kkyh isV}',
            filename: 'rx_001.rtf',
            legacyFont: 'auto',
            mode,
            normalizeUnicode: true,
          },
        },
      },
      null,
      2
    );

    const python = `import time, requests
from engine.database_parser import HexatomDatabaseParser

BASE = "${baseUrl}"
db_path = "sample_archive_records.mdb"  # also supports .sqlite / .db

# 1. Inspect tables & map legacy columns to the Hexatom normalization pipeline
parser = HexatomDatabaseParser(db_path)
payload = parser.build_batch_job_payload(
    table_name="${effectiveTable}",
    legacy_font="${legacyFont}",
    mode="${mode}",
    naming_pattern="${namingPattern}",
    directory_structure="${directoryStructure}",
    output_formats=${JSON.stringify(outputFormats.length > 0 ? outputFormats : ['csv', 'json', 'txt'])},
)

with open(db_path, "rb") as fh:
    resp = requests.post(
        f"{BASE}/api/jobs",
        files=[("files", (db_path, fh, "application/octet-stream"))],
        data={
            **payload,${
              directoryStructure === 'custom'
                ? `\n            "directoryPattern": "${directoryPattern}",`
                : ''
            }
        },
        timeout=60,
    )
resp.raise_for_status()
job_id = resp.json()["id"]

while True:
    job = requests.get(f"{BASE}/api/jobs/{job_id}", timeout=15).json()
    if job["status"] in ("completed", "failed", "cancelled"):
        break
    time.sleep(0.5)

# 2. Inspect stderr diagnostics & download structured ZIP bundle
stderr_logs = requests.get(f"{BASE}/api/jobs/{job_id}/logs?stream=stderr", timeout=15).json()
bundle = requests.get(f"{BASE}/api/jobs/{job_id}/results?format=zip", timeout=60)
open(f"{job_id}_recovered.zip", "wb").write(bundle.content)`;

    const node = `import fs from 'node:fs';

const BASE = '${baseUrl}';
const form = new FormData();
const bytes = fs.readFileSync('./sample_archive_records.mdb');
form.append('files', new Blob([bytes]), 'sample_archive_records.mdb');
form.append('sheetOrTable', '${effectiveTable}');
form.append('legacyFont', '${legacyFont}');
form.append('mode', '${mode}');
form.append('namingPattern', '${namingPattern}');
form.append('directoryStructure', '${directoryStructure}');${
      directoryStructure === 'custom'
        ? `\nform.append('directoryPattern', '${directoryPattern}');`
        : ''
    }
form.append('outputFormats', '${effectiveFormats}');
form.append('columnMappings', JSON.stringify(${mappingsJson}));

const created = await fetch(\`\${BASE}/api/jobs\`, { method: 'POST', body: form }).then((r) => r.json());
const logs = await fetch(\`\${BASE}/api/jobs/\${created.id}/logs?format=json\`).then((r) => r.json());
console.log('Batch Job:', created.id, 'Log entries:', logs.totalEntries);`;

    return { curl, json, python, node };
  }, [
    baseUrl,
    directoryPattern,
    directoryStructure,
    effectiveFormats,
    effectiveTable,
    legacyFont,
    mode,
    namingPattern,
    outputFormats,
    sampleMappings,
  ]);

  const handleCopy = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleDownloadOpenApi = async () => {
    try {
      const resp = await fetch('/api/openapi.json');
      if (!resp.ok) return;
      const blob = await resp.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'hexatome-openapi.json';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch {
      // ignore
    }
  };

  return (
    <section
      data-testid="pipeline-integration-guide"
      aria-label="Pipeline Integration Guide"
      className="bg-white dark:bg-[#191C1A] border border-[#E0E3DC] dark:border-[#2D322E] rounded-md p-5 space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <BookOpen className="w-4 h-4 text-[#1B5E3F] dark:text-[#3A9668]" aria-hidden="true" />
          <h2 className="text-sm font-semibold text-[#181B18] dark:text-[#ECEEEB]">
            Pipeline Integration Guide (Local REST API)
          </h2>
          <span className="text-[11px] font-mono px-1.5 py-0.5 rounded-xs bg-[#F1F2EE] dark:bg-[#222623] text-[#525A54] dark:text-[#9CA59E]">
            Live config synced
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleDownloadOpenApi}
            className="inline-flex items-center gap-1 h-8 px-2.5 text-[11px] font-medium rounded-xs border border-[#E0E3DC] dark:border-[#2D322E] bg-[#F8F8F6] dark:bg-[#121413] hover:border-[#1B5E3F]"
          >
            <Download className="w-3 h-3" aria-hidden="true" />
            OpenAPI JSON
          </button>
          <a
            href="/api/agent/skill"
            download="ANTIGRAVITY_SKILL.md"
            className="inline-flex items-center gap-1 h-8 px-2.5 text-[11px] font-medium rounded-xs border border-[#E0E3DC] dark:border-[#2D322E] bg-[#F8F8F6] dark:bg-[#121413] hover:border-[#1B5E3F]"
          >
            <Download className="w-3 h-3" aria-hidden="true" />
            ANTIGRAVITY_SKILL.md
          </a>
          <button
            type="button"
            data-testid="toggle-integration-guide"
            onClick={() => setExpanded((v) => !v)}
            aria-expanded={expanded}
            className="inline-flex items-center gap-1 h-8 px-2.5 text-[11px] font-medium rounded-xs border border-[#E0E3DC] dark:border-[#2D322E] hover:border-[#1B5E3F]"
          >
            {expanded ? (
              <>
                <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
                Collapse
              </>
            ) : (
              <>
                <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                Expand Guide
              </>
            )}
          </button>
        </div>
      </div>

      {expanded && (
        <div className="space-y-4 pt-1">
          <p className="text-xs text-[#525A54] dark:text-[#9CA59E] max-w-4xl leading-relaxed">
            External hospital systems, Python/Node ETL pipelines, and automation agents can invoke Hexatom deterministically over the local REST API at{' '}
            <span className="font-mono text-[#181B18] dark:text-[#ECEEEB]">{baseUrl}</span>. All conversions execute locally in read-only memory with zero external network calls, and the payloads below automatically mirror your active schema mappings and output directory settings.
          </p>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            {/* Left: Endpoint Contract Reference Table (5 cols) */}
            <div className="lg:col-span-5 space-y-2">
              <div className="text-xs font-semibold text-[#181B18] dark:text-[#ECEEEB]">
                Batch &amp; Conversion Endpoints
              </div>
              <div className="overflow-x-auto border border-[#E0E3DC] dark:border-[#2D322E] rounded-sm">
                <table className="w-full text-[11px] text-left border-collapse">
                  <thead className="bg-[#F1F2EE] dark:bg-[#222623] text-[#525A54] dark:text-[#9CA59E]">
                    <tr>
                      <th className="px-2.5 py-1.5 font-medium">Route</th>
                      <th className="px-2.5 py-1.5 font-medium">Purpose</th>
                    </tr>
                  </thead>
                  <tbody>
                    {API_ENDPOINTS.map((ep) => (
                      <tr
                        key={`${ep.method}-${ep.path}`}
                        className="border-t border-[#E0E3DC] dark:border-[#2D322E]"
                      >
                        <td className="px-2.5 py-1.5 font-mono whitespace-nowrap align-top">
                          <span
                            className={`inline-block w-10 font-semibold ${
                              ep.method === 'POST'
                                ? 'text-[#1B5E3F] dark:text-[#48B07E]'
                                : 'text-[#525A54] dark:text-[#9CA59E]'
                            }`}
                          >
                            {ep.method}
                          </span>
                          <span className="text-[#181B18] dark:text-[#ECEEEB]">{ep.path}</span>
                        </td>
                        <td className="px-2.5 py-1.5 text-[#525A54] dark:text-[#9CA59E]">
                          {ep.purpose}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Right: Live Example Request Payloads & Response Contract (7 cols) */}
            <div className="lg:col-span-7 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div
                  className="inline-flex items-center gap-1 p-0.5 rounded-xs bg-[#F1F2EE] dark:bg-[#222623] border border-[#E0E3DC] dark:border-[#2D322E]"
                  role="tablist"
                  aria-label="Integration code example language"
                >
                  {(
                    [
                      { id: 'curl', label: 'cURL Batch' },
                      { id: 'json', label: 'JSON Payload' },
                      { id: 'python', label: 'Python' },
                      { id: 'node', label: 'Node.js' },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={activeTab === tab.id}
                      data-testid={`guide-tab-${tab.id}`}
                      onClick={() => setActiveTab(tab.id)}
                      className={`h-7 px-2.5 text-[11px] font-medium rounded-xs transition-colors ${
                        activeTab === tab.id
                          ? 'bg-white dark:bg-[#191C1A] text-[#181B18] dark:text-[#ECEEEB]'
                          : 'text-[#525A54] dark:text-[#9CA59E] hover:text-[#181B18]'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  data-testid="copy-guide-snippet"
                  onClick={() => handleCopy(activeTab, snippets[activeTab])}
                  className="inline-flex items-center gap-1 h-8 px-2.5 text-[11px] font-medium rounded-xs border border-[#E0E3DC] dark:border-[#2D322E] bg-[#F8F8F6] dark:bg-[#121413] hover:border-[#1B5E3F]"
                >
                  {copiedKey === activeTab ? (
                    <>
                      <Check className="w-3 h-3 text-[#1B6B46] dark:text-[#48B07E]" aria-hidden="true" />
                      Copied Snippet
                    </>
                  ) : (
                    <>
                      <Copy className="w-3 h-3" aria-hidden="true" />
                      Copy Snippet
                    </>
                  )}
                </button>
              </div>

              <pre
                data-testid="guide-code-block"
                className="p-3 rounded-xs border border-[#2A302B] bg-[#141715] text-[#DCE1DC] font-mono text-[11px] leading-relaxed overflow-x-auto max-h-[290px]"
              >
                <code>{snippets[activeTab]}</code>
              </pre>

              <div className="flex items-start gap-2 p-2.5 rounded-xs border border-[#E0E3DC] dark:border-[#2D322E] bg-[#F8F8F6] dark:bg-[#121413] text-[11px] text-[#525A54] dark:text-[#9CA59E]">
                <Code2 className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#1B5E3F] dark:text-[#48B07E]" aria-hidden="true" />
                <span>
                  <strong className="font-medium text-[#181B18] dark:text-[#ECEEEB]">
                    Response contract:
                  </strong>{' '}
                  <span className="font-mono">POST /api/jobs</span> returns HTTP <span className="font-mono">202 Accepted</span> with{' '}
                  <span className="font-mono">{`{ id, status, totalFiles, outputConfig, files[] }`}</span>. Poll{' '}
                  <span className="font-mono">GET /api/jobs/:id</span> until{' '}
                  <span className="font-mono">status === "completed"</span>, inspect <span className="font-mono">/logs?stream=stderr</span> for any per-record warnings, then pull outputs from <span className="font-mono">/results?format=zip</span>.
                </span>
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
