// GENERIC error boundary of one independently failing part of the mock site (a pane canvas, a frame, the Locate frame,
// the overview, a mock section, a pane document's content). A render error replaces only that part with a panel
// naming the part, its reference and the message, plus Retry; the rest of the page and its scroll stay. A failed
// part retries on Retry and when the mock list store updates (a hot update of the failing code); a healthy part never
// resets. Errors go to `console.error`, never to `__mock/client-error` (that ring drives the degraded verdict);
// `mock-check` finds the panel by `data-mk-part-error`. See change: fix-mock-site-stability (design D3).
import { Component, type ErrorInfo, type ReactElement, type ReactNode } from "react";
import { useMocks } from "./mock-store.ts";

interface Props { refText: string; label: string; version: number; children: ReactNode }

class PartBoundary extends Component<Props, { error: Error | null }> {
  state: { error: Error | null } = { error: null };
  static getDerivedStateFromError(error: unknown) { return { error: error instanceof Error ? error : new Error(String(error)) }; }
  componentDidCatch(error: Error, info: ErrorInfo) { console.error("[mock-site] #%s failed to render:", this.props.refText, error, info.componentStack); }
  componentDidUpdate(prev: Props) { if (this.state.error && prev.version !== this.props.version) this.setState({ error: null }); }
  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    const { refText, label } = this.props;
    return (
      <div role="alert" className="mk-part-error" data-mk-part-error={refText}>
        <div className="mk-pe-h"><b>{label} failed to render</b> <code>#{refText}</code></div>
        <pre className="mk-pe-msg">{error.message || String(error)}</pre>
        <div className="mk-pe-f">
          <button type="button" className="mk-btn" onClick={() => this.setState({ error: null })}>Retry</button>
          <span>Rest of the page still works. Saving a fix re-renders this part.</span>
        </div>
      </div>
    );
  }
}

/** Contain render errors of `children` to this part. */
export function Part({ refText, label, children }: { refText: string; label: string; children: ReactNode }): ReactElement {
  const { version } = useMocks();
  return <PartBoundary refText={refText} label={label} version={version}>{children}</PartBoundary>;
}
