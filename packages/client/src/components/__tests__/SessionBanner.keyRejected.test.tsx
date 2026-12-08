/**
 * First chat with a rejected key points to Providers (test-plan sf #AX11 at L2). A settled 401 shows
 * "This key was rejected" + "Fix in Providers" instead of the raw body.
 * See change: redesign-settings-ux-and-onboarding (task 17.4).
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import { isKeyRejected } from "../../lib/chat/key-rejected.js";
import { SessionBanner } from "../session/SessionBanner.js";

afterEach(() => cleanup());

const RAW = '401 {"type":"error","error":{"type":"authentication_error","message":"invalid x-api-key"}}';

describe("AX11: first chat with a rejected key", () => {
  it("shows the notice and Fix in Providers (no raw body) and opens Settings › Models › Providers", () => {
    const loc = memoryLocation({ path: "/session/s1", record: true });
    render(
      <Router hook={loc.hook}>
        <SessionBanner state={{ error: { kind: "error", message: RAW } }} />
      </Router>,
    );
    expect(screen.getByTestId("error-banner-text").textContent).toBe("This key was rejected");
    expect(screen.queryByText(/authentication_error/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Fix in Providers" }));
    expect(loc.history).toContain("/settings/providers");
  });

  it("other errors keep the raw text and no Fix in Providers", () => {
    render(<SessionBanner state={{ error: { kind: "error", message: "Overloaded, try later" } }} />);
    expect(screen.getByTestId("error-banner-text").textContent).toBe("Overloaded, try later");
    expect(screen.queryByTestId("error-banner-fix-providers")).toBeNull();
  });

  it("recognises the usual 401 phrasings only", () => {
    for (const m of [RAW, "Incorrect API key provided", "Unauthorized", "HTTP 401"]) expect(isKeyRejected(m)).toBe(true);
    for (const m of ["429 rate limit", "port 14015 busy", "", undefined]) expect(isKeyRejected(m)).toBe(false);
  });
});
