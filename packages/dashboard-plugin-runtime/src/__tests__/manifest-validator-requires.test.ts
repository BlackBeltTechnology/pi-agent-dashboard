/**
 * Tests for manifest.requires validation.
 * See change: add-plugin-activation-ui.
 */
import { describe, expect, it } from "vitest";
import { ManifestValidationError, validateManifest } from "../manifest-validator.js";

const base = { id: "x", displayName: "X", claims: [] };

describe("manifest validator — requires", () => {
  it("accepts manifests without a requires field", () => {
    const m = validateManifest(base);
    expect(m.requires).toBeUndefined();
  });

  it("accepts valid requires shape", () => {
    const m = validateManifest({
      ...base,
      requires: {
        piExtensions: ["pi-web-access"],
        binaries: ["zrok"],
        services: ["model-proxy"],
      },
    });
    expect(m.requires).toEqual({
      piExtensions: ["pi-web-access"],
      binaries: ["zrok"],
      services: ["model-proxy"],
    });
  });

  it("accepts partial requires (only one field present)", () => {
    const m = validateManifest({ ...base, requires: { binaries: ["zrok"] } });
    expect(m.requires).toEqual({ binaries: ["zrok"] });
  });

  it("accepts the paths category (literal + ${configKey})", () => {
    // see change: add-apple-tools-imcp-plugin
    const m = validateManifest({
      ...base,
      requires: { paths: ["${imcpServerPath}", "/Applications/iMCP.app/Contents/MacOS/imcp-server"] },
    });
    expect(m.requires).toEqual({
      paths: ["${imcpServerPath}", "/Applications/iMCP.app/Contents/MacOS/imcp-server"],
    });
  });

  it("rejects a non-array paths field and duplicate path entries", () => {
    expect(() => validateManifest({ ...base, requires: { paths: "/x" } })).toThrow(
      ManifestValidationError,
    );
    expect(() => validateManifest({ ...base, requires: { paths: ["/x", "/x"] } })).toThrow(
      /duplicate/,
    );
  });

  it("rejects non-object requires", () => {
    expect(() => validateManifest({ ...base, requires: "yes" })).toThrow(ManifestValidationError);
    expect(() => validateManifest({ ...base, requires: [] })).toThrow(ManifestValidationError);
  });

  it("rejects non-array field", () => {
    expect(() => validateManifest({ ...base, requires: { binaries: "zrok" } })).toThrow(
      ManifestValidationError,
    );
  });

  it("rejects empty-string entries", () => {
    expect(() => validateManifest({ ...base, requires: { binaries: [""] } })).toThrow(
      ManifestValidationError,
    );
    expect(() => validateManifest({ ...base, requires: { binaries: [" "] } })).toThrow(
      ManifestValidationError,
    );
  });

  it("rejects non-string entries", () => {
    expect(() => validateManifest({ ...base, requires: { binaries: [42] } })).toThrow(
      ManifestValidationError,
    );
  });

  it("rejects duplicate entries", () => {
    expect(() =>
      validateManifest({
        ...base,
        requires: { piExtensions: ["a", "a"] },
      }),
    ).toThrow(/duplicate/);
  });
});

describe("manifest validator — requires.platforms and manifest platforms", () => {
  // See change: add-platform-scoped-plugin-requirements.
  it("accepts valid nested per-OS entries", () => {
    const m = validateManifest({
      ...base,
      requires: {
        binaries: ["git"],
        platforms: {
          darwin: { binaries: ["pmset"], paths: ["/etc/sudoers.d/pi-bag-mode"] },
          linux: { binaries: ["systemd-inhibit", "loginctl"] },
        },
      },
    });
    expect(m.requires).toEqual({
      binaries: ["git"],
      platforms: {
        darwin: { binaries: ["pmset"], paths: ["/etc/sudoers.d/pi-bag-mode"] },
        linux: { binaries: ["systemd-inhibit", "loginctl"] },
      },
    });
  });

  it("accepts a requires made only of platforms", () => {
    const m = validateManifest({ ...base, requires: { platforms: { win32: { binaries: ["pwsh"] } } } });
    expect(m.requires?.platforms?.win32).toEqual({ binaries: ["pwsh"] });
  });

  it("rejects an unknown OS key naming requires.platforms.<key>", () => {
    expect(() =>
      validateManifest({ ...base, requires: { platforms: { macos: { binaries: ["pmset"] } } } }),
    ).toThrow(/requires\.platforms\.macos/);
    expect(() =>
      validateManifest({ ...base, requires: { platforms: { macos: { binaries: ["pmset"] } } } }),
    ).toThrow(ManifestValidationError);
  });

  it("rejects a nested platforms inside an OS entry", () => {
    expect(() =>
      validateManifest({
        ...base,
        requires: { platforms: { linux: { platforms: { linux: { binaries: ["x"] } } } } },
      }),
    ).toThrow(ManifestValidationError);
  });

  it("rejects a non-object platforms and a non-object OS entry", () => {
    expect(() => validateManifest({ ...base, requires: { platforms: [] } })).toThrow(ManifestValidationError);
    expect(() => validateManifest({ ...base, requires: { platforms: "linux" } })).toThrow(ManifestValidationError);
    expect(() => validateManifest({ ...base, requires: { platforms: { linux: "x" } } })).toThrow(
      ManifestValidationError,
    );
  });

  it("applies the same per-field checks to an OS entry", () => {
    expect(() =>
      validateManifest({ ...base, requires: { platforms: { linux: { binaries: [""] } } } }),
    ).toThrow(ManifestValidationError);
    expect(() =>
      validateManifest({ ...base, requires: { platforms: { linux: { binaries: ["a", "a"] } } } }),
    ).toThrow(/duplicate/);
    expect(() =>
      validateManifest({ ...base, requires: { platforms: { linux: { piExtensionVersions: { a: "nope" } } } } }),
    ).toThrow(ManifestValidationError);
  });

  it("rejects a piExtensionVersions key whose range differs between base and an OS entry", () => {
    expect(() =>
      validateManifest({
        ...base,
        requires: {
          piExtensionVersions: { a: ">=1.0.0" },
          platforms: { linux: { piExtensionVersions: { a: ">=2.0.0" } } },
        },
      }),
    ).toThrow(/piExtensionVersions/);
  });

  it("accepts the same piExtensionVersions range in base and an OS entry", () => {
    const m = validateManifest({
      ...base,
      requires: {
        piExtensionVersions: { a: ">=1.0.0" },
        platforms: { linux: { piExtensionVersions: { a: ">=1.0.0" } } },
      },
    });
    expect(m.requires?.platforms?.linux?.piExtensionVersions).toEqual({ a: ">=1.0.0" });
  });

  it("accepts a manifest platforms array", () => {
    expect(validateManifest({ ...base, platforms: ["darwin", "linux"] }).platforms).toEqual(["darwin", "linux"]);
  });

  it("rejects an empty, duplicate, unknown or non-array manifest platforms", () => {
    expect(() => validateManifest({ ...base, platforms: [] })).toThrow(ManifestValidationError);
    expect(() => validateManifest({ ...base, platforms: ["linux", "linux"] })).toThrow(/duplicate/);
    expect(() => validateManifest({ ...base, platforms: ["macos"] })).toThrow(/platforms/);
    expect(() => validateManifest({ ...base, platforms: "linux" })).toThrow(ManifestValidationError);
  });

  it("leaves platforms undefined when omitted", () => {
    expect(validateManifest(base).platforms).toBeUndefined();
  });
});

describe("manifest validator — dependsOn", () => {
  it("accepts manifests without dependsOn", () => {
    expect(validateManifest(base).dependsOn).toBeUndefined();
  });

  it("accepts a valid dependsOn array", () => {
    const m = validateManifest({ ...base, dependsOn: ["a", "b"] });
    expect(m.dependsOn).toEqual(["a", "b"]);
  });

  it("rejects non-array dependsOn", () => {
    expect(() => validateManifest({ ...base, dependsOn: "a" })).toThrow(ManifestValidationError);
  });

  it("rejects empty-string entries", () => {
    expect(() => validateManifest({ ...base, dependsOn: [""] })).toThrow(ManifestValidationError);
    expect(() => validateManifest({ ...base, dependsOn: [" "] })).toThrow(ManifestValidationError);
  });

  it("rejects non-string entries", () => {
    expect(() => validateManifest({ ...base, dependsOn: [42] })).toThrow(ManifestValidationError);
  });

  it("rejects self-reference", () => {
    expect(() => validateManifest({ ...base, dependsOn: ["x"] })).toThrow(/self-reference/);
  });

  it("rejects duplicates", () => {
    expect(() => validateManifest({ ...base, dependsOn: ["a", "a"] })).toThrow(/duplicate/);
  });
});

describe("manifest validator — requires.piExtensionVersions (E37)", () => {
  const NAME = "@blackbelt-technology/pi-dashboard-subagents";

  it("accepts a valid semver range map", () => {
    const m = validateManifest({ ...base, requires: { piExtensions: [NAME], piExtensionVersions: { [NAME]: ">=0.7.0" } } });
    expect(m.requires).toEqual({ piExtensions: [NAME], piExtensionVersions: { [NAME]: ">=0.7.0" } });
  });

  it("rejects an invalid range", () => {
    expect(() => validateManifest({ ...base, requires: { piExtensionVersions: { x: "not-a-range" } } })).toThrow(
      ManifestValidationError,
    );
  });

  it("rejects an empty name, non-string range, and non-object map", () => {
    expect(() => validateManifest({ ...base, requires: { piExtensionVersions: { "": ">=1.0.0" } } })).toThrow(
      ManifestValidationError,
    );
    expect(() => validateManifest({ ...base, requires: { piExtensionVersions: { x: 1 } } })).toThrow(
      ManifestValidationError,
    );
    expect(() => validateManifest({ ...base, requires: { piExtensionVersions: [">=1.0.0"] } })).toThrow(
      ManifestValidationError,
    );
  });
});
