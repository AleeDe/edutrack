"use client";

import { CalendarOff, Loader2, Plus, Save, Trash2 } from "lucide-react";
import { useState, useTransition } from "react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  formatDayDate,
  formatTime,
  type ScheduleOverride,
} from "@/lib/attendance-shared";
import type { DayOfWeek, ScheduleDay } from "@/lib/types";

import { deleteOverride, saveOverride, updateScheduleDay } from "./actions";

/** "17:00:00" → "17:00", the value an <input type="time"> expects. */
function toTimeInput(value: string | null): string {
  if (!value) return "";
  return value.slice(0, 5);
}

export function ScheduleClient({
  schedule,
  overrides,
  today,
}: {
  schedule: ScheduleDay[];
  overrides: ScheduleOverride[];
  today: string;
}) {
  return (
    <div className="grid gap-6 lg:grid-cols-5">
      <div className="lg:col-span-3">
        <WeeklyGrid schedule={schedule} />
      </div>
      <div className="space-y-6 lg:col-span-2">
        <OverrideForm today={today} />
        <OverrideList overrides={overrides} />
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Weekly default timetable                                            */
/* ------------------------------------------------------------------ */

function WeeklyGrid({ schedule }: { schedule: ScheduleDay[] }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Weekly Schedule</CardTitle>
        <p className="text-sm text-slate-500">
          The default timing for each day. Turn a day off to exclude it from
          attendance and reports.
        </p>
      </CardHeader>
      <CardContent className="space-y-2 pt-0">
        {schedule.map((day) => (
          <DayRow key={day.day_of_week} day={day} />
        ))}
      </CardContent>
    </Card>
  );
}

function DayRow({ day }: { day: ScheduleDay }) {
  const [start, setStart] = useState(toTimeInput(day.start_time));
  const [end, setEnd] = useState(toTimeInput(day.end_time));
  const [active, setActive] = useState(day.is_active);
  const [pending, startTransition] = useTransition();

  // Only offer Save once something actually differs from what's stored.
  const dirty =
    start !== toTimeInput(day.start_time) ||
    end !== toTimeInput(day.end_time) ||
    active !== day.is_active;

  function save() {
    startTransition(async () => {
      const result = await updateScheduleDay({
        day_of_week: day.day_of_week as DayOfWeek,
        start_time: start,
        end_time: end,
        is_active: active,
      });

      if (result.ok) toast.success(`${day.day_of_week} updated.`);
      else toast.error(result.error);
    });
  }

  return (
    <div className="flex flex-col gap-3 rounded-lg border border-slate-200 p-3 sm:flex-row sm:items-center">
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <Checkbox
          id={`active-${day.day_of_week}`}
          checked={active}
          onCheckedChange={(value) => setActive(value === true)}
          aria-label={`${day.day_of_week} active`}
        />
        <Label
          htmlFor={`active-${day.day_of_week}`}
          className="w-24 shrink-0 cursor-pointer font-medium text-slate-900"
        >
          {day.day_of_week}
        </Label>
        {!active && (
          <Badge
            variant="secondary"
            className="bg-slate-100 text-slate-500 hover:bg-slate-100"
          >
            Off
          </Badge>
        )}
      </div>

      <div className="flex items-center gap-2">
        <Input
          type="time"
          value={start}
          disabled={!active}
          onChange={(e) => setStart(e.target.value)}
          className="w-32"
          aria-label={`${day.day_of_week} start time`}
        />
        <span className="text-slate-400">→</span>
        <Input
          type="time"
          value={end}
          disabled={!active}
          onChange={(e) => setEnd(e.target.value)}
          className="w-32"
          aria-label={`${day.day_of_week} end time`}
        />
        <Button
          size="sm"
          variant={dirty ? "default" : "ghost"}
          onClick={save}
          disabled={!dirty || pending}
          title="Save this day"
        >
          {pending ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Save className="h-4 w-4" />
          )}
          <span className="sr-only">Save {day.day_of_week}</span>
        </Button>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Add an override                                                     */
/* ------------------------------------------------------------------ */

function OverrideForm({ today }: { today: string }) {
  const [date, setDate] = useState("");
  const [fullOff, setFullOff] = useState(true);
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [reason, setReason] = useState("");
  const [pending, startTransition] = useTransition();

  function submit() {
    if (!date) {
      toast.error("Pick a date first.");
      return;
    }

    startTransition(async () => {
      const result = await saveOverride({
        override_date: date,
        is_off: fullOff,
        start_time: fullOff ? null : start,
        end_time: fullOff ? null : end,
        reason,
      });

      if (result.ok) {
        toast.success(fullOff ? "Day marked off." : "Timing updated.");
        setDate("");
        setReason("");
        setStart("");
        setEnd("");
        setFullOff(true);
      } else {
        toast.error(result.error);
      }
    });
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <CalendarOff className="h-4 w-4" />
          Mark Day Off
        </CardTitle>
        <p className="text-sm text-slate-500">
          Overrides the weekly default for one date — a holiday, or a class
          that runs at a different time.
        </p>
      </CardHeader>
      <CardContent className="space-y-4 pt-0">
        <div className="space-y-1.5">
          <Label htmlFor="override-date">Date</Label>
          <Input
            id="override-date"
            type="date"
            min={today}
            value={date}
            onChange={(e) => setDate(e.target.value)}
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="override-reason">Reason</Label>
          <Input
            id="override-reason"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Eid Holiday, Exam Day…"
          />
        </div>

        {/* Two mutually exclusive modes, so a segmented control rather than
            a checkbox — it makes the alternative visible. */}
        <div className="space-y-1.5">
          <Label>Type</Label>
          <div className="grid grid-cols-2 gap-2">
            <Button
              type="button"
              variant={fullOff ? "default" : "outline"}
              onClick={() => setFullOff(true)}
              size="sm"
            >
              Full Off
            </Button>
            <Button
              type="button"
              variant={!fullOff ? "default" : "outline"}
              onClick={() => setFullOff(false)}
              size="sm"
            >
              Changed Timing
            </Button>
          </div>
        </div>

        {!fullOff && (
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1.5">
              <Label htmlFor="override-start">Start</Label>
              <Input
                id="override-start"
                type="time"
                value={start}
                onChange={(e) => setStart(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="override-end">End</Label>
              <Input
                id="override-end"
                type="time"
                value={end}
                onChange={(e) => setEnd(e.target.value)}
              />
            </div>
          </div>
        )}

        <Button onClick={submit} disabled={pending} className="w-full">
          {pending ? (
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          ) : (
            <Plus className="mr-2 h-4 w-4" />
          )}
          Save Override
        </Button>
      </CardContent>
    </Card>
  );
}

/* ------------------------------------------------------------------ */
/* Upcoming overrides                                                  */
/* ------------------------------------------------------------------ */

function OverrideList({ overrides }: { overrides: ScheduleOverride[] }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Upcoming Overrides</CardTitle>
        <p className="text-sm text-slate-500">Next 30 days</p>
      </CardHeader>
      <CardContent className="pt-0">
        {overrides.length === 0 ? (
          <p className="py-6 text-center text-sm text-slate-500">
            No overrides scheduled.
          </p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {overrides.map((override) => (
              <OverrideRow key={override.id} override={override} />
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

function OverrideRow({ override }: { override: ScheduleOverride }) {
  const [pending, startTransition] = useTransition();

  function remove() {
    startTransition(async () => {
      const result = await deleteOverride(override.id);
      if (result.ok) toast.success("Override removed.");
      else toast.error(result.error);
    });
  }

  return (
    <li className="flex items-center justify-between gap-3 py-3">
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <span className="text-sm font-medium text-slate-900">
            {formatDayDate(override.override_date)}
          </span>
          {override.is_off ? (
            <Badge
              variant="secondary"
              className="bg-red-100 text-red-700 hover:bg-red-100"
            >
              Off
            </Badge>
          ) : (
            <Badge
              variant="secondary"
              className="bg-amber-100 text-amber-700 hover:bg-amber-100"
            >
              {formatTime(override.start_time)} –{" "}
              {formatTime(override.end_time)}
            </Badge>
          )}
        </div>
        {override.reason && (
          <p className="truncate text-xs text-slate-500">{override.reason}</p>
        )}
      </div>
      <Button
        variant="ghost"
        size="sm"
        onClick={remove}
        disabled={pending}
        title="Delete override"
      >
        {pending ? (
          <Loader2 className="h-4 w-4 animate-spin" />
        ) : (
          <Trash2 className="h-4 w-4 text-slate-400" />
        )}
        <span className="sr-only">Delete override</span>
      </Button>
    </li>
  );
}
