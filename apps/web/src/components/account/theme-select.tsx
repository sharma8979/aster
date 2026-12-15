"use client";

import { useEffect, useSyncExternalStore } from "react";
import { Monitor, Moon, Sun } from "lucide-react";
import { applyPref, readPref, THEME_EVENT, type ThemePref } from "@/lib/theme";

const OPTIONS: { id: ThemePref; label: string; hint: string; icon: typeof Sun }[] = [
  { id: "light", label: "Light", hint: "Bright background", icon: Sun },
  { id: "dark", label: "Dark", hint: "Easy on the eyes at night", icon: Moon },
  { id: "system", label: "System", hint: "Match your device", icon: Monitor },
];

const subscribe = (cb: () => void) => {
  window.addEventListener(THEME_EVENT, cb);
  window.addEventListener("storage", cb);
  return () => { window.removeEventListener(THEME_EVENT, cb); window.removeEventListener("storage", cb); };
};

export function ThemeSelect() {
  const pref = useSyncExternalStore(subscribe, readPref, () => null);
  // While on "System", follow the device when it switches between light and dark.
  useEffect(() => {
    if (pref !== "system") return;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const on = () => applyPref("system");
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, [pref]);

  const choose = (p: ThemePref) => applyPref(p);

  return (
    <div role="radiogroup" aria-label="Theme" className="grid gap-3 sm:grid-cols-3">
      {OPTIONS.map((o) => {
        const on = pref === o.id;
        return (
          <button key={o.id} type="button" role="radio" aria-checked={on} onClick={() => choose(o.id)}
            className={`rounded-xl border p-4 text-left transition-colors ${on ? "border-brand bg-brand/5 ring-1 ring-brand" : "border-border hover:bg-surface-2"}`}>
            <o.icon className="mb-2 size-5 text-brand" aria-hidden />
            <p className="font-medium">{o.label}</p>
            <p className="mt-0.5 text-xs text-muted">{o.hint}</p>
          </button>
        );
      })}
    </div>
  );
}
