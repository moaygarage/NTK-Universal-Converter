import type {
  AstBranch,
  AudioEncodingSpec,
  CompressorSpec,
  ContainerFormat,
  ConversionJobState,
  CustomUserPreset,
  DagExecutionSpec,
  DagPipelineNode,
  DownloadMode,
  DownloadQuality,
  DownloadSpec,
  HwAccelMode,
  ImageBatchSpec,
  MediaProbeMetadata,
  PresetDefinition,
  PresetId,
  SmartToolSpec,
  SourceSpec,
  SubtitleOpsSpec,
  TrimCropRotateSpec,
  VideoEncodingSpec,
  WatermarkSpec,
} from './types';

export const PRESET_DEFINITIONS: PresetDefinition[] = [
  {
    id: 'best-universal-video',
    name: 'Best Universal Video',
    shortSubtitle: '1080p H.264 / AAC · Plays everywhere',
    technicalSummary: 'MP4 · H.264 High · yuv420p · +faststart · AAC 192k · Two-Pass -14 LUFS',
    targetKinds: ['video'],
    accentColor: '#3b82f6',
  },
  {
    id: 'smart-size-compressor',
    name: 'Smart Size Compressor',
    shortSubtitle: 'Target MB or 50% smaller HEVC',
    technicalSummary: 'MP4 · HEVC / H.265 · Target MB or % Reduction · Optional 2-Pass · Scene DAG',
    targetKinds: ['video'],
    accentColor: '#eab308',
  },
  {
    id: 'fast-social-mobile',
    name: 'Fast Social / Mobile',
    shortSubtitle: '720p lightweight · Messaging & Reels',
    technicalSummary: 'MP4 · H.264 Main · Max 720p30 · 1.8 Mbps VBR · AAC 128k · +faststart',
    targetKinds: ['video'],
    accentColor: '#22c55e',
  },
  {
    id: 'lossless-archival-master',
    name: 'Lossless / Archival Master',
    shortSubtitle: '10-bit MKV master & FLAC audio',
    technicalSummary: 'MKV · H.265 10-bit · CRF 18 · Preserved HDR Color · Lossless FLAC Audio',
    targetKinds: ['video'],
    accentColor: '#f59e0b',
  },
  {
    id: 'audio-extractor-voice',
    name: 'Audio Extractor & Voice Cleaner',
    shortSubtitle: 'Clean MP3 / speech clarity & loudness',
    technicalSummary: 'MP3 320k · Noise Reduction · Vocal Clarity EQ · Two-Pass -16 LUFS',
    targetKinds: ['video', 'audio'],
    accentColor: '#94a3b8',
  },
  {
    id: 'gif-quick-clip',
    name: 'GIF & Quick Clip Maker',
    shortSubtitle: 'Looping high-palette GIF or short clip',
    technicalSummary: 'GIF · 15 fps · 480px Width · Palettegen/Paletteuse · Trim Range Ready',
    targetKinds: ['video'],
    accentColor: '#a855f7',
  },
  {
    id: 'image-batch-convert',
    name: 'Image & Batch Convert',
    shortSubtitle: 'WebP / PNG / JPG / PDF / Subtitles',
    technicalSummary: 'Batch Resize · EXIF Strip · Browser Canvas Image & SRT/VTT/ASS Transform',
    targetKinds: ['image', 'document', 'subtitle'],
    accentColor: '#38bdf8',
  },
  {
    id: 'url-media-downloader',
    name: 'URL Media Downloader + Convert',
    shortSubtitle: 'Download stream + remux or transcode',
    technicalSummary: 'yt-dlp Stream Ingest · Remux-When-Compatible · Subtitles, Chapters & Cover',
    targetKinds: ['video', 'audio'],
    accentColor: '#06b6d4',
  },
];

export interface CompiledPresetParams {
  container: ContainerFormat;
  video: VideoEncodingSpec;
  compressor: CompressorSpec;
  edit: TrimCropRotateSpec;
  watermark: WatermarkSpec;
  audio: AudioEncodingSpec;
  subtitles: SubtitleOpsSpec;
  imageDoc: ImageBatchSpec;
  smartTools: SmartToolSpec;
  dag: Omit<DagExecutionSpec, 'dependsOnJobId'>;
}

export function buildDefaultDownloadSpec(
  overrides?: Partial<DownloadSpec>
): DownloadSpec {
  const mode: DownloadMode = overrides?.mode ?? 'video-audio';
  const quality: DownloadQuality = overrides?.preferredQuality ?? (mode === 'audio-only' ? 'audio-best' : '1080p');
  const formatSelector =
    overrides?.formatSelector ??
    (mode === 'audio-only'
      ? 'bestaudio/best'
      : quality === 'best'
      ? 'bestvideo+bestaudio/best'
      : quality === '2160p'
      ? 'bestvideo[height<=2160]+bestaudio/best'
      : quality === '1080p'
      ? 'bestvideo[height<=1080]+bestaudio/best'
      : quality === '720p'
      ? 'bestvideo[height<=720]+bestaudio/best'
      : 'bestvideo[height<=480]+bestaudio/best');

  return {
    mode,
    preferredQuality: quality,
    formatSelector,
    remuxWhenCompatible: overrides?.remuxWhenCompatible ?? true,
    subtitleLangs: overrides?.subtitleLangs ?? ['en'],
    subtitleAction: overrides?.subtitleAction ?? 'none',
    embedChapters: overrides?.embedChapters ?? true,
    embedThumbnail: overrides?.embedThumbnail ?? true,
    outputTemplate: overrides?.outputTemplate ?? '%(title)s [%(id)s].%(ext)s',
    concurrentFragments: overrides?.concurrentFragments ?? 4,
    rateLimitKbps: overrides?.rateLimitKbps ?? null,
    cookiesFromBrowser: overrides?.cookiesFromBrowser ?? 'none',
  };
}

export function buildDefaultDagNodes(options: {
  isUrlSource: boolean;
  container: ContainerFormat;
  loudnessEnabled: boolean;
  toneMapEnabled: boolean;
  hasEditOps: boolean;
  hasWatermark: boolean;
  burnSubtitles: boolean;
  chunkStrategy: DagExecutionSpec['chunkStrategy'];
}): DagPipelineNode[] {
  const nodes: DagPipelineNode[] = [];

  if (options.isUrlSource) {
    nodes.push({
      id: 'stage-download',
      kind: 'download',
      label: 'Download Stream',
      detail: 'Fetch remote media, metadata, chapters & requested subtitle tracks',
      enabled: true,
      removable: false,
    });
  }

  nodes.push(
    {
      id: 'stage-ingest',
      kind: 'ingest',
      label: 'Ingest & Probe',
      detail: 'Parse streams, color primaries, SAR/DAR & subtitle tracks',
      enabled: true,
      removable: false,
    },
    {
      id: 'stage-validate',
      kind: 'validate',
      label: 'Pre-Flight Validate',
      detail: 'Verify container/codec matrix, trim bounds & HDR/SDR compatibility',
      enabled: true,
      removable: false,
    }
  );

  if (options.loudnessEnabled) {
    nodes.push({
      id: 'stage-loudnorm-p1',
      kind: 'loudness-pass1',
      label: 'EBU R128 Analysis',
      detail: 'Pass 1 integrated loudness & true-peak measurement',
      enabled: true,
      removable: true,
    });
  }

  if (options.hasEditOps) {
    nodes.push({
      id: 'stage-edit-geometry',
      kind: 'filter',
      label: 'Trim / Crop / Rotate',
      detail: 'Apply frame-accurate clip range, aspect crop & orientation transform',
      filterOp: 'edit-geometry',
      enabled: true,
      removable: true,
    });
  }

  if (options.toneMapEnabled) {
    nodes.push({
      id: 'stage-tonemap',
      kind: 'filter',
      label: 'HDR -> SDR Tone-Map',
      detail: 'libplacebo / Rec.709 perceptual highlight roll-off',
      filterOp: 'tonemap',
      enabled: true,
      removable: true,
    });
  }

  if (options.hasWatermark) {
    nodes.push({
      id: 'stage-watermark',
      kind: 'filter',
      label: 'Watermark Overlay',
      detail: 'Composite text or logo watermark with opacity & margin rules',
      filterOp: 'watermark',
      enabled: true,
      removable: true,
    });
  }

  if (options.burnSubtitles) {
    nodes.push({
      id: 'stage-subtitles',
      kind: 'filter',
      label: 'Subtitle Burn-In',
      detail: 'Rasterize captions into video plane via libass',
      filterOp: 'subtitles',
      enabled: true,
      removable: true,
    });
  }

  nodes.push({
    id: 'stage-encode',
    kind: 'encode',
    label: options.chunkStrategy !== 'none' ? 'Chunked Parallel Encode' : 'Transcode Engine',
    detail:
      options.chunkStrategy !== 'none'
        ? `Split by ${options.chunkStrategy} across worker pool`
        : `Compile streams for .${options.container} output`,
    enabled: true,
    removable: false,
  });

  nodes.push({
    id: 'stage-mux',
    kind: 'mux',
    label: 'Mux & Package',
    detail: 'Interleave streams, relocate moov atom, embed metadata & checksums',
    enabled: true,
    removable: false,
  });

  return nodes;
}

export function stripExtension(filename: string): string {
  const idx = filename.lastIndexOf('.');
  return idx > 0 ? filename.slice(0, idx) : filename;
}

export function buildOutputFilename(
  filename: string,
  presetId: PresetId,
  container: ContainerFormat,
  pattern: '{name}_{preset}.{ext}' | '{name}_converted.{ext}' | '{name}.{ext}' = '{name}_{preset}.{ext}'
): string {
  const base = stripExtension(filename);
  const shortPreset = presetId.replace(/-/g, '_');
  if (pattern === '{name}.{ext}') return `${base}.${container}`;
  if (pattern === '{name}_converted.{ext}') return `${base}_converted.${container}`;
  return `${base}_${shortPreset}.${container}`;
}

export function defaultCompressorSpec(): CompressorSpec {
  return {
    enabled: false,
    mode: 'percent-reduction',
    targetSizeMb: null,
    reductionPercent: 50,
    twoPass: false,
    vfr: false,
  };
}

export function defaultEditSpec(): TrimCropRotateSpec {
  return {
    trimEnabled: false,
    startSec: 0,
    endSec: null,
    cropAspect: 'none',
    cropBox: null,
    rotation: 0,
    flipHorizontal: false,
    flipVertical: false,
    playbackSpeed: 1,
    metadata: {
      title: '',
      artist: '',
      album: '',
      stripAll: false,
    },
    losslessCutJoin: {
      enabled: false,
      segments: [],
      mergeInputPaths: [],
    },
    gifFps: 15,
    gifWidth: 480,
    gifLoop: true,
  };
}

export function defaultWatermarkSpec(): WatermarkSpec {
  return {
    enabled: false,
    kind: 'text',
    text: 'NTK Media',
    imagePath: '',
    position: 'bottom-right',
    opacity: 0.75,
    scalePct: 18,
    marginPx: 24,
  };
}

export function defaultImageBatchSpec(): ImageBatchSpec {
  return {
    quality: 88,
    stripMetadata: true,
    resizeWidth: null,
    resizeHeight: null,
    maintainAspect: true,
    pdfPageSize: 'a4',
    markdownTheme: 'technical',
  };
}

export function defaultSmartToolSpec(): SmartToolSpec {
  return {
    watermarkCleanup: false,
    backgroundRemoval: false,
    restorationColorize: false,
    sceneDetection: false,
    aiUpscale: 'none',
    autoTranscribe: {
      enabled: false,
      language: 'en',
      outputFormat: 'srt',
    },
    ttsVoice: {
      enabled: false,
      voice: 'neutral-studio',
      language: 'en',
    },
    captureProfile: {
      enabled: false,
      source: 'none',
      fps: 30,
      includeSystemAudio: true,
      includeMic: false,
    },
  };
}

/**
 * Forward Compilation: compiles a Novice Preset + MediaProbeMetadata into full
 * underlying technical parameters cleanly without mutating probe metadata.
 */
export function compilePresetParams(
  presetId: PresetId,
  probe: MediaProbeMetadata,
  defaultHwAccel: HwAccelMode = 'auto',
  isUrlSource = false
): CompiledPresetParams {
  const isHdrSource = probe.isHdr;
  const hwVideoH264 = defaultHwAccel === 'nvenc' ? 'h264_nvenc' : 'libx264';
  const hwVideoHevc = defaultHwAccel === 'nvenc' ? 'hevc_nvenc' : 'libx265';

  const baseSubtitles: SubtitleOpsSpec = {
    mode: probe.subtitleTracks.length > 0 ? 'soft-mux' : 'none',
    outputFormat: 'srt',
    sourceFile: probe.subtitleTracks.length > 0 ? 'captions.srt' : '',
    trackIndex: 0,
    language: probe.subtitleTracks[0]?.language ?? 'eng',
    externalTracks: [],
  };

  const baseImageDoc = defaultImageBatchSpec();
  const baseCompressor = defaultCompressorSpec();
  const baseEdit = defaultEditSpec();
  const baseWatermark = defaultWatermarkSpec();
  const baseSmartTools = defaultSmartToolSpec();
  const baseEnhance = {
    noiseReduction: false,
    noiseFloorDb: -25,
    vocalClarity: false,
    vocalIsolation: false,
    deEsser: false,
    coverImagePath: '',
  };

  switch (presetId) {
    case 'best-universal-video': {
      const container: ContainerFormat = 'mp4';
      const toneMapEnabled = isHdrSource;
      return {
        container,
        video: {
          codec: hwVideoH264,
          profile: 'high',
          hwAccel: defaultHwAccel,
          rateControl: hwVideoH264 === 'h264_nvenc' ? 'cq' : 'crf',
          qualityValue: 19,
          bitrateKbps: 10000,
          encoderPreset: hwVideoH264 === 'h264_nvenc' ? 'p7' : 'slow',
          maxWidth: 1920,
          maxHeight: 1080,
          pixelFormat: 'yuv420p',
          fps: null,
          faststart: true,
          toneMap: {
            enabled: toneMapEnabled,
            algorithm: 'libplacebo',
            targetColorSpace: 'bt709',
          },
          customFilterChain: '',
        },
        compressor: baseCompressor,
        edit: baseEdit,
        watermark: baseWatermark,
        audio: {
          codec: 'aac',
          channels: 2,
          sampleRate: 48000,
          bitrateKbps: 192,
          loudness: {
            enabled: true,
            twoPass: true,
            targetI: -14,
            targetTP: -1.0,
            lra: 11,
          },
          enhance: baseEnhance,
        },
        subtitles: baseSubtitles,
        imageDoc: baseImageDoc,
        smartTools: baseSmartTools,
        dag: {
          chunkStrategy: 'none',
          chunkDurationSec: 30,
          maxParallelWorkers: 2,
          nodes: buildDefaultDagNodes({
            isUrlSource,
            container,
            loudnessEnabled: true,
            toneMapEnabled,
            hasEditOps: false,
            hasWatermark: false,
            burnSubtitles: false,
            chunkStrategy: 'none',
          }),
        },
      };
    }

    case 'smart-size-compressor': {
      const container: ContainerFormat = 'mp4';
      const toneMapEnabled = isHdrSource;
      const suggestedTargetMb = Math.max(
        5,
        Math.round((probe.fileSizeBytes / (1024 * 1024)) * 0.45)
      );
      return {
        container,
        video: {
          codec: hwVideoHevc,
          profile: 'main',
          hwAccel: defaultHwAccel,
          rateControl: hwVideoHevc === 'hevc_nvenc' ? 'cq' : 'crf',
          qualityValue: 28,
          bitrateKbps: 3200,
          encoderPreset: hwVideoHevc === 'hevc_nvenc' ? 'p6' : 'medium',
          maxWidth: probe.width && probe.width > 1920 ? 1920 : null,
          maxHeight: probe.height && probe.height > 1080 ? 1080 : null,
          pixelFormat: 'yuv420p',
          fps: null,
          faststart: true,
          toneMap: {
            enabled: toneMapEnabled,
            algorithm: 'libplacebo',
            targetColorSpace: 'bt709',
          },
          customFilterChain: '',
        },
        compressor: {
          enabled: true,
          mode: 'percent-reduction',
          targetSizeMb: suggestedTargetMb,
          reductionPercent: 55,
          twoPass: true,
          vfr: false,
        },
        edit: baseEdit,
        watermark: baseWatermark,
        audio: {
          codec: 'aac',
          channels: 2,
          sampleRate: 48000,
          bitrateKbps: 128,
          loudness: {
            enabled: false,
            twoPass: false,
            targetI: -16,
            targetTP: -1.5,
            lra: 11,
          },
          enhance: baseEnhance,
        },
        subtitles: baseSubtitles,
        imageDoc: baseImageDoc,
        smartTools: baseSmartTools,
        dag: {
          chunkStrategy: 'scene-detect',
          chunkDurationSec: 20,
          maxParallelWorkers: 4,
          nodes: buildDefaultDagNodes({
            isUrlSource,
            container,
            loudnessEnabled: false,
            toneMapEnabled,
            hasEditOps: false,
            hasWatermark: false,
            burnSubtitles: false,
            chunkStrategy: 'scene-detect',
          }),
        },
      };
    }

    case 'fast-social-mobile': {
      const container: ContainerFormat = 'mp4';
      const toneMapEnabled = isHdrSource;
      return {
        container,
        video: {
          codec: 'libx264',
          profile: 'main',
          hwAccel: defaultHwAccel,
          rateControl: 'vbr',
          qualityValue: 24,
          bitrateKbps: 1800,
          encoderPreset: 'medium',
          maxWidth: 1280,
          maxHeight: 720,
          pixelFormat: 'yuv420p',
          fps: probe.fps && probe.fps > 30 ? 30 : null,
          faststart: true,
          toneMap: {
            enabled: toneMapEnabled,
            algorithm: 'zimg',
            targetColorSpace: 'bt709',
          },
          customFilterChain: '',
        },
        compressor: baseCompressor,
        edit: baseEdit,
        watermark: baseWatermark,
        audio: {
          codec: 'aac',
          channels: 2,
          sampleRate: 44100,
          bitrateKbps: 128,
          loudness: {
            enabled: false,
            twoPass: false,
            targetI: -16,
            targetTP: -1.5,
            lra: 11,
          },
          enhance: baseEnhance,
        },
        subtitles: { ...baseSubtitles, mode: 'none' },
        imageDoc: baseImageDoc,
        smartTools: baseSmartTools,
        dag: {
          chunkStrategy: 'none',
          chunkDurationSec: 30,
          maxParallelWorkers: 2,
          nodes: buildDefaultDagNodes({
            isUrlSource,
            container,
            loudnessEnabled: false,
            toneMapEnabled,
            hasEditOps: false,
            hasWatermark: false,
            burnSubtitles: false,
            chunkStrategy: 'none',
          }),
        },
      };
    }

    case 'lossless-archival-master': {
      const container: ContainerFormat = 'mkv';
      return {
        container,
        video: {
          codec: 'libx265',
          profile: isHdrSource ? 'main10' : 'main',
          hwAccel: 'cpu-fallback',
          rateControl: 'crf',
          qualityValue: 18,
          bitrateKbps: 28000,
          encoderPreset: 'slow',
          maxWidth: null,
          maxHeight: null,
          pixelFormat: isHdrSource ? 'p010le' : 'yuv422p',
          fps: null,
          faststart: false,
          toneMap: {
            enabled: false,
            algorithm: 'libplacebo',
            targetColorSpace: isHdrSource ? 'bt2020' : 'bt709',
          },
          customFilterChain: '',
        },
        compressor: baseCompressor,
        edit: baseEdit,
        watermark: baseWatermark,
        audio: {
          codec: 'flac',
          channels: null,
          sampleRate: probe.audioSampleRate ?? 48000,
          bitrateKbps: 1411,
          loudness: {
            enabled: false,
            twoPass: false,
            targetI: -23,
            targetTP: -1.0,
            lra: 7,
          },
          enhance: baseEnhance,
        },
        subtitles: baseSubtitles,
        imageDoc: { ...baseImageDoc, quality: 98, stripMetadata: false },
        smartTools: baseSmartTools,
        dag: {
          chunkStrategy: 'none',
          chunkDurationSec: 60,
          maxParallelWorkers: 2,
          nodes: buildDefaultDagNodes({
            isUrlSource,
            container,
            loudnessEnabled: false,
            toneMapEnabled: false,
            hasEditOps: false,
            hasWatermark: false,
            burnSubtitles: false,
            chunkStrategy: 'none',
          }),
        },
      };
    }

    case 'audio-extractor-voice': {
      const container: ContainerFormat = 'mp3';
      return {
        container,
        video: {
          codec: 'none',
          profile: 'none',
          hwAccel: 'cpu-fallback',
          rateControl: 'cbr',
          qualityValue: 0,
          bitrateKbps: 0,
          encoderPreset: 'medium',
          maxWidth: null,
          maxHeight: null,
          pixelFormat: 'yuv420p',
          fps: null,
          faststart: false,
          toneMap: {
            enabled: false,
            algorithm: 'libplacebo',
            targetColorSpace: 'bt709',
          },
          customFilterChain: '',
        },
        compressor: baseCompressor,
        edit: baseEdit,
        watermark: baseWatermark,
        audio: {
          codec: 'libmp3lame',
          channels: 2,
          sampleRate: 48000,
          bitrateKbps: 320,
          loudness: {
            enabled: true,
            twoPass: true,
            targetI: -16,
            targetTP: -1.5,
            lra: 11,
          },
          enhance: {
            noiseReduction: true,
            noiseFloorDb: -25,
            vocalClarity: true,
            vocalIsolation: false,
            deEsser: false,
            coverImagePath: '',
          },
        },
        subtitles: { ...baseSubtitles, mode: 'none' },
        imageDoc: baseImageDoc,
        smartTools: baseSmartTools,
        dag: {
          chunkStrategy: 'none',
          chunkDurationSec: 30,
          maxParallelWorkers: 2,
          nodes: buildDefaultDagNodes({
            isUrlSource,
            container,
            loudnessEnabled: true,
            toneMapEnabled: false,
            hasEditOps: false,
            hasWatermark: false,
            burnSubtitles: false,
            chunkStrategy: 'none',
          }),
        },
      };
    }

    case 'gif-quick-clip': {
      const container: ContainerFormat = 'gif';
      const defaultEnd = probe.durationSec > 0 ? Math.min(probe.durationSec, 8) : 6;
      return {
        container,
        video: {
          codec: 'gif',
          profile: 'palette',
          hwAccel: 'cpu-fallback',
          rateControl: 'crf',
          qualityValue: 20,
          bitrateKbps: 0,
          encoderPreset: 'medium',
          maxWidth: 480,
          maxHeight: 480,
          pixelFormat: 'rgb24',
          fps: 15,
          faststart: false,
          toneMap: {
            enabled: isHdrSource,
            algorithm: 'zimg',
            targetColorSpace: 'bt709',
          },
          customFilterChain: '',
        },
        compressor: baseCompressor,
        edit: {
          ...baseEdit,
          trimEnabled: true,
          startSec: 0,
          endSec: defaultEnd,
          gifFps: 15,
          gifWidth: 480,
          gifLoop: true,
        },
        watermark: baseWatermark,
        audio: {
          codec: 'none',
          channels: null,
          sampleRate: null,
          bitrateKbps: 0,
          loudness: {
            enabled: false,
            twoPass: false,
            targetI: -16,
            targetTP: -1.5,
            lra: 11,
          },
          enhance: baseEnhance,
        },
        subtitles: { ...baseSubtitles, mode: 'none' },
        imageDoc: baseImageDoc,
        smartTools: baseSmartTools,
        dag: {
          chunkStrategy: 'none',
          chunkDurationSec: 15,
          maxParallelWorkers: 2,
          nodes: buildDefaultDagNodes({
            isUrlSource,
            container,
            loudnessEnabled: false,
            toneMapEnabled: isHdrSource,
            hasEditOps: true,
            hasWatermark: false,
            burnSubtitles: false,
            chunkStrategy: 'none',
          }),
        },
      };
    }

    case 'image-batch-convert': {
      const targetContainer: ContainerFormat =
        probe.mediaKind === 'document'
          ? probe.container === 'md'
            ? 'pdf'
            : 'md'
          : probe.mediaKind === 'subtitle'
          ? probe.container === 'vtt'
            ? 'srt'
            : 'vtt'
          : probe.container === 'png'
          ? 'webp'
          : 'png';

      return {
        container: targetContainer,
        video: {
          codec: 'none',
          profile: 'none',
          hwAccel: 'cpu-fallback',
          rateControl: 'crf',
          qualityValue: 20,
          bitrateKbps: 0,
          encoderPreset: 'medium',
          maxWidth: null,
          maxHeight: null,
          pixelFormat: 'rgb24',
          fps: null,
          faststart: false,
          toneMap: {
            enabled: false,
            algorithm: 'zimg',
            targetColorSpace: 'bt709',
          },
          customFilterChain: '',
        },
        compressor: baseCompressor,
        edit: baseEdit,
        watermark: baseWatermark,
        audio: {
          codec: 'none',
          channels: null,
          sampleRate: null,
          bitrateKbps: 0,
          loudness: {
            enabled: false,
            twoPass: false,
            targetI: -16,
            targetTP: -1.5,
            lra: 11,
          },
          enhance: baseEnhance,
        },
        subtitles: {
          ...baseSubtitles,
          mode:
            probe.mediaKind === 'subtitle'
              ? targetContainer === 'vtt'
                ? 'sidecar-vtt'
                : 'sidecar-srt'
              : 'none',
          outputFormat: targetContainer === 'vtt' ? 'vtt' : 'srt',
        },
        imageDoc: baseImageDoc,
        smartTools: baseSmartTools,
        dag: {
          chunkStrategy: 'none',
          chunkDurationSec: 30,
          maxParallelWorkers: 4,
          nodes: buildDefaultDagNodes({
            isUrlSource,
            container: targetContainer,
            loudnessEnabled: false,
            toneMapEnabled: false,
            hasEditOps: false,
            hasWatermark: false,
            burnSubtitles: false,
            chunkStrategy: 'none',
          }),
        },
      };
    }

    case 'url-media-downloader': {
      const container: ContainerFormat = probe.mediaKind === 'audio' ? 'mp3' : 'mp4';
      const isAudioOnly = probe.mediaKind === 'audio';
      return {
        container,
        video: isAudioOnly
          ? {
              codec: 'none',
              profile: 'none',
              hwAccel: 'cpu-fallback',
              rateControl: 'cbr',
              qualityValue: 0,
              bitrateKbps: 0,
              encoderPreset: 'medium',
              maxWidth: null,
              maxHeight: null,
              pixelFormat: 'yuv420p',
              fps: null,
              faststart: false,
              toneMap: {
                enabled: false,
                algorithm: 'libplacebo',
                targetColorSpace: 'bt709',
              },
              customFilterChain: '',
            }
          : {
              codec: hwVideoH264,
              profile: 'high',
              hwAccel: defaultHwAccel,
              rateControl: hwVideoH264 === 'h264_nvenc' ? 'cq' : 'crf',
              qualityValue: 20,
              bitrateKbps: 8000,
              encoderPreset: hwVideoH264 === 'h264_nvenc' ? 'p6' : 'medium',
              maxWidth: 1920,
              maxHeight: 1080,
              pixelFormat: 'yuv420p',
              fps: null,
              faststart: true,
              toneMap: {
                enabled: isHdrSource,
                algorithm: 'libplacebo',
                targetColorSpace: 'bt709',
              },
              customFilterChain: '',
            },
        compressor: baseCompressor,
        edit: baseEdit,
        watermark: baseWatermark,
        audio: isAudioOnly
          ? {
              codec: 'libmp3lame',
              channels: 2,
              sampleRate: 48000,
              bitrateKbps: 320,
              loudness: {
                enabled: false,
                twoPass: false,
                targetI: -16,
                targetTP: -1.5,
                lra: 11,
              },
              enhance: baseEnhance,
            }
          : {
              codec: 'aac',
              channels: 2,
              sampleRate: 48000,
              bitrateKbps: 192,
              loudness: {
                enabled: false,
                twoPass: false,
                targetI: -14,
                targetTP: -1.0,
                lra: 11,
              },
              enhance: baseEnhance,
            },
        subtitles: baseSubtitles,
        imageDoc: baseImageDoc,
        smartTools: baseSmartTools,
        dag: {
          chunkStrategy: 'none',
          chunkDurationSec: 30,
          maxParallelWorkers: 2,
          nodes: buildDefaultDagNodes({
            isUrlSource: true,
            container,
            loudnessEnabled: false,
            toneMapEnabled: !isAudioOnly && isHdrSource,
            hasEditOps: false,
            hasWatermark: false,
            burnSubtitles: false,
            chunkStrategy: 'none',
          }),
        },
      };
    }
  }
}

function hasActiveEditOps(edit: TrimCropRotateSpec): boolean {
  return (
    edit.trimEnabled ||
    edit.cropAspect !== 'none' ||
    edit.cropBox !== null ||
    edit.rotation !== 0 ||
    edit.flipHorizontal ||
    edit.flipVertical ||
    edit.losslessCutJoin.enabled
  );
}

/**
 * Backward Reconciliation: compares the current job's AST fields against
 * the baseline compiled from its basePresetId to identify customized branches.
 */
export function reconcilePresetBranches(
  job: ConversionJobState,
  defaultHwAccel: HwAccelMode = 'auto'
): { presetStatus: 'preset' | 'custom-pro'; customizedBranches: AstBranch[] } {
  const baseline = compilePresetParams(
    job.basePresetId,
    job.probe,
    defaultHwAccel,
    job.source.kind === 'url-stream'
  );
  const diffs: AstBranch[] = [];

  if (job.container !== baseline.container) diffs.push('container');
  if (job.video.codec !== baseline.video.codec) diffs.push('video.codec');
  if (job.video.hwAccel !== baseline.video.hwAccel) diffs.push('video.hwAccel');
  if (
    job.video.rateControl !== baseline.video.rateControl ||
    job.video.qualityValue !== baseline.video.qualityValue ||
    job.video.bitrateKbps !== baseline.video.bitrateKbps ||
    job.video.encoderPreset !== baseline.video.encoderPreset
  ) {
    diffs.push('video.rateControl');
  }
  if (
    job.video.maxWidth !== baseline.video.maxWidth ||
    job.video.maxHeight !== baseline.video.maxHeight
  ) {
    diffs.push('video.resolution');
  }
  if (job.video.pixelFormat !== baseline.video.pixelFormat) diffs.push('video.pixelFormat');
  if (job.video.fps !== baseline.video.fps) diffs.push('video.fps');
  if (
    job.video.toneMap.enabled !== baseline.video.toneMap.enabled ||
    job.video.toneMap.algorithm !== baseline.video.toneMap.algorithm
  ) {
    diffs.push('video.toneMap');
  }
  if (job.video.customFilterChain.trim() !== baseline.video.customFilterChain.trim()) {
    diffs.push('video.filters');
  }

  if (
    job.compressor.enabled !== baseline.compressor.enabled ||
    job.compressor.mode !== baseline.compressor.mode ||
    job.compressor.targetSizeMb !== baseline.compressor.targetSizeMb ||
    job.compressor.reductionPercent !== baseline.compressor.reductionPercent ||
    job.compressor.twoPass !== baseline.compressor.twoPass ||
    job.compressor.vfr !== baseline.compressor.vfr
  ) {
    diffs.push('compressor');
  }

  if (
    job.edit.trimEnabled !== baseline.edit.trimEnabled ||
    job.edit.startSec !== baseline.edit.startSec ||
    job.edit.endSec !== baseline.edit.endSec ||
    job.edit.cropAspect !== baseline.edit.cropAspect ||
    JSON.stringify(job.edit.cropBox) !== JSON.stringify(baseline.edit.cropBox) ||
    job.edit.rotation !== baseline.edit.rotation ||
    job.edit.flipHorizontal !== baseline.edit.flipHorizontal ||
    job.edit.flipVertical !== baseline.edit.flipVertical ||
    job.edit.playbackSpeed !== baseline.edit.playbackSpeed ||
    job.edit.metadata.stripAll !== baseline.edit.metadata.stripAll ||
    job.edit.metadata.title !== baseline.edit.metadata.title ||
    job.edit.losslessCutJoin.enabled !== baseline.edit.losslessCutJoin.enabled ||
    job.edit.losslessCutJoin.segments.length !== baseline.edit.losslessCutJoin.segments.length ||
    job.edit.losslessCutJoin.mergeInputPaths.length !==
      baseline.edit.losslessCutJoin.mergeInputPaths.length ||
    job.edit.gifFps !== baseline.edit.gifFps ||
    job.edit.gifWidth !== baseline.edit.gifWidth
  ) {
    diffs.push('edit.trimCropRotate');
  }

  if (
    job.watermark.enabled !== baseline.watermark.enabled ||
    job.watermark.kind !== baseline.watermark.kind ||
    job.watermark.text !== baseline.watermark.text ||
    job.watermark.position !== baseline.watermark.position ||
    job.watermark.opacity !== baseline.watermark.opacity
  ) {
    diffs.push('edit.watermark');
  }

  if (job.audio.codec !== baseline.audio.codec) diffs.push('audio.codec');
  if (job.audio.channels !== baseline.audio.channels) diffs.push('audio.channels');
  if (job.audio.bitrateKbps !== baseline.audio.bitrateKbps) diffs.push('audio.bitrate');
  if (
    job.audio.loudness.enabled !== baseline.audio.loudness.enabled ||
    job.audio.loudness.twoPass !== baseline.audio.loudness.twoPass ||
    job.audio.loudness.targetI !== baseline.audio.loudness.targetI ||
    job.audio.loudness.targetTP !== baseline.audio.loudness.targetTP ||
    job.audio.loudness.lra !== baseline.audio.loudness.lra
  ) {
    diffs.push('audio.loudness');
  }
  if (
    job.audio.enhance.noiseReduction !== baseline.audio.enhance.noiseReduction ||
    job.audio.enhance.vocalClarity !== baseline.audio.enhance.vocalClarity ||
    job.audio.enhance.vocalIsolation !== baseline.audio.enhance.vocalIsolation ||
    job.audio.enhance.deEsser !== baseline.audio.enhance.deEsser ||
    job.audio.enhance.coverImagePath.trim() !== baseline.audio.enhance.coverImagePath.trim()
  ) {
    diffs.push('audio.enhance');
  }

  if (
    job.subtitles.mode !== baseline.subtitles.mode ||
    job.subtitles.outputFormat !== baseline.subtitles.outputFormat ||
    job.subtitles.sourceFile !== baseline.subtitles.sourceFile ||
    job.subtitles.externalTracks.length !== baseline.subtitles.externalTracks.length
  ) {
    diffs.push('subtitles');
  }

  if (
    job.imageDoc.quality !== baseline.imageDoc.quality ||
    job.imageDoc.stripMetadata !== baseline.imageDoc.stripMetadata ||
    job.imageDoc.resizeWidth !== baseline.imageDoc.resizeWidth ||
    job.imageDoc.pdfPageSize !== baseline.imageDoc.pdfPageSize
  ) {
    diffs.push('imageDoc');
  }

  if (
    job.smartTools.watermarkCleanup !== baseline.smartTools.watermarkCleanup ||
    job.smartTools.backgroundRemoval !== baseline.smartTools.backgroundRemoval ||
    job.smartTools.restorationColorize !== baseline.smartTools.restorationColorize ||
    job.smartTools.sceneDetection !== baseline.smartTools.sceneDetection ||
    job.smartTools.aiUpscale !== baseline.smartTools.aiUpscale ||
    job.smartTools.autoTranscribe.enabled !== baseline.smartTools.autoTranscribe.enabled ||
    job.smartTools.ttsVoice.enabled !== baseline.smartTools.ttsVoice.enabled ||
    job.smartTools.captureProfile.enabled !== baseline.smartTools.captureProfile.enabled
  ) {
    diffs.push('smartTools');
  }

  if (
    job.dag.chunkStrategy !== baseline.dag.chunkStrategy ||
    job.dag.chunkDurationSec !== baseline.dag.chunkDurationSec ||
    job.dag.maxParallelWorkers !== baseline.dag.maxParallelWorkers
  ) {
    diffs.push('dag');
  }

  return {
    presetStatus: diffs.length > 0 ? 'custom-pro' : 'preset',
    customizedBranches: diffs,
  };
}

/**
 * Applies a Novice Preset (or Reset to Preset), resetting customized branches
 * cleanly while preserving queue id, source media, probe metadata, and destination rules.
 */
export function applyPresetToJob(
  job: ConversionJobState,
  presetId: PresetId,
  defaultHwAccel: HwAccelMode = 'auto',
  namingPattern: '{name}_{preset}.{ext}' | '{name}_converted.{ext}' | '{name}.{ext}' = '{name}_{preset}.{ext}'
): ConversionJobState {
  const compiled = compilePresetParams(
    presetId,
    job.probe,
    defaultHwAccel,
    job.source.kind === 'url-stream'
  );
  return {
    ...job,
    basePresetId: presetId,
    presetStatus: 'preset',
    customizedBranches: [],
    container: compiled.container,
    outputFilename: buildOutputFilename(job.filename, presetId, compiled.container, namingPattern),
    video: compiled.video,
    compressor: compiled.compressor,
    edit: compiled.edit,
    watermark: compiled.watermark,
    audio: compiled.audio,
    subtitles: compiled.subtitles,
    imageDoc: compiled.imageDoc,
    smartTools: compiled.smartTools,
    dag: {
      ...compiled.dag,
      dependsOnJobId: job.dag.dependsOnJobId,
    },
  };
}

/**
 * Applies a granular Pro Mode edit and runs non-destructive backward reconciliation.
 */
export function updateJobWithProEdit(
  job: ConversionJobState,
  updater: (draft: ConversionJobState) => ConversionJobState,
  defaultHwAccel: HwAccelMode = 'auto',
  namingPattern: '{name}_{preset}.{ext}' | '{name}_converted.{ext}' | '{name}.{ext}' = '{name}_{preset}.{ext}'
): ConversionJobState {
  const updated = updater(job);
  const { presetStatus, customizedBranches } = reconcilePresetBranches(updated, defaultHwAccel);
  const nextOutput =
    updated.container !== job.container
      ? buildOutputFilename(updated.filename, updated.basePresetId, updated.container, namingPattern)
      : updated.outputFilename;

  // Keep DAG nodes synchronized with loudness / geometry / toneMap / watermark / subtitle burn-in
  const builtInFilterIds = new Set([
    'stage-tonemap',
    'stage-subtitles',
    'stage-edit-geometry',
    'stage-watermark',
  ]);
  const customFilterNodes = updated.dag.nodes.filter(
    (n) => n.kind === 'filter' && !builtInFilterIds.has(n.id)
  );
  const baseNodes = buildDefaultDagNodes({
    isUrlSource: updated.source.kind === 'url-stream',
    container: updated.container,
    loudnessEnabled: updated.audio.loudness.enabled,
    toneMapEnabled: updated.video.toneMap.enabled,
    hasEditOps: hasActiveEditOps(updated.edit),
    hasWatermark: updated.watermark.enabled,
    burnSubtitles: updated.subtitles.mode === 'burn-in',
    chunkStrategy: updated.dag.chunkStrategy,
  });
  const encodeIdx = baseNodes.findIndex((n) => n.kind === 'encode');
  const mergedNodes = [
    ...baseNodes.slice(0, encodeIdx),
    ...customFilterNodes,
    ...baseNodes.slice(encodeIdx),
  ];

  return {
    ...updated,
    outputFilename: nextOutput,
    presetStatus,
    customizedBranches,
    dag: {
      ...updated.dag,
      nodes: mergedNodes,
    },
  };
}

export function createJobFromProbe(
  id: string,
  filename: string,
  probe: MediaProbeMetadata,
  presetId: PresetId,
  thumbnailTone: ConversionJobState['thumbnailTone'],
  defaultHwAccel: HwAccelMode = 'auto',
  destinationDir = '~/NTK_Exports',
  hasBrowserFile = false,
  sourceOverride?: SourceSpec
): ConversionJobState {
  const source: SourceSpec = sourceOverride ?? {
    kind: 'local-file',
    url: null,
    platformHint: null,
    isPlaylist: false,
    playlistIndex: null,
    playlistTitle: null,
    title: stripExtension(filename),
    uploader: null,
    availableQualities: [],
    availableSubtitleLangs: probe.subtitleTracks.map((t) => t.language),
    download: null,
  };

  const compiled = compilePresetParams(
    presetId,
    probe,
    defaultHwAccel,
    source.kind === 'url-stream'
  );

  return {
    schemaVersion: '2.0.0',
    id,
    filename,
    sourcePath: source.kind === 'url-stream' && source.url ? source.url : `/media/ingest/${filename}`,
    outputFilename: buildOutputFilename(filename, presetId, compiled.container),
    destinationDir,
    thumbnailTone,
    source,
    probe,
    basePresetId: presetId,
    presetStatus: 'preset',
    customizedBranches: [],
    container: compiled.container,
    video: compiled.video,
    compressor: compiled.compressor,
    edit: compiled.edit,
    watermark: compiled.watermark,
    audio: compiled.audio,
    subtitles: compiled.subtitles,
    imageDoc: compiled.imageDoc,
    smartTools: compiled.smartTools,
    dag: {
      ...compiled.dag,
      dependsOnJobId: null,
    },
    status: 'Pending',
    telemetry: {
      progressPct: 0,
      activeStageId: null,
      activeStageLabel:
        source.kind === 'url-stream' ? 'Queued for stream download' : 'Queued for pipeline',
      ewmaSpeedX: 0,
      ewmaFps: 0,
      etaSeconds: null,
      processedBytes: 0,
      downloadSpeedMbps: null,
      startedAt: null,
      completedAt: null,
      errorMessage: null,
      logs: [
        {
          id: `init-${id}`,
          timestamp: '00:00:00',
          level: 'info',
          message:
            source.kind === 'url-stream'
              ? `Queued URL stream (${source.platformHint ?? 'HTTP'}) · Preset compiled: ${presetId}`
              : `Ingested ${filename} (${probe.container.toUpperCase()}) · Preset compiled: ${presetId}`,
        },
      ],
    },
    hasBrowserFile,
    stagedMedia: hasBrowserFile
      ? [
          {
            id: `ref-src-${id}`,
            role: 'source-temp',
            backend: 'memory-file',
            label: `In-memory source (${filename})`,
            byteSize: probe.fileSizeBytes,
            createdAt: Date.now(),
            objectUrl: null,
            storageKey: null,
            nativePath: null,
          },
        ]
      : source.kind === 'url-stream'
      ? [
          {
            id: `ref-stream-${id}`,
            role: 'source-temp',
            backend: 'companion-native',
            label: `Stream staging cache (${filename})`,
            byteSize: probe.fileSizeBytes,
            createdAt: Date.now(),
            objectUrl: null,
            storageKey: null,
            nativePath: `${destinationDir}/.ntk_cache/${filename}`,
          },
        ]
      : [],
  };
}

export interface ParsedUrlEntry {
  url: string;
  platformHint: string;
  isPlaylist: boolean;
  suggestedTitle: string;
  filename: string;
  probe: MediaProbeMetadata;
  availableQualities: DownloadQuality[];
  availableSubtitleLangs: string[];
}

/**
 * Deterministically parses and validates one or more media URLs (single, batch lines,
 * playlists, HLS/DASH, or direct file links) into pre-flight probe + stream descriptors.
 */
export function parseMediaUrls(rawInput: string): {
  entries: ParsedUrlEntry[];
  invalidLines: string[];
} {
  const lines = rawInput
    .split(/[\r\n,]+/)
    .map((l) => l.trim())
    .filter(Boolean);

  const entries: ParsedUrlEntry[] = [];
  const invalidLines: string[] = [];

  lines.forEach((line, idx) => {
    let parsed: URL;
    try {
      parsed = new URL(line);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        invalidLines.push(line);
        return;
      }
    } catch {
      invalidLines.push(line);
      return;
    }

    const host = parsed.hostname.replace(/^www\./, '').toLowerCase();
    const pathLower = parsed.pathname.toLowerCase();
    const isPlaylist =
      parsed.searchParams.has('list') ||
      pathLower.includes('/playlist') ||
      pathLower.includes('/sets/');

    let platformHint = host;
    if (host.includes('youtube.com') || host === 'youtu.be') platformHint = 'YouTube';
    else if (host.includes('vimeo.com')) platformHint = 'Vimeo';
    else if (host.includes('twitch.tv')) platformHint = 'Twitch';
    else if (host.includes('soundcloud.com')) platformHint = 'SoundCloud';
    else if (host.includes('tiktok.com')) platformHint = 'TikTok';
    else if (host.includes('x.com') || host.includes('twitter.com')) platformHint = 'X / Twitter';
    else if (pathLower.endsWith('.m3u8')) platformHint = 'HLS Stream (.m3u8)';
    else if (pathLower.endsWith('.mpd')) platformHint = 'DASH Stream (.mpd)';
    else platformHint = host;

    const audioOnlyHost = host.includes('soundcloud.com') || /\.(mp3|wav|flac|m4a|opus)$/.test(pathLower);
    const directExtMatch = pathLower.match(/\.([a-z0-9]{2,5})$/);
    const ext = directExtMatch ? directExtMatch[1] : audioOnlyHost ? 'm4a' : 'mp4';

    const videoId =
      parsed.searchParams.get('v') ||
      parsed.searchParams.get('list') ||
      parsed.pathname.split('/').filter(Boolean).pop() ||
      `stream_${idx + 1}`;
    const safeSlug = videoId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 36) || `stream_${idx + 1}`;

    const suggestedTitle = isPlaylist
      ? `${platformHint} Playlist (${safeSlug})`
      : `${platformHint} — ${safeSlug}`;
    const filename = `${safeSlug}.${ext}`;

    const probe: MediaProbeMetadata = audioOnlyHost
      ? {
          mediaKind: 'audio',
          container: ext,
          fileSizeBytes: 14_500_000,
          durationSec: 240,
          videoCodec: null,
          audioCodec: ext === 'mp3' ? 'mp3' : 'aac',
          width: null,
          height: null,
          fps: null,
          audioChannels: 2,
          audioSampleRate: 48000,
          colorSpace: 'N/A',
          bitDepth: 16,
          isHdr: false,
          hdrFormat: null,
          subtitleTracks: [],
          bitrateKbps: 320,
        }
      : {
          mediaKind: 'video',
          container: ext === 'm3u8' || ext === 'mpd' ? 'mp4' : ext,
          fileSizeBytes: isPlaylist ? 420_000_000 : 145_000_000,
          durationSec: isPlaylist ? 900 : 310,
          videoCodec: platformHint === 'YouTube' ? 'vp9 / av01' : 'h264',
          audioCodec: platformHint === 'YouTube' ? 'opus' : 'aac',
          width: 1920,
          height: 1080,
          fps: 30,
          audioChannels: 2,
          audioSampleRate: 48000,
          colorSpace: 'BT.709',
          bitDepth: 8,
          isHdr: false,
          hdrFormat: null,
          subtitleTracks: [
            { index: 0, language: 'en', codec: 'vtt', title: 'English' },
          ],
          bitrateKbps: 3800,
        };

    entries.push({
      url: parsed.toString(),
      platformHint,
      isPlaylist,
      suggestedTitle,
      filename,
      probe,
      availableQualities: audioOnlyHost
        ? ['audio-best']
        : ['best', '2160p', '1080p', '720p', '480p', 'audio-best'],
      availableSubtitleLangs: audioOnlyHost ? [] : ['en', 'es', 'fr', 'de', 'ja'],
    });
  });

  return { entries, invalidLines };
}

export function createJobFromUrl(
  id: string,
  parsed: ParsedUrlEntry,
  presetId: PresetId,
  downloadOptions: Partial<DownloadSpec>,
  defaultHwAccel: HwAccelMode = 'auto',
  destinationDir = '~/NTK_Exports'
): ConversionJobState {
  const download = buildDefaultDownloadSpec(downloadOptions);
  const effectiveProbe: MediaProbeMetadata =
    download.mode === 'audio-only'
      ? { ...parsed.probe, mediaKind: 'audio', videoCodec: null }
      : parsed.probe;

  const effectivePreset: PresetId =
    download.mode === 'audio-only' && presetId === 'url-media-downloader'
      ? 'audio-extractor-voice'
      : presetId;

  const source: SourceSpec = {
    kind: 'url-stream',
    url: parsed.url,
    platformHint: parsed.platformHint,
    isPlaylist: parsed.isPlaylist,
    playlistIndex: parsed.isPlaylist ? 1 : null,
    playlistTitle: parsed.isPlaylist ? parsed.suggestedTitle : null,
    title: parsed.suggestedTitle,
    uploader: parsed.platformHint,
    availableQualities: parsed.availableQualities,
    availableSubtitleLangs: parsed.availableSubtitleLangs,
    download,
  };

  const job = createJobFromProbe(
    id,
    parsed.filename,
    effectiveProbe,
    effectivePreset,
    'stream',
    defaultHwAccel,
    destinationDir,
    false,
    source
  );

  // Sync subtitle action from downloader into AST subtitles branch when requested
  if (download.subtitleAction === 'burn-in') {
    return updateJobWithProEdit(
      job,
      (d) => ({
        ...d,
        subtitles: {
          ...d.subtitles,
          mode: 'burn-in',
          sourceFile: `${stripExtension(parsed.filename)}.${download.subtitleLangs[0] ?? 'en'}.vtt`,
          language: download.subtitleLangs[0] ?? 'en',
        },
      }),
      defaultHwAccel
    );
  }
  if (download.subtitleAction === 'sidecar') {
    return updateJobWithProEdit(
      job,
      (d) => ({
        ...d,
        subtitles: {
          ...d.subtitles,
          mode: 'sidecar-srt',
          outputFormat: 'srt',
          language: download.subtitleLangs[0] ?? 'en',
        },
      }),
      defaultHwAccel
    );
  }

  return job;
}

export function recommendPresetForMedia(probe: MediaProbeMetadata): PresetId {
  if (probe.mediaKind === 'audio') return 'audio-extractor-voice';
  if (
    probe.mediaKind === 'image' ||
    probe.mediaKind === 'document' ||
    probe.mediaKind === 'subtitle'
  ) {
    return 'image-batch-convert';
  }
  return 'best-universal-video';
}

/**
 * Creates a reusable CustomUserPreset snapshot from a job's current Pro AST parameters.
 */
export function createCustomPresetFromJob(
  job: ConversionJobState,
  name: string,
  description = ''
): CustomUserPreset {
  const safeName = name.trim() || `Custom ${job.container.toUpperCase()} Preset`;
  return {
    id: `custom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: safeName,
    description:
      description.trim() ||
      `${job.container.toUpperCase()} · ${job.video.codec} · ${job.audio.codec}`,
    createdAt: new Date().toISOString(),
    basePresetId: job.basePresetId,
    container: job.container,
    video: structuredClone(job.video),
    compressor: structuredClone(job.compressor),
    edit: structuredClone(job.edit),
    watermark: structuredClone(job.watermark),
    audio: structuredClone(job.audio),
    subtitles: structuredClone(job.subtitles),
    imageDoc: structuredClone(job.imageDoc),
    smartTools: structuredClone(job.smartTools),
  };
}

/**
 * Applies a persisted CustomUserPreset to a job while preserving its source media & probe.
 */
export function applyCustomPresetToJob(
  job: ConversionJobState,
  custom: CustomUserPreset,
  defaultHwAccel: HwAccelMode = 'auto',
  namingPattern: '{name}_{preset}.{ext}' | '{name}_converted.{ext}' | '{name}.{ext}' = '{name}_{preset}.{ext}'
): ConversionJobState {
  return updateJobWithProEdit(
    job,
    (d) => ({
      ...d,
      basePresetId: custom.basePresetId,
      container: custom.container,
      video: structuredClone(custom.video),
      compressor: structuredClone(custom.compressor),
      edit: structuredClone(custom.edit),
      watermark: structuredClone(custom.watermark),
      audio: structuredClone(custom.audio),
      subtitles: structuredClone(custom.subtitles),
      imageDoc: structuredClone(custom.imageDoc),
      smartTools: structuredClone(custom.smartTools),
    }),
    defaultHwAccel,
    namingPattern
  );
}

export function exportCustomPresetsJson(presets: CustomUserPreset[]): string {
  return JSON.stringify(
    {
      schemaVersion: '2.0.0',
      exportedAt: new Date().toISOString(),
      presets,
    },
    null,
    2
  );
}

export function importCustomPresetsJson(raw: string): CustomUserPreset[] {
  const parsed = JSON.parse(raw) as unknown;
  const list = Array.isArray(parsed)
    ? parsed
    : typeof parsed === 'object' && parsed !== null && Array.isArray((parsed as { presets?: unknown }).presets)
    ? (parsed as { presets: unknown[] }).presets
    : [];

  return list
    .filter((item): item is CustomUserPreset => {
      if (!item || typeof item !== 'object') return false;
      const obj = item as Partial<CustomUserPreset>;
      return (
        typeof obj.name === 'string' &&
        typeof obj.container === 'string' &&
        typeof obj.video === 'object' &&
        typeof obj.audio === 'object'
      );
    })
    .map((item, idx) => ({
      ...item,
      id: item.id || `imported-${Date.now()}-${idx}`,
      createdAt: item.createdAt || new Date().toISOString(),
      basePresetId: item.basePresetId || 'best-universal-video',
      compressor: { ...defaultCompressorSpec(), ...(item.compressor ?? {}) },
      edit: { ...defaultEditSpec(), ...(item.edit ?? {}) },
      watermark: { ...defaultWatermarkSpec(), ...(item.watermark ?? {}) },
      imageDoc: { ...defaultImageBatchSpec(), ...(item.imageDoc ?? {}) },
      smartTools: { ...defaultSmartToolSpec(), ...(item.smartTools ?? {}) },
    }));
}
