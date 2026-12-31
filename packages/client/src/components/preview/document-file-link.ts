/**
 * File-link renderer for relative links INSIDE a previewed document (#1246).
 *
 * The preview hosts cannot import `FileLink`: it renders `FilePreviewOverlay`, which renders
 * `MarkdownContent`, so the import would close a cycle (cleanup-import-cycles, D4b). The app root
 * provides the renderer instead. Without a provider a relative link stays a plain anchor.
 */
import { createContext } from "react";
import type { FileLinkRenderer } from "../tool-renderers/types.js";

export const DocumentFileLinkContext = createContext<FileLinkRenderer | null>(null);
