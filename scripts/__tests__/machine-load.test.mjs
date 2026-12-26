/**
 * Machine load: parsers and the overload rule (change: prevent-flaky-tests, test-plan E1-E4).
 */
import { describe, expect, it } from "vitest";
import {
  cpuBusyPercent,
  overloadReasons,
  parseDarwinPressure,
  parseLinuxPressure,
  parseProcessTable,
  usedOutside,
} from "../lib/machine-load.mjs";

const CORES = 18;
const calm = { cpuBusy: 10, memoryLevel: null, memoryPressure: null, cpuPressure: null, coresOutside: null, timerLateMs: 0 };
const overloaded = (values) => overloadReasons({ ...calm, ...values }, CORES).length > 0;

describe("overload rule", () => {
  it.each([
    ["memoryPressure", [9.9, 10, 10.1]],
    ["cpuPressure", [59.9, 60, 60.1]],
    ["memoryLevel", [1, 2, 4]],
    ["timerLateMs", [499, 500, 501]],
    ["coresOutside", [4.4, 4.5, 4.6]],
  ])("E1/E2: %s is overloaded at its limit and above, not below", (key, values) => {
    expect(values.map((v) => overloaded({ [key]: v }))).toEqual([false, true, true]);
  });

  it("E3: a busy CPU alone is not an overload", () => {
    expect(overloaded({ cpuBusy: 100, memoryLevel: 1, memoryPressure: 9, cpuPressure: 59, coresOutside: 4, timerLateMs: 20 })).toBe(false);
  });

  it("names the value that was too high", () => {
    expect(overloadReasons({ ...calm, memoryPressure: 12.5, timerLateMs: 900 }, CORES)).toEqual([
      "memory pressure 12.5%",
      "timer 900 ms late",
    ]);
  });
});

describe("E4: parsers give the recorded numbers, or null, never 0", () => {
  const PSI = "some avg10=1.53 avg60=0.87 avg300=0.41 total=58761459\nfull avg10=0.12 avg60=0.10 avg300=0.05 total=1000\n";
  const BAD = [undefined, null, "", "garbage", "some avg10= avg60=1", "some avg10=x avg60=1"];

  it("/proc/pressure", () => {
    expect(parseLinuxPressure(PSI)).toBe(1.53);
    expect(BAD.map(parseLinuxPressure)).toEqual(BAD.map(() => null));
  });

  it("sysctl kern.memorystatus_vm_pressure_level", () => {
    expect(["1\n", "2\n", "4\n"].map(parseDarwinPressure)).toEqual([1, 2, 4]);
    expect([...BAD, "0", "3", "-1"].map(parseDarwinPressure)).toEqual([...BAD, "0", "3", "-1"].map(() => null));
  });

  it("ps", () => {
    const PS = "    1     0     1   0.5\n  501     1   501 250.0\n  502   501   502  12,5\n  900     1   900  99.9\n";
    expect(parseProcessTable(PS)).toEqual([
      { pid: 1, ppid: 0, pgid: 1, cpu: 0.5 },
      { pid: 501, ppid: 1, pgid: 501, cpu: 250 },
      { pid: 502, ppid: 501, pgid: 502, cpu: 12.5 },
      { pid: 900, ppid: 1, pgid: 900, cpu: 99.9 },
    ]);
    expect([undefined, null, "", "garbage", "1 2"].map(parseProcessTable)).toEqual([null, null, null, null, null]);
  });
});

describe("CPU use", () => {
  it("counts only the cores used outside the test run and its descendants", () => {
    const rows = [
      { pid: 1, ppid: 0, pgid: 1, cpu: 0 },
      { pid: 501, ppid: 1, pgid: 501, cpu: 250 },
      { pid: 502, ppid: 501, pgid: 502, cpu: 100 },
      { pid: 900, ppid: 1, pgid: 900, cpu: 150 },
    ];
    expect(usedOutside(rows, 501)).toBe(1.5);
    expect(usedOutside(null, 501)).toBeNull();
  });

  it("is the busy share between two os.cpus() readings", () => {
    const at = (user, idle) => [{ times: { user, nice: 0, sys: 0, irq: 0, idle } }];
    expect(cpuBusyPercent(at(0, 0), at(80, 20))).toBe(80);
    expect(cpuBusyPercent(at(5, 5), at(5, 5))).toBeNull();
  });
});
