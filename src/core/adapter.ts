import type {
  ConversionJobState,
  ExecutionCapability,
  JobLogEntry,
} from './types';
import { estimateOutputBytes, updateEwmaMetrics } from './compiler';
import { validateJobAst } from './validator';

export interface ConversionEngineAdapter {
  readonly id: string;
  readonly label: string;
  getCapability(job: ConversionJobState): {
    mode: ExecutionCapability;
    badgeLabel: string;
    detail: string;
  };
  createLog(level: JobLogEntry['level'], message: string): JobLogEntry;
  tickJob(job: ConversionJobState, completedJobIds: Set<string>): ConversionJobState;
}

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
  return next.slice(-24);
}

/**
 * Phase 1 Web execution adapter.
 * Explicitly distinguishes browser-native conversions (canvas image conversion,
 * text/Markdown/subtitle transforms on uploaded files) from simulated A/V DAG
 * execution (which exports ready-to-run `.ntk.sh` FFmpeg scripts + Rust AST).
 */
export const browserPhase1Adapter: ConversionEngineAdapter = {
  id: 'phase1-web-adapter',
  label: 'Phase 1 Web Engine Adapter',

  getCapability(job) {
    const isCanvasImage =
      Boolean(job.hasBrowserFile) &&
      job.probe.mediaKind === 'image' &&
      (job.container === 'png' || job.container === 'jpg' || job.container === 'webp');

    const isTextTransform =
      Boolean(job.hasBrowserFile) &&
      (job.probe.mediaKind === 'document' || job.probe.mediaKind === 'subtitle') &&
      (job.container === 'txt' || job.container === 'md');

    if (isCanvasImage) {
      return {
        mode: 'browser-native',
        badgeLabel: 'Browser Native (Canvas)',
        detail: 'Converts directly in-browser via HTML5 Canvas and downloads the encoded image.',
      };
    }

    if (isTextTransform) {
      return {
        mode: 'browser-native',
        badgeLabel: 'Browser Native (Text)',
        detail: 'Transforms directly in-browser and downloads the converted text/Markdown output.',
      };
    }

    return {
      mode: 'simulated-dag-pipeline',
      badgeLabel: 'Simulated DAG · .ntk.sh Export',
      detail:
        'Phase 1 Web simulates multi-stage DAG execution & EWMA metrics and exports a ready-to-run FFmpeg .ntk.sh script (native encoding runs in Phase 2 Rust).',
    };
  },

  createLog: createLogEntry,

  tickJob(job, completedJobIds) {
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
        const encodeStage =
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
        const cap = this.getCapability(job);
        return {
          ...job,
          status: 'Processing',
          telemetry: {
            ...initTelemetry,
            activeStageId: encodeStage?.id ?? 'stage-encode',
            activeStageLabel: encodeStage?.label ?? 'Transcoding',
            logs: appendJobLog(
              job.telemetry.logs,
              'info',
              `Pre-flight OK (${cap.badgeLabel}). Entering ${encodeStage?.label ?? 'Transcoding'}.`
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
        job.probe.mediaKind === 'image' || job.probe.mediaKind === 'document'
          ? 22
          : Math.max(3.5, Math.min(9.5, instantSpeed * 1.45));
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

      let nextLogs = job.telemetry.logs;
      if (stageChanged && currentStage) {
        nextLogs = appendJobLog(
          nextLogs,
          'info',
          `Stage transition -> ${currentStage.label} (${nextTelemetry.ewmaSpeedX.toFixed(2)}x EWMA)`
        );
      }

      if (nextPct >= 100) {
        const cap = this.getCapability(job);
        return {
          ...job,
          status: 'Completed',
          telemetry: {
            ...nextTelemetry,
            progressPct: 100,
            etaSeconds: 0,
            activeStageId: enabledNodes[enabledNodes.length - 1]?.id ?? null,
            activeStageLabel: 'Completed & Verified',
            completedAt: Date.now(),
            logs: appendJobLog(
              nextLogs,
              'success',
              cap.mode === 'browser-native'
                ? `Completed browser-native pipeline. Ready to download ${job.outputFilename}.`
                : `Simulated DAG pipeline complete. Ready to export ${job.outputFilename}.ntk.sh.`
            ),
          },
        };
      }

      return {
        ...job,
        telemetry: {
          ...nextTelemetry,
          activeStageId: currentStage?.id ?? null,
          activeStageLabel: currentStage?.label ?? 'Encoding',
          logs: nextLogs,
        },
      };
    }

    return job;
  },
};
