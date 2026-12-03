# Network tabs scroll to the end, and the My Claude orb is round (Dec 3 2026)

J (voice, Dec 3): "scrolling needs to be fixed on the network tab. You can't scroll up and down fully. Make sure all the pages scroll. And profile tab... My Claude... get rid of the square that's around the design."

## What was wrong

1. **Nothing scrolled inside the Network frame on a phone or iPad.** The framed DYFRENT page (dyfrent.app/enterprise) loads DYFRENT's app stylesheet, which at 820px wide or less locks `html` and `body` and scrolls only its own `.main-content`. The framed page has no `.main-content`, so it could not scroll at all. Fixed on the DYFRENT side: jbartlett27/dyfrent-aios issue 2146.
2. **The frame ran under Midwest's bottom menu.** The frame was a fixed `calc(100dvh - 120px)` tall. On a phone or narrow iPad window the floating bottom menu covers the last 90px of the page, so the end of every Network page sat behind it, and the page around the frame scrolled a little too, so two things scrolled. Now `src/enterprise.jsx` measures where the frame starts and sizes it to end exactly above the bottom menu (90px kept clear at 768px or less, 24px on a wider screen; never under 420px). It refits on resize, on the iPad keyboard (visualViewport) and when the top bar changes height.
3. **A dark square behind the My Claude orb (Safari).** The orb's spinning swirl was larger than the orb and relied on `overflow: hidden` with a round corner to stay inside; Safari does not clip an animated, blended child that way, so its square edge showed. The swirl is now itself a circle the size of the orb, and the orb body clips with `clip-path: circle(50%)` and its own blend layer (`isolation: isolate`).

## Checks

- `node tests/reliability/run.mjs`: whole battery green. New: `frameHeight` cases in enterprise-network-test (2 new mutants, both killed), orb shape rules in enterprise-wake-test (2 new mutants, both killed).
- Real browser at 390x844, 507x1000, 1024x1366 and 1366x1024: Midwest's `NetworkPage` in a stand-in shell with Midwest's mobile padding and bottom menu, framing the real built DYFRENT embed with the 2146 fix: the frame ends above the bottom menu, the page around it does not scroll, and Profile and Network scroll to their very last line and back.
- Limit: the orb square was seen in Safari only; the sandbox has Chromium, so the fix is proven by shape (nothing square or larger than the orb remains), not by a Safari screenshot.
