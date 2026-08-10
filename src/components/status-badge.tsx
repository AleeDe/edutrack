import { Badge } from "@/components/ui/badge";
import type { FeeStatus } from "@/lib/types";
import { cn } from "@/lib/utils";

const STYLES: Record<FeeStatus | "none", { label: string; className: string }> = {
  paid: {
    label: "Paid",
    className: "bg-emerald-100 text-emerald-700 hover:bg-emerald-100",
  },
  partial: {
    label: "Partial",
    className: "bg-amber-100 text-amber-700 hover:bg-amber-100",
  },
  pending: {
    label: "Pending",
    className: "bg-red-100 text-red-700 hover:bg-red-100",
  },
  none: {
    label: "Not generated",
    className: "bg-slate-100 text-slate-600 hover:bg-slate-100",
  },
};

export function StatusBadge({ status }: { status: FeeStatus | null | undefined }) {
  const style = STYLES[status ?? "none"];
  return (
    <Badge variant="secondary" className={cn("font-medium", style.className)}>
      {style.label}
    </Badge>
  );
}
