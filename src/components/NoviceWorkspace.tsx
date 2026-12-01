import React, { useMemo, useRef, useState } from 'react';
import type {
  ContainerFormat,
  ConversionJobState,
  DownloadSpec,
  PresetId,
  ValidationIssue,
} from '../core/types';
import { PRESET_DEFINITIONS } from '../core/presets';
import { estimateOutputBytes, formatBytes, formatDuration } from '../core/compiler';
import { validateJobAst } from '../core/validator';
import type { ConversionEngineAdapter } from '../core/adapter';
import { PresetBadgeIcon } from './MediaThumb';
import { UrlIngestBar } from './UrlIngestBar';
import {
  AlertTriangle,
  ArrowRight,
  ArrowUpToLine,
  CheckCircle2,
  CloudDownload,
  CloudUpload,
  Download,
  FileCheck2,
  Info,
  Layers,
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
  onAddUrls: (rawUrls: string, options: Partial<DownloadSpec>) => void;
  onSelectPreset: (jobId: string, presetId: PresetId) => void;
  onApplyPresetToAll: (presetId: PresetId) => void;
  onProEdit: (jobId: string, updater: (draft: ConversionJobState) => ConversionJobState) => void;
  onRequestResetPreset: (jobId: string) => void;
  onSwitchToPro: () => void;
  onQuickContainerChange: (jobId: string, container: ContainerFormat) => void;
  onApplyValidationFix: (jobId: string, issueId: string) => void;
  onStartAll: () => void;
  onPauseAll: () => void;
  onClearCompleted: () => void;
  onClearFailed: () => void;
  onToggleJobRun: (jobId: string) => void;
  onMoveJobToTop: (jobId: string) => void;
  onCancelOrRemoveJob: (jobId: string) => void;
  onRetryJob: (jobId: string) => void;
  onDownloadJob: (jobId: string) => void;
  autoCleanupTempFiles: boolean;
  onToggleAutoCleanupTempFiles: (enabled: boolean) => void;
  filePreviewUrls: Record<string, string>;
  adapter: ConversionEngineAdapter;
}

const IMAGE_DOC_FORMATS: ContainerFormat[] = [
  'webp',
  'avif',
  'png',
  'jpg',
  'gif',
  'pdf',
  'md',
  'txt',
  'srt',
  'vtt',
  'ass',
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

  const label =
    status === 'Processing' ? 'Running...' : status === 'Pending' ? 'Queued' : status;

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
  onAddUrls,
  onSelectPreset,
  onApplyPresetToAll,
  onProEdit,
  onRequestResetPreset,
  onSwitchToPro,
  onQuickContainerChange,
  onApplyValidationFix,
  onStartAll,
  onPauseAll,
  onClearCompleted,
  onClearFailed,
  onToggleJobRun,
  onMoveJobToTop,
  onCancelOrRemoveJob,
  onRetryJob,
  onDownloadJob,
  autoCleanupTempFiles,
  onToggleAutoCleanupTempFiles,
  filePreviewUrls,
  adapter,
}: NoviceWorkspaceProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isDraggingOver, setIsDraggingOver] = useState(false);
  const [infoPresetId, setInfoPresetId] = useState<PresetId | null>(null);
  const [showJobLogs, setShowJobLogs] = useState(false);
  const [intentCategory, setIntentCategory] = useState<
    'all' | 'convert' | 'compress' | 'download' | 'edit' | 'audio' | 'images'
  >('all');

  const visiblePresets = useMemo(() => {
    const categoryMap: Record<
      Exclude<typeof intentCategory, 'all'>,
      PresetId[]
    > = {
      convert: ['best-universal-video', 'fast-social-mobile', 'lossless-archival-master'],
      compress: ['smart-size-compressor', 'fast-social-mobile'],
      download: ['url-media-downloader', 'audio-extractor-voice'],
      edit: ['gif-quick-clip', 'best-universal-video'],
      audio: ['audio-extractor-voice', 'lossless-archival-master'],
      images: ['image-batch-convert', 'gif-quick-clip'],
    };
    if (intentCategory === 'all') return PRESET_DEFINITIONS;
    const allowed = new Set(categoryMap[intentCategory]);
    return PRESET_DEFINITIONS.filter((p) => allowed.has(p.id));
  }, [intentCategory]);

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
    let failedCount = 0;
    for (const j of jobs) {
      sourceTotal += j.probe.fileSizeBytes;
      outputTotal += estimateOutputBytes(j);
      if (j.status === 'Processing' || j.status === 'Analyzing') activeCount++;
      if (j.status === 'Completed') completedCount++;
      if (j.status === 'Failed' || j.status === 'Cancelled') failedCount++;
    }
    return { sourceTotal, outputTotal, activeCount, completedCount, failedCount };
  }, [jobs]);

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDraggingOver(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      onAddFiles(e.dataTransfer.files);
    }
  };

  const activePresetDef = useMemo(() => {
    const id = selectedJob ? selectedJob.basePresetId : defaultPresetId;
    return PRESET_DEFINITIONS.find((p) => p.id === id) ?? PRESET_DEFINITIONS[0];
  }, [selectedJob, defaultPresetId]);

  return (
    <div className="space-y-6">
      {/* Section Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-baseline gap-3">
          <h2 className="text-xl font-semibold text-[#f1f5f9] tracking-tight">Novice View</h2>
          {selectedJob ? (
            <span className="text-xs text-[#8f9cb3]">
              Active item:{' '}
              <span className="text-[#dce4f0] font-medium font-mono">{selectedJob.filename}</span>
            </span>
          ) : (
            <span className="text-xs text-[#8f9cb3]">
              Default goal for incoming media:{' '}
              <span className="text-[#dce4f0] font-medium">{activePresetDef.name}</span>
            </span>
          )}
        </div>

        {jobs.length > 1 && selectedJob && (
          <button
            type="button"
            onClick={() => onApplyPresetToAll(selectedJob.basePresetId)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-[#212734] border border-[#343f54] text-[#cbd5e1] hover:text-white hover:border-[#4b83e8] transition-colors cursor-pointer"
          >
            <Layers className="w-3.5 h-3.5 text-[#60a5fa]" />
            Apply &ldquo;{activePresetDef.name}&rdquo; to all ({jobs.length})
          </button>
        )}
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
                Custom adjustments are preserved on:{' '}
                <span className="font-mono text-[#fef3c7]">
                  {selectedJob.customizedBranches.join(', ')}
                </span>
                . Switching views will never discard your settings.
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

      {/* Unified Ingest Hub: Local File Dropzone (5 cols) + URL & Batch Link Downloader (7 cols) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDraggingOver(true);
          }}
          onDragLeave={() => setIsDraggingOver(false)}
          onDrop={handleDrop}
          className={`lg:col-span-5 rounded-xl border-2 border-dashed transition-colors flex flex-col items-center justify-center text-center p-6 min-h-[210px] ${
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
            className={`w-10 h-10 mb-3 ${
              isDraggingOver ? 'text-[#60a5fa]' : 'text-[#8e9bb0]'
            }`}
            strokeWidth={1.6}
          />
          <p className="text-sm font-semibold text-[#eef2f7]">Drag &amp; Drop Local Media</p>
          <p className="text-xs text-[#7f8ca3] mt-1">
            Video, Audio, Images, Subtitles (.srt/.vtt/.ass), PDF &amp; Markdown
          </p>

          <div className="mt-4">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="px-4 py-2 rounded-lg text-xs font-semibold bg-[#2b3242] hover:bg-[#353e52] border border-[#424d63] text-[#f1f5f9] transition-colors cursor-pointer"
            >
              Add Local Files...
            </button>
          </div>
        </div>

        <div className="lg:col-span-7 flex flex-col">
          <UrlIngestBar onAddUrls={onAddUrls} />
        </div>
      </div>

      {/* 8 Goal-Oriented Presets Grid Organized by Intent */}
      <section aria-label="Goal-Oriented Presets" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-[#dce4f0]">
            Choose a Conversion Goal
          </h3>
          <div
            role="tablist"
            aria-label="Filter goals by intent"
            className="flex flex-wrap items-center gap-1"
          >
            {(
              [
                ['all', 'All Goals'],
                ['convert', 'Convert'],
                ['compress', 'Compress'],
                ['download', 'Download'],
                ['edit', 'Edit & Trim'],
                ['audio', 'Audio & Subs'],
                ['images', 'Images & GIFs'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={intentCategory === key}
                onClick={() => setIntentCategory(key)}
                className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                  intentCategory === key
                    ? 'bg-[#253652] text-[#dbeafe] border border-[#3b82f6]/50'
                    : 'bg-[#1a1f2a] text-[#8f9cb3] border border-[#2c3446] hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
            <button
              type="button"
              onClick={onSwitchToPro}
              className="px-2.5 py-1 rounded-md text-xs font-medium bg-[#1a1f2a] text-[#93c5fd] border border-[#3b82f6]/35 hover:bg-[#222d42] transition-colors cursor-pointer"
            >
              AI, Watch Folders &amp; Pro →
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
          {visiblePresets.map((preset) => {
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
                      <div className="text-[13px] font-semibold text-[#f1f5f9] leading-snug">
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
                    aria-label={`Details for ${preset.name}`}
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
                        ? 'Active Goal'
                        : isCustomizedBase
                        ? 'Base Goal (Customized)'
                        : 'Click to apply'}
                    </span>
                    {isSelected && <CheckCircle2 className="w-3.5 h-3.5 text-[#60a5fa]" />}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* Selected Job Output Comparison & Quick Controls */}
      {selectedJob && (
        <section
          aria-label="Output Summary and Pre-Flight Inspection"
          className="rounded-xl bg-[#1d222d] border border-[#2f384a] p-4 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-[#dce4f0]">
              {selectedJob.source.kind === 'url-stream' ? (
                <CloudDownload className="w-4 h-4 text-[#22d3ee]" />
              ) : (
                <FileCheck2 className="w-4 h-4 text-[#60a5fa]" />
              )}
              <span>Before / After Output Comparison</span>
              <span className="text-[#697791]" aria-hidden="true">
                ·
              </span>
              <span className="font-mono text-[#93c5fd]">{selectedJob.filename}</span>
            </div>

            <div className="flex flex-wrap items-center gap-3 text-xs text-[#95a2b8]">
              <span
                title={adapter.getCapability(selectedJob).detail}
                className={`font-mono ${
                  adapter.getCapability(selectedJob).mode === 'browser-native' ||
                  adapter.getCapability(selectedJob).mode === 'native-ipc-pipeline'
                    ? 'text-[#4ade80]'
                    : adapter.getCapability(selectedJob).mode === 'url-download-pipeline'
                    ? 'text-[#22d3ee]'
                    : 'text-[#93c5fd]'
                }`}
              >
                {adapter.getCapability(selectedJob).badgeLabel}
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

          {/* Before vs After Summary Strip */}
          {(() => {
            const estOut = estimateOutputBytes(selectedJob);
            const savingsPct = Math.round(
              ((selectedJob.probe.fileSizeBytes - estOut) /
                Math.max(selectedJob.probe.fileSizeBytes, 1)) *
                100
            );
            return (
              <div className="grid grid-cols-1 md:grid-cols-11 gap-3 items-center bg-[#161a23] border border-[#2a3242] rounded-lg p-3.5 text-xs">
                <div className="md:col-span-5 space-y-1">
                  <div className="text-[#7d8aa2] font-medium">Original Source</div>
                  <div className="font-mono text-sm font-semibold text-[#eef2f7] tabular-nums">
                    {formatBytes(selectedJob.probe.fileSizeBytes)} ·{' '}
                    {selectedJob.probe.container.toUpperCase()}
                    {selectedJob.probe.width && selectedJob.probe.height
                      ? ` · ${selectedJob.probe.width}×${selectedJob.probe.height}`
                      : ''}
                  </div>
                  <div className="text-[#8d9ab0] truncate">
                    {selectedJob.source.kind === 'url-stream'
                      ? `${selectedJob.source.platformHint ?? 'Web Stream'} · ${selectedJob.source.url}`
                      : `${selectedJob.probe.videoCodec ?? selectedJob.probe.audioCodec ?? selectedJob.probe.mediaKind} · ${
                          selectedJob.probe.durationSec > 0
                            ? formatDuration(selectedJob.probe.durationSec)
                            : 'Static asset'
                        }`}
                  </div>
                </div>

                <div className="md:col-span-1 flex justify-center">
                  <ArrowRight className="w-4 h-4 text-[#60a5fa] rotate-90 md:rotate-0" />
                </div>

                <div className="md:col-span-5 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[#7d8aa2] font-medium">Estimated Output</span>
                    <span
                      className={`font-mono font-semibold tabular-nums ${
                        savingsPct > 0
                          ? 'text-[#4ade80]'
                          : savingsPct < 0
                          ? 'text-[#fbbf24]'
                          : 'text-[#93c5fd]'
                      }`}
                    >
                      {savingsPct > 0
                        ? `-${savingsPct}% smaller`
                        : savingsPct < 0
                        ? `+${Math.abs(savingsPct)}% higher fidelity`
                        : 'Same size'}
                    </span>
                  </div>
                  <div className="font-mono text-sm font-semibold text-[#93c5fd] tabular-nums">
                    {formatBytes(estOut)} · .{selectedJob.container.toUpperCase()}
                    {selectedJob.video.maxHeight ? ` · Max ${selectedJob.video.maxHeight}p` : ''}
                  </div>
                  <div className="text-[#8d9ab0] truncate font-mono">
                    {selectedJob.outputFilename}
                  </div>
                </div>
              </div>
            );
          })()}

          {/* Plain-English Quick Controls tailored to the active Novice Goal */}
          {selectedJob.basePresetId === 'smart-size-compressor' && (
            <div className="flex flex-wrap items-center gap-4 pt-2 border-t border-[#2b3344] text-xs">
              <span className="font-medium text-[#dce4f0]">Target Size Goal:</span>
              <label className="inline-flex items-center gap-2 text-[#9aa7bc]">
                <span>Max MB</span>
                <input
                  type="number"
                  min={2}
                  max={50000}
                  aria-label="Novice Target File Size MB"
                  value={selectedJob.compressor.targetSizeMb ?? 25}
                  onChange={(e) =>
                    onProEdit(selectedJob.id, (d) => ({
                      ...d,
                      compressor: {
                        ...d.compressor,
                        enabled: true,
                        mode: 'target-mb',
                        targetSizeMb: Math.max(2, Number(e.target.value) || 2),
                      },
                    }))
                  }
                  className="w-20 px-2 py-1 rounded bg-[#161a23] border border-[#333d50] font-mono text-[#eef2f7] tabular-nums"
                />
              </label>
              <label className="inline-flex items-center gap-2 text-[#9aa7bc]">
                <span>Or shrink by {selectedJob.compressor.reductionPercent}%</span>
                <input
                  type="range"
                  min={20}
                  max={80}
                  step={5}
                  value={selectedJob.compressor.reductionPercent}
                  onChange={(e) =>
                    onProEdit(selectedJob.id, (d) => ({
                      ...d,
                      compressor: {
                        ...d.compressor,
                        enabled: true,
                        mode: 'percent-reduction',
                        reductionPercent: Number(e.target.value),
                      },
                    }))
                  }
                  className="ntk-slider w-32"
                />
              </label>
            </div>
          )}

          {selectedJob.basePresetId === 'gif-quick-clip' && (
            <div className="flex flex-wrap items-center gap-4 pt-2 border-t border-[#2b3344] text-xs">
              <span className="font-medium text-[#dce4f0]">Quick Clip Range:</span>
              <label className="inline-flex items-center gap-2 text-[#9aa7bc]">
                <span>Start (s)</span>
                <input
                  type="number"
                  min={0}
                  value={selectedJob.edit.startSec}
                  onChange={(e) =>
                    onProEdit(selectedJob.id, (d) => ({
                      ...d,
                      edit: {
                        ...d.edit,
                        trimEnabled: true,
                        startSec: Math.max(0, Number(e.target.value) || 0),
                      },
                    }))
                  }
                  className="w-16 px-2 py-1 rounded bg-[#161a23] border border-[#333d50] font-mono text-[#eef2f7]"
                />
              </label>
              <label className="inline-flex items-center gap-2 text-[#9aa7bc]">
                <span>End (s)</span>
                <input
                  type="number"
                  min={1}
                  value={selectedJob.edit.endSec ?? 8}
                  onChange={(e) =>
                    onProEdit(selectedJob.id, (d) => ({
                      ...d,
                      edit: {
                        ...d.edit,
                        trimEnabled: true,
                        endSec: Math.max(1, Number(e.target.value) || 8),
                      },
                    }))
                  }
                  className="w-16 px-2 py-1 rounded bg-[#161a23] border border-[#333d50] font-mono text-[#eef2f7]"
                />
              </label>
              <label className="inline-flex items-center gap-2 text-[#9aa7bc]">
                <span>Smoothness</span>
                <select
                  value={selectedJob.edit.gifFps}
                  onChange={(e) =>
                    onProEdit(selectedJob.id, (d) => ({
                      ...d,
                      edit: { ...d.edit, gifFps: Number(e.target.value) },
                    }))
                  }
                  className="px-2 py-1 rounded bg-[#161a23] border border-[#333d50] text-[#eef2f7]"
                >
                  <option value={10}>10 fps (Small)</option>
                  <option value={15}>15 fps (Balanced)</option>
                  <option value={24}>24 fps (Smooth)</option>
                </select>
              </label>
            </div>
          )}

          {selectedJob.basePresetId === 'audio-extractor-voice' && (
            <div className="flex flex-wrap items-center gap-4 pt-2 border-t border-[#2b3344] text-xs text-[#cbd5e1]">
              <span className="font-medium text-[#dce4f0]">Voice Cleanup:</span>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={selectedJob.audio.enhance.noiseReduction}
                  onChange={(e) =>
                    onProEdit(selectedJob.id, (d) => ({
                      ...d,
                      audio: {
                        ...d.audio,
                        enhance: { ...d.audio.enhance, noiseReduction: e.target.checked },
                      },
                    }))
                  }
                  className="accent-[#3b82f6]"
                />
                <span>Reduce Background Noise</span>
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={selectedJob.audio.enhance.vocalClarity}
                  onChange={(e) =>
                    onProEdit(selectedJob.id, (d) => ({
                      ...d,
                      audio: {
                        ...d.audio,
                        enhance: { ...d.audio.enhance, vocalClarity: e.target.checked },
                      },
                    }))
                  }
                  className="accent-[#3b82f6]"
                />
                <span>Boost Speech Clarity</span>
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={selectedJob.audio.loudness.enabled}
                  onChange={(e) =>
                    onProEdit(selectedJob.id, (d) => ({
                      ...d,
                      audio: {
                        ...d.audio,
                        loudness: { ...d.audio.loudness, enabled: e.target.checked },
                      },
                    }))
                  }
                  className="accent-[#3b82f6]"
                />
                <span>Level Volume Automatically</span>
              </label>
            </div>
          )}

          {/* Image / Document / Subtitle Quick Format Picker & Live Preview */}
          {(selectedJob.probe.mediaKind === 'image' ||
            selectedJob.probe.mediaKind === 'document' ||
            selectedJob.probe.mediaKind === 'subtitle') && (
            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#2b3344]">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs text-[#95a2b8]">Output Format:</span>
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
                  {adapter.getCapability(selectedJob).detail}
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

      {/* Batch Conversion Queue Table */}
      <section aria-label="Batch Conversion Queue" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-baseline gap-3">
            <h2 className="text-lg font-semibold text-[#f1f5f9] tracking-tight">
              Unified Conversion &amp; Download Queue
            </h2>
            {jobs.length > 0 && (
              <span className="text-xs text-[#8c99b0] tabular-nums">
                {batchSummary.activeCount > 0 ? `${batchSummary.activeCount} active · ` : ''}
                {batchSummary.completedCount} of {jobs.length} completed
              </span>
            )}
          </div>

          <label className="inline-flex items-center gap-2 text-xs text-[#a6b3c7] cursor-pointer select-none">
            <span>Auto-Clean Temp Files</span>
            <button
              type="button"
              role="switch"
              aria-checked={autoCleanupTempFiles}
              aria-label="Auto-Clean Temp Files"
              onClick={() => onToggleAutoCleanupTempFiles(!autoCleanupTempFiles)}
              className={`relative w-9 h-5 rounded-full transition-colors cursor-pointer ${
                autoCleanupTempFiles ? 'bg-[#22c55e]' : 'bg-[#353f54]'
              }`}
            >
              <span
                className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white transition-transform ${
                  autoCleanupTempFiles ? 'translate-x-4' : 'translate-x-0'
                }`}
              />
            </button>
          </label>
        </div>

        <div className="rounded-xl bg-[#202632] border border-[#30394b] overflow-hidden">
          {jobs.length === 0 ? (
            <div className="py-12 px-6 text-center space-y-3">
              <p className="text-sm font-medium text-[#dce4f0]">
                No local files or download URLs queued yet
              </p>
              <p className="text-xs text-[#8b98b0] max-w-md mx-auto">
                Drop local video, audio, image, subtitle, or document files above—or paste any media link into the URL Downloader to get started.
              </p>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-[#3b82f6] hover:bg-[#2563eb] text-white transition-colors cursor-pointer"
              >
                <CloudUpload className="w-3.5 h-3.5" />
                Add Local Files...
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse min-w-[760px]">
                <thead>
                  <tr className="border-b border-[#2d3648] bg-[#1c212c] text-xs font-medium text-[#9aa7bc]">
                    <th className="py-3.5 px-5">Source &amp; Target</th>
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
                    const presetMeta = PRESET_DEFINITIONS.find((p) => p.id === job.basePresetId);

                    return (
                      <tr
                        key={job.id}
                        onClick={() => onSelectJob(job.id)}
                        className={`transition-colors cursor-pointer ${
                          isSelected ? 'bg-[#263044]/75' : 'hover:bg-[#252c3a]/60'
                        }`}
                      >
                        <td className="py-3.5 px-5">
                          <div className="flex items-center gap-2">
                            {job.source.kind === 'url-stream' && (
                              <CloudDownload
                                className="w-3.5 h-3.5 text-[#22d3ee] shrink-0"
                                aria-label="URL stream job"
                              />
                            )}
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
                          <div className="text-xs text-[#8492aa] mt-0.5 truncate max-w-[360px]">
                            {job.source.kind === 'url-stream'
                              ? `${job.source.platformHint ?? 'URL'} · ${job.source.download?.preferredQuality ?? 'best'}`
                              : `${job.probe.container.toUpperCase()}${job.probe.height ? ` ${job.probe.height}p` : ''}`}
                            {' -> '}
                            <span className="font-mono text-[#a7bbd8]">
                              .{job.container.toUpperCase()}
                            </span>
                            {' · '}
                            <span>{presetMeta?.name ?? job.basePresetId}</span>
                          </div>
                        </td>

                        <td className="py-3.5 px-4">
                          <StatusBadge status={job.status} />
                        </td>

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
                              {job.status === 'Processing' &&
                                (job.telemetry.downloadSpeedMbps ? (
                                  <span className="text-[#67e8f9]">
                                    {job.telemetry.downloadSpeedMbps} MB/s
                                  </span>
                                ) : job.telemetry.ewmaSpeedX > 0 ? (
                                  <span className="text-[#86efac]">
                                    {job.telemetry.ewmaSpeedX.toFixed(1)}x ·{' '}
                                    {formatDuration(job.telemetry.etaSeconds)}
                                  </span>
                                ) : null)}
                            </div>
                          </div>
                        </td>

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
                                {adapter.getCapability(job).mode === 'browser-native' ||
                                adapter.getCapability(job).mode === 'native-ipc-pipeline'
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
                              aria-label={
                                job.status === 'Processing' || job.status === 'Analyzing'
                                  ? `Cancel ${job.filename}`
                                  : `Delete ${job.filename}`
                              }
                              title={
                                job.status === 'Processing' || job.status === 'Analyzing'
                                  ? 'Cancel active job'
                                  : 'Delete (remove from list or delete stored file)'
                              }
                              className="p-1.5 rounded-lg text-[#8c99b0] hover:text-[#f87171] hover:bg-[#332227] transition-colors cursor-pointer"
                            >
                              {job.status === 'Processing' || job.status === 'Analyzing' ? (
                                <X className="w-4 h-4" />
                              ) : (
                                <Trash2 className="w-4 h-4" />
                              )}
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

          {/* Queue Footer Bar */}
          <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-3.5 bg-[#1b202b] border-t border-[#2d3648]">
            <div className="text-xs sm:text-sm text-[#a6b3c7] tabular-nums">
              <span className="font-medium text-[#e6edf5]">
                {jobs.length} {jobs.length === 1 ? 'item' : 'items'}
              </span>{' '}
              queued.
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
              {batchSummary.failedCount > 0 && (
                <button
                  type="button"
                  onClick={onClearFailed}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium bg-[#2e181d] border border-[#ef4444]/40 text-[#fecaca] hover:bg-[#3f1f26] transition-colors cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Clear Failed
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
