import type {
  AstBranch,
  ConversionJobState,
  CustomUserPreset,
  PresetId,
  StagedMediaRef,
  WatchFolderRule,
  WorkbenchSettings,
} from './types';
import {
  defaultCompressorSpec,
  defaultEditSpec,
  defaultImageBatchSpec,
  defaultSmartToolSpec,
  defaultWatermarkSpec,
  stripExtension,
} from './presets';
import { normalizeCleanupPolicy } from './cleanup';

export const STORAGE_KEY = 'ntk_universal_converter_v2';
export const LEGACY_STORAGE_KEY_V1 = 'ntk_universal_converter_v1';

export interface PersistedWorkbenchState {
  schemaVersion: '2.0.0';
  settings: WorkbenchSettings;
  jobs: ConversionJobState[];
  selectedJobId: string | null;
  customPresets: CustomUserPreset[];
  watchFolderRules: WatchFolderRule[];
}

const V1_TO_V2_PRESET_MAP: Record<string, PresetId> = {
  'web-youtube': 'best-universal-video',
  'whatsapp-phone': 'fast-social-mobile',
  'smaller-size': 'smart-size-compressor',
  'high-quality-archive': 'lossless-archival-master',
  'audio-only': 'audio-extractor-voice',
  'image-doc': 'image-batch-convert',
  'best-universal-video': 'best-universal-video',
  'smart-size-compressor': 'smart-size-compressor',
  'fast-social-mobile': 'fast-social-mobile',
  'lossless-archival-master': 'lossless-archival-master',
  'audio-extractor-voice': 'audio-extractor-voice',
  'gif-quick-clip': 'gif-quick-clip',
  'image-batch-convert': 'image-batch-convert',
  'url-media-downloader': 'url-media-downloader',
};

function sanitizePersistedStagedMedia(raw: unknown): StagedMediaRef[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is StagedMediaRef => {
      if (!item || typeof item !== 'object') return false;
      const r = item as Partial<StagedMediaRef>;
      return (
        typeof r.id === 'string' &&
        typeof r.backend === 'string' &&
        typeof r.role === 'string' &&
        typeof r.label === 'string'
      );
    })
    // Transient in-memory File handles and blob URLs do not survive a full browser reload
    .filter((r) => r.backend !== 'memory-file' && r.backend !== 'output-blob')
    .map((r) => ({
      ...r,
      byteSize: typeof r.byteSize === 'number' && Number.isFinite(r.byteSize) ? Math.max(0, r.byteSize) : 0,
      createdAt: typeof r.createdAt === 'number' && Number.isFinite(r.createdAt) ? r.createdAt : Date.now(),
      objectUrl: null,
    }));
}

/**
 * Migrates a schemaVersion "1.0.0" (or partial v2.0.0) job record cleanly to v2.0.0
 * while preserving `basePresetId`, `presetStatus`, `customizedBranches`, and `stagedMedia`.
 */
export function migrateJobToV2(rawJob: unknown): ConversionJobState | null {
  if (!rawJob || typeof rawJob !== 'object') return null;
  const j = rawJob as Record<string, unknown>;
  if (typeof j.id !== 'string' || j.id.startsWith('job-sample-')) return null;
  if (typeof j.filename !== 'string' || !j.probe || !j.video || !j.audio || !j.dag) {
    return null;
  }

  const rawSchema = String(j.schemaVersion ?? '');
  if (rawSchema !== '1.0.0' && rawSchema !== '2.0.0') return null;

  const mappedPreset: PresetId =
    V1_TO_V2_PRESET_MAP[String(j.basePresetId ?? '')] ?? 'best-universal-video';
  const presetStatus = j.presetStatus === 'custom-pro' ? 'custom-pro' : 'preset';
  const customizedBranches = Array.isArray(j.customizedBranches)
    ? (j.customizedBranches.filter((b): b is AstBranch => typeof b === 'string') as AstBranch[])
    : [];

  const audioObj = j.audio as ConversionJobState['audio'] & {
    enhance?: Partial<ConversionJobState['audio']['enhance']>;
  };
  const subtitlesObj = (j.subtitles ?? {}) as Partial<ConversionJobState['subtitles']>;
  const compObj = (j.compressor ?? {}) as Partial<ConversionJobState['compressor']>;
  const editObj = (j.edit ?? {}) as Partial<ConversionJobState['edit']>;
  const wmObj = (j.watermark ?? {}) as Partial<ConversionJobState['watermark']>;
  const imgObj = (j.imageDoc ?? {}) as Partial<ConversionJobState['imageDoc']>;
  const smartObj = (j.smartTools ?? {}) as Partial<ConversionJobState['smartTools']>;
  const telObj = (j.telemetry ?? {}) as Partial<ConversionJobState['telemetry']>;
  const probeObj = j.probe as ConversionJobState['probe'];

  const sourceObj = (j.source as ConversionJobState['source'] | undefined) ?? {
    kind: 'local-file',
    url: null,
    platformHint: null,
    isPlaylist: false,
    playlistIndex: null,
    playlistTitle: null,
    title: stripExtension(j.filename),
    uploader: null,
    availableQualities: [],
    availableSubtitleLangs: Array.isArray(probeObj.subtitleTracks)
      ? probeObj.subtitleTracks.map((t) => t.language)
      : [],
    download: null,
  };

  const defaultEdit = defaultEditSpec();
  const defaultSmart = defaultSmartToolSpec();
  const status = (j.status as ConversionJobState['status']) ?? 'Pending';
  const wasActive = status === 'Processing' || status === 'Analyzing';

  return {
    schemaVersion: '2.0.0',
    id: j.id,
    filename: j.filename,
    sourcePath: typeof j.sourcePath === 'string' ? j.sourcePath : `/media/ingest/${j.filename}`,
    outputFilename:
      typeof j.outputFilename === 'string'
        ? j.outputFilename
        : `${stripExtension(j.filename)}_converted.${String(j.container ?? 'mp4')}`,
    destinationDir: typeof j.destinationDir === 'string' ? j.destinationDir : '~/NTK_Exports',
    thumbnailTone:
      (j.thumbnailTone as ConversionJobState['thumbnailTone']) ?? 'mountain',
    source: sourceObj,
    probe: probeObj,
    basePresetId: mappedPreset,
    presetStatus,
    customizedBranches,
    container: (j.container as ConversionJobState['container']) ?? 'mp4',
    video: j.video as ConversionJobState['video'],
    compressor: {
      ...defaultCompressorSpec(),
      ...compObj,
      vfr: Boolean(compObj.vfr),
    },
    edit: {
      ...defaultEdit,
      ...editObj,
      cropBox: editObj.cropBox ?? null,
      playbackSpeed: typeof editObj.playbackSpeed === 'number' ? editObj.playbackSpeed : 1,
      metadata: {
        ...defaultEdit.metadata,
        ...(editObj.metadata ?? {}),
      },
      losslessCutJoin: {
        ...defaultEdit.losslessCutJoin,
        ...(editObj.losslessCutJoin ?? {}),
        segments: Array.isArray(editObj.losslessCutJoin?.segments)
          ? editObj.losslessCutJoin.segments
          : [],
        mergeInputPaths: Array.isArray(editObj.losslessCutJoin?.mergeInputPaths)
          ? editObj.losslessCutJoin.mergeInputPaths
          : [],
      },
    },
    watermark: {
      ...defaultWatermarkSpec(),
      ...wmObj,
    },
    audio: {
      ...audioObj,
      enhance: {
        noiseReduction: Boolean(audioObj.enhance?.noiseReduction),
        noiseFloorDb: audioObj.enhance?.noiseFloorDb ?? -25,
        vocalClarity: Boolean(audioObj.enhance?.vocalClarity),
        vocalIsolation: Boolean(audioObj.enhance?.vocalIsolation),
        deEsser: Boolean(audioObj.enhance?.deEsser),
        coverImagePath: audioObj.enhance?.coverImagePath ?? '',
      },
    },
    subtitles: {
      mode: subtitlesObj.mode ?? 'none',
      outputFormat: subtitlesObj.outputFormat ?? 'srt',
      sourceFile: subtitlesObj.sourceFile ?? '',
      trackIndex: subtitlesObj.trackIndex ?? 0,
      language: subtitlesObj.language ?? 'eng',
      externalTracks: Array.isArray(subtitlesObj.externalTracks) ? subtitlesObj.externalTracks : [],
    },
    imageDoc: {
      ...defaultImageBatchSpec(),
      ...imgObj,
    },
    smartTools: {
      ...defaultSmart,
      ...smartObj,
      autoTranscribe: {
        ...defaultSmart.autoTranscribe,
        ...(smartObj.autoTranscribe ?? {}),
      },
      ttsVoice: {
        ...defaultSmart.ttsVoice,
        ...(smartObj.ttsVoice ?? {}),
      },
      captureProfile: {
        ...defaultSmart.captureProfile,
        ...(smartObj.captureProfile ?? {}),
      },
    },
    dag: j.dag as ConversionJobState['dag'],
    status: wasActive ? 'Paused' : status,
    telemetry: {
      progressPct: telObj.progressPct ?? 0,
      activeStageId: telObj.activeStageId ?? null,
      activeStageLabel: wasActive
        ? 'Paused (restored from session)'
        : telObj.activeStageLabel ?? 'Queued for pipeline',
      ewmaSpeedX: telObj.ewmaSpeedX ?? 0,
      ewmaFps: telObj.ewmaFps ?? 0,
      etaSeconds: telObj.etaSeconds ?? null,
      processedBytes: telObj.processedBytes ?? 0,
      downloadSpeedMbps: telObj.downloadSpeedMbps ?? null,
      startedAt: telObj.startedAt ?? null,
      completedAt: telObj.completedAt ?? null,
      errorMessage: telObj.errorMessage ?? null,
      logs: Array.isArray(telObj.logs) ? telObj.logs : [],
    },
    hasBrowserFile: false,
    stagedMedia: sanitizePersistedStagedMedia(j.stagedMedia),
  };
}

/**
 * Normalizes and migrates restored jobs (supports both v1.0.0 and v2.0.0).
 */
export function normalizeRestoredJobs(jobs: unknown[]): ConversionJobState[] {
  const migrated: ConversionJobState[] = [];
  for (const item of jobs) {
    const job = migrateJobToV2(item);
    if (job) migrated.push(job);
  }
  return migrated;
}

export function serializeWorkbenchState(state: PersistedWorkbenchState): string {
  const sanitized: PersistedWorkbenchState = {
    schemaVersion: '2.0.0',
    settings: {
      ...state.settings,
      cleanupPolicy: normalizeCleanupPolicy(state.settings.cleanupPolicy),
    },
    jobs: state.jobs.map((j) => ({
      ...j,
      hasBrowserFile: false,
      stagedMedia: sanitizePersistedStagedMedia(j.stagedMedia),
    })),
    selectedJobId: state.selectedJobId,
    customPresets: state.customPresets ?? [],
    watchFolderRules: state.watchFolderRules ?? [],
  };
  return JSON.stringify(sanitized);
}

export function deserializeWorkbenchState(raw: string | null): PersistedWorkbenchState | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const ver = parsed.schemaVersion;
    if ((ver !== '2.0.0' && ver !== '1.0.0') || !Array.isArray(parsed.jobs) || !parsed.settings) {
      return null;
    }
    const jobs = normalizeRestoredJobs(parsed.jobs);
    const selected =
      typeof parsed.selectedJobId === 'string' && jobs.some((j) => j.id === parsed.selectedJobId)
        ? parsed.selectedJobId
        : jobs[0]?.id ?? null;

    const customPresets = Array.isArray(parsed.customPresets)
      ? (parsed.customPresets as CustomUserPreset[])
      : [];
    const watchFolderRules = Array.isArray(parsed.watchFolderRules)
      ? (parsed.watchFolderRules as WatchFolderRule[])
      : [];

    const rawSettings = parsed.settings as Partial<WorkbenchSettings>;
    const normalizedSettings: WorkbenchSettings = {
      defaultHwAccel: rawSettings.defaultHwAccel ?? 'nvenc',
      maxConcurrentJobs:
        typeof rawSettings.maxConcurrentJobs === 'number' ? rawSettings.maxConcurrentJobs : 2,
      outputNamingPattern: rawSettings.outputNamingPattern ?? '{name}_{preset}.{ext}',
      destinationDir: rawSettings.destinationDir ?? '~/NTK_Exports',
      phase2TargetOs: rawSettings.phase2TargetOs ?? 'linux-x86_64',
      autoAnalyzeOnDrop:
        typeof rawSettings.autoAnalyzeOnDrop === 'boolean' ? rawSettings.autoAnalyzeOnDrop : true,
      cleanupPolicy: normalizeCleanupPolicy(rawSettings.cleanupPolicy),
    };

    return {
      schemaVersion: '2.0.0',
      settings: normalizedSettings,
      jobs,
      selectedJobId: selected,
      customPresets,
      watchFolderRules,
    };
  } catch {
    return null;
  }
}

export function loadPersistedWorkbench(): PersistedWorkbenchState | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    const v2Raw = window.localStorage.getItem(STORAGE_KEY);
    if (v2Raw) return deserializeWorkbenchState(v2Raw);
    const v1Raw = window.localStorage.getItem(LEGACY_STORAGE_KEY_V1);
    if (v1Raw) {
      const migrated = deserializeWorkbenchState(v1Raw);
      if (migrated) {
        savePersistedWorkbench(migrated);
      }
      return migrated;
    }
    return null;
  } catch {
    return null;
  }
}

export function savePersistedWorkbench(state: PersistedWorkbenchState): boolean {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return false;
    window.localStorage.setItem(STORAGE_KEY, serializeWorkbenchState(state));
    return true;
  } catch {
    return false;
  }
}
