/**
 * Real-time pair: Soniox stt-rt-v6 vs Gemini Transcribe Live 1 (gemini-transcribe-live-1).
 *
 * Usage: node live.ts   (run compare.ts first — it cuts the clips and caches the batch JSON)
 * Streams the first LIVE_S seconds of each clip as 16 kHz PCM at real-time pace (100 ms chunks)
 * to both engines in parallel. Gemini Live has no word timestamps, so word latency is measured by
 * aligning live words to the Soniox batch transcript (which has timestamps).
 * Output: report-live.md; raw session logs cached in out/<clip>.{soniox-rt,gemini-live}.json.
 */
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import {
  CLIPS, FFMPEG, GEMINI_KEY, HERE, OUT, SONIOX_KEY,
  align, geminiWords, normWord, pct, sonioxWords, type Word,
} from "./compare.ts";

const SMOKE = Boolean(process.env.LIVE_S); // LIVE_S=20 node live.ts → quick check, nothing cached
const LIVE_S = Number(process.env.LIVE_S ?? 540); // Gemini Live sessions cap at 10 min; keep headroom
const CHUNK_MS = 100;
const BYTES_PER_MS = 32; // 16 kHz * 16-bit mono
const DRAIN_TIMEOUT_MS = 30_000;

/** A word as it appeared on screen: first-seen (interim) and finalised wall times, relative to stream start. */
interface LiveWord { text: string; firstMs: number; finalMs: number }
interface LiveResult { words: LiveWord[]; tailMs: number; error?: string }

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function pcm(clipMp3: string): Buffer {
  return execFileSync(FFMPEG, [
    "-v", "error", "-t", String(LIVE_S), "-i", clipMp3,
    "-f", "s16le", "-ac", "1", "-ar", "16000", "-",
  ], { maxBuffer: 64 * 1024 * 1024 });
}

/** Push PCM at real-time pace; drift-free (schedules against the start clock). */
async function pace(audio: Buffer, send: (chunk: Buffer) => void, t0: number) {
  const step = CHUNK_MS * BYTES_PER_MS;
  for (let off = 0, k = 0; off < audio.length; off += step, k++) {
    const wait = t0 + k * CHUNK_MS - Date.now();
    if (wait > 0) await sleep(wait);
    send(audio.subarray(off, off + step));
  }
}

/**
 * Tracks first-seen time per word position of the displayed text (final + interim).
 * Position-based: a revised interim word keeps the time its slot first appeared.
 */
class Display {
  firstSeen: number[] = [];
  observe(displayText: string, now: number) {
    const n = displayText.split(/\s+/).filter((w) => normWord(w)).length;
    while (this.firstSeen.length < n) this.firstSeen.push(now);
  }
}

// ---------- Soniox stt-rt-v6 ----------
async function sonioxRt(audio: Buffer): Promise<LiveResult> {
  const ws = new WebSocket("wss://stt-rt.soniox.com/transcribe-websocket");
  ws.binaryType = "arraybuffer";
  const disp = new Display();
  const finals: { text: string; at: number }[] = [];
  let t0 = 0, audioEnd = 0, lastFinalAt = 0;

  const done = new Promise<void>((resolve, reject) => {
    ws.onmessage = (ev) => {
      const msg = JSON.parse(typeof ev.data === "string" ? ev.data : new TextDecoder().decode(ev.data));
      if (msg.error_code) return reject(new Error(`Soniox ${msg.error_code}: ${msg.error_message}`));
      const now = Date.now() - t0;
      for (const t of msg.tokens ?? []) if (t.is_final && t.text !== "<end>") { finals.push({ text: t.text, at: now }); lastFinalAt = now; }
      const interim = (msg.tokens ?? []).filter((t: { is_final: boolean }) => !t.is_final).map((t: { text: string }) => t.text).join("");
      disp.observe(finals.map((f) => f.text).join("") + interim, now);
      if (msg.finished) resolve();
    };
    ws.onerror = () => reject(new Error("Soniox WebSocket error"));
    ws.onclose = () => resolve();
  });

  await new Promise((r) => (ws.onopen = r));
  ws.send(JSON.stringify({
    api_key: SONIOX_KEY, // deprecated field, accepted until 2027-01-15
    model: "stt-rt-v6",
    audio_format: "pcm_s16le", sample_rate: 16000, num_channels: 1,
    enable_language_identification: true,
    enable_speaker_diarization: true,
    enable_endpoint_detection: true,
  }));
  t0 = Date.now();
  await pace(audio, (c) => ws.send(c), t0);
  audioEnd = Date.now() - t0;
  ws.send(""); // empty text frame ends the stream
  await Promise.race([done, sleep(DRAIN_TIMEOUT_MS)]);
  ws.close();

  // Rebuild words from final sub-word tokens; finalMs = time the word's last token was finalised.
  const words: LiveWord[] = [];
  for (const f of finals)
    for (const [i, piece] of f.text.split(/(\s+)/).entries()) {
      if (!piece || /^\s+$/.test(piece)) continue;
      const startsNew = !words.length || i > 0 || /^\s/.test(f.text);
      if (startsNew) words.push({ text: piece, firstMs: 0, finalMs: f.at });
      else { words.at(-1)!.text += piece; words.at(-1)!.finalMs = f.at; }
    }
  return finishWords(words, disp, Math.max(0, lastFinalAt - audioEnd));
}

// ---------- Gemini Transcribe Live 1 ----------
async function geminiLive(audio: Buffer): Promise<LiveResult> {
  const url =
    "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=" +
    GEMINI_KEY;
  const ws = new WebSocket(url);
  ws.binaryType = "arraybuffer";
  const disp = new Display();
  const finals: { text: string; at: number }[] = [];
  let interim = "", t0 = 0, audioEnd = 0, lastFinalAt = 0, ended = false;
  let setupOk: () => void;
  const setup = new Promise<void>((r) => (setupOk = r));
  let closeInfo = "";

  const done = new Promise<void>((resolve, reject) => {
    ws.onmessage = (ev) => {
      const msg = JSON.parse(typeof ev.data === "string" ? ev.data : new TextDecoder().decode(ev.data));
      if (msg.setupComplete) return setupOk();
      const now = Date.now() - t0;
      const sc = msg.serverContent;
      if (sc?.interimInputTranscription) interim = sc.interimInputTranscription.text ?? "";
      if (sc?.inputTranscription) {
        const text = sc.inputTranscription.text ?? "";
        if (text) { finals.push({ text, at: now }); lastFinalAt = now; }
        interim = "";
      }
      disp.observe(finals.map((f) => f.text).join(" ") + " " + interim, now);
      if (ended && (sc?.turnComplete || sc?.generationComplete) && !interim) resolve();
    };
    ws.onerror = () => reject(new Error(`Gemini Live WebSocket error ${closeInfo}`));
    ws.onclose = (ev) => { closeInfo = `${ev.code} ${ev.reason}`; resolve(); };
  });

  await new Promise((r) => (ws.onopen = r));
  ws.send(JSON.stringify({
    setup: {
      model: "models/gemini-transcribe-live-1",
      generationConfig: { responseModalities: ["TEXT"] },
      inputAudioTranscription: { languageCodes: [] },
    },
  }));
  await Promise.race([setup, done]);
  if (ws.readyState !== WebSocket.OPEN) throw new Error(`Gemini Live setup failed: ${closeInfo}`);
  t0 = Date.now();
  await pace(audio, (c) => ws.send(JSON.stringify({
    realtimeInput: { audio: { data: c.toString("base64"), mimeType: "audio/pcm;rate=16000" } },
  })), t0);
  audioEnd = Date.now() - t0;
  ended = true;
  ws.send(JSON.stringify({ realtimeInput: { audioStreamEnd: true } }));
  await Promise.race([done, sleep(DRAIN_TIMEOUT_MS)]);
  ws.close();
  if (interim) finals.push({ text: interim, at: Date.now() - t0 }); // never finalised — keep, flagged by tail

  const words: LiveWord[] = [];
  for (const f of finals)
    for (const piece of f.text.split(/\s+/).filter((w) => normWord(w)))
      words.push({ text: piece, firstMs: 0, finalMs: f.at });
  const res = finishWords(words, disp, Math.max(0, lastFinalAt - audioEnd));
  if (closeInfo && !closeInfo.startsWith("1000") && !closeInfo.startsWith("1005")) res.error = `closed ${closeInfo}`;
  return res;
}

function finishWords(words: LiveWord[], disp: Display, tailMs: number): LiveResult {
  const kept = words.filter((w) => normWord(w.text));
  kept.forEach((w, i) => (w.firstMs = Math.min(disp.firstSeen[i] ?? w.finalMs, w.finalMs)));
  return { words: kept, tailMs };
}

// ---------- analysis ----------
const toWords = (lw: LiveWord[]): Word[] =>
  lw.map((w) => ({ text: w.text, norm: normWord(w.text), speaker: "?", lang: "?", startMs: 0, endMs: 0 }));

const agreement = (ref: Word[], hyp: Word[]) => {
  const ops = align(ref, hyp);
  return 1 - ops.filter((o) => o.op !== "eq").length / Math.max(ref.length, 1);
};

/** Word latency: live first-seen / final time minus spoken end time of the matched batch word. */
function latency(live: LiveResult, ref: Word[]) {
  const hyp = toWords(live.words);
  const ops = align(ref, hyp);
  const first: number[] = [], fin: number[] = [];
  let j = 0;
  for (const o of ops) {
    if (o.op === "ins" || o.op === "eq" || o.op === "sub") j++;
    if (o.op !== "eq") continue;
    const lw = live.words[j - 1];
    first.push(lw.firstMs - o.s!.endMs);
    fin.push(lw.finalMs - o.s!.endMs);
  }
  const q = (a: number[], p: number) => {
    const s = [...a].sort((x, y) => x - y);
    return s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))] : NaN;
  };
  return { firstP50: q(first, 0.5), firstP90: q(first, 0.9), finP50: q(fin, 0.5), finP90: q(fin, 0.9) };
}

const sec = (ms: number) => `${(ms / 1000).toFixed(2)} s`;

async function cachedLive(file: string, fn: () => Promise<LiveResult>): Promise<LiveResult> {
  if (!SMOKE && fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, "utf8"));
  const r = await fn().catch((e: Error) => ({ words: [], tailMs: NaN, error: e.message }));
  if (!r.error && !SMOKE) fs.writeFileSync(file, JSON.stringify(r, null, 1));
  return r;
}

async function main() {
  console.log(`Streaming ${CLIPS.length} clips × 2 engines in real time (~${Math.ceil(LIVE_S / 60)} min)…`);
  const results = await Promise.all(
    CLIPS.map(async (c) => {
      const clip = path.join(OUT, `${c.id}.mp3`);
      if (!fs.existsSync(clip)) throw new Error(`${clip} missing — run compare.ts first`);
      const audio = pcm(clip);
      const [s, g] = await Promise.all([
        cachedLive(path.join(OUT, `${c.id}.soniox-rt.json`), () => sonioxRt(audio)),
        cachedLive(path.join(OUT, `${c.id}.gemini-live.json`), () => geminiLive(audio)),
      ]);
      return { c, s, g };
    }),
  );

  const rows: string[] = [], lat: string[] = [], notes: string[] = [];
  for (const { c, s, g } of results) {
    const within = (w: Word) => w.endMs <= LIVE_S * 1000;
    const sBatch = sonioxWords(JSON.parse(fs.readFileSync(path.join(OUT, `${c.id}.soniox.json`), "utf8"))).filter(within);
    const gBatch = geminiWords(JSON.parse(fs.readFileSync(path.join(OUT, `${c.id}.gemini.json`), "utf8"))).filter(within);
    const S = toWords(s.words), G = toWords(g.words);
    for (const [name, r] of [["Soniox rt", s], ["Gemini Live", g]] as const)
      if (r.error) notes.push(`- ${c.id} ${name}: **${r.error}**`);
    rows.push(
      `| ${c.id} | ${S.length} / ${G.length} | ${pct(agreement(sBatch, S))} / ${pct(agreement(sBatch, G))} | ` +
        `${pct(agreement(gBatch, S))} / ${pct(agreement(gBatch, G))} | ${pct(agreement(S, G))} |`,
    );
    const ls = latency(s, sBatch), lg = latency(g, sBatch);
    lat.push(
      `| ${c.id} | ${sec(ls.firstP50)} / ${sec(lg.firstP50)} | ${sec(ls.firstP90)} / ${sec(lg.firstP90)} | ` +
        `${sec(ls.finP50)} / ${sec(lg.finP50)} | ${sec(ls.finP90)} / ${sec(lg.finP90)} | ${sec(s.tailMs)} / ${sec(g.tailMs)} |`,
    );
  }

  const report = [
    `# Real-time: Soniox stt-rt-v6 vs Gemini Transcribe Live 1 — Hungarian`,
    ``,
    `Generated ${new Date().toISOString().slice(0, 16)} by \`live.ts\`. First ${LIVE_S / 60} min of each clip streamed as 16 kHz PCM at real-time pace (${CHUNK_MS} ms chunks), both engines in parallel, auto language detection, no custom vocabulary.`,
    `No ground truth: accuracy is shown as agreement with the two **batch** transcripts (\`report.md\`), which are the best available proxy.`,
    ``,
    `## Text agreement (1−WER, live S / live G)`,
    ``,
    `| Clip | Words S / G | vs Soniox batch | vs Gemini batch | Live S ↔ live G |`,
    `|---|---|---|---|---|`,
    ...rows,
    ``,
    `## Latency (live S / live G)`,
    ``,
    `Word latency = wall time the word showed up minus when it was spoken (matched against Soniox batch timestamps). "First seen" = interim; "final" = locked.`,
    ``,
    `| Clip | First seen p50 | First seen p90 | Final p50 | Final p90 | Tail after audio end |`,
    `|---|---|---|---|---|---|`,
    ...lat,
    ``,
    `## Reading notes`,
    ``,
    `- Each live engine agrees best with its own vendor's batch model (shared biases). The neutral accuracy proxy is the **cross** column: live Soniox vs Gemini batch, live Gemini vs Soniox batch.`,
    `- Gemini Live (default automatic VAD) finalises only at detected end-of-speech: ~23–38 final segments per 9 min vs ~200 for Soniox. In continuous multi-speaker talk the VAD rarely closes a turn, so finals lag by tens of seconds; text never finalised was taken from the last interim.`,
    `- Gemini's interim text is a sliding, frequently reset window, so position-based "first seen" over-states its p90 (words shown, dropped, then re-shown count at the later time). Treat Gemini first-seen p90 as an upper bound; final latencies are exact for both.`,
    `- Debug (25 s, clip C): with automatic VAD, 51 interim updates and **zero** finals even after \`audioStreamEnd\`. Manual \`activityStart\`/\`activityEnd\` produced a final 2.4 s after the boundary but dropped the first ~4 s of speech.`,
    `- Soniox stt-rt-v6 also returns speaker labels and per-token timestamps live; Gemini Live returns neither (by design).`,
    ...(notes.length ? [``, `## Errors`, ...notes] : []),
  ].join("\n");
  if (!SMOKE) fs.writeFileSync(path.join(HERE, "report-live.md"), report);
  console.log(report);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
