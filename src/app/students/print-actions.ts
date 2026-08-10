"use server";

import { INSTITUTE } from "@/lib/institute";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import {
  listPrinterPorts,
  printCards,
  type CardStudent,
} from "@/lib/thermal-print";
import type { ActionResult } from "@/lib/types";

export interface PrintOptions {
  /** Trim the card to fit a 40mm die-cut label. */
  compact?: boolean;
  /** Send the QR as a bitmap, for firmware without a native QR command. */
  raster?: boolean;
  /** Serial port override; auto-detected when omitted. */
  port?: string;
}

/**
 * Prints ID cards on the thermal printer attached to the server.
 *
 * Student rows are re-read here rather than trusted from the client, so a
 * tampered request cannot print a card for an arbitrary id — the QR payload
 * is a signed attendance credential.
 */
export async function printIdCards(
  studentIds: string[],
  options: PrintOptions = {}
): Promise<ActionResult<{ printed: number; port?: string }>> {
  if (studentIds.length === 0) {
    return { ok: false, error: "Select at least one student." };
  }

  const supabase = createSupabaseAdminClient();
  const { data, error } = await supabase
    .from("students")
    .select("id, name, class_name, unique_code")
    .in("id", studentIds)
    .eq("active", true)
    .order("unique_code");

  if (error) return { ok: false, error: error.message };

  const students = (data ?? []) as CardStudent[];
  if (students.length === 0) {
    return { ok: false, error: "No active students matched the selection." };
  }

  const result = await printCards(students, {
    institute: INSTITUTE.name,
    compact: options.compact,
    raster: options.raster,
    port: options.port,
  });

  if (!result.ok) {
    return {
      ok: false,
      // A partial run is worth reporting: the roll already has those cards.
      error:
        result.printed > 0
          ? `Printed ${result.printed} of ${students.length}, then failed: ${result.error}`
          : result.error ?? "Printing failed.",
    };
  }

  return { ok: true, data: { printed: result.printed, port: result.port } };
}

/** Ports the server can see, for the printer picker in the dialog. */
export async function getPrinterPorts(): Promise<
  { path: string; label: string }[]
> {
  return listPrinterPorts();
}
