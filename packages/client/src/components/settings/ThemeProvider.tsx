import React, { createContext, type ReactNode, useContext } from "react";
import { type ThemeState, useTheme } from "../../hooks/useTheme.js";

const ThemeContext = createContext<ThemeState | null>(null);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const theme = useTheme();
  return <ThemeContext.Provider value={theme}>{children}</ThemeContext.Provider>;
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
