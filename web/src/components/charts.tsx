"use client";

import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { SERIES as SERIES_LIGHT, SERIES_DARK } from "@/lib/constants";
import { useIsDark } from "@/lib/theme";

function useSeries() {
  return useIsDark() ? SERIES_DARK : SERIES_LIGHT;
}
import { fmtDate, fmtMonth } from "@/lib/dates";

const tooltipStyle = {
  contentStyle: { borderRadius: 8, border: "1px solid var(--color-line)", background: "var(--color-surface)", fontSize: 12, padding: "6px 10px", boxShadow: "0 4px 16px rgba(0,0,0,0.06)" },
  labelStyle: { color: "var(--color-ink)", fontWeight: 600, marginBottom: 2 },
  itemStyle: { padding: 0, color: "var(--color-ink-2)" },
};

const axisProps = { tickLine: false, axisLine: true, tickMargin: 6 } as const;

export interface BarSeries {
  key: string;
  label: string;
}

/** Monthly bars. One series → no legend; ≥2 → legend. Colors follow series order, fixed. */
export function MonthlyBars({ data, series, height = 220, stacked }: { data: Record<string, unknown>[]; series: BarSeries[]; height?: number; stacked?: boolean }) {
  const SERIES = useSeries();
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={data} margin={{ top: 8, right: 4, bottom: 0, left: -18 }} barGap={2} barCategoryGap="22%">
        <CartesianGrid vertical={false} />
        <XAxis dataKey="month" tickFormatter={fmtMonth} {...axisProps} interval="preserveStartEnd" />
        <YAxis {...axisProps} axisLine={false} allowDecimals={false} width={48} />
        <Tooltip {...tooltipStyle} labelFormatter={(l) => fmtMonth(String(l))} formatter={(v) => Number(v).toLocaleString("en-IN")} />
        {series.length > 1 && <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12, color: "var(--color-ink-2)" }} />}
        {series.map((s, i) => (
          <Bar
            key={s.key}
            dataKey={s.key}
            name={s.label}
            fill={SERIES[i]}
            stackId={stacked ? "a" : undefined}
            radius={stacked ? (i === series.length - 1 ? [4, 4, 0, 0] : [0, 0, 0, 0]) : [4, 4, 0, 0]}
            maxBarSize={22}
            stroke="#fff"
            strokeWidth={stacked ? 1 : 0}
          />
        ))}
      </BarChart>
    </ResponsiveContainer>
  );
}

/** Horizontal bars for a ranked categorical distribution (single series). */
export function RankedBars({ data, height }: { data: { label: string; count: number }[]; height?: number }) {
  const SERIES = useSeries();
  const h = height ?? Math.max(120, data.length * 26 + 20);
  return (
    <ResponsiveContainer width="100%" height={h}>
      <BarChart data={data} layout="vertical" margin={{ top: 0, right: 28, bottom: 0, left: 0 }} barCategoryGap="28%">
        <XAxis type="number" hide allowDecimals={false} />
        <YAxis type="category" dataKey="label" width={176} tickLine={false} axisLine={false} tick={{ fontSize: 12, fill: "var(--color-ink-2)" }} />
        <Tooltip {...tooltipStyle} formatter={(v) => [v, "Count"]} />
        <Bar dataKey="count" fill={SERIES[0]} radius={[0, 4, 4, 0]} maxBarSize={16} label={{ position: "right", fontSize: 11, fill: "var(--color-ink-2)" }} />
      </BarChart>
    </ResponsiveContainer>
  );
}

/** mAP50 over time, one line per model. Points are evaluations. */
export function AccuracyLines({
  series,
  height = 260,
}: {
  series: { id: string; label: string; points: { date: string; map50: number; label: string; likeForLike: boolean }[] }[];
  height?: number;
}) {
  const SERIES = useSeries();
  // Merge onto a shared date axis.
  const dates = [...new Set(series.flatMap((s) => s.points.map((p) => p.date)))].sort();
  const rows = dates.map((d) => {
    const row: Record<string, unknown> = { date: d };
    for (const s of series) {
      const p = s.points.find((x) => x.date === d);
      if (p) {
        row[s.id] = +(p.map50 * 100).toFixed(1);
        row[`${s.id}__v`] = p.label;
      }
    }
    return row;
  });
  return (
    <ResponsiveContainer width="100%" height={height}>
      <LineChart data={rows} margin={{ top: 8, right: 8, bottom: 0, left: -18 }}>
        <CartesianGrid vertical={false} />
        <XAxis dataKey="date" tickFormatter={(d) => fmtMonth(String(d).slice(0, 7))} {...axisProps} minTickGap={40} />
        <YAxis {...axisProps} axisLine={false} domain={["dataMin - 3", "dataMax + 2"]} width={48} tickFormatter={(v) => `${Math.round(v)}`} />
        <Tooltip
          {...tooltipStyle}
          labelFormatter={(l) => fmtDate(String(l))}
          formatter={(v, name, item) => {
            const s = series.find((x) => x.id === name);
            const ver = (item?.payload as Record<string, unknown>)?.[`${String(name)}__v`];
            return [`${v} mAP50 (${ver})`, s?.label ?? String(name)];
          }}
        />
        {series.length > 1 && <Legend iconType="plainline" wrapperStyle={{ fontSize: 12 }} formatter={(v) => series.find((s) => s.id === v)?.label ?? v} />}
        {series.map((s, i) => (
          <Line
            key={s.id}
            dataKey={s.id}
            name={s.id}
            stroke={SERIES[i % SERIES.length]}
            strokeWidth={2}
            connectNulls
            dot={{ r: 3.5, strokeWidth: 2, fill: "#fff" }}
            activeDot={{ r: 5 }}
            isAnimationActive={false}
          />
        ))}
      </LineChart>
    </ResponsiveContainer>
  );
}
