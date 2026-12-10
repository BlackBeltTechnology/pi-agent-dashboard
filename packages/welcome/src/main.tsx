/**
 * Entry: storage shim → transport (real parent, or the dev mock) → client → catalogs → render.
 * The `ready` handshake is sent AFTER the first render commit path is set up, so the parent's
 * `theme` / `lang` / `status` replies find subscribed hooks.
 * See change: add-welcome-tutorial (tasks 3.1–3.3).
 */
import "./build-env";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { loadBuiltCatalogs } from "./i18n";
import { createHomeClient, createWindowTransport, type HomeTransport, installStorageShim, setHomeClient } from "./sdk";
import { registerBuiltInSpecimens } from "./specimens";
import "./styles.css";
import "./specimens.css";

/** The real parent, or (dev server only) the mock parent for `?mock=1`. */
async function pickTransport(): Promise<HomeTransport> {
  if (import.meta.env.DEV) {
    const mock = await import("./sdk/mock-bridge");
    if (mock.isMockRequested(window.location.search)) {
      return mock.createMockTransport(mock.mockOptionsFromSearch(window.location.search));
    }
  }
  return createWindowTransport();
}

async function boot(): Promise<void> {
  installStorageShim();
  registerBuiltInSpecimens();
  await loadBuiltCatalogs();
  const transport = await pickTransport();
  const initialLang = __WELCOME_LANG__ === "all" ? "en" : __WELCOME_LANG__;
  const client = createHomeClient({ transport, initialLang });
  setHomeClient(client);
  const root = document.getElementById("root");
  if (!root) throw new Error("[welcome] #root missing");
  createRoot(root).render(<App />);
  client.start();
}

void boot();
