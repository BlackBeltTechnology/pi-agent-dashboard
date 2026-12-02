/**
 * `.eml` fixture builder shared by `file-raw-render-endpoints.test.ts` and its budget sibling.
 * See change: add-eml-preview; migrate-budget-assertions.
 */

/** Build a raw multipart/mixed .eml with an HTML body + optional attachments. */
export function buildEml(opts: {
  subject?: string;
  html?: string;
  attachments?: { mime: string; filename: string; bytes: Buffer; inline?: boolean; cid?: string }[];
}): string {
  const boundary = "BOUND42";
  const parts: string[] = [];
  parts.push(`Content-Type: text/html; charset=utf-8\r\n\r\n${opts.html ?? "<p>hi</p>"}`);
  for (const a of opts.attachments ?? []) {
    const disp = a.inline ? "inline" : "attachment";
    const cidHeader = a.cid ? `Content-ID: <${a.cid}>\r\n` : "";
    parts.push(
      `Content-Type: ${a.mime}; name="${a.filename}"\r\n` +
        `Content-Disposition: ${disp}; filename="${a.filename}"\r\n` +
        cidHeader +
        `Content-Transfer-Encoding: base64\r\n\r\n${a.bytes.toString("base64")}`,
    );
  }
  const body = `${parts.map((p) => `--${boundary}\r\n${p}`).join("\r\n")}\r\n--${boundary}--\r\n`;
  return (
    `From: Alice <alice@example.com>\r\n` +
    `To: Bob <bob@example.com>\r\n` +
    `Subject: ${opts.subject ?? "Hello"}\r\n` +
    `Date: Wed, 01 Jan 2025 00:00:00 +0000\r\n` +
    `MIME-Version: 1.0\r\n` +
    `Content-Type: multipart/mixed; boundary="${boundary}"\r\n\r\n` +
    body
  );
}
