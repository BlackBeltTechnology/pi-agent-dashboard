/**
 * E31 — `OAuthFlowView` is registered as the `ui:oauth-flow` UI primitive and
 * renders the auth link + paste field for a `manual_code` status; answering
 * and cancelling go through the host callbacks.
 * See change: expose-plugin-credential-and-oauth-seams (D6).
 */
import { useUiPrimitive } from "@blackbelt-technology/dashboard-plugin-runtime";
import { withUiPrimitiveProvider } from "@blackbelt-technology/dashboard-plugin-runtime/test-support";
import type { UiOAuthFlowViewProps } from "@blackbelt-technology/pi-dashboard-shared/dashboard-plugin/ui-primitives.js";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ComponentType } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { OAuthFlowView } from "../components/settings/OAuthFlowView.js";
import { createHostPrimitiveRegistry } from "../lib/plugins/host-primitives.js";

afterEach(cleanup);

function PluginSlot(props: UiOAuthFlowViewProps) {
  const View = useUiPrimitive("ui:oauth-flow");
  return <View {...props} />;
}

const manualFlow: UiOAuthFlowViewProps["flow"] = {
  phase: "waiting",
  status: {
    flowId: "f1",
    provider: "plugin:demo:k",
    status: "pending",
    authUrl: "https://example.test/authorize?state=s",
    pending: { kind: "manual_code", message: "Paste the code" },
  },
};

describe("ui:oauth-flow primitive (E31)", () => {
  it("renders via useUiPrimitive: auth link + paste field; submit and cancel reach the host", async () => {
    const onSendInput = vi.fn(async () => {});
    const onCancel = vi.fn();
    render(
      withUiPrimitiveProvider(
        { "ui:oauth-flow": OAuthFlowView },
        <PluginSlot flow={manualFlow} onSendInput={onSendInput} onCancel={onCancel} />,
      ),
    );
    const link = screen.getByRole("link", { name: /example\.test\/authorize/ });
    expect(link.getAttribute("href")).toBe("https://example.test/authorize?state=s");
    expect(screen.getByLabelText("Paste the code")).toBeTruthy();

    fireEvent.change(screen.getByTestId("dialog-input-field"), { target: { value: "ok" } });
    fireEvent.click(screen.getByTestId("dialog-input-submit"));
    await waitFor(() => expect(onSendInput).toHaveBeenCalledWith("f1", "ok"));

    fireEvent.click(screen.getByTestId("dialog-cancel"));
    expect(onCancel).toHaveBeenCalledWith("f1");
  });

  it("renders nothing once the flow is no longer starting/waiting", () => {
    const { container } = render(
      <OAuthFlowView flow={{ phase: "error", error: "x" }} onSendInput={async () => {}} onCancel={() => {}} />,
    );
    expect(container.innerHTML).toBe("");
  });

  it("is registered under ui:oauth-flow at client startup (createHostPrimitiveRegistry, used by main.tsx)", async () => {
    // The host registers a lazy wrapper (keeps the flow view off the entry chunk; settings-fixes-r2), so assert the
    // registered primitive renders the OAuthFlowView UI rather than comparing function identity.
    const Registered = createHostPrimitiveRegistry()._impls.get("ui:oauth-flow") as ComponentType<UiOAuthFlowViewProps>;
    expect(Registered).toBeTypeOf("function");
    render(<Registered flow={manualFlow} onSendInput={vi.fn(async () => {})} onCancel={vi.fn()} />);
    expect(await screen.findByRole("link", { name: /example\.test\/authorize/ })).toBeTruthy();
    expect(await screen.findByLabelText("Paste the code")).toBeTruthy();
  });
});

type FlowStatus = NonNullable<NonNullable<UiOAuthFlowViewProps["flow"]["status"]>>;
const renderStatus = (over: Partial<FlowStatus>) =>
  render(
    <OAuthFlowView
      flow={{ phase: "waiting", status: { flowId: "f1", provider: "acme-llm", status: "pending", ...over } }}
      onSendInput={async () => {}}
      onCancel={() => {}}
    />,
  );

describe("OAuthFlowView — secret, instructions, links (F13, X11; settings-fixes-r2 D17)", () => {
  it("F13: a secret prompt renders a masked, autocomplete-off input; text stays plain", () => {
    renderStatus({ pending: { kind: "secret", message: "Enter API key" } });
    const input = screen.getByTestId("dialog-input-field") as HTMLInputElement;
    expect(input.type).toBe("password");
    expect(input.getAttribute("autocomplete")).toBe("off");
    expect(screen.getByLabelText("Enter API key")).toBe(input);
    cleanup();
    renderStatus({ pending: { kind: "text", message: "Server" } });
    expect((screen.getByTestId("dialog-input-field") as HTMLInputElement).type).toBe("text");
  });

  it("F13: authInstructions and info links are shown", () => {
    renderStatus({
      authUrl: "https://a.example/auth",
      authInstructions: "Approve the request",
      links: [{ url: "https://docs.example/x", label: "Docs" }],
      pending: { kind: "manual_code", message: "Paste" },
    });
    expect(screen.getByText("Approve the request")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Docs" }).getAttribute("href")).toBe("https://docs.example/x");
  });

  it("X11: javascript: link is not live; https link is; instructions are literal text", () => {
    const { container } = renderStatus({
      authInstructions: "<b>x</b>",
      links: [
        { url: "javascript:alert(1)", label: "bad" },
        { url: "https://ok.example", label: "good" },
      ],
      pending: { kind: "manual_code", message: "Paste" },
    });
    expect(screen.getByRole("link", { name: "good" }).getAttribute("href")).toBe("https://ok.example");
    for (const a of Array.from(container.querySelectorAll("a"))) {
      expect(a.getAttribute("href") ?? "").not.toMatch(/^javascript:/i);
    }
    expect(screen.getByText("<b>x</b>")).toBeTruthy();
    expect(container.querySelector("b")).toBeNull();
  });
});

/** See change: package-provider-setup (D6, D7). */
describe("OAuthFlowView — questions do not spin (package-provider-setup)", () => {
  const prompts: Array<[string, Partial<FlowStatus>]> = [
    ["text", { pending: { kind: "text", message: "Server URL" } }],
    ["secret", { pending: { kind: "secret", message: "API key" } }],
    ["manual_code", { pending: { kind: "manual_code", message: "Paste the code" } }],
    ["select", { pending: { kind: "select", message: "Region", options: [{ id: "eu", label: "Europe" }] } }],
  ];

  it("#F16 prompts: field/options + Continue + Cancel, no spinner, no 'Waiting for authorization…'", () => {
    for (const [kind, over] of prompts) {
      const { container } = renderStatus(over);
      expect(screen.getByTestId("dialog-flow-waiting"), kind).toBeTruthy();
      expect(screen.getByTestId("dialog-cancel"), kind).toBeTruthy();
      if (kind === "select") expect(screen.getByTestId("dialog-option-eu")).toBeTruthy();
      else {
        expect(screen.getByTestId("dialog-input-field")).toBeTruthy();
        expect(screen.getByTestId("dialog-input-submit").textContent).toBe("Continue");
      }
      expect(screen.queryByTestId("dialog-flow-status"), kind).toBeNull();
      expect(container.querySelector(".animate-spin"), kind).toBeNull();
      expect(container.textContent).not.toContain("Waiting for authorization");
      cleanup();
    }
  });

  it("#F16 authUrl only, device_code and progress: one status line with a spinner; info: no spinner", () => {
    let r = renderStatus({ authUrl: "https://a.example/auth" });
    expect(screen.getAllByTestId("dialog-flow-status")).toHaveLength(1);
    expect(r.container.querySelector(".animate-spin")).toBeTruthy();
    expect(screen.getByTestId("dialog-flow-waiting")).toBeTruthy();
    cleanup();
    r = renderStatus({ pending: { kind: "device_code", userCode: "WDJB", verificationUri: "https://a.example/d", expiresInSeconds: 900 } });
    expect(screen.getAllByTestId("dialog-flow-status")).toHaveLength(1);
    expect(r.container.querySelector(".animate-spin")).toBeTruthy();
    cleanup();
    r = renderStatus({ message: "Checking the organisation…", messageKind: "progress" });
    expect(screen.getByTestId("dialog-flow-status").textContent).toContain("Checking the organisation…");
    expect(r.container.querySelector(".animate-spin")).toBeTruthy();
    cleanup();
    r = renderStatus({ message: "You need a key first.", messageKind: "info", links: [{ url: "https://a.example/keys", label: "Create a key" }] });
    expect(screen.getByText("You need a key first.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Create a key" })).toBeTruthy();
    expect(screen.getByTestId("dialog-flow-waiting")).toBeTruthy();
    expect(r.container.querySelector(".animate-spin")).toBeNull();
    expect(screen.queryByTestId("dialog-flow-status")).toBeNull();
  });

  it("#F17 optional text prompt: hint shown, Continue with an empty field posts '' once", async () => {
    const onSendInput = vi.fn(async () => {});
    render(
      <OAuthFlowView
        flow={{ phase: "waiting", status: { flowId: "f1", provider: "p", status: "pending", pending: { kind: "text", message: "Organisation", optional: true } } }}
        onSendInput={onSendInput}
        onCancel={() => {}}
      />,
    );
    expect(screen.getByText("Optional. Leave empty to skip.")).toBeTruthy();
    const btn = screen.getByTestId("dialog-input-submit") as HTMLButtonElement;
    expect(btn.disabled).toBe(false);
    fireEvent.click(btn);
    await waitFor(() => expect(onSendInput).toHaveBeenCalledTimes(1));
    expect(onSendInput).toHaveBeenCalledWith("f1", "");
  });

  it("#F18 required text prompt: Continue is disabled when empty and nothing is sent", () => {
    const onSendInput = vi.fn(async () => {});
    render(
      <OAuthFlowView
        flow={{ phase: "waiting", status: { flowId: "f1", provider: "p", status: "pending", pending: { kind: "text", message: "Server" } } }}
        onSendInput={onSendInput}
        onCancel={() => {}}
      />,
    );
    const btn = screen.getByTestId("dialog-input-submit") as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
    fireEvent.click(btn);
    fireEvent.keyDown(screen.getByTestId("dialog-input-field"), { key: "Enter" });
    expect(onSendInput).not.toHaveBeenCalled();
    expect(screen.queryByText("Optional. Leave empty to skip.")).toBeNull();
  });

  it("#F19 a message without messageKind, via ui:oauth-flow, is a progress status line with a spinner", () => {
    const { container } = render(
      withUiPrimitiveProvider(
        { "ui:oauth-flow": OAuthFlowView },
        <PluginSlot
          flow={{ phase: "waiting", status: { flowId: "f1", provider: "plugin:demo:k", status: "pending", message: "Working" } }}
          onSendInput={async () => {}}
          onCancel={() => {}}
        />,
      ),
    );
    expect(screen.getByTestId("dialog-flow-status").textContent).toContain("Working");
    expect(container.querySelector(".animate-spin")).toBeTruthy();
  });

  it("#F16 (review) device code with a progress message: the single status line shows the message", () => {
    const { container } = renderStatus({
      pending: { kind: "device_code", userCode: "WDJB", verificationUri: "https://a.example/d", expiresInSeconds: 900 },
      message: "Polling for approval…", messageKind: "progress",
    });
    expect(screen.getAllByTestId("dialog-flow-status")).toHaveLength(1);
    expect(screen.getByTestId("dialog-flow-status").textContent).toContain("Polling for approval…");
    expect(screen.getByTestId("dialog-flow-status").textContent).not.toContain("Waiting for authorization");
    expect(container.querySelectorAll(".animate-spin")).toHaveLength(1);
  });

  it("#F16 (review) authUrl + info message: no spinner line; the info is a polite live region", () => {
    const { container } = renderStatus({ authUrl: "https://a.example/auth", message: "Sign in as admin.", messageKind: "info" });
    expect(screen.queryByTestId("dialog-flow-status")).toBeNull();
    expect(container.querySelector(".animate-spin")).toBeNull();
    const info = screen.getByTestId("dialog-flow-info");
    expect(info.textContent).toBe("Sign in as admin.");
    expect(info.getAttribute("role")).toBe("status");
    expect(info.getAttribute("aria-live")).toBe("polite");
  });
});
