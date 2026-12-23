/** `note` (spec "Comments", "Configured note themes"). */
import { isObject } from "../format/schemas.js";
import { themeKey } from "../format/themes.js";
import { TicketError, usage } from "./errors.js";
import { checkBody, checkKey, checkNames, checkOptions } from "./guards.js";
import type { Operation } from "./operation.js";
import type { NoteOptions, NoteResult } from "./types.js";
import { write } from "./write.js";

export async function note(op: Operation, key: string, text: string, options: NoteOptions = {}): Promise<NoteResult> {
  checkKey(key);
  checkOptions(options, ["themes"], "note");
  const body = checkBody(text, "the comment");
  if (body.trim() === "") throw usage("the comment is empty");
  const given = checkNames(options.themes ?? [], "`themes`");
  return write(
    op,
    async (tx) => {
      const configured = Array.isArray(tx.rules.config.comment_themes) ? tx.rules.config.comment_themes.filter(isObject).map((t) => String(t.theme)) : [];
      const themes = given.map((theme) => {
        const found = configured.find((c) => themeKey(c) === themeKey(theme));
        if (found === undefined) throw new TicketError("unknown-value", `the theme \`${theme}\` is not in \`comment_themes\` of config.yaml`, { value: theme });
        return found;
      });
      const id = tx.folder(key).addComment(tx.writer.person, body, themes);
      await tx.commit();
      return { id, ticket: tx.summary(key), warnings: op.warnings };
    },
    ["theme-pattern"],
  );
}
