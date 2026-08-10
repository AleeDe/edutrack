"use client";

import {
  BellRing,
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  Loader2,
  MessageCircle,
  Printer,
  Search,
  X,
} from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { PasteHelperDialog } from "@/components/paste-helper-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  formatCurrency,
  formatTimestamp,
  invoiceNumber,
  normalizeWhatsAppNumber,
} from "@/lib/format";
import { buildFollowupMessage } from "@/lib/followup-message";
import { INSTITUTE } from "@/lib/institute";

import {
  recordFollowupSent,
  setDeliveryFlag,
  type InvoiceDelivery,
} from "./actions";
import {
  InvoiceDocument,
  invoiceStatus,
  type FamilyInvoiceCard,
} from "./invoice-document";

const PAGE_SIZE = 25;

type StatusFilter = "all" | "paid" | "partial" | "unpaid";

export function InvoicesClient({
  invoices,
  month,
  year,
  whatsappConfigured,
  delivery,
}: {
  invoices: FamilyInvoiceCard[];
  month: string;
  year: number;
  /** When false, the send button degrades to a wa.me text link. */
  whatsappConfigured: boolean;
  /** Per-family delivery flags for this period, keyed by family key. */
  delivery: Record<string, InvoiceDelivery>;
}) {
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<StatusFilter>("all");
  const [page, setPage] = useState(0);
  const [openKey, setOpenKey] = useState<string | null>(null);
  // Mounted only while printing — see printFiltered().
  const [printSheet, setPrintSheet] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [sending, setSending] = useState(false);
  // Set once an image is on the clipboard — drives the paste-helper dialog.
  const [pasteCaption, setPasteCaption] = useState<string | null>(null);
  const [pasteRecipient, setPasteRecipient] = useState<string>("");
  // Local mirror of the delivery flags so a toggle shows instantly rather
  // than waiting for the server round trip.
  const [flags, setFlags] = useState(delivery);
  const dialogInvoiceRef = useRef<HTMLDivElement>(null);
  const printSheetRef = useRef<HTMLDivElement>(null);

  /** Flags for a family, falling back to the table defaults. */
  const flagsFor = (key: string) => ({
    followup: flags[key]?.followup ?? true,
    sendIfPaid: flags[key]?.send_if_paid ?? true,
    followupCount: flags[key]?.followup_count ?? 0,
    followupSentAt: flags[key]?.followup_sent_at ?? null,
  });

  /** Optimistic toggle; reverts and reports if the write fails. */
  function toggleFlag(
    key: string,
    field: "followup" | "send_if_paid",
    value: boolean
  ) {
    const previous = flags[key];
    setFlags((current) => ({
      ...current,
      [key]: {
        ...(current[key] ?? {
          family_key: key,
          month,
          year,
          followup: true,
          send_if_paid: true,
          followup_sent_at: null,
          followup_count: 0,
        }),
        [field]: value,
      },
    }));

    void setDeliveryFlag(key, month, year, field, value).then((result) => {
      if (result.ok) {
        setFlags((current) => ({ ...current, [key]: result.data }));
      } else {
        // Put the checkbox back where it was — the write did not land.
        setFlags((current) => {
          const next = { ...current };
          if (previous) next[key] = previous;
          else delete next[key];
          return next;
        });
        toast.error(result.error);
      }
    });
  }

  /**
   * Sends a follow-up reminder for one invoice.
   *
   * The message escalates in warmth, never in pressure — see
   * buildFollowupMessage. The send count is recorded server-side so the tone
   * stays consistent across devices.
   */
  async function sendFollowup(invoice: FamilyInvoiceCard) {
    const number = normalizeWhatsAppNumber(invoice.whatsappNumber);
    if (!number) {
      toast.error(`No valid WhatsApp number for ${invoice.familyName}.`);
      return;
    }

    const { outstanding } = invoiceStatus(invoice);
    const message = buildFollowupMessage({
      fatherName: invoice.fatherName,
      familyName: invoice.familyName,
      studentNames: invoice.students.map((s) => s.name),
      invoiceNo: invoiceNumber(invoice.key, month, year),
      month,
      year,
      netPayable: invoice.netPayable,
      paid: invoice.paid,
      outstanding,
      previousCount: flagsFor(invoice.key).followupCount,
    });

    window.open(
      `https://wa.me/${number}?text=${encodeURIComponent(message)}`,
      "_blank",
      "noopener,noreferrer"
    );

    const result = await recordFollowupSent(invoice.key, month, year);
    if (result.ok) {
      setFlags((current) => ({ ...current, [invoice.key]: result.data }));
      toast.success(`Follow-up opened for ${invoice.familyName}.`);
    }
  }

  /**
   * Search matches family name, father name, any student's name or code, and
   * the invoice number — so the admin can paste any of them and land on the
   * right row.
   */
  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase();

    return invoices.filter((invoice) => {
      const { isPaid, isPartial } = invoiceStatus(invoice);
      if (status === "paid" && !isPaid) return false;
      if (status === "partial" && !isPartial) return false;
      if (status === "unpaid" && (isPaid || isPartial)) return false;

      if (!term) return true;

      return (
        invoice.familyName.toLowerCase().includes(term) ||
        invoice.fatherName.toLowerCase().includes(term) ||
        (invoice.whatsappNumber ?? "").includes(term) ||
        invoiceNumber(invoice.key, month, year).toLowerCase().includes(term) ||
        invoice.students.some(
          (s) =>
            s.name.toLowerCase().includes(term) ||
            s.code.toLowerCase().includes(term)
        )
      );
    });
  }, [invoices, query, status, month, year]);

  /**
   * What a bulk action actually sends: `filtered`, minus paid invoices the
   * admin has opted out of via "Send if Paid". Unchecking the box has to
   * exclude the invoice from the batch, or the flag means nothing.
   */
  const sendable = filtered.filter((invoice) => {
    const { isPaid } = invoiceStatus(invoice);
    if (!isPaid) return true;
    return flags[invoice.key]?.send_if_paid ?? true;
  });

  const excludedCount = filtered.length - sendable.length;

  // A filter change can leave the current page past the end of the results.
  const pageCount = Math.max(Math.ceil(filtered.length / PAGE_SIZE), 1);
  const safePage = Math.min(page, pageCount - 1);
  const visible = filtered.slice(
    safePage * PAGE_SIZE,
    safePage * PAGE_SIZE + PAGE_SIZE
  );

  const open = invoices.find((i) => i.key === openKey) ?? null;

  const filteredTotal = filtered.reduce(
    (sum, i) => sum + invoiceStatus(i).outstanding,
    0
  );

  function resetFilters(next: () => void) {
    next();
    setPage(0);
  }

  /**
   * Prints exactly what's in `filtered` — never the whole roster.
   *
   * The print sheet is mounted only for the duration of the print, so a
   * thousand invoice documents never sit in the live DOM slowing the page
   * down. React needs a paint before window.print() can see them, hence the
   * rAF hop.
   */
  async function downloadFiltered() {
    if (downloading || sendable.length === 0) return;

    setDownloading(true);
    setPrintSheet(true);

    try {
      // React must paint the sheet before html2canvas can capture it.
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
      );

      const node = printSheetRef.current;
      if (!node) throw new Error("Could not build the invoice sheet.");

      const { downloadElementAsPdf } = await import("@/lib/pdf");
      await downloadElementAsPdf(
        node,
        `Invoices-${month}-${year}-${sendable.length}`
      );
      toast.success(`${sendable.length} invoices downloaded.`);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Could not generate the PDF."
      );
    } finally {
      setPrintSheet(false);
      setDownloading(false);
    }
  }

  /** Falls back to the browser's print dialog for a physical copy. */
  function printOne() {
    document.body.classList.add("printing-one");
    const cleanup = () => {
      document.body.classList.remove("printing-one");
      window.removeEventListener("afterprint", cleanup);
    };
    window.addEventListener("afterprint", cleanup);
    window.print();
  }

  /** Renders the open invoice to a PDF and downloads it — no print dialog. */
  async function downloadOne() {
    if (!open || downloading) return;

    const node = dialogInvoiceRef.current?.querySelector<HTMLElement>(
      "[data-invoice]"
    );
    if (!node) {
      toast.error("Could not find the invoice to export.");
      return;
    }

    setDownloading(true);
    try {
      const { downloadElementAsPdf } = await import("@/lib/pdf");
      await downloadElementAsPdf(
        node,
        `${invoiceNumber(open.key, month, year)}-${open.familyName}`
      );
      toast.success("Invoice downloaded.");
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Could not generate the PDF."
      );
    } finally {
      setDownloading(false);
    }
  }

  /**
   * Renders the open invoice to a PDF and sends it through Evolution API as a
   * real WhatsApp attachment.
   *
   * The PDF is built here in the browser (same renderer as Download PDF, so
   * the parent gets exactly what the admin sees) and posted as base64 — the
   * Evolution key is server-side only, so the send itself has to happen there.
   */
  async function sendPdfViaWhatsApp(invoice: FamilyInvoiceCard) {
    const number = normalizeWhatsAppNumber(invoice.whatsappNumber);
    if (!number) {
      toast.error(`No valid WhatsApp number for ${invoice.familyName}.`);
      return;
    }

    const node = dialogInvoiceRef.current?.querySelector<HTMLElement>(
      "[data-invoice]"
    );
    if (!node) {
      toast.error("Could not find the invoice to send.");
      return;
    }

    setSending(true);
    const toastId = toast.loading(`Preparing invoice for ${invoice.familyName}…`);

    try {
      const { elementToPdfBase64 } = await import("@/lib/pdf");
      const invoiceNo = invoiceNumber(invoice.key, month, year);
      const media = await elementToPdfBase64(
        node,
        `${invoiceNo}-${invoice.familyName}`
      );

      toast.loading("Sending on WhatsApp…", { id: toastId });

      const response = await fetch("/api/send-whatsapp-media", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          number,
          media,
          mediatype: "document",
          mimetype: "application/pdf",
          fileName: `${invoiceNo}.pdf`,
          caption: whatsappMessage(invoice),
          studentId: invoice.students[0]?.id,
        }),
      });

      const result = (await response.json()) as {
        success: boolean;
        error?: string;
      };

      if (result.success) {
        toast.success(`Invoice sent to ${invoice.familyName}.`, { id: toastId });
      } else {
        toast.error(result.error ?? "Could not send the invoice.", {
          id: toastId,
        });
      }
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Could not send the invoice.",
        { id: toastId }
      );
    } finally {
      setSending(false);
    }
  }

  /**
   * Shares the invoice PDF without any gateway API.
   *
   * On a phone (and Safari) the OS share sheet opens with the PDF already
   * attached — pick WhatsApp, pick the contact, done. Where that isn't
   * supported the PDF downloads and WhatsApp opens on the right chat with the
   * message ready, so the admin only has to attach the file.
   *
   * See src/lib/share-file.ts for why there is no way to attach it directly.
   */
  async function sharePdfToWhatsApp(invoice: FamilyInvoiceCard) {
    const number = normalizeWhatsAppNumber(invoice.whatsappNumber);

    const node = dialogInvoiceRef.current?.querySelector<HTMLElement>(
      "[data-invoice]"
    );
    if (!node) {
      toast.error("Could not find the invoice to share.");
      return;
    }

    setSending(true);
    const toastId = toast.loading("Preparing the invoice PDF…");

    try {
      const [{ elementToPdfBase64 }, { shareFile }] = await Promise.all([
        import("@/lib/pdf"),
        import("@/lib/share-file"),
      ]);

      const invoiceNo = invoiceNumber(invoice.key, month, year);
      const base64 = await elementToPdfBase64(
        node,
        `${invoiceNo}-${invoice.familyName}`
      );

      const outcome = await shareFile({
        base64,
        fileName: `${invoiceNo}.pdf`,
        mimeType: "application/pdf",
        message: whatsappMessage(invoice),
        number,
      });

      if (outcome.method === "share-sheet") {
        toast.success("Invoice shared.", { id: toastId });
      } else if (outcome.method === "download-and-open") {
        // The user must attach the file themselves, so say so explicitly
        // rather than implying it was sent.
        toast.success(
          `PDF downloaded as ${invoiceNo}.pdf — attach it in the WhatsApp tab (📎).`,
          { id: toastId, duration: 8000 }
        );
      } else {
        toast.dismiss(toastId);
      }
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Could not share the invoice.",
        { id: toastId }
      );
    } finally {
      setSending(false);
    }
  }

  /**
   * Shares the invoice as a PNG rather than a PDF.
   *
   * The clipboard only accepts a short allowlist of formats — image/png is on
   * it, application/pdf is not — so this is the only route that skips the file
   * picker entirely: copy, switch to WhatsApp, Ctrl+V.
   */
  async function shareInvoiceImage(invoice: FamilyInvoiceCard) {
    const number = normalizeWhatsAppNumber(invoice.whatsappNumber);

    const node = dialogInvoiceRef.current?.querySelector<HTMLElement>(
      "[data-invoice]"
    );
    if (!node) {
      toast.error("Could not find the invoice to share.");
      return;
    }

    setSending(true);
    const toastId = toast.loading("Rendering the invoice…");

    try {
      const [{ default: html2canvas }, { shareImage }] = await Promise.all([
        import("html2canvas"),
        import("@/lib/share-file"),
      ]);

      const canvas = await html2canvas(node, {
        // 2× keeps the stamp and figures legible after WhatsApp recompresses.
        scale: 2,
        backgroundColor: "#ffffff",
        logging: false,
        useCORS: true,
        // The invoice lives inside a scrollable dialog. Without these,
        // html2canvas captures only the part currently in view and clips the
        // rest — the "BILL TO" block came out cut off mid-line.
        scrollX: 0,
        scrollY: 0,
        windowWidth: node.scrollWidth,
        windowHeight: node.scrollHeight,
        width: node.scrollWidth,
        height: node.scrollHeight,
      });

      const base64 = canvas
        .toDataURL("image/png")
        .replace(/^data:image\/png;base64,/, "");

      const invoiceNo = invoiceNumber(invoice.key, month, year);
      const outcome = await shareImage({
        base64,
        fileName: `${invoiceNo}.png`,
        mimeType: "image/png",
        message: whatsappMessage(invoice),
        number,
      });

      if (outcome.method === "share-sheet") {
        toast.success("Invoice shared.", { id: toastId });
      } else if (outcome.method === "clipboard") {
        // The image holds the clipboard, so the caption is handed to a dialog
        // with its own copy button rather than being lost.
        toast.dismiss(toastId);
        setPasteCaption(whatsappMessage(invoice));
        setPasteRecipient(invoice.familyName);
      } else if (outcome.method === "download-and-open") {
        toast.success(
          `Saved as ${invoiceNo}.png — attach it in the WhatsApp tab (📎).`,
          { id: toastId, duration: 8000 }
        );
      } else {
        toast.dismiss(toastId);
      }
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Could not share the invoice.",
        { id: toastId }
      );
    } finally {
      setSending(false);
    }
  }

  /**
   * The message body, shared by the attachment caption and the wa.me text.
   *
   * WhatsApp markdown: *bold*, _italic_, ```mono```. The tone stays warm and
   * respectful — this goes to parents, and a fee reminder that reads like a
   * debt collection notice sours the relationship.
   */
  function whatsappMessage(invoice: FamilyInvoiceCard) {
    const { outstanding, isPaid } = invoiceStatus(invoice);
    const invoiceNo = invoiceNumber(invoice.key, month, year);

    // Short on purpose. The invoice image already shows every figure, so
    // repeating the full breakdown here just gives the parent a wall of text
    // to scroll past. Only the essentials go in the caption.
    const lines = [
      `Assalam o Alaikum *${invoice.fatherName}* sahab! 🙏`,
      "",
      isPaid
        ? `${month} ${year} ki fees mausool ho gayi hai — bohot shukriya! ✅`
        : invoice.paid > 0
          ? `${month} ${year} ki fee invoice. Baqaya: *${formatCurrency(
              outstanding
            )}*`
          : `${month} ${year} ki fee invoice: *${formatCurrency(
              outstanding
            )}*`,
      "",
      `🧾 ${invoiceNo}`,
      "",
      isPaid
        ? "Shukriya! 🤲"
        : "Tafseel invoice mein hai. Kisi bhi sawal ke liye raabta karein. 🤲",
      "",
      `_${INSTITUTE.name}_`,
    ];

    return lines.join("\n");
  }

  return (
    <>
      {/* ---------------------------------------------------------------- */}
      {/* Toolbar                                                           */}
      {/* ---------------------------------------------------------------- */}
      <div className="no-print mb-4 flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <Input
            value={query}
            onChange={(e) => resetFilters(() => setQuery(e.target.value))}
            placeholder="Search student name, code (STU-001), invoice no, father name, phone…"
            className="pl-9 pr-9"
          />
          {query && (
            <button
              type="button"
              onClick={() => resetFilters(() => setQuery(""))}
              aria-label="Clear search"
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        <Select
          value={status}
          onValueChange={(v) =>
            resetFilters(() => setStatus(v as StatusFilter))
          }
        >
          <SelectTrigger className="w-full sm:w-40">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All status</SelectItem>
            <SelectItem value="unpaid">Unpaid</SelectItem>
            <SelectItem value="partial">Partial</SelectItem>
            <SelectItem value="paid">Paid</SelectItem>
          </SelectContent>
        </Select>

        <Button
          variant="outline"
          onClick={downloadFiltered}
          disabled={sendable.length === 0 || downloading}
          title="Downloads only the invoices matching the current search and filter."
        >
          {downloading ? (
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          ) : (
            <Download className="mr-2 h-4 w-4" />
          )}
          {downloading ? "Generating…" : `Download ${sendable.length} PDF`}
        </Button>
      </div>

      {/* ---------------------------------------------------------------- */}
      {/* Result summary                                                    */}
      {/* ---------------------------------------------------------------- */}
      <div className="no-print mb-3 flex flex-wrap items-baseline justify-between gap-2 text-sm">
        <span className="text-slate-500">
          {filtered.length === invoices.length
            ? `${invoices.length} families`
            : `${filtered.length} of ${invoices.length} families`}
          {/* Never let an invoice vanish from a batch silently. */}
          {excludedCount > 0 && (
            <span className="ml-2 text-amber-600">
              · {excludedCount} paid excluded
            </span>
          )}
        </span>
        <span className="text-slate-500">
          Outstanding:{" "}
          <span className="font-semibold text-slate-900">
            {formatCurrency(filteredTotal)}
          </span>
        </span>
      </div>

      {/* ---------------------------------------------------------------- */}
      {/* Table                                                             */}
      {/* ---------------------------------------------------------------- */}
      <Card className="no-print overflow-hidden">
        <div className="table-scroll overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Invoice No</TableHead>
                <TableHead>Family / Student</TableHead>
                <TableHead>Father Name</TableHead>
                <TableHead className="text-center">Students</TableHead>
                <TableHead className="text-right">Subtotal</TableHead>
                <TableHead className="text-right">Discount</TableHead>
                {/* Divider marks where the explanatory columns end and the
                    amounts actually owed begin. */}
                <TableHead className="border-l border-slate-200 text-right">
                  Net Payable
                </TableHead>
                <TableHead className="text-right">Balance</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-center" title="Send a follow-up reminder for this invoice">
                  Follow-up
                </TableHead>
                <TableHead className="text-center" title="Still send the invoice once it is fully paid">
                  Send if Paid
                </TableHead>
                <TableHead className="text-right">Action</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {visible.length === 0 && (
                <TableRow>
                  <TableCell
                    colSpan={12}
                    className="py-12 text-center text-sm text-slate-500"
                  >
                    {query || status !== "all"
                      ? "No invoices match your search."
                      : `No active students to invoice for ${month} ${year}.`}
                  </TableCell>
                </TableRow>
              )}

              {visible.map((invoice) => {
                const { outstanding, isPaid, isPartial } =
                  invoiceStatus(invoice);

                return (
                  <TableRow
                    key={invoice.key}
                    onClick={() => setOpenKey(invoice.key)}
                    className="cursor-pointer"
                  >
                    <TableCell className="font-mono text-xs text-slate-500">
                      {invoiceNumber(invoice.key, month, year)}
                      {invoice.generatedAt && (
                        <div className="font-sans text-[10px] text-slate-400">
                          {formatTimestamp(invoice.generatedAt)}
                        </div>
                      )}
                    </TableCell>
                    <TableCell>
                      <div className="font-medium text-slate-900">
                        {invoice.familyName}
                      </div>
                      {invoice.isFamily && (
                        <div className="truncate text-xs text-slate-500">
                          {invoice.students.map((s) => s.name).join(", ")}
                        </div>
                      )}
                    </TableCell>
                    <TableCell className="text-slate-600">
                      {invoice.fatherName}
                    </TableCell>
                    <TableCell className="text-center tabular-nums text-slate-600">
                      {invoice.students.length}
                    </TableCell>
                    <TableCell className="text-right tabular-nums text-slate-600">
                      {formatCurrency(invoice.subtotal)}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {invoice.discount > 0 ? (
                        <span className="text-emerald-600">
                          −{formatCurrency(invoice.discount)}
                        </span>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </TableCell>
                    <TableCell className="border-l border-slate-200 text-right tabular-nums">
                      {formatCurrency(invoice.netPayable)}
                    </TableCell>
                    <TableCell className="text-right font-semibold tabular-nums">
                      {formatCurrency(outstanding)}
                    </TableCell>
                    <TableCell>
                      {isPaid ? (
                        <Badge
                          variant="secondary"
                          className="bg-emerald-100 text-emerald-700 hover:bg-emerald-100"
                        >
                          Paid
                        </Badge>
                      ) : isPartial ? (
                        <Badge
                          variant="secondary"
                          className="bg-amber-100 text-amber-700 hover:bg-amber-100"
                        >
                          Partial
                        </Badge>
                      ) : (
                        <Badge
                          variant="secondary"
                          className="bg-slate-100 text-slate-600 hover:bg-slate-100"
                        >
                          Unpaid
                        </Badge>
                      )}
                    </TableCell>
                    {/* stopPropagation on the cells: the row opens the dialog,
                        and a checkbox click must not also do that. */}
                    <TableCell
                      className="text-center"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="flex flex-col items-center gap-1">
                        <Checkbox
                          checked={flagsFor(invoice.key).followup}
                          onCheckedChange={(value) =>
                            toggleFlag(invoice.key, "followup", value === true)
                          }
                          aria-label={`Send follow-up to ${invoice.familyName}`}
                        />
                        {flagsFor(invoice.key).followupCount > 0 && (
                          <span
                            className="text-[10px] text-slate-400"
                            title={
                              flagsFor(invoice.key).followupSentAt
                                ? `Last sent ${formatTimestamp(
                                    flagsFor(invoice.key).followupSentAt!
                                  )}`
                                : undefined
                            }
                          >
                            sent {flagsFor(invoice.key).followupCount}×
                          </span>
                        )}
                      </div>
                    </TableCell>
                    <TableCell
                      className="text-center"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <Checkbox
                        checked={flagsFor(invoice.key).sendIfPaid}
                        onCheckedChange={(value) =>
                          toggleFlag(invoice.key, "send_if_paid", value === true)
                        }
                        aria-label={`Send ${invoice.familyName}'s invoice even when paid`}
                      />
                    </TableCell>
                    <TableCell className="text-right">
                      <div
                        className="flex justify-end gap-1"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {/* Follow-up only makes sense while money is owed and
                            the admin hasn't opted this family out. */}
                        {outstanding > 0 &&
                          flagsFor(invoice.key).followup && (
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => void sendFollowup(invoice)}
                              disabled={
                                !normalizeWhatsAppNumber(invoice.whatsappNumber)
                              }
                              title={
                                normalizeWhatsAppNumber(invoice.whatsappNumber)
                                  ? `Send a follow-up reminder to ${invoice.fatherName}`
                                  : "No valid WhatsApp number saved."
                              }
                            >
                              <BellRing className="h-4 w-4 text-amber-600" />
                              <span className="sr-only">Send follow-up</span>
                            </Button>
                          )}
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => setOpenKey(invoice.key)}
                        >
                          View
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      </Card>

      {/* ---------------------------------------------------------------- */}
      {/* Pagination                                                        */}
      {/* ---------------------------------------------------------------- */}
      {pageCount > 1 && (
        <div className="no-print mt-4 flex items-center justify-between gap-3">
          <span className="text-sm text-slate-500">
            Page {safePage + 1} of {pageCount}
          </span>
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setPage((p) => Math.max(p - 1, 0))}
              disabled={safePage === 0}
            >
              <ChevronLeft className="mr-1 h-4 w-4" />
              Previous
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setPage((p) => Math.min(p + 1, pageCount - 1))}
              disabled={safePage >= pageCount - 1}
            >
              Next
              <ChevronRight className="ml-1 h-4 w-4" />
            </Button>
          </div>
        </div>
      )}

      {/* ---------------------------------------------------------------- */}
      {/* Detail dialog — the full invoice                                  */}
      {/* ---------------------------------------------------------------- */}
      <Dialog
        open={Boolean(open)}
        onOpenChange={(next) => !next && setOpenKey(null)}
      >
        {/* Extra top padding keeps the letterhead clear of the close button. */}
        <DialogContent className="max-h-[92vh] max-w-2xl gap-0 overflow-y-auto p-0 pt-2">
          {open && (
            <>
              <div className="print-single" ref={dialogInvoiceRef}>
                <InvoiceDocument invoice={open} month={month} year={year} />
              </div>
              <div className="no-print sticky bottom-0 flex gap-2 border-t border-slate-200 bg-slate-50 px-6 py-3">
                <Button
                  className="flex-1"
                  onClick={downloadOne}
                  disabled={downloading}
                >
                  {downloading ? (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  ) : (
                    <Download className="mr-2 h-4 w-4" />
                  )}
                  {downloading ? "Generating…" : "Download PDF"}
                </Button>
                {/* Kept alongside the PDF download for anyone who wants a
                    physical copy or the browser's own Save-as-PDF. */}
                <Button
                  variant="outline"
                  size="icon"
                  onClick={printOne}
                  title="Open the browser print dialog"
                >
                  <Printer className="h-4 w-4" />
                  <span className="sr-only">Print</span>
                </Button>
                {/* With Evolution configured the PDF is sent outright. Without
                    it, the image route is offered first: it is the only one
                    that can skip WhatsApp's file picker, via the clipboard. */}
                {whatsappConfigured ? (
                  <Button
                    variant="outline"
                    className="flex-1"
                    onClick={() => void sendPdfViaWhatsApp(open)}
                    disabled={
                      sending || !normalizeWhatsAppNumber(open.whatsappNumber)
                    }
                    title={
                      normalizeWhatsAppNumber(open.whatsappNumber)
                        ? `Send the invoice PDF to ${open.whatsappNumber}`
                        : "No valid WhatsApp number saved for this family."
                    }
                  >
                    {sending ? (
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    ) : (
                      <MessageCircle className="mr-2 h-4 w-4" />
                    )}
                    {sending ? "Sending…" : "Send PDF on WhatsApp"}
                  </Button>
                ) : (
                  <>
                    <Button
                      className="flex-1"
                      onClick={() => void shareInvoiceImage(open)}
                      disabled={sending}
                      title="Copies the invoice as an image — paste it straight into WhatsApp"
                    >
                      {sending ? (
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      ) : (
                        <MessageCircle className="mr-2 h-4 w-4" />
                      )}
                      {sending ? "Preparing…" : "Send Image"}
                    </Button>
                    <Button
                      variant="outline"
                      onClick={() => void sharePdfToWhatsApp(open)}
                      disabled={sending}
                      title="Share as a PDF file — needs attaching via 📎"
                    >
                      <FileText className="mr-2 h-4 w-4" />
                      PDF
                    </Button>
                  </>
                )}
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* ---------------------------------------------------------------- */}
      {/* Print sheet — off-screen until printing, so 1000 invoices never    */}
      {/* sit in the visible DOM.                                           */}
      {/* ---------------------------------------------------------------- */}
      {/* Rendered off-screen rather than display:none — html2canvas cannot
          capture a hidden element, but it must not flash on screen either.
          Mounted only while a bulk download is running. */}
      {printSheet && (
        <div
          aria-hidden
          className="pointer-events-none fixed left-0 top-0 -z-50 opacity-0"
          style={{ width: "794px" }}
        >
          <div ref={printSheetRef} className="bg-white">
            {sendable.map((invoice, index) => (
              <div
                key={invoice.key}
                // html2pdf reads this to start each invoice on a fresh page.
                className={index > 0 ? "html2pdf__page-break" : undefined}
              >
                <InvoiceDocument
                  invoice={invoice}
                  month={month}
                  year={year}
                />
              </div>
            ))}
          </div>
        </div>
      )}

      <PasteHelperDialog
        open={pasteCaption !== null}
        onOpenChange={(next) => !next && setPasteCaption(null)}
        caption={pasteCaption ?? ""}
        recipientName={pasteRecipient}
      />
    </>
  );
}
