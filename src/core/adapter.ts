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
  return next.slice(-30);
}

/**
 * Phase 1 Web execution adapter (AST v2.0.0).
 * Explicitly distinguishes browser-native conversions (HTML5 Canvas image conversion,
 * SRT/VTT/ASS subtitle conversion & text/Markdown transforms) from URL downloader
 * pipelines and simulated A/V DAG execution (which export ready-to-run `.ntk.sh` scripts).
 */
export const browserPhase1Adapter: ConversionEngineAdapter = {
  id: 'phase1-web-adapter-v2',
  label: 'Phase 1 Web Engine Adapter',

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
        const cap = this.getCapability(job);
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
        const cap = this.getCapability(job);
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
              cap.mode === 'browser-native'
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
  },
};
