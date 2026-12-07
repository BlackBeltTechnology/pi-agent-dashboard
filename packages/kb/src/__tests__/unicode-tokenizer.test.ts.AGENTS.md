# __tests__/unicode-tokenizer.test.ts — index

Vitest for accented-query search (Hungarian `telek` decoy, `İstanbul`, Greek, Vietnamese, decomposed input, proximity on accented body, reopen without reindex) + exhaustive `rawTokens()` vs SQLite `unicode61`/`fts5vocab` differential over Latin/Greek/Cyrillic blocks (allowlist U+037F), exception map, Mc/Me separators, ASCII-unchanged rows, 1 MB mark-heavy linear fold. See change: fix-kb-unicode-tokenizer.
