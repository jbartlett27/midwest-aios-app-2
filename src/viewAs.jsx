// View as another user (J, Dec 3 2026). The master login (USR-000) picks Maureen, Dave or any other login and sees
// the app exactly as they see it: their pages, their role, their jobs. Master only: the server checks the master's own
// session before it answers (mw_view_as) and logs every start and stop. While viewing, a banner stays on screen with
// an exit button, and anything changed is stamped "<name> (viewed by Master Admin)", never as the other person alone.
// The DYFRENT Network tabs stay personal: someone else's messages are never opened from here.
import React, { useState, useEffect, useRef } from "react";

export const MASTER_ID = "USR-000";
export const VIEW_AS_KEY = "mw_view_as";
export const isMaster = (u) => !!(u && u.id === MASTER_ID);

// The user the app should behave as. Only the master can view as someone, and never as the master itself.
export function effectiveUser(signedIn, viewAs) {
  if (!isMaster(signedIn) || !viewAs || typeof viewAs !== "object" || typeof viewAs.id !== "string" || viewAs.id === MASTER_ID) return signedIn;
  return { ...viewAs, name: String(viewAs.name || viewAs.username || "User") + " (viewed by " + String(signedIn.name || "Master Admin") + ")", viewedBy: signedIn.id, viewAsName: String(viewAs.name || viewAs.username || "User") };
}
export function readViewAs() {
  try { const v = JSON.parse(sessionStorage.getItem(VIEW_AS_KEY)); return v && typeof v === "object" && typeof v.id === "string" ? v : null; } catch (e) { return null; }
}
export function saveViewAs(v) {
  try { if (v) sessionStorage.setItem(VIEW_AS_KEY, JSON.stringify(v)); else sessionStorage.removeItem(VIEW_AS_KEY); } catch (e) { /* private window */ }
}

const ROLE_COLOR = { admin: "#2dd4bf", office: "#a78bfa", sales: "#fbbf24" };
const when = (iso) => { try { return new Date(iso).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }); } catch (e) { return ""; } };

export function ViewAsBanner({ user, onExit }) {
  if (!user || !user.viewedBy) return null;
  const nm = user.viewAsName || "this user";
  return (
    <div data-view-as-banner role="status" style={{ position: "sticky", top: 0, zIndex: 50, display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap", padding: "10px 14px", marginBottom: 12, background: "#1a1405", border: "1px solid rgba(251,191,36,0.45)", borderRadius: 12, color: "#f0f0f0", fontSize: 13 }}>
      <span style={{ width: 8, height: 8, borderRadius: "50%", background: "#fbbf24", boxShadow: "0 0 8px rgba(251,191,36,0.6)", flexShrink: 0 }} />
      <span style={{ flex: 1, minWidth: 200, lineHeight: 1.5 }}>
        Viewing as <b>{nm}</b> ({user.role || "user"}). You see what {nm} sees. Anything you change is saved as you viewing as {nm}.
      </span>
      <button type="button" data-view-as-exit onClick={onExit} style={{ padding: "7px 14px", borderRadius: 8, border: "none", background: "#fbbf24", color: "#000", fontWeight: 700, fontSize: 12.5, cursor: "pointer", fontFamily: "inherit" }}>Exit view</button>
    </div>
  );
}

// The header button and its list of people. Shown only to the master login.
export function ViewAsPicker({ signedInUser, viewing, fetchUsers, fetchLog, onPick }) {
  const [open, setOpen] = useState(false);
  const [users, setUsers] = useState(null);
  const [log, setLog] = useState([]);
  const [busy, setBusy] = useState("");
  const wrap = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    let live = true;
    Promise.resolve(fetchUsers()).then(list => { if (live) setUsers(Array.isArray(list) ? list.filter(u => u && u.id !== MASTER_ID) : []); });
    Promise.resolve(fetchLog()).then(l => { if (live) setLog(Array.isArray(l) ? l.slice(0, 5) : []); });
    const away = (e) => { if (wrap.current && !wrap.current.contains(e.target)) setOpen(false); };
    const esc = (e) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", away); document.addEventListener("touchstart", away); document.addEventListener("keydown", esc);
    return () => { live = false; document.removeEventListener("mousedown", away); document.removeEventListener("touchstart", away); document.removeEventListener("keydown", esc); };
  }, [open]);   // eslint-disable-line react-hooks/exhaustive-deps
  if (!isMaster(signedInUser)) return null;
  const pick = async (u) => { setBusy(u.id); await onPick(u); setBusy(""); setOpen(false); };
  return (
    <div ref={wrap} style={{ position: "relative" }}>
      <button type="button" data-view-as-open aria-expanded={open} onClick={() => setOpen(o => !o)} title="See the app as another user"
        style={{ padding: "4px 10px", borderRadius: 6, border: "1px solid " + (viewing ? "rgba(251,191,36,0.5)" : "#222"), background: viewing ? "rgba(251,191,36,0.08)" : "transparent", color: viewing ? "#fbbf24" : "#a3a3a3", fontSize: 11, cursor: "pointer", fontFamily: "inherit" }}>
        View as
      </button>
      {open && (
        <div data-view-as-panel role="dialog" aria-label="View as" style={{ position: "absolute", top: "calc(100% + 8px)", right: 0, zIndex: 10002, width: 280, maxWidth: "calc(100vw - 32px)", boxSizing: "border-box", padding: 8, background: "#111111", border: "1px solid rgba(255,255,255,0.08)", borderRadius: 14, boxShadow: "0 16px 48px rgba(0,0,0,0.6)" }}>
          <div style={{ fontSize: 10, letterSpacing: ".2em", textTransform: "uppercase", color: "#2dd4bf", padding: "8px 10px 6px" }}>View the app as</div>
          {users === null && <div style={{ fontSize: 13, color: "#9a9a9a", padding: "6px 10px 10px" }}>Loading</div>}
          {users && !users.length && <div style={{ fontSize: 13, color: "#9a9a9a", padding: "6px 10px 10px" }}>No other users found.</div>}
          {users && users.map(u => {
            const on = viewing && viewing.id === u.id;
            return (
              <button key={u.id} type="button" data-view-as-user={u.id} disabled={!!busy || on} onClick={() => pick(u)}
                style={{ display: "flex", alignItems: "center", gap: 10, width: "100%", minHeight: 40, padding: "6px 10px", border: "none", borderRadius: 10, background: on ? "rgba(251,191,36,0.08)" : "transparent", color: "#f0f0f0", fontSize: 13, textAlign: "left", cursor: busy || on ? "default" : "pointer", fontFamily: "inherit", opacity: busy && busy !== u.id ? 0.5 : 1 }}
                onMouseEnter={e => { if (!on) e.currentTarget.style.background = "rgba(255,255,255,0.04)"; }} onMouseLeave={e => { e.currentTarget.style.background = on ? "rgba(251,191,36,0.08)" : "transparent"; }}>
                <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{u.name || u.username}</span>
                <span style={{ fontSize: 11, color: ROLE_COLOR[u.role] || "#9a9a9a" }}>{busy === u.id ? "Opening" : on ? "Viewing" : u.role}</span>
              </button>
            );
          })}
          {log.length > 0 && (
            <div style={{ borderTop: "1px solid rgba(255,255,255,0.06)", marginTop: 6, padding: "8px 10px 4px" }}>
              <div style={{ fontSize: 10, letterSpacing: ".15em", textTransform: "uppercase", color: "#737373", marginBottom: 6 }}>Recent</div>
              {log.map((l, i) => <div key={i} style={{ fontSize: 11.5, color: "#9a9a9a", lineHeight: 1.6 }}>{when(l.at)} {l.action === "start" ? "viewed as" : "stopped viewing"} {l.as}</div>)}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// The Network, Messages and Profile tabs while viewing as someone: personal to that person, so not opened here.
export function ViewAsNetworkNote({ user, onExit }) {
  const nm = (user && user.viewAsName) || "this person";
  return (
    <div data-view-as-network style={{ maxWidth: 460, margin: "10vh auto", padding: 28, background: "#111111", border: "1px solid rgba(255,255,255,0.06)", borderRadius: 14 }}>
      <div style={{ fontSize: 11, letterSpacing: ".2em", textTransform: "uppercase", color: "#2dd4bf", marginBottom: 10 }}>DYFRENT Network</div>
      <div style={{ fontSize: 18, color: "#f0f0f0", marginBottom: 8 }}>{nm}'s Network is private to {nm}</div>
      <div style={{ fontSize: 13, color: "#9a9a9a", lineHeight: 1.6, marginBottom: 18 }}>Network, Messages and Profile are personal. {nm}'s messages and connections stay theirs, so they do not open while viewing as them. Exit view to use your own.</div>
      <button type="button" onClick={onExit} style={{ width: "100%", padding: 12, borderRadius: 10, border: "none", background: "#2dd4bf", color: "#000", fontWeight: 700, fontSize: 14, cursor: "pointer", fontFamily: "inherit" }}>Exit view</button>
    </div>
  );
}
