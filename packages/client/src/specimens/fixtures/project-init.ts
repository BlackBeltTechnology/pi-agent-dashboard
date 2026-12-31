/**
 * One fixture per `project-init` question (packages/extension/.pi/skills/project-init/SKILL.md steps 2–5).
 * The text is what the agent sends through `ask_user`, so it stays English in every tutorial language
 * (the real card shows the same). `method` + `params` are exactly the interactive renderer's props.
 * See change: add-welcome-tutorial (task 5.3).
 */
export interface AskUserFixture {
  /** `ask_user` method; the renderer is looked up in the interactive-renderer registry. */
  method: "select" | "confirm";
  params: { title: string; message?: string; options?: string[] };
}

export const PROJECT_INIT_FIXTURES = {
  /** Step 2 — which profile. */
  profile: {
    method: "select",
    params: {
      title: "Which profile should this project use?",
      options: [
        "coding — TDD, simplicity-first, surgical changes; OpenSpec on, npm ci worktree-init",
        "docs — writing structure; OpenSpec off, no build step",
      ],
    },
  },
  /** Step 2b — stack auto-detected, user confirms or picks another. */
  stack: {
    method: "select",
    params: {
      title: "Detected stack: **npm** (package-lock.json). Use it?",
      message: "Fills the install / test / build placeholders in `AGENTS.md` and `.pi/settings.json`.",
      options: [
        "npm — npm ci / npm test / npm run build",
        "pnpm — pnpm install --frozen-lockfile / pnpm test / pnpm build",
        "cargo — cargo fetch / cargo test / cargo build",
        "go — go mod download / go test ./... / go build ./...",
      ],
    },
  },
  /** Step 3a — DOX doctrine (default pre-selected from the profile). */
  dox: {
    method: "confirm",
    params: {
      title: "Enable DOX documentation doctrine?",
      message:
        "Seeds a directory-level `AGENTS.md` discipline into `./AGENTS.md` and enables the kb toolset. Writes the `doctrine` key in `.pi/dashboard/knowledge_base.json`. (default: yes)",
    },
  },
  /** Step 3b — OpenSpec offer (only when `./openspec/` is absent). */
  openspec: {
    method: "confirm",
    params: {
      title: "Initialize OpenSpec for this project?",
      message:
        "Runs `openspec init --tools pi --force --scope project`, which creates the `openspec/` scaffold and installs the OpenSpec skills for pi.",
    },
  },
  /** Step 3c — preview of every write, then confirm. */
  preview: {
    method: "confirm",
    params: {
      title: "Write these files?",
      message: [
        "- `./AGENTS.md` ← `coding/AGENTS.md.tmpl`",
        "- `./.pi/settings.json` ← `coding/settings.json.tmpl`",
        "- `./.pi/prompts/*.md`",
        "- DOX pointer block in `./AGENTS.md` + `./.pi/dashboard/knowledge_base.json`",
        "- runs `openspec init --tools pi --force --scope project` (writes `./.agents/skills/openspec-*`)",
      ].join("\n"),
    },
  },
  /** Step 3c idempotency — files already exist. */
  overwrite: {
    method: "confirm",
    params: {
      title: "`AGENTS.md` and `.pi/settings.json` already exist. Overwrite them?",
      message: "Nothing is overwritten without your confirmation.",
    },
  },
  /** Step 4b — user-global side effect. */
  disciplines: {
    method: "confirm",
    params: {
      title: "Install the discipline skills globally?",
      message:
        "They power the checkpoint table this project's `AGENTS.md` references, and become available in **all** projects on this machine. Writes `~/.pi/agent/settings.json` (user-global, not project-local).",
    },
  },
  /** Step 5 — offer dox-describe after `kb dox init`. */
  "dox-describe": {
    method: "confirm",
    params: {
      title: "Fill the empty Purpose cells now with `dox-describe`?",
      message: "One subagent per `AGENTS.md`, plan-then-confirm, at most 50 rows per run.",
    },
  },
} satisfies Record<string, AskUserFixture>;
