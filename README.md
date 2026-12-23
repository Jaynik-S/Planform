# <img src="docs/images/planform.svg" width="32" alt=""> Planform

**Draw a room, arrange furniture, and dial in the gaps between pieces.**

Planform is a local-first 2D floor planner that runs in your browser. Sketch walls while you’re still working out the room shape, then lock them to test how furniture fits. You can drag a piece along a wall or type the exact clearance you want.

> **Screenshot to add** — Capture the sample living room with a piece of furniture selected and a gap label visible. Save it as `docs/images/living-room.png`.

## What you can do

- **Lay out a room.** Draw connected walls, edit lengths and angles, and measure between any two points in inches or meters.
- **Try furniture arrangements.** Size rectangles and circles, duplicate a group, or save a piece to your reusable object library.
- **Check the fit.** Objects block each other. Locked walls also block objects and pin shared corners. Turning off snapping keeps collision checks active.
- **Share a layout.** Export the whole plan as a 1600 × 1200 PNG or save an editable JSON copy.

## Getting started

Use Node.js 22.12+ and npm. From the repository root, run

```sh
npm ci
npm run dev
```

Open the local URL printed by Vite. Your first visit opens an editable living room.

### Try a precise placement

1. Select a wall and press **L** to lock it. **Alt + click** reaches a wall underneath furniture.
2. Drag a rectangular piece toward the wall. Enable **Auto-rotate** to align it with the wall when there’s room to turn.
3. With **Gaps · Active**, select the piece and move it within 5 inches (0.127 m) of the wall. Click the gap label, enter a distance in the current unit, and press **Enter**. Enter **0** for a flush fit. An obstacle can stop the move early.

Switch to **Gaps · Always** to see nearby clearances across the plan. To change a gap between two pieces, select the one you want to move first.

### Save and reopen a plan

Planform saves the current plan, preferences, and library in this browser for the current origin. **Export → JSON** before starting another plan, changing ports, or clearing browser data. The file includes wall locks, display units, auto-rotate, and gap mode. The library and snap setting stay in the browser.

Open the plan name menu to create or rename a plan, or choose **Import JSON** to reopen a backup.

### Controls

| Key | Action |
| --- | --- |
| V / H | Select / pan |
| W | Start a wall chain. Click corners, then Esc or right-click to finish |
| R / C | Place a rectangle / circle |
| T | Measure between two clicks |
| S | Toggle snap |
| Shift + click / drag from empty space | Toggle an item / select a box. Hold Shift while dragging to add to the selection |
| Ctrl or Cmd + A | Select all walls and objects |
| L | Lock selected walls, or unlock if all are locked |
| Alt + click | Target a wall underneath an object |
| Alt + drag | Temporarily bypass snapping |
| F | Fit plan to view |
| Space + drag / middle drag | Pan |
| Ctrl or Cmd + D | Duplicate |
| Ctrl or Cmd + Z / Shift + Z with the same modifier | Undo / redo |
| Delete / Backspace | Remove selected objects and unlocked walls |

### Build and test

Build the static site in `dist/` and preview it locally.

```sh
npm run build
npm run preview
```

Install Chromium once if needed, then run the geometry and browser tests. Playwright starts Vite on port 5178, so leave that port free.

```sh
npx playwright install chromium
npm test
```

## How it works

[app.js](app.js) coordinates the editor, undo history, and browser storage. [model.js](model.js) creates and validates plans. Geometry stays in inches while [units.js](units.js) converts values for display and editing.

When you drag furniture, [interaction.js](interaction.js) handles pointer input and [collision.js](collision.js) constrains movement. [render.js](render.js) draws the plan on an HTML canvas, and [clearance.js](clearance.js) manages editable gap guides. PNG export uses the same renderer with a view fitted to the entire plan.

## License

[ISC License](LICENSE) © 2026 jaynik.s
