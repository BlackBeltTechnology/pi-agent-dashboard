/**
 * `QuestionPanel` is a lazy chunk. React caches a resolved `lazy()` for the life of
 * the module, so resolving it ONCE per test file (before fake timers are installed)
 * makes every later `openPanel()` render synchronously.
 * See change: add-review-rows-to-question-stack.
 */
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QuestionStackStore } from "../../../lib/questions/question-store.js";
import { QuestionStack } from "../QuestionStack.js";
import { row, session } from "./question-fixtures.js";

export async function warmQuestionPanel(): Promise<void> {
  const store = new QuestionStackStore();
  store.set([row({ id: "warm" })]);
  render(<QuestionStack sessions={[session("s-warm")]} onOpenSession={() => {}} store={store} />);
  fireEvent.click(screen.getByTestId("question-pill"));
  await act(async () => {
    await import("../QuestionPanel.js");
  });
  cleanup();
}
