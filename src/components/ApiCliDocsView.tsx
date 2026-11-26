import React, { useEffect, useState } from 'react';
import { Check, Copy, Download, ExternalLink } from 'lucide-react';
import { UI_COPY, type UiLang } from '../i18n';
import { fetchFormats } from '../services/api';

interface Props {
  lang: UiLang;
}

const CODE_SNIPPETS = {
  antigravity: `// 1. Add Hexatom as an MCP Tool Server in Antigravity:
{
  "mcpServers": {
    "hexatome-converter": {
      "command": "npx",
      "args": ["tsx", "agent-tools/hexatome-mcp-server.ts"],
      "cwd": "<ABSOLUTE_PATH_TO_THIS_REPO>"
    }
  }
}

// 2. Give Antigravity this exact task prompt:
// "Read agent-tools/ANTIGRAVITY_SKILL.md. Use hexatome_inspect_file on
//  sample_archive_records.mdb to inspect all visit tables and columns,
//  then run hexatome_convert_mdb_or_table in strict mode to export
//  cleaned UTF-8 CSV + audit_report.json without modifying the .mdb."`,
  cli: `# 1. Inspect tables & row counts inside a 100,000+ row Access .mdb file (Read-Only)
npm run cli -- ./sample_archive_records.mdb --inspect

# 2. Convert clinic visits table with custom naming, folder layout & multi-format ZIP bundle
npm run cli -- ./sample_archive_records.mdb \\
  --table Visits \\
  --id-column VisitID \\
  --column Treatment,Notes \\
  --profile auto \\
  --mode strict \\
  --naming-pattern "{date}_{stem}_{table}.{ext}" \\
  --dir-structure by_format \\
  --formats csv,json,txt \\
  --format zip \\
  --output ./recovered_visits_bundle.zip

# 3. Single RTF prescription to clean Unicode TXT
npm run cli -- ./prescription.rtf --output ./cleaned.txt`,
  python: `from hexatome_converter import convert_text

result = convert_text(
    source=raw_rtf_or_legacy_text,
    source_format="auto",
    legacy_font="auto",
    mode="strict",
)
print(result.text)
print(result.status, result.metadata["sourceSha256"])`,
  js: `const resp = await fetch('http://127.0.0.1:3000/api/convert/text', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ source: rawRtf, legacyFont: 'auto', mode: 'strict' }),
});
const data = await resp.json();
console.log(data.convertedText, data.warnings);`,
  curl: `curl -X POST http://127.0.0.1:3000/api/convert/text \\
  -H "Content-Type: application/json" \\
  -d '{
    "source": "{\\\\rtf1\\\\ansi{\\\\fonttbl{\\\\f0 MS Sans Serif;}{\\\\f3 DevLys 020;}}\\\\f0 TAB THYROX-25 \\\\f3 lqcg esa [kkyh isV}",
    "mode": "strict"
  }'`,
};

export const ApiCliDocsView: React.FC<Props> = ({ lang }) => {
  const t = UI_COPY[lang];
  const [activeTab, setActiveTab] = useState<'antigravity' | 'cli' | 'python' | 'js' | 'curl'>('antigravity');
  const [copied, setCopied] = useState(false);
  const [formats, setFormats] = useState<{
    supported: Array<{ ext: string; label: string; preservesFontRuns: boolean; mode: string }>;
    unsupportedWithHonestStatus: Array<{ ext: string; reason: string }>;
  } | null>(null);

  useEffect(() => {
    fetchFormats().then(setFormats).catch(() => {});
  }, []);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(CODE_SNIPPETS[activeTab]);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {}
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-xl font-semibold text-[#181B18] dark:text-[#ECEEEB]">
            {t.docsHeading}
          </h1>
          <p className="text-sm text-[#525A54] dark:text-[#9CA59E] max-w-3xl">
            One authoritative deterministic engine powers the web workbench, local REST API, CLI, Python SDK, and Antigravity MCP server. Hand <span className="font-mono">ANTIGRAVITY_SKILL.md</span> to Antigravity so it can inspect and convert 100,000+ row <span className="font-mono">.mdb</span> databases safely without touching source files.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <a
            href="/api/agent/skill"
            className="inline-flex items-center gap-1.5 h-10 px-3.5 text-xs font-medium rounded-md bg-[#1B5E3F] hover:bg-[#144830] dark:bg-[#3A9668] text-white"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            Download ANTIGRAVITY_SKILL.md
          </a>
          <a
            href="/api/agent/manifest"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 h-10 px-3.5 text-xs font-medium rounded-md border border-[#E0E3DC] dark:border-[#2D322E] bg-white dark:bg-[#191C1A] hover:border-[#1B5E3F]"
          >
            <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
            Agent Tool Manifest
          </a>
          <a
            href="/api/openapi.json"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 h-10 px-3.5 text-xs font-medium rounded-md border border-[#E0E3DC] dark:border-[#2D322E] bg-white dark:bg-[#191C1A] hover:border-[#1B5E3F]"
          >
            <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
            OpenAPI 3.1
          </a>
        </div>
      </div>

      {/* Integration Recipes */}
      <section className="bg-white dark:bg-[#191C1A] border border-[#E0E3DC] dark:border-[#2D322E] rounded-md p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1 p-1 bg-[#F1F2EE] dark:bg-[#222623] rounded-sm">
            {(
              [
                ['antigravity', 'Antigravity & MCP'],
                ['cli', 'CLI (.mdb / 100k+)'],
                ['python', 'Python SDK'],
                ['js', 'JavaScript'],
                ['curl', 'cURL'],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setActiveTab(k)}
                className={`h-8 px-3 text-xs font-medium rounded-sm transition-colors ${
                  activeTab === k
                    ? 'bg-white dark:bg-[#191C1A] text-[#181B18] dark:text-[#ECEEEB]'
                    : 'text-[#525A54] dark:text-[#9CA59E]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1.5 h-8 px-2.5 text-xs rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] hover:border-[#1B5E3F]"
          >
            {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            {copied ? 'Copied' : 'Copy snippet'}
          </button>
        </div>

        <pre className="p-4 rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] bg-[#F8F8F6] dark:bg-[#121413] text-xs font-mono overflow-x-auto leading-relaxed">
          {CODE_SNIPPETS[activeTab]}
        </pre>
      </section>

      {/* Supported vs Explicitly Unsupported Format Matrix */}
      {formats && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <section className="bg-white dark:bg-[#191C1A] border border-[#E0E3DC] dark:border-[#2D322E] rounded-md p-5 space-y-3">
            <h2 className="text-sm font-semibold text-[#181B18] dark:text-[#ECEEEB]">
              Supported Formats ({formats.supported.length})
            </h2>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left border-collapse">
                <thead className="text-[#525A54] dark:text-[#9CA59E] border-b border-[#E0E3DC] dark:border-[#2D322E]">
                  <tr>
                    <th className="py-2 pr-3 font-medium">Ext</th>
                    <th className="py-2 pr-3 font-medium">Format</th>
                    <th className="py-2 font-medium">Extraction Mode</th>
                  </tr>
                </thead>
                <tbody>
                  {formats.supported.map((f) => (
                    <tr key={f.ext} className="border-b last:border-b-0 border-[#E0E3DC]/60 dark:border-[#2D322E]/60">
                      <td className="py-2 pr-3 font-mono">{f.ext}</td>
                      <td className="py-2 pr-3">{f.label}</td>
                      <td className="py-2 text-[#525A54] dark:text-[#9CA59E]">
                        {f.preservesFontRuns ? 'Font-Run Preserved' : f.mode}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="bg-white dark:bg-[#191C1A] border border-[#E0E3DC] dark:border-[#2D322E] rounded-md p-5 space-y-3">
            <h2 className="text-sm font-semibold text-[#181B18] dark:text-[#ECEEEB]">
              Explicitly Unsupported Containers (Honest Policy)
            </h2>
            <p className="text-xs text-[#525A54] dark:text-[#9CA59E]">
              Hexatom refuses to blindly run TextDecoder on legacy binary Word documents or pretend scanned PDFs are verified original text.
            </p>
            <ul className="space-y-3 text-xs pt-1">
              {formats.unsupportedWithHonestStatus.map((u) => (
                <li key={u.ext} className="pb-2.5 border-b last:border-b-0 border-[#E0E3DC] dark:border-[#2D322E]">
                  <div className="font-mono font-semibold text-[#B42318] dark:text-[#F06A60]">{u.ext}</div>
                  <p className="text-[#525A54] dark:text-[#9CA59E] mt-0.5">{u.reason}</p>
                </li>
              ))}
            </ul>
          </section>
        </div>
      )}
    </div>
  );
};
