/** Who writes (design A2, spec "Identity of a write"). */
import { strings } from "../format/config.js";
import { comparable } from "../format/frontmatter.js";
import { nfc } from "../format/helpers.js";
import { isObject } from "../format/schemas.js";
import { isSessionId } from "../format/shapes.js";
import { TicketError, usage } from "./errors.js";
import { checkName, checkOptions } from "./guards.js";
import type { Operation } from "./operation.js";
import type { Rules } from "./repo.js";

export interface Writer {
  person: string;
  /** The person, or the session acting for them. */
  actor: string;
}

const noIdentity = (message: string): TicketError => new TicketError("no-identity", message);

export function peopleOf({ config }: Pick<Rules, "config">): Map<string, string[]> {
  const people = isObject(config.people) ? config.people : {};
  return new Map(Object.entries(people).map(([name, aliases]) => [nfc(name), strings(aliases)]));
}

/** The canonical name of a person: itself, or the entry that has it as an alias. */
export function canonicalPerson(people: ReadonlyMap<string, string[]>, name: string): string | undefined {
  const wanted = nfc(name);
  if (people.has(wanted)) return wanted;
  return [...people].find(([, aliases]) => aliases.includes(wanted))?.[0];
}

export async function resolveWriter(op: Operation, rules: Rules): Promise<Writer> {
  const { identity } = op.tree.options;
  if (identity === undefined || identity === null) throw noIdentity("a write needs an identity");
  checkOptions(identity, ["person", "login", "sessionId"], "identity");
  const { person: explicit, login, sessionId } = identity;
  if (sessionId !== undefined && (typeof sessionId !== "string" || !isSessionId(sessionId))) throw usage("`sessionId` must be a lowercase UUID");
  const people = peopleOf(rules);
  if (explicit !== undefined) {
    const person = checkName(explicit, "`person`");
    if (!people.has(person) && !strings(rules.config.bots).includes(person)) {
      throw new TicketError("unknown-value", `\`${person}\` is no name in \`people\` or \`bots\` of config.yaml`, { value: person });
    }
    return { person, actor: person };
  }
  const user = login === undefined || login === "" ? undefined : checkName(login, "`login`");
  let person = user && canonicalPerson(people, user);
  if (!person) {
    const gitName = op.isGit ? ((await op.gitValue(["config", "--get", "user.name"])) ?? "").trim() : "";
    person = gitName ? canonicalPerson(people, gitName) : undefined;
    if (!person) {
      person = comparable(gitName || user || "");
      if (person === "") throw noIdentity("neither the login name nor the git user name is set");
      if (person.includes("@")) throw noIdentity(`\`${person}\` is an email address; add it as an alias in \`people\` of config.yaml`);
      op.warn({ code: "person-unverified", message: `\`${person}\` is not in \`people\` of config.yaml`, person });
    }
  }
  return { person, actor: sessionId ?? person };
}
