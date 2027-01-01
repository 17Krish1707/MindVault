import type { DocumentStatus } from '../../api/documents';

interface StatusBadgeProps {
  status: DocumentStatus;
}

const STATUS_META: Record<
  DocumentStatus,
  { label: string; text: string; dot: string }
> = {
  completed: {
    label: 'Indexed',
    text: 'text-[#1e3f35]',
    dot: 'bg-[#1e3f35]',
  },
  processing: {
    label: 'Indexing',
    text: 'text-[#a65e3a]',
    dot: 'bg-[#a65e3a] animate-pulse',
  },
  pending: {
    label: 'Queued',
    text: 'text-[#767066]',
    dot: 'bg-[#9f9686]',
  },
  failed: {
    label: 'Failed',
    text: 'text-[#9b2c2c]',
    dot: 'bg-[#9b2c2c]',
  },
};

export function StatusBadge({ status }: StatusBadgeProps) {
  const meta = STATUS_META[status];
  return (
    <span
      className={`inline-flex items-center gap-1.5 font-mono text-[11px] font-medium tracking-wide uppercase ${meta.text}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${meta.dot}`} aria-hidden="true" />
      {meta.label}
    </span>
  );
}
