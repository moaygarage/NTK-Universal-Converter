import React, { useMemo, useState } from 'react';
import type { ConversionJobState, DagPipelineNode } from '../core/types';
import { compileJobToCli, formatBytes } from '../core/compiler';
import { wouldCreateDependencyCycle } from '../core/validator';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  CheckCircle2,
  GitBranch,
  GripVertical,
  Link2,
  Plus,
  Trash2,
} from 'lucide-react';

interface DagOrchestratorViewProps {
  jobs: ConversionJobState[];
  selectedJobId: string | null;
  onSelectJob: (id: string) => void;
  onReorderJobs: (fromIndex: number, toIndex: number) => void;
  onSetJobDependency: (jobId: string, dependsOnJobId: string | null) => void;
  onUpdateJobDagNodes: (jobId: string, nodes: DagPipelineNode[]) => void;
  onBackToConverter: () => void;
}

interface FilterPaletteItem {
  id: string;
  label: string;
  detail: string;
  filterOp: string;
}

const FILTER_PALETTE: FilterPaletteItem[] = [
  {
    id: 'flt-denoise',
    label: 'Temporal Denoise (hqdn3d)',
    detail: 'Spatial-temporal luma/chroma noise reduction',
    filterOp: 'hqdn3d=1.5:1.5:6:6',
  },
  {
    id: 'flt-deinterlace',
    label: 'Deinterlace (bwdif)',
    detail: 'Motion-adaptive bob weaving deinterlacer',
    filterOp: 'bwdif=mode=send_frame:parity=auto',
  },
  {
    id: 'flt-sharpen',
    label: 'Detail Sharpen (unsharp)',
    detail: 'Subtle 5x5 luma unsharp mask',
    filterOp: 'unsharp=5:5:0.75:5:5:0.0',
  },
  {
    id: 'flt-deband',
    label: 'Color Deband (gradfun)',
    detail: 'Reduces 8-bit sky and shadow banding artifacts',
    filterOp: 'gradfun=strength=1.2:radius=16',
  },
];

export function DagOrchestratorView({
  jobs,
  selectedJobId,
  onSelectJob,
  onReorderJobs,
  onSetJobDependency,
  onUpdateJobDagNodes,
  onBackToConverter,
}: DagOrchestratorViewProps) {
  const [dragJobIndex, setDragJobIndex] = useState<number | null>(null);
  const [dragStageIndex, setDragStageIndex] = useState<number | null>(null);
  const [dragPaletteOp, setDragPaletteOp] = useState<FilterPaletteItem | null>(null);

  const selectedJob = useMemo(
    () => jobs.find((j) => j.id === selectedJobId) ?? jobs[0] ?? null,
    [jobs, selectedJobId]
  );

  const liveCli = useMemo(
    () => (selectedJob ? compileJobToCli(selectedJob) : ''),
    [selectedJob]
  );

  const insertFilterNode = (item: FilterPaletteItem) => {
    if (!selectedJob) return;
    if (selectedJob.dag.nodes.some((n) => n.filterOp === item.filterOp)) return;

    const newNode: DagPipelineNode = {
      id: `${item.id}-${Date.now()}`,
      kind: 'filter',
      label: item.label,
      detail: item.detail,
      filterOp: item.filterOp,
      enabled: true,
      removable: true,
    };

    const next = [...selectedJob.dag.nodes];
    const encodeIdx = next.findIndex((n) => n.kind === 'encode');
    const insertAt = encodeIdx >= 0 ? encodeIdx : next.length;
    next.splice(insertAt, 0, newNode);
    onUpdateJobDagNodes(selectedJob.id, next);
  };

  const removeStageNode = (nodeId: string) => {
    if (!selectedJob) return;
    onUpdateJobDagNodes(
      selectedJob.id,
      selectedJob.dag.nodes.filter((n) => n.id !== nodeId)
    );
  };

  const reorderStageNodes = (fromIdx: number, toIdx: number) => {
    if (!selectedJob || fromIdx === toIdx) return;
    const nodes = [...selectedJob.dag.nodes];
    const [moved] = nodes.splice(fromIdx, 1);
    // Keep ingest first and mux last
    const clampedTo = Math.max(1, Math.min(nodes.length - 1, toIdx));
    nodes.splice(clampedTo, 0, moved);
    onUpdateJobDagNodes(selectedJob.id, nodes);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBackToConverter}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-[#212734] border border-[#323c50] text-[#cbd5e1] hover:text-white hover:bg-[#2a3244] transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back to Converter
          </button>
          <div>
            <h2 className="text-xl font-semibold text-[#f1f5f9] tracking-tight flex items-center gap-2">
              <GitBranch className="w-5 h-5 text-[#60a5fa]" />
              Visual Workflow DAG Orchestrator
            </h2>
            <p className="text-xs text-[#8e9bb0] mt-0.5">
              Drag-and-drop job execution nodes, wire job dependencies, and compose custom video filter stages directly into the ConversionJobState AST.
            </p>
          </div>
        </div>
      </div>

      {/* Main 2-Column DAG Workspace */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* Left: Batch Job Execution Graph (Drag & Drop Priority + Dependencies) */}
        <section
          aria-label="Batch Job Orchestration Nodes"
          className="xl:col-span-5 rounded-xl bg-[#1b202b] border border-[#2f384a] p-4 sm:p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-semibold text-[#f1f5f9]">Batch Job Nodes</h3>
              <p className="text-xs text-[#8d9ab0] mt-0.5">
                Drag nodes to reorder execution priority or link upstream dependencies
              </p>
            </div>
            <span className="text-xs font-mono text-[#93c5fd] tabular-nums">
              {jobs.length} nodes
            </span>
          </div>

          <div className="space-y-2.5">
            {jobs.length === 0 && (
              <div className="rounded-xl bg-[#161a24] border border-[#2c3446] p-6 text-center space-y-2.5">
                <p className="text-xs font-medium text-[#dce4f0]">No jobs in workflow yet</p>
                <p className="text-xs text-[#8b98b0]">
                  Add media files in the Converter view to orchestrate execution priority and pipeline stages.
                </p>
                <button
                  type="button"
                  onClick={onBackToConverter}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#3b82f6] hover:bg-[#2563eb] text-white transition-colors cursor-pointer"
                >
                  Go to Converter
                </button>
              </div>
            )}
            {jobs.map((job, idx) => {
              const isSelected = selectedJob?.id === job.id;
              const depJob = jobs.find((j) => j.id === job.dag.dependsOnJobId);

              return (
                <div
                  key={job.id}
                  draggable
                  onDragStart={() => setDragJobIndex(idx)}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={() => {
                    if (dragJobIndex !== null && dragJobIndex !== idx) {
                      onReorderJobs(dragJobIndex, idx);
                    }
                    setDragJobIndex(null);
                  }}
                  onClick={() => onSelectJob(job.id)}
                  className={`rounded-xl border p-3.5 transition-all cursor-pointer ${
                    isSelected
                      ? 'bg-[#242e42] border-[#4c8bf5]'
                      : 'bg-[#212734] border-[#313a4d] hover:border-[#46536b]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <GripVertical
                        className="w-4 h-4 text-[#63718a] shrink-0 cursor-grab"
                        aria-hidden="true"
                      />
                      <span className="w-6 h-6 rounded-md bg-[#161a24] border border-[#313b4f] text-xs font-mono font-semibold text-[#93c5fd] flex items-center justify-center shrink-0 tabular-nums">
                        {idx + 1}
                      </span>
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-[#eef2f7] truncate">
                          {job.filename}
                        </div>
                        <div className="text-[11px] font-mono text-[#8896ae]">
                          {job.status} · .{job.container} · {formatBytes(job.probe.fileSizeBytes)}
                        </div>
                      </div>
                    </div>

                    <div
                      className="flex items-center gap-1 shrink-0"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => onReorderJobs(idx, idx - 1)}
                        aria-label={`Move ${job.filename} earlier`}
                        className="p-1 rounded bg-[#181c25] border border-[#2f384a] text-[#9aa7bc] hover:text-white disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === jobs.length - 1}
                        onClick={() => onReorderJobs(idx, idx + 1)}
                        aria-label={`Move ${job.filename} later`}
                        className="p-1 rounded bg-[#181c25] border border-[#2f384a] text-[#9aa7bc] hover:text-white disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Dependency Linker */}
                  <div
                    className="mt-3 pt-2.5 border-t border-[#2d3648] flex items-center justify-between gap-2 text-xs"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <label className="flex items-center gap-1.5 text-[#8e9bb0] shrink-0">
                      <Link2 className="w-3.5 h-3.5 text-[#60a5fa]" />
                      <span>Depends on:</span>
                    </label>
                    <select
                      aria-label={`Dependency for ${job.filename}`}
                      value={job.dag.dependsOnJobId ?? ''}
                      onChange={(e) =>
                        onSetJobDependency(job.id, e.target.value || null)
                      }
                      className="flex-1 max-w-[220px] px-2.5 py-1 rounded-md bg-[#161a24] border border-[#333d50] text-xs text-[#dce4f0] font-mono focus:outline-none focus:border-[#3b82f6]"
                    >
                      <option value="">None (Run in parallel)</option>
                      {jobs
                        .filter((other) => other.id !== job.id)
                        .map((other) => {
                          const createsCycle = wouldCreateDependencyCycle(
                            jobs,
                            job.id,
                            other.id
                          );
                          return (
                            <option
                              key={other.id}
                              value={other.id}
                              disabled={createsCycle}
                            >
                              {createsCycle
                                ? `Cycle blocked: ${other.filename}`
                                : `After: ${other.filename}`}
                            </option>
                          );
                        })}
                    </select>
                  </div>

                  {depJob && (
                    <div className="mt-1.5 text-[11px] font-mono text-[#93c5fd]">
                      Waits for {depJob.filename} ({depJob.status})
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>

        {/* Right: Multi-Stage Pipeline DAG Canvas + Draggable Filter Palette */}
        <section
          aria-label="Multi-Stage Pipeline DAG"
          className="xl:col-span-7 rounded-xl bg-[#1b202b] border border-[#2f384a] p-4 sm:p-5 space-y-5"
        >
          {!selectedJob ? (
            <p className="text-sm text-[#8e9bb0]">Select a job to inspect its pipeline DAG.</p>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-[#f1f5f9]">
                    Pipeline Execution Graph —{' '}
                    <span className="font-mono text-[#93c5fd]">{selectedJob.filename}</span>
                  </h3>
                  <p className="text-xs text-[#8d9ab0] mt-0.5">
                    Drag filter nodes from the palette below into the pipeline or drag stages to reorder
                  </p>
                </div>
                <span className="text-xs font-mono text-[#9aa7bc]">
                  Chunking: {selectedJob.dag.chunkStrategy} · Workers: {selectedJob.dag.maxParallelWorkers}
                </span>
              </div>

              {/* Drop Canvas for Pipeline Nodes */}
              <div
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => {
                  if (dragPaletteOp) {
                    insertFilterNode(dragPaletteOp);
                    setDragPaletteOp(null);
                  }
                }}
                className="rounded-xl bg-[#141822] border border-[#2c3547] p-4 space-y-3"
              >
                <div className="flex flex-wrap items-center gap-2">
                  {selectedJob.dag.nodes.map((node, idx) => {
                    const isActiveStage = selectedJob.telemetry.activeStageId === node.id;
                    const isCompleted = selectedJob.status === 'Completed';

                    return (
                      <React.Fragment key={node.id}>
                        <div
                          draggable={node.removable}
                          onDragStart={() => setDragStageIndex(idx)}
                          onDragOver={(e) => e.preventDefault()}
                          onDrop={(e) => {
                            e.stopPropagation();
                            if (dragPaletteOp) {
                              insertFilterNode(dragPaletteOp);
                              setDragPaletteOp(null);
                              return;
                            }
                            if (dragStageIndex !== null && dragStageIndex !== idx) {
                              reorderStageNodes(dragStageIndex, idx);
                            }
                            setDragStageIndex(null);
                          }}
                          className={`relative rounded-lg border px-3 py-2.5 min-w-[165px] max-w-[215px] transition-all ${
                            isActiveStage
                              ? 'bg-[#1c3556] border-[#60a5fa] shadow-[0_0_16px_rgba(59,130,246,0.25)]'
                              : isCompleted
                              ? 'bg-[#173026] border-[#22c55e]/50'
                              : node.kind === 'download'
                              ? 'bg-[#13313d] border-[#06b6d4]/50'
                              : node.kind === 'filter'
                              ? 'bg-[#252538] border-[#6366f1]/45'
                              : 'bg-[#212734] border-[#343f54]'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-1.5">
                            <div className="text-xs font-semibold text-[#eef2f7] leading-snug">
                              {node.label}
                            </div>
                            {node.removable ? (
                              <button
                                type="button"
                                onClick={() => removeStageNode(node.id)}
                                aria-label={`Remove ${node.label} stage`}
                                className="p-0.5 text-[#8d9ab0] hover:text-[#f87171] transition-colors cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            ) : isCompleted ? (
                              <CheckCircle2 className="w-3.5 h-3.5 text-[#4ade80] shrink-0" />
                            ) : null}
                          </div>
                          <div className="text-[11px] text-[#95a2b8] mt-1 leading-snug">
                            {node.detail}
                          </div>
                          {node.kind === 'download' && selectedJob.source.platformHint && (
                            <div className="mt-1.5 text-[10px] font-mono text-[#67e8f9] truncate">
                              yt-dlp · {selectedJob.source.platformHint}
                            </div>
                          )}
                          {node.filterOp && (
                            <div className="mt-1.5 text-[10px] font-mono text-[#a5b4fc] truncate">
                              -vf {node.filterOp}
                            </div>
                          )}
                        </div>

                        {idx < selectedJob.dag.nodes.length - 1 && (
                          <ArrowRight className="w-4 h-4 text-[#4a5770] shrink-0" aria-hidden="true" />
                        )}
                      </React.Fragment>
                    );
                  })}
                </div>
              </div>

              {/* Filter Node Palette (Drag-and-Drop or Click to Inject) */}
              <div className="space-y-2.5">
                <div className="text-xs font-semibold text-[#cbd5e1]">
                  Draggable Filter Nodes (Drag into graph or click Add)
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {FILTER_PALETTE.map((item) => {
                    const alreadyAdded = selectedJob.dag.nodes.some(
                      (n) => n.filterOp === item.filterOp
                    );
                    return (
                      <div
                        key={item.id}
                        draggable={!alreadyAdded}
                        onDragStart={() => setDragPaletteOp(item)}
                        onDragEnd={() => setDragPaletteOp(null)}
                        className={`flex items-center justify-between gap-2.5 p-3 rounded-lg border transition-colors ${
                          alreadyAdded
                            ? 'bg-[#191f2a] border-[#2c3446] opacity-60'
                            : 'bg-[#212734] border-[#343f54] hover:border-[#4c8bf5] cursor-grab'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-[#eef2f7]">{item.label}</div>
                          <div className="text-[11px] font-mono text-[#8e9bb0] truncate mt-0.5">
                            {item.filterOp}
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={alreadyAdded}
                          onClick={() => insertFilterNode(item)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-semibold bg-[#253652] hover:bg-[#2d456b] border border-[#3b82f6]/45 text-[#dbeafe] disabled:opacity-40 cursor-pointer shrink-0"
                        >
                          <Plus className="w-3 h-3" />
                          {alreadyAdded ? 'Added' : 'Add'}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Live Compiled Output Preview */}
              <div className="space-y-1.5">
                <div className="text-xs font-semibold text-[#9aa7bc]">
                  Live Compiled Pipeline Command
                </div>
                <pre className="p-3 rounded-lg bg-[#131720] border border-[#2d3648] text-xs font-mono text-[#dce7f8] whitespace-pre-wrap break-all leading-relaxed">
                  {liveCli}
                </pre>
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
