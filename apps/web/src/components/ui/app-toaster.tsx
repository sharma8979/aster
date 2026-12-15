"use client";

import { useEffect, useState } from "react";
import { Toaster } from "sonner";

/** Sonner toasts follow the app theme (<html data-theme>), not just the OS setting. */
export function AppToaster() {
  const [theme, setTheme] = useState<"light" | "dark">("light");
  useEffect(() => {
    const read = () => setTheme(document.documentElement.dataset.theme === "dark" ? "dark" : "light");
    read();
    const mo = new MutationObserver(read);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    return () => mo.disconnect();
  }, []);
  return <Toaster richColors position="top-right" theme={theme} />;
}
