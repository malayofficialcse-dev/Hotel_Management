"use client";

import { usePathname } from "next/navigation";
import { useTheme } from "@/components/theme-provider";

export function ThemeToggle() {
  const pathname = usePathname();
  const { theme, toggleTheme } = useTheme();
  const isAdminWorkspace = pathname.startsWith("/admin") && pathname !== "/admin/login";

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
