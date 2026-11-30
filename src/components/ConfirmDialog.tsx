import { AlertTriangle, ShieldAlert, Trash2, X } from 'lucide-react';

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  scopeNotice?: string;
  confirmLabel: string;
  secondaryLabel?: string;
  cancelLabel?: string;
  variant?: 'warning' | 'danger';
  onConfirm: () => void;
  onSecondary?: () => void;
  onCancel: () => void;
}

export function ConfirmDialog({
  open,
  title,
  description,
  scopeNotice,
  confirmLabel,
  secondaryLabel,
  cancelLabel = 'Cancel',
  variant = 'warning',
  onConfirm,
  onSecondary,
  onCancel,
}: ConfirmDialogProps) {
  if (!open) return null;

  const isDanger = variant === 'danger';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-xs"
    >
      <div
        className={`w-full ${
          secondaryLabel ? 'max-w-xl' : 'max-w-lg'
        } rounded-xl bg-[#202633] border border-[#343f54] shadow-2xl overflow-hidden`}
      >
        <div className="flex items-start justify-between gap-3 px-5 pt-5 pb-3">
          <div className="flex items-center gap-2.5">
            <div
              className={`w-8 h-8 rounded-lg border flex items-center justify-center shrink-0 ${
                isDanger
                  ? 'bg-[#3b181d] border-[#ef4444]/45 text-[#f87171]'
                  : 'bg-[#3b2c15] border-[#d97706]/40 text-[#fbbf24]'
              }`}
            >
              {isDanger ? <Trash2 className="w-4 h-4" /> : <AlertTriangle className="w-4 h-4" />}
            </div>
            <h2 id="confirm-dialog-title" className="text-base font-semibold text-white">
              {title}
            </h2>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Close confirmation dialog"
            className="p-1 rounded-md text-[#8e9bb0] hover:text-white hover:bg-[#2c3446] transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-5 pb-5 space-y-3">
          <p className="text-sm text-[#c4cfdf] leading-relaxed">{description}</p>
          {scopeNotice && (
            <div className="flex items-start gap-2 rounded-lg bg-[#161a24] border border-[#2f384a] px-3 py-2.5 text-xs text-[#9aa7bc] leading-relaxed">
              <ShieldAlert className="w-4 h-4 text-[#60a5fa] shrink-0 mt-0.5" />
              <span>{scopeNotice}</span>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 px-5 py-3.5 bg-[#191e29] border-t border-[#2d3648]">
          <button
            type="button"
            onClick={onCancel}
            className="px-3.5 py-2 rounded-lg text-xs font-medium bg-[#252c3b] border border-[#384357] text-[#cbd5e1] hover:bg-[#2e374a] transition-colors cursor-pointer"
          >
            {cancelLabel}
          </button>
          {secondaryLabel && onSecondary && (
            <button
              type="button"
              onClick={onSecondary}
              className="px-3.5 py-2 rounded-lg text-xs font-semibold bg-[#253652] hover:bg-[#2d4368] border border-[#3b82f6]/50 text-[#dbeafe] transition-colors cursor-pointer"
            >
              {secondaryLabel}
            </button>
          )}
          <button
            type="button"
            onClick={onConfirm}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold text-white transition-colors cursor-pointer ${
              isDanger
                ? 'bg-[#dc2626] hover:bg-[#b91c1c]'
                : 'bg-[#d97706] hover:bg-[#b45309]'
            }`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
