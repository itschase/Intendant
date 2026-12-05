import {
  IconAlertCircle as AlertCircle,
  IconCircleCheck as CheckCircle2,
  IconHelpCircle as HelpCircle,
  IconAlertTriangle as TriangleAlert,
} from '@tabler/icons-react';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';

export type StatusTone = 'success' | 'warning' | 'danger' | 'unknown';

interface StatusBadgeProps {
  tone: StatusTone;
  label: string;
  className?: string;
}

const TONE_STYLES: Record<StatusTone, string> = {
  success:
    'border-[var(--status-success-border)] bg-[var(--status-success-bg)] text-[var(--status-success-fg)]',
  warning:
    'border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] text-[var(--status-warning-fg)]',
  danger:
    'border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] text-[var(--status-danger-fg)]',
  unknown:
    'border-[var(--status-unknown-border)] bg-[var(--status-unknown-bg)] text-[var(--status-unknown-fg)]',
};

export function StatusBadge({ tone, label, className }: StatusBadgeProps) {
  const Icon =
    tone === 'success'
      ? CheckCircle2
      : tone === 'warning'
        ? TriangleAlert
        : tone === 'danger'
          ? AlertCircle
          : HelpCircle;

  return (
    <Badge
      variant="outline"
      className={cn(
        'inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-[13px] font-medium whitespace-nowrap',
        TONE_STYLES[tone],
        className,
      )}
    >
      <Icon className="size-3.5 shrink-0" aria-hidden="true" />
      <span>{label}</span>
    </Badge>
  );
}
