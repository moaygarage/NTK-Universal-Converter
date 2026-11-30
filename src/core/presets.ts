import type {
  AstBranch,
  AudioEncodingSpec,
  ContainerFormat,
  ConversionJobState,
  DagExecutionSpec,
  DagPipelineNode,
  HwAccelMode,
  ImageDocumentSpec,
  MediaProbeMetadata,
  PresetDefinition,
  PresetId,
  SubtitleSpec,
  VideoEncodingSpec,
} from './types';

export const PRESET_DEFINITIONS: PresetDefinition[] = [
  {
    id: 'web-youtube',
    name: 'Web / YouTube',
    shortSubtitle: '1080p H.264 / AAC, Web Optimized',
    technicalSummary: 'MP4 · H.264 High · yuv420p · +faststart · AAC Stereo · -14 LUFS',
    targetKinds: ['video'],
    accentColor: '#3b82f6',
  },
  {
    id: 'whatsapp-phone',
    name: 'WhatsApp / Phone',
    shortSubtitle: '720p H.264 / AAC, Constrained Size',
    technicalSummary: 'MP4 · H.264 Main · yuv420p · Max 720p · 1.8 Mbps VBR · AAC Stereo',
    targetKinds: ['video'],
    accentColor: '#22c55e',
  },
  {
    id: 'smaller-size',
    name: 'Smaller File Size',
    shortSubtitle: 'HEVC / AV1 High Efficiency, CRF 28',
    technicalSummary: 'MP4 · H.265 / AV1 · CRF 28 · Smart Downscale · Est. 55-70% Savings',
    targetKinds: ['video'],
    accentColor: '#eab308',
  },
  {
    id: 'high-quality-archive',
    name: 'High Quality Archive',
    shortSubtitle: 'Archival Master, CRF 18 / 10-bit',
    technicalSummary: 'MKV · H.265 10-bit · CRF 18 · Preserved Color & FLAC/PCM Audio',
    targetKinds: ['video'],
    accentColor: '#f59e0b',
  },
  {
    id: 'audio-only-mp3',
    name: 'Audio Only / MP3',
    shortSubtitle: 'Extract Audio to MP3 320k / AAC',
    technicalSummary: 'MP3 · 320 kbps Stereo · Optional Two-Pass EBU R128 (-16 LUFS)',
    targetKinds: ['video', 'audio'],
    accentColor: '#94a3b8',
  },
  {
    id: 'image-doc-convert',
    name: 'Image / Document Convert',
    shortSubtitle: 'WebP / AVIF / PNG / PDF / Markdown',
    technicalSummary: 'Lossless or Web-Optimized Image & Document Pipeline with Live Preview',
    targetKinds: ['image', 'document', 'subtitle'],
    accentColor: '#38bdf8',
  },
];

export interface CompiledPresetParams {
  container: ContainerFormat;
  video: VideoEncodingSpec;
  audio: AudioEncodingSpec;
  subtitles: SubtitleSpec;
  imageDoc: ImageDocumentSpec;
  dag: Omit<DagExecutionSpec, 'dependsOnJobId'>;
}

export function buildDefaultDagNodes(
  container: ContainerFormat,
  loudnessEnabled: boolean,
  toneMapEnabled: boolean,
  burnSubtitles: boolean,
  chunkStrategy: DagExecutionSpec['chunkStrategy']
): DagPipelineNode[] {
  const nodes: DagPipelineNode[] = [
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
      detail: 'Verify container/codec matrix & HDR/SDR compatibility',
      enabled: true,
      removable: false,
    },
  ];

  if (loudnessEnabled) {
    nodes.push({
      id: 'stage-loudnorm-p1',
      kind: 'loudness-pass1',
      label: 'EBU R128 Analysis',
      detail: 'Two-pass integrated loudness & true-peak measurement',
      enabled: true,
      removable: true,
    });
  }

  if (toneMapEnabled) {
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

  if (burnSubtitles) {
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
    label: chunkStrategy !== 'none' ? 'Chunked Parallel Encode' : 'Transcode Engine',
    detail:
      chunkStrategy !== 'none'
        ? `Split by ${chunkStrategy} across worker pool`
        : `Compile streams for .${container} output`,
    enabled: true,
    removable: false,
  });

  nodes.push({
    id: 'stage-mux',
    kind: 'mux',
    label: 'Mux & Faststart',
    detail: 'Interleave streams, relocate moov atom, write checksums',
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

/**
 * Forward Compilation: compiles a Novice Preset + MediaProbeMetadata into full
 * underlying technical parameters cleanly without mutating probe metadata.
 */
export function compilePresetParams(
  presetId: PresetId,
  probe: MediaProbeMetadata,
  defaultHwAccel: HwAccelMode = 'auto'
): CompiledPresetParams {
  const isHdrSource = probe.isHdr;
  const hwVideoH264 = defaultHwAccel === 'nvenc' ? 'h264_nvenc' : 'libx264';
  const hwVideoHevc = defaultHwAccel === 'nvenc' ? 'hevc_nvenc' : 'libx265';

  const baseSubtitles: SubtitleSpec = {
    mode: probe.subtitleTracks.length > 0 ? 'sidecar-srt' : 'none',
    sourceFile: probe.subtitleTracks.length > 0 ? `${stripExtension('captions')}.srt` : '',
    trackIndex: 0,
  };

  const baseImageDoc: ImageDocumentSpec = {
    quality: 88,
    stripMetadata: true,
    resizeWidth: null,
    markdownTheme: 'technical',
  };

  switch (presetId) {
    case 'web-youtube': {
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
        },
        subtitles: baseSubtitles,
        imageDoc: baseImageDoc,
        dag: {
          chunkStrategy: 'none',
          chunkDurationSec: 30,
          maxParallelWorkers: 2,
          nodes: buildDefaultDagNodes(container, true, toneMapEnabled, false, 'none'),
        },
      };
    }

    case 'whatsapp-phone': {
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
        },
        subtitles: { ...baseSubtitles, mode: 'none' },
        imageDoc: baseImageDoc,
        dag: {
          chunkStrategy: 'none',
          chunkDurationSec: 30,
          maxParallelWorkers: 2,
          nodes: buildDefaultDagNodes(container, false, toneMapEnabled, false, 'none'),
        },
      };
    }

    case 'smaller-size': {
      const container: ContainerFormat = 'mp4';
      const toneMapEnabled = isHdrSource;
      return {
        container,
        video: {
          codec: hwVideoHevc,
          profile: 'main',
          hwAccel: defaultHwAccel,
          rateControl: hwVideoHevc === 'hevc_nvenc' ? 'cq' : 'crf',
          qualityValue: 28,
          bitrateKbps: 3500,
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
        },
        subtitles: baseSubtitles,
        imageDoc: baseImageDoc,
        dag: {
          chunkStrategy: 'scene-detect',
          chunkDurationSec: 20,
          maxParallelWorkers: 4,
          nodes: buildDefaultDagNodes(container, false, toneMapEnabled, false, 'scene-detect'),
        },
      };
    }

    case 'high-quality-archive': {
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
        },
        subtitles: baseSubtitles,
        imageDoc: { ...baseImageDoc, quality: 98, stripMetadata: false },
        dag: {
          chunkStrategy: 'none',
          chunkDurationSec: 60,
          maxParallelWorkers: 2,
          nodes: buildDefaultDagNodes(container, false, false, false, 'none'),
        },
      };
    }

    case 'audio-only-mp3': {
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
        },
        subtitles: { mode: 'none', sourceFile: '', trackIndex: 0 },
        imageDoc: baseImageDoc,
        dag: {
          chunkStrategy: 'none',
          chunkDurationSec: 30,
          maxParallelWorkers: 2,
          nodes: buildDefaultDagNodes(container, true, false, false, 'none'),
        },
      };
    }

    case 'image-doc-convert': {
      const targetContainer: ContainerFormat =
        probe.mediaKind === 'document'
          ? probe.container === 'md'
            ? 'pdf'
            : 'md'
          : probe.mediaKind === 'subtitle'
          ? 'txt'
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
        },
        subtitles: { mode: 'none', sourceFile: '', trackIndex: 0 },
        imageDoc: baseImageDoc,
        dag: {
          chunkStrategy: 'none',
          chunkDurationSec: 30,
          maxParallelWorkers: 4,
          nodes: buildDefaultDagNodes(targetContainer, false, false, false, 'none'),
        },
      };
    }
  }
}

/**
 * Backward Reconciliation: compares the current job's AST fields against
 * the baseline compiled from its presetId to identify customized branches.
 */
export function reconcilePresetBranches(
  job: ConversionJobState,
  defaultHwAccel: HwAccelMode = 'auto'
): { presetStatus: 'preset' | 'custom-pro'; customizedBranches: AstBranch[] } {
  const baseline = compilePresetParams(job.basePresetId, job.probe, defaultHwAccel);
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
  if (job.audio.codec !== baseline.audio.codec) diffs.push('audio.codec');
  if (job.audio.channels !== baseline.audio.channels) diffs.push('audio.channels');
  if (job.audio.bitrateKbps !== baseline.audio.bitrateKbps) diffs.push('audio.bitrate');
  if (
    job.audio.loudness.enabled !== baseline.audio.loudness.enabled ||
    job.audio.loudness.targetI !== baseline.audio.loudness.targetI ||
    job.audio.loudness.targetTP !== baseline.audio.loudness.targetTP ||
    job.audio.loudness.lra !== baseline.audio.loudness.lra
  ) {
    diffs.push('audio.loudness');
  }
  if (
    job.subtitles.mode !== baseline.subtitles.mode ||
    job.subtitles.sourceFile !== baseline.subtitles.sourceFile
  ) {
    diffs.push('subtitles');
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
 * cleanly while preserving queue id, probe metadata, and destination rules.
 */
export function applyPresetToJob(
  job: ConversionJobState,
  presetId: PresetId,
  defaultHwAccel: HwAccelMode = 'auto',
  namingPattern: '{name}_{preset}.{ext}' | '{name}_converted.{ext}' | '{name}.{ext}' = '{name}_{preset}.{ext}'
): ConversionJobState {
  const compiled = compilePresetParams(presetId, job.probe, defaultHwAccel);
  return {
    ...job,
    basePresetId: presetId,
    presetStatus: 'preset',
    customizedBranches: [],
    container: compiled.container,
    outputFilename: buildOutputFilename(job.filename, presetId, compiled.container, namingPattern),
    video: compiled.video,
    audio: compiled.audio,
    subtitles: compiled.subtitles,
    imageDoc: compiled.imageDoc,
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

  // Keep DAG nodes synchronized with loudness / toneMap / subtitle burn-in toggles
  const customFilterNodes = updated.dag.nodes.filter(
    (n) => n.kind === 'filter' && n.id !== 'stage-tonemap' && n.id !== 'stage-subtitles'
  );
  const baseNodes = buildDefaultDagNodes(
    updated.container,
    updated.audio.loudness.enabled,
    updated.video.toneMap.enabled,
    updated.subtitles.mode === 'burn-in',
    updated.dag.chunkStrategy
  );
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
  hasBrowserFile = false
): ConversionJobState {
  const compiled = compilePresetParams(presetId, probe, defaultHwAccel);
  return {
    schemaVersion: '1.0.0',
    id,
    filename,
    sourcePath: `/media/ingest/${filename}`,
    outputFilename: buildOutputFilename(filename, presetId, compiled.container),
    destinationDir,
    thumbnailTone,
    probe,
    basePresetId: presetId,
    presetStatus: 'preset',
    customizedBranches: [],
    container: compiled.container,
    video: compiled.video,
    audio: compiled.audio,
    subtitles: compiled.subtitles,
    imageDoc: compiled.imageDoc,
    dag: {
      ...compiled.dag,
      dependsOnJobId: null,
    },
    status: 'Pending',
    telemetry: {
      progressPct: 0,
      activeStageId: null,
      activeStageLabel: 'Queued for pipeline',
      ewmaSpeedX: 0,
      ewmaFps: 0,
      etaSeconds: null,
      processedBytes: 0,
      startedAt: null,
      completedAt: null,
      errorMessage: null,
      logs: [
        {
          id: `init-${id}`,
          timestamp: '00:00:00',
          level: 'info',
          message: `Ingested ${filename} (${probe.container.toUpperCase()}) · Preset compiled: ${presetId}`,
        },
      ],
    },
    hasBrowserFile,
  };
}

export function recommendPresetForMedia(probe: MediaProbeMetadata): PresetId {
  if (probe.mediaKind === 'audio') return 'audio-only-mp3';
  if (probe.mediaKind === 'image' || probe.mediaKind === 'document' || probe.mediaKind === 'subtitle') {
    return 'image-doc-convert';
  }
  return 'web-youtube';
}

