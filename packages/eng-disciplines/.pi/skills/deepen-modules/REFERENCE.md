# Architecture vocabulary

Adapted from `codebase-design` (`DEEPENING.md`, `DESIGN-IT-TWICE.md`) in [mattpocock/skills](https://github.com/mattpocock/skills) (MIT). Use these terms exactly; do not substitute "component", "service" or "boundary".

## Terms

- **Module** — anything with an interface and an implementation: a function, class, package or slice. Scale-agnostic.
- **Interface** — everything a caller must know to use the module: types, invariants, error modes, ordering, config. Not just the type signature.
- **Depth** — leverage at the interface. A **deep** module hides a lot of behaviour behind a small interface. A **shallow** module has an interface nearly as complex as its implementation.
- **Seam** — a place where behaviour can be altered without editing in that place; where a module's interface lives.
- **Adapter** — a concrete thing satisfying an interface at a seam.
- **Leverage** — what callers get from depth: more capability per unit of interface they must learn.
- **Locality** — what maintainers get from depth: change, bugs and knowledge concentrated in one place instead of spread across callers.

## Principles

- **Deletion test.** Imagine deleting the module. Record one verdict per candidate: deleting it either **concentrates** complexity (the complexity reappears across N callers, so the module earns its keep — leave it) or merely **moves** complexity (it was a pass-through, so the module is shallow and a deepening candidate).
- **The interface is the test surface.** Test through the interface; a module that can only be tested by reaching past its interface is leaking.
- **One adapter means a hypothetical seam, two adapters means a real one.** Do not introduce a seam, port or interface for a single adapter unless a test or a system boundary needs it. Collapse single-adapter seams.
- **Depth beats count.** Prefer fewer modules that each hide more over many thin ones that each hide nothing.

## Dependency categories (how a deepened module is tested)

1. **In-process** — pure computation, in-memory state. Merge and test directly through the interface.
2. **Local-substitutable** — has a local stand-in (an in-memory database). Test with the stand-in running.
3. **Remote but owned** — your own service across a network. Define a seam; an adapter per environment (production, in-memory for tests).
4. **True external** — third-party. Inject as an adapter; mock at the seam.

## Design-It-Twice (optional)

When a deepening candidate needs a new interface, sketch at least two materially different interfaces and compare them on depth, leverage and locality before committing. This is an **option** the user may pick after a candidate is chosen, not a step of the survey; the survey proposes no interfaces.
