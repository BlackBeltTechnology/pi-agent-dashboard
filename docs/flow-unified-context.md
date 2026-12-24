# unified context manager: context / kb / code / git / sim

```mermaid
flowchart LR
    subgraph OLD["Replaced packages"]
        O1[pi-hermes-memory]
        O2[pi-blackhole]
        O3[context-mode]
        O4[kb-extension]
    end

    subgraph CM["packages/context-manager (one pi extension)"]
        K[Kernel: hook chassis, registry, pinned prompt block]
        T["Tools: context_search, context_get, context_status"]
        K --> T
        K --> L["Lessons: cue-fired cards (D4)"]
    end

    subgraph SCOPES["Scopes"]
        S1["kb (docs): repo markdown, FTS5 + BM25"]
        S2["code: symbols, callers (codegraph)"]
        S3["git: commits, PRs, issues (kb git-scope)"]
        S4["session / memory: indexed session output"]
        S5["sim: self-improvement memory (attempts/events JSON)"]
    end

    O1 & O2 & O3 & O4 -.replaced by.-> CM
    T --> S1 & S2 & S3 & S4
    T -.context_get passes ref through.-> S3
    L --> S1
    S5 -->|edits harness / policy| K

    CM --> P[One dashboard plugin: context-manager-plugin]
    P --> UI[Dashboard UI]
```

- `kb`: indexes repo markdown, and also indexes lesson files (one md file per lesson).
- `git`: `context_get` with `scope: "git"` passes the ref straight to `kb_get`.
- `sim`: memory for the harness editor, not for task solving. It is planned as its own scope inside `context-manager`.
- `code`: shown from the AGENTS.md split (codegraph for code, kb for docs). I did not find the code scope in the exploration doc.
