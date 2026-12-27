// What a worker may use, and review of memory that comes back. See change: add-worker-agent-home-sync.
import { Fix, Issue, type Mock } from "mock-site/kit";
import type { ReactNode } from "react";
import { AccessPage, MissingNotices, ReviewDialog, TasksPage } from "./parts.tsx";

const Stage = ({ h, children }: { h: number; children: ReactNode }) => <div style={{ height: h }} className="relative overflow-y-auto bg-[var(--bg-secondary)]">{children}</div>;
const walk = [
  { say: "A finished worker task", target: "open-review", act: "click" as const, expect: "review-dialog" },
  { say: "memory suggestions", target: "review-list", act: "spot" as const },
];
const mock: Mock = {
  title: "Worker access and returned memory",
  category: "Settings",
  change: "add-worker-agent-home-sync",
  locate: { page: <Stage h={640}><TasksPage proposed /></Stage>, script: walk, phone: { page: <Stage h={760}><TasksPage proposed /></Stage>, script: walk } },
  frames: [
    {
      title: "Access of one worker", width: 760, why: "One switch per question. Everything private is off at first and asks before it is switched on.",
      proposed: <Stage h={620}><AccessPage ring="1" /></Stage>,
      script: [
        { say: "Allow reading memory", target: "grant-memory", act: "click", expect: "grant-confirm" },
        { say: "Confirm", target: "grant-ok", act: "click", unless: '[data-testid="grant-memory"][aria-checked="true"]' },
        { say: "Allow history", target: "grant-history", act: "click", expect: "grant-confirm" },
        { say: "Says what it means", target: "grant-confirm", act: "hover" },
        { say: "Confirm", target: "grant-ok", act: "click", expect: "history-progress" },
        { say: "copying in the background", target: "history-progress", act: "spot" },
      ],
    },
    { title: "Subscription not possible", width: 760, why: "A token is never sent through a tunnel or proxy. The reason stands beside the switch.", proposed: <Stage h={620}><AccessPage tls={false} on={["home", "memory", "propose"]} /></Stage> },
    {
      title: "Task list", width: 860, why: "Built on Settings › Workers. A task with suggestions says so.",
      current: <Stage h={270}><Issue n={3} tip="Nothing comes back" block><TasksPage /></Issue></Stage>, proposed: <Stage h={270}><TasksPage proposed ring="3" /></Stage>,
    },
    {
      title: "Review of returned memory", width: 760, why: "Nothing an agent wrote on a worker is saved by itself. Skills are saved one at a time.",
      proposed: <Stage h={860}><ReviewDialog ring="4" /></Stage>,
      script: [
        { say: "Save all notes", target: "save-notes", act: "click", expect: (d) => /2 left/.test(d.querySelector('[data-testid="review-left"]')?.textContent ?? "") },
        { say: "Save the skill after reading it", target: "save-4", act: "click" },
        { say: "one can't be saved", target: "review-left", act: "spot" },
      ],
    },
    { title: "Memory is in use", width: 760, why: "Suggestions stay open when a local session holds the memory file.", proposed: <Stage h={420}><ReviewDialog busy /></Stage> },
    { title: "What a session was missing", width: 640, why: "A failed sync never stops a session. It says what isn't there.", proposed: <Stage h={230}><div className="p-4"><Fix n={6} tip="Named, with the reason" block><MissingNotices /></Fix></div></Stage> },
    { title: "Phone - review", phone: true, why: "Full text wraps.", proposed: <Stage h={900}><ReviewDialog ring="7" /></Stage> },
  ],
};
export default mock;
