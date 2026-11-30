import type { ConversionJobState, WorkbenchSettings } from './types';

export const STORAGE_KEY = 'ntk_universal_converter_v1';

export interface PersistedWorkbenchState {
  schemaVersion: '1.0.0';
  settings: WorkbenchSettings;
  jobs: ConversionJobState[];
  selectedJobId: string | null;
}

/**
 * Normalizes restored jobs after page reload:
 * - Browser File references do not survive page reloads (`hasBrowserFile = false`).
 * - Any job mid-flight (`Processing` or `Analyzing`) is safely restored as `Paused`.
 */
export function normalizeRestoredJobs(jobs: ConversionJobState[]): ConversionJobState[] {
  return jobs
    .filter(
      (j) =>
        j &&
        j.schemaVersion === '1.0.0' &&
        typeof j.id === 'string' &&
        !j.id.startsWith('job-sample-')
    )
    .map((j) => {
      const wasActive = j.status === 'Processing' || j.status === 'Analyzing';
      return {
        ...j,
        hasBrowserFile: false,
        status: wasActive ? 'Paused' : j.status,
        telemetry: {
          ...j.telemetry,
          logs: Array.isArray(j.telemetry?.logs) ? j.telemetry.logs : [],
          activeStageLabel: wasActive ? 'Paused (restored from session)' : j.telemetry.activeStageLabel,
        },
      };
    });
}

export function serializeWorkbenchState(state: PersistedWorkbenchState): string {
  const sanitized: PersistedWorkbenchState = {
    schemaVersion: '1.0.0',
    settings: state.settings,
    jobs: state.jobs.map((j) => ({ ...j, hasBrowserFile: false })),
    selectedJobId: state.selectedJobId,
  };
  return JSON.stringify(sanitized);
}

export function deserializeWorkbenchState(raw: string | null): PersistedWorkbenchState | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<PersistedWorkbenchState>;
    if (parsed.schemaVersion !== '1.0.0' || !Array.isArray(parsed.jobs) || !parsed.settings) {
      return null;
    }
    const jobs = normalizeRestoredJobs(parsed.jobs);
    return {
      schemaVersion: '1.0.0',
      settings: parsed.settings,
      jobs,
      selectedJobId:
        parsed.selectedJobId && jobs.some((j) => j.id === parsed.selectedJobId)
          ? parsed.selectedJobId
          : jobs[0]?.id ?? null,
    };
  } catch {
    return null;
  }
}

export function loadPersistedWorkbench(): PersistedWorkbenchState | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    return deserializeWorkbenchState(window.localStorage.getItem(STORAGE_KEY));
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
