import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

// Also loaded by the node-environment build test, which has no `document`.
afterEach(() => {
  if (typeof document === "undefined") return;
  cleanup();
  document.documentElement.removeAttribute("style");
  document.documentElement.removeAttribute("data-theme");
});
