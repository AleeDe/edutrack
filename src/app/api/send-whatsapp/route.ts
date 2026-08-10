import { NextResponse } from "next/server";

import { isWhatsAppConfigured } from "@/lib/env";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import { sendWhatsApp } from "@/lib/whatsapp";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface SendRequest {
  number?: unknown;
  message?: unknown;
  studentId?: unknown;
}

/**
 * POST /api/send-whatsapp
 * Body: { number: string; message: string; studentId?: string }
 *
 * Sends one message and records the attempt in whatsapp_logs.
 * The /reminders page drives bulk sends by calling this once per student,
 * which keeps per-recipient progress reporting simple.
 */
export async function POST(request: Request) {
  let body: SendRequest;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { success: false, error: "Request body must be valid JSON." },
      { status: 400 }
    );
  }

  const { number, message, studentId } = body;

  if (typeof number !== "string" || !number.trim()) {
    return NextResponse.json(
      { success: false, error: "`number` is required." },
      { status: 400 }
    );
  }

  if (typeof message !== "string" || !message.trim()) {
    return NextResponse.json(
      { success: false, error: "`message` is required." },
      { status: 400 }
    );
  }

  if (!isWhatsAppConfigured()) {
    return NextResponse.json(
      {
        success: false,
        error:
          "WhatsApp is not configured. Add EVOLUTION_API_URL, EVOLUTION_API_KEY and EVOLUTION_INSTANCE_NAME to .env.local.",
      },
      { status: 503 }
    );
  }

  const result = await sendWhatsApp(number, message);

  // Log the attempt (success or failure). A logging failure must not change
  // the outcome reported to the caller — the message really was sent.
  if (typeof studentId === "string" && studentId) {
    try {
      const supabase = createSupabaseAdminClient();
      await supabase.from("whatsapp_logs").insert({
        student_id: studentId,
        message,
        status: result.success ? "sent" : "failed",
      });
    } catch (error) {
      console.error("Failed to write whatsapp_logs entry:", error);
    }
  }

  return NextResponse.json(result, { status: result.success ? 200 : 502 });
}
