import React, { Component, type ReactNode } from "react";
import { isChunkLoadError, reloadOnceForStaleChunk } from "../../lib/boot/stale-chunk.js";
import { t as i18nT } from "../../lib/i18n/i18n.js";

interface Props {
  children: ReactNode;
  fallback?: ReactNode;
  /**
   * When this value changes while the boundary shows its fallback, the error
   * state is cleared so the children are retried (e.g. the next streamed
   * markdown token). Omit for the previous sticky behavior.
   */
  resetKey?: unknown;
  /**
   * Render `fallback` for chunk-load errors too, instead of the stale-version "Reload" strip. The
   * one-shot guarded auto-reload still fires first (a stale deploy recovers itself); once it is spent
   * (cooldown) the caller's own retry surface shows. For lazy boundaries with a Retry card.
   * See change: lazy-load-route-views-and-previews.
   */
  fallbackForChunkErrors?: boolean;
}

interface State {
  hasError: boolean;
  error?: Error;
}

/**
 * Generic error boundary that catches render errors and displays
 * a fallback instead of crashing the entire app.
 */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false };

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  componentDidUpdate(prevProps: Props) {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false, error: undefined });
    }
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error("[ErrorBoundary]", error, info.componentStack);
    // Stale lazy chunk (rebuilt client): reload once to pick up the new bundle.
    if (isChunkLoadError(error)) reloadOnceForStaleChunk();
  }

  render() {
    if (this.state.hasError) {
      if (isChunkLoadError(this.state.error) && !(this.props.fallbackForChunkErrors && this.props.fallback)) {
        return (
          <div className="p-2 text-xs text-[var(--severity-warning-fg)] bg-[var(--severity-warning-bg)] rounded border border-[var(--severity-warning-border)] flex items-center gap-2">
            <span>{i18nT("status.newVersionAvailable", undefined, "A new version is available.")}</span>
            <button type="button" className="underline" onClick={() => window.location.reload()}>
              {i18nT("status.reload", undefined, "Reload")}
            </button>
          </div>
        );
      }
      return this.props.fallback ?? (
        <div className="p-2 text-xs text-red-400 bg-red-500/10 rounded border border-red-500/20">
          {i18nT("status.renderError", undefined, "Render error:")} {this.state.error?.message ?? "Unknown error"}
        </div>
      );
    }
    return this.props.children;
  }
}
