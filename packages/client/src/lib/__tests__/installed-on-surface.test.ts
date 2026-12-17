import { describe, expect, it } from "vitest";
import { isInstalledOnSurface, visibleInstalledRows } from "../package/installed-list-helpers.js";

const npm = (n: string) => ({ source: `npm:${n}` });

describe("isInstalledOnSurface", () => {
	it("E1: exact npm name", () => {
		expect(isInstalledOnSurface(npm("pi-web-access"), [{ source: "npm:pi-web-access" }])).toBe(true);
	});
	it("E2: version suffix ignored", () => {
		expect(isInstalledOnSurface(npm("pi-web-access"), [{ source: "npm:pi-web-access@1.2.0" }])).toBe(true);
	});
	it("E3: local checkout matched by packageName", () => {
		const rows = [{ source: "/Users/me/repo/packages/kb-extension", packageName: "@blackbelt-technology/pi-dashboard-kb-extension" }];
		expect(isInstalledOnSurface(npm("@blackbelt-technology/pi-dashboard-kb-extension"), rows)).toBe(true);
	});
	it("E4: unrelated packageName does not match basename", () => {
		expect(isInstalledOnSurface(npm("foo-ext"), [{ source: "/x/foo-ext", packageName: "bar-ext" }])).toBe(false);
	});
	it("E5: git row without packageName does not match scoped npm name", () => {
		expect(isInstalledOnSurface(npm("@scope/utils"), [{ source: "git:github.com/a/utils" }])).toBe(false);
	});
	it("E6: dashboard-managed rows are excluded via visibleInstalledRows", () => {
		const rows = visibleInstalledRows([{ source: "/x/foo-ext", packageName: "foo-ext", dashboardManaged: true }]);
		expect(isInstalledOnSurface(npm("foo-ext"), rows)).toBe(false);
	});
	it("E7: recommended global scope hides", () => {
		expect(isInstalledOnSurface({ source: "npm:pi-flows", rec: { installed: { scope: "global" } } }, [])).toBe(true);
	});
	it("E8: recommended local scope does not hide", () => {
		expect(isInstalledOnSurface({ source: "npm:pi-flows", rec: { installed: { scope: "local" } } }, [])).toBe(false);
	});
});
