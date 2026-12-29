"use client";
/** Expected race times over the usual distances, with your best race and what the estimate is based on
 *  (start page in race mode, history). */
import { fmtTime } from "@/lib/format";
import { useI18n } from "@/lib/i18n/useI18n";
import { bestFor, raceCapacity } from "@/lib/account/sync";
import { AMOUNTS, planKey } from "@/lib/training/plan";
import { forecast, raceTime } from "@/lib/training/race";
import { settings } from "@/lib/training/settings";
import { useAccount } from "./account/useAccount";

export default function RaceTimes() {
  const { m, fmt } = useI18n();
  useAccount(); // signed in: the evidence and the best runs come from the account
  const r = m.race;
  const { map, from } = raceCapacity();
  const basis = [from.ref && m.start.steady(settings.ref), from.test && r.basis.test, from.race && r.basis.race, from.training && r.basis.training].filter((x) => !!x);
  return (
    <>
      <div className="race-times">
        <table>
          <tbody>
            <tr><th>{m.start.distance}</th><th>{r.expected}</th><th>{r.perKm}</th><th>/500 m</th><th>{m.zones.watts}</th><th>{r.best}</th></tr>
            {AMOUNTS.race.map((metres) => {
              const f = forecast(map, metres);
              const run = bestFor(planKey("race", metres, "mod")), best = run && raceTime(run.track, metres);
              return (
                <tr key={metres}>
                  <td>{fmt.dist(metres)}</td><td><b>{fmtTime(f.secs)}</b></td><td>{fmtTime((1000 * f.secs) / metres)}</td>
                  <td>{fmtTime((500 * f.secs) / metres)}</td><td>{Math.round(f.watt)} W</td><td>{best ? fmtTime(best) : "–"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="st-hint">{r.basedOn(basis.join(", "))}</p>
    </>
  );
}
