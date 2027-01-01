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
    <div className="flex flex-col items-start border-t border-b border-[#ddd7ca] py-9">
      <div className="flex items-center gap-2 text-[#767066]">
        <Icon className="h-4 w-4" strokeWidth={1.6} />
        <span className="mv-kicker">{title}</span>
      </div>
      <p className="mt-2.5 max-w-md font-editorial text-lg leading-snug text-[#4a463f]">
        {description}
      </p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}
