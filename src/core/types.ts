export type AppMode = 'novice' | 'pro';
export type WorkspaceTab = 'converter' | 'dag';

export type MediaKind = 'video' | 'audio' | 'image' | 'subtitle' | 'document';

export type PresetId =
  | 'web-youtube'
  | 'whatsapp-phone'
  | 'smaller-size'
  | 'high-quality-archive'
  | 'audio-only-mp3'
  | 'image-doc-convert';

export type PresetStatus = 'preset' | 'custom-pro';

export type ExecutionCapability = 'browser-native' | 'simulated-dag-pipeline';

export type ContainerFormat =
  | 'mp4'
  | 'mkv'
  | 'webm'
  | 'mov'
  | 'mp3'
  | 'm4a'
  | 'flac'
  | 'png'
  | 'jpg'
  | 'webp'
  | 'avif'
  | 'gif'
  | 'svg'
  | 'pdf'
  | 'txt'
  | 'md';

export type VideoCodec =
  | 'h264_nvenc'
  | 'libx264'
  | 'hevc_nvenc'
  | 'libx265'
  | 'libsvtav1'
  | 'libvpx-vp9'
  | 'prores_ks'
  | 'copy'
  | 'none';

export type HwAccelMode =
  | 'auto'
  | 'nvenc'
  | 'qsv'
  | 'amf'
  | 'vaapi'
  | 'mediacodec'
  | 'cpu-fallback';

export type RateControlMode = 'crf' | 'cq' | 'vbr' | 'cbr';

export type PixelFormat = 'yuv420p' | 'yuv422p' | 'p010le' | 'rgb24';

export type ToneMapAlgorithm = 'libplacebo' | 'zimg' | 'rec709-hable';

export type AudioCodec =
  | 'aac'
  | 'libmp3lame'
  | 'libopus'
  | 'flac'
  | 'pcm_s16le'
  | 'copy'
  | 'none';

export type SubtitleMode = 'none' | 'sidecar-srt' | 'sidecar-vtt' | 'burn-in';

export type ChunkStrategy = 'none' | 'scene-detect' | 'fixed-duration';

export type JobStatus =
  | 'Pending'
  | 'Analyzing'
  | 'Processing'
  | 'Paused'
  | 'Completed'
  | 'Failed'
  | 'Cancelled';

export type AstBranch =
  | 'container'
  | 'video.codec'
  | 'video.hwAccel'
  | 'video.rateControl'
  | 'video.resolution'
  | 'video.pixelFormat'
  | 'video.fps'
  | 'video.toneMap'
  | 'video.filters'
  | 'audio.codec'
  | 'audio.channels'
  | 'audio.bitrate'
  | 'audio.loudness'
  | 'subtitles'
  | 'dag';

export interface SubtitleTrackInfo {
  index: number;
  language: string;
  codec: string;
  title: string;
}

export interface MediaProbeMetadata {
  mediaKind: MediaKind;
  container: string;
  fileSizeBytes: number;
  durationSec: number;
  videoCodec: string | null;
  audioCodec: string | null;
  width: number | null;
  height: number | null;
  fps: number | null;
  audioChannels: number | null;
  audioSampleRate: number | null;
  colorSpace: string;
  bitDepth: number;
  isHdr: boolean;
  hdrFormat: string | null;
  subtitleTracks: SubtitleTrackInfo[];
  bitrateKbps: number;
}

export interface VideoEncodingSpec {
  codec: VideoCodec;
  profile: string;
  hwAccel: HwAccelMode;
  rateControl: RateControlMode;
  qualityValue: number; // CRF or CQ (0-51)
  bitrateKbps: number; // Used for VBR/CBR
  encoderPreset: string;
  maxWidth: number | null;
  maxHeight: number | null;
  pixelFormat: PixelFormat;
  fps: number | null; // null = same as source
  faststart: boolean;
  toneMap: {
    enabled: boolean;
    algorithm: ToneMapAlgorithm;
    targetColorSpace: 'bt709' | 'bt2020';
  };
  customFilterChain: string;
}

export interface AudioEncodingSpec {
  codec: AudioCodec;
  channels: number | null; // null = same as source
  sampleRate: number | null;
  bitrateKbps: number;
  loudness: {
    enabled: boolean;
    twoPass: boolean;
    targetI: number; // LUFS e.g. -14, -16, -23
    targetTP: number; // dBTP e.g. -1.0, -1.5
    lra: number; // LU e.g. 11
  };
}

export interface SubtitleSpec {
  mode: SubtitleMode;
  sourceFile: string;
  trackIndex: number;
}

export interface ImageDocumentSpec {
  quality: number; // 1-100
  stripMetadata: boolean;
  resizeWidth: number | null;
  markdownTheme: 'clean' | 'technical';
}

export interface DagPipelineNode {
  id: string;
  kind: 'ingest' | 'validate' | 'loudness-pass1' | 'filter' | 'encode' | 'mux' | 'package';
  label: string;
  detail: string;
  filterOp?: string;
  enabled: boolean;
  removable: boolean;
}

export interface DagExecutionSpec {
  chunkStrategy: ChunkStrategy;
  chunkDurationSec: number;
  maxParallelWorkers: number;
  dependsOnJobId: string | null;
  nodes: DagPipelineNode[];
}

export interface JobLogEntry {
  id: string;
  timestamp: string;
  level: 'info' | 'warn' | 'error' | 'success';
  message: string;
}

export interface JobTelemetry {
  progressPct: number; // 0..100
  activeStageId: string | null;
  activeStageLabel: string;
  ewmaSpeedX: number; // Realtime multiplier e.g. 2.4x
  ewmaFps: number;
  etaSeconds: number | null;
  processedBytes: number;
  startedAt: number | null;
  completedAt: number | null;
  errorMessage: string | null;
  logs: JobLogEntry[];
}

/**
 * Canonical Single Source of Truth AST (`schemaVersion: "1.0.0"`)
 * Shared between Phase 1 Web workbench and Phase 2 Rust (`ntk-core`) export.
 */
export interface ConversionJobState {
  schemaVersion: '1.0.0';
  id: string;
  filename: string;
  sourcePath: string;
  outputFilename: string;
  destinationDir: string;
  thumbnailTone: 'mountain' | 'ocean' | 'studio' | 'forest' | 'audio' | 'document';
  probe: MediaProbeMetadata;
  basePresetId: PresetId;
  presetStatus: PresetStatus;
  customizedBranches: AstBranch[];
  container: ContainerFormat;
  video: VideoEncodingSpec;
  audio: AudioEncodingSpec;
  subtitles: SubtitleSpec;
  imageDoc: ImageDocumentSpec;
  dag: DagExecutionSpec;
  status: JobStatus;
  telemetry: JobTelemetry;
  /** True when a real browser File object is loaded in memory for client-side conversion */
  hasBrowserFile?: boolean;
}

export interface ValidationIssue {
  id: string;
  severity: 'error' | 'warning';
  code: string;
  title: string;
  description: string;
  fixLabel: string;
}

export interface PresetDefinition {
  id: PresetId;
  name: string;
  shortSubtitle: string;
  technicalSummary: string;
  targetKinds: MediaKind[];
  accentColor: string;
}

export interface WorkbenchSettings {
  defaultHwAccel: HwAccelMode;
  maxConcurrentJobs: number;
  outputNamingPattern: '{name}_{preset}.{ext}' | '{name}_converted.{ext}' | '{name}.{ext}';
  destinationDir: string;
  phase2TargetOs: 'windows-x86_64' | 'linux-x86_64' | 'android-arm64';
  autoAnalyzeOnDrop: boolean;
}
