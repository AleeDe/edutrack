"use client";

import { Check, Copy } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { copyTextToClipboard } from "@/lib/share-file";

/**
 * Shown after an image has been copied to the clipboard.
 *
 * Explains the two-step paste, and holds the caption so it can be copied
 * separately — the clipboard can only carry one thing at a time, and the
 * image is occupying it.
 */
export function PasteHelperDialog({
  open,
  onOpenChange,
  caption,
  recipientName,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  caption: string;
  recipientName?: string;
}) {
  const [copied, setCopied] = useState(false);

  async function copyCaption() {
    const ok = await copyTextToClipboard(caption);
    if (!ok) {
      toast.error("Could not copy the message — select and copy it manually.");
      return;
    }

    setCopied(true);
    toast.success("Message copied — paste it in WhatsApp's caption box.");
    // Reset so the button can be used again for the next recipient.
    setTimeout(() => setCopied(false), 3000);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <div className="space-y-4">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">
              Image copied ✅
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              {recipientName
                ? `WhatsApp is opening ${recipientName}'s chat.`
                : "WhatsApp is opening."}{" "}
              Press <kbd className="rounded border px-1">Ctrl</kbd>+
              <kbd className="rounded border px-1">V</kbd> in the chat to paste
              the image.
            </p>
          </div>

          <ol className="space-y-2 rounded-lg bg-slate-50 p-3 text-sm text-slate-700">
            <li>
              <strong>1.</strong> Click the WhatsApp tab
            </li>
            <li>
              <strong>2.</strong> Press Ctrl+V — the image appears with an
              &ldquo;Add a message&rdquo; box
            </li>
            <li>
              <strong>3.</strong> Copy the message below, paste it in that box,
              and send
            </li>
          </ol>

          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <span className="text-xs font-medium uppercase tracking-wide text-slate-500">
                Message
              </span>
              <Button size="sm" variant="outline" onClick={copyCaption}>
                {copied ? (
                  <Check className="mr-2 h-3.5 w-3.5 text-emerald-600" />
                ) : (
                  <Copy className="mr-2 h-3.5 w-3.5" />
                )}
                {copied ? "Copied" : "Copy message"}
              </Button>
            </div>
            {/* Selectable, so the caption can still be grabbed by hand if the
                clipboard write is blocked. */}
            <pre className="max-h-48 overflow-y-auto whitespace-pre-wrap rounded-lg border border-slate-200 bg-white p-3 font-sans text-xs text-slate-700">
              {caption}
            </pre>
          </div>

          <Button className="w-full" onClick={() => onOpenChange(false)}>
            Done
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
