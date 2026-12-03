import { persistCatalog } from './catalogLifecycle.js';
import { isBusinessDate } from './businessDate.js';
// Supabase Client -- Pure fetch(), zero npm packages

const URL = 'https://kogjthgceejpzxnekprr.supabase.co/rest/v1';
const SUPABASE_PROJECT = 'kogjthgceejpzxnekprr';
const KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImtvZ2p0aGdjZWVqcHp4bmVrcHJyIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzMyODgyODUsImV4cCI6MjA4ODg2NDI4NX0.W0bhVfPNjCPYKzs6KpIeYaXk5epKRbLmDzgSN8NEjHo';
const REALTIME_URL = 'wss://' + SUPABASE_PROJECT + '.supabase.co/realtime/v1/websocket?apikey=' + KEY + '&vsn=1.0.0';

const hdrs = {
  'apikey': KEY,
  'Authorization': 'Bearer ' + KEY,
  'Content-Type': 'application/json',
  'Prefer': 'return=representation',
};

async function fetchAll(table, opts) {
  // Page through ALL rows. PostgREST caps a single response at 1000 rows, so a
  // plain select silently truncated large tables (e.g. line_items), leaving any
  // job whose items sat past row 1000 with no data and a $0 total. Loop with
  // limit/offset until a short page returns. Tables under 1000 rows still take a
  // single request (loop breaks on the first short page). Pass { single:true } to
  // keep one capped page -- used for very large reference tables that are not paged.
  const pageSize = 1000;
  const single = !!(opts && opts.single);
  // Order column defaults to id. period_locks has no id (its key is period): ordering it by id
  // was a 400 on every read, so the client never saw a closed period and, once the Plaid sync
  // started reading locks before importing (Sep 2026), it aborted on every run.
  const orderCol = (opts && opts.order) || 'id';
  // A failed page must NEVER produce a silently truncated result. A partial sops
  // list renders every bank transaction as Uncategorized, drops account settings,
  // and lets a Plaid sync re-import rows it cannot see -- all of which happened on
  // 7/31. Each page gets one retry; if it still fails, the whole load returns null
  // so callers treat it as a failed load instead of trusting half a table.
  const getPage = async (offset) => {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const r = await fetch(URL + '/' + table + '?select=*&order=' + orderCol + '&limit=' + pageSize + '&offset=' + offset, { headers: hdrs });
        if (r.ok) { const page = await r.json(); if (Array.isArray(page)) return page; }
      } catch (e) { /* retry once, then fall through to null */ }
      await new Promise(res => setTimeout(res, 400));
    }
    return null;
  };
  try {
    let all = [];
    for (let offset = 0; ; offset += pageSize) {
      const page = await getPage(offset);
      if (page === null) { console.error('Fetch ' + table + ': page at offset ' + offset + ' failed -- returning null (no partial data)'); return null; }
      all = all.concat(page);
      if (single || page.length < pageSize) break;
    }
    return all;
  } catch (e) { console.error('Fetch ' + table + ':', e); return null; }
}

async function upsertRow(table, row) {
  try {
    const r = await fetch(URL + '/' + table + '?on_conflict=id', {
      method: 'POST',
      headers: { ...hdrs, 'Prefer': 'return=representation,resolution=merge-duplicates' },
      body: JSON.stringify(row),
    });
    return { ok: r.ok };
  } catch (e) { console.error('Upsert ' + table + ':', e); return { ok: false }; }
}

async function upsertMany(table, rows) {
  if (!rows.length) return { ok: true };
  try {
    const r = await fetch(URL + '/' + table + '?on_conflict=id', {
      method: 'POST',
      headers: { ...hdrs, 'Prefer': 'return=representation,resolution=merge-duplicates' },
      body: JSON.stringify(rows),
    });
    return { ok: r.ok };
  } catch (e) { console.error('UpsertMany ' + table + ':', e); return { ok: false }; }
}

async function deleteRow(table, id) {
  try {
    const r = await fetch(URL + '/' + table + '?id=eq.' + encodeURIComponent(id), {
      method: 'DELETE', headers: hdrs,
    });
    return { ok: r.ok };
  } catch (e) { console.error('Delete ' + table + ':', e); return { ok: false }; }
}

async function deleteAll(table) {
  try {
    const r = await fetch(URL + '/' + table + '?id=not.is.null', {
      method: 'DELETE', headers: hdrs,
    });
    return { ok: r.ok };
  } catch (e) { console.error('DeleteAll ' + table + ':', e); return { ok: false }; }
}

// ---- MAPPERS: App state <-> Supabase row ----

const jobToDb = (j) => ({
  id: j.id, name: j.name, customer: j.customer, sales_rep: j.salesRep,
  phase: j.phase, created_date: j.createdDate, start_date: j.startDate || '',
  end_date: j.endDate || '', due_date: j.dueDate,
  closed_date: j.closedDate || '',
  notes: j.notes, payment_status: j.paymentStatus,
  terms: j.terms || 'Net 30',
  po_number: j.poNumber || '',
  ship_to: j.shipTo || '',
  ship_via: j.shipVia || '',
  bill_to: j.billTo || '',
  order_notes: j.orderNotes || '',
  doc_statuses: typeof j.docStatuses === 'string' ? j.docStatuses : JSON.stringify(j.docStatuses || {}),
  activities: typeof j.activities === 'string' ? j.activities : JSON.stringify(j.activities || []),
  audit_trail: typeof j.auditTrail === 'string' ? j.auditTrail : JSON.stringify(j.auditTrail || []),
});
// Map only explicitly changed fields; mapper defaults must never clear unrelated columns.
const JOB_PATCH_FIELDS={name:'name',customer:'customer',salesRep:'sales_rep',phase:'phase',createdDate:'created_date',startDate:'start_date',endDate:'end_date',dueDate:'due_date',closedDate:'closed_date',notes:'notes',paymentStatus:'payment_status',terms:'terms',poNumber:'po_number',shipTo:'ship_to',shipVia:'ship_via',billTo:'bill_to',orderNotes:'order_notes',docStatuses:'doc_statuses',activities:'activities',auditTrail:'audit_trail'};
const jobPatchToDb=(patch)=>{const mapped=jobToDb(patch);const row={};for(const [key,column] of Object.entries(JOB_PATCH_FIELDS)){if(Object.prototype.hasOwnProperty.call(patch,key)&&patch[key]!==undefined)row[column]=mapped[column]}return row};
const jobFromDb = (r) => ({
  id: r.id, name: r.name, customer: r.customer, salesRep: r.sales_rep,
  phase: r.phase, createdDate: r.created_date, startDate: r.start_date || '',
  endDate: r.end_date || '', dueDate: r.due_date,
  closedDate: r.closed_date || '',
  notes: r.notes, paymentStatus: r.payment_status,
  terms: r.terms || 'Net 30',
  poNumber: r.po_number || '',
  shipTo: r.ship_to || '',
  shipVia: r.ship_via || '',
  billTo: r.bill_to || '',
  orderNotes: r.order_notes || '',
  docStatuses: (() => { try { return JSON.parse(r.doc_statuses || '{}'); } catch { return {}; } })(),
  activities: (() => { try { return JSON.parse(r.activities || '[]'); } catch { return []; } })(),
  auditTrail: (() => { try { return JSON.parse(r.audit_trail || '[]'); } catch { return []; } })(),
});

const liToDb = (li) => ({
  id: li.id, job_id: li.jobId, description: li.description, vendor: li.vendor,
  tag: li.tag || '',
  item_group: li.group || '',
  manufacturer: li.manufacturer || '',
  model_number: li.modelNumber || '',
  color: li.color || '',
  list_price: li.listPrice || 0,
  unit_cost: li.unitCost, unit_price: li.unitPrice,
  shipping_per_unit: li.shippingPerUnit || 0,
  install_per_unit: li.installPerUnit || 0,
  qty_ordered: li.qtyOrdered,
  qty_received: li.qtyReceived, qty_invoiced: li.qtyInvoiced,
  po_date: li.poDate || '', delivery_date: li.deliveryDate || '', invoice_date: li.invoiceDate || '',
});
const liFromDb = (r) => ({
  id: r.id, jobId: r.job_id, description: r.description, vendor: r.vendor,
  tag: r.tag || '',
  group: r.item_group || '',
  manufacturer: r.manufacturer || '',
  modelNumber: r.model_number || '',
  color: r.color || '',
  listPrice: Number(r.list_price) || 0,
  unitCost: Number(r.unit_cost), unitPrice: Number(r.unit_price),
  shippingPerUnit: Number(r.shipping_per_unit) || 0,
  installPerUnit: Number(r.install_per_unit) || 0,
  qtyOrdered: r.qty_ordered, qtyReceived: r.qty_received, qtyInvoiced: r.qty_invoiced,
  poDate: r.po_date || '', deliveryDate: r.delivery_date || '', invoiceDate: r.invoice_date || '',
});

const vendorToDb = (v) => ({
  id: v.id, name: v.name, contact: v.contact || '', email: v.email || '',
  phone: v.phone || '', category: v.category || '', address: v.address || '',
  discount_rate: v.discountRate || 0, discount_type: v.discountType || 'percentage',
  discount_notes: v.discountNotes || '',
});
const vendorFromDb = (r) => ({
  id: r.id, name: r.name, contact: r.contact || '', email: r.email || '',
  phone: r.phone || '', category: r.category || '', address: r.address || '',
  discountRate: Number(r.discount_rate) || 0, discountType: r.discount_type || 'percentage',
  discountNotes: r.discount_notes || '',
});
const custToDb = (c) => ({
  id: c.id, name: c.name, contact: c.contact || '', email: c.email || '',
  phone: c.phone || '', type: c.type || 'K-12 District', address: c.address || '',
});
const custFromDb = (r) => ({
  id: r.id, name: r.name, contact: r.contact || '', email: r.email || '',
  phone: r.phone || '', type: r.type || '', address: r.address || '',
});
const repToDb = (r) => {
  // Pack roles array into the tier column when present so that multi-role
  // selections persist without requiring a Supabase schema migration. If no
  // roles array, fall back to the legacy tier string.
  let tierField = r.tier || 'Associate';
  if (Array.isArray(r.roles) && r.roles.length > 0) {
    tierField = JSON.stringify(r.roles);
  }
  return {
    id: r.id, name: r.name, email: r.email || '', territory: r.territory || '',
    commission_rate: r.commissionRate, tier: tierField,
  };
};
const repFromDb = (r) => {
  // Unpack: if tier looks like a JSON array (starts with "["), extract the
  // roles array and derive a human-readable display tier from the first role.
  // Otherwise treat tier as a legacy string and let getRoles() derive roles
  // from it (Push 1 fallback logic).
  let roles = null;
  let displayTier = r.tier || '';
  if (typeof r.tier === 'string' && r.tier.startsWith('[')) {
    try {
      const parsed = JSON.parse(r.tier);
      if (Array.isArray(parsed) && parsed.length > 0) {
        roles = parsed;
        displayTier = parsed[0];
      }
    } catch {}
  }
  return {
    id: r.id, name: r.name, email: r.email || '', territory: r.territory || '',
    commissionRate: Number(r.commission_rate), tier: displayTier,
    ...(roles ? { roles } : {}),
  };
};


const sopToDb = (s) => ({
  id: s.id, title: s.title, cat: s.cat || 'Custom', icon: s.icon || 'file',
  content: s.content || '', custom: s.custom ? true : false,
});
const sopFromDb = (r) => ({
  id: r.id, title: r.title, cat: r.cat || 'Custom', icon: r.icon || 'file',
  content: r.content || '', custom: r.custom !== false,
});

// ---- BANK TRANSACTION TOMBSTONES (Sep 2026) ----
// An AFTER DELETE trigger on sops (cat ManualTxn) writes one row per deleted bank
// transaction, and a BEFORE INSERT trigger refuses a re-import that matches it. That
// memory is what stops a sync bringing back a row Maureen deleted (Plaid returns it
// under a new id). restored_at set = allowed again from Financials > Review.
const tombstoneFromDb = (r) => ({
  id: r.id, sopId: r.sop_id || '', plaidId: r.plaid_id || null, fingerprint: r.fingerprint || null,
  acctKey: r.acct_key || null, account: r.account || '', date: r.txn_date || '', amount: r.amount == null ? '' : String(r.amount),
  description: r.description || '', category: r.category || '', deletedAt: r.deleted_at || null,
  restoredAt: r.restored_at || null, note: r.note || '',
});
// Accepts camel (as fetchTombstones returns) or snake keys.
const tombstoneToDb = (t) => {
  const x = t || {};
  const pick = (...v) => { for (const a of v) { if (a !== undefined && a !== null && a !== '') return a; } return null; };
  const amt = pick(x.amount);
  return {
    sop_id: pick(x.sopId, x.sop_id), plaid_id: pick(x.plaidId, x.plaid_id), fingerprint: pick(x.fingerprint),
    acct_key: pick(x.acctKey, x.acct_key), account: pick(x.account), txn_date: pick(x.date, x.txn_date, x.txnDate),
    amount: amt == null ? null : String(amt), description: pick(x.description), category: pick(x.category), note: pick(x.note),
  };
};

// ---- GENERAL LEDGER (Phase 1: chart of accounts, period locks, audit) ----
const accountFromDb = (r) => ({
  id: r.id, number: r.number, name: r.name, type: r.type, subtype: r.subtype || '',
  parentId: r.parent_id || null, normalBalance: r.normal_balance, bankRef: r.bank_ref || '',
  legacyCategory: r.legacy_category || '', isActive: r.is_active !== false,
  isSystem: r.is_system === true, description: r.description || '',
  createdAt: r.created_at, updatedAt: r.updated_at,
});
const accountToDb = (a) => ({
  id: a.id, number: a.number, name: a.name, type: a.type, subtype: a.subtype || null,
  parent_id: a.parentId || null, normal_balance: a.normalBalance,
  bank_ref: a.bankRef || null, legacy_category: a.legacyCategory || null,
  is_active: a.isActive !== false, is_system: a.isSystem === true,
  description: a.description || null,
});
const periodLockFromDb = (r) => ({
  period: r.period, status: r.status, closedAt: r.closed_at, closedBy: r.closed_by || '',
  reopenedAt: r.reopened_at, reopenedBy: r.reopened_by || '', reopenReason: r.reopen_reason || '',
  checklist: r.checklist || null, overrides: r.overrides || null,
});
const periodLockToDb = (p) => ({
  period: p.period, status: p.status, closed_at: p.closedAt || null, closed_by: p.closedBy || null,
  reopened_at: p.reopenedAt || null, reopened_by: p.reopenedBy || null,
  reopen_reason: p.reopenReason || null, checklist: p.checklist || null, overrides: p.overrides || null,
});

// ---- USERS ----
// Passwords never reach the browser (Nov 26 2026): sign-in and every change to a user go through the database's own
// functions (supabase/migrations/20261126040000_user_sign_in_functions.sql). The list reads every column but the password.
const USER_COLUMNS = 'id,username,role,rep_id,name,created_at,pages';
const rpc = async (fn, args) => {
  const r = await fetch(URL + '/rpc/' + fn, { method: 'POST', headers: hdrs, body: JSON.stringify(args) });
  if (!r.ok) return null;
  return await r.json();
};
// The admin session made at sign-in (mw_login), kept with the signed-in user for this tab only.
const sessionToken = () => { try { const u = JSON.parse(sessionStorage.getItem('mw_user') || 'null'); return u && typeof u.session === 'string' ? u.session : ''; } catch (e) { return ''; } };

async function fetchUsers() {
  try {
    const r = await fetch(URL + '/users?select=' + USER_COLUMNS + '&order=id', { headers: hdrs });
    if (!r.ok) return null;
    return await r.json();
  } catch (e) { console.error('Fetch users:', e); return null; }
}

async function loginUser(username, password) {
  try {
    const u = await rpc('mw_login', { p_username: String(username || ''), p_password: String(password || '') });
    return u && typeof u === 'object' && typeof u.id === 'string' ? u : null;
  } catch (e) { console.error('Login:', e); return null; }
}

// { ok, code? } code 'signin': this tab has no admin session (signed in before Nov 26 2026): sign out and in again.
async function saveUser(user) {
  try {
    const out = await rpc('mw_user_save', { p_session: sessionToken(), p_user: user || {} });
    return { ok: !!(out && out.ok === true), code: out && out.code ? String(out.code) : '' };
  } catch (e) { console.error('Save user:', e); return { ok: false }; }
}
// View as another user (Dec 3 2026): master login only, checked and logged on the server (mw_view_as).
async function viewAs(asId, action) {
  try {
    const out = await rpc('mw_view_as', { p_session: sessionToken(), p_as: String(asId || ''), p_action: action === 'stop' ? 'stop' : 'start' });
    return out && typeof out === 'object' ? out : { ok: false };
  } catch (e) { console.error('View as:', e); return { ok: false }; }
}
async function viewAsLog() {
  try { const out = await rpc('mw_view_as_log_read', { p_session: sessionToken() }); return out && out.ok === true && Array.isArray(out.log) ? out.log : []; }
  catch (e) { return []; }
}
async function deleteUser(id) {
  try {
    const out = await rpc('mw_user_delete', { p_session: sessionToken(), p_id: String(id || '') });
    return { ok: !!(out && out.ok === true), code: out && out.code ? String(out.code) : '' };
  } catch (e) { console.error('Delete user:', e); return { ok: false }; }
}

// ---- REALTIME ----
class RealtimeConnection {
  constructor() { this.ws = null; this.ref = 0; this.heartbeat = null; this.listeners = {}; this.connected = false; }

  connect() {
    if (this.ws) return;
    try {
      this.ws = new WebSocket(REALTIME_URL);
      this.ws.onopen = () => {
        this.connected = true;
        // Start heartbeat every 30s
        this.heartbeat = setInterval(() => { this._send({ topic: 'phoenix', event: 'heartbeat', payload: {}, ref: String(++this.ref) }); }, 30000);
        // Subscribe to all tables we care about
        ['jobs', 'line_items', 'vendors', 'customers', 'reps', 'sops'].forEach(table => {
          this._send({
            topic: 'realtime:public:' + table,
            event: 'phx_join',
            payload: { config: { postgres_changes: [{ event: '*', schema: 'public', table }] } },
            ref: String(++this.ref)
          });
        });
        // Subscribe to presence channel
        this._send({
          topic: 'realtime:presence:midwest-aios',
          event: 'phx_join',
          payload: {},
          ref: String(++this.ref)
        });
      };
      this.ws.onmessage = (evt) => {
        try {
          const msg = JSON.parse(evt.data);
          if (msg.event === 'postgres_changes') {
            const payload = msg.payload?.data || msg.payload;
            const table = payload?.table || msg.topic?.replace('realtime:public:', '');
            const type = payload?.type || payload?.eventType; // INSERT, UPDATE, DELETE
            const record = payload?.record || payload?.new;
            const oldRecord = payload?.old_record || payload?.old;
            if (table && this.listeners[table]) {
              this.listeners[table].forEach(fn => fn({ type, record, oldRecord, table }));
            }
          }
          // Handle presence sync
          if (msg.event === 'presence_state' || msg.event === 'presence_diff') {
            if (this.listeners['_presence']) {
              this.listeners['_presence'].forEach(fn => fn(msg));
            }
          }
        } catch {}
      };
      this.ws.onclose = () => {
        this.connected = false;
        if (this.heartbeat) clearInterval(this.heartbeat);
        this.ws = null;
        // Auto-reconnect after 3s
        setTimeout(() => this.connect(), 3000);
      };
      this.ws.onerror = () => { if (this.ws) this.ws.close(); };
    } catch {}
  }

  _send(msg) { if (this.ws?.readyState === 1) this.ws.send(JSON.stringify(msg)); }

  on(table, fn) {
    if (!this.listeners[table]) this.listeners[table] = [];
    this.listeners[table].push(fn);
    return () => { this.listeners[table] = this.listeners[table].filter(f => f !== fn); };
  }

  trackPresence(user) {
    if (!this.ws || this.ws.readyState !== 1) return;
    this._send({
      topic: 'realtime:presence:midwest-aios',
      event: 'presence',
      payload: { type: 'presence', event: 'track', payload: { user_id: user.id, name: user.name, role: user.role, avatar: user.avatar || '', online_at: new Date().toISOString() } },
      ref: String(++this.ref)
    });
  }

  disconnect() {
    if (this.heartbeat) clearInterval(this.heartbeat);
    if (this.ws) this.ws.close();
    this.ws = null; this.connected = false;
  }
}

const realtime = new RealtimeConnection();

export const db = {
  async loadAll() {
    const [jobsRaw, liRaw, vRaw, cRaw, rRaw, sRaw] = await Promise.all([
      fetchAll('jobs'), fetchAll('line_items'), fetchAll('vendors'), fetchAll('customers'), fetchAll('reps'), fetchAll('sops'), // sops fully paginated -- holds bank txns (ManualTxn); a single capped page truncated the txn list/totals and let syncs re-import duplicates
    ]);
    return {
      jobs: jobsRaw ? jobsRaw.map(jobFromDb) : null,
      lineItems: liRaw ? liRaw.map(liFromDb) : null,
      vendors: vRaw ? vRaw.map(vendorFromDb) : null,
      customers: cRaw ? cRaw.map(custFromDb) : null,
      reps: rRaw ? rRaw.map(repFromDb) : null,
      sops: sRaw ? sRaw.map(sopFromDb) : null,
    };
  },
  async saveJob(job) { return upsertRow('jobs', jobToDb(job)); },
  async patchJob(id, changes) {
    if(!id||!changes||typeof changes!=='object')return {ok:false};
    for(const key of ['createdDate','startDate','endDate','dueDate','closedDate']){if(changes[key]&&!isBusinessDate(changes[key]))return {ok:false}}
    const patch=jobPatchToDb(changes);if(!Object.keys(patch).length)return {ok:true};
    try{
      const response=await fetch(URL+'/jobs?id=eq.'+encodeURIComponent(id),{method:'PATCH',headers:{...hdrs,Prefer:'return=representation'},body:JSON.stringify(patch)});
      if(!response.ok)return {ok:false};
      const rows=await response.json();return {ok:Array.isArray(rows)&&rows.length===1};
    }catch{return {ok:false}}
  },
  // A NEW job is inserted, never upserted: if the id is taken the database answers 409 instead of
  // replacing that job (Oct 14 2026). { ok, conflict }.
  async insertJob(job) {
    try {
      const r = await fetch(URL + '/jobs', { method: 'POST', headers: { ...hdrs, 'Prefer': 'return=minimal' }, body: JSON.stringify(jobToDb(job)) });
      return { ok: r.ok, conflict: r.status === 409 };
    } catch (e) { console.error('Insert jobs:', e); return { ok: false, conflict: false }; }
  },
  // Every job id in the database (paged), or null if any page fails.
  async fetchJobIds() {
    try {
      let all = [];
      for (let offset = 0; ; offset += 1000) {
        const r = await fetch(URL + '/jobs?select=id&order=id&limit=1000&offset=' + offset, { headers: hdrs });
        if (!r.ok) return null;
        const page = await r.json(); if (!Array.isArray(page)) return null;
        all = all.concat(page.map(x => x && x.id).filter(Boolean));
        if (page.length < 1000) return all;
      }
    } catch (e) { console.error('Fetch job ids:', e); return null; }
  },
  // The few fields that tell whether the job under an id is the one this browser just made.
  async fetchJobRow(id) {
    try {
      const r = await fetch(URL + '/jobs?id=eq.' + encodeURIComponent(id) + '&select=id,name,customer,sales_rep', { headers: hdrs });
      if (!r.ok) return null; const a = await r.json(); return Array.isArray(a) ? (a[0] || null) : null;
    } catch (e) { return null; }
  },
  async saveLineItem(li) { return upsertRow('line_items', liToDb(li)); },
  async saveVendor(v) { return upsertRow('vendors', vendorToDb(v)); },
  async saveCustomer(c) { return upsertRow('customers', custToDb(c)); },
  async saveRep(r) { return upsertRow('reps', repToDb(r)); },
  async deleteJob(id) { return deleteRow('jobs', id); },
  async deleteLineItem(id) { return deleteRow('line_items', id); },
  async deleteVendor(id) { return deleteRow('vendors', id); },
  async deleteCustomer(id) { return deleteRow('customers', id); },
  async deleteRep(id) { return deleteRow('reps', id); },
  async changeVendorCatalog(sop, action, updates) {
    const result = await persistCatalog({fetchImpl:fetch,baseUrl:URL,headers:hdrs,sop:sopToDb(sop),action,updates});
    return result.ok ? {...result,row:sopFromDb(result.row)} : result;
  },
  async saveDocumentStatusChanges(changes) {
    try {
      const response = await fetch(URL + '/rpc/save_document_status_changes', {
        method: 'POST', headers: hdrs, body: JSON.stringify({changes}),
      });
      if (!response.ok) return {ok: false};
      const result = await response.json();
      return {...result, row: result.row ? sopFromDb(result.row) : null};
    } catch {
      return {ok: false};
    }
  },
  async savePlannerVendorPolicy(sop, expectedContent) {
    const row = sopToDb(sop);
    const query = new URLSearchParams({ id: 'eq.' + row.id, content: 'eq.' + expectedContent });
    try {
      const response = await fetch(URL + '/sops' + (expectedContent == null ? '' : '?' + query), {
        method: expectedContent == null ? 'POST' : 'PATCH', headers: hdrs, body: JSON.stringify(row),
      });
      if (!response.ok) return { ok: false, conflict: response.status === 409 };
      const [saved] = await response.json();
      return saved ? { ok: true, row: sopFromDb(saved) } : { ok: false, conflict: true };
    } catch {
      return { ok: false };
    }
  },
  async saveSop(s) { return upsertRow('sops', sopToDb(s)); },
  async deleteSop(id) { return deleteRow('sops', id); },
  // ---- General ledger (Phase 1) ----
  async fetchAccounts() { const rows = await fetchAll('accounts'); return rows ? rows.map(accountFromDb) : null; },
  async saveAccount(a) { return upsertRow('accounts', accountToDb(a)); },
  async deleteAccount(id) { return deleteRow('accounts', id); },
  async fetchPeriodLocks() { const rows = await fetchAll('period_locks', { order: 'period' }); return rows ? rows.map(periodLockFromDb) : null; },
  async savePeriodLock(p) {
    // period_locks is keyed on "period", not "id" -- needs its own conflict target.
    try {
      const r = await fetch(URL + '/period_locks?on_conflict=period', {
        method: 'POST',
        headers: { ...hdrs, 'Prefer': 'return=representation,resolution=merge-duplicates' },
        body: JSON.stringify(periodLockToDb(p)),
      });
      return { ok: r.ok };
    } catch (e) { console.error('Upsert period_locks:', e); return { ok: false }; }
  },
  async fetchAudit(limit) {
    try {
      const r = await fetch(URL + '/ledger_audit?select=*&order=at.desc&limit=' + (limit || 200), { headers: hdrs });
      if (!r.ok) return null; const rows = await r.json(); return Array.isArray(rows) ? rows : null;
    } catch (e) { console.error('Fetch ledger_audit:', e); return null; }
  },
  async logAudit(row) {
    try {
      const r = await fetch(URL + '/ledger_audit', { method: 'POST', headers: { ...hdrs, 'Content-Type': 'application/json', Prefer: 'return=minimal' }, body: JSON.stringify(row) });
      return r.ok;
    } catch (e) { return false; }
  },
  async seed(initJobs, initLI, initV, initC, initR) {
    await deleteAll('line_items');
    await deleteAll('jobs');
    await Promise.all([deleteAll('vendors'), deleteAll('customers'), deleteAll('reps')]);
    await Promise.all([
      upsertMany('vendors', initV.map(vendorToDb)),
      upsertMany('customers', initC.map(custToDb)),
      upsertMany('reps', initR.map(repToDb)),
    ]);
    await upsertMany('jobs', initJobs.map(jobToDb));
    await upsertMany('line_items', initLI.map(liToDb));
  },
  // Authoritative sops read used by the Plaid sync dedup guard. Returns null on
  // any failure (fetchAll never returns partials), so the sync can abort safely.
  async fetchSops() { const s = await fetchAll('sops'); return s ? s.map(sopFromDb) : null; },
  // Live tombstones only (restored_at null). null on any failure, same contract as
  // fetchSops: the sync aborts rather than import against a memory it could not read.
  async fetchTombstones() { const rows = await fetchAll('bank_txn_tombstones'); return rows ? rows.filter(r => r && !r.restored_at).map(tombstoneFromDb) : null; },
  async addTombstone(t) {
    try {
      const r = await fetch(URL + '/bank_txn_tombstones', { method: 'POST', headers: { ...hdrs, Prefer: 'return=minimal' }, body: JSON.stringify(tombstoneToDb(t)) });
      return { ok: r.ok };
    } catch (e) { console.error('Insert bank_txn_tombstones:', e); return { ok: false }; }
  },
  async restoreTombstone(id) {
    if (id === undefined || id === null || id === '') return { ok: false };
    try {
      const r = await fetch(URL + '/bank_txn_tombstones?id=eq.' + encodeURIComponent(id), { method: 'PATCH', headers: { ...hdrs, Prefer: 'return=minimal' }, body: JSON.stringify({ restored_at: new Date().toISOString() }) });
      return { ok: r.ok };
    } catch (e) { console.error('Restore bank_txn_tombstones:', e); return { ok: false }; }
  },
  // Bulk recategorize: one upsert for the whole list instead of a delete+insert per row.
  async saveSops(list) { return upsertMany('sops', (Array.isArray(list) ? list : []).map(sopToDb)); },
  async fetchUsers() { return fetchUsers(); },
  async loginUser(u, p) { return loginUser(u, p); },
  async saveUser(user) { return saveUser(user); },
  async deleteUser(id) { return deleteUser(id); },
  async viewAs(asId, action) { return viewAs(asId, action); },
  async viewAsLog() { return viewAsLog(); },
  async seedSafe(initJobs, initLI, initV, initC, initR) {
    await Promise.all([
      upsertMany('vendors', initV.map(vendorToDb)),
      upsertMany('customers', initC.map(custToDb)),
      upsertMany('reps', initR.map(repToDb)),
    ]);
    await upsertMany('jobs', initJobs.map(jobToDb));
    await upsertMany('line_items', initLI.map(liToDb));
  },
  async batchSaveVendors(vs) { return upsertMany('vendors', vs.map(vendorToDb)); },
  async batchSaveCustomers(cs) { return upsertMany('customers', cs.map(custToDb)); },
  async batchSaveReps(rs) { return upsertMany('reps', rs.map(repToDb)); },
  async batchSaveJobs(js) { return upsertMany('jobs', js.map(jobToDb)); },
  async batchSaveLineItems(lis) { return upsertMany('line_items', lis.map(liToDb)); },
  // Realtime
  realtime,
  connectRealtime() { realtime.connect(); },
  onTableChange(table, fn) { return realtime.on(table, fn); },
  onPresence(fn) { return realtime.on('_presence', fn); },
  trackPresence(user) { realtime.trackPresence(user); },
  disconnectRealtime() { realtime.disconnect(); },
  // Storage -- vendor invoice uploads
  async uploadFile(bucket, path, file) {
    try {
      const storageUrl = 'https://' + SUPABASE_PROJECT + '.supabase.co/storage/v1/object/' + bucket + '/' + path;
      const r = await fetch(storageUrl, {
        method: 'POST',
        headers: { 'apikey': KEY, 'Authorization': 'Bearer ' + KEY, 'Content-Type': file.type || 'application/octet-stream', 'x-upsert': 'true' },
        body: file
      });
      if (!r.ok) { const err = await r.text(); console.error('Upload error:', err); return null; }
      const publicUrl = 'https://' + SUPABASE_PROJECT + '.supabase.co/storage/v1/object/public/' + bucket + '/' + path;
      return publicUrl;
    } catch (e) { console.error('Upload failed:', e); return null; }
  },
  getPublicUrl(bucket, path) {
    return 'https://' + SUPABASE_PROJECT + '.supabase.co/storage/v1/object/public/' + bucket + '/' + path;
  },
  // Mappers (exposed for realtime to convert records)
  jobFromDb, liFromDb, vendorFromDb, custFromDb, repFromDb, sopFromDb,
};
