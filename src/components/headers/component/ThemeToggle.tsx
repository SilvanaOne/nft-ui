"use client";

import { Moon, Sun } from "lucide-react";
import { useTheme } from "@/context/theme";

export function ThemeToggle() {
  const { theme, toggleTheme } = useTheme();
  const isDark = theme === "dark";

  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label={isDark ? "Switch to light theme" : "Switch to dark theme"}
      className="group inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-jacarta-100 bg-white text-jacarta-700 transition-colors hover:border-transparent hover:bg-accent hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent dark:border-transparent dark:bg-white/[.15] dark:text-white dark:hover:bg-accent sm:h-10 sm:w-10"
    >
      <Moon className="h-4 w-4 dark:hidden" aria-hidden="true" />
      <Sun className="hidden h-4 w-4 dark:block" aria-hidden="true" />
    </button>
  );
}
