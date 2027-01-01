import type { DocumentStatus } from '../../api/documents';

interface StatusBadgeProps {
  status: DocumentStatus;
}

const STATUS_META: Record<
  DocumentStatus,
  { label: string; badge: string; dot: string }
> = {
  completed: {
    label: 'Ready',
    badge: 'bg-[#eaf2ef] text-[#1d4a3d] border-[#bdd4cb]',
    dot: 'bg-[#1d4a3d]',
  },
  processing: {
    label: 'Processing',
    badge: 'bg-[#fdf0ea] text-[#9e4f2b] border-[#e8c2b0]',
    dot: 'bg-[#c2663d] animate-pulse',
  },
  pending: {
    label: 'Pending',
    badge: 'bg-[#f3f1eb] text-[#5e5950] border-[#dcd7cb]',
    dot: 'bg-[#938d82]',
  },
  failed: {
    label: 'Failed',
    badge: 'bg-[#fdf1f1] text-[#9b2c2c] border-[#eccaca]',
    dot: 'bg-[#c53030]',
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
