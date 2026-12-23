---
name: forms-audit
description: Audits forms from their markup alone, without typing, submitting or reading values - labels, input types, autocomplete tokens, required fields, grouping, error associations, button types, secure actions and test IDs. Use when the page has forms.
license: Proprietary (see LICENSE)
metadata:
  author: agentic-site-validator
  version: "1.0"
---

# Forms audit

Forms are inspected, never used. No typing, no submitting, no reading of values, including prefilled ones.

## Per field

| Check | Passes when | Reference |
|---|---|---|
| Accessible name | A `label` linked by `for` or wrapping the field, `aria-labelledby` or `aria-label`, with a visible label preferred | WCAG 2.2 SC 3.3.2 and 4.1.2 |
| Placeholder as label | The field has a name other than its placeholder | SC 3.3.2 |
| Type | `email`, `tel`, `url`, `number`, `search` or `date` matches the purpose shown by the label | HTML |
| `autocomplete` | Fields that collect the user's own data carry the matching token, such as `name`, `email`, `tel`, `street-address` or `postal-code` | SC 1.3.5; HTML autofill |
| Required | `required` or `aria-required`, plus a visible indicator | SC 3.3.2 |
| Groups | Radio buttons and checkboxes sit in a `fieldset` with a `legend`, or a named group | SC 1.3.1 |
| Hints and errors | Existing hint and error elements are linked with `aria-describedby` or `aria-errormessage` | SC 3.3.1 |
| Passwords | `autocomplete` is `current-password` or `new-password` | HTML autofill |

## Per form

- It has a submit control with an accessible name.
- Other buttons inside it have `type="button"`. Without a type, a button submits the form.
- Its `action` uses HTTPS. An HTTP action on an HTTPS page sends data in clear text and is `major`, or `critical` when the form has a password field.
- Every field and button has a resilient locator, or gets a suggestion from `testability-selectors`.

## What cannot be checked

Validation messages, submission behavior, server responses and recovery from errors all require submitting. State this in the coverage instead of guessing.

## References

- W3C WAI [Forms tutorial](https://www.w3.org/WAI/tutorials/forms/).
- WHATWG: [Autofill](https://html.spec.whatwg.org/multipage/form-control-infrastructure.html#autofill).
- MDN: [the `autocomplete` attribute](https://developer.mozilla.org/en-US/docs/Web/HTML/Attributes/autocomplete).
- [WCAG 2.2](https://www.w3.org/TR/WCAG22/).
