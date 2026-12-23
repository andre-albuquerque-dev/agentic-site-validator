<img src="apps/web/public/logo.svg" alt="" width="88" height="88">

# Agentic Site Validator

**A team of agents that evaluates any public web page and hands you a report card: how well it works, how good it looks, and what to fix first.**

Paste an address. A lead agent studies the page and plans the evaluation, six specialists test it at the same time, and a judge closes two grades from A to F. You get the answer in plain words, in English or Portuguese, with the reason behind every point.

![The home page asks "What grade would your page get?" and shows an example page being corrected](docs/images/home.png)

## Why use it

- **One address, a whole team.** Design, small screens, accessibility, code errors, network, security and speed, in a few minutes.
- **An answer you can act on.** Each problem says what happens to your visitor, how to fix it and how much your grade goes up.
- **Grades with a basis.** 98 criteria, each with its source: an international standard, published research or a recognized industry practice.
- **Good looks count too.** Design has a grade of its own, separate from the technical one.
- **Medals to win.** Bronze, silver and gold for the grades, one for each area without problems and one for progress, each saying what is missing.
- **Private.** It runs on your computer, with no account and no telemetry.
- **Ready to share.** Download the report as PDF or HTML.

The tool grades itself too. This is the report card of its own home page:

![The report card of the tool's own home page, with the design and technical grades side by side](docs/images/report.png)

## Get started

The source is public to read. Running it needs the author's permission ([license](#author-and-license)).

You need [Node.js](https://nodejs.org/) 24.2 or later. Clone the repository and, in its folder, run:

```sh
npm start
```

The first time, it installs what it needs and downloads two browsers (a few hundred MB). Then it opens `http://127.0.0.1:5170/`. Paste an address and choose **Grade this page**. Ctrl+C stops it.

On Windows, the first run also asks the system to install the public certificate authorities that Windows already trusts. They stay on the machine.

<details>
<summary>On Linux</summary>

The browsers need system libraries. On Debian and Ubuntu, after the first `npm start`:

```sh
npx playwright install-deps chromium webkit
```

Ubuntu 23.10 and later also need permission for the browser's sandbox:

```sh
sudo cp scripts/start/chromium.apparmor /etc/apparmor.d/asv-chromium
sudo apparmor_parser -r /etc/apparmor.d/asv-chromium
```

</details>

<details>
<summary>Options</summary>

| Option | What it does |
|---|---|
| `npm start -- --no-open` | Starts without opening the browser |
| `PORT` | Another port, instead of 5170 |
| `ASV_ALLOW_LOCAL=1` | Lets you evaluate addresses on your own machine and network |
| `ASV_CLAUDE=1` | Offers Claude for each evaluation |
| `ASV_DATA_DIR`, `ASV_RETENTION_DAYS`, `ASV_QUOTA_MB` | Where reports are kept, for how many days (30) and up to what size (500) |

</details>

## The team

```mermaid
flowchart LR
  you([You]) -->|address| lead[Lead]
  lead --> team[Six specialists]
  team --> judge[Judge]
  judge --> report([Report card])
```

| Agent | What it does |
|---|---|
| **Lead** | Gets to know the page, decides what is worth testing and coordinates the team |
| **Visual and design** | Looks for what is broken and measures how clear, current and pleasant the page looks |
| **Phones and other screens** | Opens the page on eight screens, from phone to 32-inch monitor |
| **Accessibility and structure** | Checks whether everyone can use the page, assistive technology included |
| **Code errors** | Listens to the errors the page raises while it is used |
| **Network, security and privacy** | Follows what the page requests, protects and shares |
| **Speed** | Measures how long the page takes to appear and to respond |
| **Judge** | Turns what was proved into two grades, by fixed rules |

The team adapts to the page: a store, a news article and a sign-in form do not get the same plan.

### Where AI comes in

The agents plan, test and grade with code, so by default an evaluation uses no AI model, costs nothing and follows the same rules every time.

**Claude is optional.** Turned on, it helps the lead plan, explains causes and fixes, and can give a designer's opinion of the page. The technical grade stays with the code, so a model never decides whether something is broken. When you ask for the designer's opinion, it counts for half of the design grade.

To use it, sign in or set a key, start with `ASV_CLAUDE=1` and choose it in the options of an evaluation. Calls are billed to your Anthropic account:

```sh
ant auth login   # or set ANTHROPIC_API_KEY, ant CLI: https://platform.claude.com/docs/en/cli-sdks-libraries/cli/quickstart
```

## What the evaluation is based on

| Basis | Where it is used |
|---|---|
| ISO/IEC 25010, 25023 and 25040 | What quality means, how to measure it and the stages of an evaluation |
| ISTQB | Testing techniques, and priority by risk |
| WCAG 2.2 | Accessibility |
| Core Web Vitals and Lighthouse | Speed |
| OWASP | Security |
| VisAWI and research on first impressions | Design |

And four rules the team always follows:

1. **Evidence first.** A failure shows where it happened and what was expected.
2. **Check again.** Whenever possible, a failure is reproduced before it counts in full.
3. **Every failure counts.** Critical or small, it lowers the grade.
4. **Say what is not known.** What could not be tested is reported as not evaluated, never guessed.

**What it does not do:** it does not certify a site, replace testing with real people or give legal advice. The design grade is an estimate, and an automated test does not find every problem.

## Safe and private

- It looks, but does not touch: it never submits forms, signs in, buys anything or gets around a block.
- Reports stay on your computer and are deleted after 30 days, unless you change that.
- What looks like personal data is covered before the report is saved, and no image of the page is kept.
- Nothing goes to Claude unless you turn it on. Images of the page go only if you ask for the designer's opinion; the model used for it requires Anthropic to keep the data for 30 days.

More in the [privacy notes](docs/PRIVACY.md), written with Brazil's data protection law (LGPD) in mind.

## Contributing

Ideas and bug reports are welcome as issues, under the [Code of Conduct](CODE_OF_CONDUCT.md). Code from others is not accepted, so the project keeps a single author ([contributing guide](CONTRIBUTING.md)). To report a vulnerability, follow the [security policy](SECURITY.md).

## Author and license

Created and owned by **Andre Albuquerque**. Copyright © 2026. **All rights reserved.**

You may read the source here. To use, copy, modify, distribute or sell it, in whole or in part, you need the author's written permission: see the [LICENSE](LICENSE). Third-party components keep [their own licenses](THIRD-PARTY-NOTICES.md).
