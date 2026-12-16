// The Midwest Furniture Planner (midwestaios.com/plan). Public, no account. A customer describes a space, plans with a
// scoped assistant over Midwest's vendor catalogues, reviews a planning quote, downloads it as a PDF and can ask for a
// priced quote. Everything it sends goes to /api/plan, which holds the rules (no prices, no internal data).
import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { ACCEPT, MAX_FILES, rejectReason, uploadAttachment, readablePhoto, thumbnail, openAttachment, kindOf, KIND_LABEL, sizeLabel } from './attachments.js';

const API = '/api/plan';
const STORE = 'mw_plan_v1';
const CAMPAIGN_KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'ref'];
const STARTERS = ['A 3rd grade classroom for 28 students', 'A high school library refresh', 'A cafeteria seating about 250', 'A flexible collaboration room for staff'];
const EMPTY_PLAN = { project: {}, items: [], assumptions: [] };
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join(''));
const load = () => { try { return JSON.parse(localStorage.getItem(STORE) || 'null'); } catch (e) { return null; } };
const save = (v) => { try { localStorage.setItem(STORE, JSON.stringify(v)); } catch (e) { } };
const post = async (op, body) => {
  try {
    const r = await fetch(API + '?op=' + op, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const d = await r.json().catch(() => ({}));
    return r.ok && d.ok ? d : { ok: false, error: d.error || 'Something went wrong. Please try again.' };
  } catch (e) { return { ok: false, error: 'No connection just now. Please try again.' }; }
};
const planLine = (i) => ({ catalog_id: i.catalogId, code: i.code, qty: i.qty, note: i.note, area: i.area || '' });
// A file as it leaves the device: where it is stored and what it is (never the preview kept on this device).
const fileLine = (f) => ({ path: f.path, name: f.name, type: f.type, size: f.size });
const planPayload = (plan) => ({ project: plan.project, assumptions: plan.assumptions, items: plan.items.map(planLine), files: (plan.files || []).map(fileLine) });
const addFiles = (have, more) => { const seen = new Set((have || []).map((f) => f.path)); return [...(have || []), ...more.filter((f) => f.path && !seen.has(f.path))].slice(0, MAX_FILES); };
// Campaign attribution: kept from the first landing in this browser session.
function campaignNow() {
  let c = {}; try { c = JSON.parse(sessionStorage.getItem('mw_plan_campaign') || '{}'); } catch (e) { }
  if (!c.landing) {
    const q = new URLSearchParams(location.search);
    CAMPAIGN_KEYS.forEach((k) => { if (q.get(k)) c[k] = q.get(k).slice(0, 200); });
    c.landing = location.pathname + location.search; c.referrer = document.referrer ? new URL(document.referrer).hostname : '';
    try { sessionStorage.setItem('mw_plan_campaign', JSON.stringify(c)); } catch (e) { }
  }
  return c;
}

const CSS = `
.mwp{--ink:#111418;--soft:#5b636e;--faint:#8a929c;--line:#e6e8eb;--wash:#f4f5f6;--bg:#ffffff;--card:#ffffff;--field:#ffffff;--paper:#ffffff;--bar:rgba(255,255,255,.86);--btn:#111418;--btnInk:#ffffff;--blue:#3fc8f4;--lime:#d4e25b;--accent:#111418;--r:18px;color-scheme:light}
.mwp[data-theme=dark]{--ink:#f0f0f0;--soft:#c4c4c4;--faint:#8a8a8a;--line:rgba(255,255,255,.08);--wash:#0a0a0a;--bg:#000000;--card:#111111;--field:#000000;--paper:#111111;--bar:rgba(0,0,0,.82);--btn:#2dd4bf;--btnInk:#000000;--accent:#2dd4bf;color-scheme:dark}
.mwp .theme{width:40px;height:40px;border-radius:50%;border:1px solid var(--line);background:var(--card);color:var(--ink);display:inline-flex;align-items:center;justify-content:center;padding:0}
.mwp .theme:hover{border-color:var(--ink)}
.mwp,.mwp *{box-sizing:border-box}
.mwp{min-height:100dvh;background:var(--bg);color:var(--ink);font-family:'Satoshi',ui-sans-serif,system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;-webkit-font-smoothing:antialiased;font-size:16px;line-height:1.5}
.mwp button{font:inherit;cursor:pointer}
.mwp a{color:inherit}
.mwp .bar{position:sticky;top:0;z-index:20;display:flex;align-items:center;gap:16px;padding:calc(12px + env(safe-area-inset-top)) max(20px,env(safe-area-inset-right)) 12px max(20px,env(safe-area-inset-left));background:var(--bar);backdrop-filter:saturate(1.4) blur(14px);-webkit-backdrop-filter:saturate(1.4) blur(14px);border-bottom:1px solid transparent}
.mwp .bar.edge{border-bottom-color:var(--line)}
.mwp .bar img{height:34px;width:auto;display:block}
.mwp .bar .sp{flex:1}
.mwp .bar button{white-space:nowrap}
.mwp .bar .short{display:none}
@media (max-width:479px){.mwp .facts{grid-template-columns:1fr}.mwp .bar{gap:8px;padding-left:max(14px,env(safe-area-inset-left));padding-right:max(14px,env(safe-area-inset-right))}.mwp .bar .tabs button{padding:7px 12px}.mwp .bar .btn.sm{padding:0 12px}.mwp .bar .long{display:none}.mwp .bar .short{display:inline}}
.mwp .btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:46px;padding:0 22px;border-radius:999px;border:1px solid var(--btn);background:var(--btn);color:var(--btnInk);font-weight:600;font-size:15px;transition:transform .15s,box-shadow .2s}
.mwp .btn:hover{transform:translateY(-1px);box-shadow:0 10px 24px -12px rgba(17,20,24,.45)}
.mwp .btn:active{transform:none}
.mwp .btn.ghost{background:transparent;color:var(--ink);border-color:var(--line)}
.mwp .btn.ghost:hover{border-color:var(--ink);box-shadow:none}
.mwp .btn.sm{min-height:38px;padding:0 16px;font-size:14px}
.mwp .btn:disabled{opacity:.45;cursor:default;transform:none;box-shadow:none}
.mwp .btn:focus-visible,.mwp input:focus-visible,.mwp textarea:focus-visible,.mwp select:focus-visible,.mwp .chip:focus-visible{outline:2px solid var(--blue);outline-offset:2px}
/* landing */
.mwp .hero{max-width:1120px;margin:0 auto;padding:clamp(48px,9vh,120px) max(20px,env(safe-area-inset-left)) 40px;display:grid;gap:28px}
.mwp .kicker{display:inline-flex;align-items:center;gap:10px;font-size:13px;letter-spacing:.14em;text-transform:uppercase;color:var(--soft);font-weight:600}
.mwp .kicker i{width:22px;height:8px;border-radius:4px;background:linear-gradient(90deg,var(--blue) 50%,var(--lime) 50%)}
.mwp h1{font-size:clamp(38px,6.4vw,76px);line-height:1.02;letter-spacing:-.035em;margin:0;font-weight:700;max-width:14ch}
.mwp .lede{font-size:clamp(17px,1.6vw,21px);color:var(--soft);max-width:52ch;margin:0}
.mwp .ctas{display:flex;flex-wrap:wrap;gap:12px;align-items:center}
.mwp .ctas .note{font-size:14px;color:var(--faint)}
.mwp .steps{max-width:1120px;margin:0 auto;padding:8px max(20px,env(safe-area-inset-left)) 40px;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:16px}
.mwp .step{background:var(--card);border:1px solid var(--line);border-radius:var(--r);padding:26px 24px}
.mwp .step b{display:block;font-size:13px;color:var(--faint);font-weight:600;margin-bottom:14px;font-variant-numeric:tabular-nums}
.mwp .step h3{margin:0 0 6px;font-size:19px;letter-spacing:-.01em}
.mwp .step p{margin:0;color:var(--soft);font-size:15px}
.mwp .brands{max-width:1120px;margin:0 auto;padding:12px max(20px,env(safe-area-inset-left)) 72px}
.mwp .brands h4{font-size:13px;letter-spacing:.14em;text-transform:uppercase;color:var(--faint);margin:0 0 14px;font-weight:600}
.mwp .brands div{display:flex;flex-wrap:wrap;gap:8px}
.mwp .brands span{font-size:14px;color:var(--soft);border:1px solid var(--line);border-radius:999px;padding:6px 12px;background:var(--card)}
.mwp .foot{border-top:1px solid var(--line);padding:24px max(20px,env(safe-area-inset-left)) calc(24px + env(safe-area-inset-bottom));display:flex;flex-wrap:wrap;gap:8px 20px;justify-content:space-between;color:var(--faint);font-size:13px;max-width:1120px;margin:0 auto}
/* workspace */
.mwp .ws{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:20px;max-width:1680px;margin:0 auto;padding:16px max(20px,env(safe-area-inset-right)) 20px max(20px,env(safe-area-inset-left));height:calc(100dvh - 66px - env(safe-area-inset-top))}
.mwp .pane{min-height:0;display:flex;flex-direction:column;background:var(--card);border:1px solid var(--line);border-radius:22px;overflow:hidden}
.mwp .tabs{display:none}
.mwp .msgs{flex:1;overflow-y:auto;padding:24px clamp(16px,3vw,32px);display:flex;flex-direction:column;gap:18px;overscroll-behavior:contain}
.mwp .m{max-width:min(620px,88%);font-size:15.5px}
.mwp .m.u{align-self:flex-end;display:flex;flex-direction:column;align-items:flex-end}
.mwp .m.u .ubub{background:var(--btn);color:var(--btnInk);padding:11px 16px;border-radius:20px 20px 6px 20px;white-space:pre-wrap;overflow-wrap:anywhere}
.mwp .m.a{align-self:flex-start;color:var(--ink)}
.mwp .m.a p{margin:0 0 8px}.mwp .m.a p:last-child{margin:0}
.mwp .m.a ul{margin:4px 0 8px;padding-left:20px}.mwp .m.a li{margin:3px 0}
.mwp .who{display:flex;align-items:center;gap:8px;font-size:12px;color:var(--faint);font-weight:600;letter-spacing:.06em;text-transform:uppercase;margin-bottom:6px}
.mwp .who i{width:16px;height:6px;border-radius:3px;background:linear-gradient(90deg,var(--blue) 50%,var(--lime) 50%)}
.mwp .typing span{display:inline-block;width:7px;height:7px;margin-right:4px;border-radius:50%;background:var(--faint);animation:mwpb 1.2s infinite}
.mwp .typing span:nth-child(2){animation-delay:.15s}.mwp .typing span:nth-child(3){animation-delay:.3s}
@keyframes mwpb{0%,80%,100%{opacity:.25;transform:translateY(0)}40%{opacity:1;transform:translateY(-3px)}}
.mwp .cards{display:flex;gap:12px;overflow-x:auto;padding:2px 2px 10px;scroll-snap-type:x mandatory;max-width:100%;-webkit-overflow-scrolling:touch}
.mwp .pc{flex:0 0 232px;scroll-snap-align:start;border:1px solid var(--line);border-radius:16px;background:var(--card);overflow:hidden;display:flex;flex-direction:column}
.mwp .pc .img{height:128px;background:var(--wash) center/cover no-repeat;border-bottom:1px solid var(--line)}
.mwp .pc .bd{padding:12px 14px 14px;display:flex;flex-direction:column;gap:4px;flex:1}
.mwp .pc .v{font-size:12px;color:var(--faint);font-weight:600;letter-spacing:.04em;text-transform:uppercase;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.mwp .pc .n{font-size:15px;font-weight:600;line-height:1.3;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.mwp .pc .c{font-size:13px;color:var(--soft);font-variant-numeric:tabular-nums}
.mwp .pc .s{font-size:12.5px;color:var(--faint);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.mwp .pc .btn{margin-top:auto;align-self:flex-start}
.mwp .starters{display:flex;flex-wrap:wrap;gap:8px}
.mwp .chip{border:1px solid var(--line);background:var(--card);border-radius:999px;padding:9px 14px;font-size:14px;color:var(--ink);text-align:left}
.mwp .chip:hover{border-color:var(--ink)}
.mwp .comp{border-top:1px solid var(--line);padding:12px clamp(12px,2vw,20px);display:flex;flex-direction:column;gap:10px;background:var(--card);position:relative}
.mwp .crow{display:flex;gap:10px;align-items:flex-end}
/* attachments: the + button, its menu, the tray above the box, files in messages and on the quote */
.mwp .plus{flex:0 0 48px;width:48px;height:48px;border-radius:50%;border:1px solid var(--line);background:var(--card);color:var(--ink);display:inline-flex;align-items:center;justify-content:center;padding:0;transition:border-color .15s,background .15s,transform .2s}
.mwp .plus:hover{border-color:var(--ink)}
.mwp .plus svg{transition:transform .2s}
.mwp .plus[aria-expanded=true]{background:var(--wash);border-color:var(--ink)}
.mwp .plus[aria-expanded=true] svg{transform:rotate(45deg)}
.mwp .plus:disabled{opacity:.45;cursor:default}
.mwp .plus:focus-visible{outline:2px solid var(--blue);outline-offset:2px}
.mwp .amenu{position:absolute;left:clamp(12px,2vw,20px);bottom:calc(100% - 4px);z-index:30;min-width:264px;background:var(--card);border:1px solid var(--line);border-radius:16px;padding:6px;box-shadow:0 24px 48px -24px rgba(17,20,24,.45);animation:mwpm .16s ease-out;transform-origin:bottom left}
@keyframes mwpm{from{opacity:0;transform:translateY(6px) scale(.98)}}
.mwp .amenu button{display:flex;align-items:center;gap:12px;width:100%;border:0;background:transparent;color:var(--ink);text-align:left;padding:10px 12px;border-radius:11px}
@media (hover:hover) and (pointer:fine){.mwp .amenu .cam{display:none}}
.mwp .amenu button:hover,.mwp .amenu button:focus-visible{background:var(--wash);outline:none}
.mwp .amenu .ic{flex:0 0 34px;height:34px;border-radius:10px;background:var(--wash);display:inline-flex;align-items:center;justify-content:center;color:var(--ink)}
.mwp .amenu b{display:block;font-size:14.5px;font-weight:600;line-height:1.25}
.mwp .amenu small{display:block;font-size:12.5px;color:var(--faint);line-height:1.3}
.mwp .amenu .lim{font-size:12px;color:var(--faint);padding:6px 12px 4px;border-top:1px solid var(--line);margin-top:4px}
.mwp .tray{display:flex;gap:8px;overflow-x:auto;padding:2px 2px 4px;-webkit-overflow-scrolling:touch}
.mwp .fchip{position:relative;flex:0 0 auto;display:flex;align-items:center;gap:10px;max-width:260px;border:1px solid var(--line);border-radius:14px;padding:6px 34px 6px 6px;background:var(--field);overflow:hidden;animation:mwpf .18s}
.mwp .fchip.bad{border-color:#f0b4ae}
.mwp .ftile{flex:0 0 44px;width:44px;height:44px;border-radius:9px;background:var(--wash) center/cover no-repeat;display:inline-flex;align-items:center;justify-content:center;color:var(--soft);border:1px solid var(--line)}
.mwp .ftile.pdf{background-color:rgba(232,72,55,.1);color:#c8382a;border-color:transparent}
.mwp .ftile.drawing{background-color:rgba(63,200,244,.14);color:#1b8fb8;border-color:transparent}
.mwp .ftile.sheet{background-color:rgba(46,160,90,.12);color:#23854a;border-color:transparent}
.mwp .ftile.doc,.mwp .ftile.slides{background-color:rgba(70,110,230,.1);color:#3d63c9;border-color:transparent}
.mwp .fmeta{min-width:0;display:flex;flex-direction:column}
.mwp .fmeta b{font-size:13.5px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:170px}
.mwp .fmeta span{font-size:12px;color:var(--faint);white-space:nowrap}
.mwp .fchip.bad .fmeta span{color:#b42318;white-space:normal}
.mwp .fx{position:absolute;top:6px;right:6px;width:22px;height:22px;border-radius:50%;border:0;background:var(--wash);color:var(--soft);display:inline-flex;align-items:center;justify-content:center;padding:0}
.mwp .fx:hover{background:var(--ink);color:var(--bg)}
.mwp .fbar{position:absolute;left:0;bottom:0;height:3px;background:linear-gradient(90deg,var(--blue),var(--lime));transition:width .2s}
.mwp .anote{display:flex;align-items:flex-start;gap:10px;font-size:13px;color:#b42318;background:rgba(180,35,24,.06);border-radius:10px;padding:8px 10px}
.mwp .anote button{margin-left:auto;border:0;background:none;color:inherit;font-size:13px;text-decoration:underline;text-underline-offset:3px;padding:0}
.mwp .drop{position:absolute;inset:8px;z-index:40;border:2px dashed var(--blue);border-radius:18px;background:var(--card);background:color-mix(in srgb,var(--card) 90%,transparent);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;pointer-events:none;animation:mwpf .12s;text-align:center;padding:20px}
.mwp .drop b{font-size:17px}.mwp .drop span{font-size:13.5px;color:var(--soft)}
.mwp .pane.c{position:relative}
.mwp .mfiles{display:flex;flex-wrap:wrap;gap:8px;justify-content:flex-end;margin-bottom:6px}
.mwp .mfile{display:flex;align-items:center;gap:10px;max-width:280px;border:1px solid var(--line);border-radius:14px;background:var(--card);color:var(--ink);padding:6px 12px 6px 6px;text-align:left}
.mwp .mfile:hover{border-color:var(--ink)}
.mwp .mimg{display:block;border:1px solid var(--line);border-radius:14px;padding:0;overflow:hidden;background:var(--wash);width:168px;height:126px}
.mwp .mimg img{width:100%;height:100%;object-fit:cover;display:block}
.mwp .mimg:hover{border-color:var(--ink)}
.mwp .qfiles{display:grid;gap:8px}
.mwp .qfile{display:grid;grid-template-columns:52px minmax(0,1fr) auto;gap:12px;align-items:center;border:1px solid var(--line);border-radius:12px;padding:8px;background:var(--field)}
.mwp .qfile .ftile{width:52px;height:52px;flex-basis:52px}
.mwp .qfile .fmeta b{max-width:none}
.mwp .qfile .acts{display:flex;gap:4px;align-items:center}
.mwp .qfile .acts button{border:0;background:none;color:var(--soft);font-size:13px;padding:6px 8px;border-radius:8px;text-decoration:underline;text-underline-offset:3px}
.mwp .qfile .acts button:hover{color:var(--ink)}
.mwp .comp textarea{flex:1;min-width:0;resize:none;border:1px solid var(--line);border-radius:24px;padding:13px 18px;font:inherit;font-size:16px;line-height:20px;height:48px;max-height:160px;min-height:48px;background:var(--field);color:var(--ink);overflow-y:auto}
.mwp .comp textarea::placeholder{color:var(--faint);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.mwp .comp .btn{min-height:48px;width:48px;padding:0}
/* the quote */
.mwp .qhead{display:flex;align-items:center;gap:12px;padding:16px clamp(16px,3vw,28px);border-bottom:1px solid var(--line)}
.mwp .qhead h2{margin:0;font-size:18px;letter-spacing:-.01em;flex:1}
.mwp .badge{font-size:11px;letter-spacing:.12em;text-transform:uppercase;font-weight:700;border-radius:999px;padding:5px 10px;background:var(--wash);color:var(--soft)}
.mwp .doc{flex:1;overflow-y:auto;padding:clamp(18px,3vw,36px);background:var(--wash)}
.mwp .sheet{max-width:760px;margin:0 auto;background:var(--paper);border:1px solid var(--line);border-radius:16px;box-shadow:0 24px 60px -40px rgba(17,20,24,.35);overflow:hidden}
.mwp .sheet .stripe{height:6px;background:linear-gradient(90deg,var(--blue) 50%,var(--lime) 50%)}
.mwp .sheet .in{padding:clamp(20px,4vw,40px)}
.mwp .sheet .top{display:flex;justify-content:space-between;align-items:flex-start;gap:16px;margin-bottom:22px}
.mwp .sheet .top img{height:40px}
.mwp .sheet .ref{text-align:right;font-size:12px;color:var(--faint);line-height:1.6}
.mwp .sheet h3{font-size:clamp(22px,2.6vw,28px);margin:0 0 4px;letter-spacing:-.02em}
.mwp .notice{margin:18px 0 22px;padding:12px 14px;border-radius:12px;background:var(--wash);font-size:13.5px;color:var(--soft)}
.mwp .notice b{color:var(--ink)}
.mwp .lbl{font-size:12px;letter-spacing:.12em;text-transform:uppercase;color:var(--faint);font-weight:700;margin:26px 0 10px}
.mwp .facts{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
.mwp .fact{display:flex;flex-direction:column;gap:2px;border:1px solid var(--line);border-radius:12px;padding:9px 12px;background:var(--field);min-width:0;transition:border-color .15s}
.mwp .fact:focus-within{border-color:var(--blue)}
.mwp .fact span{font-size:11px;letter-spacing:.08em;text-transform:uppercase;color:var(--faint);font-weight:700}
.mwp .fact.wide{grid-column:1/-1}
.mwp .fact textarea{border:0;padding:0;margin:0;font:inherit;font-size:15px;font-weight:500;line-height:1.4;color:var(--ink);background:transparent;min-width:0;width:100%;outline:none;resize:none;overflow:hidden;display:block;white-space:pre-wrap;overflow-wrap:anywhere}
.mwp .fact textarea::placeholder{color:var(--faint);font-weight:400}
.mwp .addfacts{display:flex;flex-wrap:wrap;gap:8px;margin-top:10px}
.mwp .addfacts button{border:1px dashed var(--line);background:transparent;border-radius:999px;padding:7px 13px;font-size:13.5px;color:var(--soft);font-weight:500}
.mwp .addfacts button:hover{border-color:var(--ink);color:var(--ink)}
.mwp .hint{font-size:13px;color:var(--faint);margin:-4px 0 10px}
.mwp .added{display:inline-flex;align-items:center;gap:8px;margin-top:10px;font-size:13.5px;font-weight:600;color:var(--ink);background:var(--wash);border:1px solid var(--line);border-radius:999px;padding:6px 6px 6px 12px}
.mwp .added button{border:0;background:var(--btn);color:var(--btnInk);border-radius:999px;padding:5px 12px;font-size:13px;font-weight:600}
.mwp .item{display:grid;grid-template-columns:64px minmax(0,1fr) auto;gap:14px;align-items:start;padding:14px 0;border-top:1px solid var(--line)}
.mwp .item .th{width:64px;height:64px;border-radius:10px;background:var(--wash) center/cover no-repeat;border:1px solid var(--line)}
.mwp .item .t{font-weight:600;font-size:15px;line-height:1.3}
.mwp .item .m2{font-size:13px;color:var(--soft);margin-top:2px}
.mwp .item .nt{display:block;margin-top:8px;width:100%;border:1px solid transparent;border-radius:8px;padding:6px 8px;font:inherit;font-size:13px;line-height:1.45;color:var(--soft);background:var(--wash);resize:none;overflow:hidden;white-space:pre-wrap;overflow-wrap:anywhere}
.mwp .area{display:flex;justify-content:space-between;align-items:baseline;gap:12px;margin:18px 0 2px;padding:8px 12px;border-radius:10px;background:var(--wash);font-weight:700;font-size:14px}
.mwp .area span{font-weight:500;font-size:12.5px;color:var(--faint);white-space:nowrap}
.mwp .pane.q{container-type:inline-size}
@container (max-width:620px){.mwp .item{grid-template-columns:52px minmax(0,1fr)}.mwp .item .th{width:52px;height:52px}.mwp .item .side{grid-column:2;flex-direction:row!important;align-items:center!important;gap:14px}.mwp .item .side .rm{margin:0}}
.mwp .item .nt:focus{border-color:var(--line);background:var(--field)}
.mwp .qty{display:flex;align-items:center;border:1px solid var(--line);border-radius:999px;overflow:hidden;height:38px}
.mwp .qty button{width:36px;height:38px;border:0;background:transparent;font-size:18px;color:var(--ink)}
.mwp .qty input{width:52px;text-align:center;border:0;font:inherit;font-size:15px;font-weight:600;font-variant-numeric:tabular-nums;color:var(--ink);background:transparent;-moz-appearance:textfield}
.mwp .qty input::-webkit-inner-spin-button{-webkit-appearance:none}
.mwp .rm{border:0;background:none;color:var(--faint);font-size:13px;margin-top:8px;text-decoration:underline;text-underline-offset:3px}
.mwp .empty{padding:28px 0;color:var(--faint);font-size:15px;text-align:center}
.mwp .assume li{color:var(--soft);font-size:14px;margin:4px 0}
.mwp .warn{font-size:13px;color:#b7791f;background:rgba(251,191,36,.12);border-radius:10px;padding:10px 12px;margin-top:12px}
.mwp .qfoot{display:flex;gap:10px;flex-wrap:wrap;padding:14px clamp(16px,3vw,28px);border-top:1px solid var(--line);background:var(--card)}
.mwp .qfoot .btn{flex:1 1 200px}
/* request sheet */
.mwp .scrim{position:fixed;inset:0;z-index:50;background:rgba(17,20,24,.4);display:flex;align-items:center;justify-content:center;padding:20px;animation:mwpf .2s}
@keyframes mwpf{from{opacity:0}}
.mwp .dlg{width:min(560px,100%);max-height:calc(100dvh - 40px);overflow-y:auto;background:var(--card);color:var(--ink);border-radius:24px;padding:28px;box-shadow:0 40px 80px -30px rgba(0,0,0,.5)}
.mwp .dlg h3{margin:0 0 6px;font-size:22px;letter-spacing:-.02em}
.mwp .dlg p{margin:0 0 18px;color:var(--soft);font-size:15px}
.mwp .form{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}
.mwp .form label{display:flex;flex-direction:column;gap:5px;font-size:13px;font-weight:600;color:var(--soft)}
.mwp .form .w{grid-column:1/-1}
.mwp .form input,.mwp .form select{border:1px solid var(--line);border-radius:12px;padding:12px;font:inherit;font-size:16px;color:var(--ink);background:var(--field);min-width:0}
.mwp .err{color:#b42318;font-size:14px;margin-top:12px}
.mwp .ok{text-align:center;padding:8px 0}
.mwp .ok .tick{width:56px;height:56px;border-radius:50%;margin:0 auto 14px;background:linear-gradient(135deg,var(--blue),var(--lime));display:flex;align-items:center;justify-content:center;color:#fff;font-size:28px;font-weight:700}
.mwp .ok .row{display:flex;flex-direction:column;gap:10px;margin-top:18px}
/* phones and narrow tablets: one pane at a time */
@media (max-width:899px){
  .mwp .ws{grid-template-columns:1fr;padding:0;gap:0;height:calc(100dvh - 58px - env(safe-area-inset-top))}
  .mwp .pane{border:0;border-radius:0}
  .mwp .comp{padding-bottom:calc(12px + env(safe-area-inset-bottom))}
  .mwp .qfoot{padding-bottom:calc(14px + env(safe-area-inset-bottom))}
  .mwp .ws[data-tab=chat] .pane.q,.mwp .ws[data-tab=plan] .pane.c{display:none}
  .mwp .tabs{display:flex;gap:4px;padding:4px;background:var(--wash);border-radius:999px}
  .mwp .tabs button{border:0;background:transparent;border-radius:999px;padding:7px 14px;font-size:14px;font-weight:600;color:var(--soft)}
  .mwp .tabs button[aria-pressed=true]{background:var(--card);color:var(--ink);box-shadow:0 1px 3px rgba(0,0,0,.08)}
  .mwp .bar img{height:28px}
  .mwp .steps{grid-template-columns:1fr}
  .mwp .form{grid-template-columns:1fr}
  .mwp .doc{padding:12px}
  .mwp .sheet{border-radius:12px}
  .mwp .item{grid-template-columns:52px minmax(0,1fr);}
  .mwp .item .th{width:52px;height:52px}
  .mwp .item .side{grid-column:2;display:flex;align-items:center;gap:14px}
  .mwp .item .side .rm{margin:0}
  .mwp .dlg{border-radius:22px 22px 0 0;align-self:flex-end;max-height:92dvh;padding:24px 20px calc(24px + env(safe-area-inset-bottom))}
  .mwp .scrim{padding:0;align-items:flex-end}
}
@media (max-width:899px) and (orientation:landscape) and (max-height:520px){.mwp .bar{padding-top:6px;padding-bottom:6px}.mwp .ws{height:calc(100dvh - 46px)}.mwp .hero{padding-top:28px}}
/* dual-screen devices: one pane per screen, the hinge between them */
@media (horizontal-viewport-segments:2){
  .mwp .ws{grid-template-columns:env(viewport-segment-width 0 0) env(viewport-segment-width 1 0);column-gap:calc(env(viewport-segment-left 1 0) - env(viewport-segment-right 0 0));padding:0;height:calc(100dvh - 66px)}
  .mwp .ws[data-tab] .pane{display:flex}
  .mwp .tabs{display:none}
  .mwp .pane{border-radius:0;border-width:0 0 0 0}
}
@media (vertical-viewport-segments:2){
  .mwp .ws{grid-template-columns:1fr;grid-template-rows:calc(env(viewport-segment-height 0 0) - 66px) env(viewport-segment-height 0 1);row-gap:calc(env(viewport-segment-top 0 1) - env(viewport-segment-bottom 0 0));padding:0;height:auto}
  .mwp .ws[data-tab] .pane{display:flex}
  .mwp .tabs{display:none}
}
@media (min-width:1800px){.mwp{font-size:17px}.mwp .ws{gap:28px}}
@media (prefers-reduced-motion:reduce){.mwp *{animation:none!important;transition:none!important}}
`;

// Assistant text: paragraphs, "- " bullets and **bold**, rendered as elements (never as HTML).
function Rich({ text }) {
  const blocks = []; let list = null;
  String(text || '').split('\n').forEach((line) => {
    const t = line.trim();
    if (/^[-*•]\s+/.test(t)) { if (!list) { list = []; blocks.push({ list }); } list.push(t.replace(/^[-*•]\s+/, '')); }
    else { list = null; if (t) blocks.push({ p: t }); }
  });
  const inline = (s) => s.split(/(\*\*[^*]+\*\*)/g).map((x, i) => (/^\*\*[^*]+\*\*$/.test(x) ? <strong key={i}>{x.slice(2, -2)}</strong> : <React.Fragment key={i}>{x}</React.Fragment>));
  return blocks.map((b, i) => (b.list ? <ul key={i}>{b.list.map((l, j) => <li key={j}>{inline(l)}</li>)}</ul> : <p key={i}>{inline(b.p)}</p>));
}

// ---- attachments ----
const ICONS = {
  pdf: <><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" /><path d="M14 3v5h5" /><path d="M9 14h6M9 17h4" /></>,
  drawing: <><path d="M3 21h18" /><path d="M4 17V5h6v4h10v8" /><path d="M10 9v8M14 13h3" /></>,
  sheet: <><rect x="4" y="3" width="16" height="18" rx="2" /><path d="M4 9h16M4 15h16M10 3v18" /></>,
  slides: <><rect x="3" y="4" width="18" height="13" rx="2" /><path d="M12 17v4M8 21h8" /></>,
  doc: <><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" /><path d="M14 3v5h5" /><path d="M9 12h6M9 15h6M9 18h3" /></>,
  image: <><rect x="3" y="4" width="18" height="16" rx="2" /><circle cx="9" cy="10" r="1.8" /><path d="m21 16-5-5-9 9" /></>,
};
const Svg = ({ children, size = 20 }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>;
function FileTile({ f }) {
  const kind = kindOf(f.type);
  return f.thumb ? <span className="ftile" style={{ backgroundImage: 'url(' + f.thumb + ')' }} /> : <span className={'ftile ' + kind}><Svg>{ICONS[kind]}</Svg></span>;
}
const fileFacts = (f) => KIND_LABEL[kindOf(f.type)] + ' \u00b7 ' + sizeLabel(f.size);
// A file the customer attached, as it shows in their own message: a picture, or a card with the file's name.
function MessageFile({ f, onOpen }) {
  if (f.thumb) return <button type="button" className="mimg" onClick={() => onOpen(f)} aria-label={'Open ' + f.name} title={f.name}><img src={f.thumb} alt={f.name} /></button>;
  return <button type="button" className="mfile" onClick={() => onOpen(f)} title={'Open ' + f.name}><FileTile f={f} /><span className="fmeta"><b>{f.name}</b><span>{fileFacts(f)}</span></span></button>;
}

function ManufacturerReference({ url }) {
  return url ? <a href={url} target="_blank" rel="noopener noreferrer" style={{ color: 'var(--ink)', fontSize: 12, display: 'block', marginTop: 6 }}>Manufacturer reference</a> : null;
}

function ProductCard({ p, onAdd, added }) {
  return (
    <div className="pc" data-product={p.code}>
      <div className="img" style={p.image ? { backgroundImage: 'url(' + p.image + ')' } : undefined} role="img" aria-label={p.name || p.code} />
      <div className="bd">
        <div className="v">{p.vendor}</div>
        <div className="n">{p.name || p.series || p.code}</div>
        <div className="c">Model {p.code}</div>
        {p.specs && <div className="s">{p.specs}</div>}
        <ManufacturerReference url={p.referenceUrl} />
        <button type="button" className={'btn sm' + (added ? ' ghost' : '')} onClick={() => onAdd(p)} style={{ marginTop: 10 }} disabled={added}>{added ? 'In your plan' : 'Add to plan'}</button>
      </div>
    </div>
  );
}

function Landing({ onStart, vendors }) {
  return (
    <>
      <section className="hero">
        <div className="kicker"><i />Midwest Furniture Planner</div>
        <h1>Plan your space in minutes.</h1>
        <p className="lede">Describe your classroom, library, office or commons. Explore real furniture from the brands Midwest carries, and leave with a planning quote you can download and share.</p>
        <div className="ctas">
          <button type="button" className="btn" onClick={onStart} data-cta="start">Start planning</button>
          <span className="note">Free. No account needed.</span>
        </div>
      </section>
      <section className="steps" aria-label="How it works">
        <div className="step"><b>01</b><h3>Describe your space</h3><p>Room type, how many people, size and timeline, in your own words.</p></div>
        <div className="step"><b>02</b><h3>Explore options</h3><p>Real products from manufacturer catalogues, with alternatives and quantities.</p></div>
        <div className="step"><b>03</b><h3>Download your plan</h3><p>A clean planning quote as a PDF. Ask Midwest for pricing when you are ready.</p></div>
      </section>
      {vendors.length > 0 && <section className="brands"><h4>Brands in the planner</h4><div>{vendors.slice(0, 40).map((v) => <span key={v}>{v}</span>)}</div></section>}
      <footer className="foot"><span>Midwest Educational Furnishings</span><span>Planning quotes are not priced offers. Pricing and availability are confirmed by Midwest.</span></footer>
    </>
  );
}

// A rep's share link (midwestaios.com/plan?rep=jim-lindner, or ?rep=S005) makes that rep this visitor's choice. It is
// remembered on this device, so a customer who comes back later still reaches the rep who sent them.
const REP_KEY = 'mw_plan_rep';
function linkedRepWanted() {
  let v = '';
  try { v = (new URLSearchParams(location.search).get('rep') || '').trim().slice(0, 60); } catch (e) { v = ''; }
  try { if (v) localStorage.setItem(REP_KEY, v); else v = localStorage.getItem(REP_KEY) || ''; } catch (e) { }
  return v;
}
export function matchRep(reps, wanted) {
  const w = String(wanted || '').trim().toLowerCase();
  if (!w) return '';
  const hit = (reps || []).find((r) => String(r.id || '').toLowerCase() === w || String(r.slug || '') === w);
  return hit ? hit.id : '';
}

function RequestDialog({ plan, onClose, refId, campaign, reps = [], linkedRep = '', defaultRep = '' }) {
  const [f, setF] = useState({ name: '', email: '', phone: '', company: plan.project.organization || '', title: '', city: '', state: '' });
  // Who the customer would like to talk with (the reps Midwest offers) and when to reach them; both optional.
  const [rep, setRep] = useState(linkedRep); const [bestTime, setBestTime] = useState('');
  const defName = (reps.find((r) => r.id === defaultRep) || {}).name || '';
  const [busy, setBusy] = useState(false); const [err, setErr] = useState(''); const [done, setDone] = useState(null);
  const reqId = useRef(uid());   // the same id on every retry, so a repeat never makes a second card
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const send = async (e) => {
    e.preventDefault(); if (busy) return; setBusy(true); setErr('');
    const r = await post('request', { requestId: reqId.current, refId, contact: f, plan: planPayload(plan), campaign, preferredRep: rep, bestTime });
    setBusy(false);
    if (r.ok) setDone(r); else setErr(r.error);
  };
  return (
    <div className="scrim" onClick={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <div className="dlg" role="dialog" aria-modal="true" aria-label="Request a priced quote">
        {done ? (
          <div className="ok" data-request="saved">
            <div className="tick">&#10003;</div>
            <h3>Your request is in</h3>
            <p data-request-rep>{done.rep ? done.rep + ' from Midwest has your plan and will follow up with pricing.' : 'Midwest has your plan and will follow up with pricing.'} Keep your PDF for your records.</p>
            <div className="row">
              {done.booking && <a className="btn" href={done.booking} target="_blank" rel="noopener noreferrer" style={{ textDecoration: 'none' }} data-booking>{done.rep ? 'Book a call with ' + done.rep.split(' ')[0] : 'Book a call with Midwest'}</a>}
              {!done.booking && done.repEmail && <a className="btn" href={'mailto:' + done.repEmail + '?subject=' + encodeURIComponent('My Furniture Planner request') + '&body=' + encodeURIComponent('Hi ' + (done.rep ? done.rep.split(' ')[0] : '') + ',\n\nI just sent my plan through the Furniture Planner. ' + (bestTime ? 'The best time to reach me is ' + bestTime + '.' : '') + '\n\n' + f.name)} target="_blank" rel="noopener noreferrer" style={{ textDecoration: 'none' }} data-rep-email>{done.rep ? 'Email ' + done.rep.split(' ')[0] : 'Email Midwest'}</a>}
              <button type="button" className="btn ghost" onClick={onClose}>Back to my plan</button>
            </div>
          </div>
        ) : (
          <form onSubmit={send}>
            <h3>Request a priced quote</h3>
            <p>Midwest will price your plan and reach out. Nothing is ordered and there is no commitment.</p>
            <div className="form">
              <label>Your name<input required autoComplete="name" value={f.name} onChange={set('name')} /></label>
              <label>Email<input required type="email" autoComplete="email" value={f.email} onChange={set('email')} /></label>
              <label>Phone<input type="tel" autoComplete="tel" value={f.phone} onChange={set('phone')} /></label>
              <label>Title<input autoComplete="organization-title" value={f.title} onChange={set('title')} /></label>
              <label className="w">School or company<input required autoComplete="organization" value={f.company} onChange={set('company')} /></label>
              <label>City<input autoComplete="address-level2" value={f.city} onChange={set('city')} /></label>
              <label>State<input autoComplete="address-level1" value={f.state} onChange={set('state')} /></label>
              {reps.length > 0 && <label className="w">Who would you like to talk with?<select value={rep} onChange={(e) => setRep(e.target.value)} data-request-rep-pick>
                <option value="">{defName ? "I don't know my rep (" + defName + " will help you)" : 'No preference, Midwest will match you'}</option>
                {reps.map((r) => <option key={r.id} value={r.id}>{r.name}{r.area ? ', ' + r.area : ''}</option>)}
              </select></label>}
              <label className="w">Best time to reach you (optional)<input placeholder="For example, weekday mornings" maxLength={120} value={bestTime} onChange={(e) => setBestTime(e.target.value)} data-request-time /></label>
            </div>
            {err && <div className="err" role="alert">{err}</div>}
            <div style={{ display: 'flex', gap: 10, marginTop: 20, flexWrap: 'wrap' }}>
              <button type="submit" className="btn" disabled={busy} style={{ flex: '1 1 200px' }}>{busy ? 'Sending' : 'Send request'}</button>
              <button type="button" className="btn ghost" onClick={onClose} disabled={busy}>Cancel</button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

export default function Planner() {
  const kept = useMemo(() => load(), []);
  const [view, setView] = useState(kept && kept.messages && kept.messages.length ? 'plan' : 'landing');
  const [messages, setMessages] = useState((kept && kept.messages) || []);
  const [plan, setPlan] = useState((kept && kept.plan) || EMPTY_PLAN);
  const [restored, setRestored] = useState(() => !kept?.plan?.items?.length && !kept?.messages?.some(m => m.products?.length));
  const [catalogError, setCatalogError] = useState('');
  const [ref] = useState(() => (kept && kept.ref) || 'MW-' + uid().slice(0, 8).toUpperCase());
  const [draft, setDraft] = useState(''); const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState('chat'); const [asking, setAsking] = useState(false); const [vendors, setVendors] = useState([]); const [reps, setReps] = useState([]); const [defaultRep, setDefaultRep] = useState('');
  const [repWanted] = useState(() => linkedRepWanted());
  const [opening, setOpening] = useState(''); const ta = useRef(null);
  // Files being added: in the tray above the message box until they are sent (or straight onto the quote).
  const [pending, setPending] = useState([]); const [attachNote, setAttachNote] = useState(''); const [menu, setMenu] = useState(false); const [dragging, setDragging] = useState(0);
  const fileInput = useRef(null); const photoInput = useRef(null); const cameraInput = useRef(null); const target = useRef('chat'); const plusBtn = useRef(null); const menuRef = useRef(null);
  const grow = useCallback((el) => { if (el) { el.style.height = 'auto'; el.style.height = el.scrollHeight + 'px'; } }, []);
  // Details and notes grow to show every line, after any change to the plan and when the screen turns or resizes.
  useEffect(() => { const all = () => document.querySelectorAll('.mwp .fact textarea, .mwp .item .nt').forEach(grow); all(); window.addEventListener('resize', all); return () => window.removeEventListener('resize', all); });
  const [unknown, setUnknown] = useState([]); const [scrolled, setScrolled] = useState(false); const [pdfBusy, setPdfBusy] = useState(false);
  const campaign = useMemo(() => campaignNow(), []);
  // The visitor's own choice wins; otherwise the look Midwest set as the default (Users & Permissions >> Furniture Planner).
  const chosen = useMemo(() => { try { const t = localStorage.getItem('mw_plan_theme'); return t === 'dark' || t === 'light' ? t : ''; } catch (e) { return ''; } }, []);
  const [theme, setTheme] = useState(chosen || 'light');
  const flip = () => setTheme((t) => { const n = t === 'dark' ? 'light' : 'dark'; try { localStorage.setItem('mw_plan_theme', n); } catch (e) { } return n; });
  useEffect(() => {
    const bg = theme === 'dark' ? '#000000' : '#ffffff';
    document.body.style.background = bg; document.documentElement.style.background = bg; document.documentElement.style.colorScheme = theme === 'dark' ? 'dark' : 'only light';
    const meta = (name) => { let m = document.querySelector('meta[name="' + name + '"]'); if (!m) { m = document.createElement('meta'); m.setAttribute('name', name); document.head.appendChild(m); } return m; };
    meta('color-scheme').setAttribute('content', theme === 'dark' ? 'dark' : 'only light');
    meta('theme-color').setAttribute('content', bg);
    meta('darkreader-lock');   // Dark Reader and similar extensions: this page has its own light and dark looks
  }, [theme]);
  const end = useRef(null);
  const restoreGeneration = useRef(0);
  const restore = useCallback(async () => {
    const generation = ++restoreGeneration.current;
    setCatalogError('');
    const oldProducts = new Map((kept?.messages || []).slice().reverse().flatMap(m => m.products || []).map(p => [p.id, p]));
    const result = await post('validate', { plan: planPayload(kept?.plan || EMPTY_PLAN), products: [...oldProducts.values()].slice(0, 250).map(planLine) });
    if (generation !== restoreGeneration.current) return;
    if (!result.ok) { setCatalogError(result.error); return; }
    const validProducts = new Map(result.products.map(p => [p.id, p]));
    setMessages(current => current.map(m => {
      if (!m.products?.length) return m;
      const products = m.products.map(p => validProducts.get(p.id)).filter(Boolean);
      if (products.length === m.products.length) return { ...m, products };
      return { ...m, text: 'Some options from this earlier reply are no longer available in the Furniture Planner.', products, added: 0 };
    }));
    setPlan({ ...result.plan, files: (kept?.plan?.files || []).slice(0, MAX_FILES) });
    setUnknown(result.plan.unknown);
    setRestored(true);
  }, [kept]);
  useEffect(() => {
    if (!restored) restore();
  }, [restored, restore]);
  useEffect(() => { if (restored) save({ messages, plan, ref }); }, [messages, plan, ref, restored]);
  useEffect(() => { fetch(API + '?op=config').then((r) => r.json()).then((d) => { setVendors(Array.isArray(d.vendors) ? d.vendors : []); setReps(Array.isArray(d.reps) ? d.reps : []); setDefaultRep(typeof d.defaultRep === 'string' ? d.defaultRep : ''); if (!chosen && d.theme === 'dark') setTheme('dark'); }).catch(() => { }); }, []);
  useEffect(() => { document.title = 'Midwest Furniture Planner'; const on = () => setScrolled(window.scrollY > 4); window.addEventListener('scroll', on); return () => window.removeEventListener('scroll', on); }, []);
  useEffect(() => { if (end.current) end.current.scrollIntoView({ behavior: 'smooth', block: 'end' }); }, [messages, busy]);
  const inPlan = useMemo(() => new Set(plan.items.map((i) => i.id)), [plan.items]);
  const ready = pending.filter((f) => f.status === 'ready');
  const uploading = pending.some((f) => f.status === 'uploading');
  const send = useCallback(async (text) => {
    const t = String(text || '').trim();
    const files = pending.filter((f) => f.status === 'ready').map(({ path, name, type, size, thumb }) => ({ path, name, type, size, ...(thumb ? { thumb } : {}) }));
    if ((!t && !files.length) || busy || !restored || pending.some((f) => f.status === 'uploading')) return;
    const next = [...messages, { role: 'user', text: t, ...(files.length ? { files } : {}) }];
    const withFiles = files.length ? { ...plan, files: addFiles(plan.files, files) } : plan;
    setMessages(next); setDraft(''); if (ta.current) ta.current.style.height = '48px'; setBusy(true);
    if (files.length) { setPending((x) => x.filter((f) => f.status !== 'ready')); setPlan((x) => ({ ...x, files: addFiles(x.files, files) })); }
    const r = await post('chat', { messages: next.map((m) => ({ role: m.role, text: m.text, ...(m.files ? { files: m.files.map(fileLine) } : {}) })), plan: planPayload(withFiles) });
    setBusy(false);
    if (!r.ok) { setMessages([...next, { role: 'assistant', text: r.error, failed: true }]); return; }
    if (r.plan) { setPlan((x) => ({ project: { ...x.project, ...r.plan.project }, items: r.plan.items, assumptions: r.plan.assumptions, files: x.files || [] })); }
    setUnknown(Array.isArray(r.unknown) ? r.unknown : []);
    setMessages([...next, { role: 'assistant', text: r.reply || 'Here is what I found.', products: r.products || [], added: Number(r.added) || 0 }]);
  }, [messages, plan, busy, restored, pending]);
  // Adds files from the + menu, a drop or a paste. Each one uploads at once, with its own progress; a file the planner
  // cannot take says why. Into the chat tray (sent with the next message), or straight onto the quote.
  const attach = (list, where = 'chat') => {
    const files = Array.from(list || []); if (!files.length) return;
    const room = MAX_FILES - (plan.files || []).length - pending.filter((f) => f.status !== 'error').length;
    const notes = [];
    files.forEach((file, i) => {
      if (i >= room) { if (i === room) notes.push('A plan holds up to ' + MAX_FILES + ' files.'); return; }
      const why = rejectReason(file); if (why) { notes.push(why); return; }
      const id = uid();
      setPending((x) => [...x, { id, name: file.name, type: file.type, size: file.size, status: 'uploading', progress: 0.02, where }]);
      const patch = (p) => setPending((x) => x.map((f) => (f.id === id ? { ...f, ...p } : f)));
      readablePhoto(file).then((ready) => {
        if (ready !== file) patch({ name: ready.name, type: ready.type, size: ready.size });
        thumbnail(ready).then((thumb) => { if (thumb) patch({ thumb }); });
        return uploadAttachment(ready, (progress) => patch({ progress }));
      }).then((rec) => {
        if (where === 'plan') {
          setPending((x) => { const me = x.find((f) => f.id === id); if (me) setPlan((pl) => ({ ...pl, files: addFiles(pl.files, [{ ...rec, ...(me.thumb ? { thumb: me.thumb } : {}) }]) })); return x.filter((f) => f.id !== id); });
        } else patch({ ...rec, status: 'ready', progress: 1 });
      }).catch((e) => patch({ status: 'error', error: 'Could not upload: ' + ((e && e.message) || 'please try again') + '.' }));
    });
    setAttachNote(notes.join(' '));
  };
  const pick = (where, from) => { target.current = where; setMenu(false); const el = (from === 'camera' ? cameraInput : from === 'photos' ? photoInput : fileInput).current; if (el) { el.value = ''; el.click(); } };
  const dropPending = (id) => setPending((x) => x.filter((f) => f.id !== id));
  const removeFile = (path) => setPlan((x) => ({ ...x, files: (x.files || []).filter((f) => f.path !== path) }));
  const openFile = async (f) => { if (!(await openAttachment(f))) setAttachNote('That file could not be opened just now. Please try again.'); };
  // The menu closes on a tap outside it or Escape.
  useEffect(() => {
    if (!menu) return undefined;
    const away = (e) => { if (menuRef.current && !menuRef.current.contains(e.target) && plusBtn.current && !plusBtn.current.contains(e.target)) setMenu(false); };
    const esc = (e) => { if (e.key === 'Escape') { setMenu(false); if (plusBtn.current) plusBtn.current.focus(); } };
    document.addEventListener('pointerdown', away); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', away); document.removeEventListener('keydown', esc); };
  }, [menu]);
  useEffect(() => { if (!attachNote) return undefined; const t = setTimeout(() => setAttachNote(''), 9000); return () => clearTimeout(t); }, [attachNote]);
  const hasFiles = (e) => Array.from((e.dataTransfer && e.dataTransfer.types) || []).includes('Files');
  const add = async (p) => {
    const result = await post('validate', { products: [planLine(p)] });
    const item = result.products?.[0];
    setCatalogError(item ? '' : result.error || 'This product is no longer available in the Furniture Planner.');
    if (!item) {
      if (result.ok) setMessages(current => current.map(m => m.products ? { ...m, products: m.products.filter(product => product.id !== p.id) } : m));
      return;
    }
    setPlan(current => current.items.some(i => i.id === item.id) ? current : { ...current, items: [...current.items, item] });
  };
  const setItem = (id, patch) => setPlan((x) => ({ ...x, items: x.items.map((i) => (i.id === id ? { ...i, ...patch } : i)) }));
  const remove = (id) => setPlan((x) => ({ ...x, items: x.items.filter((i) => i.id !== id) }));
  const setFact = (k) => (e) => { const v = e.target.value; setPlan((x) => ({ ...x, project: { ...x.project, [k]: v } })); };
  const visibleItems = restored ? plan.items : [];
  const pieces = visibleItems.reduce((n, i) => n + (Number(i.qty) || 0), 0);
  const checkPlan = async () => {
    setCatalogError('');
    const result = await post('validate', { plan: planPayload(plan) });
    if (!result.ok) { setCatalogError(result.error); return null; }
    const submitted = new Set(plan.items.map(item => item.id));
    const checked = new Map(result.plan.items.map(item => [item.id, item]));
    setPlan(current => ({
      ...current,
      items: current.items.flatMap(item => {
        if (!submitted.has(item.id)) return [item];
        const product = checked.get(item.id);
        return product ? [{ ...product, qty: item.qty, note: item.note, area: item.area }] : [];
      }),
    }));
    setUnknown(result.plan.unknown);
    return result.plan;
  };
  const makePdf = async (checkedPlan) => {
    const [{ buildPlanPdf }, logo] = await Promise.all([import('./planPdf.js'), fetch('/mw-logo.png').then((r) => r.arrayBuffer()).catch(() => null)]);
    return buildPlanPdf({ plan: checkedPlan, logoBytes: logo, refId: ref, files: plan.files || [] });
  };
  // The PDF opens in a new tab, every time it is pressed. The tab is opened at the tap (so no browser blocks it)
  // and pointed at the file once it is made; if a browser refuses new tabs, the file downloads instead.
  const download = async () => {
    if (pdfBusy) return;
    let tab = null; try { tab = window.open('', '_blank'); } catch (e) { tab = null; }
    if (tab) { try { tab.document.title = 'Midwest planning quote'; tab.document.body.style.cssText = 'margin:0;font:16px -apple-system,system-ui,sans-serif;color:#5b636e;display:flex;align-items:center;justify-content:center;height:100vh'; tab.document.body.textContent = 'Preparing your planning quote...'; } catch (e) { } }
    setPdfBusy(true);
    try {
      const checked = await checkPlan();
      if (!checked?.items.length) { if (tab && !tab.closed) tab.close(); return; }
      const bytes = await makePdf(checked);
      const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
      if (tab && !tab.closed) tab.location.href = url;
      else { const a = document.createElement('a'); a.href = url; a.download = 'Midwest-planning-quote-' + ref + '.pdf'; a.rel = 'noopener'; document.body.appendChild(a); a.click(); a.remove(); }
      setTimeout(() => URL.revokeObjectURL(url), 10 * 60 * 1000);
    } catch (e) { if (tab && !tab.closed) tab.close(); }
    finally { setPdfBusy(false); }
  };
  const reset = () => { if (!window.confirm('Start a new plan? This clears the conversation and the plan on this device.')) return; restoreGeneration.current++; setMessages([]); setPlan(EMPTY_PLAN); setPending([]); setAttachNote(''); setUnknown([]); setCatalogError(''); setRestored(true); };
  const facts = [['room', 'Space', 'Classroom, library, office'], ['organization', 'School or organization', 'Name'], ['headcount', 'People', 'How many'], ['age_group', 'Age group', 'Grade or ages'], ['dimensions', 'Room size', 'e.g. 30 x 32 ft'], ['timeline', 'Timeline', 'e.g. before August'], ['location', 'Location', 'City and state'], ['constraints', 'Needs', 'Storage, power, accessibility']];
  const shownFacts = facts.filter(([k]) => (plan.project[k] && String(plan.project[k]).trim()) || opening === k);
  const missingFacts = facts.filter(([k]) => !((plan.project[k] && String(plan.project[k]).trim()) || opening === k));

  return (
    <div className="mwp" data-view={view} data-theme={theme}>
      <style>{CSS}</style>
      <header className={'bar' + (scrolled || view === 'plan' ? ' edge' : '')}>
        <a href="/plan" onClick={(e) => { e.preventDefault(); setView('landing'); }} aria-label="Midwest Furniture Planner home"><img src={theme === 'dark' ? '/mw-logo-dark.png' : '/mw-logo.png'} alt="Midwest" width="60" height="34" /></a>
        <span className="sp" />
        <button type="button" className="theme" onClick={flip} aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'} data-theme-toggle>{theme === 'dark' ? <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="12" cy="12" r="4.5" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></svg> : <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round"><path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5Z" /></svg>}</button>
        {view === 'plan' ? (
          <>
            <div className="tabs" role="group" aria-label="Show">
              <button type="button" aria-pressed={tab === 'chat'} onClick={() => setTab('chat')}>Chat</button>
              <button type="button" aria-pressed={tab === 'plan'} onClick={() => setTab('plan')} data-tab-plan>Plan{visibleItems.length ? ' (' + visibleItems.length + ')' : ''}</button>
            </div>
            <button type="button" className="btn ghost sm" onClick={reset}><span className="long">New plan</span><span className="short">New</span></button>
          </>
        ) : <button type="button" className="btn sm" onClick={() => { setTab('chat'); setView('plan'); }}>Start planning</button>}
      </header>
      {view !== 'landing' && (!restored || catalogError) && <div className="warn" role="status" style={{ margin: 8 }}>
        {catalogError || 'Checking saved products against the current catalogues.'}
        {!restored && catalogError && <button type="button" className="btn ghost sm" onClick={restore}>Retry saved plan</button>}
      </div>}
      {view === 'landing' ? <Landing onStart={() => { setTab('chat'); setView('plan'); }} vendors={vendors} /> : (
        <main className="ws" data-tab={tab}>
          <section className="pane c" aria-label="Planning conversation"
            onDragEnter={(e) => { if (hasFiles(e)) { e.preventDefault(); setDragging((n) => n + 1); } }}
            onDragOver={(e) => { if (hasFiles(e)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } }}
            onDragLeave={(e) => { if (hasFiles(e)) setDragging((n) => Math.max(0, n - 1)); }}
            onDrop={(e) => { if (!hasFiles(e)) return; e.preventDefault(); setDragging(0); if (restored) attach(e.dataTransfer.files, 'chat'); }}>
            {dragging > 0 && <div className="drop" data-drop><Svg size={28}>{ICONS.pdf}</Svg><b>Drop to attach</b><span>Floor plans, photos, drawings or documents, up to 25 MB each</span></div>}
            <div className="msgs" aria-live="polite">
              <div className="m a"><div className="who"><i />Midwest Planner</div><p>Hi! Tell me about the space you are planning: what kind of room, about how many people, and anything I should know. I will suggest real furniture from the brands Midwest carries and build your planning quote as we go.</p>
                {!messages.length && <div className="starters" style={{ marginTop: 12 }}>{STARTERS.map((s) => <button key={s} type="button" className="chip" onClick={() => send(s)}>{s}</button>)}</div>}
              </div>
              {messages.map((m, i) => (
                <div key={i} className={'m ' + (m.role === 'user' ? 'u' : 'a')}>
                  {m.role === 'user' ? <>
                    {m.files && m.files.length > 0 && <div className="mfiles" data-message-files={m.files.length}>{m.files.map((f) => <MessageFile key={f.path} f={f} onOpen={openFile} />)}</div>}
                    {m.text && <div className="ubub">{m.text}</div>}
                  </> : <>
                    <div className="who"><i />Midwest Planner</div><Rich text={m.text} />
                    {m.added > 0 && <div className="added" data-added={m.added}>{m.added === 1 ? 'Added 1 item to your plan' : 'Added ' + m.added + ' items to your plan'}<button type="button" onClick={() => setTab('plan')}>View plan</button></div>}
                    {restored && m.products && m.products.length > 0 && <div className="cards" style={{ marginTop: 12 }}>{m.products.map((p) => <ProductCard key={p.id} p={p} onAdd={add} added={inPlan.has(p.id)} />)}</div>}
                  </>}
                </div>
              ))}
              {busy && <div className="m a"><div className="who"><i />Midwest Planner</div><div className="typing" aria-label="Thinking"><span /><span /><span /></div></div>}
              <div ref={end} />
            </div>
            <form className="comp" onSubmit={(e) => { e.preventDefault(); send(draft); }}>
              {menu && <div className="amenu" role="menu" ref={menuRef} aria-label="Attach">
                <button type="button" role="menuitem" className="cam" onClick={() => pick('chat', 'camera')} data-attach-camera><span className="ic"><Svg><path d="M4 8h3l2-3h6l2 3h3v11H4z" /><circle cx="12" cy="13" r="3.5" /></Svg></span><span><b>Take a photo</b><small>Open the camera</small></span></button>
                <button type="button" role="menuitem" onClick={() => pick('chat', 'photos')} data-attach-photo autoFocus><span className="ic"><Svg>{ICONS.image}</Svg></span><span><b>Photos</b><small>Choose from your pictures</small></span></button>
                <button type="button" role="menuitem" onClick={() => pick('chat')} data-attach-files><span className="ic"><Svg>{ICONS.pdf}</Svg></span><span><b>Files</b><small>Floor plan, PDF, CAD drawing or document</small></span></button>
                <div className="lim">Up to {MAX_FILES} files, 25 MB each. Midwest sees them with your request.</div>
              </div>}
              {attachNote && <div className="anote" role="alert" data-attach-note>{attachNote}<button type="button" onClick={() => setAttachNote('')}>Dismiss</button></div>}
              {pending.some((f) => f.where === 'chat') && <div className="tray" data-tray>{pending.filter((f) => f.where === 'chat').map((f) => (
                <div key={f.id} className={'fchip' + (f.status === 'error' ? ' bad' : '')} data-pending={f.status}>
                  <FileTile f={f} />
                  <span className="fmeta"><b title={f.name}>{f.name}</b><span>{f.status === 'error' ? f.error : f.status === 'uploading' ? 'Uploading ' + Math.round((f.progress || 0) * 100) + '%' : fileFacts(f)}</span></span>
                  <button type="button" className="fx" onClick={() => dropPending(f.id)} aria-label={'Remove ' + f.name}><Svg size={12}><path d="M6 6l12 12M18 6 6 18" /></Svg></button>
                  {f.status === 'uploading' && <span className="fbar" style={{ width: Math.round((f.progress || 0) * 100) + '%' }} />}
                </div>))}</div>}
              <div className="crow">
                <button type="button" className="plus" ref={plusBtn} aria-label="Attach files" aria-haspopup="menu" aria-expanded={menu} title="Attach a floor plan, photo or file" disabled={!restored} onClick={() => setMenu((v) => !v)} data-attach><Svg size={22}><path d="M12 5v14M5 12h14" /></Svg></button>
                <textarea ref={ta} rows={1} value={draft} placeholder={ready.length ? 'Add a note about your file (optional)' : 'Tell me about your space'} aria-label="Message" maxLength={2000}
                  onChange={(e) => { setDraft(e.target.value); e.target.style.height = '48px'; e.target.style.height = Math.min(160, Math.max(48, e.target.scrollHeight + 2)) + 'px'; }}
                  onPaste={(e) => { const fs = Array.from((e.clipboardData && e.clipboardData.files) || []); if (fs.length) { e.preventDefault(); attach(fs, 'chat'); } }}
                  onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(draft); } }} />
                <button type="submit" className="btn" disabled={!restored || busy || uploading || (!draft.trim() && !ready.length)} aria-label={uploading ? 'Waiting for your file to upload' : 'Send'} title={uploading ? 'Waiting for your file to upload' : undefined}>&#8593;</button>
              </div>
              <input ref={fileInput} type="file" multiple accept={ACCEPT} hidden onChange={(e) => { attach(e.target.files, target.current); e.target.value = ''; }} data-file-input />
              <input ref={photoInput} type="file" multiple accept="image/*" hidden onChange={(e) => { attach(e.target.files, target.current); e.target.value = ''; }} data-photo-input />
              <input ref={cameraInput} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { attach(e.target.files, target.current); e.target.value = ''; }} data-camera-input />
            </form>
          </section>
          <section className="pane q" aria-label="Your planning quote">
            <div className="qhead"><h2>Your planning quote</h2><span className="badge">No prices</span></div>
            <div className="doc">
              <article className="sheet" data-quote>
                <div className="stripe" />
                <div className="in">
                  <div className="top"><img src={theme === 'dark' ? '/mw-logo-dark.png' : '/mw-logo.png'} alt="Midwest" /><div className="ref">Planning quote<br />{ref}<br />{new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}</div></div>
                  <h3>{plan.project.room ? plan.project.room : 'Your furniture plan'}</h3>
                  <div style={{ color: 'var(--soft)', fontSize: 14 }}>{visibleItems.length ? pieces + (pieces === 1 ? ' piece' : ' pieces') + ' across ' + visibleItems.length + (visibleItems.length === 1 ? ' product' : ' products') : 'Products appear here as you plan.'}</div>
                  <div className="notice"><b>Planning quote, not a priced offer.</b> Products and quantities for review. Pricing, availability and lead times are confirmed by Midwest.</div>
                  <div className="lbl">Project</div>
                  <div className="hint">The planner fills these in as you chat. Tap any detail to change it.</div>
                  {shownFacts.length > 0 && <div className="facts">{shownFacts.map(([k, l, ph]) => <label key={k} className={'fact' + (String(plan.project[k] || '').length > 28 ? ' wide' : '')}><span>{l}</span><textarea rows={1} ref={grow} value={plan.project[k] || ''} onChange={(e) => { grow(e.target); setFact(k)(e); }} placeholder={ph} autoFocus={opening === k} onBlur={() => { if (opening === k) setOpening(''); }} data-fact={k} /></label>)}</div>}
                  {(missingFacts.length > 0 || !(plan.files || []).length) && <div className="addfacts">{missingFacts.map(([k, l]) => <button key={k} type="button" onClick={() => setOpening(k)} data-add-fact={k}>+ {l}</button>)}{!(plan.files || []).length && <button type="button" onClick={() => pick('plan')} disabled={!restored} data-add-files>+ Floor plan or file</button>}</div>}
                  {((plan.files || []).length > 0 || pending.some((f) => f.where === 'plan')) && <>
                    <div className="lbl">Floor plans and files</div>
                    <div className="qfiles" data-quote-files>
                      {(plan.files || []).map((f) => (
                        <div key={f.path} className="qfile" data-quote-file={f.name}>
                          <FileTile f={f} />
                          <span className="fmeta"><b title={f.name}>{f.name}</b><span>{fileFacts(f)}</span></span>
                          <span className="acts"><button type="button" onClick={() => openFile(f)}>Open</button><button type="button" onClick={() => removeFile(f.path)} aria-label={'Remove ' + f.name}>Remove</button></span>
                        </div>))}
                      {pending.filter((f) => f.where === 'plan').map((f) => (
                        <div key={f.id} className="qfile" data-pending={f.status}>
                          <FileTile f={f} />
                          <span className="fmeta"><b title={f.name}>{f.name}</b><span style={f.status === 'error' ? { color: '#b42318', whiteSpace: 'normal' } : undefined}>{f.status === 'error' ? f.error : 'Uploading ' + Math.round((f.progress || 0) * 100) + '%'}</span></span>
                          <span className="acts"><button type="button" onClick={() => dropPending(f.id)}>{f.status === 'error' ? 'Dismiss' : 'Cancel'}</button></span>
                        </div>))}
                    </div>
                    {(plan.files || []).length + pending.length < MAX_FILES && <div className="addfacts"><button type="button" onClick={() => pick('plan')} data-add-files>+ Add another file</button></div>}
                    <div className="hint" style={{ marginTop: 8 }}>Midwest receives these with your request.</div>
                  </>}
                  <div className="lbl">Furniture</div>
                  {restored && visibleItems.length === 0 && <div className="empty">Ask the planner for ideas, or add products from the suggestions.</div>}
                  {visibleItems.map((it, idx) => (
                    <React.Fragment key={it.id}>
                    {it.area && (idx === 0 || plan.items[idx - 1].area !== it.area) && <div className="area" data-area>{it.area}<span>{plan.items.filter((x) => x.area === it.area).reduce((n, x) => n + (Number(x.qty) || 0), 0).toLocaleString()} pieces</span></div>}
                    <div className="item" data-item={it.code}>
                      <div className="th" style={it.image ? { backgroundImage: 'url(' + it.image + ')' } : undefined} />
                      <div style={{ minWidth: 0 }}>
                        <div className="t">{it.name || it.series || it.code}</div>
                        <div className="m2">{it.vendor} &middot; Model {it.code}{it.page ? ' · catalogue page ' + it.page : ''}</div>
                        <ManufacturerReference url={it.referenceUrl} />
                        <textarea rows={1} ref={grow} className="nt" value={it.note || ''} placeholder="Add a note (finish, size, placement)" onChange={(e) => { grow(e.target); setItem(it.id, { note: e.target.value.slice(0, 200) }); }} aria-label={'Note for ' + it.code} />
                      </div>
                      <div className="side" style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end' }}>
                        <div className="qty">
                          <button type="button" aria-label="Fewer" onClick={() => setItem(it.id, { qty: Math.max(1, (Number(it.qty) || 1) - 1) })}>&minus;</button>
                          <input inputMode="numeric" value={it.qty} aria-label={'Quantity of ' + it.code} onChange={(e) => { const n = parseInt(e.target.value.replace(/\D/g, ''), 10); setItem(it.id, { qty: Number.isFinite(n) ? Math.min(100000, Math.max(1, n)) : 1 }); }} />
                          <button type="button" aria-label="More" onClick={() => setItem(it.id, { qty: Math.min(100000, (Number(it.qty) || 1) + 1) })}>+</button>
                        </div>
                        <button type="button" className="rm" onClick={() => remove(it.id)}>Remove</button>
                      </div>
                    </div>
                    </React.Fragment>
                  ))}
                  {unknown.length > 0 && <div className="warn">Not confirmed in the catalogues and left out: {unknown.join(', ')}. A Midwest specialist can help with these.</div>}
                  {plan.assumptions.length > 0 && <><div className="lbl">Assumptions</div><ul className="assume">{plan.assumptions.map((a, i) => <li key={i}>{a}</li>)}</ul></>}
                </div>
              </article>
            </div>
            <div className="qfoot">
              <button type="button" className="btn" onClick={async () => { if ((await checkPlan())?.items.length) setAsking(true); }} disabled={!visibleItems.length} data-request-open>Request a priced quote</button>
              <button type="button" className="btn ghost" onClick={download} disabled={!visibleItems.length || pdfBusy} data-download>{pdfBusy ? 'Preparing PDF' : 'Open PDF'}</button>
            </div>
          </section>
        </main>
      )}
      {asking && <RequestDialog plan={plan} onClose={() => setAsking(false)} refId={ref} campaign={campaign} reps={reps} linkedRep={matchRep(reps, repWanted)} defaultRep={defaultRep} />}
    </div>
  );
}
