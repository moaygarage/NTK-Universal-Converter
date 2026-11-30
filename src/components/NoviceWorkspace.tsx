import React, { useMemo, useRef, useState } from 'react';
import type {
  ContainerFormat,
  ConversionJobState,
  PresetId,
  ValidationIssue,
} from '../core/types';
import { PRESET_DEFINITIONS } from '../core/presets';
import { estimateOutputBytes, formatBytes, formatDuration } from '../core/compiler';
import { validateJobAst } from '../core/validator';
import { browserPhase1Adapter } from '../core/adapter';
import { PresetBadgeIcon } from './MediaThumb';
import {
  AlertTriangle,
  ArrowUpToLine,
  CheckCircle2,
  CloudUpload,
  Download,
  FileCheck2,
  Info,
  Pause,
  Play,
  RotateCcw,
  SlidersHorizontal,
  Terminal,
  Trash2,
  Wrench,
  X,
} from 'lucide-react';

interface NoviceWorkspaceProps {
  jobs: ConversionJobState[];
  selectedJobId: string | null;
  defaultPresetId: PresetId;
  onSelectDefaultPreset: (presetId: PresetId) => void;
  onSelectJob: (id: string) => void;
  onAddFiles: (files: FileList | File[]) => void;
  onSelectPreset: (jobId: string, presetId: PresetId) => void;
  onRequestResetPreset: (jobId: string) => void;
  onSwitchToPro: () => void;
  onQuickContainerChange: (jobId: string, container: ContainerFormat) => void;
  onApplyValidationFix: (jobId: string, issueId: string) => void;
  onStartAll: () => void;
  onPauseAll: () => void;
  onClearCompleted: () => void;
  onToggleJobRun: (jobId: string) => void;
  onMoveJobToTop: (jobId: string) => void;
  onCancelOrRemoveJob: (jobId: string) => void;
  onRetryJob: (jobId: string) => void;
  onDownloadJob: (jobId: string) => void;
  filePreviewUrls: Record<string, string>;
}

const IMAGE_DOC_FORMATS: ContainerFormat[] = [
  'webp',
  'avif',
  'png',
  'jpg',
  'gif',
  'svg',
  'pdf',
  'md',
  'txt',
];

function StatusBadge({ status }: { status: ConversionJobState['status'] }) {
  const styles: Record<ConversionJobState['status'], string> = {
    Pending: 'bg-[#2a5da8] text-[#eef5ff] border-[#3b76cc]/60',
    Analyzing: 'bg-[#1c5c75] text-[#e0f7ff] border-[#38bdf8]/40',
    Processing: 'bg-[#266e4b] text-[#e8fff3] border-[#34d399]/40',
    Paused: 'bg-[#7c4d12] text-[#fef3c7] border-[#f59e0b]/45',
    Completed: 'bg-[#1d633f] text-[#dcfce7] border-[#22c55e]/50',
    Failed: 'bg-[#7f1d1d] text-[#fee2e2] border-[#ef4444]/50',
    Cancelled: 'bg-[#363e4f] text-[#cbd5e1] border-[#4b5563]/60',
  };

  const label = status === 'Processing' ? 'Converting...' : status === 'Pending' ? 'Queued' : status;

  return (
    <span
      className={`inline-flex items-center justify-center min-w-[96px] px-3 py-1 rounded-full text-xs font-semibold border whitespace-nowrap ${styles[status]}`}
    >
      {label}
    </span>
  );
}

export function NoviceWorkspace({
  jobs,
  selectedJobId,
  defaultPresetId,
  onSelectDefaultPreset,
  onSelectJob,
  onAddFiles,
  onSelectPreset,
  onRequestResetPreset,
  onSwitchToPro,
  onQuickContainerChange,
  onApplyValidationFix,
  onStartAll,
  onPauseAll,
  onClearCompleted,
  onToggleJobRun,
  onMoveJobToTop,
  onCancelOrRemoveJob,
  onRetryJob,
  onDownloadJob,
  filePreviewUrls,
}: NoviceWorkspaceProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isDraggingOver, setIsDraggingOver] = useState(false);
  const [infoPresetId, setInfoPresetId] = useState<PresetId | null>(null);
  const [showJobLogs, setShowJobLogs] = useState(false);

  const selectedJob = useMemo(
    () => jobs.find((j) => j.id === selectedJobId) ?? jobs[0] ?? null,
    [jobs, selectedJobId]
  );

  const selectedIssues: ValidationIssue[] = useMemo(
    () => (selectedJob ? validateJobAst(selectedJob) : []),
    [selectedJob]
  );

  const batchSummary = useMemo(() => {
    let sourceTotal = 0;
    let outputTotal = 0;
    let activeCount = 0;
    let completedCount = 0;
    for (const j of jobs) {
      sourceTotal += j.probe.fileSizeBytes;
      outputTotal += estimateOutputBytes(j);
      if (j.status === 'Processing' || j.status === 'Analyzing') activeCount++;
      if (j.status === 'Completed') completedCount++;
    }
    return { sourceTotal, outputTotal, activeCount, completedCount };
  }, [jobs]);

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDraggingOver(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      onAddFiles(e.dataTransfer.files);
    }
  };

  return (
    <div className="space-y-6">
      {/* Section Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-baseline gap-3">
          <h2 className="text-xl font-semibold text-[#f1f5f9] tracking-tight">Novice View</h2>
          {selectedJob ? (
            <span className="text-xs text-[#8f9cb3]">
              Active target:{' '}
              <span className="text-[#dce4f0] font-medium font-mono">{selectedJob.filename}</span>
            </span>
          ) : (
            <span className="text-xs text-[#8f9cb3]">
              Default preset for new files:{' '}
              <span className="text-[#dce4f0] font-medium font-mono">{defaultPresetId}</span>
            </span>
          )}
        </div>
      </div>

      {/* Custom Pro Settings Active Non-Destructive Banner */}
      {selectedJob && selectedJob.presetStatus === 'custom-pro' && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-4 px-4 py-3 rounded-xl bg-[#2a2419] border border-[#d97706]/45"
        >
          <div className="flex items-start gap-3 min-w-0">
            <SlidersHorizontal className="w-4 h-4 text-[#fbbf24] mt-0.5 shrink-0" />
            <div className="text-xs sm:text-sm">
              <div className="font-semibold text-[#fde68a]">
                Custom Pro Settings Active — {selectedJob.filename}
              </div>
              <p className="text-[#d6c29a] mt-0.5">
                Pro overrides are preserved on branches:{' '}
                <span className="font-mono text-[#fef3c7]">
                  {selectedJob.customizedBranches.join(', ')}
                </span>
                . Switching modes will not delete your custom pipeline.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onSwitchToPro}
              className="px-3 py-1.5 rounded-lg text-xs font-medium bg-[#1d222e] border border-[#3a455a] text-[#e2e8f0] hover:bg-[#272e3e] transition-colors cursor-pointer"
            >
              Edit in Pro
            </button>
            <button
              type="button"
              onClick={() => onRequestResetPreset(selectedJob.id)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#d97706] hover:bg-[#b45309] text-white transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset to Preset
            </button>
          </div>
        </div>
      )}

      {/* Top Workspace: Dropzone (Left) + 6 Goal-Oriented Presets Grid (Right) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        {/* Dropzone */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDraggingOver(true);
          }}
          onDragLeave={() => setIsDraggingOver(false)}
          onDrop={handleDrop}
          className={`lg:col-span-4 rounded-xl border-2 border-dashed transition-colors flex flex-col items-center justify-center text-center p-6 min-h-[210px] ${
            isDraggingOver
              ? 'border-[#3b82f6] bg-[#1b2940]/70'
              : 'border-[#394356] bg-[#1a1f29] hover:border-[#4b5972]'
          }`}
        >
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept="video/*,audio/*,image/*,.mkv,.mov,.braw,.srt,.vtt,.ass,.pdf,.md,.txt"
            onChange={(e) => {
              if (e.target.files && e.target.files.length > 0) {
                onAddFiles(e.target.files);
                e.target.value = '';
              }
            }}
            className="hidden"
            aria-label="Upload media files"
          />

          <CloudUpload
            className={`w-11 h-11 mb-3 ${
              isDraggingOver ? 'text-[#60a5fa]' : 'text-[#8e9bb0]'
            }`}
            strokeWidth={1.6}
          />
          <p className="text-sm font-medium text-[#dce4f0]">Drag &amp; Drop Media Files Here</p>
          <p className="text-xs text-[#7f8ca3] mt-1">
            Video, Audio, Image, Subtitles, PDF &amp; Markdown
          </p>

          <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="px-4 py-2 rounded-lg text-xs font-semibold bg-[#2b3242] hover:bg-[#353e52] border border-[#424d63] text-[#f1f5f9] transition-colors cursor-pointer"
            >
              Add Files...
            </button>
          </div>
        </div>

        {/* 6 Goal-Oriented Presets Grid */}
        <div className="lg:col-span-8 grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
          {PRESET_DEFINITIONS.map((preset) => {
            const isSelected = selectedJob
              ? selectedJob.basePresetId === preset.id && selectedJob.presetStatus === 'preset'
              : defaultPresetId === preset.id;
            const isCustomizedBase =
              selectedJob?.basePresetId === preset.id && selectedJob?.presetStatus === 'custom-pro';
            const showInfo = infoPresetId === preset.id;

            return (
              <div
                key={preset.id}
                className={`relative rounded-xl border transition-all flex flex-col justify-between p-4 ${
                  isSelected
                    ? 'bg-[#232d40] border-[#4c8bf5] shadow-[0_0_0_1px_rgba(76,139,245,0.3)]'
                    : isCustomizedBase
                    ? 'bg-[#25262e] border-[#d97706]/60'
                    : 'bg-[#212632] border-[#313a4c] hover:border-[#46536b] hover:bg-[#252b38]'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      selectedJob
                        ? onSelectPreset(selectedJob.id, preset.id)
                        : onSelectDefaultPreset(preset.id)
                    }
                    className="flex items-start gap-3 text-left flex-1 min-w-0 cursor-pointer"
                  >
                    <PresetBadgeIcon presetId={preset.id} />
                    <div className="min-w-0">
                      <div className="text-[14px] font-semibold text-[#f1f5f9] leading-snug">
                        {preset.name}
                      </div>
                      <div className="text-xs text-[#95a2b8] mt-1 leading-relaxed">
                        {preset.shortSubtitle}
                      </div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setInfoPresetId(showInfo ? null : preset.id)}
                    aria-label={`Technical details for ${preset.name}`}
                    aria-expanded={showInfo}
                    className="p-1 rounded-full text-[#7f8ca3] hover:text-white hover:bg-[#2f384a] transition-colors shrink-0 cursor-pointer"
                  >
                    <Info className="w-4 h-4" />
                  </button>
                </div>

                {showInfo ? (
                  <div className="mt-3 pt-2.5 border-t border-[#313a4c] text-[11px] font-mono text-[#a7bbd8] leading-relaxed">
                    {preset.technicalSummary}
                  </div>
                ) : (
                  <div className="mt-3 pt-2 border-t border-[#2c3445]/70 flex items-center justify-between text-[11px] text-[#7f8ca3]">
                    <span>
                      {isSelected
                        ? 'Active Preset'
                        : isCustomizedBase
                        ? 'Base Preset (Customized)'
                        : 'Click to apply'}
                    </span>
                    {isSelected && <CheckCircle2 className="w-3.5 h-3.5 text-[#60a5fa]" />}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Selected Job Pre-Flight Inspection & Validation Bar */}
      {selectedJob && (
        <section
          aria-label="Pre-Flight Media Inspection"
          className="rounded-xl bg-[#1d222d] border border-[#2f384a] p-4 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-[#dce4f0]">
              <FileCheck2 className="w-4 h-4 text-[#60a5fa]" />
              <span>Pre-Flight Media Inspection</span>
              <span className="text-[#697791]" aria-hidden="true">
                ·
              </span>
              <span className="font-mono text-[#93c5fd]">{selectedJob.filename}</span>
            </div>

            <div className="flex flex-wrap items-center gap-3 text-xs text-[#95a2b8]">
              <span>
                Target:{' '}
                <strong className="font-mono text-[#e2e8f0]">.{selectedJob.container}</strong>
              </span>
              <span
                title={browserPhase1Adapter.getCapability(selectedJob).detail}
                className={`font-mono ${
                  browserPhase1Adapter.getCapability(selectedJob).mode === 'browser-native'
                    ? 'text-[#4ade80]'
                    : 'text-[#93c5fd]'
                }`}
              >
                {browserPhase1Adapter.getCapability(selectedJob).badgeLabel}
              </span>
              {selectedJob.probe.isHdr && (
                <span className="text-[#fbbf24] font-medium">
                  HDR Source ({selectedJob.probe.hdrFormat})
                </span>
              )}
              <button
                type="button"
                onClick={() => setShowJobLogs((v) => !v)}
                aria-expanded={showJobLogs}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-[#161a23] border border-[#303a4e] text-[#cbd5e1] hover:text-white hover:border-[#4b5c7a] transition-colors cursor-pointer"
              >
                <Terminal className="w-3 h-3 text-[#60a5fa]" />
                <span>Logs ({selectedJob.telemetry.logs.length})</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-3 text-xs">
            <div className="bg-[#161a23] border border-[#2a3242] rounded-lg px-3 py-2">
              <div className="text-[#7d8aa2]">Container</div>
              <div className="font-mono font-medium text-[#e6edf5] mt-0.5 uppercase">
                {selectedJob.probe.container}
              </div>
            </div>
            <div className="bg-[#161a23] border border-[#2a3242] rounded-lg px-3 py-2">
              <div className="text-[#7d8aa2]">Video Codec</div>
              <div className="font-mono font-medium text-[#e6edf5] mt-0.5 truncate">
                {selectedJob.probe.videoCodec ?? 'None'}
              </div>
            </div>
            <div className="bg-[#161a23] border border-[#2a3242] rounded-lg px-3 py-2">
              <div className="text-[#7d8aa2]">Resolution</div>
              <div className="font-mono font-medium text-[#e6edf5] mt-0.5 tabular-nums">
                {selectedJob.probe.width && selectedJob.probe.height
                  ? `${selectedJob.probe.width}×${selectedJob.probe.height}`
                  : 'N/A'}
              </div>
            </div>
            <div className="bg-[#161a23] border border-[#2a3242] rounded-lg px-3 py-2">
              <div className="text-[#7d8aa2]">Frame Rate</div>
              <div className="font-mono font-medium text-[#e6edf5] mt-0.5 tabular-nums">
                {selectedJob.probe.fps ? `${selectedJob.probe.fps} fps` : 'Static'}
              </div>
            </div>
            <div className="bg-[#161a23] border border-[#2a3242] rounded-lg px-3 py-2">
              <div className="text-[#7d8aa2]">Duration</div>
              <div className="font-mono font-medium text-[#e6edf5] mt-0.5 tabular-nums">
                {selectedJob.probe.durationSec > 0
                  ? formatDuration(selectedJob.probe.durationSec)
                  : 'Single'}
              </div>
            </div>
            <div className="bg-[#161a23] border border-[#2a3242] rounded-lg px-3 py-2">
              <div className="text-[#7d8aa2]">Audio</div>
              <div className="font-mono font-medium text-[#e6edf5] mt-0.5 truncate tabular-nums">
                {selectedJob.probe.audioCodec
                  ? `${selectedJob.probe.audioCodec} · ${selectedJob.probe.audioChannels ?? 2}ch`
                  : 'None'}
              </div>
            </div>
            <div className="bg-[#161a23] border border-[#2a3242] rounded-lg px-3 py-2">
              <div className="text-[#7d8aa2]">Color / HDR</div>
              <div className="font-mono font-medium text-[#e6edf5] mt-0.5 truncate">
                {selectedJob.probe.colorSpace}
              </div>
            </div>
            <div className="bg-[#161a23] border border-[#2a3242] rounded-lg px-3 py-2">
              <div className="text-[#7d8aa2]">Subtitles</div>
              <div className="font-mono font-medium text-[#e6edf5] mt-0.5 tabular-nums">
                {selectedJob.probe.subtitleTracks.length > 0
                  ? `${selectedJob.probe.subtitleTracks.length} track${
                      selectedJob.probe.subtitleTracks.length > 1 ? 's' : ''
                    }`
                  : 'None'}
              </div>
            </div>
          </div>

          {/* Image / Document Quick Target Format Picker & Live Preview */}
          {(selectedJob.probe.mediaKind === 'image' ||
            selectedJob.probe.mediaKind === 'document' ||
            selectedJob.probe.mediaKind === 'subtitle') && (
            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#2b3344]">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs text-[#95a2b8]">Target Format:</span>
                <div className="flex flex-wrap items-center gap-1">
                  {IMAGE_DOC_FORMATS.map((fmt) => (
                    <button
                      key={fmt}
                      type="button"
                      onClick={() => onQuickContainerChange(selectedJob.id, fmt)}
                      className={`px-2.5 py-1 rounded-md text-xs font-mono uppercase transition-colors cursor-pointer ${
                        selectedJob.container === fmt
                          ? 'bg-[#3b82f6] text-white font-semibold'
                          : 'bg-[#161a23] border border-[#2f384a] text-[#9aa7bc] hover:text-white'
                      }`}
                    >
                      .{fmt}
                    </button>
                  ))}
                </div>
              </div>
              {filePreviewUrls[selectedJob.id] && (
                <div className="flex items-center gap-2">
                  <img
                    src={filePreviewUrls[selectedJob.id]}
                    alt={`Preview of ${selectedJob.filename}`}
                    className="w-12 h-8 object-cover rounded border border-[#3a455a]"
                  />
                  <span className="text-xs text-[#95a2b8]">Live source preview ready</span>
                </div>
              )}
            </div>
          )}

          {/* Pre-Flight Validation Alerts */}
          {selectedIssues.length > 0 && (
            <div className="space-y-2 pt-1">
              {selectedIssues.map((issue) => (
                <div
                  key={issue.id}
                  className={`flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5 rounded-lg border text-xs ${
                    issue.severity === 'error'
                      ? 'bg-[#2e181d] border-[#ef4444]/45 text-[#fecaca]'
                      : 'bg-[#2c2416] border-[#f59e0b]/45 text-[#fde68a]'
                  }`}
                >
                  <div className="flex items-start gap-2.5">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    <div>
                      <span className="font-semibold">{issue.title}</span>
                      <span className="mx-1.5 opacity-60">—</span>
                      <span className="opacity-90">{issue.description}</span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onApplyValidationFix(selectedJob.id, issue.id)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md font-semibold bg-[#181d27] hover:bg-[#232b3a] border border-white/15 text-white transition-colors shrink-0 cursor-pointer"
                  >
                    <Wrench className="w-3 h-3" />
                    {issue.fixLabel}
                  </button>
                </div>
              ))}
            </div>
          )}
          {/* Collapsible Live Job Logs Panel */}
          {showJobLogs && (
            <div className="rounded-lg bg-[#131720] border border-[#2c3547] p-3 space-y-1.5">
              <div className="flex items-center justify-between text-[11px] text-[#8d9ab0]">
                <span className="font-semibold text-[#dce4f0]">
                  Live Job Execution Log — {selectedJob.filename}
                </span>
                <span className="font-mono">
                  {browserPhase1Adapter.getCapability(selectedJob).detail}
                </span>
              </div>
              <div className="max-h-36 overflow-y-auto space-y-1 font-mono text-[11px]">
                {selectedJob.telemetry.logs.length === 0 ? (
                  <div className="text-[#6f7d96]">No execution events logged yet.</div>
                ) : (
                  selectedJob.telemetry.logs.map((entry) => (
                    <div key={entry.id} className="flex items-start gap-2">
                      <span className="text-[#64748b] shrink-0 tabular-nums">
                        [{entry.timestamp}]
                      </span>
                      <span
                        className={
                          entry.level === 'error'
                            ? 'text-[#f87171]'
                            : entry.level === 'warn'
                            ? 'text-[#fbbf24]'
                            : entry.level === 'success'
                            ? 'text-[#4ade80]'
                            : 'text-[#cbd5e1]'
                        }
                      >
                        {entry.message}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </section>
      )}

      {/* Batch Conversion Queue Table (Matches Novice Screenshot Reference) */}
      <section aria-label="Batch Conversion Queue" className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold text-[#f1f5f9] tracking-tight">
            Batch Conversion Queue
          </h2>
          {jobs.length > 0 && (
            <span className="text-xs text-[#8c99b0] tabular-nums">
              {batchSummary.activeCount > 0
                ? `${batchSummary.activeCount} active · `
                : ''}
              {batchSummary.completedCount} of {jobs.length} completed
            </span>
          )}
        </div>

        <div className="rounded-xl bg-[#202632] border border-[#30394b] overflow-hidden">
          {jobs.length === 0 ? (
            <div className="py-12 px-6 text-center space-y-3">
              <p className="text-sm font-medium text-[#dce4f0]">
                No files in conversion queue
              </p>
              <p className="text-xs text-[#8b98b0] max-w-md mx-auto">
                Drag and drop video, audio, image, subtitle, or document files above, or select
                files from your device to inspect metadata and start converting.
              </p>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-[#3b82f6] hover:bg-[#2563eb] text-white transition-colors cursor-pointer"
              >
                <CloudUpload className="w-3.5 h-3.5" />
                Add Files...
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse min-w-[760px]">
                <thead>
                  <tr className="border-b border-[#2d3648] bg-[#1c212c] text-xs font-medium text-[#9aa7bc]">
                    <th className="py-3.5 px-5">Filename</th>
                    <th className="py-3.5 px-4 w-[140px]">Status</th>
                    <th className="py-3.5 px-4 w-[240px]">Progress</th>
                    <th className="py-3.5 px-4 w-[190px]">Estimated Size</th>
                    <th className="py-3.5 px-5 text-right w-[180px]">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#2a3242] text-sm">
                  {jobs.map((job, idx) => {
                    const isSelected = selectedJob?.id === job.id;
                    const estOut = estimateOutputBytes(job);
                    const savingsPct = Math.round(
                      ((job.probe.fileSizeBytes - estOut) / Math.max(job.probe.fileSizeBytes, 1)) *
                        100
                    );
                    const issues = validateJobAst(job);
                    const hasErrors = issues.some((i) => i.severity === 'error');
                    const pct = Math.round(job.telemetry.progressPct);

                    return (
                      <tr
                        key={job.id}
                        onClick={() => onSelectJob(job.id)}
                        className={`transition-colors cursor-pointer ${
                          isSelected ? 'bg-[#263044]/75' : 'hover:bg-[#252c3a]/60'
                        }`}
                      >
                        {/* Filename + Input -> Target Summary */}
                        <td className="py-3.5 px-5">
                          <div className="flex items-center gap-2">
                            <span className="font-medium text-[#eef2f7] truncate max-w-[260px]">
                              {job.filename}
                            </span>
                            {job.presetStatus === 'custom-pro' && (
                              <span className="text-[11px] font-medium text-[#fbbf24] whitespace-nowrap">
                                · Custom Pro
                              </span>
                            )}
                            {issues.length > 0 && (
                              <span
                                title={issues.map((i) => i.title).join('; ')}
                                className={`inline-flex items-center gap-1 text-[11px] font-medium whitespace-nowrap ${
                                  hasErrors ? 'text-[#f87171]' : 'text-[#fbbf24]'
                                }`}
                              >
                                <AlertTriangle className="w-3.5 h-3.5" />
                                {issues.length}
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-[#8492aa] mt-0.5 font-mono truncate max-w-[340px]">
                            {job.probe.container.toUpperCase()}
                            {job.probe.height ? ` ${job.probe.height}p` : ''}
                            {' -> '}
                            {job.container.toUpperCase()}{' '}
                            {job.video.codec !== 'none'
                              ? job.video.codec
                              : job.audio.codec !== 'none'
                              ? `${job.audio.codec} ${job.audio.bitrateKbps}k`
                              : `Q${job.imageDoc.quality}`}
                          </div>
                        </td>

                        {/* Status Badge */}
                        <td className="py-3.5 px-4">
                          <StatusBadge status={job.status} />
                        </td>

                        {/* Progress Bar + Live EWMA Speed / ETA */}
                        <td className="py-3.5 px-4">
                          <div className="space-y-1.5">
                            <div className="relative h-4 w-full rounded-full bg-[#30394b] overflow-hidden">
                              <div
                                className={`h-full rounded-full transition-all duration-200 ${
                                  job.status === 'Failed'
                                    ? 'bg-[#dc2626]'
                                    : job.status === 'Paused'
                                    ? 'bg-[#d97706]'
                                    : 'bg-[#46b877]'
                                }`}
                                style={{ width: `${pct}%` }}
                              />
                              <span className="absolute inset-0 flex items-center justify-center text-[11px] font-mono font-semibold text-white drop-shadow-[0_1px_1px_rgba(0,0,0,0.75)] tabular-nums">
                                {pct}%
                              </span>
                            </div>
                            <div className="flex items-center justify-between text-[11px] text-[#8d9ab0] font-mono tabular-nums">
                              <span className="truncate max-w-[130px]">
                                {job.telemetry.activeStageLabel}
                              </span>
                              {job.status === 'Processing' && job.telemetry.ewmaSpeedX > 0 && (
                                <span className="text-[#86efac]">
                                  {job.telemetry.ewmaSpeedX.toFixed(1)}x ·{' '}
                                  {formatDuration(job.telemetry.etaSeconds)}
                                </span>
                              )}
                            </div>
                          </div>
                        </td>

                        {/* Estimated Size */}
                        <td className="py-3.5 px-4 font-mono text-xs tabular-nums">
                          {job.status === 'Processing' ? (
                            <div className="text-[#e6edf5]">
                              {formatBytes(job.telemetry.processedBytes)} / {formatBytes(estOut)}
                            </div>
                          ) : (
                            <div className="text-[#e6edf5]">
                              {formatBytes(job.probe.fileSizeBytes)}
                              <span className="text-[#6f7d96]"> {'->'} </span>
                              <span className="text-[#93c5fd]">{formatBytes(estOut)}</span>
                            </div>
                          )}
                          <div className="text-[11px] text-[#7f8ca3] mt-0.5">
                            {savingsPct > 0
                              ? `Est. -${savingsPct}% smaller`
                              : savingsPct < 0
                              ? `Est. +${Math.abs(savingsPct)}% archival`
                              : 'Size preserved'}
                          </div>
                        </td>

                        {/* Row Actions */}
                        <td
                          className="py-3.5 px-5 text-right"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div className="inline-flex items-center justify-end gap-1.5">
                            {job.status === 'Completed' ? (
                              <button
                                type="button"
                                onClick={() => onDownloadJob(job.id)}
                                aria-label={`Download converted output for ${job.filename}`}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-[#1f6b46] hover:bg-[#195738] text-[#ecfdf5] transition-colors cursor-pointer"
                              >
                                <Download className="w-3.5 h-3.5" />
                                {browserPhase1Adapter.getCapability(job).mode === 'browser-native'
                                  ? 'Download'
                                  : 'Export .sh'}
                              </button>
                            ) : job.status === 'Failed' || job.status === 'Cancelled' ? (
                              <button
                                type="button"
                                onClick={() => onRetryJob(job.id)}
                                aria-label={`Retry ${job.filename}`}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-[#1f3250] hover:bg-[#29436b] border border-[#3b82f6]/45 text-[#dbeafe] transition-colors cursor-pointer"
                              >
                                <RotateCcw className="w-3.5 h-3.5" />
                                Retry
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => onToggleJobRun(job.id)}
                                aria-label={
                                  job.status === 'Processing' || job.status === 'Analyzing'
                                    ? `Pause ${job.filename}`
                                    : `Start ${job.filename}`
                                }
                                className="p-1.5 rounded-lg text-[#b7c4d8] hover:text-white hover:bg-[#313b4f] transition-colors cursor-pointer"
                              >
                                {job.status === 'Processing' || job.status === 'Analyzing' ? (
                                  <Pause className="w-4 h-4" />
                                ) : (
                                  <Play className="w-4 h-4" />
                                )}
                              </button>
                            )}

                            {idx > 0 && job.status !== 'Completed' && (
                              <button
                                type="button"
                                onClick={() => onMoveJobToTop(job.id)}
                                aria-label={`Move ${job.filename} to top`}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs text-[#9aa7bc] hover:text-white hover:bg-[#313b4f] transition-colors cursor-pointer whitespace-nowrap"
                              >
                                <ArrowUpToLine className="w-3.5 h-3.5" />
                                <span className="hidden xl:inline">move to top</span>
                              </button>
                            )}

                            <button
                              type="button"
                              onClick={() => onCancelOrRemoveJob(job.id)}
                              aria-label={`Remove ${job.filename} from queue`}
                              className="p-1.5 rounded-lg text-[#8c99b0] hover:text-[#f87171] hover:bg-[#332227] transition-colors cursor-pointer"
                            >
                              <X className="w-4 h-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {/* Queue Footer Bar matching Novice Screenshot */}
          <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-3.5 bg-[#1b202b] border-t border-[#2d3648]">
            <div className="text-xs sm:text-sm text-[#a6b3c7] tabular-nums">
              <span className="font-medium text-[#e6edf5]">{jobs.length} items</span> queued.
              <span className="mx-2 text-[#455168]" aria-hidden="true">
                ·
              </span>
              Source: <span className="font-mono">{formatBytes(batchSummary.sourceTotal)}</span>
              <span className="mx-2 text-[#455168]" aria-hidden="true">
                ·
              </span>
              Est. output:{' '}
              <span className="font-mono text-[#93c5fd]">
                {formatBytes(batchSummary.outputTotal)}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              {batchSummary.completedCount > 0 && (
                <button
                  type="button"
                  onClick={onClearCompleted}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium bg-[#252c3b] border border-[#384357] text-[#cbd5e1] hover:bg-[#2f384a] hover:text-white transition-colors cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Clear Completed
                </button>
              )}
              {batchSummary.activeCount > 0 && (
                <button
                  type="button"
                  onClick={onPauseAll}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium bg-[#2c2820] border border-[#d97706]/50 text-[#fde68a] hover:bg-[#3a3222] transition-colors cursor-pointer"
                >
                  <Pause className="w-3.5 h-3.5" />
                  Pause All
                </button>
              )}
              <button
                type="button"
                disabled={jobs.length === 0}
                onClick={onStartAll}
                className="px-6 py-2 rounded-lg text-xs sm:text-sm font-semibold bg-[#f1f5f9] hover:bg-white text-[#111827] shadow-sm transition-colors disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
              >
                Start All
              </button>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
