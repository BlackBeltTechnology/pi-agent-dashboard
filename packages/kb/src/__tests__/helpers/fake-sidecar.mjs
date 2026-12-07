// A real child-process fake of the omni-embed sidecar (design D3) for the client-lifecycle
// tests. Spawned by HttpEmbedder via `omni.sidecarCommand`; configuration arrives like it does for the
// real `pi-omni-embed serve`: env OMNI_EMBED_STATE_DIR / _MODEL / _ROOTS (path-delimiter list) + the
// `--idle-minutes` argument. configHash is computed here with the sidecar's algorithm (config.py).
// Test knobs: FAKE_SPAWN_LOG (append "spawn <pid>"), FAKE_STARTUP_MS (delay before publishing
// sidecar.json), FAKE_NO_PUBLISH (never publish). Embeds answer hashed bag-of-words vectors.
import { createHash } from "node:crypto";
import { appendFileSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { basename, delimiter, dirname, join } from "node:path";

const realpathLoose = (p) => {
  try { return realpathSync.native(p); } catch { const d = dirname(p); return d === p ? p : join(realpathLoose(d), basename(p)); }
};

const stateDir = process.env.OMNI_EMBED_STATE_DIR;
const model = process.env.OMNI_EMBED_MODEL ?? "fake-A";
const roots = (process.env.OMNI_EMBED_ROOTS ?? "").split(delimiter).filter(Boolean).map(realpathLoose).sort();
const caps = { audioSeconds: 600, fileBytes: 1073741824, textChars: 128000, videoSeconds: 300 };
const configHash = createHash("sha256").update(JSON.stringify({ caps, model, roots })).digest("hex").slice(0, 16);
const dim = 16;
const token = `tok-${process.pid}`;
if (process.env.FAKE_SPAWN_LOG) appendFileSync(process.env.FAKE_SPAWN_LOG, `spawn ${process.pid}\n`);

function vec(text) {
  const v = new Array(dim).fill(0);
  for (const t of text.toLowerCase().match(/[a-z0-9]+/g) ?? []) {
    let h = 0x811c9dc5;
    for (let i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
    v[h % dim] += 1;
  }
  const n = Math.sqrt(v.reduce((a, b) => a + b * b, 0)) || 1;
  return v.map((x) => x / n);
}

const server = createServer((req, res) => {
  if (req.headers.authorization !== `Bearer ${token}`) { res.statusCode = 401; res.end("{}"); return; }
  if (req.url === "/health") {
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify({ ok: true, model, dim, device: "cpu", loaded: true, validated: { text: true }, configHash, pid: process.pid }));
    return;
  }
  if (req.url === "/embed") {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      if (process.env.FAKE_SPAWN_LOG) appendFileSync(process.env.FAKE_SPAWN_LOG, `served ${process.pid}\n`);
      const items = JSON.parse(body).items;
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify({ model, dim, vectors: items.map((i) => vec(i.text ?? i.path)) }));
    });
    return;
  }
  res.statusCode = 404;
  res.end("{}");
});

server.listen(0, "127.0.0.1", () => {
  const publish = () => {
    mkdirSync(stateDir, { recursive: true });
    writeFileSync(join(stateDir, "sidecar.json"), JSON.stringify({ port: server.address().port, token, pid: process.pid, model, configHash }), { mode: 0o600 });
  };
  if (process.env.FAKE_NO_PUBLISH) return;
  setTimeout(publish, Number(process.env.FAKE_STARTUP_MS ?? 50));
});

const bye = () => {
  try {
    const cur = JSON.parse(readFileSync(join(stateDir, "sidecar.json"), "utf8"));
    if (cur.pid === process.pid) rmSync(join(stateDir, "sidecar.json"));
  } catch { /* already gone */ }
  process.exit(0);
};
process.on("SIGTERM", bye);
process.on("SIGINT", bye);
