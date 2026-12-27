/** Fullscreen for the whole page, so it survives start page → workout → result.
 *  Keeping the screen awake is separate (training/awake.ts); awake asks again on every fullscreen change. */
export const fullscreen = {
  /** false e.g. on iPhones, where only videos can go fullscreen */
  supported: () => typeof document !== 'undefined' && !!document.fullscreenEnabled,
  active: () => typeof document !== 'undefined' && !!document.fullscreenElement,
  /** must be called from a click or key press */
  async toggle() {
    if (!this.supported()) return;
    try {
      if (this.active()) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
    } catch (e) { console.warn('Fullscreen not possible', e); }
  },
  subscribe(f: () => void) {
    document.addEventListener('fullscreenchange', f);
    return () => document.removeEventListener('fullscreenchange', f);
  },
};
