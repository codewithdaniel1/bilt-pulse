# Pulse logo motion

The mark should read as a friendly heartbeat, not a loading indicator or a live health signal. The dot, ring, wordmark, and home link stay in the same place.

| Option | Trade-off |
| --- | --- |
| Symmetric breathing ring | Calm, but its even timing reads as breathing or waiting. |
| Repeating radar ripple | Visible at icon size, but can imply scanning or live location tracking. |
| ECG trace | Recognizable at larger sizes; too busy in a 20 px header and visually medical. |
| Two unequal beats and a rest | Reads as a heartbeat while preserving the existing dot-and-ring mark. |

The chosen motion borrows the **stronger first beat, softer second beat** from the familiar “lub-dub” rhythm ([NCBI Cardiac Exam](https://www.ncbi.nlm.nih.gov/books/NBK553078/)). It’s an expressive interpretation, not a physiological model. In a 1.15-second cycle the core peaks at ~92 ms (128%) and ~288 ms (113%), settles by ~460 ms, then rests. One soft ripple follows the first beat; the static ring preserves the silhouette. There is no audio, flash, or layout shift.

- [Material Design motion](https://m2.material.io/design/motion/speed.html) and [Nielsen Norman Group](https://www.nngroup.com/articles/animation-duration/) favor short, easy-to-follow motion. The beats are quick; the pause supplies the rhythm.
- [Apple’s Reduce Motion guidance](https://developer.apple.com/help/app-store-connect/manage-app-accessibility/reduced-motion-evaluation-criteria/) and [WCAG Pause, Stop, Hide](https://www.w3.org/WAI/WCAG22/Understanding/pause-stop-hide.html) inform the static reduced-motion state and the 3.45-second cap on the decorative intro. The logo is not an ongoing status animation.
- [web.dev’s CSS animation guide](https://web.dev/articles/animations-guide) recommends `transform` and `opacity` to avoid animating layout. The SVG needs neither JavaScript timers nor additional assets.
