import React, { useRef, useState } from 'react';
import type {
  ConversionJobState,
  CustomUserPreset,
  PresetId,
  WatchFolderRule,
} from '../core/types';
import { PRESET_DEFINITIONS } from '../core/presets';
import {
  BookmarkPlus,
  ChevronDown,
  ChevronRight,
  Download,
  FolderSync,
  Plus,
  Trash2,
  Upload,
} from 'lucide-react';

interface AutomationPanelsProps {
  selectedJob: ConversionJobState | null;
  customPresets: CustomUserPreset[];
  watchFolderRules: WatchFolderRule[];
  onSaveCustomPreset: (name: string, description: string) => void;
  onApplyCustomPreset: (presetId: string) => void;
  onDeleteCustomPreset: (presetId: string) => void;
  onExportCustomPresets: () => void;
  onImportCustomPresets: (rawJson: string) => void;
  onAddWatchRule: (rule: Omit<WatchFolderRule, 'id'>) => void;
  onToggleWatchRule: (ruleId: string) => void;
  onDeleteWatchRule: (ruleId: string) => void;
}

const inputClasses =
  'w-full px-3 py-2 rounded-lg bg-[#161a24] border border-[#333d50] text-xs text-[#eef2f7] font-mono focus:outline-none focus:border-[#3b82f6] transition-colors';

const selectClasses =
  'w-full px-3 py-2 rounded-lg bg-[#161a24] border border-[#333d50] text-xs text-[#eef2f7] focus:outline-none focus:border-[#3b82f6] transition-colors';

export function AutomationPanels({
  selectedJob,
  customPresets,
  watchFolderRules,
  onSaveCustomPreset,
  onApplyCustomPreset,
  onDeleteCustomPreset,
  onExportCustomPresets,
  onImportCustomPresets,
  onAddWatchRule,
  onToggleWatchRule,
  onDeleteWatchRule,
}: AutomationPanelsProps) {
  const [presetsOpen, setPresetsOpen] = useState(false);
  const [watchOpen, setWatchOpen] = useState(false);

  const [presetName, setPresetName] = useState('');
  const [presetDesc, setPresetDesc] = useState('');
  const importInputRef = useRef<HTMLInputElement>(null);

  const [ruleName, setRuleName] = useState('');
  const [watchDir, setWatchDir] = useState('~/Downloads/NTK_Inbox');
  const [outputDir, setOutputDir] = useState('~/NTK_Exports/Auto');
  const [fileGlob, setFileGlob] = useState('*.{mp4,mov,mkv,webm}');
  const [targetPresetId, setTargetPresetId] = useState<PresetId>('best-universal-video');
  const [deleteSource, setDeleteSource] = useState(false);

  const handleSavePresetSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedJob) return;
    const trimmed = presetName.trim();
    if (!trimmed) return;
    onSaveCustomPreset(trimmed, presetDesc.trim());
    setPresetName('');
    setPresetDesc('');
  };

  const handleAddRuleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!watchDir.trim()) return;
    onAddWatchRule({
      name: ruleName.trim() || `Watch ${watchDir.split('/').pop() || 'Folder'}`,
      watchDir: watchDir.trim(),
      outputDir: outputDir.trim() || '~/NTK_Exports',
      fileGlob: fileGlob.trim() || '*.*',
      targetPresetId,
      customPresetId: null,
      deleteSourceOnSuccess: deleteSource,
      enabled: true,
    });
    setRuleName('');
  };

  return (
    <div className="space-y-4">
      {/* Custom User Presets (Save / Apply / Import / Export JSON) */}
      <div className="rounded-xl bg-[#212734] border border-[#313a4d] overflow-hidden">
        <button
          type="button"
          onClick={() => setPresetsOpen((o) => !o)}
          aria-expanded={presetsOpen}
          className="w-full flex items-center justify-between px-4 py-3 text-left hover:bg-[#262d3c] transition-colors cursor-pointer"
        >
          <div className="flex items-center gap-2">
            {presetsOpen ? (
              <ChevronDown className="w-4 h-4 text-[#8d9ab0]" />
            ) : (
              <ChevronRight className="w-4 h-4 text-[#8d9ab0]" />
            )}
            <BookmarkPlus className="w-4 h-4 text-[#60a5fa]" />
            <span className="text-sm font-semibold text-[#eef2f7]">
              Custom User Presets (Save / Import / Export)
            </span>
          </div>
          <span className="text-[11px] font-mono text-[#8d9ab0] tabular-nums">
            {customPresets.length} saved
          </span>
        </button>

        {presetsOpen && (
          <div className="px-4 pb-4 pt-2 space-y-3.5 border-t border-[#2c3446]">
            <input
              ref={importInputRef}
              type="file"
              accept=".json,application/json"
              className="hidden"
              aria-label="Import custom presets JSON file"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                if (file) {
                  const text = await file.text();
                  onImportCustomPresets(text);
                  e.target.value = '';
                }
              }}
            />

            <form
              onSubmit={handleSavePresetSubmit}
              className="grid grid-cols-1 md:grid-cols-12 gap-2 items-end"
            >
              <label className="md:col-span-5 block space-y-1">
                <span className="text-[11px] text-[#9aa7bc]">Preset Name</span>
                <input
                  type="text"
                  aria-label="Custom Preset Name"
                  placeholder="e.g. YouTube 4K Archival"
                  value={presetName}
                  onChange={(e) => setPresetName(e.target.value)}
                  className={inputClasses}
                />
              </label>
              <label className="md:col-span-4 block space-y-1">
                <span className="text-[11px] text-[#9aa7bc]">Note (optional)</span>
                <input
                  type="text"
                  aria-label="Custom Preset Description"
                  placeholder="HEVC 10-bit + -14 LUFS"
                  value={presetDesc}
                  onChange={(e) => setPresetDesc(e.target.value)}
                  className={inputClasses}
                />
              </label>
              <div className="md:col-span-3 flex gap-1.5">
                <button
                  type="submit"
                  disabled={!selectedJob || !presetName.trim()}
                  className="flex-1 inline-flex items-center justify-center gap-1 px-3 py-2 rounded-lg text-xs font-semibold bg-[#3b82f6] hover:bg-[#2563eb] text-white disabled:opacity-40 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Save
                </button>
              </div>
            </form>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <span className="text-[11px] text-[#8593ab]">
                Persisted locally and included in AST v2.0.0 exports
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => importInputRef.current?.click()}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs bg-[#161a24] border border-[#333d50] text-[#dce4f0] hover:border-[#4b5873] cursor-pointer"
                >
                  <Upload className="w-3 h-3" />
                  Import JSON
                </button>
                <button
                  type="button"
                  disabled={customPresets.length === 0}
                  onClick={onExportCustomPresets}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs bg-[#161a24] border border-[#333d50] text-[#dce4f0] hover:border-[#4b5873] disabled:opacity-40 cursor-pointer"
                >
                  <Download className="w-3 h-3" />
                  Export JSON
                </button>
              </div>
            </div>

            {customPresets.length > 0 && (
              <div className="space-y-1.5 pt-1">
                {customPresets.map((preset) => (
                  <div
                    key={preset.id}
                    className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[#161a24] border border-[#2c3446]"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-[#eef2f7] truncate">
                        {preset.name}
                      </div>
                      <div className="text-[11px] font-mono text-[#8d9ab0] truncate">
                        .{preset.container} · {preset.video.codec} · {preset.description}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        disabled={!selectedJob}
                        onClick={() => onApplyCustomPreset(preset.id)}
                        className="px-2.5 py-1 rounded-md text-xs font-semibold bg-[#253652] border border-[#3b82f6]/45 text-[#dbeafe] hover:bg-[#2c4266] disabled:opacity-40 cursor-pointer"
                      >
                        Apply
                      </button>
                      <button
                        type="button"
                        aria-label={`Delete custom preset ${preset.name}`}
                        onClick={() => onDeleteCustomPreset(preset.id)}
                        className="p-1.5 rounded-md text-[#9aa7bc] hover:text-[#fca5a5] hover:bg-[#2e181d] cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Watch-Folder Automation Rules */}
      <div className="rounded-xl bg-[#212734] border border-[#313a4d] overflow-hidden">
        <button
          type="button"
          onClick={() => setWatchOpen((o) => !o)}
          aria-expanded={watchOpen}
          className="w-full flex items-center justify-between px-4 py-3 text-left hover:bg-[#262d3c] transition-colors cursor-pointer"
        >
          <div className="flex items-center gap-2">
            {watchOpen ? (
              <ChevronDown className="w-4 h-4 text-[#8d9ab0]" />
            ) : (
              <ChevronRight className="w-4 h-4 text-[#8d9ab0]" />
            )}
            <FolderSync className="w-4 h-4 text-[#34d399]" />
            <span className="text-sm font-semibold text-[#eef2f7]">
              Watch-Folder Automation Rules
            </span>
          </div>
          <span className="text-[11px] font-mono text-[#8d9ab0] tabular-nums">
            {watchFolderRules.filter((r) => r.enabled).length} active
          </span>
        </button>

        {watchOpen && (
          <div className="px-4 pb-4 pt-2 space-y-3.5 border-t border-[#2c3446]">
            <p className="text-[11px] text-[#8593ab]">
              Define hot-folder rules exported in{' '}
              <code className="font-mono text-[#cbd5e1]">ntk_batch_ast_v2.json</code> for Phase 2
              native Rust daemon execution.
            </p>

            <form onSubmit={handleAddRuleSubmit} className="space-y-2.5">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                <label className="block space-y-1">
                  <span className="text-[11px] text-[#9aa7bc]">Rule Name</span>
                  <input
                    type="text"
                    aria-label="Watch Folder Rule Name"
                    placeholder="e.g. Auto-Compress Screen Recordings"
                    value={ruleName}
                    onChange={(e) => setRuleName(e.target.value)}
                    className={inputClasses}
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-[11px] text-[#9aa7bc]">File Glob Filter</span>
                  <input
                    type="text"
                    aria-label="Watch Folder File Glob"
                    value={fileGlob}
                    onChange={(e) => setFileGlob(e.target.value)}
                    className={inputClasses}
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-[11px] text-[#9aa7bc]">Watch Directory</span>
                  <input
                    type="text"
                    aria-label="Watch Directory Path"
                    value={watchDir}
                    onChange={(e) => setWatchDir(e.target.value)}
                    className={inputClasses}
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-[11px] text-[#9aa7bc]">Output Directory</span>
                  <input
                    type="text"
                    aria-label="Watch Output Directory"
                    value={outputDir}
                    onChange={(e) => setOutputDir(e.target.value)}
                    className={inputClasses}
                  />
                </label>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex flex-wrap items-center gap-3">
                  <label className="inline-flex items-center gap-2 text-xs text-[#9aa7bc]">
                    <span>Preset:</span>
                    <select
                      aria-label="Watch Folder Target Preset"
                      value={targetPresetId}
                      onChange={(e) => setTargetPresetId(e.target.value as PresetId)}
                      className={selectClasses}
                    >
                      {PRESET_DEFINITIONS.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="inline-flex items-center gap-1.5 text-xs text-[#cbd5e1] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={deleteSource}
                      onChange={(e) => setDeleteSource(e.target.checked)}
                      className="accent-[#3b82f6]"
                    />
                    <span>Archive/delete source on success</span>
                  </label>
                </div>

                <button
                  type="submit"
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#22c55e] hover:bg-[#16a34a] text-[#052e16] cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add Watch Rule
                </button>
              </div>
            </form>

            {watchFolderRules.length > 0 && (
              <div className="space-y-1.5 pt-1">
                {watchFolderRules.map((rule) => (
                  <div
                    key={rule.id}
                    className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[#161a24] border border-[#2c3446]"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-[#eef2f7] truncate">
                        {rule.name}
                      </div>
                      <div className="text-[11px] font-mono text-[#8d9ab0] truncate">
                        {rule.watchDir} ({rule.fileGlob}) → {rule.targetPresetId} → {rule.outputDir}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        role="switch"
                        aria-checked={rule.enabled}
                        aria-label={`Toggle watch rule ${rule.name}`}
                        onClick={() => onToggleWatchRule(rule.id)}
                        className={`relative w-9 h-5 rounded-full transition-colors cursor-pointer ${
                          rule.enabled ? 'bg-[#22c55e]' : 'bg-[#353f54]'
                        }`}
                      >
                        <span
                          className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white transition-transform ${
                            rule.enabled ? 'translate-x-4' : 'translate-x-0'
                          }`}
                        />
                      </button>
                      <button
                        type="button"
                        aria-label={`Delete watch rule ${rule.name}`}
                        onClick={() => onDeleteWatchRule(rule.id)}
                        className="p-1.5 rounded-md text-[#9aa7bc] hover:text-[#fca5a5] hover:bg-[#2e181d] cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
