import { AlertTriangle, CheckCircle2, Clock, Info, ShieldAlert } from 'lucide-react';

export function formatRelativeTime(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime();
  const mins = Math.max(0, Math.round(diffMs / 60000));
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return new Date(iso).toLocaleDateString();
}

export function formatTimestamp(iso: string): string {
  return new Date(iso).toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function StatusText({
  label,
  tone,
}: {
  label: string;
  tone: 'critical' | 'warning' | 'success' | 'info' | 'neutral';
}) {
  const config = {
    critical: { cls: 'text-red-700', Icon: ShieldAlert },
    warning: { cls: 'text-amber-700', Icon: AlertTriangle },
    success: { cls: 'text-emerald-700', Icon: CheckCircle2 },
    info: { cls: 'text-blue-700', Icon: Info },
    neutral: { cls: 'text-slate-600', Icon: Clock },
  }[tone];

  const Icon = config.Icon;
  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-semibold whitespace-nowrap ${config.cls}`}>
      <Icon className="w-3.5 h-3.5 shrink-0" />
      <span>{label}</span>
    </span>
  );
}

export function getSeverityTone(
  value: string
): 'critical' | 'warning' | 'success' | 'info' | 'neutral' {
  switch (value) {
    case 'Critical':
    case 'Severe':
    case 'Delayed':
    case 'Error':
    case 'Failed':
      return 'critical';
    case 'High':
    case 'Moderate':
    case 'Under Review':
    case 'Pending Admin Approval':
    case 'Processing':
      return 'warning';
    case 'Delivered':
    case 'Available':
    case 'Contained':
    case 'Low':
    case 'Active':
    case 'Approved & Dispatched':
      return 'success';
    case 'On the way':
    case 'Assigned':
    case 'In Transit':
    case 'Approved':
    case 'Monitoring':
      return 'info';
    default:
      return 'neutral';
  }
}
