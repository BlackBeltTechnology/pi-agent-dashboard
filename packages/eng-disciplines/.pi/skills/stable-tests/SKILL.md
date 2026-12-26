---
name: stable-tests
description: 'Write tests whose result does not depend on machine speed or on other tests. Use when writing or changing a test that waits, polls, sleeps or uses timers, starts a process, touches real files or ports, or runs in parallel. Triggers: "write a test for this background job", "test this async code", "wait for", "fake timers", "avoid a flaky test". For a test that already fails now and then, use systematic-debugging.'
license: MIT
compatibility: "Any test runner; the examples use TypeScript with vitest-style syntax."
metadata:
  author: robson
  version: "1.0"
---

# Stable Tests

A test must give the same result on an idle laptop and on an overloaded CI machine. Assume that every
process, timer and file operation can take a hundred times longer than on your machine, and that other tests
run at the same moment.

**Existing failure?** This skill is for writing tests. If a test is already flaky, find the root cause with
`systematic-debugging` first, then come back for the repair.

## Before you write the test

For each thing that happens later, name two things:

1. **The signal**: the state, event, output line or file that shows it has happened.
2. **The limit**: how long the test waits for the signal before it fails with a clear message.

If the code offers no signal, add one to the code (return the promise, emit an event, write the output last).
Do not replace a missing signal with time.

## The eight causes

### 1. Fixed waits

Wait for the outcome, with an explicit limit well below the test timeout. A number of event-loop turns
(`setImmediate`, `await Promise.resolve()`) is a fixed wait too.

```ts
// Wrong: 200 ms is enough until the machine is busy
startJob();
await sleep(200);
expect(store.status).toBe("done");

// Right: as fast as possible, as patient as needed; the limit is explicit
startJob();
await vi.waitFor(() => expect(store.status).toBe("done"), { timeout: 10_000 });
```

If a promise or event for the outcome exists, await that instead of polling.

### 2. Proving that something did not happen

After a sleep, "nothing happened" only means "not yet". Trigger a later event that must come after the
unwanted one, wait for that, then check.

```ts
// Wrong: passes when the unwanted message is merely slow
send(ignored);
await sleep(100);
expect(received).toEqual([]);

// Right: messages keep their order, so the marker proves the first one was dropped
send(ignored);
send(marker);
await vi.waitFor(() => expect(received).toContain(marker), { timeout: 10_000 });
expect(received).toEqual([marker]);
```

### 3. Fake clock with real I/O

A fake clock moves timers, not the disk, the network or other processes. Advancing it does not finish a real
write. Pass the clock into the code under test, or wait for the real I/O before and after advancing.

```ts
// Wrong: the flush timer fires, but the real write is still under way
vi.useFakeTimers();
queue.push(item);
vi.advanceTimersByTime(1000);
expect(readFileSync(file, "utf8")).toContain("item");

// Right: advance the clock, then wait for the I/O it started
vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
queue.push(item);
await vi.advanceTimersByTimeAsync(1000);
await queue.idle();
expect(readFileSync(file, "utf8")).toContain("item");
```

### 4. Process exit and output

`exit` says that the process ended, not that its output has arrived. Wait for `close`. In the child, let the
output drain: set the exit code instead of exiting at once.

```ts
// Wrong: the last output can be missing
child.on("exit", () => expect(output).toContain("done"));

// Right
const [code] = await once(child, "close");
expect(code).toBe(0);
expect(output).toContain("done");
```

### 5. Ready signals that come too early

Signal "ready" after the state is reached, never before or beside it. In the test, wait for that signal, not
for the process to exist.

```ts
// Wrong: prints before the server accepts connections
console.log("ready");
server.listen(port);

// Right
server.listen(port, () => console.log("ready"));
```

The same holds for a file used as a signal: write it under another name and rename it when it is complete.

### 6. Cleanup while writes are pending

Stop the writer and wait until it has finished, then delete its folder. Otherwise the delete fails, or the
writer creates the folder again.

```ts
// Wrong
afterEach(() => rmSync(dir, { recursive: true }));

// Right
afterEach(async () => {
  await store.close(); // resolves after the last write
  rmSync(dir, { recursive: true, force: true });
});
```

Processes started by the test are writers too: end them, and wait for `close`.

### 7. Shared files and ports

Each test gets its own temporary folder and lets the system choose the port. Restore changed environment
variables and globals. A fixed name works until two tests, or two checkouts, run at once.

```ts
// Wrong
server.listen(4000);
writeFileSync("/tmp/test-config.json", config);

// Right
await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
const { port } = server.address() as AddressInfo;
const dir = mkdtempSync(join(tmpdir(), "config-"));
```

### 8. Speed and memory limits

A limit on time or memory measures the machine as much as the code. Test the reason instead (number of calls,
queries or renders), and put real measurements in a performance lane that does not block a merge.

```ts
// Wrong: fails on a busy machine
const start = performance.now();
render(list);
expect(performance.now() - start).toBeLessThan(50);

// Right: what makes it fast, not how fast it was
render(list);
expect(renderedRows).toBeLessThanOrEqual(visibleRows + overscan);
```

## Not a fix

A longer test timeout, a retry or a skip is not a fix. Each one hides the cause and leaves the test, or the
product, wrong. Raising the limit of a wait is right only when the signal is correct and the limit was too
close to normal behaviour.

A test that fails only under load may have found a real race in the product. Check the product code before
you change the test.

## Checklist

- [ ] No sleep and no counted event-loop turns before a check.
- [ ] Every wait names its signal and has an explicit limit, well below the test timeout.
- [ ] Every "did not happen" check comes after a later event.
- [ ] No fake clock across real I/O without waiting for that I/O.
- [ ] Child processes: wait for `close`, and all of them end with the test, also when it fails.
- [ ] Own temporary folder, port 0, environment restored; writers stopped before their folder is deleted.
- [ ] No time or memory limit in a test that blocks a merge.
- [ ] The test fails when the behaviour is broken: break the code once and look.
- [ ] Run repeatedly under load: 10 times in a row while other processes keep every CPU core busy. If the project
      has a stress command, use it. One failure means the test is not finished.
