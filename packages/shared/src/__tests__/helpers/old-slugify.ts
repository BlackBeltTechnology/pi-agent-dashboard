/**
 * Oracle: the regex chain `slugifyBranch` replaced (quadratic on a long dash run).
 * Shared by `git-worktree-helpers.test.ts` and `git-worktree-helpers.budget.test.ts`.
 * See change: migrate-budget-assertions (B-shared-08).
 */
export const oldSlugify = (branch: string): string =>
  branch
    .toLowerCase()
    .replace(/[\/\\:\s]+/g, "-")
    .replace(/[^a-z0-9._-]/g, "")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
