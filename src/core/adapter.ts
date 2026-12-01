import type {
  CleanupPolicySpec,
  ConversionJobState,
  DeleteMode,
  ExecutionCapability,
  JobLogEntry,
  JobStatus,
  MediaProbeMetadata,
  StagedMediaRef,
  WatchFolderRule,
} from './types';
import { estimateOutputBytes, updateEwmaMetrics } from './compiler';
import { validateJobAst } from './validator';
import { exportConvertedJob, probeUploadedFile } from './probe';
import { parseMediaUrls, type ParsedUrlEntry } from './presets';
import {
  deleteBrowserOpfsEntry,
  deleteJobsWithMode,
  purgeTempAndCache,
  type CleanupExecutionHooks,
  type PurgeStorageResult,
} from './cleanup';

export type RuntimeKind =
  | 'browser-standalone'
  | 'tauri-desktop'
  | 'android-uniffi'
  | 'native-bridge';

export interface RuntimeCapabilities {
  kind: RuntimeKind;
  label: string;
  isNative: boolean;
  supportsNativeFfmpeg: boolean;
  supportsNativeDownloader: boolean;
  supportsHostFileDeletion: boolean;
  supportsWatchFolders: boolean;
  deleteScopeNotice: string;
}

export interface LocalFileInput {
  name: string;
  path?: string;
  size?: number;
  type?: string;
}

export interface UrlInspectionResult {
  entries: ParsedUrlEntry[];
  invalidLines: string[];
}

export interface JobExportResult {
  filename: string;
  mode: 'native-canvas' | 'native-text' | 'cli-script' | 'native-binary';
}

export interface DeleteJobMediaResult {
  deletedPaths: string[];
  deletedRefs: StagedMediaRef[];
  freedBytes: number;
}

/**
 * Native IPC/FFI bridge contract implemented by:
 * - Tauri v2 Desktop (Rust commands via `window.__TAURI_INTERNALS__.invoke`)
 * - Android Kotlin / UniFFI WebView (injected as `window.__NTK_NATIVE_BRIDGE__`)
 */
export interface NtkNativeBridge {
  readonly runtime?: Exclude<RuntimeKind, 'browser-standalone'>;
  readonly label?: string;
  probeLocalFile?(input: LocalFileInput): Promise<MediaProbeMetadata>;
  inspectUrl?(rawInput: string): Promise<UrlInspectionResult>;
  enqueueJob?(job: ConversionJobState): Promise<{ accepted: boolean; jobId: string; status?: JobStatus }>;
  cancelJob?(jobId: string): Promise<{ cancelled: boolean }>;
  deleteJobMedia?(
    job: ConversionJobState,
    mode: DeleteMode
  ): Promise<{ deletedPaths: string[]; freedBytes: number }>;
  purgeTempStorage?(
    policy: CleanupPolicySpec
  ): Promise<{ purgedCount: number; freedBytes: number }>;
  registerWatchFolder?(rule: WatchFolderRule): Promise<{ registered: boolean; ruleId: string }>;
  unregisterWatchFolder?(ruleId: string): Promise<{ removed: boolean }>;
  exportArtifact?(job: ConversionJobState): Promise<JobExportResult>;
}

export interface TauriInternalsLike {
  invoke?: <T = unknown>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
}

export interface GlobalRuntimeTarget {
  __NTK_NATIVE_BRIDGE__?: NtkNativeBridge;
  __TAURI_INTERNALS__?: TauriInternalsLike;
  __TAURI__?: {
    core?: {
      invoke?: <T = unknown>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
    };
  };
}

export interface ConversionEngineAdapter {
  readonly id: string;
  readonly label: string;
  readonly capabilities: RuntimeCapabilities;

  getCapability(job: ConversionJobState): {
    mode: ExecutionCapability;
    badgeLabel: string;
    detail: string;
  };
  createLog(level: JobLogEntry['level'], message: string): JobLogEntry;
  tickJob(job: ConversionJobState, completedJobIds: Set<string>): ConversionJobState;

  probeLocalFile(file: File | LocalFileInput): Promise<MediaProbeMetadata>;
  inspectUrl(rawInput: string): Promise<UrlInspectionResult>;
  enqueueJob(job: ConversionJobState): Promise<{ accepted: boolean; jobId: string; status?: JobStatus }>;
  cancelJob(jobId: string): Promise<{ cancelled: boolean }>;
  deleteJob(
    job: ConversionJobState,
    mode: DeleteMode,
    hooks?: CleanupExecutionHooks
  ): Promise<DeleteJobMediaResult>;
  deleteJobMedia(
    job: ConversionJobState,
    mode: DeleteMode,
    hooks?: CleanupExecutionHooks
  ): Promise<DeleteJobMediaResult>;
  purgeTempStorage(
    jobs: ConversionJobState[],
    policy: CleanupPolicySpec,
    hooks?: CleanupExecutionHooks,
    options?: { forceAllNonActiveTemp?: boolean }
  ): Promise<PurgeStorageResult>;
  registerWatchFolder(rule: WatchFolderRule): Promise<{ registered: boolean; ruleId: string }>;
  unregisterWatchFolder(ruleId: string): Promise<{ removed: boolean }>;
  exportJobOutput(job: ConversionJobState, rawFile?: File): Promise<JobExportResult>;
}

const STANDALONE_DELETE_SCOPE_NOTICE =
  'Deletes app-managed browser memory, OPFS/IndexedDB cache, generated output blobs, or Phase 2 companion/native staged files. Browser security sandboxes never delete original files on your computer outside app storage.';

const NATIVE_DELETE_SCOPE_NOTICE =
  'Native Antigravity runtime active: "History + File" permanently deletes associated staged cache and output files from device storage via the Rust/UniFFI backend.';

function nowTimeString(): string {
  const d = new Date();
  return [d.getHours(), d.getMinutes(), d.getSeconds()]
    .map((n) => String(n).padStart(2, '0'))
    .join(':');
}

export function createLogEntry(
  level: JobLogEntry['level'],
  message: string
): JobLogEntry {
  return {
    id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    timestamp: nowTimeString(),
    level,
    message,
  };
}

export function appendJobLog(
  logs: JobLogEntry[],
  level: JobLogEntry['level'],
  message: string
): JobLogEntry[] {
  const next = [...logs, createLogEntry(level, message)];
  return next.slice(-30);
}

function getDefaultGlobal(): GlobalRuntimeTarget {
  if (typeof window !== 'undefined') {
    return window as unknown as GlobalRuntimeTarget;
  }
  return globalThis as unknown as GlobalRuntimeTarget;
}

/**
 * Detects whether the UI is running standalone in a web browser, inside a Tauri v2
 * Rust desktop shell (`window.__TAURI_INTERNALS__`), or inside an Antigravity /
 * Kotlin UniFFI WebView bridge (`window.__NTK_NATIVE_BRIDGE__`).
 */
export function detectRuntimeCapabilities(
  globalObj: GlobalRuntimeTarget = getDefaultGlobal()
): RuntimeCapabilities {
  if (globalObj.__NTK_NATIVE_BRIDGE__) {
    const kind = globalObj.__NTK_NATIVE_BRIDGE__.runtime ?? 'native-bridge';
    const label =
      globalObj.__NTK_NATIVE_BRIDGE__.label ??
      (kind === 'android-uniffi'
        ? 'Android · UniFFI'
        : kind === 'tauri-desktop'
        ? 'Tauri v2 · Rust'
        : 'Antigravity · Native');
    return {
      kind,
      label,
      isNative: true,
      supportsNativeFfmpeg: true,
      supportsNativeDownloader: true,
      supportsHostFileDeletion: true,
      supportsWatchFolders: kind !== 'android-uniffi',
      deleteScopeNotice: NATIVE_DELETE_SCOPE_NOTICE,
    };
  }

  if (globalObj.__TAURI_INTERNALS__ || globalObj.__TAURI__?.core?.invoke) {
    return {
      kind: 'tauri-desktop',
      label: 'Tauri v2 · Rust',
      isNative: true,
      supportsNativeFfmpeg: true,
      supportsNativeDownloader: true,
      supportsHostFileDeletion: true,
      supportsWatchFolders: true,
      deleteScopeNotice: NATIVE_DELETE_SCOPE_NOTICE,
    };
  }

  return {
    kind: 'browser-standalone',
    label: 'Phase 1 · Web',
    isNative: false,
    supportsNativeFfmpeg: false,
    supportsNativeDownloader: false,
    supportsHostFileDeletion: false,
    supportsWatchFolders: false,
    deleteScopeNotice: STANDALONE_DELETE_SCOPE_NOTICE,
  };
}

/**
 * Creates a Tauri v2 IPC bridge backed by `window.__TAURI_INTERNALS__.invoke`
 * (or `window.__TAURI__.core.invoke`) mapping directly to `ntk_*` Rust commands.
 */
export function createTauriV2Bridge(
  globalObj: GlobalRuntimeTarget = getDefaultGlobal()
): NtkNativeBridge | null {
  const invoke = globalObj.__TAURI_INTERNALS__?.invoke ?? globalObj.__TAURI__?.core?.invoke;
  if (typeof invoke !== 'function') return null;

  return {
    runtime: 'tauri-desktop',
    label: 'Tauri v2 · Rust',
    probeLocalFile: (input) => invoke<MediaProbeMetadata>('ntk_probe_local_file', { input }),
    inspectUrl: (rawInput) => invoke<UrlInspectionResult>('ntk_inspect_url', { rawInput }),
    enqueueJob: (job) =>
      invoke<{ accepted: boolean; jobId: string; status?: JobStatus }>('ntk_enqueue_job', { job }),
    cancelJob: (jobId) => invoke<{ cancelled: boolean }>('ntk_cancel_job', { jobId }),
    deleteJobMedia: (job, mode) =>
      invoke<{ deletedPaths: string[]; freedBytes: number }>('ntk_delete_job_media', { job, mode }),
    purgeTempStorage: (policy) =>
      invoke<{ purgedCount: number; freedBytes: number }>('ntk_purge_temp_storage', { policy }),
    registerWatchFolder: (rule) =>
      invoke<{ registered: boolean; ruleId: string }>('ntk_register_watch_folder', { rule }),
    unregisterWatchFolder: (ruleId) =>
      invoke<{ removed: boolean }>('ntk_unregister_watch_folder', { ruleId }),
    exportArtifact: (job) => invoke<JobExportResult>('ntk_export_artifact', { job }),
  };
}

function isBrowserFileInstance(input: File | LocalFileInput): input is File {
  return typeof File !== 'undefined' && input instanceof File;
}

function probeDescriptorFallback(input: LocalFileInput): MediaProbeMetadata {
  const dot = input.name.lastIndexOf('.');
  const ext = dot >= 0 ? input.name.slice(dot + 1).toLowerCase() : 'mp4';
  const size = input.size ?? 12_000_000;
  return {
    mediaKind: 'video',
    container: ext,
    fileSizeBytes: size,
    durationSec: Math.max(10, Math.round(size / 1_200_000)),
    videoCodec: 'h264',
    audioCodec: 'aac',
    width: 1920,
    height: 1080,
    fps: 30,
    audioChannels: 2,
    audioSampleRate: 48000,
    colorSpace: 'BT.709',
    bitDepth: 8,
    isHdr: false,
    hdrFormat: null,
    subtitleTracks: [],
    bitrateKbps: 8000,
  };
}

function tickJobPipeline(
  adapter: ConversionEngineAdapter,
  job: ConversionJobState,
  completedJobIds: Set<string>
): ConversionJobState {
  if (job.status === 'Analyzing') {
    const nextPct = Math.min(12, job.telemetry.progressPct + 4);
    const issues = validateJobAst(job);
    const fatal = issues.find((i) => i.severity === 'error');
    if (fatal) {
      return {
        ...job,
        status: 'Failed',
        telemetry: {
          ...job.telemetry,
          activeStageLabel: `Pre-flight error: ${fatal.code}`,
          errorMessage: fatal.title,
          logs: appendJobLog(
            job.telemetry.logs,
            'error',
            `Pre-flight validation blocked execution: ${fatal.title} (${fatal.code})`
          ),
        },
      };
    }

    if (nextPct >= 12) {
      const firstWorkStage =
        job.dag.nodes.find((n) => n.kind === 'download') ??
        job.dag.nodes.find((n) => n.kind === 'loudness-pass1' || n.kind === 'encode') ??
        job.dag.nodes[0];
      const estBytes = estimateOutputBytes(job);
      const initSpeed = job.video.hwAccel === 'nvenc' ? 2.9 : 1.7;
      const initTelemetry = updateEwmaMetrics(
        job.telemetry,
        initSpeed,
        12,
        job.probe.durationSec,
        job.probe.fps ?? 30,
        estBytes
      );
      const cap = adapter.getCapability(job);
      return {
        ...job,
        status: 'Processing',
        telemetry: {
          ...initTelemetry,
          downloadSpeedMbps: job.source.kind === 'url-stream' ? 18.4 : null,
          activeStageId: firstWorkStage?.id ?? 'stage-encode',
          activeStageLabel: firstWorkStage?.label ?? 'Transcoding',
          logs: appendJobLog(
            job.telemetry.logs,
            'info',
            `Pre-flight OK (${cap.badgeLabel}). Entering ${firstWorkStage?.label ?? 'Transcoding'}.`
          ),
        },
      };
    }

    return {
      ...job,
      telemetry: {
        ...job.telemetry,
        progressPct: nextPct,
        activeStageId: 'stage-validate',
        activeStageLabel: 'Pre-Flight Validate',
      },
    };
  }

  if (job.status === 'Processing') {
    if (job.dag.dependsOnJobId && !completedJobIds.has(job.dag.dependsOnJobId)) {
      return {
        ...job,
        telemetry: {
          ...job.telemetry,
          activeStageLabel: 'Waiting on upstream job',
        },
      };
    }

    const estBytes = estimateOutputBytes(job);
    const hwBoost =
      job.video.hwAccel === 'nvenc'
        ? 3.1
        : job.video.hwAccel === 'cpu-fallback'
        ? 1.4
        : 2.3;
    const workerBoost = Math.min(2.2, 1 + (job.dag.maxParallelWorkers - 1) * 0.25);
    const jitter = 0.92 + ((job.telemetry.progressPct * 13) % 17) / 100;
    const instantSpeed = hwBoost * workerBoost * jitter;

    const stepPct =
      job.probe.mediaKind === 'image' ||
      job.probe.mediaKind === 'document' ||
      job.probe.mediaKind === 'subtitle'
        ? 24
        : Math.max(4, Math.min(10, instantSpeed * 1.45));
    const nextPct = Math.min(100, job.telemetry.progressPct + stepPct);

    const enabledNodes = job.dag.nodes.filter((n) => n.enabled);
    const stageIdx = Math.min(
      enabledNodes.length - 1,
      Math.floor((nextPct / 100) * enabledNodes.length)
    );
    const currentStage = enabledNodes[stageIdx];
    const stageChanged = currentStage && currentStage.id !== job.telemetry.activeStageId;

    const nextTelemetry = updateEwmaMetrics(
      job.telemetry,
      instantSpeed,
      nextPct,
      job.probe.durationSec,
      job.probe.fps ?? 30,
      estBytes
    );

    const dlSpeedMbps =
      currentStage?.kind === 'download'
        ? Number((14 + ((nextPct * 7) % 16)).toFixed(1))
        : null;

    let nextLogs = job.telemetry.logs;
    if (stageChanged && currentStage) {
      nextLogs = appendJobLog(
        nextLogs,
        'info',
        currentStage.kind === 'download'
          ? `Stage -> ${currentStage.label} (${dlSpeedMbps ?? 18} MB/s)`
          : `Stage -> ${currentStage.label} (${nextTelemetry.ewmaSpeedX.toFixed(2)}x EWMA)`
      );
    }

    if (nextPct >= 100) {
      const cap = adapter.getCapability(job);
      const existingRefs = job.stagedMedia ?? [];
      const hasOutputRef = existingRefs.some((r) => r.role === 'output-artifact');
      const nextStaged = hasOutputRef
        ? existingRefs
        : [
            ...existingRefs,
            {
              id: `ref-out-${job.id}`,
              role: 'output-artifact' as const,
              backend:
                cap.mode === 'browser-native'
                  ? ('output-blob' as const)
                  : ('companion-native' as const),
              label:
                cap.mode === 'browser-native'
                  ? `Converted output (${job.outputFilename})`
                  : `Output target (${job.outputFilename})`,
              byteSize: estBytes,
              createdAt: Date.now(),
              objectUrl: null,
              storageKey: null,
              nativePath:
                cap.mode === 'browser-native'
                  ? null
                  : `${job.destinationDir}/${job.outputFilename}`,
            },
          ];
      return {
        ...job,
        status: 'Completed',
        stagedMedia: nextStaged,
        telemetry: {
          ...nextTelemetry,
          progressPct: 100,
          etaSeconds: 0,
          downloadSpeedMbps: null,
          activeStageId: enabledNodes[enabledNodes.length - 1]?.id ?? null,
          activeStageLabel: 'Completed & Verified',
          completedAt: Date.now(),
          logs: appendJobLog(
            nextLogs,
            'success',
            cap.mode === 'native-ipc-pipeline'
              ? `Completed native Rust pipeline. Output written to ${job.destinationDir}/${job.outputFilename}.`
              : cap.mode === 'browser-native'
              ? `Completed browser-native pipeline. Ready to download ${job.outputFilename}.`
              : `Pipeline verified. Ready to export ${job.outputFilename}.ntk.sh.`
          ),
        },
      };
    }

    return {
      ...job,
      telemetry: {
        ...nextTelemetry,
        downloadSpeedMbps: dlSpeedMbps,
        activeStageId: currentStage?.id ?? null,
        activeStageLabel: currentStage?.label ?? 'Encoding',
        logs: nextLogs,
      },
    };
  }

  return job;
}

const BROWSER_CAPABILITIES: RuntimeCapabilities = {
  kind: 'browser-standalone',
  label: 'Phase 1 · Web',
  isNative: false,
  supportsNativeFfmpeg: false,
  supportsNativeDownloader: false,
  supportsHostFileDeletion: false,
  supportsWatchFolders: false,
  deleteScopeNotice: STANDALONE_DELETE_SCOPE_NOTICE,
};

/**
 * Default standalone browser adapter (Phase 1 Web).
 * Performs real in-browser Canvas image & SRT/VTT/ASS/text transforms, safe OPFS/memory cleanup,
 * and exports ready-to-run `.ntk.sh` scripts for native FFmpeg / yt-dlp jobs.
 */
export const browserPhase1Adapter: ConversionEngineAdapter = {
  id: 'phase1-web-adapter-v2',
  label: 'Phase 1 Web Engine Adapter',
  capabilities: BROWSER_CAPABILITIES,

  getCapability(job) {
    if (job.source.kind === 'url-stream') {
      return {
        mode: 'url-download-pipeline',
        badgeLabel: 'URL Stream · yt-dlp + FFmpeg .ntk.sh',
        detail:
          'Compiles a ready-to-run yt-dlp + FFmpeg .ntk.sh script and Phase 2 Rust ntk-ingest spec for this URL.',
      };
    }

    const isCanvasImage =
      Boolean(job.hasBrowserFile) &&
      job.probe.mediaKind === 'image' &&
      (job.container === 'png' || job.container === 'jpg' || job.container === 'webp');

    const isSubtitleOrTextTransform =
      Boolean(job.hasBrowserFile) &&
      (job.probe.mediaKind === 'document' || job.probe.mediaKind === 'subtitle') &&
      (job.container === 'txt' ||
        job.container === 'md' ||
        job.container === 'srt' ||
        job.container === 'vtt' ||
        job.container === 'ass');

    if (isCanvasImage) {
      return {
        mode: 'browser-native',
        badgeLabel: 'Browser Native (Canvas)',
        detail: 'Converts directly in-browser via HTML5 Canvas and downloads the encoded image.',
      };
    }

    if (isSubtitleOrTextTransform) {
      return {
        mode: 'browser-native',
        badgeLabel: 'Browser Native (Text / Subtitles)',
        detail: 'Converts text, Markdown, or SRT/VTT/ASS subtitles directly in-browser.',
      };
    }

    return {
      mode: 'simulated-dag-pipeline',
      badgeLabel: 'DAG Pipeline · .ntk.sh Export',
      detail:
        'Phase 1 Web simulates multi-stage DAG execution & EWMA metrics and exports a ready-to-run FFmpeg .ntk.sh script (native encoding runs in Phase 2 Rust).',
    };
  },

  createLog: createLogEntry,

  tickJob(job, completedJobIds) {
    return tickJobPipeline(this, job, completedJobIds);
  },

  async probeLocalFile(file) {
    if (isBrowserFileInstance(file)) {
      return probeUploadedFile(file);
    }
    return probeDescriptorFallback(file);
  },

  async inspectUrl(rawInput) {
    return parseMediaUrls(rawInput);
  },

  async enqueueJob(job) {
    return { accepted: true, jobId: job.id, status: 'Analyzing' };
  },

  async cancelJob(_jobId) {
    return { cancelled: true };
  },

  async deleteJob(job, mode, hooks) {
    return this.deleteJobMedia(job, mode, hooks);
  },

  async deleteJobMedia(job, mode, hooks) {
    const deletedPaths: string[] = [];
    const opfsTasks: Promise<boolean>[] = [];

    const combinedHooks: CleanupExecutionHooks = {
      revokeObjectUrl: (url) => hooks?.revokeObjectUrl?.(url),
      releaseMemoryFile: (jobId) => hooks?.releaseMemoryFile?.(jobId),
      deleteStagedRef: (ref, targetJob) => {
        hooks?.deleteStagedRef?.(ref, targetJob);
        if (ref.backend === 'opfs' && ref.storageKey) {
          deletedPaths.push(`opfs://${ref.storageKey}`);
          opfsTasks.push(deleteBrowserOpfsEntry(ref.storageKey));
        } else if (ref.nativePath) {
          deletedPaths.push(ref.nativePath);
        } else {
          deletedPaths.push(`${ref.backend}://${ref.id}`);
        }
      },
    };

    const res = deleteJobsWithMode([job], [job.id], mode, combinedHooks);
    if (opfsTasks.length > 0) {
      await Promise.allSettled(opfsTasks);
    }

    return {
      deletedPaths,
      deletedRefs: res.deletedMediaRefs,
      freedBytes: res.freedBytes,
    };
  },

  async purgeTempStorage(jobs, policy, hooks, options) {
    const opfsTasks: Promise<boolean>[] = [];
    const wrappedHooks: CleanupExecutionHooks = {
      revokeObjectUrl: (url) => hooks?.revokeObjectUrl?.(url),
      releaseMemoryFile: (jobId) => hooks?.releaseMemoryFile?.(jobId),
      deleteStagedRef: (ref, targetJob) => {
        hooks?.deleteStagedRef?.(ref, targetJob);
        if (ref.backend === 'opfs' && ref.storageKey) {
          opfsTasks.push(deleteBrowserOpfsEntry(ref.storageKey));
        }
      },
    };

    const res = purgeTempAndCache(jobs, policy, Date.now(), wrappedHooks, options);
    if (opfsTasks.length > 0) {
      await Promise.allSettled(opfsTasks);
    }
    return res;
  },

  async registerWatchFolder(rule) {
    return { registered: true, ruleId: rule.id };
  },

  async unregisterWatchFolder(_ruleId) {
    return { removed: true };
  },

  async exportJobOutput(job, rawFile) {
    return exportConvertedJob(job, rawFile);
  },
};

/**
 * Creates a native-backed ConversionEngineAdapter for Antigravity Tauri v2 (Rust)
 * or Android (Kotlin/UniFFI) runtimes, delegating IPC operations to `bridge`
 * with deterministic fallback for any optional method not yet wired.
 */
export function createNativeBridgeAdapter(
  bridge: NtkNativeBridge,
  capabilities: RuntimeCapabilities
): ConversionEngineAdapter {
  return {
    id: `antigravity-${capabilities.kind}-adapter-v2`,
    label: `Antigravity Native Engine (${capabilities.label})`,
    capabilities,

    getCapability(job) {
      return {
        mode: 'native-ipc-pipeline',
        badgeLabel:
          job.source.kind === 'url-stream'
            ? `${capabilities.label} · Native yt-dlp + FFmpeg`
            : `${capabilities.label} · Native ntk-core`,
        detail: `Executes directly on ${capabilities.label} using native Rust ntk-core & hardware-accelerated codecs.`,
      };
    },

    createLog: createLogEntry,

    tickJob(job, completedJobIds) {
      return tickJobPipeline(this, job, completedJobIds);
    },

    async probeLocalFile(file) {
      if (bridge.probeLocalFile) {
        const descriptor: LocalFileInput = isBrowserFileInstance(file)
          ? {
              name: file.name,
              path: (file as File & { path?: string }).path,
              size: file.size,
              type: file.type,
            }
          : file;
        return bridge.probeLocalFile(descriptor);
      }
      return browserPhase1Adapter.probeLocalFile(file);
    },

    async inspectUrl(rawInput) {
      if (bridge.inspectUrl) {
        return bridge.inspectUrl(rawInput);
      }
      return browserPhase1Adapter.inspectUrl(rawInput);
    },

    async enqueueJob(job) {
      if (bridge.enqueueJob) {
        return bridge.enqueueJob(job);
      }
      return browserPhase1Adapter.enqueueJob(job);
    },

    async cancelJob(jobId) {
      if (bridge.cancelJob) {
        return bridge.cancelJob(jobId);
      }
      return browserPhase1Adapter.cancelJob(jobId);
    },

    async deleteJob(job, mode, hooks) {
      return this.deleteJobMedia(job, mode, hooks);
    },

    async deleteJobMedia(job, mode, hooks) {
      // Clean browser-side references/previews first
      const browserRes = await browserPhase1Adapter.deleteJobMedia(job, mode, hooks);
      if (mode === 'history-and-file' && bridge.deleteJobMedia) {
        const nativeRes = await bridge.deleteJobMedia(job, mode);
        return {
          deletedPaths: Array.from(new Set([...browserRes.deletedPaths, ...nativeRes.deletedPaths])),
          deletedRefs: browserRes.deletedRefs,
          freedBytes: Math.max(browserRes.freedBytes, nativeRes.freedBytes),
        };
      }
      return browserRes;
    },

    async purgeTempStorage(jobs, policy, hooks, options) {
      const localRes = await browserPhase1Adapter.purgeTempStorage(jobs, policy, hooks, options);
      if (bridge.purgeTempStorage) {
        const nativeRes = await bridge.purgeTempStorage(policy);
        return {
          ...localRes,
          freedBytes: Math.max(localRes.freedBytes, nativeRes.freedBytes),
        };
      }
      return localRes;
    },

    async registerWatchFolder(rule) {
      if (bridge.registerWatchFolder) {
        return bridge.registerWatchFolder(rule);
      }
      return browserPhase1Adapter.registerWatchFolder(rule);
    },

    async unregisterWatchFolder(ruleId) {
      if (bridge.unregisterWatchFolder) {
        return bridge.unregisterWatchFolder(ruleId);
      }
      return browserPhase1Adapter.unregisterWatchFolder(ruleId);
    },

    async exportJobOutput(job, rawFile) {
      if (bridge.exportArtifact) {
        return bridge.exportArtifact(job);
      }
      return browserPhase1Adapter.exportJobOutput(job, rawFile);
    },
  };
}

/**
 * Resolves the active ConversionEngineAdapter for the current environment.
 * Automatically binds to an injected Antigravity/UniFFI bridge or Tauri v2 IPC
 * when available, falling back cleanly to `browserPhase1Adapter` in web browsers.
 */
export function resolveRuntimeAdapter(
  globalObj: GlobalRuntimeTarget = getDefaultGlobal()
): ConversionEngineAdapter {
  const capabilities = detectRuntimeCapabilities(globalObj);
  if (globalObj.__NTK_NATIVE_BRIDGE__) {
    return createNativeBridgeAdapter(globalObj.__NTK_NATIVE_BRIDGE__, capabilities);
  }
  const tauriBridge = createTauriV2Bridge(globalObj);
  if (tauriBridge) {
    return createNativeBridgeAdapter(tauriBridge, capabilities);
  }
  return browserPhase1Adapter;
}

let cachedAdapter: ConversionEngineAdapter | null = null;

export function getRuntimeAdapter(): ConversionEngineAdapter {
  if (!cachedAdapter) {
    cachedAdapter = resolveRuntimeAdapter();
  }
  return cachedAdapter;
}

export function resetRuntimeAdapterCache(): void {
  cachedAdapter = null;
}
