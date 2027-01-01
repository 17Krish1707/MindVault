import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

interface EmptyStateProps {
  icon: LucideIcon;
  title: string;
  description: string;
  action?: ReactNode;
}

export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
}: EmptyStateProps) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-[#d3cdc0] bg-[#f6f4ef]/70 px-6 py-10 text-center">
      <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-[#e5e1d8] bg-white text-[#1d4a3d] shadow-xs">
        <Icon className="h-5 w-5" strokeWidth={1.75} />
      </div>
      <h3 className="mt-3.5 text-sm font-semibold text-[#181715]">{title}</h3>
      <p className="mt-1 max-w-sm text-sm leading-relaxed text-[#757067]">
        {description}
      </p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}
