# Speech clips

16 kHz mono, signed 16-bit little-endian, no header.

| File | Source | Licence |
|---|---|---|
| `ask-not-en.pcm` | John F. Kennedy, inaugural address, 1961 (5 s, from whisper.cpp `samples/jfk.wav`) | Public domain |
| `curry-hu.pcm` | Google FLEURS, `hu_hu` dev `10011453964663514159.wav` (7.8 s) | CC BY 4.0 |

`ask-not-en.events.json`: what the vendored tinyasr answers to each 100 ms of `ask-not-en.pcm`
with `en-ru-uk.tzf.gz`, then to `finish`.
