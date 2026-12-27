import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { awake } from "@/lib/training/awake";

/** Fake Wake Lock API: requests stay pending until `grant()`. */
let locks: { release: ReturnType<typeof vi.fn>; drop: () => void }[];
let pending: (() => void)[];
let doc: { visibilityState: string };
const held = () => locks.filter((l) => !l.release.mock.calls.length).length;
const flush = async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); };
const grant = async () => { pending.splice(0).forEach((f) => f()); await flush(); };

beforeEach(() => {
  vi.useFakeTimers();
  locks = []; pending = []; doc = { visibilityState: "visible" };
  vi.stubGlobal("fetch", vi.fn(async () => ({})));
  vi.stubGlobal("document", doc);
  vi.stubGlobal("navigator", { wakeLock: { request: () => new Promise((resolve) => pending.push(() => {
    let onRelease = () => {};
    const l = { release: vi.fn(async () => {}), addEventListener: (_: string, f: () => void) => { onRelease = f; }, drop: () => onRelease() };
    locks.push(l); resolve(l);
  })) } });
});
afterEach(() => { awake.off(); vi.useRealTimers(); vi.unstubAllGlobals(); });

describe("keeping the screen awake", () => {
  it("holds one lock when several events ask at the same time", async () => {
    void awake.on(); awake.refresh(); awake.refresh();
    await grant();
    awake.refresh(); await grant();
    expect(locks).toHaveLength(1);
    awake.off();
    expect(held()).toBe(0);
  });

  it("takes a new lock after the browser dropped it on a fullscreen change", async () => {
    void awake.on(); await grant();
    locks[0].drop(); awake.refresh(); await grant();
    expect(locks).toHaveLength(2);
    expect(awake.lock).toBe(locks[1]);
  });

  it("retries on its own when the lock was dropped without an event", async () => {
    void awake.on(); await grant();
    locks[0].drop();
    vi.advanceTimersByTime(15000); await grant();
    expect(awake.lock).toBe(locks[1]);
  });

  it("releases a lock that arrives after the workout ended", async () => {
    void awake.on(); awake.off(); await grant();
    expect(held()).toBe(0);
    expect(awake.lock).toBeNull();
  });

  it("asks for nothing outside a workout or in a hidden tab", async () => {
    awake.refresh(); expect(pending).toHaveLength(0);
    doc.visibilityState = "hidden";
    void awake.on(); expect(pending).toHaveLength(0);
  });
});
