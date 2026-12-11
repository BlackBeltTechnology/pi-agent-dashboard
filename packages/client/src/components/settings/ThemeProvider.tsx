import React, { createContext, type ReactNode, useContext } from "react";
import { type ThemeState, useTheme } from "../../hooks/useTheme.js";

const ThemeContext = createContext<ThemeState | null>(null);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const theme = useTheme();
  return <ThemeContext.Provider value={theme}>{children}</ThemeContext.Provider>;
}

/**
 * Provide a fixed `ThemeState` without `useTheme`'s side effects (storage reads, `data-theme` / CSS-var writes).
 * For hosts that own the real theme (welcome-tutorial specimens: the dashboard parent pushes it over the bridge).
 * See change: add-welcome-tutorial (task 5.2).
 */
export function StaticThemeProvider({ value, children }: { value: ThemeState; children: ReactNode }) {
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useThemeContext(): ThemeState {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error("useThemeContext must be used within ThemeProvider");
  return ctx;
}

/** Like `useThemeContext` but `null` outside a provider (Settings pages mounted standalone). */
export function useOptionalThemeContext(): ThemeState | null {
  return useContext(ThemeContext);
}
