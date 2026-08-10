"use client";

import { PartyPopper } from "lucide-react";
import { useState } from "react";

import { Card } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  formatDayDate,
  formatTime,
  type ResolvedDay,
} from "@/lib/attendance-shared";
import type { AttendanceRecord } from "@/lib/types";

import { MarkAttendance } from "./mark-attendance";
import { RegisterTable, type RegisterRow } from "./register-table";

export function AttendanceClient({
  day,
  rows,
}: {
  day: ResolvedDay;
  rows: RegisterRow[];
}) {
  const [tab, setTab] = useState("mark");

  return (
    <Tabs value={tab} onValueChange={setTab}>
      {/* Full-width triggers on mobile — this page is used one-handed on a
          phone at the door. */}
      <TabsList className="grid w-full grid-cols-2 sm:w-auto sm:inline-flex">
        <TabsTrigger value="mark">Mark Attendance</TabsTrigger>
        <TabsTrigger value="register">Today&apos;s Register</TabsTrigger>
      </TabsList>

      <TabsContent value="mark" className="mt-4">
        <DayBanner day={day} />
        {!day.isOff && <MarkAttendance />}
      </TabsContent>

      <TabsContent value="register" className="mt-4">
        <RegisterTable initialRows={rows} day={day} />
      </TabsContent>
    </Tabs>
  );
}

/** Today's date, day name and timing — or the day-off notice. */
function DayBanner({ day }: { day: ResolvedDay }) {
  if (day.isOff) {
    return (
      <Card className="flex flex-col items-center gap-3 p-10 text-center">
        <PartyPopper className="h-12 w-12 text-amber-500" />
        <h2 className="text-2xl font-semibold text-slate-900">
          Today is Off 🎉
        </h2>
        <p className="text-sm text-slate-500">
          {day.reason
            ? day.reason
            : `${day.dayOfWeek} is not a class day.`}
        </p>
        <p className="text-xs text-slate-400">{formatDayDate(day.date)}</p>
      </Card>
    );
  }

  return (
    <Card className="mb-4 flex flex-wrap items-center justify-between gap-3 p-4">
      <div>
        <div className="text-lg font-semibold text-slate-900">
          {day.dayOfWeek}
        </div>
        <div className="text-sm text-slate-500">{formatDayDate(day.date)}</div>
      </div>
      <div className="text-right">
        <div className="text-lg font-semibold tabular-nums text-slate-900">
          {formatTime(day.startTime)} – {formatTime(day.endTime)}
        </div>
        <div className="text-xs text-slate-500">
          {day.isOverridden ? day.reason ?? "Changed timing" : "Class timing"}
        </div>
      </div>
    </Card>
  );
}

export type { AttendanceRecord };
