/**
 * Soniox (stt-async-v6) vs Gemini Transcribe 1 — reference-free agreement test.
 *
 * Usage: node compare.ts            (Node >= 23 strips TS types natively)
 * Steps per clip: cut 10-min mp3 → Soniox → Gemini (raw JSON cached in out/) → analyse.
 * Output: report.md + out/disputes/*.mp3 (listen-and-judge snippets).
 */
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { execFileSync } from "node:child_process";

export const HERE = path.dirname(new URL(import.meta.url).pathname);
export const OUT = path.join(HERE, "out");
export const FFMPEG = "/opt/homebrew/bin/ffmpeg";
const MOVIES = path.join(os.homedir(), "Movies");
const CLIP_START_S = 900; // 15:00 into the meeting — past the small-talk
const CLIP_LEN_S = 600; // 10 min (Gemini diarization cap is 15 min)
const DISPUTES_PER_CLIP = 7;

export const CLIPS = [
  { id: "A-4spk-presales", src: "<recording basename in ~/Movies>" },
  { id: "B-2spk-tech", src: "<recording basename>" },
  { id: "C-5spk-mixed", src: "<recording basename>" },
];

/** Proper nouns / jargon we expect in these meetings (checked by count, not truth). */
const TERMS = [
  // Proper nouns / jargon expected in your meetings — fill in locally (people, clients, products).
  "Mendix", "Power Platform", "Azure", "Microsoft", "SAP", "Excel", "API", "Jira", "Confluence",
  "presales", "ajánlat", "alvállalkozó", "projekt",
];

// ---------- keys ----------
function readEnvKey(file: string, key: string): string {
  const line = fs.readFileSync(file, "utf8").split("\n").find((l) => l.startsWith(key + "="));
  if (!line) throw new Error(`${key} missing in ${file}`);
  return line.slice(key.length + 1).trim().replace(/^["']|["']$/g, "");
}
export const SONIOX_KEY = readEnvKey(
  path.join(os.homedir(), "Project/pi-agent-dashboard/packages/video-transcription/.env"),
  "SONIOX_API_KEY",
);
export const GEMINI_KEY = readEnvKey(path.join(os.homedir(), ".config/gemini/group-api-key.env"), "GEMINI_API_KEY");

// ---------- common word model ----------
export interface Word {
  text: string; // as spoken (display)
  norm: string; // normalised for comparison
  speaker: string;
  lang: string;
  startMs: number;
  endMs: number;
}

export const normWord = (w: string) =>
  w.normalize("NFC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ---------- clip ----------
function cutClip(src: string, dest: string) {
  if (fs.existsSync(dest)) return;
  execFileSync(FFMPEG, [
    "-v", "error", "-ss", String(CLIP_START_S), "-t", String(CLIP_LEN_S),
    "-i", path.join(MOVIES, `${src}.mp3`), "-ac", "1", "-ar", "16000", "-b:a", "64k", dest,
  ]);
}

// ---------- Soniox (same request as pi-transcribe production) ----------
async function soniox(audio: string): Promise<unknown> {
  const base = "https://api.soniox.com/v1";
  const auth = { Authorization: `Bearer ${SONIOX_KEY}` };
  const form = new FormData();
  form.append("file", new Blob([fs.readFileSync(audio)], { type: "audio/mpeg" }), path.basename(audio));
  const up = await fetch(`${base}/files`, { method: "POST", headers: auth, body: form });
  if (!up.ok) throw new Error(`Soniox upload ${up.status}: ${await up.text()}`);
  const fileId = ((await up.json()) as { id: string }).id;
  try {
    const cr = await fetch(`${base}/transcriptions`, {
      method: "POST",
      headers: { ...auth, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "stt-async-v6",
        enable_speaker_diarization: true,
        enable_language_identification: true,
        file_id: fileId,
      }),
    });
    if (!cr.ok) throw new Error(`Soniox create ${cr.status}: ${await cr.text()}`);
    const tid = ((await cr.json()) as { id: string }).id;
    for (;;) {
      const st = (await (await fetch(`${base}/transcriptions/${tid}`, { headers: auth })).json()) as {
        status: string; error_message?: string;
      };
      if (st.status === "completed") break;
      if (st.status === "error" || st.status === "failed") throw new Error(`Soniox: ${st.error_message}`);
      await sleep(2000);
    }
    const tr = await fetch(`${base}/transcriptions/${tid}/transcript`, { headers: auth });
    return await tr.json();
  } finally {
    await fetch(`${base}/files/${fileId}`, { method: "DELETE", headers: auth }).catch(() => {});
  }
}

interface SonioxToken { text: string; speaker?: string; language?: string; start_ms?: number; end_ms?: number }

/** Soniox emits sub-word tokens; a leading space starts a new word. */
export function sonioxWords(raw: unknown): Word[] {
  const tokens = ((raw as { tokens?: SonioxToken[] }).tokens ?? []).filter((t) => t.text !== "<end>");
  const words: Word[] = [];
  let cur: Word | null = null;
  for (const t of tokens) {
    const startsNew = !cur || /^\s/.test(t.text) || (t.speaker ?? "") !== cur.speaker;
    for (const [i, piece] of t.text.split(/\s+/).entries()) {
      if (!piece) continue;
      if (startsNew || i > 0 || !cur) {
        cur = {
          text: piece, norm: "", speaker: t.speaker ?? "1", lang: t.language ?? "?",
          startMs: t.start_ms ?? 0, endMs: t.end_ms ?? 0,
        };
        words.push(cur);
      } else {
        cur.text += piece;
        cur.endMs = t.end_ms ?? cur.endMs;
      }
    }
  }
  return finish(words);
}

// ---------- Gemini Transcribe 1 (Interactions API) ----------
async function geminiUpload(audio: string): Promise<string> {
  const bytes = fs.readFileSync(audio);
  const start = await fetch("https://generativelanguage.googleapis.com/upload/v1beta/files", {
    method: "POST",
    headers: {
      "x-goog-api-key": GEMINI_KEY,
      "X-Goog-Upload-Protocol": "resumable",
      "X-Goog-Upload-Command": "start",
      "X-Goog-Upload-Header-Content-Length": String(bytes.length),
      "X-Goog-Upload-Header-Content-Type": "audio/mpeg",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ file: { display_name: path.basename(audio) } }),
  });
  const url = start.headers.get("x-goog-upload-url");
  if (!start.ok || !url) throw new Error(`Gemini upload start ${start.status}: ${await start.text()}`);
  const fin = await fetch(url, {
    method: "POST",
    headers: { "X-Goog-Upload-Command": "upload, finalize", "X-Goog-Upload-Offset": "0" },
    body: bytes,
  });
  if (!fin.ok) throw new Error(`Gemini upload ${fin.status}: ${await fin.text()}`);
  const file = ((await fin.json()) as { file: { uri: string; name: string; state?: string } }).file;
  // Audio files may need a moment to become ACTIVE.
  for (let i = 0; i < 60 && file.state && file.state !== "ACTIVE"; i++) {
    await sleep(2000);
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/${file.name}`, {
      headers: { "x-goog-api-key": GEMINI_KEY },
    });
    file.state = ((await r.json()) as { state: string }).state;
  }
  return file.uri;
}

async function gemini(audio: string): Promise<unknown> {
  const uri = await geminiUpload(audio);
  const base = "https://generativelanguage.googleapis.com/v1beta";
  const headers = { "x-goog-api-key": GEMINI_KEY, "Content-Type": "application/json" };
  const res = await fetch(`${base}/interactions`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      model: "gemini-transcribe-1",
      input: [{ type: "audio", uri, mime_type: "audio/mpeg" }],
      generation_config: {
        transcription_config: {
          mode: { type: "verbatim", diarization_mode: "speaker", timestamp_granularities: ["word"] },
        },
      },
    }),
  });
  if (!res.ok) throw new Error(`Gemini ${res.status}: ${await res.text()}`);
  let body = (await res.json()) as { id: string; status: string };
  while (body.status !== "completed") {
    if (body.status === "failed" || body.status === "cancelled") throw new Error(`Gemini: ${JSON.stringify(body)}`);
    await sleep(3000);
    body = (await (await fetch(`${base}/${body.id}`, { headers })).json()) as typeof body;
  }
  return body;
}

interface GemAnn { type: string; text: string; speaker?: string; language_code?: string; start_offset?: string; end_offset?: string }
const secs = (s?: string) => (s ? Math.round(parseFloat(s) * 1000) : 0);

export function geminiWords(raw: unknown): Word[] {
  const steps = (raw as { steps?: { content?: { type: string; text?: string; annotations?: GemAnn[] }[] }[] }).steps ?? [];
  const words: Word[] = [];
  for (const s of steps)
    for (const c of s.content ?? []) {
      if (c.type !== "text") continue;
      const anns = (c.annotations ?? []).filter((a) => a.type === "word_info");
      if (anns.length)
        for (const a of anns)
          for (const piece of a.text.split(/\s+/).filter(Boolean))
            words.push({
              text: piece, norm: "", speaker: (a.speaker ?? "spk:0").replace("spk:", ""),
              lang: a.language_code ?? "?", startMs: secs(a.start_offset), endMs: secs(a.end_offset),
            });
      else
        for (const piece of (c.text ?? "").split(/\s+/).filter(Boolean))
          words.push({ text: piece, norm: "", speaker: "?", lang: "?", startMs: 0, endMs: 0 });
    }
  return finish(words);
}

function finish(words: Word[]): Word[] {
  for (const w of words) w.norm = normWord(w.text);
  return words.filter((w) => w.norm);
}

// ---------- alignment ----------
export type Op = { op: "eq" | "sub" | "del" | "ins"; s?: Word; g?: Word };

/** Levenshtein alignment over normalised words (S = Soniox, G = Gemini). */
export function align(S: Word[], G: Word[]): Op[] {
  const n = S.length, m = G.length;
  const d = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = 0; i <= n; i++) d[i][0] = i;
  for (let j = 0; j <= m; j++) d[0][j] = j;
  for (let i = 1; i <= n; i++)
    for (let j = 1; j <= m; j++)
      d[i][j] = Math.min(
        d[i - 1][j - 1] + (S[i - 1].norm === G[j - 1].norm ? 0 : 1),
        d[i - 1][j] + 1,
        d[i][j - 1] + 1,
      );
  const ops: Op[] = [];
  let i = n, j = m;
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && d[i][j] === d[i - 1][j - 1] + (S[i - 1].norm === G[j - 1].norm ? 0 : 1)) {
      ops.push({ op: S[i - 1].norm === G[j - 1].norm ? "eq" : "sub", s: S[i - 1], g: G[j - 1] });
      i--; j--;
    } else if (i > 0 && d[i][j] === d[i - 1][j] + 1) {
      ops.push({ op: "del", s: S[i - 1] }); i--;
    } else {
      ops.push({ op: "ins", g: G[j - 1] }); j--;
    }
  }
  return ops.reverse();
}

function charDistance(a: string, b: string): number {
  const prev = new Uint32Array(b.length + 1).map((_, k) => k);
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0];
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = prev[j];
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = tmp;
    }
  }
  return prev[b.length];
}

/** One-to-one greedy speaker mapping over matched words; returns agreement share. */
function speakerAgreement(ops: Op[]) {
  const eq = ops.filter((o) => o.op === "eq");
  const pairs = new Map<string, number>();
  for (const o of eq) {
    const k = `${o.s!.speaker}|${o.g!.speaker}`;
    pairs.set(k, (pairs.get(k) ?? 0) + 1);
  }
  const sorted = [...pairs.entries()].sort((a, b) => b[1] - a[1]);
  const usedS = new Set<string>(), usedG = new Set<string>();
  let agree = 0;
  const mapping: string[] = [];
  for (const [k, c] of sorted) {
    const [s, g] = k.split("|");
    if (usedS.has(s) || usedG.has(g)) continue;
    usedS.add(s); usedG.add(g); agree += c;
    mapping.push(`S${s}↔G${g}`);
  }
  return { share: eq.length ? agree / eq.length : 0, mapping };
}

// ---------- speaker check against <src>.named.srt (voiceprint-named reference) ----------
interface NamedCue { start: number; end: number; name: string }

function parseNamedSrt(file: string): NamedCue[] {
  if (!fs.existsSync(file)) return [];
  const ts = (s: string) => {
    const [h, m, rest] = s.split(":");
    return Number(h) * 3600 + Number(m) * 60 + Number(rest.replace(",", "."));
  };
  const cues: NamedCue[] = [];
  for (const block of fs.readFileSync(file, "utf8").split(/\r?\n\r?\n/)) {
    const lines = block.trim().split(/\r?\n/);
    const t = lines.find((l) => l.includes("-->"));
    const name = lines.join(" ").match(/\[([^\]]+)\]/)?.[1];
    if (!t || !name) continue;
    const [a, b] = t.split("-->").map((x) => ts(x.trim()));
    cues.push({ start: a, end: b, name });
  }
  return cues;
}

/** Name of the reference cue covering a word's midpoint (±0.5 s tolerance). */
function refName(cues: NamedCue[], w: Word): string | null {
  const t = (w.startMs + w.endMs) / 2000 + CLIP_START_S;
  let best: NamedCue | null = null, bestGap = 0.5;
  for (const c of cues) {
    const gap = t < c.start ? c.start - t : t > c.end ? t - c.end : 0;
    if (gap <= bestGap) { best = c; bestGap = gap; if (gap === 0) break; }
  }
  return best?.name ?? null;
}

/**
 * Speaker accuracy vs reference: each engine cluster → its majority reference name;
 * accuracy = share of reference-covered words whose cluster's name matches.
 */
function speakerVsRef(words: Word[], cues: NamedCue[]) {
  const byCluster = new Map<string, Map<string, number>>();
  const labelled: { w: Word; name: string }[] = [];
  for (const w of words) {
    const name = refName(cues, w);
    if (!name || w.startMs === 0) continue;
    labelled.push({ w, name });
    const m = byCluster.get(w.speaker) ?? new Map<string, number>();
    m.set(name, (m.get(name) ?? 0) + 1);
    byCluster.set(w.speaker, m);
  }
  const clusterName = new Map<string, string>();
  const desc: string[] = [];
  for (const [cl, m] of byCluster) {
    const sorted = [...m.entries()].sort((a, b) => b[1] - a[1]);
    clusterName.set(cl, sorted[0][0]);
    const tot = sorted.reduce((s, [, n]) => s + n, 0);
    desc.push(`${cl}→${sorted[0][0]} (${pct(sorted[0][1] / tot)})`);
  }
  const ok = labelled.filter((x) => clusterName.get(x.w.speaker) === x.name).length;
  const refNames = new Set(labelled.map((x) => x.name));
  const found = new Set(clusterName.values());
  return {
    acc: labelled.length ? ok / labelled.length : NaN,
    covered: labelled.length,
    missed: [...refNames].filter((n) => !found.has(n)),
    desc,
  };
}

function speakerTurns(words: Word[]) {
  let turns = 0;
  for (let k = 1; k < words.length; k++) if (words[k].speaker !== words[k - 1].speaker) turns++;
  return turns;
}

const timeOf = (o: Op) => (o.s ?? o.g)!.startMs;
const fmt = (ms: number) => {
  const t = Math.round(ms / 1000) + CLIP_START_S;
  return `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`;
};
export const pct = (x: number) => `${(x * 100).toFixed(1)}%`;

/** Sliding window over the alignment; pick the most-disagreeing, non-overlapping spans. */
function disputes(ops: Op[], k: number, win = 14) {
  const err = ops.map((o) => (o.op === "eq" ? 0 : 1));
  const spans: { from: number; to: number; score: number }[] = [];
  for (let a = 0; a + win <= ops.length; a++) {
    let sc = 0;
    for (let b = a; b < a + win; b++) sc += err[b];
    spans.push({ from: a, to: a + win, score: sc });
  }
  spans.sort((x, y) => y.score - x.score);
  const picked: typeof spans = [];
  for (const sp of spans) {
    if (picked.length >= k || sp.score < 4) break;
    if (picked.some((p) => sp.from < p.to + win && p.from < sp.to + win)) continue;
    picked.push(sp);
  }
  return picked.sort((x, y) => x.from - y.from);
}

// ---------- main ----------
async function cached(file: string, fn: () => Promise<unknown>): Promise<{ raw: unknown; ms: number | null }> {
  if (fs.existsSync(file)) return { raw: JSON.parse(fs.readFileSync(file, "utf8")), ms: null };
  const t0 = Date.now();
  const raw = await fn();
  const ms = Date.now() - t0;
  fs.writeFileSync(file, JSON.stringify(raw, null, 1));
  fs.writeFileSync(file + ".ms", String(ms));
  return { raw, ms };
}
const readMs = (file: string) => (fs.existsSync(file + ".ms") ? Number(fs.readFileSync(file + ".ms", "utf8")) : NaN);

async function main() {
  fs.mkdirSync(path.join(OUT, "disputes"), { recursive: true });
  const lines: string[] = [];
  const summary: string[] = [];
  let disputeNo = 0;

  // Run both APIs for all clips in parallel; each clip/engine is cached independently.
  const results = await Promise.all(
    CLIPS.map(async (c) => {
      const audio = path.join(OUT, `${c.id}.mp3`);
      cutClip(c.src, audio);
      const [s, g] = await Promise.all([
        cached(path.join(OUT, `${c.id}.soniox.json`), () => soniox(audio)),
        cached(path.join(OUT, `${c.id}.gemini.json`), () => gemini(audio)),
      ]);
      return { c, audio, s, g };
    }),
  );

  for (const { c, audio, s, g } of results) {
    const S = sonioxWords(s.raw);
    const G = geminiWords(g.raw);
    const ops = align(S, G);
    const cnt = (k: Op["op"]) => ops.filter((o) => o.op === k).length;
    const wer = (cnt("sub") + cnt("del") + cnt("ins")) / Math.max(S.length, 1);
    const sText = S.map((w) => w.norm).join(" "), gText = G.map((w) => w.norm).join(" ");
    const cer = charDistance(sText, gText) / Math.max(sText.length, 1);
    const spk = speakerAgreement(ops);
    const nonHu = (W: Word[]) => W.filter((w) => w.lang !== "hu" && w.lang !== "?").length / Math.max(W.length, 1);
    const langs = (W: Word[]) => {
      const m = new Map<string, number>();
      for (const w of W) m.set(w.lang, (m.get(w.lang) ?? 0) + 1);
      return [...m.entries()].sort((a, b) => b[1] - a[1]).map(([l, n]) => `${l}:${n}`).join(" ");
    };
    const timeDrift = ops
      .filter((o) => o.op === "eq" && o.g!.startMs > 0)
      .map((o) => Math.abs(o.s!.startMs - o.g!.startMs));
    timeDrift.sort((a, b) => a - b);
    const median = timeDrift.length ? timeDrift[Math.floor(timeDrift.length / 2)] : NaN;
    const ref = parseNamedSrt(path.join(MOVIES, `${c.src}.named.srt`));
    const sRef = speakerVsRef(S, ref), gRef = speakerVsRef(G, ref);
    const sMs = s.ms ?? readMs(path.join(OUT, `${c.id}.soniox.json`));
    const gMs = g.ms ?? readMs(path.join(OUT, `${c.id}.gemini.json`));

    summary.push(
      `| ${c.id} | ${S.length} / ${G.length} | ${pct(1 - wer)} | ${pct(1 - cer)} | ${pct(spk.share)} | ` +
        `${pct(sRef.acc)} / ${pct(gRef.acc)} | ` +
        `${new Set(S.map((w) => w.speaker)).size} / ${new Set(G.map((w) => w.speaker)).size} | ` +
        `${pct(nonHu(S))} / ${pct(nonHu(G))} | ${median} ms | ${(sMs / 1000).toFixed(0)} s / ${(gMs / 1000).toFixed(0)} s |`,
    );

    lines.push(`\n## ${c.id} — \`${c.src}\` ${fmt(0)}–${fmt(CLIP_LEN_S * 1000)}\n`);
    lines.push(`- Words: Soniox **${S.length}**, Gemini **${G.length}** (eq ${cnt("eq")}, sub ${cnt("sub")}, only-Soniox ${cnt("del")}, only-Gemini ${cnt("ins")})`);
    lines.push(`- Languages — Soniox: ${langs(S)} · Gemini: ${langs(G)}`);
    lines.push(`- Speakers — Soniox ${new Set(S.map((w) => w.speaker)).size}, ${speakerTurns(S)} turns · Gemini ${new Set(G.map((w) => w.speaker)).size}, ${speakerTurns(G)} turns · mapping ${spk.mapping.join(", ")}`);

    if (ref.length) {
      const refNames = [...new Set(ref.filter((r) => r.end > CLIP_START_S && r.start < CLIP_START_S + CLIP_LEN_S).map((r) => r.name))];
      lines.push(`- Speaker check vs \`${c.src}.named.srt\` (people in clip: ${refNames.join(", ")})`);
      lines.push(`  - Soniox **${pct(sRef.acc)}** of ${sRef.covered} words · clusters ${sRef.desc.join(", ")}${sRef.missed.length ? ` · never assigned: ${sRef.missed.join(", ")}` : ""}`);
      lines.push(`  - Gemini **${pct(gRef.acc)}** of ${gRef.covered} words · clusters ${gRef.desc.join(", ")}${gRef.missed.length ? ` · never assigned: ${gRef.missed.join(", ")}` : ""}`);
    }
    lines.push(`\n| Term | Soniox | Gemini |\n|---|---|---|`);
    const count = (txt: string, t: string) => txt.split(t.toLowerCase()).length - 1;
    const sRaw = S.map((w) => w.text).join(" ").toLowerCase(), gRaw = G.map((w) => w.text).join(" ").toLowerCase();
    for (const t of TERMS) {
      const a = count(sRaw, t), b = count(gRaw, t);
      if (a || b) lines.push(`| ${t} | ${a} | ${b} |${a !== b ? " ⚠" : ""}`);
    }

    lines.push(`\n### Disputed passages (listen and judge: S / G / both wrong)\n`);
    for (const d of disputes(ops, DISPUTES_PER_CLIP)) {
      disputeNo++;
      const seg = ops.slice(d.from, d.to);
      const t0 = timeOf(seg[0]), t1 = (seg.at(-1)!.s ?? seg.at(-1)!.g)!.endMs || t0 + 6000;
      const snip = path.join(OUT, "disputes", `${String(disputeNo).padStart(2, "0")}-${c.id}.mp3`);
      execFileSync(FFMPEG, [
        "-v", "error", "-y", "-ss", String(Math.max(0, t0 / 1000 - 1)), "-to", String(t1 / 1000 + 1),
        "-i", audio, "-c", "copy", snip,
      ]);
      const sLine = seg.filter((o) => o.s).map((o) => (o.op === "eq" ? o.s!.text : `**${o.s!.text}**`)).join(" ");
      const gLine = seg.filter((o) => o.g).map((o) => (o.op === "eq" ? o.g!.text : `**${o.g!.text}**`)).join(" ");
      lines.push(`**#${disputeNo}** @ ${fmt(t0)} · [audio](out/disputes/${path.basename(snip)}) · verdict: ☐S ☐G ☐both wrong`);
      lines.push(`- S: ${sLine}`);
      lines.push(`- G: ${gLine}\n`);
    }
  }

  const report = [
    `# Soniox stt-async-v6 vs Gemini Transcribe 1 — Hungarian agreement test`,
    ``,
    `Generated ${new Date().toISOString().slice(0, 16)} by \`compare.ts\`. 10-min clips cut at 15:00. Both engines in production-like config: auto language detection, diarization on, no custom vocabulary.`,
    `**No ground truth** — agreement ≠ accuracy. Where they agree, both are probably right; disputed passages below need an ear.`,
    `Note: Gemini's per-word \`language_code\` is noisy on short Hungarian backchannels (Igen/Oké/Ühüm → da/ig/tr…); the text itself is Hungarian, so "Non-HU words" is a tagging artefact, not misrecognition.`,
    ``,
    `Speaker accuracy = share of words whose engine speaker-cluster maps to the same person as \`<meeting>.named.srt\` (voiceprint-named, partly hand-corrected). Caveat: that reference was built on an earlier Soniox run's clusters, so it leans toward Soniox.`,
    ``,
    `| Clip | Words S / G | Word agreement (1−WER) | Char agreement (1−CER) | Speaker agreement S↔G | Speaker accuracy vs named.srt S / G | Speakers S / G | Non-HU words S / G | Median time Δ | Wall time S / G |`,
    `|---|---|---|---|---|---|---|---|---|---|`,
    ...summary,
    ...lines,
  ].join("\n");
  fs.writeFileSync(path.join(HERE, "report.md"), report);
  console.log(summary.join("\n"));
}

// Run only when executed directly (live.ts imports the helpers above).
if (process.argv[1] && path.resolve(process.argv[1]) === new URL(import.meta.url).pathname) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
