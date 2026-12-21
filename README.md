# Planform

A local 2D room editor built with Canvas, vanilla JavaScript and Vite. Requires Node.js 22.12+ or 24. Run `npm ci` and `npm run dev`, then open the local URL printed by Vite. Build static assets with `npm run build`.

The first visit opens an editable living room. Use the plan name menu for New plan, Rename plan or Import JSON. The current plan, preferences and object library are saved to this browser and origin. Use Export → JSON to back up the plan before clearing browser data or switching ports. JSON includes plan geometry and display units. The reusable library stays local. PNG exports frame the whole plan.

| Key | Action |
| --- | --- |
| V / H | Select / pan |
| W | Start a wall chain. Click corners, then Esc or right-click to finish |
| R / C | Place a rectangle / circle |
| T | Measure between two clicks |
| S | Toggle snap |
| F | Fit plan to view |
| Space + drag / middle drag | Pan |
| Ctrl or Cmd + D | Duplicate |
| Ctrl or Cmd + Z / Shift + Z with the same modifier | Undo / redo |
| Delete / Backspace | Remove selection |

Select a wall to move either endpoint. Numeric edits keep the first endpoint fixed and move the second along with connected walls. Angles increase clockwise from the right. Dimensions use inches internally. Unit switches only affect display, numeric input and snap spacing.

Run `npx playwright install chromium` once if needed, then `npm test` for the browser tests.

