import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  AppMode,
  ContainerFormat,
  ConversionJobState,
  DagPipelineNode,
  PresetId,
  WorkbenchSettings,
  WorkspaceTab,
} from './core/types';
import {
  applyPresetToJob,
  createJobFromProbe,
  recommendPresetForMedia,
  updateJobWithProEdit,
} from './core/presets';
import { applyValidationFix, wouldCreateDependencyCycle } from './core/validator';
import { appendJobLog, browserPhase1Adapter } from './core/adapter';
import { loadPersistedWorkbench, savePersistedWorkbench } from './core/storage';
import { exportConvertedJob, probeUploadedFile } from './core/probe';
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
} {
  const restored = loadPersistedWorkbench();
  if (restored) {
    return {
      settings: { ...DEFAULT_SETTINGS, ...restored.settings },
      jobs: restored.jobs,
      selectedJobId: restored.selectedJobId,
    };
  }
  return {
    settings: DEFAULT_SETTINGS,
    jobs: [],
    selectedJobId: null,
  };
}

export default function App() {
  const initial = useMemo(() => getInitialWorkbenchState(), []);
  const [mode, setMode] = useState<AppMode>('novice');
  const [workspaceTab, setWorkspaceTab] = useState<WorkspaceTab>('converter');
  const [settings, setSettings] = useState<WorkbenchSettings>(initial.settings);
  const [jobs, setJobs] = useState<ConversionJobState[]>(initial.jobs);
  const [selectedJobId, setSelectedJobId] = useState<string | null>(initial.selectedJobId);
  const [defaultPresetId, setDefaultPresetId] = useState<PresetId>('web-youtube');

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

  // Persist queue & settings safely to localStorage
  useEffect(() => {
    savePersistedWorkbench({
      schemaVersion: '1.0.0',
      settings,
      jobs,
      selectedJobId,
    });
  }, [settings, jobs, selectedJobId]);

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

  // Multi-stage DAG execution simulation loop powered by ConversionEngineAdapter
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

          // Auto-promote queued Pending jobs if a concurrent slot frees up while batch is active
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
                  activeStageId: 'stage-ingest',
                  activeStageLabel: 'Ingest & Probe',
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
          probe.mediaKind === 'video' ? defaultPresetId : recommendPresetForMedia(probe);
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
        `Ingested ${created.length} ${created.length === 1 ? 'file' : 'files'} with pre-flight inspection`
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
              activeStageId: 'stage-ingest',
              activeStageLabel: 'Ingest & Probe',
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
            activeStageId: 'stage-ingest',
            activeStageLabel: 'Ingest & Probe',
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
                  errorMessage: null,
                  startedAt: Date.now(),
                  completedAt: null,
                  activeStageId: 'stage-ingest',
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
        res.mode === 'cli-script' ? 'FFmpeg CLI script' : 'browser-native converted output';
      showNotice(`Exported ${res.filename} (${modeText})`);
    },
    [jobs, showNotice]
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
            onSelectPreset={handleSelectPreset}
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
            onSelectJob={setSelectedJobId}
            onProEdit={handleProEdit}
            onRequestResetPreset={handleRequestResetPreset}
            onApplyValidationFix={handleApplyValidationFix}
            onAddFiles={handleAddFiles}
            onClearQueue={handleClearQueue}
            onStartAll={handleStartAll}
            onPauseAll={handlePauseAll}
            onReorderJobs={handleReorderJobs}
            onOpenExportModal={() => setExportOpen(true)}
            onOpenDagView={() => setWorkspaceTab('dag')}
            onDownloadJob={handleDownloadJob}
            onRetryJob={handleRetryJob}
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
            AST &amp; Rust Spec (v1.0.0)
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
            ? `Resetting "${pendingResetJob.filename}" to the "${pendingReset?.targetPresetId}" preset will discard custom overrides on ${pendingResetJob.customizedBranches.join(', ')}. Queue order and media probe metadata will remain intact.`
            : 'This will replace your custom Pro encoding overrides with the selected preset defaults.'
        }
        confirmLabel="Reset to Preset"
        onConfirm={confirmPresetReset}
        onCancel={() => setPendingReset(null)}
      />
    </div>
  );
}
