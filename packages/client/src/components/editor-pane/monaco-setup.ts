/**
 * Shared Monaco bootstrap (side-effect import).
 *
 * Bundles the editor / language workers locally via Vite `?worker` instead of
 * @monaco-editor/react's default CDN loader, and points `@monaco-editor/react`
 * at the bundled `monaco-editor` (`loader.config`). Both `MonacoBuffer.tsx`
 * (read-only code viewer) and `MarkdownEditor.tsx` (editable markdown) import
 * this for side-effects so worker wiring lives in one place. The
 * `MonacoEnvironment` assignment is idempotent — importing from both modules is
 * safe.
 *
 * Monaco is imported by feature: the whole package would also register its
 * TypeScript language service and make Vite emit that worker (`ts.worker`,
 * ~7 MB). ts/js files keep their syntax colouring from the language
 * definitions. See change: add-internal-monaco-editor-pane /
 * directory-settings-page-and-scoped-md-editing / upgrade-mermaid-13 (design D7).
 */
import { loader } from "@monaco-editor/react";
import * as monaco from "monaco-editor/editor";
import editorWorker from "monaco-editor/editor/editor.worker?worker";
import "monaco-editor/features/register.all";
import "monaco-editor/languages/definitions/register.all";
import cssWorker from "monaco-editor/languages/features/css/css.worker?worker";
import "monaco-editor/languages/features/css/register";
import htmlWorker from "monaco-editor/languages/features/html/html.worker?worker";
import "monaco-editor/languages/features/html/register";
import jsonWorker from "monaco-editor/languages/features/json/json.worker?worker";
import "monaco-editor/languages/features/json/register";

(self as unknown as { MonacoEnvironment?: monaco.Environment }).MonacoEnvironment = {
  getWorker(_workerId, label) {
    if (label === "json") return new jsonWorker();
    if (label === "css" || label === "scss" || label === "less") return new cssWorker();
    if (label === "html" || label === "handlebars" || label === "razor") return new htmlWorker();
    return new editorWorker();
  },
};
loader.config({ monaco });
