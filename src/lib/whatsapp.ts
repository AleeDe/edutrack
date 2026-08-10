import "server-only";

import { getEvolutionConfig } from "@/lib/env";
import { normalizeWhatsAppNumber } from "@/lib/format";

export interface SendResult {
  success: boolean;
  error?: string;
}

/**
 * Sends one WhatsApp text message through Evolution API.
 *
 * Never throws — callers send in bulk and need a per-recipient outcome
 * rather than an aborted batch.
 */
/** Largest base64 payload Evolution will accept reliably (~5–6 MB decoded). */
const MAX_MEDIA_BYTES = 4 * 1024 * 1024;

export interface SendMediaOptions {
  /** "document" for a PDF, "image" for a PNG/JPEG. */
  mediatype: "document" | "image";
  mimetype: string;
  /** Base64 WITHOUT the data: prefix, or a public https URL. */
  media: string;
  /** Shown as the attachment's name in the chat. */
  fileName: string;
  /** Message text sent alongside the attachment. */
  caption?: string;
}

/**
 * Sends a file (PDF invoice, QR card image) through Evolution API.
 *
 * This is the only way to attach a file — wa.me links can prefill text but
 * carry no attachment parameter, which is why the click-to-chat buttons on
 * /invoices open WhatsApp with a message the admin still has to send.
 *
 * Never throws, matching sendWhatsApp: bulk callers need a per-recipient
 * outcome rather than an aborted batch.
 */
export async function sendWhatsAppMedia(
  number: string,
  options: SendMediaOptions
): Promise<SendResult> {
  const config = getEvolutionConfig();
  if (!config) {
    return {
      success: false,
      error:
        "WhatsApp is not configured. Set EVOLUTION_API_URL, EVOLUTION_API_KEY and EVOLUTION_INSTANCE_NAME in .env.local.",
    };
  }

  const normalized = normalizeWhatsAppNumber(number);
  if (!normalized) {
    return { success: false, error: `Invalid WhatsApp number: "${number}".` };
  }

  // Accept a data-URI too, since that's what FileReader and canvas produce.
  const media = options.media.replace(/^data:[^;]+;base64,/, "");
  if (!media) {
    return { success: false, error: "No file content to send." };
  }

  const isUrl = /^https?:\/\//i.test(media);
  if (!isUrl) {
    // base64 inflates by ~4/3; check the decoded size against the API limit.
    const bytes = Math.floor((media.length * 3) / 4);
    if (bytes > MAX_MEDIA_BYTES) {
      return {
        success: false,
        error: `File is too large to send (${(bytes / 1024 / 1024).toFixed(
          1
        )} MB). The limit is ${MAX_MEDIA_BYTES / 1024 / 1024} MB.`,
      };
    }
  }

  const endpoint = `${config.url}/message/sendMedia/${encodeURIComponent(
    config.instance
  )}`;

  try {
    const controller = new AbortController();
    // Media uploads are far slower than text; 20s times out on real invoices.
    const timeout = setTimeout(() => controller.abort(), 60_000);

    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: config.key,
      },
      body: JSON.stringify({
        number: normalized,
        mediatype: options.mediatype,
        mimetype: options.mimetype,
        media,
        fileName: options.fileName,
        ...(options.caption ? { caption: options.caption } : {}),
      }),
      signal: controller.signal,
      cache: "no-store",
    }).finally(() => clearTimeout(timeout));

    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      return {
        success: false,
        error:
          `Evolution API returned ${response.status}` +
          (detail ? `: ${detail.slice(0, 200)}` : ""),
      };
    }

    return { success: true };
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      return { success: false, error: "Evolution API timed out after 60s." };
    }
    return {
      success: false,
      error:
        error instanceof Error
          ? error.message
          : "Unknown error contacting Evolution API.",
    };
  }
}

export async function sendWhatsApp(
  number: string,
  message: string
): Promise<SendResult> {
  const config = getEvolutionConfig();
  if (!config) {
    return {
      success: false,
      error:
        "WhatsApp is not configured. Set EVOLUTION_API_URL, EVOLUTION_API_KEY and EVOLUTION_INSTANCE_NAME in .env.local.",
    };
  }

  const normalized = normalizeWhatsAppNumber(number);
  if (!normalized) {
    return { success: false, error: `Invalid WhatsApp number: "${number}".` };
  }

  if (!message.trim()) {
    return { success: false, error: "Message is empty." };
  }

  const endpoint = `${config.url}/message/sendText/${encodeURIComponent(
    config.instance
  )}`;

  try {
    // Don't let one unreachable host stall an entire reminder batch.
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 20_000);

    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: config.key,
      },
      body: JSON.stringify({
        number: normalized,
        text: message,
      }),
      signal: controller.signal,
      cache: "no-store",
    }).finally(() => clearTimeout(timeout));

    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      return {
        success: false,
        error:
          `Evolution API returned ${response.status}` +
          (detail ? `: ${detail.slice(0, 200)}` : ""),
      };
    }

    return { success: true };
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      return { success: false, error: "Evolution API timed out after 20s." };
    }
    return {
      success: false,
      error:
        error instanceof Error ? error.message : "Unknown error contacting Evolution API.",
    };
  }
}
