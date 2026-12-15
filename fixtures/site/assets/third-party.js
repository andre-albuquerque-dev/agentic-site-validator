// A third-party widget for the console tests: served from another host, it logs an error.
console.error('Vendor widget: invalid API key');
// And it throws later, from its own script: an uncaught exception that is not the page's.
setTimeout(() => {
  throw new Error('Vendor widget crashed');
}, 0);
