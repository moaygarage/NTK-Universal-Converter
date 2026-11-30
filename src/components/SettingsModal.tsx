import type { HwAccelMode, WorkbenchSettings } from '../core/types';
import { Cpu, FolderOutput, Layers, X } from 'lucide-react';

interface SettingsModalProps {
  open: boolean;
  settings: WorkbenchSettings;
  onChange: (next: WorkbenchSettings) => void;
  onClose: () => void;
}

export function SettingsModal({ open, settings, onChange, onClose }: SettingsModalProps) {
  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-xs"
    >
      <div className="w-full max-w-lg rounded-xl bg-[#202633] border border-[#343f54] shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#2e3749]">
          <div>
            <h2 id="settings-modal-title" className="text-base font-semibold text-white">
              Workbench Settings
            </h2>
            <p className="text-xs text-[#8d9ab0] mt-0.5">
              Defaults for Phase 1 Web ingestion and Phase 2 Antigravity Rust export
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
              <span>Hardware & Concurrency</span>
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

          <div className="space-y-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-[#cbd5e1]">
              <FolderOutput className="w-4 h-4 text-[#60a5fa]" />
              <span>Output Naming & Destination Rules</span>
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
