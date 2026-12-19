"use client";

import * as React from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { fmt } from "@/lib/format";

/** Doğrulanmış kategorik sıra (her zaman aynı sırayla atanır, döngüye girmez) */
export const SERIES = Array.from({ length: 8 }, (_, i) => `var(--chart-${i + 1})`);
const axis = { stroke: "var(--muted)", fontSize: 11, tickLine: false, axisLine: false } as const;

type TipItem = { name?: string; value?: number | string | null; color?: string; dataKey?: string | number };

export function ChartTooltip({ active, payload, label, digits = 2, suffix = "", labelFormatter }: {
  active?: boolean;
  payload?: TipItem[];
  label?: string | number;
  digits?: number;
  suffix?: string;
  labelFormatter?: (l: string | number | undefined) => React.ReactNode;
}) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-md border border-border bg-surface px-3 py-2 text-xs shadow-lg">
      <p className="mb-1 font-medium text-text">{labelFormatter ? labelFormatter(label) : label}</p>
      {payload.map((p) => (
        <div key={String(p.dataKey)} className="flex items-center justify-between gap-4">
          <span className="flex items-center gap-1.5 text-muted">
            <span className="inline-block size-2 rounded-full" style={{ background: p.color }} />
            {p.name}
          </span>
          <span className="num font-medium text-text">{typeof p.value === "number" ? `${fmt(p.value, digits)}${suffix}` : p.value ?? "—"}</span>
        </div>
      ))}
    </div>
  );
}

export type LineSeries = { key: string; name: string; color?: string; dashed?: boolean };

export function Legend({ series }: { series: LineSeries[] }) {
  if (series.length < 2) return null;
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
      {series.map((s, i) => (
        <span key={s.key} className="inline-flex items-center gap-1.5">
          <span className="inline-block h-0.5 w-4 rounded" style={{ background: s.color || SERIES[i], borderTop: s.dashed ? "2px dashed" : undefined }} />
          {s.name}
        </span>
      ))}
    </div>
  );
}

export function TrendChart<T extends Record<string, unknown>>({ data, xKey, series, height = 260, digits = 2, suffix = "", yDomain, onPointClick, refLine, hideLegend }: {
  data: T[];
  xKey: string;
  series: LineSeries[];
  /** Seriler grafiğin üstünde açma/kapama düğmeleriyle zaten adlandırılıyorsa lejant gizlenir */
  hideLegend?: boolean;
  height?: number;
  digits?: number;
  suffix?: string;
  yDomain?: [number | "auto", number | "auto"];
  onPointClick?: (row: T) => void;
  refLine?: { y: number; label: string };
}) {
  return (
    <div>
      {!hideLegend && (
        <div className="mb-2">
          <Legend series={series} />
        </div>
      )}
      <div style={{ height }}>
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top: 8, right: 16, bottom: 0, left: -12 }}>
            <CartesianGrid stroke="var(--chart-grid)" vertical={false} />
            <XAxis dataKey={xKey} {...axis} tickMargin={8} interval="preserveStartEnd" minTickGap={16} />
            <YAxis {...axis} width={48} domain={yDomain || ["auto", "auto"]} tickFormatter={(v: number) => fmt(v, 0)} />
            <Tooltip content={<ChartTooltip digits={digits} suffix={suffix} />} cursor={{ stroke: "var(--chart-ref)", strokeDasharray: "3 3" }} />
            {refLine && <ReferenceLine y={refLine.y} stroke="var(--chart-ref)" strokeDasharray="4 4" label={{ value: refLine.label, position: "insideTopRight", fontSize: 10, fill: "var(--muted)" }} />}
            {series.map((s, i) => (
              <Line
                key={s.key}
                type="linear"
                dataKey={s.key}
                name={s.name}
                stroke={s.color || SERIES[i]}
                strokeWidth={2}
                strokeDasharray={s.dashed ? "5 4" : undefined}
                dot={{ r: 4, strokeWidth: 2, stroke: "var(--surface)", fill: s.color || SERIES[i] }}
                activeDot={{
                  r: 6,
                  strokeWidth: 2,
                  stroke: "var(--surface)",
                  cursor: onPointClick ? "pointer" : undefined,
                  onClick: onPointClick ? (_: unknown, e: unknown) => onPointClick((e as { payload: T }).payload) : undefined,
                }}
                connectNulls={false}
                isAnimationActive={false}
              />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

export function BarsChart<T extends Record<string, unknown>>({ data, xKey, yKey, name, height = 240, digits = 2, suffix = "", color, horizontal, colorFn, onBarClick, refLine, max }: {
  data: T[];
  xKey: string;
  yKey: string;
  /** Değer ekseninin üst sınırı (ör. yüzde için 100) */
  max?: number;
  name: string;
  height?: number;
  digits?: number;
  suffix?: string;
  color?: string;
  horizontal?: boolean;
  colorFn?: (row: T) => string;
  onBarClick?: (row: T) => void;
  refLine?: { y: number; label: string };
}) {
  const c = color || SERIES[0];
  return (
    <div style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} layout={horizontal ? "vertical" : "horizontal"} margin={{ top: 8, right: 16, bottom: 0, left: horizontal ? 8 : -12 }} barCategoryGap="22%">
          <CartesianGrid stroke="var(--chart-grid)" vertical={!!horizontal} horizontal={!horizontal} />
          {horizontal ? (
            <>
              <XAxis type="number" {...axis} domain={[0, max ?? "auto"]} tickFormatter={(v: number) => fmt(v, 0)} />
              <YAxis type="category" dataKey={xKey} {...axis} width={120} />
            </>
          ) : (
            <>
              <XAxis dataKey={xKey} {...axis} tickMargin={8} interval={data.length > 8 ? 1 : 0} />
              <YAxis {...axis} width={48} domain={[0, max ?? "auto"]} tickFormatter={(v: number) => fmt(v, 0)} />
            </>
          )}
          <Tooltip content={<ChartTooltip digits={digits} suffix={suffix} />} cursor={{ fill: "var(--surface-2)" }} />
          {refLine && <ReferenceLine y={refLine.y} stroke="var(--chart-ref)" strokeDasharray="4 4" label={{ value: refLine.label, position: "insideTopRight", fontSize: 10, fill: "var(--muted)" }} />}
          <Bar
            dataKey={yKey}
            name={name}
            fill={c}
            radius={horizontal ? [0, 4, 4, 0] : [4, 4, 0, 0]}
            stroke="var(--surface)"
            strokeWidth={2}
            isAnimationActive={false}
            cursor={onBarClick ? "pointer" : undefined}
            onClick={onBarClick ? (d: unknown) => onBarClick((d as { payload: T }).payload) : undefined}
          >
            {colorFn && data.map((row, i) => <Cell key={i} fill={colorFn(row)} />)}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Küçük çizgi (öğrenci listesinde son sınavlar) */
export function Sparkline({ values, width = 80, height = 24 }: { values: (number | null)[]; width?: number; height?: number }) {
  const pts = values.map((v, i) => ({ v, i })).filter((p): p is { v: number; i: number } => p.v !== null && p.v !== undefined);
  if (pts.length < 2) return <span className="text-xs text-muted">{pts.length === 1 ? "tek sınav" : "—"}</span>;
  const min = Math.min(...pts.map((p) => p.v));
  const max = Math.max(...pts.map((p) => p.v));
  const span = max - min || 1;
  const n = values.length - 1 || 1;
  const xy = pts.map((p) => [2 + (p.i / n) * (width - 4), height - 3 - ((p.v - min) / span) * (height - 6)] as const);
  const up = pts[pts.length - 1].v >= pts[0].v;
  const color = up ? "var(--success)" : "var(--danger)";
  const last = xy[xy.length - 1];
  return (
    <svg width={width} height={height} role="img" aria-label={`Son ${pts.length} sınav: ${pts.map((p) => fmt(p.v, 1)).join(", ")}`}>
      <polyline points={xy.map(([x, y]) => `${x},${y}`).join(" ")} fill="none" stroke={color} strokeWidth={1.5} strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={last[0]} cy={last[1]} r={2.5} fill={color} />
    </svg>
  );
}
