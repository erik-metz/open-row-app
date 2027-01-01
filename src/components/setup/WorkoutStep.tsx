"use client";
/** Step 2: workout mode as large cards, the amount as chips (or a custom value), intensity as a segmented control,
 *  switches for sprints and technique drills, and the plan preview. */
import { clamp } from "@/lib/format";
import { useI18n } from "@/lib/i18n/useI18n";
import { AMOUNTS, type Intensity, type Mode } from "@/lib/training/plan";
import { settings, type Settings } from "@/lib/training/settings";
import { IconBolt, IconClock, IconFlag, IconTrophy } from "./icons";
import PlanPreview from "./PlanPreview";
import { onEnter, Segmented, Step, Toggle } from "./ui";

const MODES: { mode: Mode; icon: React.ReactNode }[] = [
  { mode: "time", icon: <IconClock /> },
  { mode: "dist", icon: <IconFlag /> },
  { mode: "race", icon: <IconTrophy /> },
  { mode: "test", icon: <IconBolt /> },
];
const INTENSITIES: Intensity[] = ["easy", "mod", "hard"];

export default function WorkoutStep({ n, update }: { n: number; update: (patch: Partial<Settings>) => void }) {
  const { m, fmt } = useI18n();
  const S = m.start;
  const isTest = settings.mode === "test";
  const amounts = isTest ? [] : AMOUNTS[settings.mode as Exclude<Mode, "test">];
  const custom = !isTest && !amounts.includes(settings.amount);

  const setMode = (mode: Mode) => update({ mode, amount: mode === "time" ? 30 : mode === "dist" ? 2000 : mode === "race" ? 5000 : 0 });
  const commitAmount = (raw: string) => {
    const v = Math.round(+raw);
    if (v > 0) update({ amount: settings.mode === "time" ? clamp(v, 3, 240) : settings.mode === "race" ? clamp(v, 500, 42195) : clamp(v, 200, 100000) });
  };

  return (
    <Step n={n} title={m.setup.workout} id="step-workout">
      <div className="card st-workout">
        <div className="st-modes" role="radiogroup" aria-label={m.setup.workout}>
          {MODES.map(({ mode, icon }) => (
            <button key={mode} type="button" role="radio" aria-checked={settings.mode === mode} id={`mode-${mode}`}
              className={"st-mode" + (settings.mode === mode ? " on" : "")} onClick={() => setMode(mode)}>
              <span className="st-mode-icon" aria-hidden>{icon}</span>
              <b>{S.modes[mode].name}</b>
              <span>{S.modes[mode].text}</span>
            </button>
          ))}
        </div>

        {!isTest && (
          <div className="st-row2">
            <div className="st-field">
              <div className="st-field-head"><span>{settings.mode === "time" ? S.duration : S.distance}</span></div>
              <div className="st-chips" id="amount-chips">
                {amounts.map((a) => (
                  <button key={a} type="button" className={"chip" + (a === settings.amount ? " on" : "")} aria-pressed={a === settings.amount}
                    onClick={() => update({ amount: a })}>
                    {settings.mode === "time" ? m.planLabel.minutes(a) : fmt.dist(a)}
                  </button>
                ))}
                <span className={"st-custom" + (custom ? " on" : "")}>
                  <input
                    id="amount-custom" className="num" type="number" min={1} step={1} inputMode="numeric"
                    title={m.setup.customValue} aria-label={m.setup.customValue} placeholder={S.custom}
                    key={`${settings.mode}|${settings.amount}`}
                    defaultValue={custom ? settings.amount : ""}
                    onBlur={(e) => commitAmount(e.currentTarget.value)} onKeyDown={onEnter(commitAmount)}
                  />
                  <span id="amount-unit" className="muted">{settings.mode === "time" ? m.setup.minutes : m.setup.metres}</span>
                </span>
              </div>
            </div>
            {settings.mode === "race" ? <p className="st-hint">{m.race.hint}</p> : <div className="st-field">
              <div className="st-field-head"><span>{S.intensity}</span></div>
              <Segmented id="intens-row" label={S.intensity} value={settings.intensity}
                options={INTENSITIES.map((k) => ({ value: k, label: m.intensity[k].name }))}
                onChange={(k) => update({ intensity: k })} />
              <p className="st-hint">{m.intensity[settings.intensity][settings.sprints ? "text" : "steady"]}</p>
            </div>}
          </div>
        )}

        {(settings.mode === "time" || settings.mode === "dist") && (
          <div className="st-grid2" id="workout-parts">
            <Toggle id="workout-sprints" checked={settings.sprints} onChange={(sprints) => update({ sprints })} hint={S.includeSprintsHint}>{S.includeSprints}</Toggle>
            <Toggle id="workout-drills" checked={settings.technique.on} hint={S.includeDrillsHint}
              onChange={(on) => update({ technique: { ...settings.technique, on } })}>{m.technique.ui.include}</Toggle>
          </div>
        )}

        <PlanPreview />
      </div>
    </Step>
  );
}
