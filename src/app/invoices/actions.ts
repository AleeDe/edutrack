"use server";

import { revalidatePath } from "next/cache";

import { createSupabaseAdminClient } from "@/lib/supabase/server";
import type { ActionResult } from "@/lib/types";

export interface InvoiceDelivery {
  family_key: string;
  month: string;
  year: number;
  /** Send a follow-up reminder for this invoice. */
  followup: boolean;
  /** Send the invoice even once it is fully paid. */
  send_if_paid: boolean;
  followup_sent_at: string | null;
  followup_count: number;
}

/** Delivery rows for one period, keyed by family. */
export async function getDeliveryMap(
  month: string,
  year: number
): Promise<Map<string, InvoiceDelivery>> {
  const supabase = createSupabaseAdminClient();
  const { data } = await supabase
    .from("invoice_delivery")
    .select("*")
    .eq("month", month)
    .eq("year", year);

  const map = new Map<string, InvoiceDelivery>();
  for (const row of (data ?? []) as InvoiceDelivery[]) {
    map.set(row.family_key, row);
  }
  return map;
}

/**
 * Sets one of the two delivery flags.
 *
 * Upserts on the (family, period) pair, so the first toggle creates the row
 * and later ones edit it — no separate "initialise" step.
 */
export async function setDeliveryFlag(
  familyKey: string,
  month: string,
  year: number,
  field: "followup" | "send_if_paid",
  value: boolean
): Promise<ActionResult<InvoiceDelivery>> {
  const supabase = createSupabaseAdminClient();

  const { data, error } = await supabase
    .from("invoice_delivery")
    .upsert(
      { family_key: familyKey, month, year, [field]: value },
      { onConflict: "family_key,month,year" }
    )
    .select()
    .single();

  if (error) return { ok: false, error: error.message };

  revalidatePath("/invoices");
  return { ok: true, data: data as InvoiceDelivery };
}

/**
 * Records that a follow-up was sent.
 *
 * The count drives the message's tone — a third reminder reads differently
 * from a first — so it is incremented here rather than in the client, where a
 * double-click could inflate it.
 */
export async function recordFollowupSent(
  familyKey: string,
  month: string,
  year: number
): Promise<ActionResult<InvoiceDelivery>> {
  const supabase = createSupabaseAdminClient();

  const { data: existing } = await supabase
    .from("invoice_delivery")
    .select("followup_count")
    .eq("family_key", familyKey)
    .eq("month", month)
    .eq("year", year)
    .maybeSingle();

  const nextCount = ((existing?.followup_count as number) ?? 0) + 1;

  const { data, error } = await supabase
    .from("invoice_delivery")
    .upsert(
      {
        family_key: familyKey,
        month,
        year,
        followup_sent_at: new Date().toISOString(),
        followup_count: nextCount,
      },
      { onConflict: "family_key,month,year" }
    )
    .select()
    .single();

  if (error) return { ok: false, error: error.message };

  revalidatePath("/invoices");
  return { ok: true, data: data as InvoiceDelivery };
}
