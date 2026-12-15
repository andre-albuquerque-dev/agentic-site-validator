# Angular in a production console

Angular errors carry a code such as `NG0500`, and `angular.dev/errors/NG0500` explains each one. Decode the code; production often shortens the message.

| Code | Meaning | What to say |
|---|---|---|
| `NG0100` | An expression changed after change detection checked it | Angular throws it only in development mode, so a development build is deployed |
| `NG0500` | Hydration node mismatch: the client's DOM differs from what the server rendered | Angular's guide names components that change the DOM with native APIs as the most common cause, and invalid HTML as another; libraries that draw into the DOM, such as D3, do it too. `ngSkipHydration` hides the error, and the guide calls it a last-resort workaround: a component that breaks hydration is a bug to fix |
| `NG0501`, `NG0502` | Variants of `NG0500`: sibling nodes, or a node, that hydration expected and did not find | The causes of `NG0500`, plus content rendered conditionally that differs between server and client |
| `NG0505` | Hydration is enabled on the client, but the server response has no hydration data | `provideClientHydration()` is missing from the server configuration |
| `NG0507` | The HTML was altered after server-side rendering | Something between the server and the browser, often a CDN optimization, stripped the comment nodes Angular needs; turn that optimization off |

## Sources

- [Angular error encyclopedia](https://angular.dev/errors), including [NG0500](https://angular.dev/errors/NG0500), [NG0505](https://angular.dev/errors/NG0505) and [NG0507](https://angular.dev/errors/NG0507).
- [Angular hydration guide](https://angular.dev/guide/hydration).
