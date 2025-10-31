# Ability Tracker (Alt1)

Tracks abilities detected on the canvas by scanning the entire screen for golden border colors. When a golden border color from square.png is detected, the ability position is saved and displayed in a grid (max 30 items).

<p align="center">
  <img src="example.png" alt="Example" width="520" />
  <br/>
  <em>Example UI</em>
</p>

## How to use
- In Alt1, open the live app link: [View live app](https://wyvern800.github.io/AncientZygomitesTracker/), click "Add App". Accept the needed permissions. Or just add the app manually
<p align="center">
<img src="example2.png" alt="Example" width="250" />
   <br/>
   <em>Click on the button to add the plugin to your alt1</em>
</p>
- Start with the play button to begin monitoring the canvas
- The app will continuously scan the entire canvas for golden border colors
- Detected abilities appear in the grid with position coordinates and timestamps
- The grid holds up to 30 items (FIFO queue - oldest removed when limit reached)
- Events tab shows the recent detections and logs

## Features
- **Full Canvas Scanning**: Monitors the entire game screen for golden border colors
- **Color Detection**: Detects golden border colors matching square.png reference
- **Queue System**: Maintains a grid of up to 30 detected abilities (FIFO)
- **Deduplication**: Prevents duplicate detections within 500ms at same position
- **Position Tracking**: Records x, y coordinates where abilities are detected
- **Event Logging**: Tracks all detections with timestamps

## Dev
- Build: `npm run build`
- Watch: `npm run watch`

License: MIT-like, provided as-is.
