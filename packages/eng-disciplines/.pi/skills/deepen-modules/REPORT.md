# Report format

Adapted from `HTML-REPORT.md` in [mattpocock/skills](https://github.com/mattpocock/skills) (MIT).

A single self-contained `report.html`: no local assets, no build step.

## Where it goes

1. Resolve the temp dir: `$TMPDIR`, else `/tmp`, else `%TEMP%`. If the resolved directory lies inside the repository, skip it and take the next candidate; never create the report directory inside the checkout.
2. Create a private directory in it with `mkdtemp` (for example `mkdtemp(<tmp>/deepen-modules-XXXXXX)`), so the path is unpredictable and never clobbers a shared-temp file. A timestamp alone is not an acceptable name.
3. Write `report.html` inside it. Never write the report inside the repository.
4. Print the absolute path, then open it with the OS opener:

| Opener | OS |
|---|---|
| `open` | macOS |
| `xdg-open` | Linux |
| `start` | Windows |

A missing opener, or a headless/CI run, only prints the absolute path. Do not use the dashboard `canvas` tool: it cannot show a file outside the session cwd.

## Content contract

The report contains file and module names and diagrams only — no source code, snippets or secrets.

- **Header** — area surveyed, why it was chosen (named by the user or derived from hot spots), date.
- **Top recommendation** — one candidate to start with and the reason, at the top. When no candidate qualified, replace it with an empty-result notice stating that none did, and write no cards.
- **One card per candidate**:
  - **files** — the files and modules involved (names only)
  - **problem** — why the current shape is shallow, with the deletion-test verdict (moves complexity)
  - **solution** — the deepened shape in plain language; no interfaces proposed yet
  - **benefits** — leverage and locality gained, and how testing improves
  - **before/after** — a Mermaid diagram pair
  - a badge: `Strong`, `Worth exploring` or `Speculative`
  - a warning callout, only when the candidate contradicts a recorded decision, naming that decision and why reopening it is worth it
- **Footer** — "no interfaces proposed yet": interfaces are designed after the user picks a candidate.

## Safety

HTML-escape every repo-derived string (file names, module names, commit subjects, glossary terms) before interpolating it into the page. A file named `<img src=x onerror=alert(1)>.ts` must appear as text, never run.

## Scaffold

Tailwind and Mermaid load from CDN at pinned exact versions; never `@latest`, `@next` or an unversioned URL. Offline, the page degrades to unstyled HTML with the raw Mermaid source visible (raw Mermaid text inside `<pre class="mermaid">`).

```html
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Deepening candidates</title>
  <script src="https://cdn.jsdelivr.net/npm/@tailwindcss/browser@4.3.5/dist/index.global.js"></script>
  <script src="https://cdn.jsdelivr.net/npm/mermaid@12.4.1/dist/mermaid.min.js"></script>
</head>
<body class="mx-auto max-w-4xl p-6 font-sans text-slate-900">
  <h1 class="text-2xl font-semibold">Deepening candidates</h1>
  <p class="mt-1 text-sm text-slate-600">Area: &lt;escaped area&gt;</p>

  <section class="mt-4 rounded border-l-4 border-emerald-600 bg-emerald-50 p-3">
    <strong>Top recommendation:</strong> &lt;escaped candidate name&gt; — &lt;escaped reason&gt;
  </section>

  <article class="mt-6 rounded border p-4">
    <header class="flex items-center justify-between">
      <h2 class="text-lg font-medium">&lt;escaped candidate name&gt;</h2>
      <span class="rounded bg-emerald-100 px-2 py-0.5 text-xs">Strong</span>
    </header>
    <p class="mt-2 text-sm"><b>Files:</b> &lt;escaped file names&gt;</p>
    <p class="mt-2 text-sm"><b>Problem:</b> …</p>
    <p class="mt-2 text-sm"><b>Solution:</b> …</p>
    <p class="mt-2 text-sm"><b>Benefits:</b> …</p>
    <div class="mt-3 grid grid-cols-2 gap-4">
      <pre class="mermaid">flowchart LR
  A["before"]</pre>
      <pre class="mermaid">flowchart LR
  B["after"]</pre>
    </div>
  </article>

  <footer class="mt-8 text-xs text-slate-500">No interfaces proposed yet.</footer>
  <script>mermaid.initialize({ startOnLoad: true });</script>
</body>
</html>
```
