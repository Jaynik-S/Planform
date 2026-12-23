# <img src="docs/images/planform.svg" width="32" alt=""> Planform

Draw a 2D floor plan in your browser, arrange furniture, and set exact gaps between pieces.

![Planform living room with the sofa selected and a 4-inch gap to the side table](docs/images/living-room.png)

## Quick start

With Node.js 22.12+ and npm, run these commands from the project root.

```sh
npm ci
npm run dev
```

Open the URL Vite prints. On your first visit, try this in the sample living room.

1. Select the sofa. Set **Center X** to **89** inches and press **Enter**.
2. Click the **4 in** gap between the sofa and side table.
3. Enter **0** and press **Enter** to slide the sofa flush against the table.

Gap labels appear below 5 inches (0.127 m). Select the piece you want to move, or switch to **Gaps · Always** to see gaps across the room.

## Plan a room

| Task | Control |
| --- | --- |
| Draw walls | Press **W**, click each corner, then press **Esc** |
| Lock a wall | Select it and press **L**. Use **Alt + click** under furniture |
| Add furniture | Press **R** for a rectangle or **C** for a circle |
| Fine-tune placement | Nudge with the arrow keys. Hold **Shift** for 10× steps |
| Measure | Press **T**, then click two points |
| Fit the plan on screen | Press **F** |

Furniture stops at other pieces and locked walls, even with snapping off. Enable **Auto-rotate** to align rectangles with nearby locked walls. Press **?** for more shortcuts.

## Save and share

Planform saves your current plan in this browser at this address. **Export JSON before switching ports, clearing browser data, or starting a new plan.**

- **Export → JSON** saves an editable copy. Reopen it from the plan name menu with **Import JSON**. Saved objects and snap settings stay in the browser.
- **Export → PNG** captures the full plan at 1600 × 1200 pixels.

## Development

| Command | Purpose |
| --- | --- |
| `npm run build` | Build the static site in `dist/` |
| `npm run preview` | Preview the build locally |
| `npx playwright install chromium` | Install the test browser if needed |
| `npm test` | Run geometry and browser tests with port 5178 free |

## License

[ISC License](LICENSE) © 2026 jaynik.s
