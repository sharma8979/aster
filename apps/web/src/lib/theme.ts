export type ThemePref = "light" | "dark" | "system";
export const THEME_KEY = "tm-theme";

/** Runs before first paint (inlined in <head>) so there is no flash of the wrong theme. Keep it dependency-free. */
export const THEME_INIT_SCRIPT = `(function(){try{var p=localStorage.getItem("${THEME_KEY}");if(p!=="light"&&p!=="dark")p="system";var d=p==="dark"||(p==="system"&&window.matchMedia("(prefers-color-scheme: dark)").matches);document.documentElement.dataset.theme=d?"dark":"light";}catch(e){}})();`;

export function readPref(): ThemePref {
  try {
    const v = localStorage.getItem(THEME_KEY);
    return v === "light" || v === "dark" ? v : "system";
  } catch { return "system"; }
}

export function resolve(pref: ThemePref): "light" | "dark" {
  return pref === "system" ? (window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light") : pref;
}

export function applyPref(pref: ThemePref) {
  try { if (pref === "system") localStorage.removeItem(THEME_KEY); else localStorage.setItem(THEME_KEY, pref); } catch { /* storage blocked: still apply for this visit */ }
  document.documentElement.dataset.theme = resolve(pref);
  window.dispatchEvent(new Event(THEME_EVENT));
}

export const THEME_EVENT = "tm-theme-change";
