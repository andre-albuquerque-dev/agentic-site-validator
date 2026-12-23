---
name: semantic-html-aria
description: Semantic HTML and ARIA as browsers and assistive technology read them - how an accessible name is computed, the visible label inside the name, the rules of ARIA use and its common misuses, the ARIA Authoring Practices patterns (disclosure, site navigation, tabs, dialog, carousel) with the roles, states and behavior a run can verify, and landmarks, headings, lists and tables. Use when auditing markup, explaining an accessibility-tree finding, or writing a markup fix.
license: Proprietary (see LICENSE)
metadata:
  author: agentic-site-validator
  version: "1.0"
---

# Semantic HTML and ARIA

axe-core finds many markup defects; this skill explains them, adds the checks a rule engine cannot make alone, such as states that disagree with what is on screen, and gives the markup fix. Native HTML first: the best ARIA fix is often to remove ARIA and use the element that already has the semantics.

## How an accessible name is computed

In order, the first source that yields text wins (Accessible Name and Description Computation 1.2, simplified):

1. `aria-labelledby`: the text of the referenced elements, even when they are hidden;
2. `aria-label`;
3. the host language: `label` for form controls, `alt` for images, `caption` for tables, `legend` for fieldsets, `figcaption` for figures;
4. the content, for roles that take their name from content: buttons, links, headings, tabs, options, menu items, cells;
5. last resorts: `title`, and `placeholder` for inputs. A name from them exists but is weak; a placeholder is never a label (`forms-audit`).

| Signal | Oracle | Result |
|---|---|---|
| A control with no name: an icon-only button, an empty link, an image link without `alt` | WCAG 2.2 SC 4.1.2 | `failed` |
| The visible label is not part of the accessible name, as with a "Buy" button named "Add item 123" by `aria-label` | SC 2.5.3 Label in Name | `failed`: speech users say what they see |
| `aria-label` on a `div` or `span` with no role | ARIA 1.2 prohibits naming the generic role; assistive technology may ignore it | `review`: the name the author meant is lost |
| `aria-labelledby` pointing to an ID that does not exist | Consistency with the page itself | `failed` |

## Rules of ARIA use

| Rule | Signal | Result |
|---|---|---|
| Prefer native elements | `role="button"` on a `div` or `span` | `review`, recommending `button`; `failed` under SC 2.1.1 when it is not focusable (no `tabindex`) |
| Never hide what can be focused | `aria-hidden="true"` on an element in the tab order, or an ancestor of one | `failed` under SC 4.1.2 (axe-core `aria-hidden-focus`) |
| States must match the screen | After opening a classified control: `aria-expanded="false"` while its panel is visible, or `"true"` while hidden | `failed` under SC 4.1.2 |
| Roles need their structure | A `tablist` without `tab` children; `li` outside `ul` or `ol`; `option` outside a `listbox` | `failed` under SC 1.3.1 (axe-core `aria-required-children`, `aria-required-parent`, `listitem`) |
| Roles promise behavior | `role="menu"` or `menubar` on site navigation: the role promises arrow-key navigation over `menuitem` children, which site navigation rarely implements | `review`: the ARIA Authoring Practices use the disclosure pattern for site navigation |

## Patterns: what a run can verify

Keyboard support beyond Escape needs keys the safe action vocabulary does not include; check the markup and the states, and report keyboard behavior as not verified.

| Pattern | Markup to verify | After the safe action |
|---|---|---|
| Disclosure, accordion | A `button` with `aria-expanded`; optionally `aria-controls` pointing to the panel | `aria-expanded` and the panel's visibility change together |
| Site navigation | Lists of links; disclosure buttons for groups; `aria-current="page"` on the current link | Each group opens from its button, not on hover alone (`mobile-browser-quirks`) |
| Tabs | `tablist` holding `tab` elements, each with `aria-selected` and `aria-controls`; each `tabpanel` named by `aria-labelledby` | Exactly one tab selected, and only its panel visible |
| Dialog | `dialog` element or `role="dialog"`, `aria-modal="true"` when modal, a name from its title | Focus moves into the dialog; Escape closes it and focus returns to the control that opened it. A missing name is `failed` (SC 4.1.2); focus left behind is `review` |
| Carousel | A named container, slides as `role="group"` with `aria-roledescription="slide"` and labels such as "2 of 5", named previous and next buttons | A rotating carousel has a pause control (SC 2.2.2 when it moves for more than 5 s) |
| Combobox | `search-testing` covers the search combobox | |

## Structure

| Signal | Oracle | Result |
|---|---|---|
| No `main` landmark, or more than one | Best practice (axe-core `landmark-one-main`) | `review` |
| Several `nav` landmarks without names | ARIA Authoring Practices: landmarks of the same type need distinct names, or they cannot be told apart | `review` |
| Content outside any landmark | Best practice (axe-core `region`) | `review` |
| Skipped heading levels, several `h1` | Best practice; WCAG fails it only when the structure misrepresents the content | `review` |
| Empty headings | Best practice (axe-core `empty-heading`): a heading that heads nothing still appears in the outline | `review` |
| Data tables without `th`, or with headers not associated | SC 1.3.1, failure technique F91 | `failed` |
| Layout tables exposed as data tables | Best practice: `role="presentation"` | `review` |

## False positives

- Elements hidden with `display: none`, `visibility: hidden` or the `hidden` attribute are not in the accessibility tree; do not judge their names.
- Open shadow roots are inspected; closed shadow roots cannot be. Report them as a limit, not a defect.
- `title` and `placeholder` names exist: report a weak name as `review`, not as a missing one.

## References

- W3C: [WAI-ARIA 1.2](https://www.w3.org/TR/wai-aria-1.2/), [Accessible Name and Description Computation 1.2](https://www.w3.org/TR/accname-1.2/), [HTML Accessibility API Mappings](https://www.w3.org/TR/html-aam-1.0/) and [ARIA in HTML](https://www.w3.org/TR/html-aria/).
- [ARIA Authoring Practices Guide](https://www.w3.org/WAI/ARIA/apg/patterns/), including the [disclosure navigation menu example](https://www.w3.org/WAI/ARIA/apg/patterns/disclosure/examples/disclosure-navigation/).
- [WCAG 2.2](https://www.w3.org/TR/WCAG22/): SC 1.3.1, 2.1.1, 2.2.2, 2.4.1, 2.5.3 and 4.1.2; Understanding [Label in Name](https://www.w3.org/WAI/WCAG22/Understanding/label-in-name.html).
- [axe-core rule descriptions](https://github.com/dequelabs/axe-core/blob/develop/doc/rule-descriptions.md).
