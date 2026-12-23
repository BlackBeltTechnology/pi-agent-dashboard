import { expect, it } from "vitest";
import { template } from "./helpers/fixture.js";
import { withRepo } from "./helpers/git.js";

it("tracks only files under a ticket's attachments/ (E258)", () => {
  withRepo((repo) => {
    repo.write([[".gitattributes", template("gitattributes")]]);
    const paths = ["tickets/JNG-1/attachments/a.png", "tickets/JNG-1/attachments/sub/b.png", "tickets/JNG-1/ticket.md", "tickets/attachments/x"];
    const filters = repo.git("check-attr", "filter", "--", ...paths).trim().split("\n").map((l) => l.split(": ").at(-1));
    expect(filters).toEqual(["lfs", "lfs", "unspecified", "unspecified"]);
  });
});
