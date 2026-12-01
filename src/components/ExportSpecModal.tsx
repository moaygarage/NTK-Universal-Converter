import { useMemo, useState } from 'react';
import type {
  ConversionJobState,
  CustomUserPreset,
  WatchFolderRule,
  WorkbenchSettings,
} from '../core/types';
import { generateRustSpec } from '../core/compiler';
import { buildGoldenFixturesV2 } from '../core/fixtures';
import { triggerBlobDownload } from '../core/probe';
import { Check, Code2, Copy, Download, FileCheck2, FileJson, X } from 'lucide-react';

interface ExportSpecModalProps {
  open: boolean;
  jobs: ConversionJobState[];
  selectedJobId: string | null;
  settings: WorkbenchSettings;
  customPresets: CustomUserPreset[];
  watchFolderRules: WatchFolderRule[];
  onClose: () => void;
}

export function ExportSpecModal({
  open,
  jobs,
  selectedJobId,
  settings,
  customPresets,
  watchFolderRules,
  onClose,
}: ExportSpecModalProps) {
  const [activeTab, setActiveTab] = useState<'json' | 'rust' | 'fixtures'>('json');
  const [scope, setScope] = useState<'selected' | 'batch'>('batch');
  const [copied, setCopied] = useState(false);

  const selectedJob = useMemo(
    () => jobs.find((j) => j.id === selectedJobId) ?? jobs[0] ?? null,
    [jobs, selectedJobId]
  );

  const jsonPayload = useMemo(() => {
    const targetJobs = scope === 'selected' && selectedJob ? [selectedJob] : jobs;
    const manifest = {
      schemaVersion: '2.0.0',
      exportedAt: new Date().toISOString(),
      phase: 'phase-1-web',
      targetRuntime: settings.phase2TargetOs,
      jobCount: targetJobs.length,
      customPresets,
      watchFolderRules,
      jobs: targetJobs,
    };
    return JSON.stringify(manifest, null, 2);
  }, [jobs, selectedJob, scope, settings.phase2TargetOs, customPresets, watchFolderRules]);

  const rustSpec = useMemo(
    () => generateRustSpec(jobs, settings.phase2TargetOs),
    [jobs, settings.phase2TargetOs]
  );

  const goldenFixturesJson = useMemo(
    () => JSON.stringify(buildGoldenFixturesV2(), null, 2),
    []
  );

  if (!open) return null;

  const activeContent =
    activeTab === 'json'
      ? jsonPayload
      : activeTab === 'rust'
      ? rustSpec
      : goldenFixturesJson;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(activeContent);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  };

  const handleDownloadJson = () => {
    const blob = new Blob([jsonPayload], { type: 'application/json;charset=utf-8' });
    const filename =
      scope === 'selected' && selectedJob
        ? `${selectedJob.id}_ast_v2.json`
        : 'ntk_batch_ast_v2.json';
    triggerBlobDownload(blob, filename);
  };

  const handleDownloadFixtures = () => {
    const blob = new Blob([goldenFixturesJson], { type: 'application/json;charset=utf-8' });
    triggerBlobDownload(blob, 'golden_fixtures_v2.json');
  };

  const handleDownloadRust = () => {
    const blob = new Blob([rustSpec], { type: 'text/plain;charset=utf-8' });
    triggerBlobDownload(blob, 'ntk_core_spec.rs');
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="export-spec-title"
      className="fixed inset-0 z-50 flex items-center justify-end bg-black/70 backdrop-blur-xs"
    >
      <div className="w-full max-w-3xl h-full bg-[#1b202b] border-l border-[#313a4d] shadow-2xl flex flex-col">
        {/* Drawer Header */}
        <div className="flex items-center justify-between gap-4 px-6 py-4 border-b border-[#2d3648]">
          <div>
            <h2 id="export-spec-title" className="text-base font-semibold text-white">
              Export AST, Golden Fixtures &amp; Rust Specification
            </h2>
            <p className="text-xs text-[#8e9bb0] mt-0.5">
              Canonical ConversionJobState (schemaVersion 2.0.0) ready for Antigravity Rust/Tauri v2 &amp; Kotlin/UniFFI
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Export Drawer"
            className="p-1.5 rounded-lg text-[#8e9bb0] hover:text-white hover:bg-[#2a3244] transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tabs & Controls */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-3 bg-[#161a24] border-b border-[#2c3446]">
          <div
            role="tablist"
            aria-label="Export Specification Format"
            className="flex flex-wrap items-center gap-1.5 p-1 rounded-lg bg-[#11151d] border border-[#2c3446]"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'json'}
              onClick={() => setActiveTab('json')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer ${
                activeTab === 'json'
                  ? 'bg-[#3b82f6] text-white'
                  : 'bg-transparent text-[#9aa7bc] hover:text-white'
              }`}
            >
              <FileJson className="w-3.5 h-3.5" />
              JSON AST (v2.0.0)
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'rust'}
              onClick={() => setActiveTab('rust')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer ${
                activeTab === 'rust'
                  ? 'bg-[#3b82f6] text-white'
                  : 'bg-transparent text-[#9aa7bc] hover:text-white'
              }`}
            >
              <Code2 className="w-3.5 h-3.5" />
              ntk_core_spec.rs
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'fixtures'}
              onClick={() => setActiveTab('fixtures')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer ${
                activeTab === 'fixtures'
                  ? 'bg-[#3b82f6] text-white'
                  : 'bg-transparent text-[#9aa7bc] hover:text-white'
              }`}
            >
              <FileCheck2 className="w-3.5 h-3.5" />
              Golden Fixtures (7)
            </button>
          </div>

          <div className="flex items-center gap-2">
            {activeTab === 'json' && (
              <select
                aria-label="Export JSON Scope"
                value={scope}
                onChange={(e) => setScope(e.target.value as 'selected' | 'batch')}
                className="px-2.5 py-1.5 rounded-lg bg-[#202634] border border-[#354055] text-xs text-[#dce4f0] focus:outline-none focus:border-[#3b82f6]"
              >
                <option value="batch">Full Batch ({jobs.length} jobs)</option>
                {selectedJob && (
                  <option value="selected">Selected Job ({selectedJob.filename})</option>
                )}
              </select>
            )}

            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-[#252c3b] border border-[#3a455a] text-[#dce4f0] hover:bg-[#2f384c] transition-colors cursor-pointer"
            >
              {copied ? (
                <>
                  <Check className="w-3.5 h-3.5 text-[#4ade80]" />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  Copy
                </>
              )}
            </button>
          </div>
        </div>

        {/* Code Body */}
        <div className="flex-1 overflow-auto p-6 bg-[#131720]">
          <pre className="text-xs font-mono text-[#c9dbf7] leading-relaxed whitespace-pre">
            {activeContent}
          </pre>
        </div>

        {/* Drawer Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-4 bg-[#181d27] border-t border-[#2d3648]">
          <span className="text-xs text-[#8d9ab0] font-mono">
            Target: {settings.phase2TargetOs} · Schema v2.0.0
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleDownloadJson}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-[#252c3b] hover:bg-[#30394d] border border-[#3d485f] text-white transition-colors cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              AST JSON
            </button>
            <button
              type="button"
              onClick={handleDownloadFixtures}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-[#252c3b] hover:bg-[#30394d] border border-[#3d485f] text-white transition-colors cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Golden Fixtures
            </button>
            <button
              type="button"
              onClick={handleDownloadRust}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-[#3b82f6] hover:bg-[#2563eb] text-white transition-colors cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              ntk_core_spec.rs
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
