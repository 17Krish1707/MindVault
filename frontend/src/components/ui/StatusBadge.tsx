import type { DocumentStatus } from '../../api/documents';

interface StatusBadgeProps {
  status: DocumentStatus;
}

const STATUS_META: Record<
  DocumentStatus,
  { label: string; badge: string; dot: string }
> = {
  completed: {
    label: 'Indexed',
    badge: 'bg-emerald-50 text-emerald-800 border-emerald-200/80',
    dot: 'bg-emerald-500',
  },
  processing: {
    label: 'Processing',
    badge: 'bg-indigo-50 text-indigo-800 border-indigo-200/80',
    dot: 'bg-indigo-500 animate-pulse',
  },
  pending: {
    label: 'Pending',
    badge: 'bg-amber-50 text-amber-800 border-amber-200/80',
    dot: 'bg-amber-500',
  },
  failed: {
    label: 'Failed',
    badge: 'bg-rose-50 text-rose-800 border-rose-200/80',
    dot: 'bg-rose-500',
  },
};

export function StatusBadge({ status }: StatusBadgeProps) {
  const meta = STATUS_META[status];
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${meta.badge}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${meta.dot}`} aria-hidden="true" />
      {meta.label}
    </span>
  );
}
