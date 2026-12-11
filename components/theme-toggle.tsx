"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";

type Theme = "light" | "dark";

function applyTheme(theme: Theme) {
  document.documentElement.dataset.theme = theme;
  document.documentElement.style.colorScheme = theme;
  localStorage.setItem("stayease-theme", theme);
}

export function ThemeToggle() {
  const pathname = usePathname();
  const [theme, setTheme] = useState<Theme>("light");
  const isAdminWorkspace = pathname.startsWith("/admin") && pathname !== "/admin/login";

  useEffect(() => {
    const current = document.documentElement.dataset.theme === "dark" ? "dark" : "light";
    setTheme(current);
  }, []);

  function toggleTheme() {
    const next = theme === "dark" ? "light" : "dark";
    applyTheme(next);
    setTheme(next);
  }

  return (
    <button
      type="button"
      onClick={toggleTheme}
      className={`theme-toggle fixed bottom-6 z-[60] flex h-11 items-center gap-2 rounded-full border border-line bg-white px-4 text-xs font-semibold text-ink shadow-lg transition hover:-translate-y-0.5 ${isAdminWorkspace ? "left-6 min-[761px]:left-[240px]" : "left-6"}`}
      aria-label={`Switch to ${theme === "dark" ? "day" : "night"} mode`}
      title={`Switch to ${theme === "dark" ? "day" : "night"} mode`}
    >
      <span aria-hidden="true" className="text-base">{theme === "dark" ? "☀" : "☾"}</span>
      <span>{theme === "dark" ? "Day mode" : "Night mode"}</span>
    </button>
  );
}
