import React, { useMemo, useRef, useState } from 'react';
import type {
  AudioCodec,
  ChunkStrategy,
  ContainerFormat,
  ConversionJobState,
  HwAccelMode,
  PixelFormat,
  RateControlMode,
  SubtitleMode,
  ToneMapAlgorithm,
  VideoCodec,
} from '../core/types';
import {
  compileJobToCli,
  estimateOutputBytes,
  formatBytes,
  formatDuration,
} from '../core/compiler';
import { validateJobAst } from '../core/validator';
import { browserPhase1Adapter } from '../core/adapter';
import { MediaThumb } from './MediaThumb';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronRight,
  Code2,
  Copy,
  Download,
  GitBranch,
  GripVertical,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Trash2,
  Wrench,
} from 'lucide-react';

interface ProWorkspaceProps {
  jobs: ConversionJobState[];
  selectedJobId: string | null;
  onSelectJob: (id: string) => void;
  onProEdit: (jobId: string, updater: (draft: ConversionJobState) => ConversionJobState) => void;
  onRequestResetPreset: (jobId: string) => void;
  onApplyValidationFix: (jobId: string, issueId: string) => void;
  onAddFiles: (files: FileList | File[]) => void;
  onClearQueue: () => void;
  onStartAll: () => void;
  onPauseAll: () => void;
  onReorderJobs: (fromIndex: number, toIndex: number) => void;
  onOpenExportModal: () => void;
  onOpenDagView: () => void;
  onDownloadJob: (jobId: string) => void;
  onRetryJob: (jobId: string) => void;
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
      {open && <div className="px-4 pb-4 pt-1 space-y-3.5 border-t border-[#2c3446]">{children}</div>}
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
  onSelectJob,
  onProEdit,
  onRequestResetPreset,
  onApplyValidationFix,
  onAddFiles,
  onClearQueue,
  onStartAll,
  onPauseAll,
  onReorderJobs,
  onOpenExportModal,
  onOpenDagView,
  onDownloadJob,
  onRetryJob,
}: ProWorkspaceProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [copiedCli, setCopiedCli] = useState(false);
  const [copiedAst, setCopiedAst] = useState(false);
  const [dragIndex, setDragIndex] = useState<number | null>(null);

  const selectedJob = useMemo(
    () => jobs.find((j) => j.id === selectedJobId) ?? jobs[0] ?? null,
    [jobs, selectedJobId]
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
      basePresetId: selectedJob.basePresetId,
      presetStatus: selectedJob.presetStatus,
      customizedBranches: selectedJob.customizedBranches,
      container: selectedJob.container,
      video: selectedJob.video,
      audio: selectedJob.audio,
      subtitles: selectedJob.subtitles,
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
      {/* Hidden file input for Add File button */}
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

      {/* LEFT COLUMN (7 cols): Granular Encoding Controls */}
      <section
        aria-label="Granular Encoding Controls"
        className="xl:col-span-7 rounded-xl bg-[#1b202b] border border-[#2f384a] p-4 sm:p-5 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-[#f1f5f9] tracking-tight">
              Granular Encoding Controls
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
                  {browserPhase1Adapter.getCapability(selectedJob).badgeLabel}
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
          <div className="rounded-xl bg-[#212734] border border-[#313a4d] p-8 text-center space-y-3">
            <p className="text-sm font-medium text-[#dce4f0]">No files queued yet</p>
            <p className="text-xs text-[#8b98b0]">
              Add media files to inspect encoding controls, live FFmpeg CLI flags, and the canonical JSON AST.
            </p>
            <div className="flex items-center justify-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="px-4 py-2 rounded-lg text-xs font-semibold bg-[#3b82f6] hover:bg-[#2563eb] text-white cursor-pointer"
              >
                Add Files...
              </button>
            </div>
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
                hasBranch('container') || hasBranch('video.codec') || hasBranch('video.hwAccel') || hasBranch('audio.codec')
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
                    </optgroup>
                    <optgroup label="Audio Containers">
                      <option value="mp3">.mp3</option>
                      <option value="m4a">.m4a</option>
                      <option value="flac">.flac</option>
                    </optgroup>
                    <optgroup label="Image & Document">
                      <option value="webp">.webp</option>
                      <option value="avif">.avif</option>
                      <option value="png">.png</option>
                      <option value="jpg">.jpg</option>
                      <option value="gif">.gif</option>
                      <option value="svg">.svg</option>
                      <option value="pdf">.pdf</option>
                      <option value="md">.md</option>
                      <option value="txt">.txt</option>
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
              badge={hasBranch('video.rateControl') || hasBranch('video.resolution') ? 'Customized' : undefined}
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

            {/* 3. Advanced Video */}
            <SectionCard
              title="Advanced Video"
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

                {/* HDR-to-SDR Tone Mapping Toggle + Algorithm */}
                <div className="flex items-center justify-between gap-3 px-3 py-2 rounded-lg bg-[#161a24] border border-[#333d50]">
                  <span className="text-xs font-medium text-[#dce4f0]">HDR-to-SDR Tone-Mapping</span>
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

            {/* 4. Audio & Subtitles */}
            <SectionCard
              title="Audio & Subtitles"
              badge={
                hasBranch('audio.bitrate') ||
                hasBranch('audio.channels') ||
                hasBranch('audio.loudness') ||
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
                    value={selectedJob.audio.channels === null ? 'source' : String(selectedJob.audio.channels)}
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

              {/* Two-Pass EBU R128 Loudness Normalization */}
              <div className="rounded-lg bg-[#161a24] border border-[#30394c] p-3.5 space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <span className="text-xs font-semibold text-[#eef2f7]">
                      Two-Pass EBU R128 Loudness Normalization
                    </span>
                    <p className="text-[11px] text-[#8593ab]">
                      Measures integrated loudness in Pass 1 and applies linear gain in Pass 2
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

              {/* Subtitles Mode + Track File */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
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
                    <option value="sidecar-srt">Sidecar SRT (.srt)</option>
                    <option value="sidecar-vtt">Sidecar WebVTT (.vtt)</option>
                    <option value="burn-in">Burn Captions (Hardsub)</option>
                  </select>
                </label>

                <label className="block space-y-1.5">
                  <span className="text-xs text-[#9aa7bc]">Subtitle Track / Source File</span>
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
            </SectionCard>

            {/* 5. Chunking & Execution DAG */}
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
      </section>

      {/* RIGHT COLUMN (5 cols): Stacked Inspector + Batch Queue */}
      <aside className="xl:col-span-5 space-y-5">
        {/* Top Card: Compiled CLI & JSON AST Inspector */}
        <section
          aria-label="Compiled CLI and JSON AST Inspector"
          className="rounded-xl bg-[#1b202b] border border-[#2f384a] p-4 sm:p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-[#f1f5f9] tracking-tight">
              Compiled CLI &amp; JSON AST
            </h2>
            <span className="text-xs text-[#8d9ab0] font-medium">Inspector</span>
          </div>

          {/* CLI Box */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-[#a6b3c7]">CLI</span>
              <button
                type="button"
                disabled={!selectedJob}
                onClick={() => copyText(compiledCli, setCopiedCli)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium bg-[#252c3b] border border-[#3a455a] text-[#dce4f0] hover:bg-[#2f384c] transition-colors disabled:opacity-40 cursor-pointer"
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
            <pre className="p-3 rounded-lg bg-[#131720] border border-[#2d3648] text-xs font-mono text-[#dce7f8] whitespace-pre-wrap break-all max-h-28 overflow-y-auto leading-relaxed">
              {selectedJob ? compiledCli : 'Select a job to compile CLI pipeline flags...'}
            </pre>
          </div>

          {/* JSON AST Box */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-[#a6b3c7]">
                JSON AST <span className="font-mono text-[#6e7d97]">(v1.0.0)</span>
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={!selectedJob}
                  onClick={() => copyText(formattedAst, setCopiedAst)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium bg-[#252c3b] border border-[#3a455a] text-[#dce4f0] hover:bg-[#2f384c] transition-colors disabled:opacity-40 cursor-pointer"
                >
                  {copiedAst ? <Check className="w-3 h-3 text-[#4ade80]" /> : <Copy className="w-3 h-3" />}
                  {copiedAst ? 'Copied' : 'JSON'}
                </button>
                <button
                  type="button"
                  onClick={onOpenExportModal}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium bg-[#1f3250] border border-[#3b82f6]/45 text-[#bfdbfe] hover:bg-[#274066] transition-colors cursor-pointer"
                >
                  <Code2 className="w-3 h-3" />
                  Rust Spec
                </button>
              </div>
            </div>
            <pre className="p-3 rounded-lg bg-[#131720] border border-[#2d3648] text-[11.5px] font-mono text-[#a9c7f5] overflow-auto max-h-56 leading-relaxed">
              {formattedAst}
            </pre>
          </div>
        </section>

        {/* Bottom Card: Compact Batch Queue (Matches Pro Screenshot Reference) */}
        <section
          aria-label="Pro Batch Queue"
          className="rounded-xl bg-[#1b202b] border border-[#2f384a] p-4 sm:p-5 space-y-3.5"
        >
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-[#f1f5f9] tracking-tight">Batch Queue</h2>
              <p className="text-xs text-[#8c99b0] mt-0.5 tabular-nums">
                {jobs.length} {jobs.length === 1 ? 'Item' : 'Items'} · Drag cards to reorder
              </p>
            </div>

            <div className="flex flex-col items-end gap-2">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium bg-[#252c3b] border border-[#3a455a] text-[#dce4f0] hover:bg-[#2f384c] transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Plus className="w-3 h-3" />
                  Add File
                </button>
                <button
                  type="button"
                  disabled={jobs.length === 0}
                  onClick={onClearQueue}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium bg-[#252c3b] border border-[#3a455a] text-[#cbd5e1] hover:text-[#fca5a5] hover:border-[#ef4444]/40 transition-colors disabled:opacity-40 cursor-pointer whitespace-nowrap"
                >
                  <Trash2 className="w-3 h-3" />
                  Clear Queue
                </button>
              </div>

              <button
                type="button"
                disabled={jobs.length === 0}
                onClick={anyRunning ? onPauseAll : onStartAll}
                className={`w-full inline-flex items-center justify-center gap-1.5 px-4 py-1.5 rounded-lg text-xs font-semibold transition-colors disabled:opacity-40 cursor-pointer whitespace-nowrap ${
                  anyRunning
                    ? 'bg-[#d97706] hover:bg-[#b45309] text-white'
                    : 'bg-[#3b82f6] hover:bg-[#2563eb] text-white shadow-[0_2px_10px_rgba(59,130,246,0.3)]'
                }`}
              >
                {anyRunning ? (
                  <>
                    <Pause className="w-3.5 h-3.5" />
                    Pause Batch
                  </>
                ) : (
                  <>
                    <Play className="w-3.5 h-3.5 fill-current" />
                    Start Batch
                  </>
                )}
              </button>
            </div>
          </div>

          <div className="space-y-2.5 max-h-[340px] overflow-y-auto pr-0.5">
            {jobs.map((job, idx) => {
              const isSelected = selectedJob?.id === job.id;
              const estBytes = estimateOutputBytes(job);
              const issues = validateJobAst(job);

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
                      ? 'bg-[#252e41] border-[#4c8bf5]'
                      : 'bg-[#212734] border-[#313a4d] hover:border-[#46536b]'
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    <GripVertical
                      className="w-3.5 h-3.5 text-[#5a6780] group-hover:text-[#9aa7bc] shrink-0 cursor-grab"
                      aria-hidden="true"
                    />
                    <MediaThumb tone={job.thumbnailTone} mediaKind={job.probe.mediaKind} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-[#eef2f7] truncate">
                          {job.filename}
                        </span>
                        <span className="text-[11px] font-mono text-[#9aa7bc] tabular-nums shrink-0">
                          {formatBytes(job.probe.fileSizeBytes)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2 mt-0.5 text-[11px] text-[#8593ab]">
                        <span className="truncate">
                          {job.status === 'Processing'
                            ? `${Math.round(job.telemetry.progressPct)}% · ${job.telemetry.ewmaSpeedX.toFixed(1)}x · ${formatDuration(job.telemetry.etaSeconds)}`
                            : `${job.status} · .${job.container}`}
                          {job.presetStatus === 'custom-pro' ? ' · Custom' : ''}
                        </span>
                        <span className="font-mono text-[#93c5fd] tabular-nums shrink-0">
                          ~{formatBytes(estBytes)}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Inline micro progress bar, retry, or alert */}
                  {(job.telemetry.progressPct > 0 ||
                    issues.length > 0 ||
                    job.status === 'Completed' ||
                    job.status === 'Failed' ||
                    job.status === 'Cancelled') && (
                    <div className="mt-2 pt-2 border-t border-[#2d3648] flex items-center justify-between gap-2">
                      <div className="flex-1 h-1.5 rounded-full bg-[#30394b] overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all duration-200 ${
                            job.status === 'Completed'
                              ? 'bg-[#22c55e]'
                              : job.status === 'Failed'
                              ? 'bg-[#ef4444]'
                              : job.status === 'Paused'
                              ? 'bg-[#f59e0b]'
                              : 'bg-[#3b82f6]'
                          }`}
                          style={{ width: `${job.telemetry.progressPct}%` }}
                        />
                      </div>

                      {issues.length > 0 && (
                        <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-[#fbbf24] shrink-0">
                          <AlertTriangle className="w-3 h-3" />
                          {issues.length} {issues.length === 1 ? 'issue' : 'issues'}
                        </span>
                      )}

                      {(job.status === 'Failed' || job.status === 'Cancelled') && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onRetryJob(job.id);
                          }}
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#93c5fd] hover:text-white shrink-0 cursor-pointer"
                        >
                          <RotateCcw className="w-3 h-3" />
                          Retry
                        </button>
                      )}

                      {job.status === 'Completed' && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onDownloadJob(job.id);
                          }}
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#86efac] hover:text-white shrink-0 cursor-pointer"
                        >
                          <Download className="w-3 h-3" />
                          Export
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      </aside>
    </div>
  );
}
