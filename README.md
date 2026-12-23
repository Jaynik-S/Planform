# Planform

A local 2D room editor built with Canvas, vanilla JavaScript and Vite. Requires Node.js 22.12+ or 24. Run `npm ci` and `npm run dev`, then open the local URL printed by Vite. Build static assets with `npm run build` and preview them with `npm run preview`.

The first visit opens an editable living room. Use the plan name menu for New plan, Rename plan or Import JSON. The current plan, preferences and object library are saved to this browser and origin. Use Export → JSON to back up the plan before clearing browser data or switching ports. JSON includes plan geometry and display units. The reusable library stays local. PNG exports frame the whole plan.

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

Select a wall to move either free endpoint. Numeric edits normally move the second endpoint. A locked wall pins both corners, including where they join other walls. Locking a wall across existing furniture allows you to move the furniture back out.

Only locked walls and other objects block furniture. Drag to slide along edges. The magnet controls grid and flush snapping. Turning snapping off leaves collision checks in place. **Auto-rotate** aligns a rectangle with a nearby locked wall if the turn is clear. Angles increase clockwise from the right. Exact center coordinates and dimensions use the current display unit. An invalid numeric edit leaves the previous value in place.

**Gaps · Active** shows clearances below 5 in (0.127 m) for selected objects. Switch to **Gaps · Always** for the whole plan. Click a label and press Enter after entering a distance, including zero or a value above the display threshold. A blocking surface stops the move early. For a gap between two objects, select the one you want to move first.

Locks, object positions and dimensions are undoable. Display preferences persist separately from edit history. JSON includes wall locks and both toggles. Older files without locks load with passable walls.

Run `npx playwright install chromium` once if needed, then `npm test` for geometry and browser tests.

