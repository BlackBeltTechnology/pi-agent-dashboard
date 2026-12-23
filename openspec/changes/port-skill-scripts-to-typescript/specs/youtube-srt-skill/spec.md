# Spec Delta

## Purpose
The `youtube-srt` pi skill fetches YouTube subtitles and turns the models mentioned in them into a Markdown catalog. This capability covers the catalog renderer.

## ADDED Requirements

### Requirement: Catalog rendered from extraction records
The renderer SHALL accept one or more extract folders followed by an output folder, plus repeatable `--source NAME=URL` credits. It SHALL read every `*.jsonl` record in the extract folders and write `README.md`, one `<category>.md` per category present, `local-hardware.md` and `models.jsonl`. With fewer than two paths it SHALL exit with code 2 and write nothing.

#### Scenario: Two extract folders
- **WHEN** the renderer runs with two extract folders and an output folder
- **THEN** records from both are merged into one catalog in the output folder

#### Scenario: Curated file untouched
- **WHEN** the output folder already holds `picks.md`
- **THEN** that file is unchanged after the run

#### Scenario: Missing output folder argument
- **WHEN** only one path is given
- **THEN** the renderer exits with code 2 and writes no file

### Requirement: Merge and tier rules
Records with the same normalized model name SHALL become one model. The latest stated value SHALL win and SHALL NOT be replaced by an empty one, and every mention SHALL be kept as a timestamped source link. A model that can run locally SHALL get a hardware tier from an explicit memory figure, otherwise from the presenter's wording, otherwise from the checkpoint size marked as an estimate.

#### Scenario: Later record omits a fact
- **WHEN** an older record states a licence and a newer record of the same model has none
- **THEN** the merged model keeps the licence and lists both mentions

#### Scenario: Tier from checkpoint size
- **WHEN** a local model has no hardware note and a size of `12 GB`
- **THEN** it is placed in the 16 GB tier and marked as estimated

### Requirement: Deterministic output
The same input SHALL produce byte-identical output. Each `models.jsonl` line SHALL have sorted keys and unescaped non-ASCII text, so that regenerating the catalog shows only real data changes.

#### Scenario: Repeated run
- **WHEN** the renderer runs twice on the same input
- **THEN** all generated files are byte-identical

### Requirement: No Python for the renderer
The renderer SHALL run on a host without Python, including when the skill is installed as an npm package.

#### Scenario: Host without Python
- **WHEN** the renderer runs from an installed package with no `python3` on `PATH`
- **THEN** it writes the catalog and exits 0
