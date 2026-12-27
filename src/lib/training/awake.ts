/** Keep the screen awake: 1) the browser's Wake Lock API, 2) additionally a local server
 *  (prototype/server.py, forwarded via /api/awake) keeps the Mac awake with `caffeinate`. */
interface WakeLockSentinelLike { release(): Promise<void>; addEventListener(t: 'release', f: () => void): void }

export const awake = {
  lock: null as WakeLockSentinelLike | null,
  timer: null as ReturnType<typeof setInterval> | null,
  retry: null as ReturnType<typeof setInterval> | null,
  requesting: false,
  async on() {
    if (this.timer) clearInterval(this.timer);
    if (this.retry) clearInterval(this.retry);
    const ping = () => { try { fetch('/api/awake?s=150', { cache: 'no-store' }).catch(() => {}); } catch { /* no server */ } };
    ping(); this.timer = setInterval(ping, 60000);
    // the browser may drop the lock without any event we listen to
    this.retry = setInterval(() => this.refresh(), 15000);
    await this.request();
  },
  async request() {
    if (this.requesting) return;
    try {
      const nav = navigator as Navigator & { wakeLock?: { request(t: 'screen'): Promise<WakeLockSentinelLike> } };
      if (!nav.wakeLock || this.lock || document.visibilityState !== 'visible') return;
      this.requesting = true;
      const lock = await nav.wakeLock.request('screen');
      if (!this.timer) { lock.release().catch(() => {}); return; } // switched off in the meantime
      this.lock = lock;
      lock.addEventListener('release', () => { if (this.lock === lock) this.lock = null; });
    } catch (e) { console.warn('Wake Lock not possible', e); }
    finally { this.requesting = false; }
  },
  off() {
    if (this.timer) clearInterval(this.timer);
    if (this.retry) clearInterval(this.retry);
    this.timer = this.retry = null;
    try { fetch('/api/awake?s=0', { cache: 'no-store' }).catch(() => {}); } catch { /* no server */ }
    if (this.lock) { this.lock.release().catch(() => {}); this.lock = null; }
  },
  /** request again if the lock is gone, e.g. when returning to the tab (the browser releases it when the tab is
   *  hidden, which can also happen for a moment while switching to fullscreen) */
  refresh() { if (this.timer) void this.request(); },
};
