import type { CaseStatus, RuleSeverity } from '../types.ts';

const CASE_STATUS_STYLES: Record<CaseStatus, string> = {
  PENDING_REVIEW: 'bg-amber-500/10 text-amber-300 border-amber-500/30',
  AUTO_EXECUTED: 'bg-sky-500/10 text-sky-300 border-sky-500/30',
  APPROVED: 'bg-rose-500/10 text-rose-300 border-rose-500/30',
  REJECTED: 'bg-zinc-500/15 text-zinc-300 border-zinc-500/30',
  REVERSED: 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30',
  FAILED: 'bg-red-500/15 text-red-300 border-red-500/30',
};

const SEVERITY_STYLES: Record<RuleSeverity, string> = {
  LOW: 'bg-zinc-500/15 text-zinc-300 border-zinc-500/30',
  MEDIUM: 'bg-amber-500/10 text-amber-300 border-amber-500/30',
  HIGH: 'bg-orange-500/10 text-orange-300 border-orange-500/30',
  CRITICAL: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
};

export function CaseStatusBadge({ status }: { status: CaseStatus }) {
  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded text-[11px] font-medium tracking-wide border ${
        CASE_STATUS_STYLES[status] || CASE_STATUS_STYLES.PENDING_REVIEW
      }`}
    >
      {status.replace(/_/g, ' ')}
    </span>
  );
}

export function SeverityBadge({ severity }: { severity: RuleSeverity }) {
  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded text-[11px] font-medium tracking-wide border ${
        SEVERITY_STYLES[severity] || SEVERITY_STYLES.MEDIUM
      }`}
    >
      {severity}
    </span>
  );
}
