// Maureen's Claude, drawn as a living orb in Midwest's colors (J, Dec 3 2026: "a cool orb for the icon with Midwest
// colors and it blinks, looks around, all that"). The two colors are Midwest's logo: sky blue and lime.
// Battery: it moves only while the page is visible; prefers-reduced-motion keeps it still, eyes open, looking ahead.
import React, { useEffect, useRef, useState } from "react";

export const MW_BLUE = "#3fc8f4";
export const MW_LIME = "#d4e25b";
// Dec 3 2026 (J: "get rid of the square around it"): Safari let the spinning swirl and its blend escape the round
// clip, so a dark square showed behind the orb. The swirl is now itself a circle, and the body clips with clip-path
// and its own blend layer, so nothing square can paint whatever the browser.
const CSS = `
@keyframes mwOrbBreathe { 0%,100% { transform: scale(1); } 50% { transform: scale(1.035); } }
@keyframes mwOrbSpin { to { transform: rotate(360deg); } }
@keyframes mwOrbGlow { 0%,100% { opacity: .55; } 50% { opacity: .9; } }
.mw-orb { position: relative; flex: 0 0 auto; border-radius: 50%; }
.mw-orb-glow { position: absolute; inset: -18%; border-radius: 50%; background: radial-gradient(circle, rgba(63,200,244,.35), rgba(212,226,91,.18) 45%, transparent 70%); filter: blur(6px); animation: mwOrbGlow 4.5s ease-in-out infinite; }
.mw-orb-body { position: absolute; inset: 0; border-radius: 50%; overflow: hidden; clip-path: circle(50% at 50% 50%); -webkit-mask-image: -webkit-radial-gradient(white, black); isolation: isolate; animation: mwOrbBreathe 5s ease-in-out infinite;
  background: radial-gradient(circle at 32% 28%, rgba(255,255,255,.55), transparent 32%), radial-gradient(circle at 70% 78%, ${MW_LIME} 0%, transparent 58%), radial-gradient(circle at 25% 70%, ${MW_BLUE} 0%, transparent 62%), linear-gradient(135deg, ${MW_BLUE}, ${MW_LIME});
  box-shadow: inset -6px -8px 18px rgba(0,0,0,.28), inset 4px 6px 14px rgba(255,255,255,.25); }
.mw-orb-swirl { position: absolute; inset: 0; border-radius: 50%; background: conic-gradient(from 0deg, transparent, rgba(255,255,255,.18), transparent 35%, rgba(63,200,244,.35), transparent 70%); animation: mwOrbSpin 9s linear infinite; mix-blend-mode: soft-light; }
.mw-orb-face { position: absolute; left: 50%; top: 50%; display: flex; gap: 16%; width: 50%; justify-content: center; transform: translate(-50%, -50%); transition: transform .45s cubic-bezier(.3,.7,.2,1); }
.mw-orb-eye { width: 30%; aspect-ratio: 1 / 1.35; background: #04121a; border-radius: 50% / 45%; transform-origin: 50% 55%; transition: transform .09s ease-in; box-shadow: 0 0 0 1px rgba(255,255,255,.08); position: relative; }
.mw-orb-eye::after { content: ''; position: absolute; width: 34%; height: 26%; left: 22%; top: 18%; border-radius: 50%; background: rgba(255,255,255,.85); }
.mw-orb[data-blink="1"] .mw-orb-eye { transform: scaleY(.08); }
html[data-mw-hidden="1"] .mw-orb *, .mw-orb[data-still="1"] * { animation-play-state: paused !important; }
@media (prefers-reduced-motion: reduce) { .mw-orb * { animation: none !important; transition: none !important; } }
`;
const still = () => typeof window !== "undefined" && window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const hidden = () => typeof document !== "undefined" && document.visibilityState === "hidden";

// A look: where the eyes go next, and how long they stay. Mostly ahead, now and then a side or a glance up or down.
export function nextLook(r) {
  const x = r(), y = r();
  const dx = x < 0.4 ? 0 : x < 0.7 ? -1 : 1, dy = y < 0.7 ? 0 : y < 0.85 ? -1 : 1;
  return { dx, dy, hold: 900 + Math.round(r() * 2600), blink: r() < 0.45, double: r() < 0.12 };
}

export default function MidwestOrb({ size = 56, label = "Your Claude", rand = Math.random }) {
  const [look, setLook] = useState({ dx: 0, dy: 0 });
  const [blink, setBlink] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (still()) return undefined;
    let alive = true, t = 0;
    const later = (fn, ms) => { t = setTimeout(() => { if (alive) fn(); }, ms); };
    const shut = (n) => { setBlink(true); later(() => { setBlink(false); if (n > 1) later(() => shut(n - 1), 140); else step(); }, 120); };
    const step = () => {
      if (hidden()) { later(step, 1500); return; }
      const l = nextLook(rand);
      setLook({ dx: l.dx, dy: l.dy });
      later(() => (l.blink ? shut(l.double ? 2 : 1) : step()), l.hold);
    };
    later(step, 600);
    return () => { alive = false; clearTimeout(t); };
  }, [rand]);
  useEffect(() => {
    if (typeof document === "undefined") return undefined;
    const mark = () => document.documentElement.setAttribute("data-mw-hidden", hidden() ? "1" : "0");
    document.addEventListener("visibilitychange", mark); mark();
    return () => document.removeEventListener("visibilitychange", mark);
  }, []);
  const shift = size * 0.09;
  return (
    <div ref={ref} className="mw-orb" role="img" aria-label={label} data-mw-orb data-blink={blink ? "1" : "0"} data-look={look.dx + "," + look.dy} style={{ width: size, height: size }}>
      <style>{CSS}</style>
      <div className="mw-orb-glow" />
      <div className="mw-orb-body">
        <div className="mw-orb-swirl" />
        <div className="mw-orb-face" style={{ transform: "translate(calc(-50% + " + look.dx * shift + "px), calc(-50% + " + look.dy * shift * 0.7 + "px))" }}>
          <span className="mw-orb-eye" /><span className="mw-orb-eye" />
        </div>
      </div>
    </div>
  );
}
