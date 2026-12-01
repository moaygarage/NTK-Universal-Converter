export type AppMode = 'novice' | 'pro';
export type WorkspaceTab = 'converter' | 'dag';

export type MediaKind = 'video' | 'audio' | 'image' | 'subtitle' | 'document';

export type PresetId =
  | 'best-universal-video'
  | 'smart-size-compressor'
  | 'fast-social-mobile'
  | 'lossless-archival-master'
  | 'audio-extractor-voice'
  | 'gif-quick-clip'
  | 'image-batch-convert'
  | 'url-media-downloader';

export type PresetStatus = 'preset' | 'custom-pro';

export type ExecutionCapability =
  | 'browser-native'
  | 'url-download-pipeline'
  | 'simulated-dag-pipeline'
  | 'native-ipc-pipeline';

export type ContainerFormat =
  | 'mp4'
  | 'mkv'
  | 'webm'
  | 'mov'
  | 'mp3'
  | 'm4a'
  | 'flac'
  | 'wav'
  | 'opus'
  | 'png'
  | 'jpg'
  | 'webp'
  | 'avif'
  | 'gif'
  | 'svg'
  | 'pdf'
  | 'txt'
  | 'md'
  | 'srt'
  | 'vtt'
  | 'ass';

export type VideoCodec =
  | 'h264_nvenc'
  | 'libx264'
  | 'hevc_nvenc'
  | 'libx265'
  | 'libsvtav1'
  | 'libvpx-vp9'
  | 'prores_ks'
  | 'gif'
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

export type SubtitleMode =
  | 'none'
  | 'soft-mux'
  | 'sidecar-srt'
  | 'sidecar-vtt'
  | 'sidecar-ass'
  | 'burn-in';

export type SubtitleFormat = 'srt' | 'vtt' | 'ass';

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
  | 'source.download'
  | 'video.codec'
  | 'video.hwAccel'
  | 'video.rateControl'
  | 'video.resolution'
  | 'video.pixelFormat'
  | 'video.fps'
  | 'video.toneMap'
  | 'video.filters'
  | 'compressor'
  | 'edit.trimCropRotate'
  | 'edit.watermark'
  | 'audio.codec'
  | 'audio.channels'
  | 'audio.bitrate'
  | 'audio.loudness'
  | 'audio.enhance'
  | 'subtitles'
  | 'imageDoc'
  | 'smartTools'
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

export type SourceKind = 'local-file' | 'url-stream';

export type DownloadMode = 'video-audio' | 'audio-only' | 'subtitles-only';

export type DownloadQuality = 'best' | '2160p' | '1080p' | '720p' | '480p' | 'audio-best';

export interface DownloadSpec {
  mode: DownloadMode;
  preferredQuality: DownloadQuality;
  formatSelector: string;
  remuxWhenCompatible: boolean;
  subtitleLangs: string[];
  subtitleAction: 'none' | 'sidecar' | 'embed' | 'burn-in';
  embedChapters: boolean;
  embedThumbnail: boolean;
  outputTemplate: string;
  concurrentFragments: number;
  rateLimitKbps: number | null;
  cookiesFromBrowser: 'none' | 'chrome' | 'firefox' | 'edge' | 'safari';
}

export interface SourceSpec {
  kind: SourceKind;
  url: string | null;
  platformHint: string | null;
  isPlaylist: boolean;
  playlistIndex: number | null;
  playlistTitle: string | null;
  title: string | null;
  uploader: string | null;
  availableQualities: DownloadQuality[];
  availableSubtitleLangs: string[];
  download: DownloadSpec | null;
}

export interface CompressorSpec {
  enabled: boolean;
  mode: 'target-mb' | 'percent-reduction' | 'quality';
  targetSizeMb: number | null;
  reductionPercent: number; // e.g., 50 = aim for 50% smaller
  twoPass: boolean;
  vfr: boolean;
}

export type CropAspectRatio = 'none' | '16:9' | '9:16' | '1:1' | '4:3' | '4:5';
export type RotationDegrees = 0 | 90 | 180 | 270;

export interface CropBoxSpec {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface LosslessCutSegment {
  id: string;
  startSec: number;
  endSec: number;
  label: string;
}

export interface LosslessCutJoinSpec {
  enabled: boolean;
  segments: LosslessCutSegment[];
  mergeInputPaths: string[];
}

export interface MediaMetadataEdit {
  title: string;
  artist: string;
  album: string;
  stripAll: boolean;
}

export interface TrimCropRotateSpec {
  trimEnabled: boolean;
  startSec: number;
  endSec: number | null;
  cropAspect: CropAspectRatio;
  cropBox: CropBoxSpec | null;
  rotation: RotationDegrees;
  flipHorizontal: boolean;
  flipVertical: boolean;
  playbackSpeed: number; // 0.25 .. 4.0 (1.0 = normal)
  metadata: MediaMetadataEdit;
  losslessCutJoin: LosslessCutJoinSpec;
  gifFps: number;
  gifWidth: number;
  gifLoop: boolean;
}

export type EditSpec = TrimCropRotateSpec;

export type WatermarkPosition =
  | 'top-left'
  | 'top-right'
  | 'bottom-left'
  | 'bottom-right'
  | 'center';

export interface WatermarkSpec {
  enabled: boolean;
  kind: 'text' | 'image';
  text: string;
  imagePath: string;
  position: WatermarkPosition;
  opacity: number; // 0.1 .. 1.0
  scalePct: number; // 5 .. 100
  marginPx: number;
}

export interface AudioEnhanceSpec {
  noiseReduction: boolean;
  noiseFloorDb: number; // e.g. -25
  vocalClarity: boolean;
  vocalIsolation: boolean;
  deEsser: boolean;
  coverImagePath: string; // Optional still cover art for audio-to-video export
}

export type AudioToolSpec = AudioEnhanceSpec;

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
  enhance: AudioEnhanceSpec;
}

export interface ExternalSubtitleTrack {
  id: string;
  path: string;
  language: string;
  label: string;
}

export interface SubtitleOpsSpec {
  mode: SubtitleMode;
  outputFormat: SubtitleFormat;
  sourceFile: string;
  trackIndex: number;
  language: string;
  externalTracks: ExternalSubtitleTrack[];
}

export type SubtitleSpec = SubtitleOpsSpec;
export type SubtitleToolSpec = SubtitleOpsSpec;

export interface ImageBatchSpec {
  quality: number; // 1-100
  stripMetadata: boolean;
  resizeWidth: number | null;
  resizeHeight: number | null;
  maintainAspect: boolean;
  pdfPageSize: 'a4' | 'letter' | 'fit';
  markdownTheme: 'clean' | 'technical';
}

export type ImageDocumentSpec = ImageBatchSpec;
export type ImageToolSpec = ImageBatchSpec;

export interface RecorderProfileSpec {
  enabled: boolean;
  source: 'none' | 'screen' | 'window' | 'webcam';
  fps: number;
  includeSystemAudio: boolean;
  includeMic: boolean;
}

/**
 * Phase 2 AI & Screen/App Capture AST hooks ready for native Rust / Antigravity execution.
 */
export interface SmartToolSpec {
  watermarkCleanup: boolean;
  backgroundRemoval: boolean;
  restorationColorize: boolean;
  sceneDetection: boolean;
  aiUpscale: 'none' | '2x' | '4x';
  autoTranscribe: {
    enabled: boolean;
    language: string;
    outputFormat: SubtitleFormat;
  };
  ttsVoice: {
    enabled: boolean;
    voice: string;
    language: string;
  };
  captureProfile: RecorderProfileSpec;
}

export interface DagPipelineNode {
  id: string;
  kind:
    | 'download'
    | 'ingest'
    | 'validate'
    | 'loudness-pass1'
    | 'filter'
    | 'encode'
    | 'mux'
    | 'package';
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
  downloadSpeedMbps: number | null;
  startedAt: number | null;
  completedAt: number | null;
  errorMessage: string | null;
  logs: JobLogEntry[];
}

export type DeleteMode = 'history-only' | 'history-and-file';

export type StagedMediaBackend =
  | 'memory-file'
  | 'opfs'
  | 'indexeddb'
  | 'output-blob'
  | 'companion-native';

export interface StagedMediaRef {
  id: string;
  role: 'source-temp' | 'intermediate-chunk' | 'output-artifact';
  backend: StagedMediaBackend;
  label: string;
  byteSize: number;
  createdAt: number;
  objectUrl?: string | null;
  storageKey?: string | null;
  nativePath?: string | null;
}

export interface CleanupPolicySpec {
  autoClearCompleted: boolean;
  autoClearDelaySec: number; // 0 = immediate on completion
  autoClearFailed: boolean;
  autoCleanupTempFiles: boolean;
  maxTempAgeHours: number;
  maxStorageMb: number;
  retainOutputs: boolean; // default true
}

/**
 * Canonical Single Source of Truth AST (`schemaVersion: "2.0.0"`)
 * Shared between Phase 1 Web workbench and Phase 2 Rust (`ntk-core`) export.
 */
export interface ConversionJobState {
  schemaVersion: '2.0.0';
  id: string;
  filename: string;
  sourcePath: string;
  outputFilename: string;
  destinationDir: string;
  thumbnailTone: 'mountain' | 'ocean' | 'studio' | 'forest' | 'audio' | 'document' | 'stream';
  source: SourceSpec;
  probe: MediaProbeMetadata;
  basePresetId: PresetId;
  presetStatus: PresetStatus;
  customizedBranches: AstBranch[];
  container: ContainerFormat;
  video: VideoEncodingSpec;
  compressor: CompressorSpec;
  edit: TrimCropRotateSpec;
  watermark: WatermarkSpec;
  audio: AudioEncodingSpec;
  subtitles: SubtitleOpsSpec;
  imageDoc: ImageBatchSpec;
  smartTools: SmartToolSpec;
  dag: DagExecutionSpec;
  status: JobStatus;
  telemetry: JobTelemetry;
  /** True when a real browser File object is loaded in memory for client-side conversion */
  hasBrowserFile?: boolean;
  /** Tracked browser memory/OPFS/IndexedDB/output/companion file references for safe cleanup */
  stagedMedia?: StagedMediaRef[];
}

export interface CustomUserPreset {
  id: string;
  name: string;
  description: string;
  createdAt: string;
  basePresetId: PresetId;
  container: ContainerFormat;
  video: VideoEncodingSpec;
  compressor: CompressorSpec;
  edit: TrimCropRotateSpec;
  watermark: WatermarkSpec;
  audio: AudioEncodingSpec;
  subtitles: SubtitleOpsSpec;
  imageDoc: ImageBatchSpec;
  smartTools: SmartToolSpec;
}

export interface WatchFolderRule {
  id: string;
  name: string;
  watchDir: string;
  outputDir: string;
  fileGlob: string;
  targetPresetId: PresetId;
  customPresetId: string | null;
  deleteSourceOnSuccess: boolean;
  enabled: boolean;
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
  cleanupPolicy: CleanupPolicySpec;
}
