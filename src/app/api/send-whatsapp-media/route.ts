import { NextResponse } from "next/server";

import { isWhatsAppConfigured } from "@/lib/env";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import { sendWhatsAppMedia } from "@/lib/whatsapp";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Base64 PDFs are large; Next caps route bodies at 1 MB by default. */
export const maxDuration = 60;

interface SendMediaRequest {
  number?: unknown;
  media?: unknown;
  fileName?: unknown;
  mediatype?: unknown;
  mimetype?: unknown;
  caption?: unknown;
  studentId?: unknown;
}

/**
 * POST /api/send-whatsapp-media
 * Body: { number, media (base64 or url), fileName, mediatype, mimetype,
 *         caption?, studentId? }
 *
 * Sends one file — an invoice PDF or a QR card image — and logs the attempt.
 * The PDF is generated in the browser (html2pdf) and posted here as base64,
 * because Evolution must be called with the server-side API key.
 */
export async function POST(request: Request) {
  let body: SendMediaRequest;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { success: false, error: "Request body must be valid JSON." },
      { status: 400 }
    );
  }

  const { number, media, fileName, mediatype, mimetype, caption, studentId } =
    body;

  if (typeof number !== "string" || !number.trim()) {
    return NextResponse.json(
      { success: false, error: "`number` is required." },
      { status: 400 }
    );
  }

  if (typeof media !== "string" || !media.trim()) {
    return NextResponse.json(
      { success: false, error: "`media` is required." },
      { status: 400 }
    );
  }

  if (typeof fileName !== "string" || !fileName.trim()) {
    return NextResponse.json(
      { success: false, error: "`fileName` is required." },
      { status: 400 }
    );
  }

  // Only the two types this app actually produces are accepted, so a bad
  // value can't be forwarded to Evolution as-is.
  const type = mediatype === "image" ? "image" : "document";
  const mime =
    typeof mimetype === "string" && mimetype.trim()
      ? mimetype
      : type === "image"
        ? "image/png"
        : "application/pdf";

  if (!isWhatsAppConfigured()) {
    return NextResponse.json(
      {
        success: false,
        error:
          "WhatsApp is not configured. Add EVOLUTION_API_KEY to .env.local — see WHATSAPP_SETUP.md.",
      },
      { status: 503 }
    );
  }

  const result = await sendWhatsAppMedia(number, {
    mediatype: type,
    mimetype: mime,
    media,
    fileName,
    caption: typeof caption === "string" ? caption : undefined,
  });

  // Log the attempt. The base64 blob must never reach the log table, so only
  // the caption and filename are recorded.
  if (typeof studentId === "string" && studentId) {
    try {
      const supabase = createSupabaseAdminClient();
      await supabase.from("whatsapp_logs").insert({
        student_id: studentId,
        message:
          (typeof caption === "string" && caption ? `${caption}\n` : "") +
          `[attachment: ${fileName}]`,
        status: result.success ? "sent" : "failed",
      });
    } catch (error) {
      console.error("Failed to write whatsapp_logs entry:", error);
    }
  }

  return NextResponse.json(result, { status: result.success ? 200 : 502 });
}
