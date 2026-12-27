"use client";
/** Switches fullscreen on and off (also: F key, Esc to leave). Not shown where the browser has no fullscreen. */
import { useSyncExternalStore } from "react";
import { useI18n } from "@/lib/i18n/useI18n";
import { fullscreen } from "@/lib/ui/fullscreen";

export default function FullscreenButton({ className }: { className?: string }) {
  const { m } = useI18n();
  const on = useSyncExternalStore(fullscreen.subscribe, fullscreen.active, () => false);
  if (!fullscreen.supported()) return null;
  return (
    // blur: a focused button would keep the training controls visible
    <button className={className} onClick={(e) => { e.currentTarget.blur(); void fullscreen.toggle(); }}>
      {on ? m.view.exitFullscreen : m.view.fullscreen}
    </button>
  );
}
