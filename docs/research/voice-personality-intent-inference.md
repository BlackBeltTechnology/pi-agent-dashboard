# Research Dossier — Inferring personality, behaviour and purchase intent from voice

Research dossier. Explore-mode — no OpenSpec change, no implementation.
Date: 2026-11-30.
Goal: survey the research literature on what speech / voice models can infer about a speaker's **personality**, **behaviour / affect**, and **purchase intent**, and catalogue the methods used.
Method: web literature search (Exa + OpenAI providers), abstracts + one full-text read (Lukac 2024). Numbers are as reported by the authors, not re-measured.
Related: `docs/research/sub1b-stt-diarization-benchmark.md` (STT + diarization), `docs/research/cactus-whistle-hungarian.md`; `pi-voiceid` speaker embeddings in `packages/video-transcription`.

Legend: **[V]** = read in full text, **[A]** = abstract / summary only, **[K]** = background knowledge, not re-checked in this search.

---

## 1. Personality (Big Five) from speech

Oldest, best-studied strand ("Automatic Personality Perception / Recognition").

**Key distinction:** *perceived* personality (external raters judge the speaker — easier, higher scores) vs *self-reported* personality (speaker's own questionnaire — harder, weaker correlation).

| Milestone | Contribution |
|---|---|
| **INTERSPEECH 2012 Speaker Trait Challenge** (Schuller et al.) [A] | First unified test-bed: OCEAN, likability, pathology. Introduced the large openSMILE paralinguistic feature set (pitch, energy, MFCC, voice quality) — still a standard baseline. |
| **SSPNet Speaker Personality Corpus** (Mohammadi & Vinciarelli 2012; **v2** Interspeech 2026, Alshubaily et al.) [A] | Most-used public APP benchmark: 640 clips / 322 speakers, BFI-10 rater annotations. v2 adds transcripts, 100-point scale, rater groups that do / don't understand the language. |
| **Polzehl — *Personality in Speech*** (Springer book) [A] | Systematic catalogue of prosodic + spectral cues; speaker-independent prediction. |
| **ChaLearn First Impressions** (2016) [A] | 10 000 YouTube videos, 2 762 users, apparent personality; audio is one modality. |
| **Lukac, *Scientific Reports* 14:30149 (2024)** [V] | N = 2045 UK Prolific participants, self-reported IPIP-50 Big Five, free self-introductions (median ~191 s). YAMNet audio embedding (1024-d) + Whisper transcript → `text-embedding-ada-002` (1536-d), concatenated → per-trait XGBoost. **Pearson r 0.26–0.39** (N best 0.39, A 0.38, E lowest 0.26); disattenuated 0.39–0.60. SHAP: acoustic share only 16–26 % → **text carries ~74–84 %**. Lower accuracy for non-native speakers on C and E; predicted traits over-intercorrelated. |
| **Li, Bell, Lai 2023** (arXiv 2305.16076) [A] | Transfer learning from wav2vec2 / Transformer speech-emotion models to personality perception. |
| **Columbia 2016** (Interspeech, self-rated scores) [A] | Classifies self-reported (not rater) personality from utterances. |
| **Phan & Rauthmann 2021** (SPPC review, citing Mehta et al.) [A] | Multimodal mean best accuracy ~91.7 % vs unimodal mostly ~60–70 %. |
| **Zhao et al. 2022** (Frontiers, *Deep Personality Trait Recognition: A Survey*) [A] | Dataset + deep-method survey table. |

**Takeaway:** self-reported personality from voice ≈ r 0.3 — weak/moderate. *What* is said beats *how* it is said. Multimodal fusion wins.

## 2. Behaviour, emotion, general paralinguistics

- **Benchmarks:** EMO-SUPERB (2024, 15 self-supervised speech models × 6 SER datasets), EmoBox (Interspeech 2024, multilingual multi-corpus SER), **ParaLBench** (IEEE TAFFC 2024, paralinguistics over acoustic foundation models). [A]
- **Current standard recipe:** weighted-layer embeddings from self-supervised speech models (wav2vec2 / HuBERT / WavLM) + small classification / regression head. Outperforms hand-crafted openSMILE features. WavLM-Large fine-tuning for SER: arXiv 2405.04485. [A]
- **Large audio-language models (Qwen2-Audio, Voxtral, Audio Flamingo 3):**
  - ParA-Bench (ParA-LLM, arXiv 2609.22771): speaker / paralinguistic accuracy only **~28–39 %** overall. [A]
  - DEAF benchmark (AACL 2026 Findings): LALMs often infer from text semantics rather than acoustics (emotional prosody, speaker identity). [A]
  - → prompting LALMs is not yet reliable for trait inference.

## 3. Purchase intent / sales calls

Least mature strand; few public datasets.

| Study | Method | Result |
|---|---|---|
| **Nagase et al. 2024** (APSIPA ASC, arXiv 2410.09636) [A] | CLAP extended multi-class / multi-task; zero-shot bipolar "want to buy ↔ don't want to buy" classes defined by sentences. Japanese role-play sales dialogues. Claims first direct purchase-intent-from-speech attempt. | Zero-shot ≈ supervised level (no number in abstract). |
| **MSMT-FN 2025** (arXiv 2511.11006, Liu, Wan et al.) [A] | 877 real Mandarin marketing calls ("MarketCalls"). wav2vec conv + HuBERT audio (8 kHz, 40 s segments), iFlytek ASR → RoBERTa text; text-as-query cross-attention, bottleneck fusion, Bi-GRU over segments; multi-task 5/4/3/2-class intent (A very positive … E no intent). | Text is primary signal. **Keeping silences significantly better** → pauses carry intent. Beats MMML on 3/4 tasks. |
| **Bai, Xiong, Wang** (Chinese journal, car-purchase intent) [A] | Logistic regression over emotion / attitude / cognition indicators from 542 telesales calls. | **Out-of-sample AUC > 92 %**; emotional arousal and patience significant. 90 % positive capture at 23.1 % coverage. |
| **Miao Yu 2024** (UVic thesis) [A] | Audio features → positive / neutral / negative buyer classification. | — |
| **Lee & Kim 2014** [A] | Pitch + amplitude-envelope statistics and temporal changes, discriminant NMF, shopper–salesperson dialogue. | True positive/negative intention identified. |
| **Xu et al., *Journal of Marketing* 2025** (doi 10.1177/00222429251328293) [A] | Field study >8 000 calls + RCT. | **Salesperson** vocal brightness / loudness affect new vs existing customers differently. |
| **Oldroyd, Reeves, Nissen 2023** (AoM Proc.) [A] | 351 sales calls, 99 reps. | Prosody (speech rate, loudness) linked to sales performance. |
| **Hildebrand et al. 2020** (Journal of Business Research) [A] | Review: voice analytics in business research. | Methodological reference: acoustic feature extraction, satisfaction, churn, coaching. |
| **Balducci et al. 2026** (Marketing Letters) [A] | AudioMatic end-to-end pipeline for customer–firm conversations. | — |

## 4. Method taxonomy

1. **Classical:** openSMILE eGeMAPS / ComParE features (F0, jitter/shimmer, energy, MFCC, speech rate, pauses) → SVM / XGBoost / logistic regression. Works with little data; interpretable.
2. **Self-supervised embeddings** (wav2vec2, HuBERT, WavLM, YAMNet) → trained head. Current baseline.
3. **Multimodal fusion:** ASR (Whisper) transcript embeddings + audio embeddings. Best across all three strands; text dominates.
4. **Zero-shot audio–text alignment** (CLAP): labels as sentences, no task training data.
5. **Call-level temporal modelling** (Bi-GRU over segments) + multi-task learning across label granularities.
6. **Prompted large audio-language models:** fast to try, currently unreliable for traits.

## 5. Risks & limits

- **Validity:** self-reported personality r ≈ 0.3; language / culture bias (worse for non-native speakers); perceived ≠ actual traits.
- **EU AI Act (Reg. 2024/1689):**
  - Emotion recognition from biometric data (incl. voice) **in the workplace is prohibited** (Art. 5), except medical / safety; the Commission's prohibited-practices guide cites call-centre agents' anger tracking by voice as an example. [A]
  - Personality inference per se is not prohibited; profiling-based crime-risk assessment and social scoring are. [A]
  - Customer-side emotion recognition: high-risk (Annex III) + transparency duty (Art. 50) [K] — verify before use.
- **Practical:** any pilot on own meeting / call recordings (BlackBelt, Zenit) needs a legal review first, especially for employee-side analysis.

## 6. Possible next step (not started)

Small offline pilot on an existing `~/Movies/*.srt` + audio pair: compare openSMILE eGeMAPS vs WavLM embeddings vs Whisper-text embeddings for an arousal / engagement proxy. Reuse diarized segments from `pi-voiceid`.

## Sources

- Lukac 2024 — https://www.nature.com/articles/s41598-024-81047-0
- Columbia 2016 — https://www.cs.columbia.edu/speech/PaperFiles/2016/sarah_interspeech_personality_16.pdf
- Phan & Rauthmann 2021 — https://compass.onlinelibrary.wiley.com/doi/10.1111/spc3.12624
- Language understanding in APP (Glasgow) — https://eprints.gla.ac.uk/393440/2/393440.pdf
- Polzehl book — https://link.springer.com/book/10.1007/978-3-319-09516-5
- CMU personality from speech — https://www.cs.cmu.edu/~fmetze/interACT/Publications_files/publications/icsc_FM.pdf
- Deep Personality Trait Recognition survey — https://www.frontiersin.org/journals/psychology/articles/10.3389/fpsyg.2022.839619/full
- SSPNet v2 — https://doi.org/10.21437/interspeech.2026-383
- INTERSPEECH 2012 Speaker Trait Challenge — https://doi.org/10.21437/interspeech.2012-86
- Polzehl et al. 2012 — https://doi.org/10.21437/interspeech.2012-87
- Schuller et al. survey — https://eprints.gla.ac.uk/100490/
- Li, Bell, Lai 2023 — https://arxiv.org/abs/2305.16076
- EMO-SUPERB — https://arxiv.org/abs/2402.13018
- ParaLBench — https://doi.org/10.1109/taffc.2024.3506554
- EmoBox — https://www.isca-archive.org/interspeech_2024/ma24b_interspeech.pdf
- Adapting WavLM for SER — https://arxiv.org/html/2405.04485
- ParA-LLM / ParA-Bench — https://arxiv.org/html/2609.22771
- DEAF — https://aclanthology.org/2026.findings-aacl.165.pdf
- Qwen2-Audio — https://arxiv.org/html/2407.10759
- Nagase et al. 2024 — https://arxiv.org/abs/2410.09636
- MSMT-FN — https://arxiv.org/html/2511.11006
- Bai, Xiong, Wang — https://www.jgcm.ac.cn/qjem/article/id/jjglxk-67
- Miao Yu 2024 — https://hdl.handle.net/1828/20805
- Lee & Kim 2014 — https://escholarship.org/uc/item/39q3r4ck
- Xu et al. 2025 — https://doi.org/10.1177/00222429251328293
- Oldroyd et al. 2023 — https://doi.org/10.5465/amproc.2023.19006abstract
- Hildebrand et al. 2020 — https://fsi.unisg.ch/fileadmin/user_upload/HSG_ROOT/Institut_FSI/Dokumente/Forschung_Oekosysteme/Hildebrand_etal_2020_VoiceAnalytics_BusinessResearch.pdf
- Balducci et al. 2026 — https://ideas.repec.org/a/kap/mktlet/v37y2026i1d10.1007_s11002-025-09797-z.html
- EU AI Act Art. 3 / Art. 5 — https://ai-act-service-desk.ec.europa.eu/en/ai-act/article-5 ; guide https://ai-act-service-desk.ec.europa.eu/sites/default/files/2026-01/guide-prohibited_en.pdf
