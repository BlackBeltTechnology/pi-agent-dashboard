/**
 * Service-account key-file inspection for the settings pane: reads ONLY
 * `project_id` and `client_email` from a user-named file on the dashboard host.
 *
 * The path must pass the browse confinement for the request (non-local →
 * shared roots, sensitive subtrees refused; symlinks resolved) BEFORE anything
 * is opened. Regular file, ≤ 64 KiB, JSON, `type: "service_account"`.
 * `private_key` and every other field never leave this function.
 * See change: add-provider-env-config (D7).
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { KeyFileInfo } from "@blackbelt-technology/pi-dashboard-shared/rest-api.js";
import { type BrowseRoots, isWithinBrowseRoots } from "../lib/browse-roots.js";

const KEY_FILE_MAX_BYTES = 64 * 1024;

type KeyFileError = Extract<KeyFileInfo, { ok: false }>["error"];
const fail = (error: KeyFileError): KeyFileInfo => ({ ok: false, error });

function expandHome(p: string): string {
  if (p === "~") return os.homedir();
  if (p.startsWith("~/")) return path.join(os.homedir(), p.slice(2));
  return p;
}

/** `roots === null` = locally trusted request (unconfined). */
export async function inspectKeyFile(rawPath: string, roots: BrowseRoots | null): Promise<KeyFileInfo> {
  const requested = path.resolve(os.homedir(), expandHome(rawPath.trim()));
  if (roots && !(await isWithinBrowseRoots(requested, roots))) return fail("provider_auth.key_file_outside_roots");
  let real: string;
  try {
    real = await fs.promises.realpath(requested);
  } catch (err) {
    return (err as NodeJS.ErrnoException)?.code === "ENOENT" ? fail("provider_auth.key_file_not_found") : fail("provider_auth.key_file_unreadable");
  }
  // Re-check the resolved target: a symlink inside a root may point outside it.
  if (roots && !(await isWithinBrowseRoots(real, roots))) return fail("provider_auth.key_file_outside_roots");
  let text: string;
  // Open the resolved path without following a (swapped-in) symlink, then
  // fstat + a bounded read on the SAME descriptor: no check-then-read gap.
  let handle: fs.promises.FileHandle | undefined;
  try {
    handle = await fs.promises.open(real, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0));
    const st = await handle.stat();
    if (!st.isFile()) return fail("provider_auth.key_file_unreadable");
    if (st.size > KEY_FILE_MAX_BYTES) return fail("provider_auth.key_file_too_large");
    const buf = Buffer.alloc(KEY_FILE_MAX_BYTES + 1);
    const { bytesRead } = await handle.read(buf, 0, buf.length, 0);
    if (bytesRead > KEY_FILE_MAX_BYTES) return fail("provider_auth.key_file_too_large");
    text = buf.subarray(0, bytesRead).toString("utf-8");
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code === "ENOENT") return fail("provider_auth.key_file_not_found");
    if (code === "EISDIR") return fail("provider_auth.key_file_unreadable");
    return fail("provider_auth.key_file_unreadable");
  } finally {
    await handle?.close().catch(() => {});
  }
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return fail("provider_auth.key_file_not_service_account");
  }
  const j = json as Record<string, unknown> | null;
  if (!j || typeof j !== "object" || j.type !== "service_account") return fail("provider_auth.key_file_not_service_account");
  if (typeof j.project_id !== "string" || typeof j.client_email !== "string") return fail("provider_auth.key_file_not_service_account");
  return { ok: true, project: j.project_id, account: j.client_email };
}
