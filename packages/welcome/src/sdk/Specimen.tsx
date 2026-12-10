/**
 * `<Specimen of fixture>`: a live dashboard component rendered from a named fixture (design D7).
 * `registerSpecimens` takes a registry whose entries `load()` the renderer lazily; the real specimens
 * (client + plugin components under `SpecimenProvider`) are registered by `src/specimens`.
 * The slot hands the renderer the fixture plus the live theme mode / name / language (the provider that
 * wraps the component needs them). An unregistered id or fixture renders a labelled placeholder (never throws).
 * See change: add-welcome-tutorial (tasks 3.2, 5.2).
 */
import { Component, type ComponentType, type ErrorInfo, lazy, type ReactNode, Suspense } from "react";
import { useHomeState } from "./hooks";
import { useSdkLabels } from "./labels";

/** What the slot hands a specimen renderer: its fixture + the live dashboard theme / language. */
export interface SpecimenRenderProps<F> {
  fixture: F;
  mode: "light" | "dark";
  themeName: string;
  lang: string;
}

export interface SpecimenDef<F> {
  /** Named fixtures, typed from the shared API types by the specimen author. */
  fixtures: Readonly<Record<string, F>>;
  /** Lazy slot: `() => import("./specimens/FolderKbSection")`. */
  load: () => Promise<{ default: ComponentType<SpecimenRenderProps<F>> }>;
}

/** Registry entry with the fixture type erased (one cast, in `defineSpecimen`). */
export interface RegisteredSpecimen {
  fixtures: Readonly<Record<string, unknown>>;
  /** Only one fixture of this specimen may be mounted per page (module-global state / id-less endpoints). */
  exclusive?: boolean;
  load: () => Promise<{ default: ComponentType<SpecimenRenderProps<unknown>> }>;
}
export type SpecimenRegistry = Readonly<Record<string, RegisteredSpecimen>>;

export function defineSpecimen<F>(def: SpecimenDef<F>): RegisteredSpecimen {
  return def as unknown as RegisteredSpecimen;
}

let registry: SpecimenRegistry = {};
const lazyCache = new Map<string, ComponentType<SpecimenRenderProps<unknown>>>();

export function registerSpecimens(next: SpecimenRegistry): void {
  registry = { ...registry, ...next };
  for (const id of Object.keys(next)) lazyCache.delete(id);
}

/** Test seam. */
export function resetSpecimens(): void {
  registry = {};
  lazyCache.clear();
}

function hasSpecimen(id: string, fixture: string): boolean {
  return Object.hasOwn(registry[id]?.fixtures ?? {}, fixture);
}

function lazyFor(id: string, def: RegisteredSpecimen): ComponentType<SpecimenRenderProps<unknown>> {
  let c = lazyCache.get(id);
  if (!c) {
    c = lazy(def.load);
    lazyCache.set(id, c);
  }
  return c;
}

function Placeholder({ of, fixture }: SpecimenProps) {
  const labels = useSdkLabels();
  return (
    <div className="specimen specimen-placeholder" role="note" data-specimen={of} data-fixture={fixture}>
      {labels.specimenPlaceholder(of, fixture)}
    </div>
  );
}

class SpecimenBoundary extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: Error, info: ErrorInfo) {
    console.warn("[home-sdk] specimen failed to render", error, info.componentStack);
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

export interface SpecimenProps {
  /** Registry id of the specimen. */
  of: string;
  /** Fixture name within that specimen. */
  fixture: string;
}

export function Specimen({ of, fixture }: SpecimenProps) {
  const { theme, lang } = useHomeState();
  const def = registry[of];
  if (!def || !hasSpecimen(of, fixture)) return <Placeholder of={of} fixture={fixture} />;
  const Lazy = lazyFor(of, def);
  const fallback = <Placeholder of={of} fixture={fixture} />;
  return (
    <SpecimenBoundary fallback={fallback}>
      <Suspense fallback={fallback}>
        <div className="specimen" data-specimen={of} data-fixture={fixture}>
          <Lazy fixture={def.fixtures[fixture]} mode={theme?.mode ?? "dark"} themeName={theme?.name ?? "base"} lang={lang} />
        </div>
      </Suspense>
    </SpecimenBoundary>
  );
}
