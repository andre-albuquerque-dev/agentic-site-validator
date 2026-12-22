# ADR-0020: New work starts only when the machine can take it

- **Status:** Accepted
- **Date:** 2026-12-14
- **Builds on:** [ADR-0015](0015-agent-scheduling-by-concurrency-mode.md) (scheduling), [ADR-0017](0017-capacity-escalation-after-limit-failures.md) (capacity), [ADR-0018](0018-capture-once-analyze-many.md) (captures)
- **Amended by:** [ADR-0042](0042-every-failure-lowers-the-grade.md): one more gate, the memory ceiling of the tool's own process, with its step `capacity.ceiling`

## Context

The tool runs on the user's own machine, next to everything else they have open. Fixed limits bound a run: three agents at once, four browser contexts, a memory ceiling for this process. Fixed limits cannot see the machine. On a laptop with four cores, four contexts rendering at once and an analyzer parsing a large DOM make every page load slower, timeouts fire, ADR-0017 raises the budgets by 30%, and the run gets longer while the machine stays overloaded.

The event loop matters most. The egress proxy runs in the engine's process (ADR-0016), so every byte a browser receives waits for that event loop. A long synchronous analysis there delays every page load of the run.

New agents and browser contexts already wait while the machine has less than 1 GiB of free memory, unless nothing else is running. This ADR records that rule and extends it to CPU.

## Decision

### 1. Admission gates

New work (an agent, a browser context, a capture, a CPU-heavy analyzer) starts only when every gate admits it:

| Gate | Admits when | Measured with |
|---|---|---|
| Memory | Free memory ≥ 1 GiB | `os.freemem()`, polled every 250 ms while waiting |
| Event loop | p99 delay over the last second ≤ 100 ms | `perf_hooks.monitorEventLoopDelay` |
| CPU | Machine-wide use over the last 2 s ≤ 90% | Deltas of `os.cpus()` times; load average is always 0 on Windows |
| Slots | A slot of its kind is free: 3 agents, 4 browser contexts, 2 loads of the target ([ADR-0018](0018-capture-once-analyze-many.md)) | Semaphores |

- **Progress is guaranteed.** A gate always admits work when nothing else of that kind is running, so a busy machine slows a run down but never stalls it. Each admission is checked and counted in the same turn of the event loop, so two waiting tasks cannot both take the last place.
- **Waiting is visible.** A wait longer than one poll is a step: `capacity.memory`, `capacity.cpu` or `capacity.event-loop`, with the measured value and the threshold.
- **The run's signal reaches every gate.** A cancelled run, or one that reaches its deadline, stops waiting work at once, and that work never starts.

### 2. Fair shares

- An agent holds at most two browser contexts at once (`responsive` and `visual`) or one (every other agent), so one agent cannot take every slot.
- Analyzers that take noticeable CPU, such as image analysis or a large snapshot, run in worker threads, at most `min(2, cores − 1)`, so the proxy's event loop stays free. The event-loop gate catches what slips through.

### 3. The exclusive phase is quiet

When `performance` runs, no capture, analyzer or other browser work runs, so nothing else on the tool's side distorts its measurements. Claude calls may continue: they wait on the network, not on the CPU.

### 4. Concurrency never grows

The gates only delay work. No signal raises the number of agents, contexts or loads in parallel, as ADR-0017 already decided: on a machine that is the bottleneck, more parallel work makes every task slower.

## Alternatives considered

- **Fixed limits only.** They are right for one machine and wrong for the rest. Rejected.
- **Tune the limits at startup from the core count and total memory.** The machine's load changes during a run, when the user opens a video call, for example. Rejected; the gates measure while the run goes.
- **Load average.** It is always 0 on Windows, where `os.loadavg()` is not implemented. Rejected.
- **Grow concurrency when the machine is idle.** Faster on a powerful machine, but it couples the run's speed to background load and makes two runs of the same page less comparable. Rejected.

## Consequences

- A run on a busy machine takes longer, and says why in its steps, instead of failing with `inconclusive` results caused by timeouts.
- The memory gate already shipped; stage 4d adds the CPU and event-loop gates, the per-agent context shares and the worker threads, with tests that inject the measurements.
- Measurements taken during a run are more stable, because the tool keeps its own load from changing them.
