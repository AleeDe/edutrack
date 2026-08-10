"use client";

import {
  Image as ImageIcon,
  Loader2,
  MessageCircle,
  Send,
} from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useRef, useState } from "react";
import { toast } from "sonner";

import { PasteHelperDialog } from "@/components/paste-helper-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  formatClock,
  formatDayDate,
  shortDay,
  statusEmoji,
} from "@/lib/attendance-shared";
import { normalizeWhatsAppNumber } from "@/lib/format";
import { INSTITUTE } from "@/lib/institute";
import type { AttendanceStatus, DayOfWeek } from "@/lib/types";

export interface ReportDay {
  date: string;
  dayOfWeek: DayOfWeek;
  /** Null when the class day hasn't happened yet. */
  status: AttendanceStatus | null;
  checkIn: string | null;
  checkOut: string | null;
}

export interface StudentReport {
  student: {
    id: string;
    name: string;
    class_name: string;
    unique_code: string;
    father_name: string;
    whatsapp_number: string | null;
  };
  days: ReportDay[];
  attended: number;
  totalDays: number;
}

/** Percentage attended, guarding the empty-week divide-by-zero. */
function percentage(attended: number, total: number): number {
  if (total === 0) return 0;
  return Math.round((attended / total) * 100);
}

/**
 * The WhatsApp message for one student's week. Kept identical to the message
 * sent by "Generate All", so a parent gets the same text either way.
 */
/**
 * The caption sent alongside the report-card image.
 *
 * Deliberately short — the image already shows the day-by-day grid, so
 * repeating it here would just be a wall of text to scroll past. The
 * text-only path uses buildTextMessage() instead, which does include the days.
 */
function buildMessage(report: StudentReport, from: string, to: string): string {
  const { student, attended, totalDays } = report;
  const percent = percentage(attended, totalDays);
  const verdict = verdictFor(percent);

  return [
    `Assalam o Alaikum *${student.father_name}* sahab! 🙏`,
    "",
    `📊 *${student.name}* (${student.class_name}) ki weekly attendance:`,
    `📅 ${formatDayDate(from)} – ${formatDayDate(to)}`,
    "",
    `📈 *${attended}/${totalDays} din hazir (${percent}%)*`,
    "",
    verdict,
    "",
    `_${INSTITUTE.name}_`,
  ].join("\n");
}

/** A closing line matched to the week, so praise and nudges read differently. */
function verdictFor(percent: number): string {
  if (percent === 100) {
    return "🏆 *Shandaar!* Poore hafte mukammal hazri. Bohot khoob!";
  }
  if (percent >= 80) return "🌟 *Bohot acha!* Hazri mutmain kun hai.";
  if (percent >= 50) {
    return "📌 Hazri behtar ho sakti hai. Baraye meherbani tawajjuh dein.";
  }
  return "⚠️ Hazri kam hai. Baraye meherbani hum se raabta karein.";
}

/**
 * The text-only message, used when no image is attached. Includes the
 * day-by-day breakdown, since nothing else is carrying it.
 */
function buildTextMessage(
  report: StudentReport,
  from: string,
  to: string
): string {
  const { student, days, attended, totalDays } = report;
  const percent = percentage(attended, totalDays);

  const dayLines = days.map((day) => {
    const emoji = statusEmoji(day.status);
    if (day.status === "present" || day.status === "late") {
      return `${shortDay(day.dayOfWeek)}  ${emoji}  ${formatClock(
        day.checkIn
      )} → ${formatClock(day.checkOut)}`;
    }
    if (day.status === "absent") {
      return `${shortDay(day.dayOfWeek)}  ${emoji}  Ghair Hazir`;
    }
    return `${shortDay(day.dayOfWeek)}  ${emoji}  —`;
  });

  return [
    `Assalam o Alaikum *${student.father_name}* sahab! 🙏`,
    "",
    `📊 *${student.name}* (${student.class_name}) ki weekly attendance:`,
    `📅 ${formatDayDate(from)} – ${formatDayDate(to)}`,
    "",
    ...dayLines,
    "",
    `📈 *${attended}/${totalDays} din hazir (${percent}%)*`,
    "",
    verdictFor(percent),
    "",
    `_${INSTITUTE.name}_`,
  ].join("\n");
}

export function ReportClient({
  reports,
  students,
  from,
  to,
  selected,
}: {
  reports: StudentReport[];
  students: { id: string; name: string; class_name: string }[];
  from: string;
  to: string;
  selected: string;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  // Set once an image is on the clipboard — drives the paste-helper dialog.
  const [pasteCaption, setPasteCaption] = useState<string | null>(null);
  const [pasteRecipient, setPasteRecipient] = useState<string>("");

  /** Filters live in the URL so a report view can be bookmarked and shared. */
  const setParam = useCallback(
    (key: string, value: string) => {
      const params = new URLSearchParams(searchParams.toString());
      params.set(key, value);
      router.push(`/attendance/report?${params.toString()}`);
    },
    [router, searchParams]
  );

  const shareOne = useCallback(
    (report: StudentReport) => {
      const number = normalizeWhatsAppNumber(report.student.whatsapp_number);
      if (!number) {
        toast.error(`No valid WhatsApp number for ${report.student.name}.`);
        return false;
      }

      // Text-only: include the day grid, since no image carries it.
      const text = encodeURIComponent(buildTextMessage(report, from, to));
      window.open(`https://wa.me/${number}?text=${text}`, "_blank", "noopener,noreferrer");
      return true;
    },
    [from, to]
  );

  /**
   * Shares the week as a PNG card instead of plain text — the report reads far
   * better as the coloured grid the admin sees than as a wall of emoji.
   *
   * Same three-tier routing as the invoice PDF: OS share sheet with the image
   * attached where supported, otherwise download plus an opened chat.
   */
  const shareImage = useCallback(
    async (report: StudentReport, node: HTMLElement) => {
      const number = normalizeWhatsAppNumber(report.student.whatsapp_number);

      const toastId = toast.loading("Building the report card…");
      try {
        const [{ default: html2canvas }, { shareImage: shareImageFile }] =
          await Promise.all([
            import("html2canvas"),
            import("@/lib/share-file"),
          ]);

        const canvas = await html2canvas(node, {
          // 2× so the text stays sharp when WhatsApp recompresses it.
          scale: 2,
          backgroundColor: "#ffffff",
          logging: false,
          useCORS: true,
          // Capture the element's full size rather than the visible viewport,
          // so nothing is clipped when the page is scrolled.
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

        const fileName = `${report.student.unique_code}-attendance.png`;
        const outcome = await shareImageFile({
          base64,
          fileName,
          mimeType: "image/png",
          message: buildMessage(report, from, to),
          number,
        });

        if (outcome.method === "share-sheet") {
          toast.success("Report shared.", { id: toastId });
        } else if (outcome.method === "clipboard") {
          // The image holds the clipboard, so hand the caption to the dialog.
          toast.dismiss(toastId);
          setPasteCaption(buildMessage(report, from, to));
          setPasteRecipient(report.student.name);
        } else if (outcome.method === "download-and-open") {
          toast.success(
            `Image saved as ${fileName} — attach it in the WhatsApp tab (📎).`,
            { id: toastId, duration: 8000 }
          );
        } else {
          toast.dismiss(toastId);
        }
      } catch (error) {
        toast.error(
          error instanceof Error ? error.message : "Could not build the image.",
          { id: toastId }
        );
      }
    },
    [from, to]
  );

  return (
    <div className="space-y-4">
      <Filters
        students={students}
        from={from}
        to={to}
        selected={selected}
        onChange={setParam}
      />

      <BulkShare reports={reports} onShare={shareOne} />

      {reports.length === 0 ? (
        <Card className="p-6 text-center text-sm text-slate-500">
          No students in this selection.
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {reports.map((report) => (
            <ReportCard
              key={report.student.id}
              report={report}
              onShare={shareOne}
              onShareImage={shareImage}
            />
          ))}
        </div>
      )}

      <PasteHelperDialog
        open={pasteCaption !== null}
        onOpenChange={(next) => !next && setPasteCaption(null)}
        caption={pasteCaption ?? ""}
        recipientName={pasteRecipient}
      />
    </div>
  );
}

function Filters({
  students,
  from,
  to,
  selected,
  onChange,
}: {
  students: { id: string; name: string; class_name: string }[];
  from: string;
  to: string;
  selected: string;
  onChange: (key: string, value: string) => void;
}) {
  return (
    <Card className="p-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="space-y-1.5">
          <Label htmlFor="report-from">From</Label>
          <Input
            id="report-from"
            type="date"
            value={from}
            onChange={(e) => onChange("from", e.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="report-to">To</Label>
          <Input
            id="report-to"
            type="date"
            value={to}
            onChange={(e) => onChange("to", e.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="report-student">Student</Label>
          <Select
            value={selected}
            onValueChange={(value) => onChange("student", value)}
          >
            <SelectTrigger id="report-student">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All students</SelectItem>
              {students.map((student) => (
                <SelectItem key={student.id} value={student.id}>
                  {student.name} ({student.class_name})
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>
    </Card>
  );
}

/**
 * Opens one WhatsApp tab per student, with a confirm between each.
 *
 * Browsers block a burst of window.open() calls, and a hundred tabs at once
 * would be unusable anyway — so this steps through them one at a time and
 * stops as soon as the operator cancels.
 */
function BulkShare({
  reports,
  onShare,
}: {
  reports: StudentReport[];
  onShare: (report: StudentReport) => boolean;
}) {
  const [running, setRunning] = useState(false);

  const withNumbers = reports.filter((report) =>
    normalizeWhatsAppNumber(report.student.whatsapp_number)
  );

  function generateAll() {
    if (withNumbers.length === 0) {
      toast.error("No students in this view have a valid WhatsApp number.");
      return;
    }

    setRunning(true);
    let sent = 0;

    for (let index = 0; index < withNumbers.length; index += 1) {
      const report = withNumbers[index];
      const proceed = window.confirm(
        `Open WhatsApp for ${report.student.name}? (${index + 1} of ${
          withNumbers.length
        })\n\nOK to continue, Cancel to stop here.`
      );
      if (!proceed) break;

      if (onShare(report)) sent += 1;
    }

    setRunning(false);
    toast.success(`${sent} report${sent === 1 ? "" : "s"} opened.`);
  }

  return (
    <Card className="flex flex-wrap items-center justify-between gap-3 p-4">
      <div className="text-sm text-slate-600">
        <strong className="text-slate-900">{withNumbers.length}</strong> of{" "}
        {reports.length} students have a WhatsApp number.
      </div>
      <Button onClick={generateAll} disabled={running} variant="outline">
        <Send className="mr-2 h-4 w-4" />
        📋 Generate All Reports
      </Button>
    </Card>
  );
}

function ReportCard({
  report,
  onShare,
  onShareImage,
}: {
  report: StudentReport;
  onShare: (report: StudentReport) => boolean;
  onShareImage: (report: StudentReport, node: HTMLElement) => Promise<void>;
}) {
  const { student, days, attended, totalDays } = report;
  const percent = percentage(attended, totalDays);

  // The captured region excludes the buttons — see data-capture below.
  const captureRef = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState(false);

  async function shareAsImage() {
    if (!captureRef.current || busy) return;
    setBusy(true);
    try {
      await onShareImage(report, captureRef.current);
    } finally {
      setBusy(false);
    }
  }

  const tone =
    percent >= 80
      ? "text-emerald-600"
      : percent >= 50
        ? "text-amber-600"
        : "text-red-600";

  return (
    <Card>
      <CardContent className="p-4">
        {/* Everything inside this div becomes the shared PNG. */}
        <div ref={captureRef} data-capture className="bg-white">
        <div className="mb-3 flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h3 className="truncate font-semibold text-slate-900">
              👤 {student.name}
            </h3>
            <p className="text-xs text-slate-500">
              {student.class_name} · {student.unique_code}
            </p>
          </div>
          <Badge variant="secondary" className="shrink-0 font-mono text-xs">
            {student.unique_code}
          </Badge>
        </div>

        <ul className="space-y-1 border-y border-slate-100 py-3">
          {days.length === 0 && (
            <li className="py-2 text-center text-xs text-slate-500">
              No class days in this range.
            </li>
          )}
          {days.map((day) => (
            <li
              key={day.date}
              className="flex items-center justify-between gap-2 text-sm"
            >
              <span className="w-10 shrink-0 text-slate-500">
                {shortDay(day.dayOfWeek)}
              </span>
              <span className="shrink-0">{statusEmoji(day.status)}</span>
              <span className="flex-1 text-right tabular-nums text-xs text-slate-600">
                {day.status === "present" || day.status === "late"
                  ? `${formatClock(day.checkIn)} → ${formatClock(day.checkOut)}`
                  : day.status === "absent"
                    ? "Absent"
                    : "—"}
              </span>
            </li>
          ))}
        </ul>

        <div className="mt-3 flex items-center justify-between gap-2">
          <span className="text-sm text-slate-600">
            Attendance:{" "}
            <strong className={tone}>
              {attended}/{totalDays} days ({percent}%)
            </strong>
          </span>
        </div>
        </div>

        <div className="mt-3 grid grid-cols-2 gap-2">
          <Button
            variant="outline"
            onClick={() => onShare(report)}
            disabled={!normalizeWhatsAppNumber(student.whatsapp_number)}
            title={
              normalizeWhatsAppNumber(student.whatsapp_number)
                ? `Send a text report to ${student.father_name}`
                : "No valid WhatsApp number saved."
            }
          >
            <MessageCircle className="mr-2 h-4 w-4" />
            Text
          </Button>
          {/* Sends the card as an image, which reads better than emoji text. */}
          <Button
            variant="outline"
            onClick={shareAsImage}
            disabled={busy}
            title="Share this report card as an image"
          >
            {busy ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <ImageIcon className="mr-2 h-4 w-4" />
            )}
            📎 Image
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
