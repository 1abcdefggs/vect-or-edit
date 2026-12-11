# Window zoom popup: design note (2026-12-11)

Scope: the zoom popup of the title bar (`zoomController.ts`, `zoomHintPlacement.ts`, `header-extras.css`).

## Behaviour

| Action | Result |
|---|---|
| Hover or click on the zoom button | Opens the popup |
| Click on a row of a column (anywhere across the popup) | Jumps to the nearest 10% |
| Drag the thumb | 5% steps |
| Mouse wheel | 5% steps |
| Double-click anywhere in the area | 100% |
| Escape | Back to the value the popup opened with, and closes |
| Leave the area | Closes; the value shown is the final one |

- The window is zoomed live while the popup is open
- From the first zoom change until it closes, the popup keeps its place and size on screen
- The popup stays open within 32px around it, and for 500ms after the pointer has left
- While the pointer is in the zoom area, the area also covers the title bar above the popup, so it has priority over the gear and the collapse button
- The zoom button is 28px high with 16px side padding

## Decisions

| Item | Decision | Reason |
|---|---|---|
| Direction | Vertical | A number going up or down reads as up or down |
| Range | 50-150%; a switch adds a second column for 150-300% | The common range gets the longer travel per step |
| Thumb | One thumb that moves across both columns | One continuous value |
| Click step | 10% | The 5% marks are only 7-11px apart |
| Scale numbers | 50, 150, 250 always; other 10% values only under the pointer | Shows the value a click would set |
| Scale side | Left of the bar | The arrow cursor covers the lower right |
| Colours | Inverted like the tooltips, in both modes; the accent is mixed 55% towards the text colour | Measured on 9 themes: text contrast of the accent is 5.36 or more |

## Drawing during a drag

- The thumb and the numbers are drawn on every pointer move (`showZoom`)
- The window is zoomed after that frame, only when the value changed, to the latest value (`queueSliderZoom`)
- The value is saved once at the end of the drag (`endSliderZoom`)

## Geometry (change together)

- Column height 240px, thumb 28px (`header-extras.css`)
- `TRAVEL_PX` 212, `CENTRE_PX` 16, `THUMB_PX` 28 (`zoomController.ts`)
- Pointer distances are divided by the popup's counter-scale before they are used
