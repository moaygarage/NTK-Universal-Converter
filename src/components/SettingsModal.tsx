import type { CleanupPolicySpec, HwAccelMode, WorkbenchSettings } from '../core/types';
import type { BatchStorageSummary } from '../core/cleanup';
import { BROWSER_DELETE_SCOPE_NOTICE } from '../core/cleanup';
import { formatBytes } from '../core/compiler';
import { Cpu, FolderOutput, HardDrive, Layers, Trash2, X } from 'lucide-react';

interface SettingsModalProps {
  open: boolean;
  settings: WorkbenchSettings;
  storageSummary: BatchStorageSummary;
  onChange: (next: WorkbenchSettings) => void;
  onPurgeTempCache: () => void;
  onClose: () => void;
}

export function SettingsModal({
  open,
  settings,
  storageSummary,
  onChange,
  onPurgeTempCache,
  onClose,
}: SettingsModalProps) {
  if (!open) return null;

  const updatePolicy = (patch: Partial<CleanupPolicySpec>) => {
    onChange({
      ...settings,
      cleanupPolicy: {
        ...settings.cleanupPolicy,
        ...patch,
      },
    });
  };

  const policy = settings.cleanupPolicy;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-xs"
    >
      <div className="w-full max-w-xl rounded-xl bg-[#202633] border border-[#343f54] shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#2e3749]">
          <div>
            <h2 id="settings-modal-title" className="text-base font-semibold text-white">
              Workbench Settings
            </h2>
            <p className="text-xs text-[#8d9ab0] mt-0.5">
              Defaults for Phase 1 Web ingestion, storage cleanup policy, and Phase 2 Rust export
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Settings"
            className="p-1.5 rounded-lg text-[#8d9ab0] hover:text-white hover:bg-[#2c3446] transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-5 max-h-[75vh] overflow-y-auto">
          <div className="space-y-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-[#cbd5e1]">
              <Cpu className="w-4 h-4 text-[#60a5fa]" />
              <span>Hardware &amp; Concurrency</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block space-y-1.5">
                <span className="text-xs text-[#9aa7bc]">Default Hardware Acceleration</span>
                <select
                  value={settings.defaultHwAccel}
                  onChange={(e) =>
                    onChange({ ...settings, defaultHwAccel: e.target.value as HwAccelMode })
                  }
                  className="w-full px-3 py-2 rounded-lg bg-[#161a24] border border-[#333d50] text-sm text-[#eef2f7] focus:outline-none focus:border-[#3b82f6]"
                >
                  <option value="auto">Auto Detect</option>
                  <option value="nvenc">NVENC (CUDA)</option>
                  <option value="qsv">Intel Quick Sync (QSV)</option>
                  <option value="amf">AMD AMF</option>
                  <option value="vaapi">Linux VA-API</option>
                  <option value="mediacodec">Android MediaCodec</option>
                  <option value="cpu-fallback">CPU Software Fallback</option>
                </select>
              </label>

              <label className="block space-y-1.5">
                <span className="text-xs text-[#9aa7bc]">Max Concurrent Queue Workers</span>
                <select
                  value={settings.maxConcurrentJobs}
                  onChange={(e) =>
                    onChange({ ...settings, maxConcurrentJobs: Number(e.target.value) })
                  }
                  className="w-full px-3 py-2 rounded-lg bg-[#161a24] border border-[#333d50] text-sm text-[#eef2f7] font-mono tabular-nums focus:outline-none focus:border-[#3b82f6]"
                >
                  <option value={1}>1 concurrent job</option>
                  <option value={2}>2 concurrent jobs</option>
                  <option value={3}>3 concurrent jobs</option>
                  <option value={4}>4 concurrent jobs</option>
                </select>
              </label>
            </div>
          </div>

          <div className="h-px bg-[#2d3648]" />

          {/* Auto-Clear & Storage Cleanup Policy */}
          <div className="space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#cbd5e1]">
                <HardDrive className="w-4 h-4 text-[#34d399]" />
                <span>Queue Auto-Clear &amp; Storage Cleanup Policy</span>
              </div>
              <button
                type="button"
                disabled={storageSummary.tempRefCount === 0}
                onClick={onPurgeTempCache}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium bg-[#252c3b] border border-[#384357] text-[#dce4f0] hover:border-[#34d399]/60 hover:text-white disabled:opacity-40 cursor-pointer"
              >
                <Trash2 className="w-3 h-3 text-[#34d399]" />
                Purge Temp/Cache
              </button>
            </div>

            <div className="rounded-lg bg-[#161a24] border border-[#2c3547] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="text-[#9aa7bc] font-mono tabular-nums">
                Staged Temp:{' '}
                <span className="text-[#eef2f7]">{formatBytes(storageSummary.tempBytes)}</span>
                <span className="mx-2 text-[#465269]">·</span>
                Outputs:{' '}
                <span className="text-[#93c5fd]">{formatBytes(storageSummary.outputBytes)}</span>
              </div>
              <span className="text-[11px] text-[#7f8ca3] font-mono">
                Budget cap: {policy.maxStorageMb} MB
              </span>
            </div>

            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <span className="text-xs font-medium text-[#e2e8f0] block">
                    Auto-Clear Completed Jobs
                  </span>
                  <span className="text-[11px] text-[#8593ab]">
                    Remove finished jobs from the active queue after the selected delay
                  </span>
                </div>

                <div className="flex items-center gap-3 shrink-0">
                  <select
                    aria-label="Auto-clear delay"
                    disabled={!policy.autoClearCompleted}
                    value={policy.autoClearDelaySec}
                    onChange={(e) => updatePolicy({ autoClearDelaySec: Number(e.target.value) })}
                    className="px-2.5 py-1.5 rounded-lg bg-[#161a24] border border-[#333d50] text-xs text-[#eef2f7] font-mono disabled:opacity-40"
                  >
                    <option value={0}>Immediately (0s)</option>
                    <option value={5}>After 5 sec</option>
                    <option value={15}>After 15 sec</option>
                    <option value={30}>After 30 sec</option>
                    <option value={60}>After 60 sec</option>
                  </select>
                  <input
                    type="checkbox"
                    aria-label="Auto-clear completed jobs"
                    checked={policy.autoClearCompleted}
                    onChange={(e) => updatePolicy({ autoClearCompleted: e.target.checked })}
                    className="w-4 h-4 accent-[#3b82f6] rounded cursor-pointer"
                  />
                </div>
              </div>

              <label className="flex items-center justify-between gap-3 cursor-pointer">
                <div>
                  <span className="text-xs font-medium text-[#e2e8f0] block">
                    Auto-Clear Failed Jobs
                  </span>
                  <span className="text-[11px] text-[#8593ab]">
                    Automatically clear failed items after the configured delay
                  </span>
                </div>
                <input
                  type="checkbox"
                  aria-label="Auto-clear failed jobs"
                  checked={policy.autoClearFailed}
                  onChange={(e) => updatePolicy({ autoClearFailed: e.target.checked })}
                  className="w-4 h-4 accent-[#3b82f6] rounded cursor-pointer"
                />
              </label>

              <label className="flex items-center justify-between gap-3 cursor-pointer">
                <div>
                  <span className="text-xs font-medium text-[#e2e8f0] block">
                    Auto-Cleanup Temporary &amp; Cached Media
                  </span>
                  <span className="text-[11px] text-[#8593ab]">
                    Purge finished temp/chunk files automatically without touching active jobs
                  </span>
                </div>
                <input
                  type="checkbox"
                  aria-label="Auto-cleanup temporary files"
                  checked={policy.autoCleanupTempFiles}
                  onChange={(e) => updatePolicy({ autoCleanupTempFiles: e.target.checked })}
                  className="w-4 h-4 accent-[#3b82f6] rounded cursor-pointer"
                />
              </label>

              <label className="flex items-center justify-between gap-3 cursor-pointer">
                <div>
                  <span className="text-xs font-medium text-[#e2e8f0] block">
                    Retain Converted Outputs
                  </span>
                  <span className="text-[11px] text-[#8593ab]">
                    Keep generated outputs during auto-clear unless explicitly deleted with files
                  </span>
                </div>
                <input
                  type="checkbox"
                  aria-label="Retain converted outputs"
                  checked={policy.retainOutputs}
                  onChange={(e) => updatePolicy({ retainOutputs: e.target.checked })}
                  className="w-4 h-4 accent-[#3b82f6] rounded cursor-pointer"
                />
              </label>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <label className="block space-y-1">
                  <span className="text-xs text-[#9aa7bc]">Max Temp File Age (hours)</span>
                  <input
                    type="number"
                    aria-label="Max Temp Age Hours"
                    min={1}
                    max={720}
                    value={policy.maxTempAgeHours}
                    onChange={(e) =>
                      updatePolicy({ maxTempAgeHours: Math.max(1, Number(e.target.value) || 24) })
                    }
                    className="w-full px-3 py-1.5 rounded-lg bg-[#161a24] border border-[#333d50] text-xs text-[#eef2f7] font-mono tabular-nums focus:outline-none focus:border-[#3b82f6]"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-xs text-[#9aa7bc]">Max Cache Budget (MB)</span>
                  <input
                    type="number"
                    aria-label="Max Cache Storage MB"
                    min={32}
                    max={102400}
                    step={64}
                    value={policy.maxStorageMb}
                    onChange={(e) =>
                      updatePolicy({ maxStorageMb: Math.max(32, Number(e.target.value) || 512) })
                    }
                    className="w-full px-3 py-1.5 rounded-lg bg-[#161a24] border border-[#333d50] text-xs text-[#eef2f7] font-mono tabular-nums focus:outline-none focus:border-[#3b82f6]"
                  />
                </label>
              </div>

              <p className="text-[11px] text-[#7f8ca3] leading-relaxed pt-1">
                {BROWSER_DELETE_SCOPE_NOTICE}
              </p>
            </div>
          </div>

          <div className="h-px bg-[#2d3648]" />

          <div className="space-y-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-[#cbd5e1]">
              <FolderOutput className="w-4 h-4 text-[#60a5fa]" />
              <span>Output Naming &amp; Destination Rules</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block space-y-1.5">
                <span className="text-xs text-[#9aa7bc]">Output Filename Template</span>
                <select
                  value={settings.outputNamingPattern}
                  onChange={(e) =>
                    onChange({
                      ...settings,
                      outputNamingPattern: e.target.value as WorkbenchSettings['outputNamingPattern'],
                    })
                  }
                  className="w-full px-3 py-2 rounded-lg bg-[#161a24] border border-[#333d50] text-sm text-[#eef2f7] font-mono focus:outline-none focus:border-[#3b82f6]"
                >
                  <option value="{name}_{preset}.{ext}">{'{name}_{preset}.{ext}'}</option>
                  <option value="{name}_converted.{ext}">{'{name}_converted.{ext}'}</option>
                  <option value="{name}.{ext}">{'{name}.{ext}'}</option>
                </select>
              </label>

              <label className="block space-y-1.5">
                <span className="text-xs text-[#9aa7bc]">Default Destination Directory</span>
                <input
                  type="text"
                  value={settings.destinationDir}
                  onChange={(e) => onChange({ ...settings, destinationDir: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg bg-[#161a24] border border-[#333d50] text-sm text-[#eef2f7] font-mono focus:outline-none focus:border-[#3b82f6]"
                />
              </label>
            </div>
          </div>

          <div className="h-px bg-[#2d3648]" />

          <div className="space-y-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-[#cbd5e1]">
              <Layers className="w-4 h-4 text-[#60a5fa]" />
              <span>Phase 2 Native Rust Target Profile</span>
            </div>

            <label className="block space-y-1.5">
              <span className="text-xs text-[#9aa7bc]">Antigravity / ntk-core Target Triple</span>
              <select
                value={settings.phase2TargetOs}
                onChange={(e) =>
                  onChange({
                    ...settings,
                    phase2TargetOs: e.target.value as WorkbenchSettings['phase2TargetOs'],
                  })
                }
                className="w-full px-3 py-2 rounded-lg bg-[#161a24] border border-[#333d50] text-sm text-[#eef2f7] font-mono focus:outline-none focus:border-[#3b82f6]"
              >
                <option value="windows-x86_64">windows-x86_64 (NVENC / AMF / QSV)</option>
                <option value="linux-x86_64">linux-x86_64 (VA-API / NVENC)</option>
                <option value="android-arm64">android-arm64 (MediaCodec / Vulkan)</option>
              </select>
            </label>

            <label className="flex items-center justify-between gap-3 pt-1 cursor-pointer">
              <div>
                <span className="text-sm text-[#e2e8f0] block">Auto-run Pre-Flight Probe on Drop</span>
                <span className="text-xs text-[#8d9ab0]">
                  Inspect container, HDR metadata, and audio streams immediately on file ingest
                </span>
              </div>
              <input
                type="checkbox"
                checked={settings.autoAnalyzeOnDrop}
                onChange={(e) => onChange({ ...settings, autoAnalyzeOnDrop: e.target.checked })}
                className="w-4 h-4 accent-[#3b82f6] rounded cursor-pointer"
              />
            </label>
          </div>
        </div>

        <div className="flex items-center justify-end px-5 py-3.5 bg-[#191e29] border-t border-[#2d3648]">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg text-xs font-semibold bg-[#3b82f6] hover:bg-[#2563eb] text-white transition-colors cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
