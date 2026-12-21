# canvas-tool.ts — index

Registers the `canvas` tool (file/url/server declare; fire-and-forget). Guidelines: declare a loopback server you started (`kind:'server'`), never rely on a pasted `localhost` link when the user may be remote. See change: enable-remote-preview-origins-by-default.
