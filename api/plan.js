// The public Furniture Planner's server (midwestaios.com/plan). Anyone can reach it, so it can do very little:
//
//   POST ?op=chat     the planning conversation. The model gets exactly three tools, all read-only over the approved
//                     vendor catalogues (search_products, get_product) plus update_plan, which the server checks
//                     against the catalogues before a line reaches the customer. No prices, costs, discounts, jobs,
//                     customers, notes or staff tools exist here, so none can be asked for or leaked.
//   POST ?op=request  "Request a priced quote": saves the plan and contact as a Prospect card (the Prospects page's
//                     own duplicate rules), safe to repeat (the request id is kept on the card).
//   POST ?op=validate  rechecks locally saved plan lines and alternatives against current Planner catalogues.
//   GET  ?op=config   whether a booking link is set, and the reps a customer may ask for by name (names and areas only).
//   POST ?op=booking  Calendly's "invitee created" webhook: a CONFIRMED booking. Signed with signingKey(env) (PLAN_BOOKING_SIGNING_KEY or one derived on the server);
//                     matched to the prospect and assigned to the rep whose calendar took the meeting.
//   POST ?op=calendly-connect  Users & Permissions >> Furniture Planner >> "Connect Calendly": with a rep's Calendly personal
//                     access token (used once, never stored or logged), reads the rep's booking link and calendar email
//                     and subscribes Calendly to send that rep's confirmed bookings to ?op=booking. Nothing is saved
//                     here: the admin's browser saves the link and email into PLANNER_SETTINGS like every other setting.
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { PLANNER_VENDOR_POLICY_ID, includesPlannerWords, parseVendorPolicy, plannerWords, preferredProduct, vendorPolicyFor } from '../src/plannerVendorPolicy.js';
import { catalogRecords, loadCatalog, searchCatalog, getProduct } from '../src/vendorCatalog.js';
import { publicCatalogs, publicProduct, cleanPlanItem } from '../src/planCatalog.js';
import { findDuplicateProspect, normProspectEmail } from '../src/prospectKeys.js';
import { requireStaff, serverKey, dbHeaders, ANON } from './_staff.js';
import { cleanAttachments, downloadUrl, kindOf, KIND_LABEL, sizeLabel } from '../src/planner/attachments.js';

const SB = 'https://kogjthgceejpzxnekprr.supabase.co';
const plain = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const str = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u001f]+/g, ' ').trim().slice(0, n);
export const SETTINGS_ID = 'PLANNER_SETTINGS';

// ---- small database door, opened with this server's own login (api/_staff.js). Nobody is signed in on the public planner,
// so the browser never reads a Midwest record: it only gets what the answers below choose to say. ----
export function makeDb(fetcher = fetch, key = async () => ANON) {
  let H = null; const head = async () => (H || (H = dbHeaders(await key())));
  const rest = async (path, init = {}) => {
    const r = await fetcher(SB + '/rest/v1/' + path, { ...init, headers: { ...(await head()), 'Content-Type': 'application/json', ...(init.headers || {}) }, signal: AbortSignal.timeout(10000) });
    if (!r.ok) throw new Error('db ' + r.status);
    const t = await r.text(); return t ? JSON.parse(t) : null;
  };
  return {
    catalogRows: () => rest('sops?cat=eq.VendorCatalog&select=id,cat,content'),
    // Every Prospect card, page by page: the database answers at most 1000 rows at a time and Midwest has more.
    prospects: async () => { const all = []; for (let off = 0; off < 100000; off += 1000) { const page = await rest('sops?cat=eq.Prospect&select=id,content&order=id.asc&limit=1000&offset=' + off); all.push(...(page || [])); if (!page || page.length < 1000) break; } return all; },
    settings: async () => {
      const rows = await rest('sops?id=in.(' + SETTINGS_ID + ',' + PLANNER_VENDOR_POLICY_ID + ')&select=id,content');
      const booking = (rows || []).find(row => row.id === SETTINGS_ID);
      const policy = (rows || []).find(row => row.id === PLANNER_VENDOR_POLICY_ID);
      let settings = {};
      try { settings = JSON.parse(booking?.content || '{}') || {}; } catch (e) { }
      return { ...settings, vendorPolicy: parseVendorPolicy(policy?.content) };
    },
    saveProspect: (id, data) => rest('sops?on_conflict=id', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify([{ id, title: data.name || data.company || 'Prospect', cat: 'Prospect', icon: 'target', content: JSON.stringify(data), custom: true }]) }),
    spendToday: async () => Number(await rest('rpc/planner_spend_get', { method: 'POST', body: '{}' })) || 0,
    spendAdd: async (cents) => Number(await rest('rpc/planner_spend_add', { method: 'POST', body: JSON.stringify({ p_cents: Math.ceil(cents) }) })) || 0,
    uploadPdf: async (bytes) => {
      const path = 'planner/' + new Date().toISOString().slice(0, 10) + '/' + randomBytes(16).toString('hex') + '.pdf';
      const r = await fetcher(SB + '/storage/v1/object/vendor-invoices/' + path, { method: 'POST', headers: { ...(await head()), 'Content-Type': 'application/pdf', 'x-upsert': 'false' }, body: bytes, signal: AbortSignal.timeout(20000) });
      if (!r.ok) throw new Error('upload ' + r.status);
      return SB + '/storage/v1/object/public/vendor-invoices/' + path;
    },
    // One planner attachment's bytes, by its exact path (the only read the public key has on that bucket).
    attachment: async (path) => {
      const r = await fetcher(downloadUrl(path), { headers: await head(), signal: AbortSignal.timeout(20000) });
      if (!r.ok) throw new Error('attachment ' + r.status);
      return Buffer.from(await r.arrayBuffer());
    },
  };
}

// ---- the catalogues, as a customer may see them ----
export async function loadPublicCatalogs(db, fetcher = fetch, policy, { records, ids, strict = false } = {}) {
  const recs = publicCatalogs(records ?? catalogRecords(await db.catalogRows()), policy)
    .filter(rec => !ids || ids.has(rec.id));
  const out = await Promise.all(recs.map(async (rec) => {
    try {
      const cat = await loadCatalog(rec, { fetchImpl: fetcher });
      return cat.codeCount ? { rec, cat, rule: vendorPolicyFor(policy, rec.vendorId) } : null;
    } catch (e) {
      if (strict) throw e;
      return null;
    }
  }));
  return out.filter(Boolean);
}

const lineCatalogId = item => str(item?.catalog_id || item?.catalogId, 200);
function loadDraftCatalogs(db, fetcher, policy, items, legacyRequest = false) {
  const ids = items.map(lineCatalogId);
  if (!ids.length) return [];
  return loadPublicCatalogs(db, fetcher, policy, { ids: legacyRequest && ids.includes('') ? null : new Set(ids), strict: true });
}

export function searchAll(cats, query, limit = 20, context = '', category = '') {
  const hits = [];
  for (const { rec, cat, rule } of cats) {
    const matches = searchCatalog(cat, query, { limit: rule ? 60 : 10 }).rows.map(row => {
      const exact = String(row.code).toLowerCase() === String(query).toLowerCase();
      const preferred = preferredProduct(rule, row, query, context, category);
      return { rec, row, rule, preferred, score: exact ? 3 : preferred ? 2 : 1 };
    });
    hits.push(...matches.sort((a, b) => b.score - a.score).slice(0, 10));
  }
  const seen = new Set(); const out = [];
  for (const h of hits.sort((a, b) => b.score - a.score)) {
    const p = publicProduct(h.rec, h.row, h.rule); const k = h.rec.vendorId + '|' + p.code;
    if (h.preferred) p.preferred = true;
    if (seen.has(k)) continue; seen.add(k); out.push(p);
    if (out.length >= limit) break;
  }
  return out;
}
export function vendorList(cats) {
  const by = new Map();
  for (const { rec } of cats) { const v = str(rec.vendorName, 80) || 'Vendor'; if (!by.has(v)) by.set(v, []); by.get(v).push({ catalog: str(rec.title, 100), groups: (Array.isArray(rec.groups) ? rec.groups : []).map((g) => str(g && (g.name || g.title || g), 40)).filter(Boolean).slice(0, 8) }); }
  return [...by.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([vendor, catalogs]) => ({ vendor, catalogs }));
}
export function findProduct(cats, catalogId, code) {
  const hit = cats.find((c) => c.rec.id === catalogId);
  if (!hit) return null;
  const r = getProduct(hit.cat, code);
  const row = r.exact ? r.rows[0] : null;
  return row ? publicProduct(hit.rec, row, hit.rule) : null;
}
// Every plan line is checked against the catalogues: a code that is not in the named catalogue never reaches the plan.
// Plans run from one chair to a whole district: up to 250 lines, quantities up to 100,000.
export const PLAN_LINES = 250;
export const ATTACH_MODEL_FILES = 4;   // files the model reads in one message
// What the model accepts, measured on the bytes actually downloaded (never the size the browser reported):
// an image's base64 must stay under 5 MB, a request under 32 MB, so a photo is read up to 3.75 MB and all files together up to 15 MB.
export const ATTACH_IMAGE_BYTES = 3750000;
export const ATTACH_PDF_BYTES = 10 * 1024 * 1024;
export const ATTACH_TOTAL_BYTES = 15 * 1024 * 1024;
// The real type of a file, from its first bytes; a JPEG saved as .png is still a JPEG to the model.
export function sniffType(b) {
  if (!b || b.length < 12) return '';
  if (b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46) return 'application/pdf';
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png';
  if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38) return 'image/gif';
  if (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  return '';
}
// Older public clients submitted catalogue labels. Accept only an unambiguous match in eligible catalogues.
function legacyCatalogId(cats, item) {
  const hits = cats.filter(({ rec, cat }) => {
    const result = getProduct(cat, item.code);
    if (!result.exact) return false;
    const product = publicProduct(rec, result.rows[0]);
    return product.vendor === item.vendor && product.catalog === item.catalog;
  });
  return hits.length === 1 ? hits[0].rec.id : '';
}

export function validatePlan(cats, plan, legacyRequest = false) {
  const items = []; const unknown = [];
  for (const it of (plain(plan) && Array.isArray(plan.items) ? plan.items : []).slice(0, PLAN_LINES)) {
    const id = lineCatalogId(it) || (legacyRequest && it ? legacyCatalogId(cats, it) : '');
    const p = findProduct(cats, id, str(it?.code, 80));
    if (p) items.push(cleanPlanItem(it, p)); else unknown.push(str(it && (it.code || it.name), 80));
  }
  const pr = plain(plan && plan.project) ? plan.project : {};
  const project = {};
  for (const k of ['room', 'organization', 'headcount', 'dimensions', 'age_group', 'constraints', 'timeline', 'location']) if (pr[k] != null) project[k] = str(pr[k], 300);
  const assumptions = (Array.isArray(plan && plan.assumptions) ? plan.assumptions : []).map((a) => str(a, 300)).filter(Boolean).slice(0, 12);
  return { project, items, assumptions, unknown: unknown.filter(Boolean) };
}

// ---- the conversation ----
export const SYSTEM = `You are the Midwest Educational Furnishings Furniture Planner, a friendly planning assistant on Midwest's public website.
You help schools, colleges, offices and organizations anywhere in the country plan a space and leave with a planning quote.

ABOUT MIDWEST (public facts you may share)
- Midwest Educational Furnishings (MW Furnishings, mwfurnishings.com) is a founder-operated furniture dealer that furnishes learning and work spaces: classrooms, libraries and media centers, cafeterias, science labs, makerspaces, early childhood rooms, athletics, offices, lobbies and collaboration spaces.
- Midwest works with a wide network of manufacturer partners (use list_vendors for the brands whose catalogues are loaded here) and helps customers choose products, plan quantities and layouts, and coordinate ordering, delivery and installation through its team.
- Pricing, contracts and purchasing details are handled by a Midwest specialist after a request; you do not quote prices.
- For anything else about Midwest (locations, staff, policies, references, cooperative contracts) say a Midwest specialist will answer and suggest "Request a priced quote" to be contacted. Never guess.

HOW TO WORK
- Any size, from one chair to a whole district or a multi-building, multimillion dollar project. Scale the plan to what the customer describes.
- For a large project, plan by area: one area per room type or space (for example "Grade 3 classrooms (12 rooms)", "Cafeteria", "Library"). Build a standard package for one room, multiply it by the room count, set area on every line, and keep each area's lines together. Ask how many rooms of each type there are and whether the work is phased, and save phases and room counts in the project details.
- ITERATION: whenever the customer asks for any change at all (add, remove, swap, more or fewer, a different color, size or model, a new room or area, or new project details), call update_plan in that SAME turn with the full updated list, then confirm in one sentence what changed. Never say you changed the plan without calling update_plan.
- Build the plan for the customer. As soon as you know the kind of space and roughly how many people, search the catalogues, pick the best-fitting real products (one clear pick per need) with sensible quantities from the headcount (for a classroom: one desk and one chair per student plus a teacher station), and call update_plan in the same turn. Never tell the customer to add products themselves. The product cards shown under your reply are only alternatives they can swap in.
- update_plan replaces the whole list: always send every line that should stay, including the lines already on the customer's screen (see the plan below), plus the new ones. Remove a line only when the customer asks.
- Save every project fact the customer gives (room, organization, headcount, dimensions, age_group, timeline, location, constraints) in update_plan's project. Save only what the customer actually said; leave a fact out until they tell you (never a placeholder like "not yet named" or "TBD").
- In your first reply, ask in one short friendly message for the missing essentials among: school or organization, age group or grade, room dimensions, timeline, and city and state. At most 3 questions at a time. Never wait for the answers to build the plan: build with stated assumptions, then ask.
- After saving, say briefly what you added (for example "I added 28 desks, 28 chairs and a teacher desk to your plan.") and invite changes.
- Use list_vendors for brands available in the Furniture Planner. Use search_products for the type of item you need, and pass the grade, age and room for that particular area in context. Give the broad product category separately, such as Seating or Storage. Do not repeat the entire project in the query. A preferred match is a suggestion from Midwest. Choose it among equally suitable products, with size and age suitability first.
- ATTACHMENTS: the customer can attach files with the + button (floor plans, photos of the room, drawings, documents). When a file is in the message, look at it closely: read room names, dimensions, counts and notes from a floor plan or drawing, describe what you see in one or two sentences, save the facts it shows (dimensions, rooms, headcount) in update_plan's project, and use it to plan. Never claim to read a file you were only told about (shown as [Attached: ...] without the file itself); say a Midwest specialist will review it with the request. Attached files travel with "Request a priced quote" automatically.
- Recommend products and vendors only from the current tool results. If the requested brand or model is unavailable here, offer eligible alternatives. Use get_product to confirm a model code you are unsure of. Use catalog_id and code exactly as the tools returned them, and give each line a quantity and a short note.

NEVER
- Never invent a model code, product, size, color, availability, lead time, warranty or ship date. If the tools do not show it, say "not confirmed in the catalogue" and that a Midwest specialist will confirm it.
- Never use em dashes or en dashes in replies. Use commas, colons or periods.
- Never give, estimate or discuss prices, costs, discounts, budgets in dollars, margins or financing. This is a planning quote, not a priced offer. For pricing say the customer can press "Request a priced quote" and Midwest will follow up.
- Never promise delivery, installation dates or anything on Midwest's behalf. Never discuss other customers, Midwest's internal records or staff systems; you have no access to them.
Keep answers short, warm and practical. Plain text with short lists; no tables.`;

const TOOLS = [
  { name: 'list_vendors', description: 'The vendor brands whose catalogues Midwest has loaded, with each catalogue title and its product groups.', input_schema: { type: 'object', properties: {} } },
  { name: 'search_products', description: 'Search Midwest\'s approved vendor catalogues by words or a model code (e.g. "student desk adjustable", "stacking chair 18 inch", "mobile whiteboard"). Returns real products with vendor, code, name, series, section, page and specs. No prices.', input_schema: { type: 'object', properties: { query: { type: 'string' }, context: { type: 'string', description: 'Grade, age group and kind of room for this product; for example, pre-K classroom, ages 3-5.' }, category: { type: 'string', description: 'Broad furniture category such as Seating, Tables, or Storage.' } }, required: ['query'] } },
  { name: 'get_product', description: 'Confirm one product by catalog_id and model code exactly as search_products returned them.', input_schema: { type: 'object', properties: { catalog_id: { type: 'string' }, code: { type: 'string' } }, required: ['catalog_id', 'code'] } },
  { name: 'update_plan', description: 'Save the current plan shown to the customer. Lines not found in the catalogues are dropped and reported back.', input_schema: { type: 'object', properties: {
    project: { type: 'object', properties: { room: { type: 'string' }, organization: { type: 'string' }, headcount: { type: 'string' }, dimensions: { type: 'string' }, age_group: { type: 'string' }, constraints: { type: 'string' }, timeline: { type: 'string' }, location: { type: 'string' } } },
    items: { type: 'array', items: { type: 'object', properties: { catalog_id: { type: 'string' }, code: { type: 'string' }, qty: { type: 'number' }, note: { type: 'string' }, area: { type: 'string', description: 'The room type or space this line belongs to, e.g. "Grade 3 classrooms (12 rooms)". Set it on every line of a multi-area project.' } }, required: ['catalog_id', 'code', 'qty'] } },
    assumptions: { type: 'array', items: { type: 'string' } } }, required: ['items'] } },
];

async function claude(env, body, fetcher) {
  const keys = [env.ANTHROPIC_API_KEY, env.ANTHROPIC_API_KEY_2, env.ANTHROPIC_API_KEY_3, env.ANTHROPIC_API_KEY_4].filter(Boolean);
  let last = null;
  for (const key of keys) {
    const r = await fetcher('https://api.anthropic.com/v1/messages', { method: 'POST', headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(55000) });
    if (r.ok) return r.json();
    last = r.status; if (![401, 403, 429, 529].includes(r.status)) break;
  }
  throw new Error('model ' + last);
}

// What one model call cost, in cents, from the tokens it reports (rates per million tokens; conservative).
export const RATES = { input: 3, output: 15 };
export const costCents = (usage) => (((Number(usage && usage.input_tokens) || 0) + (Number(usage && usage.cache_creation_input_tokens) || 0) * 1.25 + (Number(usage && usage.cache_read_input_tokens) || 0) / 10) * RATES.input + (Number(usage && usage.output_tokens) || 0) * RATES.output) / 10000;
export const DEFAULT_DAILY_LIMIT = 10;   // dollars, until an admin sets one
export function dailyLimitCents(settings) { const d = Number(settings && settings.dailyLimit); return Math.round((Number.isFinite(d) && d >= 0 ? Math.min(d, 1000) : DEFAULT_DAILY_LIMIT) * 100); }

// Midwest writes without em or en dashes: ranges keep a hyphen, any other dash becomes a comma.
export const plainDashes = (t) => String(t || '').replace(/(\d)\s*\u2013\s*(\d)/g, '$1-$2').replace(/\s*[\u2014\u2013]\s*/g, ', ');

// How many lines the assistant put in the plan that were not on the customer's screen before (by catalogue and code).
export function addedLines(before, after) {
  if (!after || !Array.isArray(after.items)) return 0;
  const had = new Set(((before && before.items) || []).map((i) => i.catalogId + '::' + i.code));
  return after.items.filter((i) => !had.has(i.catalogId + '::' + i.code)).length;
}

// What the model sees of a product: enough to choose and cite it, small enough for big projects.
const compact = (p) => ({ catalog_id: p.catalogId, code: p.code, name: p.name, vendor: p.vendor, series: p.series, section: p.section, page: p.page, specs: p.specs, ...(p.preferred ? { preferred: true } : {}) });
// A line the model re-sends without its note or area keeps the ones already on the customer's screen.
function keepNotes(next, current) {
  const was = new Map(current.items.map((i) => [i.catalogId + '|' + i.code, i]));
  for (const it of next.items) { const o = was.get(it.catalogId + '|' + it.code); if (!o) continue; if (!it.note && o.note) it.note = o.note; if (!it.area && o.area) it.area = o.area; }
}

export async function runChat({ env, db, fetcher = fetch, messages, plan, model, settings }) {
  const policy = (settings ?? await db.settings()).vendorPolicy;
  const records = catalogRecords(await db.catalogRows());
  const cats = await loadPublicCatalogs(db, fetcher, policy, { records });
  const excluded = records.filter(rec => vendorPolicyFor(policy, rec.vendorId)?.excluded === true);
  const eligibleNames = new Set(cats.map(({ rec }) => plannerWords(rec.vendorName)));
  const excludedNames = [...new Set(excluded.map(rec => plannerWords(rec.vendorName)))].filter(name => name && !eligibleNames.has(name));
  const excludedIds = new Set(excluded.map(rec => rec.id));
  const blockedCodes = new Set();
  const checkBlocked = (line) => {
    if (excludedIds.has(lineCatalogId(line))) blockedCodes.add(plannerWords(line.code));
  };
  (Array.isArray(plan?.items) ? plan.items : []).slice(0, PLAN_LINES).forEach(checkBlocked);
  const mentionsBlocked = (reply) => {
    const words = plannerWords(reply);
    return excludedNames.some(name => includesPlannerWords(words, name))
      || [...blockedCodes].some(code => includesPlannerWords(words, code));
  };
  const convo = (Array.isArray(messages) ? messages : []).slice(-24)
    .filter(m => m?.role !== 'assistant' || !mentionsBlocked(m.text))
    .map((m) => {
      const role = m && m.role === 'assistant' ? 'assistant' : 'user';
      const files = role === 'user' ? cleanAttachments(m.files).slice(0, 6) : [];
      const note = files.length ? '\n\n[Attached: ' + files.map((f) => f.name + ' (' + KIND_LABEL[kindOf(f.type)] + ', ' + sizeLabel(f.size) + ')').join('; ') + ']' : '';
      return { role, content: ((str(m && m.text, 4000) || (files.length ? '' : '...')) + note).trim(), files };
    });
  while (convo.length && convo[0].role !== 'user') convo.shift();
  if (!convo.length) throw Object.assign(new Error('empty'), { status: 400 });
  const current = validatePlan(cats, plan || {});
  const sys = SYSTEM + '\n\nThe plan on the customer\'s screen now (they may have edited it): ' + JSON.stringify({ project: current.project, items: current.items.map((i) => ({ catalog_id: i.catalogId, code: i.code, name: i.name, qty: i.qty, ...(i.area ? { area: i.area } : {}), ...(i.note ? { note: i.note } : {}) })), assumptions: current.assumptions });
  let nextPlan = current.unknown.length ? current : null;
  const shown = new Map();
  let unknown = current.unknown;
  const context = [current.project.room, current.project.age_group, convo.at(-1)?.content].filter(Boolean).join(' ');
  // The newest message's files themselves (images and PDFs the model can read), so the planner can see a floor plan.
  // Earlier files stay as their [Attached: ...] note. The last block is cached, so the tool rounds re-read it cheaply.
  const last = convo.at(-1);
  if (last && last.files && last.files.length && db.attachment) {
    const blocks = [];
    let total = 0;
    for (const f of last.files) {
      if (blocks.length >= ATTACH_MODEL_FILES) break;
      const kind = kindOf(f.type);
      const fits = (kind === 'image' && f.type !== 'image/heic' && f.type !== 'image/heif' && f.size <= ATTACH_IMAGE_BYTES) || (kind === 'pdf' && f.size <= ATTACH_PDF_BYTES);
      if (!fits) continue;
      const bytes = await db.attachment(f.path).catch(() => null);
      if (!bytes || !bytes.length) continue;
      const real = sniffType(bytes);
      const ok = real === 'application/pdf' ? bytes.length <= ATTACH_PDF_BYTES : (real.startsWith('image/') && bytes.length <= ATTACH_IMAGE_BYTES);
      if (!ok || total + bytes.length > ATTACH_TOTAL_BYTES) continue;
      total += bytes.length;
      blocks.push(real === 'application/pdf'
        ? { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: bytes.toString('base64') }, title: f.name.slice(0, 200) }
        : { type: 'image', source: { type: 'base64', media_type: real, data: bytes.toString('base64') } });
    }
    if (blocks.length) { blocks[blocks.length - 1].cache_control = { type: 'ephemeral' }; last.textOnly = last.content; last.content = [...blocks, { type: 'text', text: last.content || 'Here is my file.' }]; }
  }
  const msgs = convo.map(({ role, content }) => ({ role, content: content || '...' }));
  for (let round = 0; round < 10; round++) {
    const ask = () => claude(env, { model: model || 'claude-sonnet-5', max_tokens: 8000, system: sys, tools: TOOLS, messages: msgs }, fetcher);
    let out;
    // A file the model refuses (too many pages, a damaged PDF) must not cost the customer the answer: ask again with the file named only.
    if (round === 0 && last && last.textOnly !== undefined) {
      try { out = await ask(); } catch (e) { msgs[msgs.length - 1] = { role: 'user', content: last.textOnly || '...' }; out = await ask(); }
    } else out = await ask();
    if (db.spendAdd) await db.spendAdd(costCents(out.usage)).catch(() => 0);
    const uses = (out.content || []).filter((c) => c.type === 'tool_use');
    if (!uses.length || out.stop_reason !== 'tool_use') {
      let reply = plainDashes((out.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('\n').trim());
      if (mentionsBlocked(reply)) reply = 'That option is unavailable in the Furniture Planner. A Midwest specialist can help, or you can explore the eligible products shown here.';
      return { reply, products: [...shown.values()].slice(0, 12), plan: nextPlan, unknown, added: addedLines(current, nextPlan) };
    }
    msgs.push({ role: 'assistant', content: out.content });
    const results = [];
    for (const u of uses) {
      let result;
      if (u.name === 'list_vendors') result = vendorList(cats);
      else if (u.name === 'search_products') {
        const ps = searchAll(cats, str(u.input?.query, 200), 20, str(u.input?.context, 300) || context, str(u.input?.category, 80));
        ps.forEach((p) => shown.set(p.id, p));
        result = ps.length ? ps.map(compact) : 'No product in the approved catalogues matched. Say so plainly and ask a clarifying question or try other words.';
      }
      else if (u.name === 'get_product') {
        checkBlocked(u.input);
        const p = findProduct(cats, str(u.input?.catalog_id, 200), str(u.input?.code, 80));
        if (p) shown.set(p.id, p);
        result = p ? compact(p) : 'Not found in that catalogue. Do not use this code.';
      }
      else if (u.name === 'update_plan') {
        (Array.isArray(u.input?.items) ? u.input.items : []).slice(0, PLAN_LINES).forEach(checkBlocked);
        const v = validatePlan(cats, u.input || {}); keepNotes(v, current); nextPlan = v; unknown = v.unknown;
        result = { saved: v.items.length, dropped_not_in_catalogue: v.unknown };
      }
      else result = 'Unknown tool.';
      results.push({ type: 'tool_result', tool_use_id: u.id, content: JSON.stringify(result).slice(0, 12000) });
    }
    msgs.push({ role: 'user', content: results });
  }
  return { reply: 'I have your plan so far. Tell me what to adjust, or press "Download PDF".', products: [...shown.values()].slice(0, 12), plan: nextPlan, unknown, added: addedLines(current, nextPlan) };
}

// ---- "Request a priced quote" ----
// The reps a customer may ask for by name (Users & Permissions >> Furniture Planner >> "Customers can choose").
// Only a name, an area and the share-link name leave the server here: never an email, a calendar or anything else.
// slug: the rep's share link name (midwestaios.com/plan?rep=jim-lindner), made from the name; the id works too.
export const repSlug = (name) => String(name || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
export function plannerReps(settings) {
  const b = plain(settings && settings.booking) ? settings.booking : {};
  const reps = plain(b.reps) ? b.reps : {};
  return Object.keys(reps).filter((id) => plain(reps[id]) && reps[id].offer === true && str(reps[id].name, 80))
    .map((id) => ({ id: str(id, 20), name: str(reps[id].name, 80), area: str(reps[id].area, 80), slug: repSlug(reps[id].name) }));
}
// The rep a visitor with no preference reaches, by name, when Midwest offers that rep by name; '' otherwise.
export function defaultRepPublic(settings) {
  const b = plain(settings && settings.booking) ? settings.booking : {};
  const id = str(b.defaultRep, 20);
  return plannerReps(settings).find((r) => r.id === id) ? id : '';
}
// The email a customer can write to when the rep they reached has no booking link yet (shown only after their request
// is saved, and only that one rep's): the rep's contact email, otherwise their calendar email.
export function repContactEmail(settings, repId) {
  const b = plain(settings && settings.booking) ? settings.booking : {};
  const r = plain(b.reps) && plain(b.reps[repId]) ? b.reps[repId] : null;
  if (!r) return '';
  const all = [r.email, ...(Array.isArray(r.hostEmails) ? r.hostEmails : [])].map((e) => normProspectEmail(str(e, 200)));
  return all.find((e) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) || '';
}
// Who a new request goes to: the rep the customer asked for when Midwest offers that rep, otherwise the default rep.
export function chooseRep(settings, wanted) {
  const w = str(wanted, 20);
  if (w && plannerReps(settings).some((r) => r.id === w)) return { repId: w, chosen: true };
  const b = plain(settings && settings.booking) ? settings.booking : {};
  return { repId: str(b.defaultRep, 20), chosen: false };
}
const repName = (settings, repId) => { const b = plain(settings && settings.booking) ? settings.booking : {}; const r = plain(b.reps) && plain(b.reps[repId]) ? b.reps[repId] : null; return r ? str(r.name, 80) : ''; };
// The booking link offered after a request: the link of the rep the request went to (the default rep when none is
// given). A rep without a link offers none, so a customer who asked for Jim is never sent to someone else's calendar.
export function bookingFor(settings, prospectId, contact, forRep) {
  const b = plain(settings && settings.booking) ? settings.booking : {};
  const repId = str(forRep, 20) || str(b.defaultRep, 20); const rep = plain(b.reps) && plain(b.reps[repId]) ? b.reps[repId] : null;
  const url = rep && /^https:\/\/[^\s]+$/.test(String(rep.url || '')) ? String(rep.url) : '';
  if (!url) return null;
  const u = new URL(url);
  u.searchParams.set('utm_source', 'midwest-plan'); u.searchParams.set('utm_content', prospectId);
  if (contact.name) u.searchParams.set('name', contact.name); if (contact.email) u.searchParams.set('email', contact.email);
  return { url: u.href, repId };
}

export async function saveRequest({ db, body, settings = {}, fetcher = fetch, now = () => new Date() }) {
  const c = plain(body.contact) ? body.contact : {};
  const contact = { name: str(c.name, 120), email: normProspectEmail(str(c.email, 200)), phone: str(c.phone, 40), company: str(c.company, 160), title: str(c.title, 120), city: str(c.city, 80), state: str(c.state, 40), type: str(c.type, 60) };
  if (!contact.name || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(contact.email) || !contact.company) throw Object.assign(new Error('Please add your name, a valid email and your school or company.'), { status: 400 });
  const requestId = str(body.requestId, 64);
  if (!/^[a-f0-9-]{16,64}$/i.test(requestId)) throw Object.assign(new Error('bad request id'), { status: 400 });
  const { repId, chosen } = chooseRep(settings, body.preferredRep);
  const bestTime = str(body.bestTime, 120);
  const camp = plain(body.campaign) ? body.campaign : {};
  const campaign = {}; for (const k of ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'ref', 'landing', 'referrer']) if (camp[k]) campaign[k] = str(camp[k], 200);
  const rows = await db.prospects();
  const all = (rows || []).map((r) => { try { return { id: r.id, ...JSON.parse(r.content) }; } catch (e) { return null; } }).filter(Boolean);
  const already = all.find((p) => Array.isArray(p.planRequests) && p.planRequests.some((q) => q.id === requestId));
  if (already) return { prospectId: already.id, repeated: true, contact, repId: already.assignedRep || repId, repName: repName(settings, already.assignedRep || repId) };
  const submitted = Array.isArray(body.plan?.items) ? body.plan.items : [];
  const cats = await loadDraftCatalogs(db, fetcher, settings.vendorPolicy, submitted.slice(0, PLAN_LINES), true);
  const plan = validatePlan(cats, body.plan, true);
  if (plan.items.length !== submitted.length) {
    throw Object.assign(new Error('Some products are no longer available in the Furniture Planner. Review your plan, then send it again.'), { status: 400 });
  }
  const { project, assumptions } = plan;
  const attachments = cleanAttachments(body.plan?.files);
  const items = plan.items.map(({ area = '', vendor, code, name, qty, note, catalog, page }) => ({ area, vendor, code, name, qty, note, catalog, page: Number(page) || null }));
  const date = now();
  let pdfUrl = '';
  if (items.length) {
    const { buildPlanPdf } = await import('../src/planner/planPdf.js');
    const logoBytes = await readFile(join(process.cwd(), 'public', 'mw-logo.png')).catch(() => null);
    const refId = typeof body.refId === 'string' && /^MW-[A-Z0-9]{8}$/.test(body.refId) ? body.refId : 'MW-' + requestId.slice(0, 8).toUpperCase();
    pdfUrl = await db.uploadPdf(Buffer.from(await buildPlanPdf({ plan, contact, refId, logoBytes, date, files: attachments })));
  }
  const at = date.toISOString();
  const request = { id: requestId, at, project, items, assumptions, pdfUrl, ...(attachments.length ? { attachments } : {}), campaign, ...(chosen ? { preferredRep: repId } : {}), ...(bestTime ? { bestTime } : {}) };
  const summary = 'Furniture Planner request ' + at.slice(0, 10) + ': ' + (project.room || 'space') + (project.headcount ? ', ' + project.headcount + ' people' : '') + '. ' + items.map((i) => i.qty + ' x ' + i.vendor + ' ' + i.code + (i.name ? ' (' + i.name + ')' : '')).join('; ') + (pdfUrl ? '. Plan PDF: ' + pdfUrl : '') + (attachments.length ? '. Customer files (open them under Planner files on this card): ' + attachments.map((f) => f.name).join(', ') : '') + (chosen ? '. Asked to talk with ' + (repName(settings, repId) || repId) : '') + (bestTime ? '. Best time to reach them: ' + bestTime : '');
  const dup = findDuplicateProspect(all, contact);
  if (dup) {
    const next = { ...dup }; delete next.id;
    for (const k of Object.keys(contact)) if (!next[k] && contact[k]) next[k] = contact[k];
    next.planRequests = [...(Array.isArray(dup.planRequests) ? dup.planRequests : []), request].slice(-20);
    next.notes = (next.notes ? next.notes + '\n\n' : '') + summary;
    if (!next.source) next.source = 'Furniture Planner';
    if (!next.status || next.status === 'Lost') next.status = 'New';
    // An existing card keeps its rep; an unassigned one goes to the rep this request chose (or the default rep).
    if (!next.assignedRep && repId) next.assignedRep = repId;
    await db.saveProspect(dup.id, next);
    return { prospectId: dup.id, updated: true, contact, repId: next.assignedRep || '', repName: repName(settings, next.assignedRep) };
  }
  const id = 'PR-PLAN-' + randomBytes(5).toString('hex').toUpperCase();
  await db.saveProspect(id, { ...contact, status: 'New', assignedRep: repId, addedAt: at, source: 'Furniture Planner', campaign, notes: summary, planRequests: [request] });
  return { prospectId: id, created: true, contact, repId, repName: repName(settings, repId) };
}

// ---- a confirmed booking (Calendly invitee.created) ----
// The key Calendly signs bookings with: PLAN_BOOKING_SIGNING_KEY when set, otherwise one derived from the server's own
// secret, so connecting a rep needs no new setting. Never sent to a browser.
export function signingKey(env) {
  if (env && env.PLAN_BOOKING_SIGNING_KEY) return String(env.PLAN_BOOKING_SIGNING_KEY);
  const base = env && env.ANTHROPIC_API_KEY;
  return base ? createHmac('sha256', String(base)).update('midwest-planner-calendly-booking').digest('hex') : '';
}
export const BOOKING_HOOK = 'https://midwestaios.com/api/plan?op=booking';
export async function connectCalendly({ env, token, fetcher = fetch, hookUrl = BOOKING_HOOK }) {
  const t = str(token, 2000);
  if (!/^[A-Za-z0-9._-]{20,2000}$/.test(t)) throw Object.assign(new Error('Paste the rep\'s Calendly personal access token.'), { status: 400 });
  const key = signingKey(env);
  if (!key) throw new Error('no signing key');
  const api = async (path, init = {}) => {
    const r = await fetcher('https://api.calendly.com' + path, { ...init, headers: { Authorization: 'Bearer ' + t, 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(15000) });
    const body = await r.json().catch(() => ({}));
    return { status: r.status, body };
  };
  const me = await api('/users/me');
  if (me.status === 401 || me.status === 403) throw Object.assign(new Error('Calendly did not accept that token. Create a new one and paste it again.'), { status: 400 });
  const u = me.body && me.body.resource;
  if (me.status !== 200 || !plain(u) || !u.uri) throw new Error('calendly ' + me.status);
  // The booking link: the rep's one active event type when there is exactly one (Calendly Free), otherwise their page.
  const ev = await api('/event_types?active=true&count=20&user=' + encodeURIComponent(u.uri));
  const active = (ev.status === 200 && Array.isArray(ev.body.collection) ? ev.body.collection : []).filter((e) => e && e.active !== false && /^https:\/\//.test(String(e.scheduling_url || '')));
  const url = active.length === 1 ? String(active[0].scheduling_url) : String(u.scheduling_url || '');
  const hook = await api('/webhook_subscriptions', { method: 'POST', body: JSON.stringify({ url: hookUrl, events: ['invitee.created'], organization: u.current_organization, user: u.uri, scope: 'user', signing_key: key }) });
  // 409: this rep's calendar already sends bookings here (connected before).
  const hooked = hook.status === 201 || hook.status === 200 || hook.status === 409;
  return { name: str(u.name, 80), email: normProspectEmail(u.email), url: /^https:\/\/\S+$/.test(url) ? url : '', hooked, hookStatus: hook.status, eventTypes: active.length };
}
export function verifyCalendly(raw, header, key, nowMs = Date.now()) {
  if (!key || !header) return false;
  const parts = Object.fromEntries(String(header).split(',').map((p) => p.split('=').map((s) => s.trim())));
  const t = Number(parts.t); if (!Number.isFinite(t) || Math.abs(nowMs / 1000 - t) > 600) return false;
  const want = createHmac('sha256', key).update(parts.t + '.' + raw).digest('hex');
  const a = Buffer.from(want), b = Buffer.from(String(parts.v1 || ''));
  return a.length === b.length && timingSafeEqual(a, b);
}
export async function applyBooking({ db, event }) {
  if (!plain(event) || event.event !== 'invitee.created' || !plain(event.payload)) return { ignored: true };
  const p = event.payload;
  const email = normProspectEmail(p.email);
  const tracked = str(p.tracking && p.tracking.utm_content, 64);
  const hostEmails = (Array.isArray(p.scheduled_event && p.scheduled_event.event_memberships) ? p.scheduled_event.event_memberships : []).map((m) => normProspectEmail(m.user_email)).filter(Boolean);
  const settings = await db.settings();
  const reps = plain(settings.booking && settings.booking.reps) ? settings.booking.reps : {};
  const repId = Object.keys(reps).find((id) => (Array.isArray(reps[id].hostEmails) ? reps[id].hostEmails : []).map(normProspectEmail).some((e) => hostEmails.includes(e))) || '';
  const rows = await db.prospects();
  const all = (rows || []).map((r) => { try { return { id: r.id, ...JSON.parse(r.content) }; } catch (e) { return null; } }).filter(Boolean);
  const hit = (tracked && all.find((x) => x.id === tracked)) || (email && all.find((x) => normProspectEmail(x.email) === email));
  if (!hit) return { unmatched: true };
  // Only a calendar Midwest connected for one of its reps can move a card (a stranger's Calendly signed with the same key cannot).
  if (!repId) return { prospectId: hit.id, unknownHost: true };
  const next = { ...hit }; delete next.id;
  const start = str(p.scheduled_event && p.scheduled_event.start_time, 40);
  const uri = str(p.uri, 300);
  if ((Array.isArray(next.bookings) ? next.bookings : []).some((b) => b.uri === uri)) return { prospectId: hit.id, repeated: true };
  next.bookings = [...(Array.isArray(next.bookings) ? next.bookings : []), { uri, start, repId, hostEmails, at: new Date().toISOString() }].slice(-10);
  if (repId) next.assignedRep = repId;
  next.status = 'Meeting Set';
  next.notes = (next.notes ? next.notes + '\n\n' : '') + 'Meeting booked' + (start ? ' for ' + start : '') + (repId ? ' with ' + repId : '') + ' (confirmed by the calendar).';
  await db.saveProspect(hit.id, next);
  return { prospectId: hit.id, repId };
}

// ---- abuse limits for a public door ----
const hits = new Map();
function limited(ip, max, windowMs) {
  const now = Date.now(); const k = ip + '|' + max; const h = (hits.get(k) || []).filter((t) => now - t < windowMs);
  h.push(now); hits.set(k, h); if (hits.size > 5000) hits.clear();
  return h.length > max;
}
const readRaw = (req) => new Promise((ok, no) => { let s = ''; req.on('data', (d) => { s += d; if (s.length > 200000) no(new Error('too big')); }); req.on('end', () => ok(s)); req.on('error', no); });

export function planHandler(env, deps = {}) {
  const fetcher = deps.fetch || fetch;
  return async (req, res) => {
    const db = deps.db || makeDb(fetcher, () => serverKey(req, fetcher));
    res.setHeader('Cache-Control', 'no-store'); res.setHeader('X-Content-Type-Options', 'nosniff');
    const op = String((req.query && req.query.op) || '');
    const ip = String((req.headers && (req.headers['x-forwarded-for'] || '')) || '').split(',')[0].trim() || 'unknown';
    try {
      if (op === 'booking') {
        if (req.method !== 'POST') return res.status(405).json({ ok: false });
        const raw = await readRaw(req);   // the exact bytes Calendly signed; req.body is never touched here
        if (!verifyCalendly(raw, req.headers['calendly-webhook-signature'], signingKey(env))) return res.status(401).json({ ok: false });
        return res.status(200).json({ ok: true, ...(await applyBooking({ db, event: JSON.parse(raw) })) });
      }
      if (op === 'config') {
        const [settings, rows] = await Promise.all([db.settings(), db.catalogRows().catch(() => [])]);
        const vendors = [...new Set(publicCatalogs(catalogRecords(rows), settings.vendorPolicy).map((r) => str(r.vendorName, 60)).filter(Boolean))].sort();
        return res.status(200).json({ ok: true, booking: !!bookingFor(settings, 'x', {}), reps: plannerReps(settings), defaultRep: defaultRepPublic(settings), vendors, theme: settings && settings.theme === 'dark' ? 'dark' : 'light' });
      }
      if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'Use POST.' });
      const body = plain(req.body) ? req.body : (() => { try { return JSON.parse(req.body); } catch (e) { return {}; } })();
      if (op === 'calendly-connect') {
        if (!(await (deps.staff || requireStaff)(req, res))) return;   // Midwest staff only
        if (limited(ip, 10, 10 * 60 * 1000)) return res.status(429).json({ ok: false, error: 'Please wait a minute and try again.' });
        const out = await connectCalendly({ env, token: body.token, fetcher });
        return res.status(200).json({ ok: true, ...out });
      }
      if (op === 'chat') {
        if (limited(ip, 40, 10 * 60 * 1000)) return res.status(429).json({ ok: false, error: 'You are going quickly. Please wait a minute and try again.' });
        // The admin's daily limit (Users & Permissions >> Furniture Planner): once today's spend reaches it, the planner rests until tomorrow.
        const [settings, spent] = await Promise.all([db.settings(), db.spendToday()]);
        if (spent >= dailyLimitCents(settings)) return res.status(429).json({ ok: false, code: 'daily_limit', error: 'The planner has reached today\'s limit. Your plan is saved on this device: download it, or press "Request a priced quote" and Midwest will help you directly.' });
        const out = await runChat({ env, db, fetcher, messages: body.messages, plan: body.plan, settings });
        return res.status(200).json({ ok: true, ...out });
      }
      if (op === 'validate') {
        if (limited('validate:' + ip, 80, 10 * 60 * 1000)) return res.status(429).json({ ok: false, error: 'Please wait a minute and try again.' });
        const settings = await db.settings();
        const items = (Array.isArray(body.plan?.items) ? body.plan.items : []).slice(0, PLAN_LINES);
        const products = (Array.isArray(body.products) ? body.products : []).slice(0, PLAN_LINES);
        const cats = await loadDraftCatalogs(db, fetcher, settings.vendorPolicy, [...items, ...products]);
        return res.status(200).json({ ok: true, plan: validatePlan(cats, body.plan), products: validatePlan(cats, { items: products }).items });
      }
      if (op === 'request') {
        if (limited(ip, 8, 10 * 60 * 1000)) return res.status(429).json({ ok: false, error: 'Please wait a minute and try again.' });
        const settings = await db.settings();
        const saved = await saveRequest({ db, body, settings, fetcher });
        const booking = bookingFor(settings, saved.prospectId, saved.contact, saved.repId);
        return res.status(200).json({ ok: true, saved: true, repeated: !!saved.repeated, booking: booking ? booking.url : '', rep: saved.repName || '', repEmail: booking ? '' : repContactEmail(settings, saved.repId) });
      }
      return res.status(400).json({ ok: false, error: 'Unknown request.' });
    } catch (e) {
      return res.status(e && e.status === 400 ? 400 : 503).json({ ok: false, error: e && e.status === 400 ? e.message : 'The planner could not answer just now. Please try again.' });
    }
  };
}
export default function handler(req, res) { return planHandler(process.env)(req, res); }
