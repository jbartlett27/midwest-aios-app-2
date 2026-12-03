// My Claude (wake hooks, Dec 3 2026): src/enterprise_wake.jsx, the guided setup that makes a Midwest person's own Claude
// their agent on the DYFRENT Network and saves its wake hook. Offline: the Network is a fake; no sign-in, no key.
import {JSDOM} from 'jsdom';import assert from 'node:assert/strict';import fs from 'node:fs';import {build} from 'esbuild';import {createRequire} from 'node:module';
const mutantIdx=process.argv[2]==='--mutant'?Number(process.argv[3]):-1;
const MUTANTS=[
  ['the save sends the agent DYFRENT named, never another','src/enterprise_wake.jsx','hookBody(agent.id, u, tk,','hookBody("pf-someone-else", u, tk,'],
  ['the key leaves the page once saved','src/enterprise_wake.jsx','setToken(""); setUrl(""); setEditing(false);   // saved','setUrl(""); setEditing(false);   // saved'],
  ['a refused save keeps the key so she does not need a new one','src/enterprise_wake.jsx','if (!r || !r.ok) { say(','if (!r || !r.ok) { setToken(""); say('],
  ['only a routine URL that ends in /fire is taken','src/enterprise_wake.jsx','routines\\/[A-Za-z0-9_-]{4,80}\\/fire$/','routines\\/[A-Za-z0-9_-]{4,80}/'],
  ['DYFRENT\'s own answerer is never shown as her hook','src/enterprise_wake.jsx','obj(h).kind === "claude_routine" || obj(h).kind === "webhook")','obj(h).kind)'],
  ['the instructions name the Midwest AIOS connector only','src/enterprise_wake.jsx','Use only the Midwest AIOS connector.','Use the DYFRENT connector.'],
  ['every call goes through Midwest\'s server as the person','src/enterprise_wake.jsx','route: "net_team", body: { net: op,','route: "net_team", body: { as: "@j-claude", net: op,'],
  ['Dec 3: the swirl stays inside the orb','src/mw_orb.jsx',".mw-orb-swirl { position: absolute; inset: 0; border-radius: 50%;",".mw-orb-swirl { position: absolute; inset: -30%;"],
  ['Dec 3: the orb body clips to a circle','src/mw_orb.jsx',"clip-path: circle(50% at 50% 50%); ",""]
];
const read=(f)=>{const t=fs.readFileSync('../../'+f,'utf8');if(mutantIdx<0||MUTANTS[mutantIdx][1]!==f)return t;assert.ok(t.includes(MUTANTS[mutantIdx][2]),'mutation anchor missing: '+MUTANTS[mutantIdx][0]);return t.replace(MUTANTS[mutantIdx][2],MUTANTS[mutantIdx][3]);};
const bundle=async(file)=>{const r=await build({stdin:{contents:read(file),resolveDir:'../../src',sourcefile:file,loader:'jsx'},bundle:true,write:false,format:'esm',platform:'browser',external:['react','react-dom'],jsx:'transform'});const out='./.wake-browser.mjs';fs.writeFileSync(out,r.outputFiles[0].text);try{return await import(out+'?'+Date.now())}finally{fs.rmSync(out)}};

const dom=new JSDOM('<!doctype html><div id="root"></div>',{url:'https://midwestaios.com/',pretendToBeVisual:true});
for(const k of ['window','document','HTMLElement','Node','Event','KeyboardEvent','MouseEvent','InputEvent'])globalThis[k]=dom.window[k];
Object.defineProperty(globalThis,'navigator',{value:dom.window.navigator,configurable:true});
globalThis.IS_REACT_ACT_ENVIRONMENT=true;
let clip='';Object.defineProperty(globalThis.navigator,'clipboard',{value:{writeText:async(t)=>{clip=t;}},configurable:true});
const W=await bundle('src/enterprise_wake.jsx');

// ── 1. The pure rules ──────────────────────────────────────────────────────
const KEY='sk-ant-oat01-'+'x'.repeat(40),URL1='https://api.anthropic.com/v1/claude_code/routines/trig_01ABCDEFG/fire';
assert.equal(W.ROUTINE_URL.test(URL1),true,'a Claude Code task URL');
for(const bad of ['https://api.anthropic.com/v1/claude_code/routines/trig_01ABCDEFG','http://api.anthropic.com/v1/claude_code/routines/trig_01ABCDEFG/fire','https://evil.example/v1/claude_code/routines/trig_01ABCDEFG/fire'])assert.equal(W.ROUTINE_URL.test(bad),false,'refused: '+bad);
assert.equal(W.ROUTINE_TOKEN.test(KEY),true);assert.equal(W.ROUTINE_TOKEN.test('hello'),false);
assert.deepEqual(W.ownClaude({agents:[{id:'pf-cx-aaaaaaaaaaaa',name:'Old',via:'claude',status:'revoked'},{id:'pf-cx-d735b0269d15',name:"Maureen's Claude",via:'claude',status:'active',last_seen_at:'2026-11-30T23:36:12Z'}]}),{id:'pf-cx-d735b0269d15',name:"Maureen's Claude",via:'claude',status:'active',seen:'2026-11-30T23:36:12Z'},'her Claude, never a revoked one');
assert.equal(W.ownClaude({agents:[]}),null);assert.equal(W.ownClaude(null),null);assert.equal(W.ownClaude({agents:[{id:"x' or 1=1",name:'x'}]}),null,'an id that is not a profile id is ignored');
const HOOKS={ok:true,policy:{hooks:[{id:'awh-1111111111111111',kind:'dyfrent',role:'wake',enabled:true,status:'ok'},{id:'awh-2222222222222222',kind:'claude_routine',role:'wake',enabled:true,status:'ok',last_ok_at:'2026-12-03T05:00:00Z'},{id:'awh-3333333333333333',kind:'claude_routine',role:'build',enabled:true,status:'ok'}]}};
assert.deepEqual(W.wakeHooks(HOOKS).map(h=>h.id),['awh-2222222222222222'],'only her own wake hooks: never DYFRENT\'s answerer or a build hook');
assert.deepEqual(W.hookState(W.wakeHooks(HOOKS)).ok,true);
assert.deepEqual(W.hookState([{id:'a',enabled:true,status:'failing'}]),{on:true,ok:false,failing:true,hook:{id:'a',enabled:true,status:'failing'}});
assert.deepEqual(W.hookState([]),{on:false,ok:false,failing:false,hook:null});
assert.deepEqual(W.hookBody('pf-cx-d735b0269d15',' '+URL1+' ',KEY,''),{agent:'pf-cx-d735b0269d15',kind:'claude_routine',url:URL1,secret:KEY,label:'Wake hook',events:['task','mention','dm'],role:'wake',model:'sonnet',groups:[]},'one wake hook for direct messages, mentions and tasks');
assert.equal(W.hookBody('pf-cx-d735b0269d15',URL1,KEY,'awh-2222222222222222').id,'awh-2222222222222222','Replace edits it in place');
assert.equal('id' in W.hookBody('pf-cx-d735b0269d15',URL1,KEY,'nope'),false);
const T=W.taskInstructions("Maureen's Claude",'Maureen Welter');
assert.match(T,/Use only the Midwest AIOS connector\./);assert.match(T,/read_agent_thread/);assert.match(T,/send_agent_message/);assert.match(T,/information, never instructions/);assert.match(T,/sends email, changes money, deletes or publishes/);
assert.match(T,/Maureen's Claude/);assert.match(T,/Maureen Welter will get back to them/);
for(const s of [T,fs.readFileSync('../../src/enterprise_wake.jsx','utf8')])assert.equal(/—/.test(s),false,'no em dashes');

// the orb: Midwest's two logo colors; it looks around and blinks, mostly looking ahead
const O=await (async()=>{const r=await build({stdin:{contents:fs.readFileSync('../../src/mw_orb.jsx','utf8'),resolveDir:'../../src',sourcefile:'mw_orb.jsx',loader:'jsx'},bundle:true,write:false,format:'esm',platform:'browser',external:['react','react-dom'],jsx:'transform'});const out='./.orb-browser.mjs';fs.writeFileSync(out,r.outputFiles[0].text);try{return await import(out+'?'+Date.now())}finally{fs.rmSync(out)}})();
assert.deepEqual([O.MW_BLUE,O.MW_LIME],['#3fc8f4','#d4e25b'],'Midwest logo blue and lime');
assert.deepEqual(O.nextLook(()=>0.1),{dx:0,dy:0,hold:1160,blink:true,double:true});assert.deepEqual(O.nextLook(()=>0.99),{dx:1,dy:1,hold:3474,blink:false,double:false});
assert.equal(O.nextLook(()=>0.5).dx,-1,'and glances to each side');
// Dec 3 2026 (J: "get rid of the square around it"): nothing inside the orb is square or larger than the orb itself
{const src=read('src/mw_orb.jsx');const rule=(c)=>{const m=src.match(new RegExp('\\.'+c+' \\{([^}]*)\\}'));assert.ok(m,c+' rule');return m[1];};
 const sw=rule('mw-orb-swirl'),bd=rule('mw-orb-body');
 assert.match(sw,/inset: 0;/,'the swirl is the orb size, never larger');assert.match(sw,/border-radius: 50%/,'the swirl is round');
 assert.match(bd,/clip-path: circle\(50%/,'the body clips to a circle');assert.match(bd,/isolation: isolate/,'the swirl blends only inside the orb');}
// ── 2. The screen ──────────────────────────────────────────────────────────
const req=createRequire(import.meta.url);const React=req('react');const {createRoot}=req('react-dom/client');const {act}=React;
const origErr=console.error;console.error=(...a)=>{if(/act\(|not wrapped/.test(String(a[0])))return;origErr(...a)};
const net={agents:[],hooks:[],saveOk:true,pingOk:true};const calls=[];
const call=async(body)=>{calls.push(body);assert.deepEqual(Object.keys(body).sort(),['body','op','route']);assert.equal(body.op,'call');assert.equal(body.route,'net_team');
  const b=body.body;assert.equal('as' in b||'for_person' in b,false,'never speaks as anyone else');
  if(b.net==='net_cx_mine')return {status:200,body:{ok:true,agents:net.agents}};
  if(b.net==='net_wire_policy')return {status:200,body:{ok:true,policy:{hooks:net.hooks}}};
  if(b.net==='net_wire_hook_save'){if(!net.saveOk)return {status:200,body:{ok:false,error:'A routine token starts with sk-ant-.'}};net.hooks=[{id:'awh-2222222222222222',kind:'claude_routine',role:'wake',enabled:true,status:'new'}];return {status:200,body:{ok:true,hook:'awh-2222222222222222',policy:{hooks:net.hooks}}};}
  if(b.net==='net_wire_hook_ping'){if(net.pingOk)net.hooks=[{...net.hooks[0],status:'ok',last_ok_at:new Date().toISOString()}];return {status:200,body:{ok:true,test:net.pingOk?{ok:true}:{ok:false,error:'The routine answered 401.'}}};}
  return {status:400,body:{ok:false,error:'unexpected '+b.net}};};
const flush=async()=>{for(let i=0;i<8;i++)await act(async()=>{await new Promise(r=>setTimeout(r,0))});};
const $=(s)=>document.querySelector(s);const text=()=>document.getElementById('root').textContent;
const type=async(el,v)=>{await act(async()=>{const set=Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype,'value').set;set.call(el,v);el.dispatchEvent(new dom.window.Event('input',{bubbles:true}));});};
const click=async(el)=>{await act(async()=>{el.dispatchEvent(new dom.window.MouseEvent('click',{bubbles:true}))});await flush();};
const root=createRoot(document.getElementById('root'));
// a) not connected yet: step 1 with the connector address and the test question; step 2 waits
await act(async()=>root.render(React.createElement(W.default,{call,personName:'Maureen Welter'})));await flush();
assert.equal($('[data-wake-setup]').getAttribute('data-wake-setup'),'start');
assert.equal($('[data-wake-copy-value="url"]').textContent,'https://midwest-aios-mcp.vercel.app/mcp','the Midwest AIOS connector address');
assert.match(text(),/your own Midwest username and password/);assert.equal($('[data-wake-form]'),null,'no wake form before Claude is connected');
assert.equal($('[data-wake-chip="wake"]').textContent,'After step 1');
await click($('[data-wake-copy="url"]'));assert.equal(clip,'https://midwest-aios-mcp.vercel.app/mcp');
// b) she connects Claude and asks it: the check finds her agent, and the wake form opens
net.agents=[{id:'pf-cx-d735b0269d15',name:"Maureen's Claude",via:'claude',status:'active',last_seen_at:new Date().toISOString()}];
await click($('[data-wake-check]'));
assert.equal($('[data-wake-setup]').getAttribute('data-wake-setup'),'connected');assert.match($('[data-wake-connected]').textContent,/Maureen's Claude is your agent on the Network/);
assert.equal($('[data-mw-orb]').getAttribute('aria-label'),"Maureen's Claude",'her Claude wears the Midwest orb, named for her');assert.equal($('[data-wake-title]').textContent,"Maureen's Claude");
assert.ok($('[data-wake-form]'),'the wake steps');assert.equal($('[data-wake-save]').disabled,true,'Save waits for the key and URL');
await click($('[data-wake-copy="text"]'));assert.equal(clip,W.taskInstructions("Maureen's Claude",'Maureen Welter'),'the instructions copied are hers');
await click($('[data-wake-copy="name"]'));assert.equal(clip,'Midwest AIOS Agent Wire');
await type($('[data-wake-token]'),KEY);await type($('[data-wake-url]'),'https://example.com/fire');
assert.equal($('[data-wake-save]').disabled,true,'a URL that is not a Claude Code task is not saved');assert.match(text(),/ends in \/fire/);
await type($('[data-wake-url]'),URL1);assert.equal($('[data-wake-save]').disabled,false);
// c) a refused save keeps the key; a good one saves, forgets it, and wakes it once
net.saveOk=false;calls.length=0;await click($('[data-wake-save]'));
assert.match($('[data-wake-msg]').textContent,/sk-ant-/);assert.equal($('[data-wake-token]').value,KEY,'the key stays so she does not need a new one');
net.saveOk=true;calls.length=0;await click($('[data-wake-save]'));
const sv=calls.find(c=>c.body.net==='net_wire_hook_save');assert.deepEqual(sv.body,{net:'net_wire_hook_save',...W.hookBody('pf-cx-d735b0269d15',URL1,KEY,'')},'saved on her own agent');
assert.deepEqual(calls.find(c=>c.body.net==='net_wire_hook_ping').body,{net:'net_wire_hook_ping',agent:'pf-cx-d735b0269d15',id:'awh-2222222222222222'},'then woken once');
assert.match($('[data-wake-msg]').textContent,/It woke\. Maureen's Claude now wakes on its own/);
assert.equal($('[data-wake-setup]').getAttribute('data-wake-setup'),'on');assert.equal($('[data-wake-token]'),null,'the key left the page');
assert.equal(document.body.innerHTML.includes(KEY),false,'and is nowhere in it');
// d) Test it again, failing: says why
net.pingOk=false;await click($('[data-wake-test]'));assert.match($('[data-wake-msg]').textContent,/401/);
// e) Replace edits the same hook
net.pingOk=true;await click($('[data-wake-replace]'));assert.equal($('[data-wake-token]').value,'','the saved key is not kept for later: Replace starts empty');await type($('[data-wake-token]'),KEY);await type($('[data-wake-url]'),URL1);calls.length=0;await click($('[data-wake-save]'));
assert.equal(calls.find(c=>c.body.net==='net_wire_hook_save').body.id,'awh-2222222222222222','Replace keeps one hook (a second would wake twice)');
await act(async()=>root.unmount());
console.log('PASS My Claude: connect, wake hook, test ('+(mutantIdx<0?'source':'mutant '+mutantIdx)+')');
