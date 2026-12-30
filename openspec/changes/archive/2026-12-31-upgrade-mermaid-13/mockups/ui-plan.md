# UI plan: Mermaid 13 look

Mock: `mockups/2026-12-27-mermaid-13-look/` (stored SVGs of both versions in the real `MermaidBlock`).

| Surface | Component | New part | Tokens |
|---|---|---|---|
| Diagram nodes (flowchart, class, state, ER, requirement, block, kanban) | `preview/MermaidBlock.tsx` `colorizeDefaultNodes` | accent mixed into Mermaid's solid fill, accent borders and dividers | `--accent-blue`, `--accent-green`, `--accent-yellow`, `--accent-red`, `--accent-purple`, `--accent-orange` |
| Diagram viewport | `preview/MermaidBlock.tsx` | calmer background | `--bg-tertiary` (was `--bg-surface`) |
| Every other line, text and fill | `preview/mermaid-config.ts` | Mermaid 13 themes `dark` and `default` | Mermaid's own colours |

Owner choices, both in the mock: the tint (A, B or C) and the viewport background.

Rules:

- Diagram text without an author colour reaches 4.5:1 in every palette, dark and light (WCAG 1.4.3).
- An author colour is never changed.
- Phone: same block, no separate layout.
