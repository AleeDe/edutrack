"use client";

import { Loader2, RefreshCw } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { formatCurrency } from "@/lib/format";

import { syncFeeAmounts } from "./actions";

/**
 * Shown when generated fee records no longer match the students' current fees
 * — typically after a sibling discount changed. Without this the admin would
 * collect the pre-discount amount with no indication anything was stale.
 */
export function SyncFeesBanner({
  month,
  year,
  staleCount,
  staleDifference,
}: {
  month: string;
  year: number;
  staleCount: number;
  /** Net rupees the stale records are off by, across the period. */
  staleDifference: number;
}) {
  const router = useRouter();
  const [pending, setPending] = useState(false);

  async function handleClick() {
    setPending(true);
    const result = await syncFeeAmounts(month, year);
    setPending(false);

    if (!result.ok) {
      toast.error(result.error);
      return;
    }

    const { updated, skippedWithPayments } = result.data;
    toast.success(
      `Updated ${updated} fee record${updated === 1 ? "" : "s"}` +
        (skippedWithPayments > 0
          ? ` · ${skippedWithPayments} left alone (payment already recorded)`
          : "")
    );
    router.refresh();
  }

  return (
    <Card className="mb-4 border-amber-200 bg-amber-50 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="text-sm text-amber-900">
          <strong>
            {staleCount} fee record{staleCount === 1 ? "" : "s"}
          </strong>{" "}
          still {staleCount === 1 ? "shows" : "show"} the amount from before the
          current discount
          {staleDifference !== 0 && (
            <>
              {" "}
              — {formatCurrency(Math.abs(staleDifference))}{" "}
              {staleDifference > 0 ? "too much" : "too little"} in total
            </>
          )}
          . Marking them paid would collect the wrong amount.
        </div>
        <Button
          size="sm"
          onClick={handleClick}
          disabled={pending}
          className="shrink-0"
        >
          {pending ? (
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          ) : (
            <RefreshCw className="mr-2 h-4 w-4" />
          )}
          Update to current fees
        </Button>
      </div>
    </Card>
  );
}
