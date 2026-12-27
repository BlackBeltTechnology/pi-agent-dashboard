## REMOVED Requirements

### Requirement: Build the generateVideos request per shot
**Reason**: Google shut down the Veo models, and the SDK's `generateVideos` no longer works with a Gemini API key.
**Migration**: "Build the video request per shot" describes the new request. `--enhance-prompt` has no replacement.

### Requirement: Submit with poll loop and reference-image retry
**Reason**: Rendering is now one blocking request, followed by a wait for the video file. A retry after any error could be billed twice.
**Migration**: "Submit once and wait for the video file".

## MODIFIED Requirements

### Requirement: Resolve the render plan without calling the API

The system SHALL resolve the output directory, model, API key state, shot list and clip lengths without any network call.

#### Scenario: Output directory
- **WHEN** an explicit `out` path is provided
- **THEN** the plan output directory SHALL be that resolved path
- **AND** otherwise it SHALL be the `renders` subdirectory of the package base directory

#### Scenario: Model alias resolution
- **WHEN** no model is provided, or `standard` in any letter case
- **THEN** the plan model SHALL be `gemini-omni-1.2-flash`

#### Scenario: Retired model names
- **WHEN** the model is `fast`, or starts with `veo` or `models/veo`, in any letter case
- **THEN** planning SHALL fail with a message that says Google shut Veo down in the Gemini API, and that tells the user to leave out the model or use `standard`, and to use `--resolution 360p` for cheap drafts

#### Scenario: Other model ids
- **WHEN** any other model id is provided
- **THEN** the plan SHALL use it unchanged

#### Scenario: Clip length
- **WHEN** the plan is resolved
- **THEN** each shot's length SHALL be the `duration` option if provided, otherwise `durationSec` from the shot's valid sidecar in a package with a readable `film.json`, otherwise 8 seconds
- **AND** a sidecar length SHALL be rounded up to a whole second and raised to at least 3

#### Scenario: Clip shorter than planned
- **WHEN** a sidecar length is above 15 seconds, or the `duration` option is below the sidecar length
- **THEN** the clip length SHALL be 15 seconds or the option's value
- **AND** the plan SHALL contain a warning that names the shot and its planned length

#### Scenario: Planned length unknown
- **WHEN** the package has `film.json`, no `duration` option is given, and `film.json` is not valid JSON or a shot's sidecar is missing or invalid
- **THEN** the clip length SHALL be 8 seconds
- **AND** the plan SHALL contain a warning that names the shot

#### Scenario: Missing prompt detection
- **WHEN** the plan is resolved
- **THEN** the plan SHALL list the names of all shots that have no Full Veo prompt

### Requirement: Download the generated video and record outcome

The system SHALL download the generated video to the destination and classify each shot as ok or error.

#### Scenario: Successful render
- **WHEN** the file is ready
- **THEN** the system SHALL download it to `<outDir>/<shot>.mp4`, log success with elapsed seconds, and return status `ok`

#### Scenario: Incomplete download
- **WHEN** a download fails part way
- **THEN** no file SHALL exist at `<outDir>/<shot>.mp4` because of it, so that a later run does not skip the shot
- **AND** with `force`, an existing clip SHALL stay unchanged until the new download is complete

#### Scenario: Operation error
- **WHEN** the answer has a status other than `completed`, or the file state is `FAILED`
- **THEN** the system SHALL log the status and any message or text the service gave, append an error log record, and return status `error` without downloading

#### Scenario: Missing or unsaveable video
- **WHEN** the answer is `completed` but names no video file, or the download fails for good
- **THEN** the system SHALL log the failure with any text the service gave, append an error log record, and return status `error`
- **AND** the system SHALL start no further shot in this run

### Requirement: JSONL render log

For each attempted (non-skipped) shot, the system SHALL append a JSON line to `render_log.jsonl` in the output directory as soon as the service has accepted the shot and named a video file, and another one when the shot is finished.

#### Scenario: Log record contents
- **WHEN** a log record is appended
- **THEN** it SHALL include an ISO timestamp, shot name, model, seed, aspect ratio, effective resolution, and clip length in seconds
- **AND** it SHALL include the interaction id and the file name when the service returned them
- **AND** the first record of a shot, written before the system waits for the file, SHALL include `status` `created`
- **AND** on success it SHALL include `status` `ok`, the output path, and elapsed seconds
- **AND** on failure it SHALL include `status` `error` and the error message

### Requirement: Bounded parallel mode

The system SHALL render independent shots concurrently up to a bounded worker count when not chaining.

#### Scenario: Bounded concurrency
- **WHEN** `parallel` is greater than 1 and `chain` is not set
- **THEN** the system SHALL run at most `min(parallel, shotCount)` concurrent render workers, each pulling the next shot until all shots are processed or the run is stopped because of a paid clip that could not be saved

#### Scenario: Preconditions before rendering
- **WHEN** rendering starts
- **THEN** the system SHALL throw if no shots match, if any shot lacks a Full Veo prompt, or if no API key can be resolved

## ADDED Requirements

### Requirement: Build the video request per shot

The system SHALL build one Gemini Interactions request from a shot and the render flags before submitting. The input SHALL list the images first and one text part last.

#### Scenario: Base fields
- **WHEN** a request is built for a shot
- **THEN** it SHALL ask for one video delivered as a URI, with the shot's aspect ratio, the planned clip length in whole seconds, and the flag resolution if provided, otherwise the shot's resolution

#### Scenario: Seed
- **WHEN** the shot has a seed and `noSeed` is not set
- **THEN** the request SHALL include the seed
- **AND** otherwise it SHALL NOT include one

#### Scenario: One continuous shot
- **WHEN** a request is built for a shot
- **THEN** the text SHALL start with the unchanged shot prompt, followed by a sentence that asks for a single continuous shot without cuts

#### Scenario: Negative prompt
- **WHEN** the shot has a negative prompt
- **THEN** the text SHALL also contain `Negative constraints (avoid all of these): ` and the negative prompt
- **AND** the request SHALL NOT contain a separate negative-prompt field

#### Scenario: First-frame image
- **WHEN** a first-frame override is provided, or `noFirstFrame` is not set and the shot has a first-frame sketch
- **AND** that image exists on disk
- **THEN** the first input part SHALL be that image as base64, with a mime type derived from the file extension (default `image/png`)
- **AND** the text SHALL say that this image is the starting frame
- **AND** without a first-frame image in the request, the system SHALL NOT add a sentence about a starting frame

#### Scenario: Reference images
- **WHEN** `withReference` is set and the shot has reference images
- **THEN** the input SHALL include those of the first 3 that exist on disk, after the first frame
- **AND** the text SHALL say that they are only visual references
- **AND** without a reference image in the request, the system SHALL NOT add a sentence about references

### Requirement: Submit once and wait for the video file

Creating a clip is billed, except when the service answers with an HTTP error. The system SHALL therefore repeat a create request only after such an answer. A follow-up request with which the SDK continues the same clip is not a new create request. After a successful answer, the system SHALL wait until the video file is ready.

#### Scenario: Service is busy
- **WHEN** the service answers a create request with HTTP 429 or 503
- **THEN** the system SHALL repeat it after a delay, at most 4 times
- **AND** if the last answer is still an error, the shot SHALL be recorded as an error

#### Scenario: Rejected with reference images
- **WHEN** the service answers with HTTP 400 and the request contained reference images
- **THEN** the system SHALL log a notice and submit once more, with neither the reference images nor the text about them

#### Scenario: Other HTTP error
- **WHEN** the service answers a create request with any other HTTP error
- **THEN** the system SHALL NOT send it again
- **AND** the shot SHALL be recorded as an error with the service's message

#### Scenario: No answer
- **WHEN** a create request ends in a connection error, or has no answer within 15 minutes
- **THEN** the system SHALL NOT send it again
- **AND** the shot SHALL be recorded as an error that says the clip may have been billed

#### Scenario: Continuation fails
- **WHEN** the service has accepted a request, and a follow-up request that continues the same clip fails with any error
- **THEN** the system SHALL NOT submit the shot again
- **AND** the shot SHALL be recorded as an error that contains the interaction id and says the clip may have been billed

#### Scenario: Clip created
- **WHEN** the service has accepted the request and named a video file
- **THEN** the system SHALL print the interaction id and the file name before it waits for the file

#### Scenario: Wait until the file is ready
- **WHEN** the service returns a video file that is not ready
- **THEN** the system SHALL sleep the poll interval (the `poll` option, default 5 seconds) and check again until the file is ready or has failed

#### Scenario: Temporary error while waiting or downloading
- **WHEN** a file check or the download fails with a connection error, a timeout, HTTP 429, or an HTTP error of 500 or above
- **THEN** the system SHALL sleep the poll interval and try that step again, without a new create request
- **AND** other shots that are being rendered SHALL continue

#### Scenario: File never becomes available
- **WHEN** 10 minutes have passed since the answer to the create request and the clip is not downloaded
- **THEN** the system SHALL start no further attempt for it

#### Scenario: Paid clip cannot be saved
- **WHEN** the service has named a video file, and the clip is not saved for any reason: the time limit, any other HTTP error, or an error when writing the file. A file state of `FAILED` is not such a case, because there is no clip to fetch
- **THEN** the shot SHALL be recorded as an error that contains the interaction id, the file name, a command that fetches the file, and a note that rendering again is billed again
- **AND** the command SHALL contain the name of a key variable and not the key, and SHALL NOT follow redirects
- **AND** the system SHALL start no further shot in this run

#### Scenario: Run stopped early
- **WHEN** the system starts no further shot because of a paid clip
- **THEN** shots that are already being rendered SHALL finish
- **AND** the system SHALL print the names of the shots that were not started

#### Scenario: Connection hangs
- **WHEN** a file check has had no answer for 30 seconds, or a download is not complete after 15 minutes
- **THEN** the system SHALL cancel it and treat it as a timeout

### Requirement: Send the API key only to the Gemini API

The system SHALL send the API key only to `https://generativelanguage.googleapis.com`, and SHALL NOT write it to its output or to the render log. The SDK's own debug output, which the user turns on with `GOOGLE_GENAI_DEBUG`, is outside this rule.

#### Scenario: Environment variables
- **WHEN** `GOOGLE_GENAI_USE_VERTEXAI`, `GOOGLE_GENAI_USE_ENTERPRISE` or `GOOGLE_GEMINI_BASE_URL` is set
- **THEN** the renderer SHALL still send every request with the key to that address

#### Scenario: URI in the response
- **WHEN** the service returns a video URI
- **THEN** the system SHALL use only the file id in it and SHALL NOT send a request to the returned address

#### Scenario: Redirected request
- **WHEN** a create request or a file check answers with a redirect
- **THEN** the system SHALL NOT follow it and SHALL treat it as an error

#### Scenario: Redirected download
- **WHEN** the download answers with a redirect
- **THEN** the system SHALL follow it only to an HTTPS address and SHALL NOT send the key there

#### Scenario: Output and log
- **WHEN** shots succeed or fail
- **THEN** neither the printed text nor `render_log.jsonl` SHALL contain the key
