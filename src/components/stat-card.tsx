import { ArrowUpRight } from "lucide-react";

type StatCardProps = {
  label: string;
  value: string;
  hint?: string;
  linked?: boolean;
  tone?: "default" | "danger";
};

export function StatCard({ label, value, hint, tone = "default", linked }: StatCardProps) {
  return (
    <div className="metric" data-tone={tone}>
      <div className="metric-label">
        {label}
        {linked && <ArrowUpRight className="metric-arrow" size={15} aria-hidden />}
      </div>
      <div className="metric-value tabular-nums" key={value}>{value}</div>
      {hint && <div className="metric-hint">{hint}</div>}
    </div>
  );
}
