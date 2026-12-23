# <img src="docs/images/planform.svg" width="30" alt="Planform logo"> Planform

**A local-first 2D floor planner for drawing rooms, arranging furniture, and setting exact gaps between pieces.**

[**Try it live**](https://jaynik-s.github.io/Planform/) · [Quick start](#quick-start) · [Features](#features-and-use-cases) · [How it works](#how-it-works) · [Development](#development) · [License](#license-and-credits)

![Planform living room editor showing the sofa selected at Center X 89 in with an editable 4 in gap pill beside the round side table](docs/images/living-room.png)

## Overview

Planform is for anyone laying out a room who wants real measurements and physical fit—not guesswork with overlapping rectangles. It runs entirely in the browser with no account or backend required.

Instead of letting pieces collide or drift by fractions of an inch, Planform enforces **continuous collision** against other furniture and locked walls, surfaces **editable clearance pills** whenever objects sit within 5 in (0.127 m), and saves every change locally so you can iterate safely.

## Features and use cases

| Capability | When it helps | Result |
| --- | --- | --- |
| **Collision-aware placement** | Sliding a sofa or bookshelf into a tight corner | Objects stop cleanly at other pieces and locked walls, even with snapping off |
| **Editable clearance guides** | Making two pieces flush or matching an exact walkway width | Click any gap pill under 5 in (0.127 m) and type a number to slide the object into place |
| **Wall locking & auto-rotate** | Furnishing an angled wall or protecting a finished room outline | Press **L** to lock walls so they block movement; toggle **Auto-rotate** to align rectangles to nearby locked walls |
| **Dual units & snapping** | Working with metric specs in an imperial room, or vice versa | Switch between **in** and **m** anytime without losing precision; nudge with arrow keys (**Shift** for 10× steps) |
| **Saved objects & undo/redo** | Comparing multiple layouts or reusing a standard bed/desk | Bookmark pieces in the **Saved objects** library and step cleanly through history |
| **Local-first storage & export** | Keeping plans private or sharing a snapshot with someone else | Auto-saves in the browser; export editable **JSON** plans or **1600 × 1200** **PNG** images |

## Quick start

**Prerequisites:** Node.js 20.19+ or 22.12+ and npm.

```sh
npm ci
npm run dev
```

Open the local URL Vite prints. On your first visit, Planform loads a sample **Living room**. Try setting an exact clearance right away:

1. Select the **Sofa**. In the inspector, set **Center X** to **89** inches and press **Enter**.
2. Click the **4 in** gap pill between the sofa and the round side table.
3. Type **0** and press **Enter**. The sofa slides flush against the side table and the clearance updates immediately.

By default, gap labels appear for the selected piece whenever a nearby gap is below **5 in (0.127 m)**. Toggle **Gaps · Active** in the bottom bar to **Gaps · Always** to display clearances across the entire room.

### Essential controls

| Task | Control |
| --- | --- |
| Draw walls | Press **W**, click each corner, then press **Esc** or right-click |
| Lock / unlock a wall | Select it and press **L** (**Alt + click** selects a wall under furniture) |
| Add furniture | Press **R** for a rectangle or **C** for a circle |
| Fine-tune position | Arrow keys to nudge (**Shift** for 10× steps) |
| Measure | Press **T**, then click two points |
| Fit plan to screen | Press **F** |

<details>
<summary>Full keyboard &amp; mouse reference</summary>

Press **?** in the app anytime to open the same quick-reference popover.

- **Tools & view:** `V` Select · `H` Pan · `W` Draw walls · `R` Rectangle · `C` Circle · `T` Tape measure · `F` Fit to view · `S` Toggle snap · `Space + drag` (or middle-drag) Pan · `Scroll` Zoom · `Right-click` or `Esc` Finish wall chain
- **Selection & precision:** `Shift + click` Multi-select (or box drag) · `Ctrl/Cmd + A` Select all · `Alt + click` Select wall under object · `Alt + drag` Bypass snap · `Shift + drag` Axis lock / aspect ratio / 15° rotation
- **Walls, objects & clearances:** `L` Lock/unlock walls · `Ctrl/Cmd + D` Duplicate · `Ctrl/Cmd + Z` Undo (`Shift + Z` redo) · `Arrow keys` Nudge (`Shift` = 10×) · `Gap pill` Click to type an exact distance

</details>

> [!NOTE]
> Planform stores your active plan, saved objects, and preferences in this browser's `localStorage` for the current origin. **Export → JSON** before switching ports, clearing browser data, or starting a new plan. Reopen a backup from the plan name menu with **Import JSON**, or capture the full plan at **1600 × 1200 px** with **Export → PNG**.

## How it works

When you click a gap pill and type `0`, the UI turns that distance into a constrained, collision-safe move:

```mermaid
flowchart LR
  A["Gap pill input (clearance.js)"] --> B["Swept move & collision (collision.js)"]
  B --> C["State commit & localStorage (app.js)"]
  C --> D["Canvas redraw (render.js)"]
  C --> E["SVG gap overlay refresh (clearance.js)"]
```

1. **Input:** `clearance.js` reads the entered distance in the active unit (`in` or `m`) and converts it to the internal inch coordinate system via `units.js`.
2. **Constraint solve:** `collision.js` computes the swept movement against other furniture and locked walls (`move()`), stopping cleanly on contact instead of overlapping.
3. **Commit & persist:** `app.js` validates the updated state, records history for undo/redo, and writes the plan, saved objects, and preferences to `localStorage`.
4. **Render:** `render.js` redraws the 2D floor plan on the HTML `<canvas>`, while `clearance.js` updates the interactive SVG gap labels layered on top.

### Architecture at a glance

| File | Responsibility |
| --- | --- |
| `src/app.js` | Application state, history, menus, modals, `localStorage` persistence, and JSON/PNG export |
| `src/interaction.js` | Pointer, keyboard, selection, drag, resize, rotate, pan, zoom, and touch gestures |
| `src/collision.js` | 2D geometry, signed gap calculation, swept movement, wall locking, and auto-rotate math |
| `src/clearance.js` | Interactive SVG clearance overlay and inline gap-editing pills (under `5 in` / `0.127 m`) |
| `src/render.js` | HTML5 Canvas rendering for walls, furniture details, grid, rulers, and selection handles |
| `src/model.js` | Default living room plan, schema validation (`validate`), fitting, and shared constants |
| `src/units.js` | Internal-inch coordinate conversion (`M_TO_IN = 1 / 0.0254`) and unit formatting |

**Why this stack?** Planform uses zero-framework ES modules bundled by Vite, with a Canvas 2D surface for fast drafting and a lightweight SVG overlay for crisp, clickable gap pills. Keeping all stored coordinates in inches avoids cumulative rounding drift when toggling between imperial and metric views.

## Development

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start the Vite dev server |
| `npm run build` | Build the static bundle into `dist/` |
| `npm run preview` | Preview the production build locally |
| `npx playwright install chromium` | Install Chromium for Playwright end-to-end tests if needed |
| `npm test` | Run Node geometry tests (`tests/unit/collision.test.js`) and Playwright browser tests (uses port `5178`) |

### Deployment (GitHub Pages)

Pushes to `main` (or manual runs via **Actions → Deploy to GitHub Pages**) run the full test suite, build `dist/` with relative asset paths (`vite.config.js`), and deploy to [jaynik-s.github.io/Planform](https://jaynik-s.github.io/Planform/) via `.github/workflows/deploy-pages.yml`.

## License and credits

Released under the [ISC License](LICENSE) © 2026 jaynik.s.

- **Package metadata:** `package.json` defines the package name as `floorplanner` (private, `1.0.0`).
- **Built with:** [Vite](https://vite.dev/) for dev/build tooling, [Lucide](https://lucide.dev/) for interface icons, and [Playwright](https://playwright.dev/) for browser tests.
