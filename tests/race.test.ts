import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { capacity, evidence, forecast, impliedMap, isRaceKey, NO_EVIDENCE, RACE_LEAD_SEC, raceTime, REF_SHARE, trackMap, wattsFor } from "@/lib/training/race";
import { makePlan, planKey, samePhase, type Plan } from "@/lib/training/plan";
import { planSlots } from "@/lib/technique/slots";
import { computeZone } from "@/lib/training/zones";
import { inBand, targetBands } from "@/lib/ui/viewModel";
import { bestRun, type HistoryRun } from "@/lib/training/history";
import { runLabel } from "@/lib/training/labels";
import { summarize } from "@/lib/training/result";
import { Game } from "@/lib/training/game";
import { dataIn, dev, deviceHooks } from "@/lib/ble/device";
import { forces } from "@/lib/analysis/forces";
import { makeFmt, speedFromPower } from "@/lib/format";
import { importLocal, loadEvidence, updateBest } from "@/lib/server/workouts";
import { workoutPayload } from "@/lib/account/schemas";
import en from "@/lib/i18n/locales/en";
import { memoryStore } from "./helpers/memoryStore";
import { run as storedRun } from "./helpers/runs";

/** Track of a race: the lead-in at 2 m/s, the distance in `secs`, `cool` seconds of cool-down. */
function raceTrack(metres: number, secs: number, cool = 300): [number, number][] {
  const lead = RACE_LEAD_SEC * 2, out: [number, number][] = [];
  for (let t = 0; t <= RACE_LEAD_SEC + secs + cool; t += 2) {
    const r = t - RACE_LEAD_SEC;
    out.push([t, r <= 0 ? t * 2 : r <= secs ? lead + (metres * r) / secs : lead + metres + (r - secs) * 2]);
  }
  return out;
}
const day = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString();
const raceRun = (metres: number, secs: number, over: Partial<HistoryRun> = {}, cool = 300) =>
  storedRun({ key: `race|${metres}`, secs: RACE_LEAD_SEC + secs + cool, track: raceTrack(metres, secs, cool), date: day(1), strokeData: [], ...over });

describe("Forecast", () => {
  it("longer distances: lower power, slower pace, close to Paul's law", () => {
    const f = [1000, 2000, 5000, 10000].map((d) => forecast(190, d));
    f.forEach((x, i) => {
      expect(wattsFor(x.metres, x.secs)).toBeCloseTo(x.watt, 3);
      if (i) expect(x.watt).toBeLessThan(f[i - 1].watt);
    });
    const split = (i: number) => (500 * f[i].secs) / f[i].metres;
    for (const i of [1, 3]) { expect(split(i) - split(i - 1)).toBeGreaterThan(3); expect(split(i) - split(i - 1)).toBeLessThan(9); }
    // 5 km around the threshold, 10 km around the steady power
    expect(f[2].watt / 190).toBeGreaterThan(0.77); expect(f[2].watt / 190).toBeLessThan(0.83);
    expect(f[3].watt / 190).toBeGreaterThan(0.68); expect(f[3].watt / 190).toBeLessThan(0.74);
  });
  it("a race result implies the MAP it was forecast from", () => {
    const f = forecast(150, 5000);
    expect(impliedMap(5000, f.secs)).toBeCloseTo(150, 1);
  });
});

describe("Evidence", () => {
  it("finds the race inside the track, null when the distance was not reached", () => {
    expect(raceTime(raceTrack(5000, 1321), 5000)).toBeCloseTo(1321, 0);
    expect(raceTime(raceTrack(5000, 1321, 0).slice(0, -40), 5000)).toBeNull();
  });
  it("a race counts most; easy workouts never lower the value, a strong one raises it", () => {
    const ref = 130, only = capacity(NO_EVIDENCE, ref, true).map;
    expect(only).toBeCloseTo(ref / REF_SHARE);
    const easy = evidence([storedRun({ date: day(2), track: Array.from({ length: 900 }, (_, i) => [i * 2, i * 4]) })], []);
    expect(capacity(easy, ref, true)).toMatchObject({ map: only, from: { training: false } });
    const v = speedFromPower(200);
    const strong = evidence([storedRun({ date: day(2), track: Array.from({ length: 900 }, (_, i) => [i * 2, i * 2 * v]) })], []);
    expect(capacity(strong, ref, true).map).toBeGreaterThan(230);
    expect(capacity(strong, ref, true).from.training).toBe(true);
    const slow = evidence([raceRun(5000, forecast(150, 5000).secs)], [{ map: 205, date: day(5) }]);
    const c = capacity(slow, ref, true).map;
    expect(c).toBeGreaterThan(150); expect(c).toBeLessThan(175);
  });
  it("ignores old results and unfinished races, and an untouched default power once there is a test", () => {
    const e = evidence([raceRun(5000, 1300, { date: day(120) }), raceRun(5000, 1500, { complete: false })], [{ map: 300, date: day(200) }]);
    expect(e.race).toBeNull(); expect(e.test).toBeNull();
    expect(capacity({ ...NO_EVIDENCE, test: { map: 180, date: day(1) } }, 35, false).map).toBe(180);
  });
  it("a stretch must last at least five minutes", () => {
    expect(trackMap([[0, 0], [120, 600]])).toBe(0);
  });
});

describe("Race plan", () => {
  const T = { on: true, freq: "many", warmup: true, warmupLen: "normal" } as const;
  for (const metres of [500, 1000, 2000, 5000, 10000, 42195]) {
    it(`${metres} m: warm-up, 18 and 20 strokes/min, then the distance without a break in the expected time`, () => {
      const p: Plan = makePlan("race", metres, "mod", 130, 190), f = forecast(190, metres);
      expect(p.segs.filter((s) => s.start < p.warm - 0.01).map((s) => [s.kind, s.spm])).toEqual([["warm", 18], ["warm", 18], ["warm", 18], ["base", 18], ["base", 20], ["rest", 18]]);
      expect(p.warm).toBe(RACE_LEAD_SEC);
      const race = p.segs.filter((s) => s.name === "race");
      expect(race).toHaveLength(4);
      expect(race[0].start).toBe(p.warm);
      race.forEach((s, i) => { if (i) { expect(s.watt).toBeGreaterThanOrEqual(race[i - 1].watt); expect(samePhase(race[i - 1], s)).toBe(true); } });
      expect(race.reduce((d, s) => d + s.v * s.dur, 0)).toBeCloseTo(metres, 0);
      expect(Math.abs(race.reduce((t, s) => t + s.dur, 0) - f.secs)).toBeLessThan(Math.max(3, f.secs * 0.004));
      // no drills, only the build-up in the warm-up and its reverse in the cool-down
      const slots = planSlots(p, T);
      expect(slots.map((s) => s.phase)).toEqual(["warm", "cool"]);
      expect(slots[0].dur).toBe(300);
    });
  }
  it("power limit until the last metres, the gauge shows the same", () => {
    const seg = makePlan("race", 5000, "mod", 130).segs.find((s) => s.name === "race")!;
    for (const s of [seg, { ...seg, open: true }]) {
      const b = targetBands(s.kind, s.watt, s.spm, true, s);
      for (let w = 60; w <= 300; w++) expect(inBand(w, b.power)).toBe(computeZone(s, w, s.spm).pz === "ok");
      for (let r = 18; r <= 36; r++) expect(inBand(r, b.rate)).toBe(computeZone(s, s.watt, r).sz === "ok");
    }
    expect(computeZone(seg, seg.watt * 1.2, seg.spm).pz).toBe("high");
    expect(computeZone({ ...seg, open: true }, seg.watt * 1.6, seg.spm + 6)).toEqual({ pz: "ok", sz: "ok" });
  });
  it("key and label", () => {
    expect(planKey("race", 5000, "hard")).toBe("race|5000");
    expect(isRaceKey("race|5000")).toBe(true);
    expect(runLabel({ key: "race|5000", label: "" }, en, makeFmt("en-US"))).toBe("Race · 5,000 m");
  });
});

describe("Best race", () => {
  it("compares the race time, not the length of the workout (browser and server)", async () => {
    const slow = raceRun(2000, 560, { id: "slow", startedAt: day(3) }, 20), fast = raceRun(2000, 520, { id: "fast", startedAt: day(2) }, 300);
    expect(slow.secs).toBeLessThan(fast.secs);
    expect(bestRun("race|2000", [slow, fast])?.id).toBe("fast");
    const { store } = memoryStore();
    await importLocal(store, "u", { workouts: [slow, fast].map((r) => workoutPayload.parse(r)), tests: [] });
    await updateBest(store, "u", "race|2000");
    expect((await store.listBests("u"))[0].workoutId).toBe("fast");
    const e = await loadEvidence(store, "u");
    expect(e.race!.secs).toBeCloseTo(520, 0);
    expect((await loadEvidence(store, "someone else"))).toEqual(NO_EVIDENCE);
  });
});

describe("Rowing a race", () => {
  let clock = 0;
  beforeEach(() => { vi.useFakeTimers(); vi.spyOn(performance, "now").mockImplementation(() => clock);
    const mem = new Map<string, string>();
    vi.stubGlobal("localStorage", { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => mem.set(k, v), removeItem: (k: string) => mem.delete(k) });
  });
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

  function row(metres: number, level: (g: Game) => number, opts: { cutCool?: boolean; best?: HistoryRun; opponent?: 0 | 2 } = {}) {
    const said: string[] = [];
    let aborted: boolean | null = null;
    const game = new Game({
      dev, forces, voice: { on: true, say: (t) => said.push(t), hint: (t) => { said.push(t); return true; }, prefetch: () => {} },
      bestRun: () => opts.best ?? null, style: () => "friendly", messages: () => en, onStart: () => {}, onFinish: (a) => { aborted = a; },
    });
    deviceHooks.onStroke = () => game.onStroke();
    Object.assign(dev, { source: "sim", connected: true, distance: 0, strokes: 0, lastActivity: 0, lastDistAt: 0, power: 0, spm: 0 });
    game.start({ mode: "race", amount: metres, intensity: "mod", ref: 130, map: 190, best: true, voice: true, coachStyle: "friendly", opponent: opts.opponent ?? 0 });
    let dist = 0, strokes = 0, next = 1000, gapAtStart: number | null = null, ghostAtStart: number | null = null;
    for (clock = 0; clock < 100 * 60_000 && aborted === null; clock += 50) {
      vi.advanceTimersByTime(50);
      const tg = game.currentTarget(), p = tg.watt * level(game);
      dist += speedFromPower(p) * 0.05;
      if (clock >= next) {
        const cyc = 60 / tg.spm;
        dataIn({ power: p, drive: cyc * 0.36, recovery: cyc * 0.64 });
        dataIn({ strokes: ++strokes, distance: dist });
        next = clock + cyc * 1000;
      }
      const before = game.s.warmDist;
      game.tick();
      if (before == null && game.s.warmDist != null) { gapAtStart = game.s.dispDist - game.s.opponent.d; ghostAtStart = game.ghostDist(); }
      if (opts.cutCool && game.s.mainDone) game.finish(true);
    }
    return { game, said, aborted, gapAtStart, ghostAtStart };
  }

  for (const opponent of [0, 2] as const) {
    it(`2000 m on target (coach boat level ${opponent}): expected time, announcements, both boats start together`, () => {
      const { game, said, aborted, gapAtStart } = row(2000, () => 1, { opponent });
      const s = game.s, R = en.race;
      expect(aborted).toBe(false);
      expect(Math.abs(s.race!.secs! - forecast(190, 2000).secs)).toBeLessThan(6);
      expect(Math.abs(gapAtStart!)).toBeLessThan(0.5);
      const order = [R.soon, said.find((x) => x.startsWith("The race is on"))!, R.half, R.last(500), R.done].map((x) => said.indexOf(x));
      order.forEach((x, i) => expect(x).toBeGreaterThan(i ? order[i - 1] : -1));
      expect(said.filter((x) => x.startsWith("The race is on"))).toHaveLength(1);
      expect(raceTime(s.track, 2000)).toBeCloseTo(s.race!.secs!, 0);
    });
  }

  it("ending right at the finish still counts, with the race as the result", () => {
    const best = raceRun(2000, 700);
    const { game, aborted, ghostAtStart } = row(2000, () => 1, { cutCool: true, best });
    expect(aborted).toBe(false);
    expect(ghostAtStart).toBeCloseTo(game.s.warmDist!, 0);
    const res = summarize(game.s, [], aborted!, 130, en, makeFmt("en-US"));
    expect(res.hero.dist).toBe(2000);
    expect(res.hero.secs).toBe(game.s.race!.secs);
    expect(res.compare).toEqual({ kind: "time", delta: Math.round(700 - game.s.race!.secs!) });
    expect(bestRun("race|2000")!.complete).toBe(true);
  });

  it("easy rowing before the start does not lower the race targets; an unreachable pace does come down", () => {
    const lazy = row(5000, (g) => (g.s.warmDist == null ? 0.6 : 1));
    expect(lazy.game.s.plan!.segs.filter((x) => x.name === "race").every((x) => x.ease === undefined)).toBe(true);
    const first = lazy.game.s.plan!.segs.find((x) => x.name === "race")!.watt;
    const weak = row(5000, (g) => (g.s.warmDist == null ? 1 : (first * 0.8) / g.currentTarget().watt));
    expect(weak.game.s.mainDone).toBe(true);
    expect(weak.game.s.plan!.segs.filter((x) => x.name === "race").at(-1)!.ease).toBeLessThan(0.9);
    const res = summarize(weak.game.s, [], false, 130, en, makeFmt("en-US"));
    expect(res.race!.secs).toBeGreaterThan(res.race!.expected);
    expect(res.refSuggestion!.value).toBeLessThan(130);
  });
});
