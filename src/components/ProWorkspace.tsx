import React, { useMemo, useRef, useState } from 'react';
import type {
  AudioCodec,
  ChunkStrategy,
  ContainerFormat,
  ConversionJobState,
  CustomUserPreset,
  DeleteMode,
  DownloadSpec,
  HwAccelMode,
  PixelFormat,
  PresetId,
  RateControlMode,
  SubtitleFormat,
  SubtitleMode,
  ToneMapAlgorithm,
  VideoCodec,
  WatchFolderRule,
} from '../core/types';
import {
  compileJobToCli,
  estimateOutputBytes,
  formatBytes,
  formatDuration,
  generateRustSpec,
} from '../core/compiler';
import { PRESET_DEFINITIONS } from '../core/presets';
import { validateJobAst } from '../core/validator';
import type { ConversionEngineAdapter } from '../core/adapter';
import type { BatchSelectionFilter, BatchStorageSummary } from '../core/cleanup';
import { selectJobIdsByStatus } from '../core/cleanup';
import { MediaThumb } from './MediaThumb';
import { ProEditPanels } from './ProEditPanels';
import { AutomationPanels } from './AutomationPanels';
import { UrlIngestBar } from './UrlIngestBar';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronRight,
  CloudDownload,
  Code2,
  Copy,
  CopyPlus,
  Download,
  GitBranch,
  GripVertical,
  HardDrive,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Square,
  Trash2,
  Wrench,
} from 'lucide-react';

interface ProWorkspaceProps {
  jobs: ConversionJobState[];
  selectedJobId: string | null;
  phase2TargetOs: string;
  customPresets: CustomUserPreset[];
  watchFolderRules: WatchFolderRule[];
  storageSummary: BatchStorageSummary;
  onSelectJob: (id: string) => void;
  onProEdit: (jobId: string, updater: (draft: ConversionJobState) => ConversionJobState) => void;
  onRequestResetPreset: (jobId: string) => void;
  onApplyValidationFix: (jobId: string, issueId: string) => void;
  onAddFiles: (files: FileList | File[]) => void;
  onAddUrls: (rawUrls: string, options: Partial<DownloadSpec>) => void;
  onClearQueue: () => void;
  onClearCompleted: () => void;
  onClearFailed: () => void;
  onPurgeTempCache: () => void;
  onStartAll: () => void;
  onPauseAll: () => void;
  onReorderJobs: (fromIndex: number, toIndex: number) => void;
  onOpenExportModal: () => void;
  onOpenDagView: () => void;
  onDownloadJob: (jobId: string) => void;
  onRetryJob: (jobId: string) => void;
  onCancelJob: (jobId: string) => void;
  onDuplicateJob: (jobId: string) => void;
  onRequestDeleteJob: (jobId: string, preferredMode?: DeleteMode) => void;
  onBulkApplyPreset: (jobIds: string[], presetId: PresetId) => void;
  onBulkApplyHwAccel: (jobIds: string[], hwAccel: HwAccelMode) => void;
  onBulkRetryJobs: (jobIds: string[]) => void;
  onBulkDeleteJobs: (jobIds: string[], mode: DeleteMode) => void;
  onSaveCustomPreset: (name: string, description: string) => void;
  onApplyCustomPreset: (presetId: string) => void;
  onDeleteCustomPreset: (presetId: string) => void;
  onExportCustomPresets: () => void;
  onImportCustomPresets: (rawJson: string) => void;
  onAddWatchRule: (rule: Omit<WatchFolderRule, 'id'>) => void;
  onToggleWatchRule: (ruleId: string) => void;
  onDeleteWatchRule: (ruleId: string) => void;
  adapter: ConversionEngineAdapter;
}

function SectionCard({
  title,
  defaultOpen = true,
  badge,
  children,
}: {
  title: string;
  defaultOpen?: boolean;
  badge?: string;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);

  return (
    <div className="rounded-xl bg-[#212734] border border-[#313a4d] overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="w-full flex items-center justify-between px-4 py-3 text-left hover:bg-[#262d3c] transition-colors cursor-pointer"
      >
        <div className="flex items-center gap-2">
          {open ? (
            <ChevronDown className="w-4 h-4 text-[#8d9ab0]" />
          ) : (
            <ChevronRight className="w-4 h-4 text-[#8d9ab0]" />
          )}
          <span className="text-sm font-semibold text-[#eef2f7]">{title}</span>
        </div>
        {badge && <span className="text-[11px] font-mono text-[#fbbf24]">{badge}</span>}
      </button>
      {open && (
        <div className="px-4 pb-4 pt-1 space-y-3.5 border-t border-[#2c3446]">{children}</div>
      )}
    </div>
  );
}

const selectClasses =
  'w-full px-3 py-2 rounded-lg bg-[#161a24] border border-[#333d50] text-sm text-[#eef2f7] focus:outline-none focus:border-[#3b82f6] transition-colors';

const inputClasses =
  'w-full px-3 py-2 rounded-lg bg-[#161a24] border border-[#333d50] text-sm text-[#eef2f7] font-mono focus:outline-none focus:border-[#3b82f6] transition-colors';

export function ProWorkspace({
  jobs,
  selectedJobId,
  phase2TargetOs,
  customPresets,
  watchFolderRules,
  storageSummary,
  onSelectJob,
  onProEdit,
  onRequestResetPreset,
  onApplyValidationFix,
  onAddFiles,
  onAddUrls,
  onClearQueue,
  onClearCompleted,
  onClearFailed,
  onPurgeTempCache,
  onStartAll,
  onPauseAll,
  onReorderJobs,
  onOpenExportModal,
  onOpenDagView,
  onDownloadJob,
  onRetryJob,
  onCancelJob,
  onDuplicateJob,
  onRequestDeleteJob,
  onBulkApplyPreset,
  onBulkApplyHwAccel,
  onBulkRetryJobs,
  onBulkDeleteJobs,
  onSaveCustomPreset,
  onApplyCustomPreset,
  onDeleteCustomPreset,
  onExportCustomPresets,
  onImportCustomPresets,
  onAddWatchRule,
  onToggleWatchRule,
  onDeleteWatchRule,
  adapter,
}: ProWorkspaceProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [inspectorTab, setInspectorTab] = useState<'cli-ast' | 'rust'>('cli-ast');
  const [showUrlForm, setShowUrlForm] = useState(false);
  const [copiedCli, setCopiedCli] = useState(false);
  const [copiedAst, setCopiedAst] = useState(false);
  const [copiedRust, setCopiedRust] = useState(false);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [checkedJobIds, setCheckedJobIds] = useState<string[]>([]);
  const [bulkPresetId, setBulkPresetId] = useState<PresetId>('best-universal-video');
  const [bulkHwAccel, setBulkHwAccel] = useState<HwAccelMode>('nvenc');

  const selectedJob = useMemo(
    () => jobs.find((j) => j.id === selectedJobId) ?? jobs[0] ?? null,
    [jobs, selectedJobId]
  );

  const validCheckedIds = useMemo(
    () => checkedJobIds.filter((id) => jobs.some((j) => j.id === id)),
    [checkedJobIds, jobs]
  );

  const compiledCli = useMemo(
    () => (selectedJob ? compileJobToCli(selectedJob) : ''),
    [selectedJob]
  );

  const formattedAst = useMemo(() => {
    if (!selectedJob) return '{}';
    const cleanAst = {
      schemaVersion: selectedJob.schemaVersion,
      id: selectedJob.id,
      filename: selectedJob.filename,
      source: selectedJob.source,
      basePresetId: selectedJob.basePresetId,
      presetStatus: selectedJob.presetStatus,
      customizedBranches: selectedJob.customizedBranches,
      container: selectedJob.container,
      video: selectedJob.video,
      compressor: selectedJob.compressor,
      edit: selectedJob.edit,
      watermark: selectedJob.watermark,
      audio: selectedJob.audio,
      subtitles: selectedJob.subtitles,
      imageDoc: selectedJob.imageDoc,
      smartTools: selectedJob.smartTools,
      dag: {
        chunkStrategy: selectedJob.dag.chunkStrategy,
        chunkDurationSec: selectedJob.dag.chunkDurationSec,
        maxParallelWorkers: selectedJob.dag.maxParallelWorkers,
        dependsOnJobId: selectedJob.dag.dependsOnJobId,
        activeStages: selectedJob.dag.nodes.filter((n) => n.enabled).map((n) => n.id),
      },
    };
    return JSON.stringify(cleanAst, null, 2);
  }, [selectedJob]);

  const rustPreview = useMemo(
    () => generateRustSpec(selectedJob ? [selectedJob] : jobs, phase2TargetOs),
    [selectedJob, jobs, phase2TargetOs]
  );

  const validationIssues = useMemo(
    () => (selectedJob ? validateJobAst(selectedJob) : []),
    [selectedJob]
  );

  const anyRunning = jobs.some((j) => j.status === 'Processing' || j.status === 'Analyzing');

  const copyText = async (text: string, setter: (v: boolean) => void) => {
    try {
      await navigator.clipboard.writeText(text);
      setter(true);
      window.setTimeout(() => setter(false), 1600);
    } catch {
      setter(false);
    }
  };

  const hasBranch = (prefix: string) =>
    selectedJob?.customizedBranches.some((b) => b.startsWith(prefix)) ?? false;

  const currentResValue = selectedJob
    ? selectedJob.video.maxWidth && selectedJob.video.maxHeight
      ? `${selectedJob.video.maxWidth}x${selectedJob.video.maxHeight}`
      : 'source'
    : 'source';

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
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
        aria-label="Add media files to batch queue"
      />

      {/* LEFT COLUMN (7 cols): Granular Encoding & Media Editing Controls */}
      <section
        aria-label="Granular Encoding Controls"
        className="xl:col-span-7 rounded-xl bg-[#1b202b] border border-[#2f384a] p-4 sm:p-5 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-[#f1f5f9] tracking-tight">
              Granular Encoding &amp; Pipeline Controls
            </h2>
            {selectedJob && (
              <p className="text-xs text-[#8f9cb3] mt-0.5">
                Inspecting <span className="font-mono text-[#dce4f0]">{selectedJob.filename}</span>
                <span className="mx-1.5 text-[#49556c]" aria-hidden="true">
                  ·
                </span>
                {selectedJob.presetStatus === 'custom-pro' ? (
                  <span className="text-[#fbbf24] font-medium">Custom Pro Settings</span>
                ) : (
                  <span className="text-[#93c5fd]">Preset: {selectedJob.basePresetId}</span>
                )}
                <span className="mx-1.5 text-[#49556c]" aria-hidden="true">
                  ·
                </span>
                <span className="text-[#8d9ab0]">
                  {adapter.getCapability(selectedJob).badgeLabel}
                </span>
              </p>
            )}
          </div>

          {selectedJob && selectedJob.presetStatus === 'custom-pro' && (
            <button
              type="button"
              onClick={() => onRequestResetPreset(selectedJob.id)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#2e2517] border border-[#d97706]/50 text-[#fde68a] hover:bg-[#3d301d] transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset to Preset
            </button>
          )}
        </div>

        {!selectedJob ? (
          <div className="space-y-4">
            <div className="rounded-xl bg-[#212734] border border-[#313a4d] p-8 text-center space-y-3">
              <p className="text-sm font-medium text-[#dce4f0]">No files or URLs queued yet</p>
              <p className="text-xs text-[#8b98b0]">
                Add local media files or paste a stream URL below to inspect encoding controls, live FFmpeg/yt-dlp CLI flags, JSON AST v2.0.0, and the Phase 2 Rust spec.
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="px-4 py-2 rounded-lg text-xs font-semibold bg-[#3b82f6] hover:bg-[#2563eb] text-white cursor-pointer"
                >
                  Add Local Files...
                </button>
              </div>
            </div>
            <UrlIngestBar onAddUrls={onAddUrls} compact />
          </div>
        ) : (
          <>
            {/* Pre-Flight Compatibility Validation Panel */}
            {validationIssues.length > 0 && (
              <div className="space-y-2" role="alert">
                {validationIssues.map((issue) => (
                  <div
                    key={issue.id}
                    className={`flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5 rounded-lg border text-xs ${
                      issue.severity === 'error'
                        ? 'bg-[#2e181d] border-[#ef4444]/50 text-[#fecaca]'
                        : 'bg-[#2c2416] border-[#f59e0b]/50 text-[#fde68a]'
                    }`}
                  >
                    <div className="flex items-start gap-2.5 min-w-0 flex-1">
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                      <div>
                        <div className="font-semibold">
                          {issue.title}{' '}
                          <span className="font-mono text-[10px] opacity-75">[{issue.code}]</span>
                        </div>
                        <div className="opacity-90 mt-0.5">{issue.description}</div>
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

            {/* 1. Container & Codecs */}
            <SectionCard
              title="Container & Codecs"
              badge={
                hasBranch('container') ||
                hasBranch('video.codec') ||
                hasBranch('video.hwAccel') ||
                hasBranch('audio.codec')
                  ? 'Customized'
                  : undefined
              }
            >
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                <label className="block space-y-1.5">
                  <span className="text-xs text-[#9aa7bc]">Container</span>
                  <select
                    aria-label="Container"
                    value={selectedJob.container}
                    onChange={(e) =>
                      onProEdit(selectedJob.id, (d) => ({
                        ...d,
                        container: e.target.value as ContainerFormat,
                      }))
                    }
                    className={selectClasses}
                  >
                    <optgroup label="Video Containers">
                      <option value="mp4">.mp4 (MPEG-4)</option>
                      <option value="mkv">.mkv (Matroska)</option>
                      <option value="webm">.webm (WebM)</option>
                      <option value="mov">.mov (QuickTime)</option>
                      <option value="gif">.gif (Animated GIF)</option>
                    </optgroup>
                    <optgroup label="Audio Containers">
                      <option value="mp3">.mp3</option>
                      <option value="m4a">.m4a</option>
                      <option value="flac">.flac</option>
                      <option value="wav">.wav</option>
                      <option value="opus">.opus</option>
                    </optgroup>
                    <optgroup label="Image, Subtitles & Document">
                      <option value="webp">.webp</option>
                      <option value="avif">.avif</option>
                      <option value="png">.png</option>
                      <option value="jpg">.jpg</option>
                      <option value="svg">.svg</option>
                      <option value="pdf">.pdf</option>
                      <option value="md">.md</option>
                      <option value="txt">.txt</option>
                      <option value="srt">.srt</option>
                      <option value="vtt">.vtt</option>
                      <option value="ass">.ass</option>
                    </optgroup>
                  </select>
                </label>

                <label className="block space-y-1.5">
                  <span className="text-xs text-[#9aa7bc]">Video Codec</span>
                  <select
                    aria-label="Video Codec"
                    value={selectedJob.video.codec}
                    onChange={(e) =>
                      onProEdit(selectedJob.id, (d) => ({
                        ...d,
                        video: { ...d.video, codec: e.target.value as VideoCodec },
                      }))
                    }
                    className={selectClasses}
                  >
                    <option value="h264_nvenc">h264_nvenc (Hardware H.264)</option>
                    <option value="libx264">libx264 (Software H.264)</option>
                    <option value="hevc_nvenc">hevc_nvenc (Hardware H.265)</option>
                    <option value="libx265">libx265 (Software H.265)</option>
                    <option value="libsvtav1">libsvtav1 (AV1)</option>
                    <option value="libvpx-vp9">libvpx-vp9 (VP9)</option>
                    <option value="prores_ks">prores_ks (Apple ProRes)</option>
                    <option value="gif">gif (Palette GIF)</option>
                    <option value="copy">copy (Stream Copy)</option>
                    <option value="none">none (Disable Video)</option>
                  </select>
                </label>

                <label className="block space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-[#9aa7bc]">Hardware Acceleration</span>
                    <span className="text-[11px] font-mono text-[#4ade80]">
                      {selectedJob.video.hwAccel === 'cpu-fallback' ? 'Software CPU' : 'HW Active'}
                    </span>
                  </div>
                  <select
                    aria-label="Hardware Acceleration"
                    value={selectedJob.video.hwAccel}
                    onChange={(e) =>
                      onProEdit(selectedJob.id, (d) => ({
                        ...d,
                        video: { ...d.video, hwAccel: e.target.value as HwAccelMode },
                      }))
                    }
                    className={selectClasses}
                  >
                    <option value="auto">Auto Detect</option>
                    <option value="nvenc">NVENC (CUDA)</option>
                    <option value="qsv">Intel QSV</option>
                    <option value="amf">AMD AMF</option>
                    <option value="vaapi">Linux VA-API</option>
                    <option value="mediacodec">Android MediaCodec</option>
                    <option value="cpu-fallback">CPU Fallback</option>
                  </select>
                </label>

                <label className="block space-y-1.5">
                  <span className="text-xs text-[#9aa7bc]">Audio Codec</span>
                  <select
                    aria-label="Audio Codec"
                    value={selectedJob.audio.codec}
                    onChange={(e) =>
                      onProEdit(selectedJob.id, (d) => ({
                        ...d,
                        audio: { ...d.audio, codec: e.target.value as AudioCodec },
                      }))
                    }
                    className={selectClasses}
                  >
                    <option value="aac">aac</option>
                    <option value="libmp3lame">libmp3lame (MP3)</option>
                    <option value="libopus">libopus (Opus)</option>
                    <option value="flac">flac (Lossless)</option>
                    <option value="pcm_s16le">pcm_s16le (Uncompressed)</option>
                    <option value="copy">copy (Stream Copy)</option>
                    <option value="none">none (Strip Audio)</option>
                  </select>
                </label>
              </div>
            </SectionCard>

            {/* 2. Video Parameters */}
            <SectionCard
              title="Video Parameters"
              badge={
                hasBranch('video.rateControl') || hasBranch('video.resolution')
                  ? 'Customized'
                  : undefined
              }
            >
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-end">
                <label className="block space-y-1.5">
                  <span className="text-xs text-[#9aa7bc]">Rate Control</span>
                  <select
                    aria-label="Rate Control"
                    value={selectedJob.video.rateControl}
                    onChange={(e) =>
                      onProEdit(selectedJob.id, (d) => ({
                        ...d,
                        video: { ...d.video, rateControl: e.target.value as RateControlMode },
                      }))
                    }
                    className={selectClasses}
                  >
                    <option value="crf">CRF (Constant Rate Factor)</option>
                    <option value="cq">CQ (Constant Quality GPU)</option>
                    <option value="vbr">VBR (Variable Bitrate)</option>
                    <option value="cbr">CBR (Constant Bitrate)</option>
                  </select>
                </label>

                {selectedJob.video.rateControl === 'crf' ||
                selectedJob.video.rateControl === 'cq' ? (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <label htmlFor="pro-crf-slider" className="text-[#9aa7bc]">
                        {selectedJob.video.rateControl.toUpperCase()} Value (Lower = Higher Quality)
                      </label>
                      <span className="font-mono text-[#93c5fd] tabular-nums">
                        {selectedJob.video.qualityValue}
                      </span>
                    </div>
                    <div className="flex items-center gap-3">
                      <input
                        id="pro-crf-slider"
                        type="range"
                        min={0}
                        max={45}
                        step={1}
                        value={selectedJob.video.qualityValue}
                        onChange={(e) =>
                          onProEdit(selectedJob.id, (d) => ({
                            ...d,
                            video: { ...d.video, qualityValue: Number(e.target.value) },
                          }))
                        }
                        className="ntk-slider flex-1"
                      />
                      <input
                        type="number"
                        aria-label="Quality numeric value"
                        min={0}
                        max={51}
                        value={selectedJob.video.qualityValue}
                        onChange={(e) =>
                          onProEdit(selectedJob.id, (d) => ({
                            ...d,
                            video: {
                              ...d.video,
                              qualityValue: Math.min(51, Math.max(0, Number(e.target.value) || 0)),
                            },
                          }))
                        }
                        className="w-16 px-2.5 py-1.5 rounded-lg bg-[#161a24] border border-[#333d50] text-center text-sm font-mono text-[#eef2f7] tabular-nums focus:outline-none focus:border-[#3b82f6]"
                      />
                    </div>
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <label htmlFor="pro-bitrate-slider" className="text-[#9aa7bc]">
                        Target Video Bitrate (kbps)
                      </label>
                      <span className="font-mono text-[#93c5fd] tabular-nums">
                        {selectedJob.video.bitrateKbps}k
                      </span>
                    </div>
                    <div className="flex items-center gap-3">
                      <input
                        id="pro-bitrate-slider"
                        type="range"
                        min={500}
                        max={40000}
                        step={250}
                        value={selectedJob.video.bitrateKbps}
                        onChange={(e) =>
                          onProEdit(selectedJob.id, (d) => ({
                            ...d,
                            video: { ...d.video, bitrateKbps: Number(e.target.value) },
                          }))
                        }
                        className="ntk-slider flex-1"
                      />
                      <input
                        type="number"
                        aria-label="Target bitrate kbps"
                        min={200}
                        max={100000}
                        value={selectedJob.video.bitrateKbps}
                        onChange={(e) =>
                          onProEdit(selectedJob.id, (d) => ({
                            ...d,
                            video: {
                              ...d.video,
                              bitrateKbps: Math.max(200, Number(e.target.value) || 1000),
                            },
                          }))
                        }
                        className="w-24 px-2.5 py-1.5 rounded-lg bg-[#161a24] border border-[#333d50] text-center text-sm font-mono text-[#eef2f7] tabular-nums focus:outline-none focus:border-[#3b82f6]"
                      />
                    </div>
                  </div>
                )}

                <label className="block space-y-1.5">
                  <span className="text-xs text-[#9aa7bc]">Encoder Preset</span>
                  <select
                    aria-label="Encoder Preset"
                    value={selectedJob.video.encoderPreset}
                    onChange={(e) =>
                      onProEdit(selectedJob.id, (d) => ({
                        ...d,
                        video: { ...d.video, encoderPreset: e.target.value },
                      }))
                    }
                    className={selectClasses}
                  >
                    <option value="p7">p7 (High Quality NVENC)</option>
                    <option value="p6">p6 (Balanced Quality NVENC)</option>
                    <option value="p4">p4 (Medium NVENC)</option>
                    <option value="slow">slow (High Efficiency CPU)</option>
                    <option value="medium">medium (Balanced CPU)</option>
                    <option value="fast">fast (Quick CPU)</option>
                    <option value="ultrafast">ultrafast (Draft)</option>
                  </select>
                </label>

                <label className="block space-y-1.5">
                  <span className="text-xs text-[#9aa7bc]">Target Resolution Cap</span>
                  <select
                    aria-label="Target Resolution Cap"
                    value={currentResValue}
                    onChange={(e) => {
                      const val = e.target.value;
                      onProEdit(selectedJob.id, (d) => {
                        if (val === 'source') {
                          return { ...d, video: { ...d.video, maxWidth: null, maxHeight: null } };
                        }
                        const [w, h] = val.split('x').map(Number);
                        return { ...d, video: { ...d.video, maxWidth: w, maxHeight: h } };
                      });
                    }}
                    className={selectClasses}
                  >
                    <option value="source">Same as Source</option>
                    <option value="3840x2160">3840×2160 (4K UHD)</option>
                    <option value="1920x1080">1920×1080 (1080p HD)</option>
                    <option value="1280x720">1280×720 (720p Mobile)</option>
                    <option value="854x480">854×480 (480p SD)</option>
                  </select>
                </label>
              </div>
            </SectionCard>

            {/* 3. Modular UniConverter-Style Pro Panels (URL Stream, Compressor, Trim/Crop/Rotate/GIF, Watermark, Image Batch) */}
            <ProEditPanels job={selectedJob} onProEdit={onProEdit} hasBranch={hasBranch} />

            {/* 4. Advanced Video */}
            <SectionCard
              title="Advanced Video & HDR Color"
              defaultOpen={false}
              badge={
                hasBranch('video.pixelFormat') ||
                hasBranch('video.toneMap') ||
                hasBranch('video.fps') ||
                hasBranch('video.filters')
                  ? 'Customized'
                  : undefined
              }
            >
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                <label className="block space-y-1.5">
                  <span className="text-xs text-[#9aa7bc]">Pixel Format</span>
                  <select
                    aria-label="Pixel Format"
                    value={selectedJob.video.pixelFormat}
                    onChange={(e) =>
                      onProEdit(selectedJob.id, (d) => ({
                        ...d,
                        video: { ...d.video, pixelFormat: e.target.value as PixelFormat },
                      }))
                    }
                    className={selectClasses}
                  >
                    <option value="yuv420p">yuv420p (8-bit Universal)</option>
                    <option value="yuv422p">yuv422p (4:2:2 Broadcast)</option>
                    <option value="p010le">p010le (10-bit HDR)</option>
                    <option value="rgb24">rgb24 (Uncompressed RGB)</option>
                  </select>
                </label>

                <label className="block space-y-1.5">
                  <span className="text-xs text-[#9aa7bc]">Frame Rate (FPS)</span>
                  <select
                    aria-label="Frame Rate"
                    value={selectedJob.video.fps === null ? 'source' : String(selectedJob.video.fps)}
                    onChange={(e) =>
                      onProEdit(selectedJob.id, (d) => ({
                        ...d,
                        video: {
                          ...d.video,
                          fps: e.target.value === 'source' ? null : Number(e.target.value),
                        },
                      }))
                    }
                    className={selectClasses}
                  >
                    <option value="source">Same as Source</option>
                    <option value="60">60 fps</option>
                    <option value="30">30 fps</option>
                    <option value="24">24 fps</option>
                    <option value="23.976">23.976 fps (Cinema)</option>
                  </select>
                </label>

                <div className="flex items-center justify-between gap-3 px-3 py-2 rounded-lg bg-[#161a24] border border-[#333d50]">
                  <span className="text-xs font-medium text-[#dce4f0]">
                    HDR-to-SDR Tone-Mapping
                  </span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={selectedJob.video.toneMap.enabled}
                    aria-label="Toggle HDR-to-SDR Tone-Mapping"
                    onClick={() =>
                      onProEdit(selectedJob.id, (d) => ({
                        ...d,
                        video: {
                          ...d.video,
                          toneMap: { ...d.video.toneMap, enabled: !d.video.toneMap.enabled },
                        },
                      }))
                    }
                    className={`relative w-10 h-5 rounded-full transition-colors cursor-pointer ${
                      selectedJob.video.toneMap.enabled ? 'bg-[#3b82f6]' : 'bg-[#353f54]'
                    }`}
                  >
                    <span
                      className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white transition-transform ${
                        selectedJob.video.toneMap.enabled ? 'translate-x-5' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>

                <label className="block space-y-1.5">
                  <span className="text-xs text-[#9aa7bc]">Tone-Map Algorithm</span>
                  <select
                    aria-label="Tone-Map Algorithm"
                    disabled={!selectedJob.video.toneMap.enabled}
                    value={selectedJob.video.toneMap.algorithm}
                    onChange={(e) =>
                      onProEdit(selectedJob.id, (d) => ({
                        ...d,
                        video: {
                          ...d.video,
                          toneMap: {
                            ...d.video.toneMap,
                            algorithm: e.target.value as ToneMapAlgorithm,
                          },
                        },
                      }))
                    }
                    className={`${selectClasses} disabled:opacity-45`}
                  >
                    <option value="libplacebo">libplacebo (Vulkan BT.2446a)</option>
                    <option value="zimg">zimg (Mobius Linear Rec.709)</option>
                    <option value="rec709-hable">Rec.709 (Hable Filmic)</option>
                  </select>
                </label>
              </div>

              <label className="block space-y-1.5">
                <span className="text-xs text-[#9aa7bc]">Custom Filter Chain (-vf)</span>
                <input
                  type="text"
                  placeholder="e.g. hqdn3d=1.5:1.5:6:6,unsharp=5:5:0.8"
                  value={selectedJob.video.customFilterChain}
                  onChange={(e) =>
                    onProEdit(selectedJob.id, (d) => ({
                      ...d,
                      video: { ...d.video, customFilterChain: e.target.value },
                    }))
                  }
                  className={inputClasses}
                />
              </label>
            </SectionCard>

            {/* 5. Audio Enhance, Loudness & Subtitles */}
            <SectionCard
              title="Audio Enhance, Loudness & Subtitles"
              badge={
                hasBranch('audio.bitrate') ||
                hasBranch('audio.channels') ||
                hasBranch('audio.loudness') ||
                hasBranch('audio.enhance') ||
                hasBranch('subtitles')
                  ? 'Customized'
                  : undefined
              }
            >
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                <label className="block space-y-1.5">
                  <span className="text-xs text-[#9aa7bc]">Audio Bitrate</span>
                  <select
                    aria-label="Audio Bitrate"
                    value={String(selectedJob.audio.bitrateKbps)}
                    onChange={(e) =>
                      onProEdit(selectedJob.id, (d) => ({
                        ...d,
                        audio: { ...d.audio, bitrateKbps: Number(e.target.value) },
                      }))
                    }
                    className={selectClasses}
                  >
                    <option value="320">320k (Archival / MP3 Max)</option>
                    <option value="256">256k (High Quality)</option>
                    <option value="192">192k (Standard Web)</option>
                    <option value="128">128k (Compact / Mobile)</option>
                    <option value="96">96k (Speech / Podcast)</option>
                  </select>
                </label>

                <label className="block space-y-1.5">
                  <span className="text-xs text-[#9aa7bc]">Audio Channels</span>
                  <select
                    aria-label="Audio Channels"
                    value={
                      selectedJob.audio.channels === null
                        ? 'source'
                        : String(selectedJob.audio.channels)
                    }
                    onChange={(e) =>
                      onProEdit(selectedJob.id, (d) => ({
                        ...d,
                        audio: {
                          ...d.audio,
                          channels: e.target.value === 'source' ? null : Number(e.target.value),
                        },
                      }))
                    }
                    className={selectClasses}
                  >
                    <option value="source">Same as Source</option>
                    <option value="2">Stereo (2.0)</option>
                    <option value="1">Mono (1.0)</option>
                    <option value="6">5.1 Surround</option>
                  </select>
                </label>
              </div>

              {/* Audio Enhance Toggles */}
              <div className="flex flex-wrap items-center gap-4 px-3.5 py-2.5 rounded-lg bg-[#161a24] border border-[#30394c] text-xs text-[#dce4f0]">
                <label className="inline-flex items-center gap-2 cursor-pointer">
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
                  <span>Noise Reduction (afftdn)</span>
                </label>

                <label className="inline-flex items-center gap-2 cursor-pointer">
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
                  <span>Vocal / Speech Clarity EQ</span>
                </label>

                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={selectedJob.audio.enhance.vocalIsolation}
                    onChange={(e) =>
                      onProEdit(selectedJob.id, (d) => ({
                        ...d,
                        audio: {
                          ...d.audio,
                          enhance: { ...d.audio.enhance, vocalIsolation: e.target.checked },
                        },
                      }))
                    }
                    className="accent-[#3b82f6]"
                  />
                  <span>Vocal Isolation</span>
                </label>

                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={selectedJob.audio.enhance.deEsser}
                    onChange={(e) =>
                      onProEdit(selectedJob.id, (d) => ({
                        ...d,
                        audio: {
                          ...d.audio,
                          enhance: { ...d.audio.enhance, deEsser: e.target.checked },
                        },
                      }))
                    }
                    className="accent-[#3b82f6]"
                  />
                  <span>De-Esser</span>
                </label>
              </div>

              <label className="block space-y-1.5">
                <span className="text-xs text-[#9aa7bc]">
                  Cover Art Image (optional — exports audio-to-video when container is .mp4)
                </span>
                <input
                  type="text"
                  aria-label="Audio Cover Image Path"
                  placeholder="e.g. album_cover.jpg"
                  value={selectedJob.audio.enhance.coverImagePath}
                  onChange={(e) =>
                    onProEdit(selectedJob.id, (d) => ({
                      ...d,
                      audio: {
                        ...d.audio,
                        enhance: { ...d.audio.enhance, coverImagePath: e.target.value },
                      },
                    }))
                  }
                  className={inputClasses}
                />
              </label>

              {/* Two-Pass EBU R128 Loudness Normalization */}
              <div className="rounded-lg bg-[#161a24] border border-[#30394c] p-3.5 space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <span className="text-xs font-semibold text-[#eef2f7]">
                      Two-Pass EBU R128 Loudness Normalization
                    </span>
                    <p className="text-[11px] text-[#8593ab]">
                      Emits Pass 1 measurement JSON + Pass 2 linear gain normalization
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={selectedJob.audio.loudness.enabled}
                    aria-label="Toggle EBU R128 Loudness Normalization"
                    onClick={() =>
                      onProEdit(selectedJob.id, (d) => ({
                        ...d,
                        audio: {
                          ...d.audio,
                          loudness: { ...d.audio.loudness, enabled: !d.audio.loudness.enabled },
                        },
                      }))
                    }
                    className={`relative w-10 h-5 rounded-full transition-colors shrink-0 cursor-pointer ${
                      selectedJob.audio.loudness.enabled ? 'bg-[#3b82f6]' : 'bg-[#353f54]'
                    }`}
                  >
                    <span
                      className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white transition-transform ${
                        selectedJob.audio.loudness.enabled ? 'translate-x-5' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>

                {selectedJob.audio.loudness.enabled && (
                  <div className="grid grid-cols-3 gap-2.5 pt-1">
                    <label className="block space-y-1">
                      <span className="text-[11px] text-[#9aa7bc]">targetI (LUFS)</span>
                      <input
                        type="number"
                        step="0.5"
                        min={-36}
                        max={-5}
                        value={selectedJob.audio.loudness.targetI}
                        onChange={(e) =>
                          onProEdit(selectedJob.id, (d) => ({
                            ...d,
                            audio: {
                              ...d.audio,
                              loudness: { ...d.audio.loudness, targetI: Number(e.target.value) },
                            },
                          }))
                        }
                        className={inputClasses}
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="text-[11px] text-[#9aa7bc]">targetTP (dBTP)</span>
                      <input
                        type="number"
                        step="0.1"
                        min={-9}
                        max={0}
                        value={selectedJob.audio.loudness.targetTP}
                        onChange={(e) =>
                          onProEdit(selectedJob.id, (d) => ({
                            ...d,
                            audio: {
                              ...d.audio,
                              loudness: { ...d.audio.loudness, targetTP: Number(e.target.value) },
                            },
                          }))
                        }
                        className={inputClasses}
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="text-[11px] text-[#9aa7bc]">LRA (LU)</span>
                      <input
                        type="number"
                        step="1"
                        min={1}
                        max={20}
                        value={selectedJob.audio.loudness.lra}
                        onChange={(e) =>
                          onProEdit(selectedJob.id, (d) => ({
                            ...d,
                            audio: {
                              ...d.audio,
                              loudness: { ...d.audio.loudness, lra: Number(e.target.value) },
                            },
                          }))
                        }
                        className={inputClasses}
                      />
                    </label>
                  </div>
                )}
              </div>

              {/* Subtitles Mode + Format + Track File */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <label className="block space-y-1.5">
                  <span className="text-xs text-[#9aa7bc]">Subtitles Mode</span>
                  <select
                    aria-label="Subtitles Mode"
                    value={selectedJob.subtitles.mode}
                    onChange={(e) =>
                      onProEdit(selectedJob.id, (d) => ({
                        ...d,
                        subtitles: { ...d.subtitles, mode: e.target.value as SubtitleMode },
                      }))
                    }
                    className={selectClasses}
                  >
                    <option value="none">None</option>
                    <option value="soft-mux">Soft-Mux Track</option>
                    <option value="sidecar-srt">Sidecar SRT (.srt)</option>
                    <option value="sidecar-vtt">Sidecar WebVTT (.vtt)</option>
                    <option value="sidecar-ass">Sidecar ASS (.ass)</option>
                    <option value="burn-in">Burn Captions (Hardsub)</option>
                  </select>
                </label>

                <label className="block space-y-1.5">
                  <span className="text-xs text-[#9aa7bc]">Subtitle Format</span>
                  <select
                    aria-label="Subtitle Output Format"
                    disabled={selectedJob.subtitles.mode === 'none'}
                    value={selectedJob.subtitles.outputFormat}
                    onChange={(e) =>
                      onProEdit(selectedJob.id, (d) => ({
                        ...d,
                        subtitles: {
                          ...d.subtitles,
                          outputFormat: e.target.value as SubtitleFormat,
                        },
                      }))
                    }
                    className={`${selectClasses} disabled:opacity-45`}
                  >
                    <option value="srt">SRT</option>
                    <option value="vtt">WebVTT</option>
                    <option value="ass">ASS / SSA</option>
                  </select>
                </label>

                <label className="block space-y-1.5">
                  <span className="text-xs text-[#9aa7bc]">Subtitle File</span>
                  <input
                    type="text"
                    disabled={selectedJob.subtitles.mode === 'none'}
                    placeholder="subtitle_file.srt"
                    value={selectedJob.subtitles.sourceFile}
                    onChange={(e) =>
                      onProEdit(selectedJob.id, (d) => ({
                        ...d,
                        subtitles: { ...d.subtitles, sourceFile: e.target.value },
                      }))
                    }
                    className={`${inputClasses} disabled:opacity-45`}
                  />
                </label>
              </div>

              {/* External Soft-Mux Subtitle Tracks */}
              {selectedJob.subtitles.mode === 'soft-mux' && (
                <div className="pt-2 border-t border-[#2c3446] space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs text-[#9aa7bc]">
                      External Subtitle Tracks ({selectedJob.subtitles.externalTracks.length})
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        onProEdit(selectedJob.id, (d) => ({
                          ...d,
                          subtitles: {
                            ...d.subtitles,
                            externalTracks: [
                              ...d.subtitles.externalTracks,
                              {
                                id: `sub-${Date.now()}`,
                                path: `captions_${d.subtitles.externalTracks.length + 1}.srt`,
                                language: 'eng',
                                label: `Track ${d.subtitles.externalTracks.length + 1}`,
                              },
                            ],
                          },
                        }))
                      }
                      className="inline-flex items-center gap-1 px-2 py-1 rounded text-xs bg-[#253652] border border-[#3b82f6]/45 text-[#dbeafe] hover:bg-[#2c4266] cursor-pointer"
                    >
                      <Plus className="w-3 h-3" />
                      Add Track
                    </button>
                  </div>
                  {selectedJob.subtitles.externalTracks.map((trk) => (
                    <div key={trk.id} className="grid grid-cols-12 gap-2 items-center">
                      <input
                        type="text"
                        aria-label="External subtitle path"
                        value={trk.path}
                        onChange={(e) =>
                          onProEdit(selectedJob.id, (d) => ({
                            ...d,
                            subtitles: {
                              ...d.subtitles,
                              externalTracks: d.subtitles.externalTracks.map((t) =>
                                t.id === trk.id ? { ...t, path: e.target.value } : t
                              ),
                            },
                          }))
                        }
                        className="col-span-7 px-2.5 py-1.5 rounded bg-[#161a24] border border-[#333d50] text-xs font-mono text-[#eef2f7]"
                      />
                      <input
                        type="text"
                        aria-label="External subtitle language"
                        value={trk.language}
                        onChange={(e) =>
                          onProEdit(selectedJob.id, (d) => ({
                            ...d,
                            subtitles: {
                              ...d.subtitles,
                              externalTracks: d.subtitles.externalTracks.map((t) =>
                                t.id === trk.id ? { ...t, language: e.target.value } : t
                              ),
                            },
                          }))
                        }
                        className="col-span-4 px-2.5 py-1.5 rounded bg-[#161a24] border border-[#333d50] text-xs font-mono text-[#eef2f7]"
                      />
                      <button
                        type="button"
                        aria-label={`Remove subtitle track ${trk.path}`}
                        onClick={() =>
                          onProEdit(selectedJob.id, (d) => ({
                            ...d,
                            subtitles: {
                              ...d.subtitles,
                              externalTracks: d.subtitles.externalTracks.filter(
                                (t) => t.id !== trk.id
                              ),
                            },
                          }))
                        }
                        className="col-span-1 flex justify-center text-[#9aa7bc] hover:text-[#fca5a5] cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </SectionCard>

            {/* 6. Chunking & Execution DAG */}
            <SectionCard
              title="Chunking & Execution DAG"
              defaultOpen={false}
              badge={hasBranch('dag') ? 'Customized' : undefined}
            >
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
                <label className="block space-y-1.5">
                  <span className="text-xs text-[#9aa7bc]">Chunking Strategy</span>
                  <select
                    aria-label="Chunking Strategy"
                    value={selectedJob.dag.chunkStrategy}
                    onChange={(e) =>
                      onProEdit(selectedJob.id, (d) => ({
                        ...d,
                        dag: { ...d.dag, chunkStrategy: e.target.value as ChunkStrategy },
                      }))
                    }
                    className={selectClasses}
                  >
                    <option value="none">Single Pass (None)</option>
                    <option value="scene-detect">Scene-Detect Split</option>
                    <option value="fixed-duration">Fixed Duration Segments</option>
                  </select>
                </label>

                <label className="block space-y-1.5">
                  <span className="text-xs text-[#9aa7bc]">Chunk Duration (sec)</span>
                  <input
                    type="number"
                    min={5}
                    max={300}
                    disabled={selectedJob.dag.chunkStrategy === 'none'}
                    value={selectedJob.dag.chunkDurationSec}
                    onChange={(e) =>
                      onProEdit(selectedJob.id, (d) => ({
                        ...d,
                        dag: {
                          ...d.dag,
                          chunkDurationSec: Math.max(5, Number(e.target.value) || 20),
                        },
                      }))
                    }
                    className={`${inputClasses} disabled:opacity-45`}
                  />
                </label>

                <label className="block space-y-1.5">
                  <span className="text-xs text-[#9aa7bc]">Max Parallel Workers</span>
                  <input
                    type="number"
                    min={1}
                    max={16}
                    value={selectedJob.dag.maxParallelWorkers}
                    onChange={(e) =>
                      onProEdit(selectedJob.id, (d) => ({
                        ...d,
                        dag: {
                          ...d.dag,
                          maxParallelWorkers: Math.min(16, Math.max(1, Number(e.target.value) || 1)),
                        },
                      }))
                    }
                    className={inputClasses}
                  />
                </label>
              </div>

              <div className="flex items-center justify-between pt-2">
                <span className="text-xs text-[#8d9ab0]">
                  Active DAG Stages: {selectedJob.dag.nodes.filter((n) => n.enabled).length} nodes
                </span>
                <button
                  type="button"
                  onClick={onOpenDagView}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#253652] border border-[#3b82f6]/50 text-[#dbeafe] hover:bg-[#2c4266] transition-colors cursor-pointer"
                >
                  <GitBranch className="w-3.5 h-3.5" />
                  Open Visual DAG Orchestrator
                </button>
              </div>
            </SectionCard>
          </>
        )}

        {/* Automation: Custom User Presets & Watch-Folder Rules (always accessible in Pro Mode) */}
        <AutomationPanels
          selectedJob={selectedJob}
          customPresets={customPresets}
          watchFolderRules={watchFolderRules}
          onSaveCustomPreset={onSaveCustomPreset}
          onApplyCustomPreset={onApplyCustomPreset}
          onDeleteCustomPreset={onDeleteCustomPreset}
          onExportCustomPresets={onExportCustomPresets}
          onImportCustomPresets={onImportCustomPresets}
          onAddWatchRule={onAddWatchRule}
          onToggleWatchRule={onToggleWatchRule}
          onDeleteWatchRule={onDeleteWatchRule}
        />
      </section>

      {/* RIGHT COLUMN (5 cols): Stacked Inspector (CLI / JSON AST / Rust Spec) + Batch Queue */}
      <aside className="xl:col-span-5 space-y-5 xl:sticky xl:top-20">
        <section
          aria-label="Compiled CLI, JSON AST, and Rust Spec Inspector"
          className="rounded-xl bg-[#1b202b] border border-[#2f384a] p-4 sm:p-5 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-[#f1f5f9]">
              Compiled CLI &amp; AST Inspector
            </h2>
            <div
              role="tablist"
              aria-label="Inspector View"
              className="flex items-center gap-1 p-0.5 rounded-lg bg-[#131720] border border-[#2c3446]"
            >
              <button
                type="button"
                role="tab"
                aria-selected={inspectorTab === 'cli-ast'}
                onClick={() => setInspectorTab('cli-ast')}
                className={`px-2.5 py-1 rounded-md text-xs font-semibold cursor-pointer ${
                  inspectorTab === 'cli-ast'
                    ? 'bg-[#3b82f6] text-white'
                    : 'bg-transparent text-[#8d9ab0] hover:text-white'
                }`}
              >
                CLI &amp; JSON AST
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={inspectorTab === 'rust'}
                onClick={() => setInspectorTab('rust')}
                className={`px-2.5 py-1 rounded-md text-xs font-semibold cursor-pointer ${
                  inspectorTab === 'rust'
                    ? 'bg-[#3b82f6] text-white'
                    : 'bg-transparent text-[#8d9ab0] hover:text-white'
                }`}
              >
                ntk_core_spec.rs
              </button>
            </div>
          </div>

          {inspectorTab === 'cli-ast' ? (
            <>
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-[#9aa7bc]">Compiled Pipeline CLI</span>
                  <button
                    type="button"
                    disabled={!compiledCli}
                    onClick={() => copyText(compiledCli, setCopiedCli)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs bg-[#242b3a] border border-[#364156] text-[#dce4f0] hover:bg-[#2d3649] disabled:opacity-40 cursor-pointer"
                  >
                    {copiedCli ? (
                      <>
                        <Check className="w-3 h-3 text-[#4ade80]" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3" />
                        Copy
                      </>
                    )}
                  </button>
                </div>
                <pre className="p-3.5 rounded-lg bg-[#12161f] border border-[#2d3648] text-xs font-mono text-[#dce7f8] whitespace-pre-wrap break-all leading-relaxed max-h-48 overflow-y-auto">
                  {compiledCli || 'Add a file or URL to preview compiled yt-dlp / FFmpeg CLI flags.'}
                </pre>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-[#9aa7bc]">
                    JSON AST (schemaVersion: 2.0.0)
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={!selectedJob}
                      onClick={() => copyText(formattedAst, setCopiedAst)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs bg-[#242b3a] border border-[#364156] text-[#dce4f0] hover:bg-[#2d3649] disabled:opacity-40 cursor-pointer"
                    >
                      {copiedAst ? (
                        <>
                          <Check className="w-3 h-3 text-[#4ade80]" />
                          Copied
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3" />
                          Copy JSON
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={onOpenExportModal}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs bg-[#1e3252] border border-[#3b82f6]/45 text-[#dbeafe] hover:bg-[#274069] cursor-pointer"
                    >
                      <Code2 className="w-3 h-3" />
                      Export
                    </button>
                  </div>
                </div>
                <pre className="p-3.5 rounded-lg bg-[#12161f] border border-[#2d3648] text-xs font-mono text-[#b9d2f7] leading-relaxed max-h-60 overflow-auto">
                  {formattedAst}
                </pre>
              </div>
            </>
          ) : (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-[#9aa7bc]">
                  Phase 2 Rust Spec (ntk_core_spec.rs · {phase2TargetOs})
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => copyText(rustPreview, setCopiedRust)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs bg-[#242b3a] border border-[#364156] text-[#dce4f0] hover:bg-[#2d3649] cursor-pointer"
                  >
                    {copiedRust ? (
                      <>
                        <Check className="w-3 h-3 text-[#4ade80]" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3" />
                        Copy Rust
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={onOpenExportModal}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs bg-[#1e3252] border border-[#3b82f6]/45 text-[#dbeafe] hover:bg-[#274069] cursor-pointer"
                  >
                    <Code2 className="w-3 h-3" />
                    Full Drawer
                  </button>
                </div>
              </div>
              <pre className="p-3.5 rounded-lg bg-[#12161f] border border-[#2d3648] text-xs font-mono text-[#c9dbf7] leading-relaxed max-h-[420px] overflow-auto">
                {rustPreview}
              </pre>
            </div>
          )}
        </section>

        {/* Bottom Card: Batch Queue */}
        <section
          aria-label="Pro Batch Queue"
          className="rounded-xl bg-[#1b202b] border border-[#2f384a] p-4 sm:p-5 space-y-3.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-[#f1f5f9]">Batch Queue</h2>
              <div className="text-xs text-[#8d9ab0] tabular-nums">{jobs.length} Items</div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-[#252c3b] border border-[#384357] text-[#dce4f0] hover:bg-[#2f384c] transition-colors cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Add File
              </button>
              <button
                type="button"
                onClick={() => setShowUrlForm((v) => !v)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-[#182c38] border border-[#06b6d4]/45 text-[#a5f3fc] hover:bg-[#1e3a4a] transition-colors cursor-pointer"
              >
                <CloudDownload className="w-3.5 h-3.5" />
                Add URL
              </button>
              <button
                type="button"
                disabled={jobs.length === 0}
                onClick={onClearQueue}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-[#252c3b] border border-[#384357] text-[#dce4f0] hover:text-[#fca5a5] hover:border-[#ef4444]/40 disabled:opacity-40 transition-colors cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Clear
              </button>
              {anyRunning ? (
                <button
                  type="button"
                  onClick={onPauseAll}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#d97706] hover:bg-[#b45309] text-white transition-colors cursor-pointer"
                >
                  <Pause className="w-3.5 h-3.5" />
                  Pause
                </button>
              ) : (
                <button
                  type="button"
                  disabled={jobs.length === 0}
                  onClick={onStartAll}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#3b82f6] hover:bg-[#2563eb] text-white disabled:opacity-40 transition-colors cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5" />
                  Start Batch
                </button>
              )}
            </div>
          </div>

          {showUrlForm && (
            <UrlIngestBar
              compact
              onAddUrls={(raw, opts) => {
                onAddUrls(raw, opts);
                setShowUrlForm(false);
              }}
            />
          )}

          {/* Storage / Cache Usage & Quick Clear Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-2 rounded-lg bg-[#141822] border border-[#2a3345] text-[11px]">
            <div className="flex items-center gap-1.5 text-[#9aa7bc] font-mono tabular-nums min-w-0">
              <HardDrive className="w-3.5 h-3.5 text-[#34d399] shrink-0" />
              <span className="truncate">
                Temp: <span className="text-[#e2e8f0]">{formatBytes(storageSummary.tempBytes)}</span>
                {' · '}
                Out: <span className="text-[#93c5fd]">{formatBytes(storageSummary.outputBytes)}</span>
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-1">
              {jobs.some((j) => j.status === 'Completed') && (
                <button
                  type="button"
                  onClick={onClearCompleted}
                  className="px-2 py-1 rounded bg-[#212836] border border-[#343f54] text-[#cbd5e1] hover:text-white cursor-pointer"
                >
                  Clear Done
                </button>
              )}
              {jobs.some((j) => j.status === 'Failed' || j.status === 'Cancelled') && (
                <button
                  type="button"
                  onClick={onClearFailed}
                  className="px-2 py-1 rounded bg-[#2e181d] border border-[#ef4444]/40 text-[#fecaca] hover:bg-[#3f1f26] cursor-pointer"
                >
                  Clear Failed
                </button>
              )}
              <button
                type="button"
                disabled={storageSummary.tempRefCount === 0}
                onClick={onPurgeTempCache}
                className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#182924] border border-[#34d399]/40 text-[#a7f3d0] hover:bg-[#1f3830] disabled:opacity-40 cursor-pointer"
              >
                <Trash2 className="w-3 h-3" />
                Purge Temp/Cache
              </button>
            </div>
          </div>

          {/* Multi-Select Status Filter & Batch Action Toolbar */}
          {jobs.length > 0 && (
            <div className="space-y-2 px-2.5 py-2 rounded-lg bg-[#161a24] border border-[#2c3446] text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="inline-flex items-center gap-2 text-[#cbd5e1] cursor-pointer">
                  <input
                    type="checkbox"
                    aria-label="Select all batch items"
                    checked={jobs.length > 0 && validCheckedIds.length === jobs.length}
                    onChange={(e) =>
                      setCheckedJobIds(e.target.checked ? jobs.map((j) => j.id) : [])
                    }
                    className="accent-[#3b82f6]"
                  />
                  <span className="font-medium tabular-nums">
                    {validCheckedIds.length > 0
                      ? `${validCheckedIds.length} selected`
                      : 'Select'}
                  </span>
                </label>

                <div
                  className="flex flex-wrap items-center gap-1 text-[11px]"
                  role="group"
                  aria-label="Select queue items by status"
                >
                  {(
                    [
                      ['all', 'All'],
                      ['queued', 'Queued'],
                      ['running', 'Running'],
                      ['completed', 'Done'],
                      ['failed', 'Failed'],
                    ] as [BatchSelectionFilter, string][]
                  ).map(([filter, label]) => (
                    <button
                      key={filter}
                      type="button"
                      onClick={() => setCheckedJobIds(selectJobIdsByStatus(jobs, filter))}
                      className="px-1.5 py-0.5 rounded bg-[#1f2634] border border-[#313b4f] text-[#9aa7bc] hover:text-white hover:border-[#4b83e8] cursor-pointer"
                    >
                      {label}
                    </button>
                  ))}
                  {validCheckedIds.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setCheckedJobIds([])}
                      className="px-1.5 py-0.5 rounded text-[#8d9ab0] hover:text-white cursor-pointer"
                    >
                      None
                    </button>
                  )}
                </div>
              </div>

              {validCheckedIds.length > 0 && (
                <div className="space-y-1.5 pt-1.5 border-t border-[#262e40]">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <select
                      aria-label="Bulk preset target"
                      value={bulkPresetId}
                      onChange={(e) => setBulkPresetId(e.target.value as PresetId)}
                      className="flex-1 min-w-[130px] px-2 py-1 rounded bg-[#1f2634] border border-[#333d50] text-[11px] text-[#eef2f7]"
                    >
                      {PRESET_DEFINITIONS.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => {
                        onBulkApplyPreset(validCheckedIds, bulkPresetId);
                      }}
                      className="px-2 py-1 rounded bg-[#253652] border border-[#3b82f6]/45 text-[#dbeafe] hover:bg-[#2c4266] text-[11px] font-medium cursor-pointer"
                    >
                      Apply Preset
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <select
                      aria-label="Bulk hardware acceleration override"
                      value={bulkHwAccel}
                      onChange={(e) => setBulkHwAccel(e.target.value as HwAccelMode)}
                      className="px-2 py-1 rounded bg-[#1f2634] border border-[#333d50] text-[11px] text-[#eef2f7]"
                    >
                      <option value="nvenc">NVENC</option>
                      <option value="qsv">QSV</option>
                      <option value="vaapi">VA-API</option>
                      <option value="auto">Auto HW</option>
                      <option value="cpu-fallback">CPU Fallback</option>
                    </select>
                    <button
                      type="button"
                      onClick={() => onBulkApplyHwAccel(validCheckedIds, bulkHwAccel)}
                      className="px-2 py-1 rounded bg-[#212836] border border-[#384357] text-[#dce4f0] hover:bg-[#2b3447] text-[11px] cursor-pointer"
                    >
                      Set HW
                    </button>
                    <button
                      type="button"
                      onClick={() => onBulkRetryJobs(validCheckedIds)}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#1e3252] border border-[#3b82f6]/45 text-[#dbeafe] hover:bg-[#274069] text-[11px] cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" />
                      Retry
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onBulkDeleteJobs(validCheckedIds, 'history-only');
                        setCheckedJobIds([]);
                      }}
                      className="px-2 py-1 rounded bg-[#252c3b] border border-[#3e4a61] text-[#cbd5e1] hover:text-white text-[11px] cursor-pointer"
                    >
                      Delete History
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onBulkDeleteJobs(validCheckedIds, 'history-and-file');
                        setCheckedJobIds([]);
                      }}
                      className="px-2 py-1 rounded bg-[#2e181d] border border-[#ef4444]/45 text-[#fecaca] hover:bg-[#3f1f26] text-[11px] font-medium cursor-pointer"
                    >
                      Delete + Files
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="space-y-2 max-h-[360px] overflow-y-auto pr-0.5">
            {jobs.length === 0 ? (
              <div className="p-6 text-center text-xs text-[#8b98b0] rounded-lg bg-[#161a24] border border-[#2c3446]">
                Queue is empty. Click &ldquo;Add File&rdquo; or &ldquo;Add URL&rdquo; above.
              </div>
            ) : (
              jobs.map((job, idx) => {
                const isSelected = selectedJob?.id === job.id;
                const isChecked = validCheckedIds.includes(job.id);
                const estOut = estimateOutputBytes(job);
                const pct = Math.round(job.telemetry.progressPct);
                const isActive = job.status === 'Processing' || job.status === 'Analyzing';
                return (
                  <div
                    key={job.id}
                    draggable
                    onDragStart={() => setDragIndex(idx)}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={() => {
                      if (dragIndex !== null && dragIndex !== idx) {
                        onReorderJobs(dragIndex, idx);
                      }
                      setDragIndex(null);
                    }}
                    onClick={() => onSelectJob(job.id)}
                    className={`group rounded-lg border p-2.5 transition-all cursor-pointer ${
                      isSelected
                        ? 'bg-[#263044] border-[#4c8bf5]'
                        : 'bg-[#212734] border-[#313a4d] hover:border-[#47556e]'
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
                      <input
                        type="checkbox"
                        aria-label={`Select ${job.filename} for bulk actions`}
                        checked={isChecked}
                        onClick={(e) => e.stopPropagation()}
                        onChange={(e) =>
                          setCheckedJobIds((prev) =>
                            e.target.checked
                              ? [...prev, job.id]
                              : prev.filter((id) => id !== job.id)
                          )
                        }
                        className="accent-[#3b82f6] shrink-0"
                      />
                      <GripVertical
                        className="w-3.5 h-3.5 text-[#62708a] shrink-0 cursor-grab"
                        aria-hidden="true"
                      />
                      <MediaThumb tone={job.thumbnailTone} mediaKind={job.probe.mediaKind} />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-[#eef2f7] truncate">
                            {job.filename}
                          </span>
                          <span className="text-[11px] font-mono text-[#93c5fd] shrink-0 tabular-nums">
                            {formatBytes(estOut)}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-2 text-[11px] text-[#8d9ab0] mt-0.5 font-mono tabular-nums">
                          <span className="truncate">
                            {job.status} · .{job.container}
                            {job.status === 'Processing' && job.telemetry.ewmaSpeedX > 0
                              ? ` · ${job.telemetry.ewmaSpeedX.toFixed(1)}x (${formatDuration(
                                  job.telemetry.etaSeconds
                                )})`
                              : ''}
                          </span>
                          <div
                            className="inline-flex items-center gap-1.5 shrink-0"
                            onClick={(e) => e.stopPropagation()}
                          >
                            {job.status === 'Completed' ? (
                              <button
                                type="button"
                                onClick={() => onDownloadJob(job.id)}
                                aria-label={`Download ${job.filename}`}
                                className="inline-flex items-center gap-1 text-[#4ade80] hover:text-white cursor-pointer"
                              >
                                <Download className="w-3 h-3" />
                                Export
                              </button>
                            ) : isActive ? (
                              <button
                                type="button"
                                onClick={() => onCancelJob(job.id)}
                                aria-label={`Cancel ${job.filename}`}
                                title="Cancel job"
                                className="inline-flex items-center gap-0.5 text-[#fbbf24] hover:text-white cursor-pointer"
                              >
                                <Square className="w-2.5 h-2.5" />
                                Stop
                              </button>
                            ) : job.status === 'Failed' || job.status === 'Cancelled' ? (
                              <button
                                type="button"
                                onClick={() => onRetryJob(job.id)}
                                aria-label={`Retry ${job.filename}`}
                                className="inline-flex items-center gap-1 text-[#93c5fd] hover:text-white cursor-pointer"
                              >
                                <RotateCcw className="w-3 h-3" />
                                Retry
                              </button>
                            ) : (
                              <span>{pct}%</span>
                            )}
                            <button
                              type="button"
                              onClick={() => onDuplicateJob(job.id)}
                              aria-label={`Duplicate ${job.filename}`}
                              title="Duplicate job"
                              className="p-0.5 rounded text-[#8d9ab0] hover:text-[#93c5fd] cursor-pointer"
                            >
                              <CopyPlus className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onRequestDeleteJob(job.id)}
                              aria-label={`Delete ${job.filename}`}
                              title="Delete history or history + stored file"
                              className="p-0.5 rounded text-[#8d9ab0] hover:text-[#fca5a5] cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                        {pct > 0 && pct < 100 && (
                          <div className="h-1 w-full rounded-full bg-[#30394b] mt-1.5 overflow-hidden">
                            <div
                              className="h-full rounded-full bg-[#46b877] transition-all duration-200"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </section>
      </aside>
    </div>
  );
}
