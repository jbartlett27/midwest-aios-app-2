import {JSDOM} from 'jsdom';import assert from 'node:assert/strict';import fs from 'node:fs';import {build} from 'esbuild';
// View as another user (J, Dec 3 2026): the master login sees the app as the person it picks. Made-up users; no
// network and no database. Checks the shipped src/viewAs.jsx, its wiring in src/App.jsx and the server function.
const mutantIdx=process.argv.includes('--mutant')?Number(process.argv[process.argv.indexOf('--mutant')+1]):-1;
const MUTANTS=[
  ['only the master can view as someone','src/viewAs.jsx','if (!isMaster(signedIn) || !viewAs','if (!viewAs'],
  ['changes while viewing are stamped as the master viewing','src/viewAs.jsx','name: String(viewAs.name || viewAs.username || "User") + " (viewed by " + String(signedIn.name || "Master Admin") + ")",','name: String(viewAs.name || viewAs.username || "User"),'],
  ['the picker is shown to the master only','src/viewAs.jsx','if (!isMaster(signedInUser)) return null;',''],
  ['the banner has an exit button','src/viewAs.jsx','<button type="button" data-view-as-exit onClick={onExit}','<button type="button" data-view-as-exit'],
  ['the picker never lists the master itself','src/viewAs.jsx','list.filter(u => u && u.id !== MASTER_ID)','list.filter(u => u)'],
  ['presence stays the person really signed in','src/App.jsx','db.trackPresence(signedInUser);','db.trackPresence(currentUser);'],
  ['the Network tabs never open as the viewed person','src/App.jsx','<NetworkPage key={p.id} view={p.view} currentUser={signedInUser}','<NetworkPage key={p.id} view={p.view} currentUser={currentUser}'],
  ['the server lets only the master session view as','supabase/migrations/20261203060000_master_view_as.sql',"if me is distinct from 'USR-000' then return jsonb_build_object('ok', false, 'code', 'master'); end if;\n  if p_action","if me is null then return jsonb_build_object('ok', false, 'code', 'master'); end if;\n  if p_action"],
  ['the server logs every start and stop','supabase/migrations/20261203060000_master_view_as.sql',"insert into public.mw_view_as_log (by_user, as_user, as_name, action) values (me, u.id, coalesce(u.name, ''), p_action);",''],
];
const read=(f)=>{const t=fs.readFileSync('../../'+f,'utf8');if(mutantIdx<0||MUTANTS[mutantIdx][1]!==f)return t;assert.ok(t.includes(MUTANTS[mutantIdx][2]),'mutation anchor missing: '+MUTANTS[mutantIdx][0]);return t.replace(MUTANTS[mutantIdx][2],MUTANTS[mutantIdx][3]);};

// 1. Wiring in App.jsx and the server function (source checks)
const app=read('src/App.jsx');
assert.ok(app.includes('const currentUser = effectiveUser(signedInUser, viewAsUser);'),'the app behaves as the effective user');
assert.ok(app.includes('db.trackPresence(signedInUser);'),'presence is the real person');
assert.ok(app.includes('useNetworkPilot(signedInUser)'),'Network tab status is the real person');
assert.ok(app.includes('<NetworkPage key={p.id} view={p.view} currentUser={signedInUser}'),'the Network frame is always the real person');
assert.ok(app.includes('currentUser?.viewedBy?<ViewAsNetworkNote'),'while viewing, Network tabs show the private note');
assert.ok(app.includes('{!currentUser?.viewedBy&&<NetworkBell'),'the bell is hidden while viewing');
assert.ok(app.includes('<ViewAsBanner user={currentUser} onExit={stopViewAs}/>'),'the banner is on every page');
assert.ok(/const logout = \(\) => \{[^\n]*setViewAsUser\(null\); saveViewAs\(null\);/.test(app),'signing out ends the view');
const sql=read('supabase/migrations/20261203060000_master_view_as.sql');
const fn=sql.slice(sql.indexOf('create or replace function public.mw_view_as('),sql.indexOf('create or replace function public.mw_view_as_log_read'));
assert.ok(fn.includes("if me is distinct from 'USR-000' then return jsonb_build_object('ok', false, 'code', 'master'); end if;\n  if p_action"),'server: master session only');
assert.ok(fn.includes('insert into public.mw_view_as_log'),'server: every start and stop is logged');
assert.ok(fn.includes("u.id = 'USR-000'"),'server: never view as the master');
assert.ok(/revoke all on public\.mw_view_as_log from anon, authenticated;/.test(sql),'the log cannot be read or edited with the public key');

// 2. The component module
const r=await build({stdin:{contents:read('src/viewAs.jsx'),resolveDir:'../../src',sourcefile:'src/viewAs.jsx',loader:'jsx'},bundle:true,write:false,format:'esm',platform:'browser',external:['react','react-dom'],jsx:'transform'});
const out='./.view-as.mjs';fs.writeFileSync(out,r.outputFiles[0].text);let M;try{M=await import(out+'?'+Date.now())}finally{fs.unlinkSync(out)}
const MASTER={id:'USR-000',name:'Master Admin',role:'admin'},DAVE={id:'USR-002',name:'Dave Welter',role:'admin',pages:null},JACKIE={id:'USR-006',name:'Jackie Biller',role:'sales',rep_id:'S006'};
assert.equal(M.effectiveUser(MASTER,null),MASTER);
assert.equal(M.effectiveUser(DAVE,JACKIE),DAVE,'a non-master login can never view as someone');
assert.equal(M.effectiveUser(MASTER,MASTER),MASTER);
const e=M.effectiveUser(MASTER,JACKIE);
assert.equal(e.id,'USR-006');assert.equal(e.role,'sales');assert.equal(e.rep_id,'S006','sees Jackie\'s jobs (her rep id)');
assert.equal(e.viewedBy,'USR-000');assert.equal(e.viewAsName,'Jackie Biller');
assert.equal(e.name,'Jackie Biller (viewed by Master Admin)','changes are stamped as the master viewing');

// 3. Rendered
const dom=new JSDOM('<!doctype html><div id="r"></div>',{url:'https://midwestaios.com/'});
Object.assign(globalThis,{window:dom.window,document:dom.window.document,HTMLElement:dom.window.HTMLElement,sessionStorage:dom.window.sessionStorage,IS_REACT_ACT_ENVIRONMENT:true});
const React=(await import('react')).default;const {createRoot}=await import('react-dom/client');const {act}=await import('react');
const root=createRoot(document.getElementById('r'));
const q=(s)=>document.querySelector(s);
await act(async()=>{root.render(React.createElement(M.ViewAsPicker,{signedInUser:DAVE,viewing:null,fetchUsers:async()=>[],fetchLog:async()=>[],onPick:async()=>{}}))});
assert.ok(!q('[data-view-as-open]'),'no View as button for anyone but the master');
let picked=null;
await act(async()=>{root.render(React.createElement(M.ViewAsPicker,{signedInUser:MASTER,viewing:null,fetchUsers:async()=>[MASTER,DAVE,JACKIE],fetchLog:async()=>[{at:'2026-12-03T06:00:00Z',as:'Dave Welter',action:'start'}],onPick:async(u)=>{picked=u}}))});
assert.ok(q('[data-view-as-open]'),'the master has View as');
await act(async()=>{q('[data-view-as-open]').dispatchEvent(new dom.window.MouseEvent('click',{bubbles:true}))});
await act(async()=>{await new Promise(r=>setTimeout(r,0))});
assert.ok(!q('[data-view-as-user="USR-000"]'),'the master is not in the list');
assert.ok(q('[data-view-as-user="USR-002"]')&&q('[data-view-as-user="USR-006"]'),'everyone else is');
assert.ok(document.body.textContent.includes('viewed as Dave Welter'),'recent views are shown');
await act(async()=>{q('[data-view-as-user="USR-006"]').dispatchEvent(new dom.window.MouseEvent('click',{bubbles:true}))});
assert.equal(picked&&picked.id,'USR-006');
let exited=0;
await act(async()=>{root.render(React.createElement(M.ViewAsBanner,{user:MASTER,onExit:()=>{exited++}}))});
assert.ok(!q('[data-view-as-banner]'),'no banner when not viewing');
await act(async()=>{root.render(React.createElement(M.ViewAsBanner,{user:e,onExit:()=>{exited++}}))});
assert.ok(q('[data-view-as-banner]').textContent.includes('Viewing as Jackie Biller'));
await act(async()=>{q('[data-view-as-exit]').dispatchEvent(new dom.window.MouseEvent('click',{bubbles:true}))});
assert.equal(exited,1,'Exit view ends it');
await act(async()=>{root.render(React.createElement(M.ViewAsNetworkNote,{user:e,onExit:()=>{}}))});
assert.ok(q('[data-view-as-network]').textContent.includes('Jackie Biller\'s Network is private'));
await act(async()=>{root.unmount()});
const src=fs.readFileSync('../../src/viewAs.jsx','utf8');assert.ok(!/—/.test(src),'no em dashes');
console.log('PASS view as another user ('+(mutantIdx<0?'source':'mutant '+mutantIdx)+')');
