# Design QA — custom covers and karaoke lyrics

## Source visual truth

- `/workspace/scratch/e9ef03dba968/upload/230EEA60-7F9A-4D9D-B46E-05CAF657CE4C.png`
- `/workspace/scratch/e9ef03dba968/upload/758CF5EF-25BA-463F-A7EB-5865758F6649.png`
- `/workspace/scratch/e9ef03dba968/upload/7610C829-4BA3-41E5-A1A6-C628E1673623.png`

The source screenshots were opened at original resolution. They establish the intended mobile states: cover-led expanded player, a bold lyrics preview card, and a full-screen karaoke view with large stacked lyric lines and playback controls near the bottom.

## Implementation evidence

- Agent preview: started successfully for the current checkout.
- Browser-rendered screenshot path: unavailable.
- Intended comparison viewport: 390 × 844 CSS pixels, dark theme.
- Intended state: one imported local track with a custom cover, timed LRC lines, expanded player open, then karaoke open.

The cloud browser connection timed out while refreshing its tabs even though the agent preview itself remained healthy. Under the Product Design browser-choice rules, no alternate browser renderer or synthetic screenshot was substituted.

## Full-view comparison evidence

Blocked: there is no browser-rendered implementation capture to place in the same comparison input as the source screenshots. Source-only inspection and code review are not treated as visual comparison evidence.

## Focused-region comparison evidence

Blocked for the same reason. The regions that still require browser comparison are:

1. square cover crop and cover-to-background color relationship;
2. lyrics preview card hierarchy and line opacity;
3. karaoke line size, active/past/upcoming contrast, and bottom-control safe-area spacing;
4. 320 px modal layout for artwork and LRC/TXT editing.

## Interaction checks

- Static production build: passed.
- Vinext production build and artifact validation: passed.
- ESLint: passed.
- Rendered HTML smoke test: passed.
- Browser interaction proof: blocked by the cloud browser connection.
- Browser console error check: blocked by the cloud browser connection.

## Findings

- P1 — Browser-rendered visual fidelity and interaction behavior could not be confirmed against the supplied mobile references.
- No additional P0/P1/P2 visual claims are made without rendered evidence.

## Comparison history

- Initial comparison: blocked before the first implementation capture. No visual fixes were made in response to a browser comparison because that comparison could not run.

## Implementation checklist

1. Capture the expanded player at 390 × 844 with a custom cover and timed lyrics.
2. Capture the karaoke state at the same viewport and playback time.
3. Compare each capture together with the matching source screenshot.
4. Check the cover editor and album/folder cover editor at 320 px.
5. Confirm no relevant console errors during import, save, playback, seek, and karaoke transitions.

## Follow-up polish

- Revisit line-size and bottom-safe-area tuning only after the same-state mobile capture is available.

final result: blocked
