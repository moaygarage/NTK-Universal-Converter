import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  AppMode,
  ContainerFormat,
  ConversionJobState,
  CustomUserPreset,
  DagPipelineNode,
  DeleteMode,
  DownloadSpec,
  HwAccelMode,
  PresetId,
  WatchFolderRule,
  WorkbenchSettings,
  WorkspaceTab,
} from './core/types';
import {
  applyCustomPresetToJob,
  applyPresetToJob,
  createCustomPresetFromJob,
  createJobFromProbe,
  createJobFromUrl,
  exportCustomPresetsJson,
  importCustomPresetsJson,
  recommendPresetForMedia,
  updateJobWithProEdit,
} from './core/presets';
import { applyValidationFix, wouldCreateDependencyCycle } from './core/validator';
import { appendJobLog, getRuntimeAdapter } from './core/adapter';
import { loadPersistedWorkbench, savePersistedWorkbench } from './core/storage';
import { formatBytes } from './core/compiler';
import {
  applyAutoClearPolicy,
  cancelJobsById,
  clearJobsByStatus,
  DEFAULT_CLEANUP_POLICY,
  deleteJobsWithMode,
  duplicateJob,
  getBatchStorageSummary,
  getJobStagedSummary,
  isJobActive,
  normalizeCleanupPolicy,
  retryJobsById,
  type CleanupExecutionHooks,
} from './core/cleanup';
import { triggerBlobDownload } from './core/probe';
import { HeaderBar } from './components/HeaderBar';
import { NoviceWorkspace } from './components/NoviceWorkspace';
import { ProWorkspace } from './components/ProWorkspace';
import { DagOrchestratorView } from './components/DagOrchestratorView';
import { ExportSpecModal } from './components/ExportSpecModal';
import { SettingsModal } from './components/SettingsModal';
import { ConfirmDialog } from './components/ConfirmDialog';

const THUMB_TONES: ConversionJobState['thumbnailTone'][] = [
  'mountain',
  'ocean',
  'studio',
  'forest',
];

const DEFAULT_SETTINGS: WorkbenchSettings = {
  defaultHwAccel: 'nvenc',
  maxConcurrentJobs: 2,
  outputNamingPattern: '{name}_{preset}.{ext}',
  destinationDir: '~/NTK_Exports',
  phase2TargetOs: 'linux-x86_64',
  autoAnalyzeOnDrop: true,
  cleanupPolicy: { ...DEFAULT_CLEANUP_POLICY },
};

interface PendingDeleteState {
  jobIds: string[];
  mode: 'choose' | DeleteMode;
  title: string;
  description: string;
  confirmLabel: string;
  secondaryLabel?: string;
  showScopeNotice: boolean;
}

function getInitialWorkbenchState(): {
  settings: WorkbenchSettings;
  jobs: ConversionJobState[];
  selectedJobId: string | null;
  customPresets: CustomUserPreset[];
  watchFolderRules: WatchFolderRule[];
} {
  const restored = loadPersistedWorkbench();
  if (restored) {
    const mergedSettings: WorkbenchSettings = {
      ...DEFAULT_SETTINGS,
      ...restored.settings,
      cleanupPolicy: normalizeCleanupPolicy(restored.settings?.cleanupPolicy),
    };
    // Run safe startup auto-cleanup without interrupting paused/queued jobs unexpectedly
    const startupCleaned = applyAutoClearPolicy(
      restored.jobs,
      mergedSettings.cleanupPolicy,
      Date.now()
    );
    const nextSelected =
      restored.selectedJobId && startupCleaned.jobs.some((j) => j.id === restored.selectedJobId)
        ? restored.selectedJobId
        : startupCleaned.jobs[0]?.id ?? null;

    return {
      settings: mergedSettings,
      jobs: startupCleaned.jobs,
      selectedJobId: nextSelected,
      customPresets: restored.customPresets ?? [],
      watchFolderRules: restored.watchFolderRules ?? [],
    };
  }
  return {
    settings: DEFAULT_SETTINGS,
    jobs: [],
    selectedJobId: null,
    customPresets: [],
    watchFolderRules: [],
  };
}

export default function App() {
  const adapter = useMemo(() => getRuntimeAdapter(), []);
  const initial = useMemo(() => getInitialWorkbenchState(), []);
  const [mode, setMode] = useState<AppMode>('novice');
  const [workspaceTab, setWorkspaceTab] = useState<WorkspaceTab>('converter');
  const [settings, setSettings] = useState<WorkbenchSettings>(initial.settings);
  const [jobs, setJobs] = useState<ConversionJobState[]>(initial.jobs);
  const [selectedJobId, setSelectedJobId] = useState<string | null>(initial.selectedJobId);
  const [customPresets, setCustomPresets] = useState<CustomUserPreset[]>(initial.customPresets);
  const [watchFolderRules, setWatchFolderRules] = useState<WatchFolderRule[]>(
    initial.watchFolderRules
  );
  const [defaultPresetId, setDefaultPresetId] = useState<PresetId>('best-universal-video');

  // Modals & transient feedback
  const [exportOpen, setExportOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [pendingReset, setPendingReset] = useState<{
    jobId: string;
    targetPresetId: PresetId;
  } | null>(null);
  const [pendingDelete, setPendingDelete] = useState<PendingDeleteState | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // Store browser-uploaded raw File instances & image preview URLs outside JSON AST
  const rawFilesRef = useRef<Record<string, File>>({});
  const [filePreviewUrls, setFilePreviewUrls] = useState<Record<string, string>>({});
  const filePreviewUrlsRef = useRef<Record<string, string>>({});
  filePreviewUrlsRef.current = filePreviewUrls;

  const storageSummary = useMemo(() => getBatchStorageSummary(jobs), [jobs]);

  const buildCleanupHooks = useCallback((): CleanupExecutionHooks => {
    return {
      revokeObjectUrl: (url) => {
        try {
          URL.revokeObjectURL(url);
        } catch {
          // ignore
        }
      },
      releaseMemoryFile: (jobId) => {
        delete rawFilesRef.current[jobId];
        const preview = filePreviewUrlsRef.current[jobId];
        if (preview) {
          try {
            URL.revokeObjectURL(preview);
          } catch {
            // ignore
          }
          setFilePreviewUrls((prev) => {
            if (!(jobId in prev)) return prev;
            const next = { ...prev };
            delete next[jobId];
            return next;
          });
        }
      },
      deleteStagedRef: (ref, job) => {
        if (ref.objectUrl) {
          try {
            URL.revokeObjectURL(ref.objectUrl);
          } catch {
            // ignore
          }
        }
        if (ref.backend === 'memory-file') {
          delete rawFilesRef.current[job.id];
        }
      },
    };
  }, []);

  const showNotice = useCallback((msg: string) => {
    setToastMessage(msg);
  }, []);

  useEffect(() => {
    if (!toastMessage) return;
    const t = window.setTimeout(() => setToastMessage(null), 3200);
    return () => window.clearTimeout(t);
  }, [toastMessage]);

  // Persist queue, settings, custom presets & watch rules safely to localStorage (v2.0.0)
  useEffect(() => {
    savePersistedWorkbench({
      schemaVersion: '2.0.0',
      settings,
      jobs,
      selectedJobId,
      customPresets,
      watchFolderRules,
    });
  }, [settings, jobs, selectedJobId, customPresets, watchFolderRules]);

  // Reset scroll to top on view/mode transitions so headings are never clipped under sticky header
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, [mode, workspaceTab]);

  // Cleanup preview object URLs on unmount
  useEffect(() => {
    return () => {
      Object.values(filePreviewUrlsRef.current).forEach((url) => URL.revokeObjectURL(url));
    };
  }, []);

  // Auto-clear & auto-cleanup policy engine (runs safely without disturbing active jobs)
  useEffect(() => {
    const policy = settings.cleanupPolicy;
    if (
      jobs.length === 0 ||
      (!policy.autoClearCompleted && !policy.autoClearFailed && !policy.autoCleanupTempFiles)
    ) {
      return;
    }

    const runCleanupTick = () => {
      setJobs((prevJobs) => {
        const res = applyAutoClearPolicy(prevJobs, policy, Date.now(), buildCleanupHooks());
        const clearedCount = res.clearedCompletedIds.length + res.clearedFailedIds.length;
        if (clearedCount === 0 && res.purgedRefs.length === 0) {
          return prevJobs;
        }
        if (selectedJobId && !res.jobs.some((j) => j.id === selectedJobId)) {
          setSelectedJobId(res.jobs[0]?.id ?? null);
        }
        if (clearedCount > 0) {
          showNotice(
            `Auto-cleared ${clearedCount} finished ${clearedCount === 1 ? 'job' : 'jobs'}`
          );
        } else if (res.purgedRefs.length > 0 && res.freedBytes > 0) {
          showNotice(`Auto-cleaned ${formatBytes(res.freedBytes)} of temporary staged files`);
        }
        return res.jobs;
      });
    };

    const timer = window.setInterval(runCleanupTick, 2000);
    return () => window.clearInterval(timer);
  }, [jobs.length, settings.cleanupPolicy, buildCleanupHooks, selectedJobId, showNotice]);

  // Multi-stage DAG execution loop powered by ConversionEngineAdapter
  const activeExecutionCount = useMemo(
    () => jobs.filter((j) => j.status === 'Processing' || j.status === 'Analyzing').length,
    [jobs]
  );

  useEffect(() => {
    if (activeExecutionCount === 0) return;

    const timer = window.setInterval(() => {
      setJobs((prevJobs) => {
        const completedIds = new Set(
          prevJobs.filter((j) => j.status === 'Completed').map((j) => j.id)
        );
        let runningNow = prevJobs.filter(
          (j) => j.status === 'Processing' || j.status === 'Analyzing'
        ).length;

        return prevJobs.map((job) => {
          if (job.status === 'Analyzing' || job.status === 'Processing') {
            return adapter.tickJob(job, completedIds);
          }

          if (job.status === 'Pending' && runningNow < settings.maxConcurrentJobs) {
            if (job.dag.dependsOnJobId && !completedIds.has(job.dag.dependsOnJobId)) {
              return job;
            }
            const hasActiveSiblings = prevJobs.some(
              (s) => s.status === 'Processing' || s.status === 'Analyzing'
            );
            if (hasActiveSiblings) {
              runningNow++;
              return {
                ...job,
                status: 'Analyzing',
                telemetry: {
                  ...job.telemetry,
                  startedAt: Date.now(),
                  activeStageId:
                    job.source.kind === 'url-stream' ? 'stage-download' : 'stage-ingest',
                  activeStageLabel:
                    job.source.kind === 'url-stream' ? 'Download Stream' : 'Ingest & Probe',
                  logs: appendJobLog(
                    job.telemetry.logs,
                    'info',
                    'Promoted from queue to active worker slot.'
                  ),
                },
              };
            }
          }

          return job;
        });
      });
    }, 350);

    return () => window.clearInterval(timer);
  }, [activeExecutionCount, adapter, settings.maxConcurrentJobs]);

  // Ingest real browser files
  const handleAddFiles = useCallback(
    async (fileList: FileList | File[]) => {
      const files = Array.from(fileList);
      if (files.length === 0) return;

      const created: ConversionJobState[] = [];
      const newPreviews: Record<string, string> = {};

      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        const probe = await adapter.probeLocalFile(file);
        const presetId =
          probe.mediaKind === 'video'
            ? defaultPresetId === 'url-media-downloader'
              ? 'best-universal-video'
              : defaultPresetId
            : recommendPresetForMedia(probe);
        const id = `job-${Date.now()}-${i}`;
        const tone: ConversionJobState['thumbnailTone'] =
          probe.mediaKind === 'audio'
            ? 'audio'
            : probe.mediaKind === 'image' ||
              probe.mediaKind === 'document' ||
              probe.mediaKind === 'subtitle'
            ? 'document'
            : THUMB_TONES[i % THUMB_TONES.length];

        const job = createJobFromProbe(
          id,
          file.name,
          probe,
          presetId,
          tone,
          settings.defaultHwAccel,
          settings.destinationDir,
          true
        );

        rawFilesRef.current[id] = file;
        if (probe.mediaKind === 'image') {
          const previewUrl = URL.createObjectURL(file);
          newPreviews[id] = previewUrl;
          if (job.stagedMedia && job.stagedMedia.length > 0) {
            job.stagedMedia[0] = { ...job.stagedMedia[0], objectUrl: previewUrl };
          }
        }
        created.push(job);
      }

      if (Object.keys(newPreviews).length > 0) {
        setFilePreviewUrls((prev) => ({ ...prev, ...newPreviews }));
      }
      setJobs((prev) => [...created, ...prev]);
      setSelectedJobId(created[0].id);
      showNotice(
        `Ingested ${created.length} local ${created.length === 1 ? 'file' : 'files'} with pre-flight inspection`
      );
    },
    [adapter, defaultPresetId, settings.defaultHwAccel, settings.destinationDir, showNotice]
  );

  // Ingest single, batch, or playlist media URLs into the unified queue via adapter
  const handleAddUrls = useCallback(
    async (rawUrls: string, options: Partial<DownloadSpec>) => {
      const { entries, invalidLines } = await adapter.inspectUrl(rawUrls);
      if (entries.length === 0) {
        showNotice('Enter at least one valid http:// or https:// media URL');
        return;
      }

      const presetForUrl: PresetId =
        defaultPresetId === 'image-batch-convert' ? 'url-media-downloader' : defaultPresetId;

      const created = entries.map((entry, idx) =>
        createJobFromUrl(
          `url-${Date.now()}-${idx}`,
          entry,
          presetForUrl === 'best-universal-video' ? 'url-media-downloader' : presetForUrl,
          options,
          settings.defaultHwAccel,
          settings.destinationDir
        )
      );

      setJobs((prev) => [...created, ...prev]);
      setSelectedJobId(created[0].id);
      showNotice(
        `Queued ${created.length} URL ${created.length === 1 ? 'stream' : 'streams'}${
          invalidLines.length > 0 ? ` (${invalidLines.length} invalid skipped)` : ''
        }`
      );
    },
    [adapter, defaultPresetId, settings.defaultHwAccel, settings.destinationDir, showNotice]
  );

  // Novice preset selection (non-destructive check if Custom Pro overrides exist)
  const handleSelectPreset = useCallback(
    (jobId: string, presetId: PresetId) => {
      const target = jobs.find((j) => j.id === jobId);
      if (!target) return;

      if (target.presetStatus === 'custom-pro') {
        setPendingReset({ jobId, targetPresetId: presetId });
        return;
      }

      setJobs((prev) =>
        prev.map((j) =>
          j.id === jobId
            ? applyPresetToJob(j, presetId, settings.defaultHwAccel, settings.outputNamingPattern)
            : j
        )
      );
    },
    [jobs, settings.defaultHwAccel, settings.outputNamingPattern]
  );

  const handleApplyPresetToAll = useCallback(
    (presetId: PresetId) => {
      setJobs((prev) =>
        prev.map((j) =>
          applyPresetToJob(j, presetId, settings.defaultHwAccel, settings.outputNamingPattern)
        )
      );
      showNotice(`Applied "${presetId}" preset to all queued items`);
    },
    [settings.defaultHwAccel, settings.outputNamingPattern, showNotice]
  );

  const handleRequestResetPreset = useCallback(
    (jobId: string) => {
      const target = jobs.find((j) => j.id === jobId);
      if (!target) return;
      setPendingReset({ jobId, targetPresetId: target.basePresetId });
    },
    [jobs]
  );

  const confirmPresetReset = useCallback(() => {
    if (!pendingReset) return;
    setJobs((prev) =>
      prev.map((j) => {
        if (j.id !== pendingReset.jobId) return j;
        const reset = applyPresetToJob(
          j,
          pendingReset.targetPresetId,
          settings.defaultHwAccel,
          settings.outputNamingPattern
        );
        return {
          ...reset,
          telemetry: {
            ...reset.telemetry,
            logs: appendJobLog(
              reset.telemetry.logs,
              'info',
              `Reset custom Pro overrides back to preset "${pendingReset.targetPresetId}".`
            ),
          },
        };
      })
    );
    setPendingReset(null);
    showNotice('Restored clean preset parameters and cleared custom Pro overrides');
  }, [pendingReset, settings.defaultHwAccel, settings.outputNamingPattern, showNotice]);

  // Pro Mode granular AST update with backward reconciliation
  const handleProEdit = useCallback(
    (jobId: string, updater: (draft: ConversionJobState) => ConversionJobState) => {
      setJobs((prev) =>
        prev.map((j) =>
          j.id === jobId
            ? updateJobWithProEdit(
                j,
                updater,
                settings.defaultHwAccel,
                settings.outputNamingPattern
              )
            : j
        )
      );
    },
    [settings.defaultHwAccel, settings.outputNamingPattern]
  );

  const handleQuickContainerChange = useCallback(
    (jobId: string, container: ContainerFormat) => {
      handleProEdit(jobId, (d) => ({ ...d, container }));
    },
    [handleProEdit]
  );

  const handleApplyValidationFix = useCallback(
    (jobId: string, issueId: string) => {
      handleProEdit(jobId, (d) => {
        const fixed = applyValidationFix(d, issueId);
        return {
          ...fixed,
          telemetry: {
            ...fixed.telemetry,
            logs: appendJobLog(
              fixed.telemetry.logs,
              'info',
              `Applied pre-flight compatibility fix (${issueId}).`
            ),
          },
        };
      });
      showNotice('Applied pre-flight compatibility fix');
    },
    [handleProEdit, showNotice]
  );

  // Batch & Job Lifecycle Controls
  const handleStartAll = useCallback(() => {
    let started = 0;
    setJobs((prev) => {
      const completedIds = new Set(prev.filter((j) => j.status === 'Completed').map((j) => j.id));
      let running = prev.filter((j) => j.status === 'Processing' || j.status === 'Analyzing').length;
      return prev.map((j) => {
        if (j.status === 'Completed') return j;
        if (j.status === 'Paused') {
          started++;
          running++;
          return {
            ...j,
            status: 'Processing',
            telemetry: {
              ...j.telemetry,
              activeStageLabel: 'Resuming pipeline',
              logs: appendJobLog(j.telemetry.logs, 'info', 'Resumed conversion pipeline.'),
            },
          };
        }
        if (
          (j.status === 'Pending' || j.status === 'Failed' || j.status === 'Cancelled') &&
          running < settings.maxConcurrentJobs
        ) {
          if (j.dag.dependsOnJobId && !completedIds.has(j.dag.dependsOnJobId)) {
            return { ...j, status: 'Pending' };
          }
          started++;
          running++;
          void adapter.enqueueJob(j);
          return {
            ...j,
            status: 'Analyzing',
            telemetry: {
              ...j.telemetry,
              progressPct: 0,
              errorMessage: null,
              startedAt: Date.now(),
              activeStageId: j.source.kind === 'url-stream' ? 'stage-download' : 'stage-ingest',
              activeStageLabel:
                j.source.kind === 'url-stream' ? 'Download Stream' : 'Ingest & Probe',
              logs: appendJobLog(
                j.telemetry.logs,
                'info',
                'Started pre-flight validation & DAG execution.'
              ),
            },
          };
        }
        return j;
      });
    });
    if (started > 0) showNotice(`Started batch execution (${started} active)`);
  }, [adapter, settings.maxConcurrentJobs, showNotice]);

  const handlePauseAll = useCallback(() => {
    setJobs((prev) =>
      prev.map((j) =>
        j.status === 'Processing' || j.status === 'Analyzing'
          ? {
              ...j,
              status: 'Paused',
              telemetry: {
                ...j.telemetry,
                activeStageLabel: 'Paused by user',
                logs: appendJobLog(j.telemetry.logs, 'warn', 'Paused by user.'),
              },
            }
          : j
      )
    );
    showNotice('Paused active batch jobs');
  }, [showNotice]);

  const executeDeleteJobs = useCallback(
    (jobIds: string[], deleteMode: DeleteMode) => {
      if (jobIds.length === 0) return;
      const hooks = buildCleanupHooks();
      // Always revoke preview URLs for removed jobs even in history-only mode
      for (const id of jobIds) {
        const preview = filePreviewUrlsRef.current[id];
        if (preview) {
          hooks.revokeObjectUrl?.(preview);
        }
      }
      setFilePreviewUrls((prev) => {
        const next = { ...prev };
        let changed = false;
        for (const id of jobIds) {
          if (id in next) {
            delete next[id];
            changed = true;
          }
        }
        return changed ? next : prev;
      });

      let removedJobs: ConversionJobState[] = [];
      let freedBytes = 0;
      setJobs((prev) => {
        const res = deleteJobsWithMode(prev, jobIds, deleteMode, hooks);
        removedJobs = res.removedJobs;
        freedBytes = res.freedBytes;
        if (selectedJobId && !res.remainingJobs.some((j) => j.id === selectedJobId)) {
          setSelectedJobId(res.remainingJobs[0]?.id ?? null);
        }
        return res.remainingJobs;
      });

      // Route actual staged/native file cleanup through the active ConversionEngineAdapter
      for (const removed of removedJobs) {
        void adapter.deleteJob(removed, deleteMode, hooks);
      }

      const removedCount = removedJobs.length;
      if (removedCount > 0) {
        if (deleteMode === 'history-and-file') {
          showNotice(
            `Deleted ${removedCount} ${removedCount === 1 ? 'item' : 'items'} and removed staged files (${formatBytes(freedBytes)} freed)`
          );
        } else {
          showNotice(
            `Removed ${removedCount} ${removedCount === 1 ? 'item' : 'items'} from list (history only)`
          );
        }
      }
    },
    [adapter, buildCleanupHooks, selectedJobId, showNotice]
  );

  const handleClearCompleted = useCallback(() => {
    const modeForClear: DeleteMode = settings.cleanupPolicy.retainOutputs
      ? 'history-only'
      : 'history-and-file';
    const hooks = buildCleanupHooks();
    let removedJobs: ConversionJobState[] = [];
    setJobs((prev) => {
      const res = clearJobsByStatus(prev, ['Completed'], modeForClear, hooks);
      removedJobs = res.removedJobs;
      if (selectedJobId && !res.remainingJobs.some((j) => j.id === selectedJobId)) {
        setSelectedJobId(res.remainingJobs[0]?.id ?? null);
      }
      return res.remainingJobs;
    });
    for (const removed of removedJobs) {
      void adapter.deleteJob(removed, modeForClear, hooks);
    }
    if (removedJobs.length > 0) {
      showNotice(
        `Cleared ${removedJobs.length} completed ${removedJobs.length === 1 ? 'job' : 'jobs'} (${
          modeForClear === 'history-only' ? 'outputs retained' : 'including staged files'
        })`
      );
    }
  }, [adapter, buildCleanupHooks, selectedJobId, settings.cleanupPolicy.retainOutputs, showNotice]);

  const handleClearFailed = useCallback(() => {
    const hooks = buildCleanupHooks();
    let removedJobs: ConversionJobState[] = [];
    setJobs((prev) => {
      const res = clearJobsByStatus(prev, ['Failed', 'Cancelled'], 'history-only', hooks);
      removedJobs = res.removedJobs;
      if (selectedJobId && !res.remainingJobs.some((j) => j.id === selectedJobId)) {
        setSelectedJobId(res.remainingJobs[0]?.id ?? null);
      }
      return res.remainingJobs;
    });
    for (const removed of removedJobs) {
      void adapter.deleteJob(removed, 'history-only', hooks);
    }
    if (removedJobs.length > 0) {
      showNotice(
        `Cleared ${removedJobs.length} failed/cancelled ${removedJobs.length === 1 ? 'job' : 'jobs'}`
      );
    }
  }, [adapter, buildCleanupHooks, selectedJobId, showNotice]);

  const handlePurgeTempCache = useCallback(async () => {
    const hooks = buildCleanupHooks();
    const res = await adapter.purgeTempStorage(jobs, settings.cleanupPolicy, hooks, {
      forceAllNonActiveTemp: true,
    });
    setJobs(res.jobs);
    if (res.purgedRefs.length > 0) {
      showNotice(
        `Purged ${res.purgedRefs.length} temporary cached ${
          res.purgedRefs.length === 1 ? 'file' : 'files'
        } (${formatBytes(res.freedBytes)} freed)`
      );
    } else {
      showNotice('No idle temporary or cached files to purge');
    }
  }, [adapter, buildCleanupHooks, jobs, settings.cleanupPolicy, showNotice]);

  const handleClearQueue = useCallback(() => {
    if (jobs.length === 0) return;
    const summary = getBatchStorageSummary(jobs);
    const hasActive = jobs.some(isJobActive);
    if (summary.deletableJobCount > 0 || hasActive) {
      setPendingDelete({
        jobIds: jobs.map((j) => j.id),
        mode: 'choose',
        title: `Clear All ${jobs.length} Queue Items?`,
        description: `Choose whether to remove all ${jobs.length} entries from your queue history only, or also delete ${formatBytes(summary.totalBytes)} of staged browser/cache/output files.`,
        confirmLabel: 'Remove & Delete Stored Files',
        secondaryLabel: 'Remove from List (History Only)',
        showScopeNotice: true,
      });
      return;
    }
    executeDeleteJobs(
      jobs.map((j) => j.id),
      'history-only'
    );
  }, [executeDeleteJobs, jobs]);

  const handleToggleJobRun = useCallback(
    (jobId: string) => {
      setJobs((prev) =>
        prev.map((j) => {
          if (j.id !== jobId) return j;
          if (j.status === 'Processing' || j.status === 'Analyzing') {
            return {
              ...j,
              status: 'Paused',
              telemetry: {
                ...j.telemetry,
                activeStageLabel: 'Paused',
                logs: appendJobLog(j.telemetry.logs, 'warn', 'Paused by user.'),
              },
            };
          }
          if (j.status === 'Paused') {
            void adapter.enqueueJob(j);
            return {
              ...j,
              status: 'Processing',
              telemetry: {
                ...j.telemetry,
                activeStageLabel: 'Resuming',
                logs: appendJobLog(j.telemetry.logs, 'info', 'Resumed by user.'),
              },
            };
          }
          void adapter.enqueueJob(j);
          return {
            ...j,
            status: 'Analyzing',
            telemetry: {
              ...j.telemetry,
              progressPct: 0,
              errorMessage: null,
              startedAt: Date.now(),
              activeStageId: j.source.kind === 'url-stream' ? 'stage-download' : 'stage-ingest',
              activeStageLabel:
                j.source.kind === 'url-stream' ? 'Download Stream' : 'Ingest & Probe',
              logs: appendJobLog(j.telemetry.logs, 'info', 'Started job execution.'),
            },
          };
        })
      );
    },
    [adapter]
  );

  const handleRetryJob = useCallback(
    (jobId: string) => {
      setJobs((prev) =>
        prev.map((j) => {
          if (j.id !== jobId) return j;
          void adapter.enqueueJob(j);
          return {
            ...j,
            status: 'Analyzing',
            telemetry: {
              ...j.telemetry,
              progressPct: 0,
              ewmaSpeedX: 0,
              ewmaFps: 0,
              etaSeconds: null,
              processedBytes: 0,
              downloadSpeedMbps: null,
              errorMessage: null,
              startedAt: Date.now(),
              completedAt: null,
              activeStageId:
                j.source.kind === 'url-stream' ? 'stage-download' : 'stage-ingest',
              activeStageLabel: 'Retrying pre-flight probe',
              logs: appendJobLog(j.telemetry.logs, 'info', 'Retrying failed/cancelled job.'),
            },
          };
        })
      );
      showNotice('Retrying job execution');
    },
    [adapter, showNotice]
  );

  const handleMoveJobToTop = useCallback((jobId: string) => {
    setJobs((prev) => {
      const idx = prev.findIndex((j) => j.id === jobId);
      if (idx <= 0) return prev;
      const next = [...prev];
      const [item] = next.splice(idx, 1);
      next.unshift(item);
      return next;
    });
  }, []);

  const handleReorderJobs = useCallback((fromIndex: number, toIndex: number) => {
    setJobs((prev) => {
      if (
        fromIndex < 0 ||
        toIndex < 0 ||
        fromIndex >= prev.length ||
        toIndex >= prev.length ||
        fromIndex === toIndex
      ) {
        return prev;
      }
      const next = [...prev];
      const [moved] = next.splice(fromIndex, 1);
      next.splice(toIndex, 0, moved);
      return next;
    });
  }, []);

  const handleCancelJob = useCallback(
    (jobId: string) => {
      void adapter.cancelJob(jobId);
      setJobs((prev) => cancelJobsById(prev, [jobId]));
      showNotice('Cancelled active job');
    },
    [adapter, showNotice]
  );

  const handleDuplicateJob = useCallback(
    (jobId: string) => {
      const target = jobs.find((j) => j.id === jobId);
      if (!target) return;
      const newId = `job-dup-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
      const dup = duplicateJob(target, newId);
      if (rawFilesRef.current[jobId]) {
        rawFilesRef.current[newId] = rawFilesRef.current[jobId];
      }
      setJobs((prev) => {
        const idx = prev.findIndex((j) => j.id === jobId);
        const next = [...prev];
        next.splice(idx >= 0 ? idx + 1 : 0, 0, dup);
        return next;
      });
      setSelectedJobId(newId);
      showNotice(`Duplicated "${target.filename}"`);
    },
    [jobs, showNotice]
  );

  const handleRequestDeleteJob = useCallback(
    (jobId: string, preferredMode?: DeleteMode) => {
      const target = jobs.find((j) => j.id === jobId);
      if (!target) return;

      // In-flight job: first cancel cleanly unless explicitly deleting
      if (isJobActive(target) && !preferredMode) {
        void adapter.cancelJob(jobId);
        setJobs((prev) => cancelJobsById(prev, [jobId]));
        showNotice(`Cancelled active job "${target.filename}"`);
        return;
      }

      if (preferredMode === 'history-only' && !isJobActive(target)) {
        executeDeleteJobs([jobId], 'history-only');
        return;
      }

      const staged = getJobStagedSummary(target);
      if (staged.hasDeletableStoredMedia || isJobActive(target)) {
        setPendingDelete({
          jobIds: [jobId],
          mode: preferredMode === 'history-and-file' ? 'history-and-file' : 'choose',
          title: `Delete "${target.filename}"?`,
          description:
            staged.totalBytes > 0
              ? `Tracked storage: ${formatBytes(staged.totalBytes)} (${staged.scopeLabel}). Choose whether to remove this entry from the list only or also delete its stored/staged files.`
              : `This item has active/staged media (${staged.scopeLabel}). Choose how you want to remove it.`,
          confirmLabel: 'Remove & Delete Stored File',
          secondaryLabel: 'Remove from List (History Only)',
          showScopeNotice: true,
        });
        return;
      }

      executeDeleteJobs([jobId], 'history-only');
    },
    [executeDeleteJobs, jobs, showNotice]
  );

  const handleSetJobDependency = useCallback(
    (jobId: string, dependsOnJobId: string | null) => {
      setJobs((prev) => {
        if (wouldCreateDependencyCycle(prev, jobId, dependsOnJobId)) {
          showNotice('Blocked circular dependency in DAG workflow');
          return prev;
        }
        return prev.map((j) =>
          j.id === jobId ? { ...j, dag: { ...j.dag, dependsOnJobId } } : j
        );
      });
    },
    [showNotice]
  );

  const handleUpdateJobDagNodes = useCallback(
    (jobId: string, nodes: DagPipelineNode[]) => {
      handleProEdit(jobId, (d) => ({ ...d, dag: { ...d.dag, nodes } }));
    },
    [handleProEdit]
  );

  const handleDownloadJob = useCallback(
    async (jobId: string) => {
      const target = jobs.find((j) => j.id === jobId);
      if (!target) return;
      const res = await adapter.exportJobOutput(target, rawFilesRef.current[jobId]);
      const modeText =
        res.mode === 'cli-script'
          ? 'executable .ntk.sh pipeline script'
          : res.mode === 'native-binary'
          ? 'native runtime output'
          : 'browser-native converted output';
      showNotice(`Exported ${res.filename} (${modeText})`);
    },
    [adapter, jobs, showNotice]
  );

  // Bulk queue selection & automation handlers
  const handleBulkApplyPreset = useCallback(
    (jobIds: string[], presetId: PresetId) => {
      const idSet = new Set(jobIds);
      setJobs((prev) =>
        prev.map((j) =>
          idSet.has(j.id)
            ? applyPresetToJob(j, presetId, settings.defaultHwAccel, settings.outputNamingPattern)
            : j
        )
      );
      showNotice(`Applied preset "${presetId}" to ${jobIds.length} selected items`);
    },
    [settings.defaultHwAccel, settings.outputNamingPattern, showNotice]
  );

  const handleBulkApplyHwAccel = useCallback(
    (jobIds: string[], hwAccel: HwAccelMode) => {
      const idSet = new Set(jobIds);
      setJobs((prev) =>
        prev.map((j) =>
          idSet.has(j.id)
            ? updateJobWithProEdit(
                j,
                (d) => ({ ...d, video: { ...d.video, hwAccel } }),
                settings.defaultHwAccel,
                settings.outputNamingPattern
              )
            : j
        )
      );
      showNotice(`Applied ${hwAccel.toUpperCase()} hardware setting to ${jobIds.length} selected items`);
    },
    [settings.defaultHwAccel, settings.outputNamingPattern, showNotice]
  );

  const handleBulkRetryJobs = useCallback(
    (jobIds: string[]) => {
      let count = 0;
      setJobs((prev) => {
        const res = retryJobsById(prev, jobIds);
        count = res.retriedCount;
        return res.jobs;
      });
      if (count > 0) {
        showNotice(`Retrying ${count} selected ${count === 1 ? 'job' : 'jobs'}`);
      } else {
        showNotice('Selected jobs are already running');
      }
    },
    [showNotice]
  );

  const handleBulkDeleteJobs = useCallback(
    (jobIds: string[], deleteMode: DeleteMode) => {
      if (jobIds.length === 0) return;
      const targets = jobs.filter((j) => jobIds.includes(j.id));
      const hasActive = targets.some(isJobActive);
      const summary = getBatchStorageSummary(targets);

      if (deleteMode === 'history-and-file' || hasActive) {
        setPendingDelete({
          jobIds,
          mode: deleteMode,
          title:
            deleteMode === 'history-and-file'
              ? `Delete ${targets.length} Items + Stored Files?`
              : `Remove ${targets.length} Items (Includes Active Job)?`,
          description:
            deleteMode === 'history-and-file'
              ? `This will remove ${targets.length} selected entries and delete ${formatBytes(summary.totalBytes)} of tracked staged/cached/output media.`
              : `${targets.length} selected items include an active conversion. Removing them will stop execution and remove their queue entries.`,
          confirmLabel:
            deleteMode === 'history-and-file'
              ? 'Delete History + Stored Files'
              : 'Remove Selected',
          secondaryLabel:
            deleteMode === 'history-and-file' ? 'Delete History Only' : undefined,
          showScopeNotice: deleteMode === 'history-and-file',
        });
        return;
      }

      executeDeleteJobs(jobIds, 'history-only');
    },
    [executeDeleteJobs, jobs]
  );

  const handleSaveCustomPreset = useCallback(
    (name: string, description: string) => {
      const target = jobs.find((j) => j.id === selectedJobId) ?? jobs[0];
      if (!target) return;
      const created = createCustomPresetFromJob(target, name, description);
      setCustomPresets((prev) => [created, ...prev]);
      showNotice(`Saved custom preset "${created.name}"`);
    },
    [jobs, selectedJobId, showNotice]
  );

  const handleApplyCustomPreset = useCallback(
    (presetId: string) => {
      const preset = customPresets.find((p) => p.id === presetId);
      const targetId = selectedJobId ?? jobs[0]?.id;
      if (!preset || !targetId) return;
      setJobs((prev) =>
        prev.map((j) =>
          j.id === targetId
            ? applyCustomPresetToJob(
                j,
                preset,
                settings.defaultHwAccel,
                settings.outputNamingPattern
              )
            : j
        )
      );
      showNotice(`Applied custom preset "${preset.name}"`);
    },
    [customPresets, jobs, selectedJobId, settings.defaultHwAccel, settings.outputNamingPattern, showNotice]
  );

  const handleDeleteCustomPreset = useCallback(
    (presetId: string) => {
      setCustomPresets((prev) => prev.filter((p) => p.id !== presetId));
      showNotice('Deleted custom preset');
    },
    [showNotice]
  );

  const handleExportCustomPresets = useCallback(() => {
    const json = exportCustomPresetsJson(customPresets);
    triggerBlobDownload(
      new Blob([json], { type: 'application/json;charset=utf-8' }),
      'ntk_custom_presets_v2.json'
    );
    showNotice(`Exported ${customPresets.length} custom presets`);
  }, [customPresets, showNotice]);

  const handleImportCustomPresets = useCallback(
    (rawJson: string) => {
      try {
        const imported = importCustomPresetsJson(rawJson);
        if (imported.length === 0) {
          showNotice('No valid custom presets found in JSON file');
          return;
        }
        setCustomPresets((prev) => [...imported, ...prev]);
        showNotice(`Imported ${imported.length} custom presets`);
      } catch {
        showNotice('Could not parse custom presets JSON');
      }
    },
    [showNotice]
  );

  const handleAddWatchRule = useCallback(
    (rule: Omit<WatchFolderRule, 'id'>) => {
      const created: WatchFolderRule = {
        ...rule,
        id: `watch-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      };
      setWatchFolderRules((prev) => [created, ...prev]);
      void adapter.registerWatchFolder(created);
      showNotice(`Added watch-folder rule "${created.name}"`);
    },
    [adapter, showNotice]
  );

  const handleToggleWatchRule = useCallback(
    (ruleId: string) => {
      setWatchFolderRules((prev) =>
        prev.map((r) => {
          if (r.id !== ruleId) return r;
          const next = { ...r, enabled: !r.enabled };
          if (next.enabled) {
            void adapter.registerWatchFolder(next);
          } else {
            void adapter.unregisterWatchFolder(next.id);
          }
          return next;
        })
      );
    },
    [adapter]
  );

  const handleDeleteWatchRule = useCallback(
    (ruleId: string) => {
      setWatchFolderRules((prev) => prev.filter((r) => r.id !== ruleId));
      void adapter.unregisterWatchFolder(ruleId);
      showNotice('Removed watch-folder rule');
    },
    [adapter, showNotice]
  );

  const pendingResetJob = useMemo(
    () => (pendingReset ? jobs.find((j) => j.id === pendingReset.jobId) ?? null : null),
    [jobs, pendingReset]
  );

  return (
    <div className="min-h-screen flex flex-col bg-[#151922] text-[#e6edf5]">
      <HeaderBar
        mode={mode}
        onModeChange={(nextMode) => {
          setMode(nextMode);
          setWorkspaceTab('converter');
        }}
        workspaceTab={workspaceTab}
        onWorkspaceTabChange={setWorkspaceTab}
        onOpenExport={() => setExportOpen(true)}
        onOpenSettings={() => setSettingsOpen(true)}
        activeJobCount={jobs.length}
        runtimeLabel={adapter.capabilities.label}
      />

      <main className="flex-1 w-full max-w-[1440px] mx-auto px-4 sm:px-6 py-6">
        {workspaceTab === 'dag' ? (
          <DagOrchestratorView
            jobs={jobs}
            selectedJobId={selectedJobId}
            onSelectJob={setSelectedJobId}
            onReorderJobs={handleReorderJobs}
            onSetJobDependency={handleSetJobDependency}
            onUpdateJobDagNodes={handleUpdateJobDagNodes}
            onBackToConverter={() => setWorkspaceTab('converter')}
          />
        ) : mode === 'novice' ? (
          <NoviceWorkspace
            jobs={jobs}
            selectedJobId={selectedJobId}
            defaultPresetId={defaultPresetId}
            onSelectDefaultPreset={setDefaultPresetId}
            onSelectJob={setSelectedJobId}
            onAddFiles={handleAddFiles}
            onAddUrls={handleAddUrls}
            onSelectPreset={handleSelectPreset}
            onApplyPresetToAll={handleApplyPresetToAll}
            onProEdit={handleProEdit}
            onRequestResetPreset={handleRequestResetPreset}
            onSwitchToPro={() => setMode('pro')}
            onQuickContainerChange={handleQuickContainerChange}
            onApplyValidationFix={handleApplyValidationFix}
            onStartAll={handleStartAll}
            onPauseAll={handlePauseAll}
            onClearCompleted={handleClearCompleted}
            onClearFailed={handleClearFailed}
            onToggleJobRun={handleToggleJobRun}
            onMoveJobToTop={handleMoveJobToTop}
            onCancelOrRemoveJob={handleRequestDeleteJob}
            onRetryJob={handleRetryJob}
            onDownloadJob={handleDownloadJob}
            autoCleanupTempFiles={settings.cleanupPolicy.autoCleanupTempFiles}
            onToggleAutoCleanupTempFiles={(enabled) => {
              setSettings((prev) => ({
                ...prev,
                cleanupPolicy: { ...prev.cleanupPolicy, autoCleanupTempFiles: enabled },
              }));
              showNotice(
                enabled
                  ? 'Auto-Clean Temp Files enabled'
                  : 'Auto-Clean Temp Files paused'
              );
            }}
            filePreviewUrls={filePreviewUrls}
            adapter={adapter}
          />
        ) : (
          <ProWorkspace
            jobs={jobs}
            selectedJobId={selectedJobId}
            phase2TargetOs={settings.phase2TargetOs}
            customPresets={customPresets}
            watchFolderRules={watchFolderRules}
            storageSummary={storageSummary}
            onSelectJob={setSelectedJobId}
            onProEdit={handleProEdit}
            onRequestResetPreset={handleRequestResetPreset}
            onApplyValidationFix={handleApplyValidationFix}
            onAddFiles={handleAddFiles}
            onAddUrls={handleAddUrls}
            onClearQueue={handleClearQueue}
            onClearCompleted={handleClearCompleted}
            onClearFailed={handleClearFailed}
            onPurgeTempCache={handlePurgeTempCache}
            onStartAll={handleStartAll}
            onPauseAll={handlePauseAll}
            onReorderJobs={handleReorderJobs}
            onOpenExportModal={() => setExportOpen(true)}
            onOpenDagView={() => setWorkspaceTab('dag')}
            onDownloadJob={handleDownloadJob}
            onRetryJob={handleRetryJob}
            onCancelJob={handleCancelJob}
            onDuplicateJob={handleDuplicateJob}
            onRequestDeleteJob={handleRequestDeleteJob}
            onBulkApplyPreset={handleBulkApplyPreset}
            onBulkApplyHwAccel={handleBulkApplyHwAccel}
            onBulkRetryJobs={handleBulkRetryJobs}
            onBulkDeleteJobs={handleBulkDeleteJobs}
            onSaveCustomPreset={handleSaveCustomPreset}
            onApplyCustomPreset={handleApplyCustomPreset}
            onDeleteCustomPreset={handleDeleteCustomPreset}
            onExportCustomPresets={handleExportCustomPresets}
            onImportCustomPresets={handleImportCustomPresets}
            onAddWatchRule={handleAddWatchRule}
            onToggleWatchRule={handleToggleWatchRule}
            onDeleteWatchRule={handleDeleteWatchRule}
            adapter={adapter}
          />
        )}
      </main>

      {/* Clean Quiet Footer */}
      <footer className="border-t border-[#242b3a] py-4 px-6 mt-auto">
        <div className="max-w-[1440px] mx-auto flex flex-wrap items-center justify-center gap-6 text-xs text-[#7f8ca3]">
          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            className="hover:text-[#e6edf5] transition-colors cursor-pointer"
          >
            Settings
          </button>
          <button
            type="button"
            onClick={() => setWorkspaceTab(workspaceTab === 'dag' ? 'converter' : 'dag')}
            className="hover:text-[#e6edf5] transition-colors cursor-pointer"
          >
            Workflow DAG
          </button>
          <button
            type="button"
            onClick={() => setExportOpen(true)}
            className="hover:text-[#e6edf5] transition-colors cursor-pointer"
          >
            AST &amp; Rust Spec (v2.0.0)
          </button>
        </div>
      </footer>

      {/* Toast Notification */}
      {toastMessage && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-5 right-5 z-40 px-4 py-2.5 rounded-lg bg-[#222938] border border-[#3d4a64] text-xs font-medium text-[#eef2f7] shadow-xl"
        >
          {toastMessage}
        </div>
      )}

      {/* Modals & Drawers */}
      <ExportSpecModal
        open={exportOpen}
        jobs={jobs}
        selectedJobId={selectedJobId}
        settings={settings}
        customPresets={customPresets}
        watchFolderRules={watchFolderRules}
        onClose={() => setExportOpen(false)}
      />

      <SettingsModal
        open={settingsOpen}
        settings={settings}
        storageSummary={storageSummary}
        deleteScopeNotice={adapter.capabilities.deleteScopeNotice}
        onChange={setSettings}
        onPurgeTempCache={() => {
          void handlePurgeTempCache();
        }}
        onClose={() => setSettingsOpen(false)}
      />

      <ConfirmDialog
        open={pendingReset !== null}
        title="Reset Custom Pro Settings?"
        description={
          pendingResetJob
            ? `Resetting "${pendingResetJob.filename}" to the "${pendingReset?.targetPresetId}" preset will discard custom overrides on ${pendingResetJob.customizedBranches.join(', ')}. Queue order and source media will remain intact.`
            : 'This will replace your custom Pro encoding overrides with the selected preset defaults.'
        }
        confirmLabel="Reset to Preset"
        onConfirm={confirmPresetReset}
        onCancel={() => setPendingReset(null)}
      />

      <ConfirmDialog
        open={pendingDelete !== null}
        variant="danger"
        title={pendingDelete?.title ?? 'Delete Item?'}
        description={pendingDelete?.description ?? ''}
        scopeNotice={
          pendingDelete?.showScopeNotice ? adapter.capabilities.deleteScopeNotice : undefined
        }
        confirmLabel={pendingDelete?.confirmLabel ?? 'Delete'}
        secondaryLabel={pendingDelete?.secondaryLabel}
        onSecondary={
          pendingDelete?.secondaryLabel
            ? () => {
                const ids = pendingDelete.jobIds;
                setPendingDelete(null);
                executeDeleteJobs(ids, 'history-only');
              }
            : undefined
        }
        onConfirm={() => {
          if (!pendingDelete) return;
          const ids = pendingDelete.jobIds;
          const resolvedMode: DeleteMode =
            pendingDelete.mode === 'history-only' ? 'history-only' : 'history-and-file';
          setPendingDelete(null);
          executeDeleteJobs(ids, resolvedMode);
        }}
        onCancel={() => setPendingDelete(null)}
      />
    </div>
  );
}
