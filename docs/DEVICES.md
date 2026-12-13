# Device matrix

The `responsive` agent checks every page on the eight profiles below. Each profile sets the viewport, the device pixel ratio (DPR), touch support and the browser engine. This page records where each value comes from, so anyone can check or update it.

Snapshot: 2026-12-13.

## Profiles

| ID | Device | Viewport (CSS px) | DPR | Engine | Touch | Based on |
|---|---|---|---|---|---|---|
| `galaxy-s25` | Samsung Galaxy S25 | 360 × 780 | 3 | Chromium | Yes | Playwright `Galaxy S24` descriptor (same screen) |
| `galaxy-s25-ultra` | Samsung Galaxy S25 Ultra | 412 × 891 | 3.5 | Chromium | Yes | Playwright `Galaxy S24` descriptor, with viewport and DPR changed |
| `ipad-air-5` | Apple iPad Air (5th generation) | 820 × 1180 | 2 | WebKit | Yes | Playwright `iPad (gen 11)` descriptor, with viewport and DPR changed |
| `iphone-17` | Apple iPhone 17 | 402 × 681 | 3 | WebKit | Yes | Playwright `iPhone 17` descriptor |
| `iphone-16-pro-max` | Apple iPhone 16 Pro Max | 440 × 763 | 3 | WebKit | Yes | Playwright `iPhone 16 Pro Max` descriptor |
| `desktop-19` | 19" monitor | 1366 × 768 | 1 | Chromium | No | Playwright `Desktop Chrome` descriptor, with viewport changed |
| `desktop-24` | 24" monitor | 1920 × 1080 | 1 | Chromium | No | Playwright `Desktop Chrome` descriptor, with viewport changed |
| `desktop-32` | 32" monitor | 2560 × 1440 | 1 | Chromium | No | Playwright `Desktop Chrome` descriptor, with viewport changed |

All profiles are portrait for phones and tablets and landscape for monitors. Profiles live in one typed module, so changing a value is a one-line change with a test.

## Sources

### Phones and tablet

| Device | Physical resolution | How the CSS viewport is derived | Sources |
|---|---|---|---|
| Galaxy S25 | 1080 × 2340 | 1080 ÷ 3 = 360 and 2340 ÷ 3 = 780. Same values as Playwright's `Galaxy S24` descriptor, which has the same resolution. | [yesviz: Galaxy S25](https://yesviz.com/devices/samsung-s25/), [whatismyscreensize](https://whatismyscreensize.com/), [Playwright device registry](https://github.com/microsoft/playwright/blob/main/packages/isomorphic/deviceDescriptorsSource.json) |
| Galaxy S25 Ultra | 1440 × 3120 | 1440 ÷ 3.5 ≈ 412 and 3120 ÷ 3.5 ≈ 891. The DPR of 3.5 matches Chrome DevTools' profile for the Galaxy S20 Ultra (412 × 915 at 3.5), which has a panel of the same width. | [yesviz: Galaxy S25 Ultra](https://yesviz.com/devices/samsung-s25-ultra/), [Chrome DevTools emulated devices](https://github.com/ChromeDevTools/devtools-frontend/blob/main/front_end/models/emulation/EmulatedDevices.ts) |
| iPad Air (5th gen) | 2360 × 1640 at 264 ppi | Retina iPads render at a scale of 2: 1640 ÷ 2 = 820 and 2360 ÷ 2 = 1180, in portrait. | [Apple: iPad Air (5th generation) tech specs](https://support.apple.com/en-ae/111887) |
| iPhone 17 | Screen 402 × 874 CSS px | Playwright's descriptor: the viewport subtracts Safari's toolbars from the screen. | [Playwright device registry](https://github.com/microsoft/playwright/blob/main/packages/isomorphic/deviceDescriptorsSource.json) |
| iPhone 16 Pro Max | Screen 440 × 956 CSS px | Playwright's descriptor, as above. The screen size matches Chrome DevTools' `iPhone 16 Pro Max` profile. | [Playwright device registry](https://github.com/microsoft/playwright/blob/main/packages/isomorphic/deviceDescriptorsSource.json), [Chrome DevTools emulated devices](https://github.com/ChromeDevTools/devtools-frontend/blob/main/front_end/models/emulation/EmulatedDevices.ts) |

Registry versions read: Playwright at commit `39cdb480a5aa` (2026-12-10), Chrome DevTools at commit `d3ec32b9ad1b` (2026-12-04).

### Monitors

A monitor's size in inches does not set its resolution, so each desktop profile uses the resolution most common for that size class, weighted by real usage.

| Profile | Resolution | Why | Source |
|---|---|---|---|
| 19" | 1366 × 768 | A common resolution for 18.5" and 19" panels, and still about 5% of desktop traffic worldwide. | [StatCounter: desktop screen resolution, worldwide](https://gs.statcounter.com/screen-resolution-stats/desktop-ww/worldwide) |
| 24" | 1920 × 1080 | The usual resolution of 24" panels, and the most used desktop resolution, at about 22%. | Same source |
| 32" | 2560 × 1440 | QHD, common on 32" panels. A 32" 4K monitor at 150% scaling gives the same CSS viewport. | Same source, for usage |

## Assumptions and limits

- **Viewport height conventions differ by family.** Playwright's iPhone descriptors subtract Safari's toolbars; its Android and iPad descriptors use the full screen. This matrix keeps those conventions. Width, which drives breakpoints, overflow and touch-target checks, is exact; above-the-fold screenshots can show slightly more or less than a real device.
- **Desktop profiles use the full screen.** A maximized browser loses some height to its toolbar and to the operating system's taskbar, so desktop above-the-fold screenshots show slightly more content than a user sees.
- **The Galaxy S25 Ultra has conflicting public values.** One source lists 480 × 1040 at DPR 3. This matrix uses 412 × 891 at DPR 3.5 because it agrees with a second source and with Chrome DevTools' convention for Samsung's Ultra phones. On a real device, `window.innerWidth`, `window.innerHeight` and `devicePixelRatio` settle the question.
- **The iPad Air keeps Apple's scale of 2.** Playwright's `iPad (gen 11)` descriptor has the same physical panel but uses 656 × 944 at DPR 2.5. This matrix takes its user agent and engine, and uses 820 × 1180 at DPR 2.
- **Emulation is not a real device.** WebKit is close to Safari on iOS and iPadOS but not identical, and Chromium's mobile emulation does not reproduce Samsung Internet. The report states this next to the device gallery.
- **DPR 1 on desktop keeps screenshots small**, in line with the resource limits in [ARCHITECTURE.md](ARCHITECTURE.md#safety-and-privacy).

## Updating the matrix

1. Find the device's physical resolution in the manufacturer's specifications, and its CSS viewport in at least one independent source.
2. Prefer an existing Playwright descriptor when one exists, so the user agent and engine come from upstream.
3. Update the profile module and this page in the same pull request, with the sources.
