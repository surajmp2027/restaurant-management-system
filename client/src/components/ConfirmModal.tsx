import { AlertTriangle, X } from 'lucide-react';

export default function ConfirmModal({
  open,
  title,
  message,
  confirmLabel = 'Confirm',
  destructive = true,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  destructive?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-ink/55 p-4" role="dialog" aria-modal="true">
      <section className="w-full max-w-sm rounded-2xl border border-ink/10 bg-white p-5 shadow-2xl">
        <header className="mb-3 flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg ${destructive ? 'bg-orange-100 text-coral' : 'bg-leaf text-moss'}`}>
              <AlertTriangle size={16} />
            </span>
            <h2 className="m-0 font-display text-base font-extrabold">{title}</h2>
          </div>
          <button type="button" onClick={onCancel} aria-label="Close" className="text-ink/50 hover:text-ink">
            <X size={16} />
          </button>
        </header>
        <p className="mb-5 text-xs leading-5 text-ink/75">{message}</p>
        <footer className="flex justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="rounded-lg border border-ink/15 px-3.5 py-2 text-xs font-bold hover:bg-paper"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className={`rounded-lg px-4 py-2 text-xs font-bold text-white ${destructive ? 'bg-coral hover:opacity-90' : 'bg-ink hover:opacity-90'}`}
          >
            {confirmLabel}
          </button>
        </footer>
      </section>
    </div>
  );
}
