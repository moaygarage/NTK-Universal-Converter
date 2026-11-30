import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  AppMode,
  ContainerFormat,
  ConversionJobState,
  CustomUserPreset,
  DagPipelineNode,
  DownloadSpec,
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
  parseMediaUrls,
  recommendPresetForMedia,
  updateJobWithProEdit,
} from './core/presets';
import { applyValidationFix, wouldCreateDependencyCycle } from './core/validator';
import { appendJobLog, browserPhase1Adapter } from './core/adapter';
import { loadPersistedWorkbench, savePersistedWorkbench } from './core/storage';
import { exportConvertedJob, probeUploadedFile, triggerBlobDownload } from './core/probe';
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
};

function getInitialWorkbenchState(): {
  settings: WorkbenchSettings;
  jobs: ConversionJobState[];
  selectedJobId: string | null;
  customPresets: CustomUserPreset[];
  watchFolderRules: WatchFolderRule[];
} {
  const restored = loadPersistedWorkbench();
  if (restored) {
    return {
      settings: { ...DEFAULT_SETTINGS, ...restored.settings },
      jobs: restored.jobs,
      selectedJobId: restored.selectedJobId,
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
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // Store browser-uploaded raw File instances & image preview URLs outside JSON AST
  const rawFilesRef = useRef<Record<string, File>>({});
  const [filePreviewUrls, setFilePreviewUrls] = useState<Record<string, string>>({});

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
      Object.values(filePreviewUrls).forEach((url) => URL.revokeObjectURL(url));
    };
  }, [filePreviewUrls]);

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
            return browserPhase1Adapter.tickJob(job, completedIds);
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
  }, [activeExecutionCount, settings.maxConcurrentJobs]);

  // Ingest real browser files
  const handleAddFiles = useCallback(
    async (fileList: FileList | File[]) => {
      const files = Array.from(fileList);
      if (files.length === 0) return;

      const created: ConversionJobState[] = [];
      const newPreviews: Record<string, string> = {};

      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        const probe = await probeUploadedFile(file);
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
          newPreviews[id] = URL.createObjectURL(file);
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
    [defaultPresetId, settings.defaultHwAccel, settings.destinationDir, showNotice]
  );

  // Ingest single, batch, or playlist media URLs into the unified queue
  const handleAddUrls = useCallback(
    (rawUrls: string, options: Partial<DownloadSpec>) => {
      const { entries, invalidLines } = parseMediaUrls(rawUrls);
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
    [defaultPresetId, settings.defaultHwAccel, settings.destinationDir, showNotice]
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
  }, [settings.maxConcurrentJobs, showNotice]);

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

  const handleClearCompleted = useCallback(() => {
    setJobs((prev) => prev.filter((j) => j.status !== 'Completed'));
    showNotice('Cleared completed jobs from queue');
  }, [showNotice]);

  const handleClearQueue = useCallback(() => {
    setJobs([]);
    setSelectedJobId(null);
    showNotice('Cleared batch queue');
  }, [showNotice]);

  const handleToggleJobRun = useCallback((jobId: string) => {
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
  }, []);

  const handleRetryJob = useCallback(
    (jobId: string) => {
      setJobs((prev) =>
        prev.map((j) =>
          j.id === jobId
            ? {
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
              }
            : j
        )
      );
      showNotice('Retrying job execution');
    },
    [showNotice]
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

  const handleCancelOrRemoveJob = useCallback(
    (jobId: string) => {
      setJobs((prev) => {
        const target = prev.find((j) => j.id === jobId);
        if (target && (target.status === 'Processing' || target.status === 'Analyzing')) {
          return prev.map((j) =>
            j.id === jobId
              ? {
                  ...j,
                  status: 'Cancelled',
                  telemetry: {
                    ...j.telemetry,
                    activeStageLabel: 'Cancelled',
                    logs: appendJobLog(j.telemetry.logs, 'warn', 'Job cancelled by user.'),
                  },
                }
              : j
          );
        }
        const remaining = prev.filter((j) => j.id !== jobId);
        if (selectedJobId === jobId) {
          setSelectedJobId(remaining[0]?.id ?? null);
        }
        return remaining;
      });
    },
    [selectedJobId]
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
      const res = await exportConvertedJob(target, rawFilesRef.current[jobId]);
      const modeText =
        res.mode === 'cli-script' ? 'executable .ntk.sh pipeline script' : 'browser-native converted output';
      showNotice(`Exported ${res.filename} (${modeText})`);
    },
    [jobs, showNotice]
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

  const handleBulkRemoveJobs = useCallback(
    (jobIds: string[]) => {
      const idSet = new Set(jobIds);
      setJobs((prev) => {
        const remaining = prev.filter((j) => !idSet.has(j.id));
        if (selectedJobId && idSet.has(selectedJobId)) {
          setSelectedJobId(remaining[0]?.id ?? null);
        }
        return remaining;
      });
      showNotice(`Removed ${jobIds.length} selected items from queue`);
    },
    [selectedJobId, showNotice]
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
      showNotice(`Added watch-folder rule "${created.name}"`);
    },
    [showNotice]
  );

  const handleToggleWatchRule = useCallback((ruleId: string) => {
    setWatchFolderRules((prev) =>
      prev.map((r) => (r.id === ruleId ? { ...r, enabled: !r.enabled } : r))
    );
  }, []);

  const handleDeleteWatchRule = useCallback(
    (ruleId: string) => {
      setWatchFolderRules((prev) => prev.filter((r) => r.id !== ruleId));
      showNotice('Removed watch-folder rule');
    },
    [showNotice]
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
            onToggleJobRun={handleToggleJobRun}
            onMoveJobToTop={handleMoveJobToTop}
            onCancelOrRemoveJob={handleCancelOrRemoveJob}
            onRetryJob={handleRetryJob}
            onDownloadJob={handleDownloadJob}
            filePreviewUrls={filePreviewUrls}
          />
        ) : (
          <ProWorkspace
            jobs={jobs}
            selectedJobId={selectedJobId}
            phase2TargetOs={settings.phase2TargetOs}
            customPresets={customPresets}
            watchFolderRules={watchFolderRules}
            onSelectJob={setSelectedJobId}
            onProEdit={handleProEdit}
            onRequestResetPreset={handleRequestResetPreset}
            onApplyValidationFix={handleApplyValidationFix}
            onAddFiles={handleAddFiles}
            onAddUrls={handleAddUrls}
            onClearQueue={handleClearQueue}
            onStartAll={handleStartAll}
            onPauseAll={handlePauseAll}
            onReorderJobs={handleReorderJobs}
            onOpenExportModal={() => setExportOpen(true)}
            onOpenDagView={() => setWorkspaceTab('dag')}
            onDownloadJob={handleDownloadJob}
            onRetryJob={handleRetryJob}
            onBulkApplyPreset={handleBulkApplyPreset}
            onBulkRemoveJobs={handleBulkRemoveJobs}
            onSaveCustomPreset={handleSaveCustomPreset}
            onApplyCustomPreset={handleApplyCustomPreset}
            onDeleteCustomPreset={handleDeleteCustomPreset}
            onExportCustomPresets={handleExportCustomPresets}
            onImportCustomPresets={handleImportCustomPresets}
            onAddWatchRule={handleAddWatchRule}
            onToggleWatchRule={handleToggleWatchRule}
            onDeleteWatchRule={handleDeleteWatchRule}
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
        onChange={setSettings}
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
    </div>
  );
}
