# Tasks

## 1. Tokenizer

- [x] 1.1 Tests: non-ASCII-cut tail never root-absolute; slash glued to a word never a POSIX root (`client/src/lib/__tests__/linkify-tool-output.test.ts`).
- [x] 1.2 `file_posix` lookbehind `(?<![\w\u0080-\uFFFF.-])`.
- [x] 1.3 Tests: accented relative + absolute paths link whole; typographic quotes excluded.
- [x] 1.4 Segment class `W` used by `RDIR`/`ASEG`/`URISEG`.

## 2. allowed-but-missing

- [x] 2.1 Test #E12b (`server/src/__tests__/denial-prompt-outcome.test.ts`).
- [x] 2.2 `missingUnderAnswer` + outcome in `containment-gate.ts`.
- [x] 2.3 Client `PROMPT_OUTCOMES`, `DenialNotice` copy + no Settings pointer, i18n hu/zh-CN; `DenialNotice.test.tsx` distinct-count 15.
