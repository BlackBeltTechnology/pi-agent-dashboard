/**
 * Strings the SDK components render themselves (placeholders, close button). The app supplies
 * translated ones through `SdkLabelsProvider`; the defaults are English so the SDK works alone.
 * See change: add-welcome-tutorial (task 3.2).
 */
import { createContext, type ReactNode, useContext } from "react";

export interface SdkLabels {
  shotMissing(id: string): string;
  specimenPlaceholder(id: string, fixture: string): string;
  popClose: string;
}

export const DEFAULT_SDK_LABELS: SdkLabels = {
  shotMissing: (id) => `Screenshot not available: ${id}`,
  specimenPlaceholder: (id, fixture) => `Live specimen not available yet: ${id} (${fixture})`,
  popClose: "Close",
};

const LabelsContext = createContext<SdkLabels>(DEFAULT_SDK_LABELS);

export function SdkLabelsProvider({ labels, children }: { labels: SdkLabels; children: ReactNode }) {
  return <LabelsContext.Provider value={labels}>{children}</LabelsContext.Provider>;
}

export function useSdkLabels(): SdkLabels {
  return useContext(LabelsContext);
}
