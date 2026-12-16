// A third-party widget for the network tests: it runs for 120 ms at once.
setTimeout(() => {
  const start = globalThis.performance.now();
  while (globalThis.performance.now() - start < 120) {
    // Busy: the main thread is held.
  }
}, 50);
