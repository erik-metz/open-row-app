"use client";
/** The training history as charts: how much was rowed per week or month (bars, the tiles above choose the measure) and
 *  how power, stroke rate, heart rate and technique develop from workout to workout (a dot each, with a moving average). */
import { useState } from "react";
import { fmtTime, type Fmt } from "@/lib/format";
import { niceMax, periodTotals, recentPeriods, trendPoints, type Period, type PeriodTotal, type TrendMetric } from "@/lib/account/historyStats";
import type { WorkoutSummary } from "@/lib/account/workoutRow";
import { runLabel } from "@/lib/training/labels";
import { useI18n } from "@/lib/i18n/useI18n";

const PERIODS = 12;
type Measure = "dist" | "secs" | "workouts" | "kcal";
const MEASURES: Measure[] = ["dist", "secs", "workouts", "kcal"];
const show = (k: Measure, v: number, fmt: Fmt) => (k === "dist" ? fmt.dist(v) : k === "secs" ? fmtTime(v) : fmt.num(v));
/** Axis labels: kilometres and hours are shorter than what the tooltip shows. */
const tick = (k: Measure, v: number, max: number, fmt: Fmt) =>
  k === "dist" ? `${fmt.num(v / 1000, Number.isInteger(v / 1000) ? 0 : 1)} km` : k === "secs" ? (max >= 3600 ? `${fmt.num(v / 3600, Number.isInteger(v / 3600) ? 0 : 1)} h` : fmtTime(v)) : fmt.num(v, Number.isInteger(v) ? 0 : 1);

export function VolumeCard({ workouts }: { workouts: WorkoutSummary[] }) {
  const { m, fmt } = useI18n();
  const h = m.historyPage;
  const [by, setBy] = useState<Period>("week");
  const [measure, setMeasure] = useState<Measure>("dist");
  const [hover, setHover] = useState<number | null>(null);
  if (!workouts.length) return null;
  const names: Record<Measure, string> = { dist: h.distance, secs: h.time, workouts: h.workouts, kcal: h.kcal };
  const rows = recentPeriods(workouts, by, PERIODS);
  const values = rows.map((r) => r[measure]), peak = Math.max(...values);
  const max = niceMax(peak, measure === "dist" ? 1000 : measure === "secs" ? (peak > 3600 ? 3600 : 60) : measure === "workouts" ? 2 : 1);
  const long = new Intl.DateTimeFormat(fmt.tag, { month: "long", year: "numeric" });
  const short = new Intl.DateTimeFormat(fmt.tag, by === "month" ? { month: "short" } : { day: "2-digit", month: "2-digit" });
  const name = (r: PeriodTotal) => (by === "month" ? long.format(new Date(r.start)) : fmt.date(r.start));
  const tip = hover == null ? null : rows[hover];

  return (
    <div className="card" id="history-volume">
      <div className="hist-head">
        <h2>{h.progress}</h2>
        <div className="row">
          {(["week", "month"] as const).map((p) => (
            <button key={p} type="button" className={"chip" + (by === p ? " on" : "")} aria-pressed={by === p} onClick={() => setBy(p)}>{h[p]}</button>
          ))}
        </div>
      </div>
      <p className="pc-note">{by === "week" ? h.lastWeeks(PERIODS) : h.lastMonths(PERIODS)}</p>
      <div className="pc-tiles" role="radiogroup" aria-label={h.progress}>
        {MEASURES.map((k) => (
          <button key={k} type="button" role="radio" aria-checked={k === measure} className={"st-stat" + (k === measure ? " on" : "")} onClick={() => setMeasure(k)}>
            <span className="st-stat-label">{names[k]}</span>
            <b className="st-stat-value">{show(k, rows.reduce((n, r) => n + r[k], 0), fmt)}</b>
          </button>
        ))}
      </div>
      <div className="pc" onPointerLeave={() => setHover(null)}>
        {[1, 0.5, 0].map((f) => <div key={f} className="pc-grid" style={{ bottom: `${f * 100}%` }}><span>{f ? tick(measure, max * f, max, fmt) : 0}</span></div>)}
        <div className="pc-plot">
          {rows.map((r, i) => (
            <div key={r.start} className={"pc-slot" + (hover === i ? " on" : "")} tabIndex={0} role="img"
              aria-label={`${name(r)}: ${show(measure, r[measure], fmt)}`}
              onPointerEnter={() => setHover(i)} onPointerDown={() => setHover(i)} onFocus={() => setHover(i)} onBlur={() => setHover(null)}>
              <i style={{ height: `${(100 * r[measure]) / max}%` }} />
              <span data-minor={(PERIODS - 1 - i) % 2 === 1 || undefined}>{short.format(new Date(r.start))}</span>
            </div>
          ))}
          {tip && (
            <div className="sc-tip" style={{ left: `${(100 * (hover! + 0.5)) / PERIODS}%` }} data-side={hover! >= PERIODS / 2 ? "left" : "right"}>
              <b>{name(tip)}</b>
              {MEASURES.map((k) => <div key={k}>{names[k]}: <b>{show(k, tip[k], fmt)}</b></div>)}
            </div>
          )}
        </div>
      </div>
      <details className="pc-table">
        <summary>{h.asTable}</summary>
        <div className="hist-scroll"><table>
          <tbody>
            <tr><th>{h.period}</th><th>{h.workouts}</th><th>{h.time}</th><th>{h.distance}</th><th>{h.kcal}</th></tr>
            {periodTotals(workouts, by).map((r) => (
              <tr key={r.start}><td>{name(r)}</td><td>{r.workouts}</td><td>{fmtTime(r.secs)}</td><td>{fmt.dist(r.dist)}</td><td>{fmt.num(r.kcal)}</td></tr>
            ))}
          </tbody>
        </table></div>
      </details>
    </div>
  );
}

const METRICS: TrendMetric[] = ["avgWatts", "avgSpm", "avgHr", "quality"];

export function TrendCard({ workouts, onOpen }: { workouts: WorkoutSummary[]; onOpen: (id: string) => void }) {
  const { m, fmt } = useI18n();
  const h = m.historyPage;
  const [metric, setMetric] = useState<TrendMetric>("avgWatts");
  const [kind, setKind] = useState("");
  const [hover, setHover] = useState<number | null>(null);
  // the fitness test is no normal workout: its power rises until one cannot go on
  const list = workouts.filter((w) => w.mode !== "test");
  const label = (w: WorkoutSummary) => runLabel({ key: w.key, label: w.label ?? "" }, m, fmt);
  const usable = METRICS.filter((k) => trendPoints(list, k).length > 1);
  if (!usable.length) return null;
  const cur = usable.includes(metric) ? metric : usable[0];
  // kinds of workouts that can be compared: done at least twice
  const ids = new Set(trendPoints(list, cur).map((p) => p.id)), count = new Map<string, number>();
  for (const w of list) if (ids.has(w.id)) count.set(label(w), (count.get(label(w)) ?? 0) + 1);
  const kinds = [...count].filter((e) => e[1] > 1).sort((a, b) => b[1] - a[1]).map((e) => e[0]);
  const only = kinds.includes(kind) ? kind : "";
  const pts = trendPoints(only ? list.filter((w) => label(w) === only) : list, cur);
  const names: Record<TrendMetric, string> = { avgWatts: m.history.avgW, avgSpm: h.avgRate, avgHr: h.heartRate, quality: h.technique };
  const text = (v: number) => (cur === "avgSpm" ? `${fmt.num(v, 1)}${m.view.perMin}` : `${fmt.num(v)}${cur === "avgWatts" ? " W" : cur === "avgHr" ? " bpm" : " / 100"}`);
  const vs = pts.map((p) => p.v), pad = Math.max(1, (Math.max(...vs) - Math.min(...vs)) * 0.1);
  const lo = Math.max(0, Math.floor(Math.min(...vs) - pad)), hi = Math.ceil(Math.max(...vs) + pad);
  const t0 = pts[0].t, t1 = pts[pts.length - 1].t;
  const x = (t: number) => 2 + (96 * (t - t0)) / (t1 - t0 || 1), y = (v: number) => (100 * (hi - v)) / (hi - lo);
  const tip = hover == null ? null : pts[hover], tipRun = tip && list.find((w) => w.id === tip.id);

  return (
    <div className="card" id="history-trend">
      <div className="hist-head">
        <h2>{h.development}</h2>
        {kinds.length > 0 && (
          <select className="st-select pc-select" aria-label={m.history.workout} value={only} onChange={(e) => { setKind(e.target.value); setHover(null); }}>
            <option value="">{h.allKinds}</option>
            {kinds.map((k) => <option key={k} value={k}>{k}</option>)}
          </select>
        )}
      </div>
      <div className="row">
        {usable.map((k) => (
          <button key={k} type="button" className={"chip" + (k === cur ? " on" : "")} aria-pressed={k === cur} onClick={() => { setMetric(k); setHover(null); }}>{names[k]}</button>
        ))}
      </div>
      <div className="pc pc-trend" onPointerLeave={() => setHover(null)}>
        {[hi, (hi + lo) / 2, lo].map((v) => <div key={v} className="pc-grid" style={{ bottom: `${100 - y(v)}%` }}><span>{fmt.num(v, Number.isInteger(v) ? 0 : 1)}</span></div>)}
        <div className="pc-plot">
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
            <polyline points={pts.map((p) => `${x(p.t).toFixed(2)},${y(p.avg).toFixed(2)}`).join(" ")} fill="none" stroke="var(--accent)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
          </svg>
          {pts.map((p, i) => (
            <button key={p.id} type="button" className={"pc-dot" + (hover === i ? " on" : "")} style={{ left: `${x(p.t)}%`, top: `${y(p.v)}%` }}
              aria-label={`${fmt.date(new Date(p.t).toISOString())}: ${text(p.v)}`} onClick={() => onOpen(p.id)}
              onPointerEnter={() => setHover(i)} onFocus={() => setHover(i)} onBlur={() => setHover(null)} />
          ))}
          <span className="pc-end" style={{ left: 0 }}>{fmt.date(new Date(t0).toISOString())}</span>
          <span className="pc-end" style={{ right: 0 }}>{fmt.date(new Date(t1).toISOString())}</span>
          {tip && tipRun && (
            <div className="sc-tip" style={{ left: `${x(tip.t)}%` }} data-side={x(tip.t) > 50 ? "left" : "right"}>
              <b>{text(tip.v)}</b>
              <div>{fmt.dayTime(tipRun.startedAt)}</div>
              <div>{label(tipRun)}</div>
              <div>{h.average}: {text(tip.avg)}</div>
            </div>
          )}
        </div>
      </div>
      <p className="pc-note">{h.trendNote}</p>
    </div>
  );
}
