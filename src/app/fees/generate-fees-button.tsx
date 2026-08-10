"use client";

import { Loader2, Sparkles } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";

import { generateFeesForMonth } from "./actions";

export function GenerateFeesButton({
  month,
  year,
}: {
  month: string;
  year: number;
}) {
  const router = useRouter();
  const [pending, setPending] = useState(false);

  async function handleClick() {
    setPending(true);
    const result = await generateFeesForMonth(month, year);
    setPending(false);

    if (!result.ok) {
      toast.error(result.error);
      return;
    }

    if (result.data.created === 0) {
      toast.info(`All students already have fee records for ${month} ${year}.`);
    } else {
      toast.success(
        `Generated ${result.data.created} fee record${
          result.data.created === 1 ? "" : "s"
        } for ${month} ${year}.`
      );
    }
    router.refresh();
  }

  return (
    <Button onClick={handleClick} disabled={pending}>
      {pending ? (
        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
      ) : (
        <Sparkles className="mr-2 h-4 w-4" />
      )}
      Generate Fees for {month}
    </Button>
  );
}
