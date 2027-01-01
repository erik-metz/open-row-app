import { describe, expect, it, vi } from "vitest";
import { uploadLocal } from "@/lib/account/sync";
import { importPayload } from "@/lib/account/schemas";
import { importLocal } from "@/lib/server/workouts";
import { bestWorstCurve, localSummary, niceMax, periodTotals, recentPeriods, segmentsFromStrokes, strokeSeries, trendPoints } from "@/lib/account/historyStats";
import type { HistoryRun } from "@/lib/training/history";
import { memoryStore } from "./helpers/memoryStore";
import { run } from "./helpers/runs";

const localRuns = (n: number): HistoryRun[] =>
  Array.from({ length: n }, (_, i) => run({ date: new Date(Date.UTC(2026, 10, 1 + i, 18)).toISOString(), dist: 5000 + i }));
const localTests = [{ date: "2026-11-01T09:00:00.000Z", map: 110, ftp: 82, ref: 80, done: 6, peak: 140, maxSpm: 29 }];

describe("first sign-in upload", () => {
  it("sends small batches, skips invalid runs and is idempotent end to end", async () => {
    const { store, counts } = memoryStore();
    const sent: number[] = [];
    const send = async (body: unknown) => {
      const data = importPayload.parse(body); // what the API validates
      sent.push(data.workouts.length);
      await importLocal(store, "alice", data);
      return true;
    };
    const runs = [...localRuns(23), run({ date: "broken", secs: -5 })];
    const progress: [number, number][] = [];
    expect(await uploadLocal(runs, localTests, send, (d, t) => progress.push([d, t]))).toBe(true);
    expect(sent).toEqual([10, 10, 3]);
    expect(progress.at(-1)).toEqual([23, 23]);
    expect(counts()).toMatchObject({ workouts: 23, tests: 1, bests: 1 });
    // a second upload (e.g. the flag could not be stored) changes nothing
    await uploadLocal(runs, localTests, send);
    expect(counts()).toMatchObject({ workouts: 23, tests: 1, bests: 1 });
    const best = await store.listBests("alice");
    expect(best[0].distanceM).toBe(5022);
  });

  it("reports a failed batch so it is retried later", async () => {
    let n = 0;
    expect(await uploadLocal(localRuns(12), [], async () => ++n !== 2)).toBe(false);
  });

  it("uploads tests even without workouts", async () => {
    const bodies: unknown[] = [];
    await uploadLocal([], localTests, async (b) => { bodies.push(b); return true; });
    expect(bodies).toEqual([{ workouts: [], tests: localTests }]);
  });
});

describe("history statistics", () => {
  it("weekly and monthly totals, newest first", () => {
    const list = [
      { startedAt: "2026-12-14T08:00:00", durationS: 600, distanceM: 2000, kcal: 50 }, // Monday
      { startedAt: "2026-12-13T08:00:00", durationS: 1200, distanceM: 4000, kcal: 100 }, // Sunday, previous week
      { startedAt: "2026-12-08T08:00:00", durationS: 300, distanceM: 1000, kcal: null }, // Tuesday, previous week
      { startedAt: "2026-11-30T08:00:00", durationS: 100, distanceM: 300, kcal: 10 },
    ];
    const weeks = periodTotals(list, "week");
    expect(weeks.map((w) => [w.workouts, w.secs, w.dist])).toEqual([[1, 600, 2000], [2, 1500, 5000], [1, 100, 300]]);
    expect(new Date(weeks[1].start).getDay()).toBe(1);
    const months = periodTotals(list, "month");
    expect(months.map((m) => [m.workouts, m.dist, m.kcal])).toEqual([[3, 7000, 150], [1, 300, 10]]);
  });

  it("recent weeks and months: oldest first, without gaps, also over a year and a clock change", () => {
    const now = new Date("2027-01-01T12:00:00");
    const list = [{ startedAt: "2026-12-29T08:00:00", durationS: 600, distanceM: 2000, kcal: 50 }, { startedAt: "2026-10-20T08:00:00", durationS: 300, distanceM: 900, kcal: 20 }];
    const weeks = recentPeriods(list, "week", 12, now);
    expect(weeks.map((w) => w.dist)).toEqual([0, 900, 0, 0, 0, 0, 0, 0, 0, 0, 0, 2000]);
    expect(weeks.every((w) => new Date(w.start).getDay() === 1)).toBe(true);
    expect(recentPeriods(list, "month", 4, now).map((w) => w.dist)).toEqual([900, 0, 2000, 0]);
  });
  it("axis ends at a round value", () => {
    expect([0, 3, 7, 10, 11, 41].map((v) => niceMax(v))).toEqual([1, 4, 8, 10, 20, 50]);
    expect(niceMax(12300, 1000)).toBe(20000);
  });
  it("trend: finished workouts of 3 min or more, oldest first, with the average of the last five", () => {
    const w = (i: number, avgWatts: number | null, x = {}) => ({ id: `w${i}`, startedAt: new Date(Date.UTC(2026, 10, i)).toISOString(), status: "finished", durationS: 600, avgWatts, avgSpm: null, avgHr: null, quality: null, ...x });
    const pts = trendPoints([w(7, 70), w(6, 60), w(5, 50), w(4, 40), w(3, 30), w(2, 20), w(8, null), w(9, 99, { durationS: 60 }), w(10, 99, { status: "active" })], "avgWatts");
    expect(pts.map((p) => p.v)).toEqual([20, 30, 40, 50, 60, 70]);
    expect(pts.map((p) => p.avg)).toEqual([20, 25, 30, 35, 40, 50]);
  });

  it("segments, series and best/worst force curve from the stroke rows", () => {
    const rows = run().strokeData!;
    expect(strokeSeries(rows)).toMatchObject({ t: [1.2, 3.9, 6.5], watts: [38, 42, 40], spm: [22.5, 23, 22] });
    // heart rate (column 9) and technique score (column 3) per stroke; missing → 0 (skipped by the charts)
    expect(strokeSeries([[1, 50, 20, 80, 0.8, 1.6, "base", null, null, 130], [3, 52, 20, null, 0.8, 1.6, "base", null, null]])).toMatchObject({ hr: [130, 0], q: [80, 0] });
    expect(segmentsFromStrokes(rows)).toEqual([
      { kind: "warm", start: 1.2, end: 1.2, strokes: 1, avgW: 38, avgSpm: 22.5, avgQ: 70 },
      { kind: "base", start: 3.9, end: 6.5, strokes: 2, avgW: 41, avgSpm: 22.5, avgQ: 70 },
    ]);
    const c = bestWorstCurve(rows)!;
    expect([c.best.score, c.worst.score]).toEqual([85, 70]); // the stroke scored 55 has no curve
    expect(bestWorstCurve([])).toBeNull();
  });

  it("local runs get the same summary shape as the API", () => {
    expect(localSummary(run())).toMatchObject({ id: "local-2026-12-10T18:30:00.000Z-time|30|mod", status: "finished", distanceM: 5200, maxWatts: 42 });
  });
});

describe("deleting workouts and tests", () => {
  it("removes them from this browser and from the upload queue (signed out)", async () => {
    const { deleteItems } = await import("@/lib/account/sync");
    const { history, localRunId, setHistory, setTests, tests } = await import("@/lib/training/history");
    const mem = new Map<string, string>();
    const ls = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k) };
    vi.stubGlobal("localStorage", ls);
    try {
      const runs = localRuns(3);
      setHistory(runs);
      setTests(localTests);
      ls.setItem("ruderspiel.pending", JSON.stringify({ runs: runs.map(localRunId), tests: [] }));
      const calls: string[] = [];
      const failed = await deleteItems("runs", [localRunId(runs[0]), localRunId(runs[2])], async (id) => { calls.push(id); return { ok: true, status: 204 }; });
      expect(failed).toEqual([]);
      expect(calls).toEqual([]); // signed out: nothing is sent to the server
      expect(history().map(localRunId)).toEqual([localRunId(runs[1])]);
      expect(JSON.parse(ls.getItem("ruderspiel.pending")!).runs).toEqual([localRunId(runs[1])]);
      await deleteItems("tests", ["test-2026-11-01T09:00:00.000Z"]);
      expect(tests()).toEqual([]);
    } finally { vi.unstubAllGlobals(); }
  });
});
