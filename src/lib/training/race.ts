/** Races: expected times over any distance and the evidence they are based on (docs/training-load.md, "Races").
 *  Pure, so the browser (local history) and the server (account) evaluate workouts the same way. */
import { clamp, speedFromPower } from '../format';

/** The steady power is this share of the maximum aerobic power (MAP), see training/fitnessTest.ts. */
export const REF_SHARE = 0.72;

/** Longest effort at MAP (s), and how fast the sustainable power falls with the duration: about 80 % of MAP over
 *  22 min and 71 % over 47 min, close to Paul's law (+5 s /500 m when the distance doubles). */
const MAP_SEC = 300, FADE = 0.15;
/** Share of MAP that can be held for `secs` seconds. */
export const powerShare = (secs: number) => clamp((Math.max(1, secs) / MAP_SEC) ** -FADE, 0.5, 1.3);

export const wattsFor = (metres: number, secs: number) => (secs > 0 ? 2.8 * (metres / secs) ** 3 : 0);
/** The MAP that an all-out effort of this distance and time implies. */
export const impliedMap = (metres: number, secs: number) => wattsFor(metres, secs) / powerShare(secs);

export interface RaceForecast { metres: number; secs: number; watt: number }
/** Expected race result: the fastest even pace that can just be held to the end. */
export function forecast(map: number, metres: number): RaceForecast {
  let watt = Math.max(1, map) * 0.8, secs = metres / speedFromPower(watt);
  for (let i = 0; i < 25; i++) { watt = Math.max(1, map) * powerShare(secs); secs = metres / speedFromPower(watt); }
  return { metres, secs, watt };
}

/** Pacing by quarters, as a share of the expected power: starting a little below it and finishing above it beats
 *  starting too fast and fading. */
export const RACE_PACING = [0.97, 0.99, 1.01, 1.03];
/** Race stroke rate: the shorter, the higher. */
export const raceRate = (metres: number) => (metres <= 1000 ? 30 : metres <= 2000 ? 28 : metres <= 6000 ? 26 : 24);
/** The last metres, where nothing is held back any more. */
export const finalMetres = (metres: number) => (metres <= 1000 ? 250 : 500);

/** Seconds from the first stroke to the start of the race. Fixed for every race: it finds the race inside the track of
 *  a stored workout (`raceTime`), so changing it would misread earlier races. */
export const RACE_LEAD_SEC = 600;

type Track = [number, number][];
/** Distance at a time of the track, interpolated. */
export function trackDistAt(tr: Track, t: number): number {
  if (t <= 0 || !tr.length) return 0;
  for (let i = 1; i < tr.length; i++) {
    if (t <= tr[i][0]) { const [t0, d0] = tr[i - 1], [t1, d1] = tr[i]; return d0 + ((d1 - d0) * (t - t0)) / Math.max(0.01, t1 - t0); }
  }
  return tr[tr.length - 1][1];
}
/** Race time (s) in the track of a race workout, null if the distance was not reached. */
export function raceTime(track: Track, metres: number): number | null {
  const goal = trackDistAt(track, RACE_LEAD_SEC) + metres;
  for (let i = 1; i < track.length; i++) {
    const [t0, d0] = track[i - 1], [t1, d1] = track[i];
    if (t1 <= RACE_LEAD_SEC || d1 < goal - 0.2 /* rounding of the track */) continue;
    return t0 + (clamp((goal - d0) / Math.max(0.01, d1 - d0), 0, 1)) * (t1 - t0) - RACE_LEAD_SEC;
  }
  return null;
}
export const isRaceKey = (key: string) => key.startsWith('race|');
export const raceMetres = (key: string) => (isRaceKey(key) ? Number(key.split('|')[1]) || 0 : 0);

// ---------- evidence ----------

/** Fitness changes: only this many days count. */
export const EVIDENCE_DAYS = 90;
/** Lengths of continuous rowing looked at in ordinary workouts (s). Shorter ones say little about endurance. */
const WINDOWS = [300, 600, 1200, 1800, 2700];

export interface Evidence {
  /** last step test */
  test: { map: number; date: string } | null;
  /** last finished race */
  race: { metres: number; secs: number; date: string } | null;
  /** the MAP that the best stretch of any workout proves; most workouts are easier than possible, so it is a minimum */
  training: { map: number; date: string } | null;
}
export const NO_EVIDENCE: Evidence = { test: null, race: null, training: null };

export interface EvidenceRun { key: string; complete: boolean; date: string; track: Track }

/** Highest MAP implied by any stretch of the track of one of the `WINDOWS` lengths. */
export function trackMap(track: Track): number {
  let best = 0;
  for (const win of WINDOWS) {
    let j = 0;
    for (let i = 1; i < track.length; i++) {
      while (j + 1 < i && track[i][0] - track[j + 1][0] >= win) j++;
      const dt = track[i][0] - track[j][0];
      if (dt >= win) best = Math.max(best, impliedMap(track[i][1] - track[j][1], dt));
    }
  }
  return best;
}

export function evidence(runs: EvidenceRun[], tests: { map: number; date: string }[], now = Date.now()): Evidence {
  const from = now - EVIDENCE_DAYS * 86_400_000;
  const recent = <T extends { date: string }>(xs: T[]) => xs.filter((x) => Date.parse(x.date) >= from).sort((a, b) => Date.parse(b.date) - Date.parse(a.date));
  const out: Evidence = { ...NO_EVIDENCE };
  const t = recent(tests)[0];
  if (t) out.test = { map: t.map, date: t.date };
  for (const r of recent(runs)) {
    const track = r.track ?? [];
    if (!out.race && isRaceKey(r.key) && r.complete) {
      const metres = raceMetres(r.key), secs = raceTime(track, metres);
      if (secs) out.race = { metres, secs, date: r.date };
    }
    const map = Math.round(trackMap(track));
    if (map > (out.training?.map ?? 0)) out.training = { map, date: r.date };
  }
  return out;
}

export interface Capacity { map: number; from: { ref: boolean; test: boolean; race: boolean; training: boolean } }
/** MAP to expect in a race. A race says most; then the steady power the rower set (it follows the test and is corrected
 *  after workouts); the test counts least, because its one-minute steps flatter. Workouts can only raise the value. */
export function capacity(e: Evidence, ref: number, refSet: boolean): Capacity {
  const useRef = refSet || (!e.test && !e.race);
  const parts: [number, number][] = [];
  if (useRef) parts.push([ref / REF_SHARE, 2]);
  if (e.test) parts.push([e.test.map, 1]);
  if (e.race) parts.push([impliedMap(e.race.metres, e.race.secs), 4]);
  const base = parts.reduce((a, [v, w]) => a + v * w, 0) / parts.reduce((a, [, w]) => a + w, 0);
  const training = (e.training?.map ?? 0) > base;
  return { map: training ? e.training!.map : base, from: { ref: useRef, test: !!e.test, race: !!e.race, training } };
}
