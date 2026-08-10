import type { LucideIcon } from "lucide-react";

import { Sensitive } from "@/components/sensitive-values";
import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils";

const TONES = {
  default: "bg-slate-100 text-slate-600",
  blue: "bg-blue-50 text-blue-600",
  green: "bg-emerald-50 text-emerald-600",
  amber: "bg-amber-50 text-amber-600",
  red: "bg-red-50 text-red-600",
} as const;

export function StatCard({
  label,
  value,
  hint,
  icon: Icon,
  tone = "default",
  sensitive = false,
}: {
  label: string;
  value: string | number;
  hint?: string;
  icon?: LucideIcon;
  tone?: keyof typeof TONES;
  /** Masks the value behind the page's eye toggle — use for money figures. */
  sensitive?: boolean;
}) {
  return (
    <Card>
      {/* Two of these sit side by side on a phone, so the padding and type
          step down to keep the number — the only thing being scanned for —
          from truncating. */}
      <CardContent className="flex items-start justify-between gap-2 p-3 sm:gap-4 sm:p-5">
        <div className="min-w-0">
          <p className="truncate text-xs font-medium text-slate-500 sm:text-sm">
            {label}
          </p>
          <p className="mt-0.5 truncate text-xl font-semibold text-slate-900 sm:mt-1 sm:text-2xl">
            {sensitive ? <Sensitive>{value}</Sensitive> : value}
          </p>
          {hint && (
            <p className="mt-0.5 truncate text-xs text-slate-500 sm:mt-1">
              {hint}
            </p>
          )}
        </div>
        {Icon && (
          <div
            className={cn(
              "hidden shrink-0 rounded-lg p-2.5 sm:block",
              TONES[tone]
            )}
          >
            <Icon className="h-5 w-5" />
          </div>
        )}
      </CardContent>
    </Card>
  );
}
