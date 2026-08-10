"use client";

import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { formatCurrency } from "@/lib/format";

const PALETTE = [
  "hsl(221 83% 53%)",
  "hsl(142 71% 45%)",
  "hsl(38 92% 50%)",
  "hsl(0 84% 60%)",
  "hsl(262 83% 58%)",
  "hsl(199 89% 48%)",
  "hsl(340 82% 52%)",
];

const AXIS = { fontSize: 12, fill: "hsl(215 16% 47%)" };

const TOOLTIP_STYLE = {
  borderRadius: "0.5rem",
  border: "1px solid hsl(214 32% 91%)",
  fontSize: "0.8125rem",
} as const;

/** Compact axis labels: 12000 -> 12k. */
function compact(value: number): string {
  if (Math.abs(value) >= 1000) return `${(value / 1000).toFixed(0)}k`;
  return String(value);
}

function EmptyState({ message }: { message: string }) {
  return (
    <div className="flex h-[280px] items-center justify-center text-sm text-slate-500">
      {message}
    </div>
  );
}

export function ClassBreakdownChart({
  data,
}: {
  data: { className: string; collected: number; pending: number }[];
}) {
  if (data.length === 0) {
    return <EmptyState message="No fee data for this month yet." />;
  }

  return (
    <ResponsiveContainer width="100%" height={280}>
      <BarChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="hsl(214 32% 91%)" vertical={false} />
        <XAxis dataKey="className" tick={AXIS} tickLine={false} axisLine={false} />
        <YAxis tick={AXIS} tickLine={false} axisLine={false} tickFormatter={compact} />
        <Tooltip
          contentStyle={TOOLTIP_STYLE}
          formatter={(value) => formatCurrency(Number(value ?? 0))}
        />
        <Legend wrapperStyle={{ fontSize: "0.8125rem" }} />
        <Bar
          dataKey="collected"
          name="Collected"
          fill={PALETTE[1]}
          radius={[4, 4, 0, 0]}
          stackId="a"
        />
        <Bar
          dataKey="pending"
          name="Pending"
          fill={PALETTE[3]}
          radius={[4, 4, 0, 0]}
          stackId="a"
        />
      </BarChart>
    </ResponsiveContainer>
  );
}

export function MonthlyCollectionChart({
  data,
}: {
  data: { period: string; collected: number; due: number }[];
}) {
  if (data.length === 0) {
    return <EmptyState message="No collection history yet." />;
  }

  return (
    <ResponsiveContainer width="100%" height={300}>
      <LineChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="hsl(214 32% 91%)" vertical={false} />
        <XAxis dataKey="period" tick={AXIS} tickLine={false} axisLine={false} />
        <YAxis tick={AXIS} tickLine={false} axisLine={false} tickFormatter={compact} />
        <Tooltip
          contentStyle={TOOLTIP_STYLE}
          formatter={(value) => formatCurrency(Number(value ?? 0))}
        />
        <Legend wrapperStyle={{ fontSize: "0.8125rem" }} />
        <Line
          type="monotone"
          dataKey="due"
          name="Due"
          stroke={PALETTE[2]}
          strokeWidth={2}
          dot={{ r: 3 }}
        />
        <Line
          type="monotone"
          dataKey="collected"
          name="Collected"
          stroke={PALETTE[1]}
          strokeWidth={2}
          dot={{ r: 3 }}
        />
      </LineChart>
    </ResponsiveContainer>
  );
}

export function ClassRevenuePieChart({
  data,
}: {
  data: { className: string; revenue: number }[];
}) {
  if (data.length === 0) {
    return <EmptyState message="No revenue recorded yet." />;
  }

  // `className` would collide with the SVG prop Recharts spreads onto slices,
  // so the chart datum uses `label` instead.
  const slices = data.map((entry) => ({
    label: entry.className,
    revenue: entry.revenue,
  }));

  return (
    <ResponsiveContainer width="100%" height={300}>
      <PieChart>
        <Pie
          data={slices}
          dataKey="revenue"
          nameKey="label"
          cx="50%"
          cy="50%"
          outerRadius={100}
          label={({ index }) => slices[index]?.label ?? ""}
          labelLine={false}
        >
          {slices.map((entry, index) => (
            <Cell key={entry.label} fill={PALETTE[index % PALETTE.length]} />
          ))}
        </Pie>
        <Tooltip
          contentStyle={TOOLTIP_STYLE}
          formatter={(value) => formatCurrency(Number(value ?? 0))}
        />
      </PieChart>
    </ResponsiveContainer>
  );
}
