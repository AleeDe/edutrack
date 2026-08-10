/**
 * Sharing a generated file (invoice PDF, QR card) to WhatsApp without a
 * gateway API.
 *
 * The hard constraint: a web page cannot attach a file to WhatsApp Web. wa.me
 * links carry text only — there is no attachment parameter — and no site can
 * write into WhatsApp's file picker. So there are exactly three routes, best
 * first:
 *
 *   1. Web Share API with files. The OS share sheet opens with the PDF
 *      already attached; the user picks WhatsApp and the contact. This is a
 *      real attachment, one tap, no typing. Android/iOS and Safari support it
 *      well; desktop Chrome is inconsistent, hence the checks below.
 *
 *   2. Download + open WhatsApp. The file lands in Downloads and WhatsApp Web
 *      opens on the right chat with the message prefilled. The user attaches
 *      the file by hand — two extra clicks, but it always works.
 *
 *   3. Text only. No file at all.
 *
 * shareFile() picks the best available at runtime rather than assuming.
 */

export type ShareOutcome =
  | { method: "share-sheet"; ok: true }
  | { method: "clipboard"; ok: true }
  | { method: "download-and-open"; ok: true }
  | { method: "cancelled"; ok: false };

/**
 * Callback used to hand the caption back to the UI after an image is copied.
 *
 * The image occupies the clipboard, so the caption cannot sit there too. The
 * UI shows it with a "Copy message" button instead, for WhatsApp's own "Add a
 * message" box on the paste dialog.
 */
export type CaptionHandler = (caption: string) => void;

export interface ShareFileInput {
  /** Raw base64, no data: prefix. */
  base64: string;
  fileName: string;
  mimeType: string;
  /** Message text — the share sheet's body, or the wa.me prefill. */
  message: string;
  /** Digits-only recipient, e.g. 923001234567. Enables the wa.me fallback. */
  number?: string | null;
}

/** base64 → File, so it can be handed to the share sheet or downloaded. */
export function base64ToFile(
  base64: string,
  fileName: string,
  mimeType: string
): File {
  // Strip a data: prefix if one slipped through.
  const clean = base64.replace(/^data:[^;]+;base64,/, "");
  const binary = atob(clean);

  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }

  return new File([bytes], fileName, { type: mimeType });
}

/**
 * Whether this is a touch device (phone or tablet).
 *
 * Capability alone is the wrong signal for routing. Chrome on Windows 11
 * fully supports sharing files, but the OS share sheet it opens is a detour:
 * the user must find the contact in a grid, and the caption is usually
 * dropped. On a phone the same sheet is the fastest path there is.
 *
 * So the share sheet is chosen by device type, not by support.
 */
export function isTouchDevice(): boolean {
  if (typeof window === "undefined") return false;

  // coarse pointer = finger. Desktops with a touchscreen still report a fine
  // pointer from their mouse, so this doesn't misfire on touch-enabled PCs.
  const coarse = window.matchMedia?.("(pointer: coarse)").matches ?? false;
  const noHover = window.matchMedia?.("(hover: none)").matches ?? false;

  return coarse && noHover;
}

/**
 * Whether this browser can share this actual file.
 *
 * canShare({files}) must be called with the real File: browsers reject some
 * types, and Chrome on Windows advertises navigator.share yet fails on files.
 */
export function canShareFile(file: File): boolean {
  if (typeof navigator === "undefined") return false;
  if (typeof navigator.share !== "function") return false;
  if (typeof navigator.canShare !== "function") return false;

  try {
    return navigator.canShare({ files: [file] });
  } catch {
    return false;
  }
}

/** Saves the file to the user's Downloads folder. */
export function downloadFile(file: File): void {
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");

  link.href = url;
  link.download = file.name;
  document.body.appendChild(link);
  link.click();
  link.remove();

  // Revoking immediately can cancel the download in some browsers.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/**
 * Whether this browser can put a PNG on the clipboard.
 *
 * Only a small allowlist of formats is permitted — image/png is in it,
 * application/pdf is not, and never will be. That is why the clipboard route
 * exists for images only; a PDF has to go through the file picker.
 */
export function canCopyImage(): boolean {
  if (typeof navigator === "undefined") return false;
  if (!navigator.clipboard || typeof navigator.clipboard.write !== "function") {
    return false;
  }
  if (typeof ClipboardItem === "undefined") return false;

  // supports() is newer than write(); absent means the browser predates the
  // check but still handles PNG, which every implementation of write() does.
  if (typeof ClipboardItem.supports === "function") {
    try {
      return ClipboardItem.supports("image/png");
    } catch {
      return true;
    }
  }
  return true;
}

/**
 * Copies a PNG to the clipboard so it can be pasted straight into a chat.
 *
 * This is the shortest desktop route: no download, no file picker — the user
 * presses Ctrl+V in WhatsApp and the image is attached.
 *
 * The ClipboardItem is constructed with the Blob promise directly rather than
 * an awaited Blob: Safari loses the user-gesture context across an await and
 * rejects the write.
 */
export async function copyImageToClipboard(
  base64: string,
  mimeType = "image/png"
): Promise<boolean> {
  if (!canCopyImage()) return false;

  try {
    const file = base64ToFile(base64, "image.png", mimeType);
    await navigator.clipboard.write([
      new ClipboardItem({ [mimeType]: file }),
    ]);
    return true;
  } catch {
    // Denied permission, no focus, or an unsupported type — the caller falls
    // back to downloading.
    return false;
  }
}

/** Copies plain text, for the caption after an image has been pasted. */
export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (typeof navigator === "undefined" || !navigator.clipboard) return false;

  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/**
 * Opens WhatsApp on a chat.
 *
 * `text` is deliberately optional. When an image is about to be pasted, the
 * prefill must be omitted: pasting replaces the composer contents, so a
 * ?text= prefill is discarded anyway, and WhatsApp shows its own "Add a
 * message" box on the paste dialog instead. Passing both made the paste land
 * on the contact picker with an empty caption.
 */
export function openWhatsApp(
  number: string | null | undefined,
  text?: string
) {
  const encoded = text ? encodeURIComponent(text) : "";

  let url: string;
  if (number) {
    // A bare wa.me/<number> opens that chat directly, ready for a paste.
    url = encoded
      ? `https://wa.me/${number}?text=${encoded}`
      : `https://wa.me/${number}`;
  } else {
    // No number: WhatsApp opens its contact picker.
    url = encoded
      ? `https://api.whatsapp.com/send?text=${encoded}`
      : "https://web.whatsapp.com/";
  }

  window.open(url, "_blank", "noopener,noreferrer");
}

/**
 * Shares a file to WhatsApp by the best route this device supports.
 *
 * Returns which route was taken so the caller can tell the user what to do
 * next — "sent" and "now attach the file" need different messages.
 */
export async function shareFile(
  input: ShareFileInput
): Promise<ShareOutcome> {
  const file = base64ToFile(input.base64, input.fileName, input.mimeType);

  // Route 1 — native share sheet with the file attached. Touch devices only:
  // on a desktop the OS sheet is slower than downloading and attaching, and
  // it can send to the wrong contact. See isTouchDevice().
  if (isTouchDevice() && canShareFile(file)) {
    try {
      await navigator.share({
        files: [file],
        // Title and text both appear depending on the target app.
        title: input.fileName,
        text: input.message,
      });
      return { method: "share-sheet", ok: true };
    } catch (error) {
      // AbortError means the user dismissed the sheet deliberately — that is
      // not a failure, and must not silently fall through to a download.
      if (error instanceof Error && error.name === "AbortError") {
        return { method: "cancelled", ok: false };
      }
      // Any other error: fall through to the download route below.
    }
  }

  // Route 2 — download the file, then open the chat so it can be attached.
  downloadFile(file);
  openWhatsApp(input.number, input.message);
  return { method: "download-and-open", ok: true };
}

/**
 * Shares an image, preferring the clipboard on desktop.
 *
 * Routing is by device type, not capability. Desktop Chrome can open the OS
 * share sheet, but that sheet is a detour on a PC: the contact has to be
 * hunted down in a grid, it may not be the right parent, and the caption is
 * usually dropped. The clipboard instead opens the correct chat directly.
 *
 * On a phone the share sheet is the fastest route available, so it wins there.
 *
 * PDFs cannot take the clipboard route — it rejects application/pdf — so they
 * keep using shareFile().
 */
export async function shareImage(
  input: ShareFileInput & { preferClipboard?: boolean }
): Promise<ShareOutcome> {
  const file = base64ToFile(input.base64, input.fileName, input.mimeType);

  // Phones and tablets: the share sheet attaches and sends in one gesture.
  if (isTouchDevice() && canShareFile(file)) {
    try {
      await navigator.share({
        files: [file],
        title: input.fileName,
        text: input.message,
      });
      return { method: "share-sheet", ok: true };
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") {
        return { method: "cancelled", ok: false };
      }
    }
  }

  // Desktop: copy, then open the chat ready for Ctrl+V.
  //
  // No ?text= here. The paste replaces whatever is in the composer, so a
  // prefill is lost — and supplying both made WhatsApp open its "Send message
  // to" picker with an empty caption instead of the chat itself.
  if (input.preferClipboard !== false) {
    const copied = await copyImageToClipboard(input.base64, input.mimeType);
    if (copied) {
      openWhatsApp(input.number);
      return { method: "clipboard", ok: true };
    }
  }

  // Fallback: the file goes through the picker, so the prefill survives and
  // is worth sending.
  downloadFile(file);
  openWhatsApp(input.number, input.message);
  return { method: "download-and-open", ok: true };
}
