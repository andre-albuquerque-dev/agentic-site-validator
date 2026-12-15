/**
 * Machine measurements for tests: plenty of free memory, an idle CPU and a
 * quiet event loop, so the load of the machine running the tests never decides
 * whether work waits (ADR-0020). Tests about the gates override one reading.
 */
import type { MachineProbes } from '../safety/admission-gate.ts';

export const IDLE_MACHINE: MachineProbes = {
  free: () => 64 * 1024 ** 3,
  cpuPercent: () => 5,
  eventLoopP99Ms: () => 1,
};
