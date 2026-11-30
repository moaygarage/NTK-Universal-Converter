import type {
  CleanupPolicySpec,
  ConversionJobState,
  DeleteMode,
  JobStatus,
  StagedMediaRef,
} from './types';
import { appendJobLog } from './adapter';

export const DEFAULT_CLEANUP_POLICY: CleanupPolicySpec = {
  autoClearCompleted: false,
  autoClearDelaySec: 15,
  autoClearFailed: false,
  autoCleanupTempFiles: true,
  maxTempAgeHours: 24,
  maxStorageMb: 512,
  retainOutputs: true,
};

export type BatchSelectionFilter = 'all' | 'queued' | 'running' | 'completed' | 'failed';

export interface CleanupExecutionHooks {
  /** Revokes a browser object URL (e.g. image preview or generated output blob URL). */
  revokeObjectUrl?: (url: string) => void;
  /** Releases in-memory File handle for a job. */
  releaseMemoryFile?: (jobId: string) => void;
  /** Deletes a staged browser/OPFS/IndexedDB/output/companion file artifact. */
  deleteStagedRef?: (ref: StagedMediaRef, job: ConversionJobState) => void;
}

export interface JobStagedSummary {
  totalBytes: number;
  tempBytes: number;
  outputBytes: number;
  refCount: number;
  hasDeletableStoredMedia: boolean;
  backends: StagedMediaRef['backend'][];
  scopeLabel: string;
}

export interface BatchStorageSummary {
  totalBytes: number;
  tempBytes: number;
  outputBytes: number;
  tempRefCount: number;
  outputRefCount: number;
  deletableJobCount: number;
}

export interface DeleteJobsResult {
  remainingJobs: ConversionJobState[];
  removedJobs: ConversionJobState[];
  deletedMediaRefs: StagedMediaRef[];
  revokedUrls: string[];
  freedBytes: number;
}

export interface PurgeStorageResult {
  jobs: ConversionJobState[];
  purgedRefs: StagedMediaRef[];
  freedBytes: number;
}

export interface AutoCleanupResult {
  jobs: ConversionJobState[];
  clearedCompletedIds: string[];
  clearedFailedIds: string[];
  purgedRefs: StagedMediaRef[];
  freedBytes: number;
}

export function normalizeCleanupPolicy(
  raw?: Partial<CleanupPolicySpec> | null
): CleanupPolicySpec {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_CLEANUP_POLICY };
  }
  return {
    autoClearCompleted:
      typeof raw.autoClearCompleted === 'boolean'
        ? raw.autoClearCompleted
        : DEFAULT_CLEANUP_POLICY.autoClearCompleted,
    autoClearDelaySec:
      typeof raw.autoClearDelaySec === 'number' && Number.isFinite(raw.autoClearDelaySec)
        ? Math.max(0, Math.min(3600, Math.round(raw.autoClearDelaySec)))
        : DEFAULT_CLEANUP_POLICY.autoClearDelaySec,
    autoClearFailed:
      typeof raw.autoClearFailed === 'boolean'
        ? raw.autoClearFailed
        : DEFAULT_CLEANUP_POLICY.autoClearFailed,
    autoCleanupTempFiles:
      typeof raw.autoCleanupTempFiles === 'boolean'
        ? raw.autoCleanupTempFiles
        : DEFAULT_CLEANUP_POLICY.autoCleanupTempFiles,
    maxTempAgeHours:
      typeof raw.maxTempAgeHours === 'number' && Number.isFinite(raw.maxTempAgeHours)
        ? Math.max(1, Math.min(720, Math.round(raw.maxTempAgeHours)))
        : DEFAULT_CLEANUP_POLICY.maxTempAgeHours,
    maxStorageMb:
      typeof raw.maxStorageMb === 'number' && Number.isFinite(raw.maxStorageMb)
        ? Math.max(32, Math.min(102400, Math.round(raw.maxStorageMb)))
        : DEFAULT_CLEANUP_POLICY.maxStorageMb,
    retainOutputs:
      typeof raw.retainOutputs === 'boolean'
        ? raw.retainOutputs
        : DEFAULT_CLEANUP_POLICY.retainOutputs,
  };
}

export function isJobActive(job: ConversionJobState): boolean {
  return job.status === 'Processing' || job.status === 'Analyzing';
}

export function isTempMediaRole(role: StagedMediaRef['role']): boolean {
  return role === 'source-temp' || role === 'intermediate-chunk';
}

export function getJobStagedSummary(job: ConversionJobState): JobStagedSummary {
  const refs = job.stagedMedia ?? [];
  let totalBytes = 0;
  let tempBytes = 0;
  let outputBytes = 0;
  const backendSet = new Set<StagedMediaRef['backend']>();

  for (const ref of refs) {
    const sz = Math.max(0, ref.byteSize || 0);
    totalBytes += sz;
    if (ref.role === 'output-artifact') {
      outputBytes += sz;
    } else {
      tempBytes += sz;
    }
    backendSet.add(ref.backend);
  }

  const backends = Array.from(backendSet);
  const scopeParts: string[] = [];
  if (backendSet.has('memory-file')) scopeParts.push('Browser Memory');
  if (backendSet.has('opfs') || backendSet.has('indexeddb')) scopeParts.push('App OPFS/Cache');
  if (backendSet.has('output-blob')) scopeParts.push('Generated Output Blob');
  if (backendSet.has('companion-native')) scopeParts.push('Companion/Native Storage');

  return {
    totalBytes,
    tempBytes,
    outputBytes,
    refCount: refs.length,
    hasDeletableStoredMedia: refs.length > 0 || Boolean(job.hasBrowserFile),
    backends,
    scopeLabel:
      scopeParts.length > 0 ? scopeParts.join(' · ') : 'Queue metadata only (no staged files)',
  };
}

export function getBatchStorageSummary(jobs: ConversionJobState[]): BatchStorageSummary {
  let totalBytes = 0;
  let tempBytes = 0;
  let outputBytes = 0;
  let tempRefCount = 0;
  let outputRefCount = 0;
  let deletableJobCount = 0;

  for (const job of jobs) {
    const refs = job.stagedMedia ?? [];
    if (refs.length > 0 || job.hasBrowserFile) {
      deletableJobCount++;
    }
    for (const ref of refs) {
      const sz = Math.max(0, ref.byteSize || 0);
      totalBytes += sz;
      if (ref.role === 'output-artifact') {
        outputBytes += sz;
        outputRefCount++;
      } else {
        tempBytes += sz;
        tempRefCount++;
      }
    }
  }

  return {
    totalBytes,
    tempBytes,
    outputBytes,
    tempRefCount,
    outputRefCount,
    deletableJobCount,
  };
}

/**
 * Selects job IDs by logical queue status bucket.
 */
export function selectJobIdsByStatus(
  jobs: ConversionJobState[],
  filter: BatchSelectionFilter
): string[] {
  if (filter === 'all') return jobs.map((j) => j.id);
  return jobs
    .filter((job) => {
      switch (filter) {
        case 'queued':
          return job.status === 'Pending' || job.status === 'Paused';
        case 'running':
          return job.status === 'Processing' || job.status === 'Analyzing';
        case 'completed':
          return job.status === 'Completed';
        case 'failed':
          return job.status === 'Failed' || job.status === 'Cancelled';
      }
    })
    .map((j) => j.id);
}

/**
 * Creates a clean duplicate of an existing job as a fresh Pending entry.
 */
export function duplicateJob(
  job: ConversionJobState,
  newId: string,
  nowMs = Date.now()
): ConversionJobState {
  const cloned = structuredClone(job);
  const dotIdx = cloned.filename.lastIndexOf('.');
  const stem = dotIdx > 0 ? cloned.filename.slice(0, dotIdx) : cloned.filename;
  const ext = dotIdx > 0 ? cloned.filename.slice(dotIdx) : '';
  const dupFilename = `${stem}_copy${ext}`;

  const outDotIdx = cloned.outputFilename.lastIndexOf('.');
  const outStem = outDotIdx > 0 ? cloned.outputFilename.slice(0, outDotIdx) : cloned.outputFilename;
  const outExt = outDotIdx > 0 ? cloned.outputFilename.slice(outDotIdx) : '';
  const dupOutputFilename = `${outStem}_copy${outExt}`;

  const copiedStaged: StagedMediaRef[] = (cloned.stagedMedia ?? [])
    .filter((r) => r.role === 'source-temp')
    .map((r, idx) => ({
      ...r,
      id: `ref-${newId}-${idx}`,
      createdAt: nowMs,
      objectUrl: null,
    }));

  return {
    ...cloned,
    id: newId,
    filename: dupFilename,
    outputFilename: dupOutputFilename,
    status: 'Pending',
    stagedMedia: copiedStaged,
    telemetry: {
      progressPct: 0,
      activeStageId: null,
      activeStageLabel: 'Queued (duplicated)',
      ewmaSpeedX: 0,
      ewmaFps: 0,
      etaSeconds: null,
      processedBytes: 0,
      downloadSpeedMbps: null,
      startedAt: null,
      completedAt: null,
      errorMessage: null,
      logs: appendJobLog(
        [],
        'info',
        `Duplicated from "${job.filename}" (${job.basePresetId}, ${job.presetStatus}).`
      ),
    },
  };
}

/**
 * Cancels/stops in-flight jobs while preserving their history entry.
 */
export function cancelJobsById(
  jobs: ConversionJobState[],
  ids: Iterable<string>
): ConversionJobState[] {
  const idSet = new Set(ids);
  return jobs.map((job) => {
    if (!idSet.has(job.id) || !isJobActive(job)) return job;
    return {
      ...job,
      status: 'Cancelled',
      telemetry: {
        ...job.telemetry,
        activeStageLabel: 'Cancelled by user',
        logs: appendJobLog(job.telemetry.logs, 'warn', 'Job cancelled by user.'),
      },
    };
  });
}

/**
 * Retries failed, cancelled, or paused jobs by ID.
 */
export function retryJobsById(
  jobs: ConversionJobState[],
  ids: Iterable<string>,
  nowMs = Date.now()
): { jobs: ConversionJobState[]; retriedCount: number } {
  const idSet = new Set(ids);
  let retriedCount = 0;

  const nextJobs = jobs.map((job) => {
    if (!idSet.has(job.id)) return job;
    if (isJobActive(job)) return job;
    retriedCount++;
    return {
      ...job,
      status: 'Analyzing' as const,
      telemetry: {
        ...job.telemetry,
        progressPct: 0,
        ewmaSpeedX: 0,
        ewmaFps: 0,
        etaSeconds: null,
        processedBytes: 0,
        downloadSpeedMbps: null,
        errorMessage: null,
        startedAt: nowMs,
        completedAt: null,
        activeStageId: job.source.kind === 'url-stream' ? 'stage-download' : 'stage-ingest',
        activeStageLabel: 'Retrying pre-flight probe',
        logs: appendJobLog(job.telemetry.logs, 'info', 'Retrying job execution.'),
      },
    };
  });

  return { jobs: nextJobs, retriedCount };
}

/**
 * Deletes one or more jobs with explicit DeleteMode semantics:
 * - 'history-only': removes queue/history rows and revokes transient browser object URLs,
 *   while leaving staged/OPFS/companion/native files untouched.
 * - 'history-and-file': removes queue/history rows, revokes object URLs, releases memory files,
 *   and deletes all associated staged/cached/output/companion file references via hooks.
 */
export function deleteJobsWithMode(
  jobs: ConversionJobState[],
  ids: Iterable<string>,
  mode: DeleteMode,
  hooks?: CleanupExecutionHooks
): DeleteJobsResult {
  const idSet = new Set(ids);
  const remainingJobs: ConversionJobState[] = [];
  const removedJobs: ConversionJobState[] = [];
  const deletedMediaRefs: StagedMediaRef[] = [];
  const revokedUrls: string[] = [];
  let freedBytes = 0;

  for (const job of jobs) {
    if (!idSet.has(job.id)) {
      // Clear dangling upstream DAG dependency if its parent is being deleted
      if (job.dag.dependsOnJobId && idSet.has(job.dag.dependsOnJobId)) {
        remainingJobs.push({
          ...job,
          dag: { ...job.dag, dependsOnJobId: null },
        });
      } else {
        remainingJobs.push(job);
      }
      continue;
    }

    removedJobs.push(job);
    const refs = job.stagedMedia ?? [];

    for (const ref of refs) {
      if (ref.objectUrl) {
        hooks?.revokeObjectUrl?.(ref.objectUrl);
        revokedUrls.push(ref.objectUrl);
      }

      if (mode === 'history-and-file') {
        hooks?.deleteStagedRef?.(ref, job);
        deletedMediaRefs.push(ref);
        freedBytes += Math.max(0, ref.byteSize || 0);
      }
    }

    if (mode === 'history-and-file') {
      hooks?.releaseMemoryFile?.(job.id);
    }
  }

  return {
    remainingJobs,
    removedJobs,
    deletedMediaRefs,
    revokedUrls,
    freedBytes,
  };
}

/**
 * Batch clears jobs matching specific statuses (e.g., ['Completed'], ['Failed', 'Cancelled']).
 */
export function clearJobsByStatus(
  jobs: ConversionJobState[],
  statuses: JobStatus[],
  mode: DeleteMode = 'history-only',
  hooks?: CleanupExecutionHooks
): DeleteJobsResult {
  const statusSet = new Set(statuses);
  const targetIds = jobs.filter((j) => statusSet.has(j.status)).map((j) => j.id);
  return deleteJobsWithMode(jobs, targetIds, mode, hooks);
}

/**
 * Purges temporary/intermediate cached media refs across finished or expired jobs without
 * ever removing files belonging to active/in-flight (`Processing` | `Analyzing`) jobs.
 * Respects `retainOutputs` (keeps output artifacts unless `retainOutputs === false`).
 */
export function purgeTempAndCache(
  jobs: ConversionJobState[],
  policy: CleanupPolicySpec,
  nowMs = Date.now(),
  hooks?: CleanupExecutionHooks,
  options?: { forceAllNonActiveTemp?: boolean }
): PurgeStorageResult {
  const maxAgeMs = Math.max(1, policy.maxTempAgeHours) * 3600 * 1000;
  const maxStorageBytes = Math.max(1, policy.maxStorageMb) * 1024 * 1024;
  const purgedRefs: StagedMediaRef[] = [];
  let freedBytes = 0;

  // Pass 1: Purge temp refs on completed/failed/cancelled jobs or temp refs older than maxTempAgeHours
  let updatedJobs = jobs.map((job) => {
    if (isJobActive(job)) return job;
    const refs = job.stagedMedia ?? [];
    if (refs.length === 0) return job;

    const isFinished =
      job.status === 'Completed' || job.status === 'Failed' || job.status === 'Cancelled';
    const kept: StagedMediaRef[] = [];
    let removedAnyForJob = false;

    for (const ref of refs) {
      const isTemp = isTempMediaRole(ref.role);
      const isExpired = nowMs - ref.createdAt >= maxAgeMs;
      const shouldPurgeTemp =
        isTemp &&
        (options?.forceAllNonActiveTemp ||
          (policy.autoCleanupTempFiles && (isFinished || isExpired)));
      const shouldPurgeOutput =
        ref.role === 'output-artifact' && !policy.retainOutputs && isFinished && isExpired;

      if (shouldPurgeTemp || shouldPurgeOutput) {
        if (ref.objectUrl) hooks?.revokeObjectUrl?.(ref.objectUrl);
        hooks?.deleteStagedRef?.(ref, job);
        if (ref.backend === 'memory-file') {
          hooks?.releaseMemoryFile?.(job.id);
        }
        purgedRefs.push(ref);
        freedBytes += Math.max(0, ref.byteSize || 0);
        removedAnyForJob = true;
      } else {
        kept.push(ref);
      }
    }

    if (!removedAnyForJob) return job;
    const stillHasMemoryFile = kept.some((r) => r.backend === 'memory-file');
    return {
      ...job,
      hasBrowserFile: job.hasBrowserFile ? stillHasMemoryFile : false,
      stagedMedia: kept,
      telemetry: {
        ...job.telemetry,
        logs: appendJobLog(
          job.telemetry.logs,
          'info',
          'Purged temporary/cached media files according to storage cleanup policy.'
        ),
      },
    };
  });

  // Pass 2: Enforce maxStorageMb budget by evicting oldest non-active temp refs (and outputs only if !retainOutputs)
  const currentUsage = () =>
    updatedJobs.reduce(
      (sum, j) => sum + (j.stagedMedia ?? []).reduce((s, r) => s + Math.max(0, r.byteSize || 0), 0),
      0
    );

  if (currentUsage() > maxStorageBytes) {
    type Candidate = { jobId: string; ref: StagedMediaRef; job: ConversionJobState };
    const candidates: Candidate[] = [];
    for (const job of updatedJobs) {
      if (isJobActive(job)) continue;
      for (const ref of job.stagedMedia ?? []) {
        if (isTempMediaRole(ref.role) || !policy.retainOutputs) {
          candidates.push({ jobId: job.id, ref, job });
        }
      }
    }
    candidates.sort((a, b) => a.ref.createdAt - b.ref.createdAt);

    let totalNow = currentUsage();
    const evictKeys = new Set<string>();
    for (const cand of candidates) {
      if (totalNow <= maxStorageBytes) break;
      evictKeys.add(`${cand.jobId}::${cand.ref.id}`);
      if (cand.ref.objectUrl) hooks?.revokeObjectUrl?.(cand.ref.objectUrl);
      hooks?.deleteStagedRef?.(cand.ref, cand.job);
      if (cand.ref.backend === 'memory-file') {
        hooks?.releaseMemoryFile?.(cand.jobId);
      }
      purgedRefs.push(cand.ref);
      const sz = Math.max(0, cand.ref.byteSize || 0);
      freedBytes += sz;
      totalNow -= sz;
    }

    if (evictKeys.size > 0) {
      updatedJobs = updatedJobs.map((job) => {
        const refs = job.stagedMedia ?? [];
        const kept = refs.filter((r) => !evictKeys.has(`${job.id}::${r.id}`));
        if (kept.length === refs.length) return job;
        return {
          ...job,
          hasBrowserFile: job.hasBrowserFile
            ? kept.some((r) => r.backend === 'memory-file')
            : false,
          stagedMedia: kept,
        };
      });
    }
  }

  return {
    jobs: updatedJobs,
    purgedRefs,
    freedBytes,
  };
}

/**
 * Runs auto-clear (completed/failed) and auto-cleanup temp file policies safely
 * on startup or completion ticks, never touching active in-flight jobs.
 */
export function applyAutoClearPolicy(
  jobs: ConversionJobState[],
  policy: CleanupPolicySpec,
  nowMs = Date.now(),
  hooks?: CleanupExecutionHooks
): AutoCleanupResult {
  const delayMs = Math.max(0, policy.autoClearDelaySec) * 1000;
  const completedToClear: string[] = [];
  const failedToClear: string[] = [];

  for (const job of jobs) {
    if (isJobActive(job)) continue;

    if (policy.autoClearCompleted && job.status === 'Completed') {
      const doneAt = job.telemetry.completedAt ?? job.telemetry.startedAt ?? 0;
      if (delayMs === 0 || nowMs - doneAt >= delayMs) {
        completedToClear.push(job.id);
      }
    } else if (policy.autoClearFailed && job.status === 'Failed') {
      const failedAt = job.telemetry.completedAt ?? job.telemetry.startedAt ?? 0;
      if (delayMs === 0 || nowMs - failedAt >= delayMs) {
        failedToClear.push(job.id);
      }
    }
  }

  let currentJobs = jobs;
  let totalFreed = 0;
  const allPurged: StagedMediaRef[] = [];

  const idsToClear = [...completedToClear, ...failedToClear];
  if (idsToClear.length > 0) {
    // When retainOutputs is true, clear history-only so generated outputs aren't destroyed;
    // when retainOutputs is false, delete associated staged/cached files as well.
    const clearMode: DeleteMode = policy.retainOutputs ? 'history-only' : 'history-and-file';
    const res = deleteJobsWithMode(currentJobs, idsToClear, clearMode, hooks);
    currentJobs = res.remainingJobs;
    totalFreed += res.freedBytes;
    allPurged.push(...res.deletedMediaRefs);
  }

  if (policy.autoCleanupTempFiles) {
    const purged = purgeTempAndCache(currentJobs, policy, nowMs, hooks);
    currentJobs = purged.jobs;
    totalFreed += purged.freedBytes;
    allPurged.push(...purged.purgedRefs);
  }

  return {
    jobs: currentJobs,
    clearedCompletedIds: completedToClear,
    clearedFailedIds: failedToClear,
    purgedRefs: allPurged,
    freedBytes: totalFreed,
  };
}

/**
 * Browser-safe OPFS / Cache deletion helper (best-effort; never throws outside browser).
 */
export async function deleteBrowserOpfsEntry(storageKey: string): Promise<boolean> {
  try {
    if (
      typeof navigator === 'undefined' ||
      !navigator.storage ||
      typeof navigator.storage.getDirectory !== 'function'
    ) {
      return false;
    }
    const root = await navigator.storage.getDirectory();
    await root.removeEntry(storageKey, { recursive: true });
    return true;
  } catch {
    return false;
  }
}

export const BROWSER_DELETE_SCOPE_NOTICE =
  'Deletes app-managed browser memory, OPFS/IndexedDB cache, generated output blobs, or Phase 2 companion/native staged files. Browser security sandboxes never delete original files on your computer outside app storage.';
