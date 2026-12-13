# Gemini Transcribe 1 / Live 1 vs Soniox v6 — Hungarian meeting audio — Research Dossier

Measurement spike. No OpenSpec change, no implementation in `packages/video-transcription`.
Date 2026-12-11. Sources fetched 2026-12-11.

> Status: **measured. Verdict: keep Soniox as `pi-transcribe` default (batch + real-time).**
> Question: do Google's new `gemini-transcribe-1` (batch) and `gemini-transcribe-live-1` (streaming)
> beat Soniox `stt-async-v6` / `stt-rt-v6` on our Hungarian meeting recordings?
> Facts verified by run unless tagged *unverified* or *inference*.
> Related: [cactus-whistle-hungarian.md](cactus-whistle-hungarian.md) (Hungarian ASR, local).
> Scripts: [`gemini-transcribe-vs-soniox-hungarian/`](gemini-transcribe-vs-soniox-hungarian/).

---

## 1. Sources

| Kind | Location |
|---|---|
| Model page (batch) | `aistudio.google.com/docs/models/gemini-transcribe-1` — 93 langs incl. `hu-HU`, ≤8 h audio, diarization ≤8 speakers **only on ≤15 min audio**, ~$0.19/h |
| Guide (batch) | `aistudio.google.com/docs/transcribe` — Interactions API, `transcription_config` |
| Model page (live) | `aistudio.google.com/docs/models/gemini-transcribe-live-1` — 88 langs, no diarization, no word timestamps |
| Guide (live) | `aistudio.google.com/docs/live-api/live-transcribe` — WebSocket `BidiGenerateContent`, 10 min session cap |
| Soniox models | `docs.soniox.com/stt/models` — `stt-async-v6` / `stt-rt-v6` active; v5 removed 2026-12-15 |
| Soniox WS API | `soniox.com/docs/stt/api-reference/websocket-api` — `api_key` field deprecated, refused from 2027-01-15 |
| Press | Neural Daily 2026-12-11 claims Google Cloud lists Hungarian as *experimental* (*unverified* — AI Studio page shows no such tag) |

## 2. Method

- 3 × 10-min clips cut at 15:00 from real internal meetings (Hungarian, some EN jargon):
  A = 4 speakers presales, B = 2 speakers technical, C = 5 speakers mixed.
- Both engines in production-like config: auto language detection, diarization on, **no custom vocabulary**.
- **No ground truth.** Metrics are agreement, not accuracy:
  word agreement = 1−WER between the two outputs (normalised: NFC, lower-case, punctuation stripped);
  char agreement = 1−CER.
- Speaker reference: `<meeting>.named.srt` from `pi-voiceid` (voiceprint-named, partly hand-corrected).
  **Bias:** built on an earlier Soniox run's clusters → leans toward Soniox.
- Speaker accuracy = share of words whose engine cluster's majority name matches the reference name.
- Real-time: first 9 min (Gemini Live session cap 10 min) streamed as 16 kHz PCM at real-time pace,
  100 ms chunks, both engines in parallel. Live words aligned to the Soniox batch transcript to get
  spoken-time → word latency.

## 3. Results — batch (`gemini-transcribe-1` vs `stt-async-v6`)

| Clip | Words S / G | Word agreement | Char agreement | Speaker acc. vs named.srt S / G | Speakers found S / G | Wall time S / G |
|---|---|---|---|---|---|---|
| A 4-spk | 1198 / 1233 | 83.8% | 91.3% | 86.1% / **96.6%** | 2 / **4** | 15 s / 22 s |
| B 2-spk | 1352 / 1291 | 82.7% | 89.5% | **98.9%** / 96.8% | 2 / 2 | 14 s / 21 s |
| C 5-spk | 1202 / 1183 | 82.9% | 91.6% | 97.1% / 97.5% | 4 / **5** | 15 s / 21 s |

- Median timestamp Δ on matched words: 90–110 ms.
- Diarization: Gemini found every speaker; Soniox merged 4 people into 2 clusters on A and missed one
  speaker on C. Gemini wins despite the Soniox-leaning reference.
- Text: ~83% word / ~90% char agreement — much of the gap is spelling/segmentation
  (`turnend` vs `turn end`, `session-öm` vs `sessionöm`). Gemini fixed some clear Soniox errors on
  technical phrases but drops fillers and short phrases and has spelling slips (`korház`, `másszkál`).
  Soniox occasionally produces word salad where Gemini is silent. Proper names: both unreliable.
- Gemini per-word `language_code` is noisy on short Hungarian backchannels (Igen/Oké/Ühüm → `da`/`ig`/`tr`);
  the text is Hungarian. Tagging artefact, not misrecognition.

## 4. Results — real-time (`gemini-transcribe-live-1` vs `stt-rt-v6`)

Text agreement against the **other** vendor's batch output (each live model agrees best with its own
batch sibling, so the cross column is the neutral proxy):

| Clip | Words S / G | Live S vs Gemini batch | Live G vs Soniox batch | Live S ↔ live G |
|---|---|---|---|---|
| A | 1095 / 1095 | 82.7% | 84.2% | 83.7% |
| B | 1191 / 1110 | 81.9% | 80.2% | 79.9% |
| C | 1076 / **929** | 81.8% | **76.9%** | 77.1% |

Latency (Soniox / Gemini):

| | p50 first seen | p90 first seen | p50 final | p90 final | Final segments / 9 min |
|---|---|---|---|---|---|
| Soniox rt-v6 | 0.5–0.9 s | ~1.0 s | 3.5–4.3 s | ~6.5 s | ~200 |
| Gemini Live 1 | 1.2–1.8 s | 4.6–73 s * | 9–25 s | 35–152 s | 23–38 |

\* Gemini interim text is a sliding, frequently reset window, so position-based "first seen" over-states
its p90 (upper bound). Final latencies are exact for both.

## 5. Findings

1. **Gemini Live finalises only at VAD end-of-speech.** In continuous multi-speaker talk the automatic
   VAD rarely closes a turn. Debug on 25 s of clip C: 51 interim updates, **zero**
   `serverContent.inputTranscription` finals, even after `realtimeInput.audioStreamEnd`.
   Manual VAD (`automaticActivityDetection.disabled` + `activityStart`/`activityEnd`) produced a final
   2.4 s after the boundary but **dropped the first ~4 s of speech**. Clip C lost ~14% of words live.
2. **Gemini batch diarization is better** on multi-speaker calls, but capped at 15-min requests —
   a 1–2 h meeting needs chunking plus cross-chunk speaker stitching (Soniox: one request ≤5 h).
3. **Text quality is roughly a tie**; neither is clearly ahead without ground truth.
4. **Gemini Live has no diarization/timestamps** (400 `INVALID_ARGUMENT` if requested) → cannot feed
   `pi-transcribe` SRT output. Only a live-captions use case.
5. Price: Gemini batch ~$0.19/h blended (model page). Soniox price not compared.

## 6. Verdict / options

- Keep Soniox `stt-async-v6` default for `pi-transcribe`; keep `stt-rt-v6` for any live use.
- *Option (not planned):* `TRANSCRIBE_BACKEND=gemini` for short (≤15 min) multi-speaker recordings where
  diarization matters most. Would need: Files API upload, Interactions call, `word_info` → `Token[]`
  mapping (speaker `spk:N` → `Speaker N+1`), 15-min chunking with speaker stitching for longer audio.
- Next measurement if revisited: same clips **with** `custom_vocabulary` / Soniox `context` (names,
  product terms), and a hand-corrected reference for real WER.

## 7. API notes (verified by run)

**Batch** — upload: `POST https://generativelanguage.googleapis.com/upload/v1beta/files`
(`X-Goog-Upload-Protocol: resumable`, start → `x-goog-upload-url` → `upload, finalize`). Then
`POST /v1beta/interactions`:

```json
{ "model": "gemini-transcribe-1",
  "input": [{ "type": "audio", "uri": "<file uri>", "mime_type": "audio/mpeg" }],
  "generation_config": { "transcription_config": {
    "mode": { "type": "verbatim", "diarization_mode": "speaker", "timestamp_granularities": ["word"] } } } }
```

Response: `steps[].content[]` `type:"text"`, `annotations[]` `type:"word_info"` with `text`, `speaker`
(`spk:0`), `language_code`, `start_offset`/`end_offset` (`"0.100s"`). Returned `completed` synchronously
for 10-min clips.

**Live** — `wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=…`;
setup `{setup:{model:"models/gemini-transcribe-live-1", generationConfig:{responseModalities:["TEXT"]}, inputAudioTranscription:{languageCodes:[]}}}`,
wait for `setupComplete`, then `{realtimeInput:{audio:{data:<b64>, mimeType:"audio/pcm;rate=16000"}}}`.
Server also emits `voiceActivity` `ACTIVITY_START`/`ACTIVITY_END` with `audioOffset`. Frames may arrive as
binary → decode before `JSON.parse`. Final carries `languageCode`.

**Soniox rt** — `wss://stt-rt.soniox.com/transcribe-websocket`; first text frame = JSON config
(`model:"stt-rt-v6"`, `audio_format:"pcm_s16le"`, `sample_rate`, `num_channels`, diarization/LID/endpoint
flags); audio as binary frames; empty **text** frame ends the stream; read until `finished`.
`api_key` in config is deprecated (refused from 2027-01-15) — move to the connection header/protocol.

## 8. Artifacts

`gemini-transcribe-vs-soniox-hungarian/` — `compare.ts` (batch) and `live.ts` (real-time), zero-dep,
Node ≥ 23 (native TS). Meeting audio, transcripts, raw API JSON and listen-and-judge snippets are **not**
committed (internal meeting content); they live locally in `~/Documents/Projektek/Audio/stt-compare/`.
