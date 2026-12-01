import type { AppMode, WorkspaceTab } from '../core/types';
import { Code2, GitBranch, Settings } from 'lucide-react';
import { NtkLogo } from './MediaThumb';

interface HeaderBarProps {
  mode: AppMode;
  onModeChange: (mode: AppMode) => void;
  workspaceTab: WorkspaceTab;
  onWorkspaceTabChange: (tab: WorkspaceTab) => void;
  onOpenExport: () => void;
  onOpenSettings: () => void;
  activeJobCount: number;
  runtimeLabel?: string;
}

export function HeaderBar({
  mode,
  onModeChange,
  workspaceTab,
  onWorkspaceTabChange,
  onOpenExport,
  onOpenSettings,
  activeJobCount,
  runtimeLabel = 'Phase 1 · Web',
}: HeaderBarProps) {
  return (
    <header className="sticky top-0 z-30 bg-[#1a1f2a]/95 backdrop-blur-md border-b border-[#2c3445]">
      <div className="max-w-[1440px] mx-auto px-3 sm:px-6 h-16 flex items-center justify-between gap-2 sm:gap-4">
        {/* Left: Brand Lockup & Runtime Badge */}
        <div className="flex items-center gap-2 sm:gap-3 min-w-0 shrink-0">
          <NtkLogo className="w-6 h-6 sm:w-7 sm:h-7 shrink-0" />
          <div className="flex items-center gap-2.5 min-w-0">
            <h1 className="text-[15px] sm:text-[18px] font-semibold tracking-tight text-[#f1f5f9] whitespace-nowrap">
              NTK<span className="hidden sm:inline"> Universal Converter</span>
            </h1>
            <span className="hidden md:inline-flex items-center px-2 py-0.5 text-[11px] font-medium text-[#93c5fd] bg-[#1e3252]/70 border border-[#3b82f6]/35 rounded-md whitespace-nowrap">
              {runtimeLabel}
            </span>
          </div>
        </div>

        {/* Center: Prominent Novice / Pro Mode Toggle Switch */}
        <div
          role="group"
          aria-label="Converter Mode"
          className="flex items-center bg-[#12161f] border border-[#2f384a] rounded-full p-0.5 sm:p-1 shrink-0 shadow-inner"
        >
          <button
            type="button"
            onClick={() => onModeChange('novice')}
            aria-pressed={mode === 'novice'}
            className={`px-2.5 sm:px-4 py-1 sm:py-1.5 rounded-full text-xs sm:text-[13px] font-semibold transition-all duration-150 whitespace-nowrap cursor-pointer ${
              mode === 'novice'
                ? 'bg-[#3b82f6] text-white shadow-[0_0_16px_rgba(59,130,246,0.45)]'
                : 'text-[#8e9bb0] hover:text-[#e2e8f0]'
            }`}
          >
            Novice
          </button>
          <span className="text-[#3e495e] text-xs px-0.5 select-none" aria-hidden="true">
            /
          </span>
          <button
            type="button"
            onClick={() => onModeChange('pro')}
            aria-pressed={mode === 'pro'}
            className={`px-2.5 sm:px-4 py-1 sm:py-1.5 rounded-full text-xs sm:text-[13px] font-semibold transition-all duration-150 whitespace-nowrap cursor-pointer ${
              mode === 'pro'
                ? 'bg-[#3b82f6] text-white shadow-[0_0_16px_rgba(59,130,246,0.45)]'
                : 'text-[#8e9bb0] hover:text-[#e2e8f0]'
            }`}
          >
            Pro
          </button>
        </div>

        {/* Right: Functional Workbench Controls */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <button
            type="button"
            onClick={() =>
              onWorkspaceTabChange(workspaceTab === 'dag' ? 'converter' : 'dag')
            }
            aria-pressed={workspaceTab === 'dag'}
            aria-label={`DAG Workflow (${activeJobCount} jobs)`}
            className={`inline-flex items-center gap-1.5 px-2 sm:px-3 py-1.5 rounded-lg text-xs sm:text-[13px] font-medium border transition-colors whitespace-nowrap cursor-pointer ${
              workspaceTab === 'dag'
                ? 'bg-[#253652] border-[#4b83e8] text-white'
                : 'bg-[#212734] border-[#313b4d] text-[#c7d2e3] hover:bg-[#293142] hover:text-white'
            }`}
          >
            <GitBranch className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden md:inline">DAG Workflow</span>
            <span className="hidden sm:inline md:hidden">DAG</span>
            {activeJobCount > 0 && (
              <span className="hidden sm:inline font-mono tabular-nums text-[11px] text-[#93c5fd] ml-0.5">
                ({activeJobCount})
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={onOpenExport}
            aria-label="Export AST and Rust Spec"
            className="inline-flex items-center gap-1.5 px-2 sm:px-3 py-1.5 rounded-lg text-xs sm:text-[13px] font-medium bg-[#212734] border border-[#313b4d] text-[#c7d2e3] hover:bg-[#293142] hover:text-white transition-colors whitespace-nowrap cursor-pointer"
          >
            <Code2 className="w-3.5 h-3.5 shrink-0 text-[#60a5fa]" />
            <span className="hidden lg:inline">Export AST / Rust</span>
            <span className="hidden sm:inline lg:hidden">Export</span>
          </button>

          <button
            type="button"
            onClick={onOpenSettings}
            aria-label="Open Workbench Settings"
            className="inline-flex items-center gap-1.5 px-2 sm:px-3 py-1.5 rounded-lg text-xs sm:text-[13px] font-medium bg-[#212734] border border-[#313b4d] text-[#c7d2e3] hover:bg-[#293142] hover:text-white transition-colors whitespace-nowrap cursor-pointer"
          >
            <Settings className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden sm:inline">Settings</span>
          </button>
        </div>
      </div>
    </header>
  );
}
