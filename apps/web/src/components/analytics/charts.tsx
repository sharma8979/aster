"use client";

import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

// Reference categorical palette, slots 1-2 (validated order): blue, orange. Text stays in neutral inks.
const BLUE = "#257de0";
const ORANGE = "#f47230";
const GRID = "var(--border)";
const AXIS = "var(--muted)";
const tick = { fontSize: 12, fill: AXIS };

type Point = { n: number; date: string; test: string; percentage: number; accuracy: number };

function TrendTooltip({ active, payload }: { active?: boolean; payload?: { payload: Point }[] }) {
  if (!active || !payload?.length) return null;
  const p = payload[0].payload;
  return (
    <div className="rounded-lg border border-border bg-surface px-3 py-2 text-xs shadow-md">
      <p className="font-medium">{p.test}</p>
      <p className="text-muted">{p.date}</p>
      <p className="mt-1"><span className="mr-1.5 inline-block size-2 rounded-full align-middle" style={{ background: BLUE }} />Score {p.percentage}%</p>
      <p><span className="mr-1.5 inline-block size-2 rounded-full align-middle" style={{ background: ORANGE }} />Accuracy {p.accuracy}%</p>
    </div>
  );
}

/** Score % and accuracy % per test, in the order taken. One shared 0-100 axis (never dual-axis). */
export function TrendChart({ data }: { data: Point[] }) {
  return (
    <figure>
      <div role="img" aria-label={`Line chart of score and accuracy over your last ${data.length} tests. A table with the same numbers follows.`} className="h-72 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top: 8, right: 16, bottom: 4, left: -8 }}>
            <CartesianGrid stroke={GRID} vertical={false} />
            <XAxis dataKey="n" tick={tick} tickLine={false} axisLine={{ stroke: GRID }} label={{ value: "Test #", position: "insideBottom", offset: -2, fontSize: 12, fill: AXIS }} height={32} />
            <YAxis domain={[0, 100]} tick={tick} tickLine={false} axisLine={false} unit="%" width={44} />
            <Tooltip content={<TrendTooltip />} cursor={{ stroke: AXIS, strokeDasharray: "3 3" }} />
            <Legend verticalAlign="top" align="right" iconType="plainline" wrapperStyle={{ fontSize: 12, paddingBottom: 8 }} />
            <Line type="monotone" name="Score %" dataKey="percentage" stroke={BLUE} strokeWidth={2} dot={{ r: 4, stroke: "var(--surface)", strokeWidth: 2, fill: BLUE }} activeDot={{ r: 6 }} isAnimationActive={false} />
            <Line type="monotone" name="Accuracy %" dataKey="accuracy" stroke={ORANGE} strokeWidth={2} strokeDasharray="5 3" dot={{ r: 4, stroke: "var(--surface)", strokeWidth: 2, fill: ORANGE }} activeDot={{ r: 6 }} isAnimationActive={false} />
          </LineChart>
        </ResponsiveContainer>
      </div>
      <details className="mt-2 text-xs">
        <summary className="cursor-pointer text-muted">View as table</summary>
        <table className="mt-2 w-full text-left"><thead><tr className="text-muted"><th className="py-1">#</th><th>Test</th><th>Date</th><th>Score</th><th>Accuracy</th></tr></thead>
          <tbody>{data.map((d) => <tr key={d.n} className="border-t border-border"><td className="py-1">{d.n}</td><td>{d.test}</td><td>{d.date}</td><td>{d.percentage}%</td><td>{d.accuracy}%</td></tr>)}</tbody>
        </table>
      </details>
    </figure>
  );
}

type Bar1 = { name: string; value: number | null; detail?: string };

function BarTooltip({ active, payload, unit }: { active?: boolean; payload?: { payload: Bar1 }[]; unit: string }) {
  if (!active || !payload?.length) return null;
  const p = payload[0].payload;
  return <div className="rounded-lg border border-border bg-surface px-3 py-2 text-xs shadow-md"><p className="font-medium">{p.name}</p><p>{p.value ?? "-"}{p.value != null ? unit : ""}</p>{p.detail && <p className="text-muted">{p.detail}</p>}</div>;
}

/** Horizontal bars, one series, optionally with a threshold line. Used for accuracy by subject. */
export function HBars({ data, unit = "%", max = 100, threshold, label }: { data: Bar1[]; unit?: string; max?: number; threshold?: { value: number; label: string }; label: string }) {
  const height = Math.max(120, data.length * 44 + 40);
  return (
    <figure>
      <div role="img" aria-label={label} style={{ height }} className="w-full">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data.map((d) => ({ ...d, value: d.value ?? 0 }))} layout="vertical" margin={{ top: 4, right: 24, bottom: 4, left: 8 }} barCategoryGap={10}>
            <CartesianGrid stroke={GRID} horizontal={false} />
            <XAxis type="number" domain={[0, max]} tick={tick} tickLine={false} axisLine={false} unit={unit} />
            <YAxis type="category" dataKey="name" tick={tick} tickLine={false} axisLine={false} width={110} />
            <Tooltip content={<BarTooltip unit={unit} />} cursor={{ fill: "var(--surface-2)" }} />
            {threshold && <ReferenceLine x={threshold.value} stroke={AXIS} strokeDasharray="4 3" label={{ value: threshold.label, position: "top", fontSize: 11, fill: AXIS }} />}
            <Bar dataKey="value" fill={BLUE} radius={[0, 4, 4, 0]} maxBarSize={22} isAnimationActive={false} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </figure>
  );
}

/** Daily columns for the last N days (admin). Single series, sparse x labels. */
export function DayBars({ data, unit = "", label, prefix = "" }: { data: { date: string; value: number }[]; unit?: string; label: string; prefix?: string }) {
  const total = data.reduce((a, d) => a + d.value, 0);
  return (
    <figure>
      <div role="img" aria-label={`${label}. Total ${prefix}${total.toLocaleString("en-IN")}${unit} in the last ${data.length} days.`} className="h-48 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: -12 }}>
            <CartesianGrid stroke={GRID} vertical={false} />
            <XAxis dataKey="date" tick={tick} tickLine={false} axisLine={{ stroke: GRID }} tickFormatter={(d: string) => d.slice(5)} interval={6} />
            <YAxis tick={tick} tickLine={false} axisLine={false} allowDecimals={false} width={48} />
            <Tooltip cursor={{ fill: "var(--surface-2)" }} formatter={(v) => [`${prefix}${Number(v).toLocaleString("en-IN")}${unit}`, label]} labelFormatter={(d) => String(d)} contentStyle={{ fontSize: 12, borderRadius: 8, background: "var(--surface)", border: "1px solid var(--border)", color: "var(--foreground)" }} />
            <Bar dataKey="value" fill={BLUE} radius={[3, 3, 0, 0]} maxBarSize={16} isAnimationActive={false} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </figure>
  );
}
