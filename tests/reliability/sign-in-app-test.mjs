// The app's side of signing in: the session file, the /api doors, live updates, and the Face ID screens. Offline.
import {build} from 'esbuild';import {JSDOM} from 'jsdom';import assert from 'node:assert/strict';import fs from 'node:fs';import {createRequire} from 'node:module';
const M=[
 ['a login that is about to end is renewed','src/session.js','login.until - EARLY_MS > Date.now()','true'],
 ['a refused call is asked once more','src/session.js',"if (r.status !== 401 ||","if (true ||"],
 ['an outside 401 is not repeated','src/session.js',"r.headers.get('x-mw-signin') === '1'","true"],
 ['many calls share one renewal','src/session.js','if (!renewing) {','{'],
 ['an ended session signs out','src/session.js','window.dispatchEvent(new Event(SIGNED_OUT))',''],
 ['a down sign-in service is not asked nonstop','src/session.js',"if (!renewing && pause.until > Date.now()) throw new Error(pause.error);",""],
 ['the wait grows after each failure','src/session.js',"pause.ms ? pause.ms * 2 : PAUSE_FIRST","PAUSE_FIRST"],
 ['a working renewal ends the wait','src/session.js',"  pause = { until: 0, ms: 0, error: '' };\n  login =","  login ="],
 ['a tab with no session signs in again','src/session.js',"typeof u.session !== 'string' || !u.session","false"],
 ['the doors need a person','api/_staff.js','if (person) return person;','return person || {};'],
 ['an AI check only looks','api/_staff.js',"if (person && person.role === 'ai')",'if (false)'],
 ['the public key is not a person','api/_staff.js',"if (!token || token === ANON) return { person: null };","if (!token) return { person: null };"],
 ['email is for staff','api/send-email.js',"if (!(await requireStaff(req, res))) return;",""],
 ['the bank link is for staff','api/plaid-link.js',"if (!(await requireStaff(req, res))) return;",""],
 ['reminders keep names to staff','api/task-reminders.js','...(staff ? {','...(true ? {'],
 ['a dry run is for staff','api/task-reminders.js','if (wantsDry && !staff)','if (false)'],
 ['the card leaves once a passkey is there','src/passkeys.jsx','|| passkeys.length) return null;',') return null;'],
 ['closing the card leaves the row','src/passkeys.jsx','{card && <Dialog','{true && <Dialog'],
 ['an old device needs the password first','src/passkeys.jsx',"if (r.confirm) setConfirm(true);",""],
 ['a late check is not called whole','src/passkeys.jsx','late = mins > 45','late = false'],
 ['a broken seal is not called whole','src/passkeys.jsx',"s.ok ? 'All whole'","true ? 'All whole'"],
 ['the switch asks the device before going off','src/passkeys.jsx',"on: !two, proof }","on: !two }"],
 ['a closed prompt changes nothing','src/passkeys.jsx',"if (proof === null) { setBusy(false); return; }\n    const r = await authCall('two_step'","const r = await authCall('two_step'"],
 ['the right password is not a sign-in','src/supabase.js',"if (a.code === 'second' && a.options) return { second: a.options };",""],
 ['live tables join as the person','src/supabase.js','table }] }, access_token: jwt }','table }] } }'],
 ['a renewed login reaches the open line','src/supabase.js',"event: 'access_token'","event: 'x'"],
 ['signing out closes the line for good','src/supabase.js','setTimeout(() => { if (this.wanted) this.connect(); }, 3000);','setTimeout(() => this.connect(), 3000);'],
];
const mi=process.argv.indexOf('--mutant'),mutant=mi>0?M[Number(process.argv[mi+1])]:null;
if(process.argv.includes('--count')){console.log(M.length);process.exit()}
const require=createRequire(import.meta.url);
const load=async(file,out)=>{await build({entryPoints:['../../'+file],bundle:true,platform:'node',format:'cjs',jsx:'automatic',external:['react','react-dom','react/jsx-runtime'],outfile:out,logLevel:'error',plugins:mutant?[{name:'m',setup(b){b.onLoad({filter:/\.(js|jsx)$/},a=>{if(!a.path.endsWith('/'+mutant[1]))return;const s=fs.readFileSync(a.path,'utf8');if(s.split(mutant[2]).length!==2)throw new Error('mutation anchor: '+mutant[0]);return{contents:s.replace(mutant[2],()=>mutant[3]),loader:a.path.endsWith('x')?'jsx':'js',resolveDir:a.path.replace(/\/[^/]+$/,'')}})}}]:[]});return require('./'+out)};
if(mutant)fs.readFileSync('../../'+mutant[1],'utf8').split(mutant[2]).length===2||(()=>{throw new Error('mutation anchor: '+mutant[0])})();

const dom=new JSDOM('<div id="root"></div>',{url:'https://midwestaios.com/',pretendToBeVisual:true});
Object.defineProperty(globalThis,'navigator',{value:dom.window.navigator,configurable:true});
Object.assign(globalThis,{window:dom.window,document:dom.window.document,HTMLElement:dom.window.HTMLElement,Event:dom.window.Event,sessionStorage:dom.window.sessionStorage,IS_REACT_ACT_ENVIRONMENT:true});
const jwt=(n,life=3600)=>'h.'+Buffer.from(JSON.stringify({iat:1000,exp:1000+life,n})).toString('base64')+'.s';
const json=(status,body,headers={})=>({status,ok:status<300,headers:{get:k=>headers[k]||null},json:async()=>body});
const tick=(ms=0)=>new Promise(r=>setTimeout(r,ms));
await build({stdin:{contents:"export * from '../../src/session.js';export {db} from '../../src/supabase.js';export * as pk from '../../src/passkeys.jsx';",resolveDir:process.cwd()},bundle:true,platform:'node',format:'cjs',jsx:'automatic',external:['react','react-dom','react/jsx-runtime'],outfile:'sign-in-bundle.cjs',logLevel:'error',plugins:mutant?[{name:'m',setup(b){b.onLoad({filter:/src\/.*\.(js|jsx)$/},a=>{if(!a.path.endsWith('/'+mutant[1]))return;return{contents:fs.readFileSync(a.path,'utf8').replace(mutant[2],()=>mutant[3]),loader:a.path.endsWith('x')?'jsx':'js'}})}}]:[]});
const S=require('./sign-in-bundle.cjs');

// 1. The session file.
{let n=0,calls=[],refuse=0;
 globalThis.fetch=async(url,o)=>{calls.push({url,auth:o.headers.Authorization,body:o.body});if(url.endsWith('/mw-auth')){const b=JSON.parse(o.body);if(b.op==='signout')return json(200,{ok:true});await tick(5);return b.session==='dead'?json(401,{ok:false,code:'signin',error:'x'}):json(200,{ok:true,user:{id:'U'},token:{access_token:jwt(++n)}})}
  if(url.includes('/api/outside'))return json(401,{});if(url.includes('/api/')){if(refuse-->0)return json(401,{},{'x-mw-signin':'1'});return json(200,[])}if(refuse-->0)return json(401,{});return json(200,[])};
 sessionStorage.setItem('mw_user',JSON.stringify({id:'U'}));assert.equal(S.savedUser(),null,'a tab that cannot prove who it is signs in again');assert.equal(sessionStorage.getItem('mw_user'),null);
 await assert.rejects(S.authFetch(S.SB+'/rest/v1/jobs'),/not signed in/);assert.equal(calls.length,0,'nothing is asked before sign-in');
 S.openSession({user:{id:'U',session:'s1'},token:{access_token:jwt(++n)}});assert.equal(S.savedUser().id,'U');
 await S.authFetch(S.SB+'/rest/v1/jobs',{headers:{Prefer:'p'}});assert.deepEqual(calls.map(c=>c.auth),['Bearer '+jwt(1)],'a call carries the person\'s login');
 calls=[];refuse=1;let r=await S.authFetch(S.SB+'/rest/v1/jobs');assert.deepEqual([r.status,calls.length,calls[2].auth],[200,3,'Bearer '+jwt(2)],'a login the database no longer takes is renewed and the call asked again');
 calls=[];refuse=1;r=await S.authFetch('/api/brain',{method:'POST'});assert.deepEqual([r.status,calls.length],[200,3]);
 calls=[];r=await S.authFetch('/api/outside',{method:'POST'});assert.deepEqual([r.status,calls.length],[401,1],'another service\'s 401 is passed on, never sent twice');
 S.openSession({user:{id:'U',session:'s1'},token:{access_token:jwt(50,60)}});calls=[];await Promise.all([1,2,3,4].map(()=>S.authFetch(S.SB+'/rest/v1/jobs')));
 assert.equal(calls.filter(c=>c.url.endsWith('mw-auth')).length,1,'four calls at once renew the login once');assert.ok(!calls.some(c=>c.auth==='Bearer '+jwt(50,60)),'a login about to end is not used');
 let out=0;window.addEventListener(S.SIGNED_OUT,()=>out++);S.openSession({user:{id:'U',session:'dead'},token:{access_token:jwt(60,1)}});await assert.rejects(S.authFetch(S.SB+'/rest/v1/jobs'));assert.deepEqual([out,S.savedUser()],[1,null],'an ended session says so and clears the tab');
 S.openSession({user:{id:'U',session:'s2'},token:{access_token:jwt(1)}});calls=[];S.closeSession();await tick();assert.deepEqual([JSON.parse(calls[0].body).op,JSON.parse(calls[0].body).session,sessionStorage.length],['signout','s2',0],'signing out ends the session on the server too');
 globalThis.fetch=async()=>json(401,{ok:false,error:'Invalid username or password'});assert.deepEqual(await S.db.loginUser('a','b'),{error:'Invalid username or password'});
 globalThis.fetch=async()=>{throw new Error('x')};assert.match((await S.db.loginUser('a','b')).error,/offline/);
}
// 1b. When the sign-in service is down, a tab waits before asking again instead of asking nonstop (Dec 31 2026).
{let asks=0,down=true,now=1e12;const realNow=Date.now;Date.now=()=>now;
 globalThis.fetch=async(url,o)=>{if(url.endsWith('/mw-auth')){const b=JSON.parse(o.body);if(b.op==='signout')return json(200,{ok:true});asks++;return down?json(503,{ok:false,code:'down',error:'Sign-in could not finish just now. Try again.'}):json(200,{ok:true,token:{access_token:jwt(90)}})}return json(200,[])};
 S.openSession({user:{id:'U',session:'p1'},token:{access_token:jwt(80,60)}});
 await assert.rejects(S.authFetch(S.SB+'/rest/v1/jobs'),/could not finish/);assert.equal(asks,1);
 for(let i=0;i<20;i++)await assert.rejects(S.authFetch(S.SB+'/rest/v1/jobs'),/could not finish/);assert.equal(asks,1,'twenty calls right after a failure do not ask the down service again');
 now+=5001;await assert.rejects(S.freshLogin());assert.equal(asks,2,'after 5 seconds it asks once more');
 now+=5001;await assert.rejects(S.freshLogin());assert.equal(asks,2,'then it waits longer: 10 seconds');now+=5000;await assert.rejects(S.freshLogin());assert.equal(asks,3);
 now+=20001;await assert.rejects(S.freshLogin());now+=30001;await assert.rejects(S.freshLogin());now+=30001;await assert.rejects(S.freshLogin());assert.equal(asks,6,'never more than once in 30 seconds');
 now+=29000;await assert.rejects(S.freshLogin());assert.equal(asks,6);
 down=false;now+=1001;const r=await S.authFetch(S.SB+'/rest/v1/jobs');assert.equal(r.status,200,'once the service is back the next call works');assert.equal(asks,7);
 S.openSession({user:{id:'U',session:'p1'},token:{access_token:jwt(81,60)}});down=true;await assert.rejects(S.freshLogin());now+=5001;await assert.rejects(S.freshLogin());assert.equal(asks,9,'after a good renewal the wait starts again at 5 seconds');
 S.closeSession();S.openSession({user:{id:'U',session:'p2'},token:{access_token:jwt(82,60)}});await assert.rejects(S.freshLogin());assert.equal(asks,10,'a new sign-in does not inherit the wait');
 Date.now=realNow;S.closeSession();}
// 2. The doors.
{const res=()=>({code:0,body:null,h:{},setHeader(k,v){this.h[k]=v},status(c){this.code=c;return this},json(b){this.body=b;return this},end(){return this},write(){}});
 Object.assign(process.env,{RESEND_API_KEY:'x',ANTHROPIC_API_KEY:'x',STRIPE_SECRET_KEY:'x',PLAID_CLIENT_ID:'x',PLAID_SECRET:'x'});let outside=0,asked=[];
 const {ANON}=await load('api/_staff.js','staff.cjs');
 globalThis.fetch=async(url,o)=>{url=String(url);if(url.endsWith('/rpc/mw_me')){asked.push(o.headers.Authorization);return o.headers.Authorization==='Bearer good.staff.jwt'?json(200,{role:'office',id:'U'}):o.headers.Authorization==='Bearer dow.n.x'?json(503,{}):o.headers.Authorization==='Bearer ai.check.jwt'?json(200,{role:'ai',kind:'ai',id:null,name:null}):o.headers.Authorization.includes(ANON)?json(200,{role:'x'}):json(200,null)}outside++;return json(200,{content:[],id:'1'})};
 for(const f of ['send-email','brain','ai-scan','stripe-pay','plaid-link','plaid-transactions','catalog']){const h=(await load('api/'+f+'.js','door.cjs'));delete require.cache[require.resolve('./door.cjs')];
  for(const auth of [undefined,'Bearer '+ANON,'Bearer some.other.login','nonsense']){outside=0;const r=res();await h.default({method:'POST',headers:auth?{authorization:auth}:{},body:{to:'a@b.co',subject:'s',html:'h',messages:[{role:'user',content:'hi'}],image_data:'x',action:'fetch'}},r);assert.deepEqual([r.code,r.body.code,r.h['x-mw-signin'],outside],[401,'signin','1',0],f+' answers signed-in people only')}
  const r=res();await h.default({method:'POST',headers:{authorization:'Bearer dow.n.x'},body:{}},r);assert.equal(r.code,503,f+' says so when it cannot check');
  assert.ok(!('Access-Control-Allow-Origin' in r.h),f+' is not open to other sites');
  outside=0;const v=res();await h.default({method:'POST',headers:{authorization:'Bearer ai.check.jwt'},body:{to:'a@b.co',subject:'s',html:'h',messages:[{role:'user',content:'hi'}],image_data:'x',action:'fetch'}},v);assert.deepEqual([v.code,v.body.code,outside],[403,'view_only',0],f+' does nothing for an AI check');}
 const mail=(await load('api/send-email.js','door.cjs'));outside=0;const okr=res();await mail.default({method:'POST',headers:{authorization:'Bearer good.staff.jwt'},body:{to:'a@b.co',subject:'s',html:'h'}},okr);assert.deepEqual([okr.code,outside],[200,1],'staff can send');
 const rem=await load('api/task-reminders.js','rem.cjs');const today=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Chicago',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());let auths=[],mails=[];
 globalThis.fetch=async(url,o)=>{url=String(url);if(url.endsWith('/rpc/mw_me'))return json(200,o.headers.Authorization==='Bearer good.staff.jwt'?{role:'admin'}:null);if(url.endsWith('/mw-auth')){assert.deepEqual(JSON.parse(o.body),{op:'server',oidc:'signed.by.vercel'});return json(200,{ok:true,token:{access_token:'server.login.jwt'}})}
  auths.push(o.headers.Authorization);if(url.includes('/sops?cat'))return json(200,[{id:'T',content:JSON.stringify({text:'Call Fox School',due:today,assignees:['Dave'],status:'To Do'})}]);if(url.includes('/reps?'))return json(200,[{name:'Dave',email:'dave@mwf.test'}]);if(url.includes('send-email')){mails.push(o);return json(200,{})}return json(200,{})};
 let r=res();await rem.default({headers:{'x-vercel-oidc-token':'signed.by.vercel'},query:{}},r);assert.deepEqual([r.code,r.body.sent,mails.length,mails[0].headers.Authorization],[200,1,1,'Bearer server.login.jwt'],'the daily reminder goes out as the server');assert.ok(auths.every(a=>a==='Bearer server.login.jwt'));assert.ok(!JSON.stringify(r.body).includes('Fox'),'a stranger sees counts only');
 r=res();await rem.default({headers:{},query:{dry:'1'}},r);assert.equal(r.code,401,'a dry run lists tasks, so it is for staff');
 r=res();await rem.default({headers:{authorization:'Bearer good.staff.jwt','x-vercel-oidc-token':'signed.by.vercel'},query:{dry:'1'}},r);assert.equal(r.body.sent[0].task,'Call Fox School');
}
// 3. Live updates.
{const socks=[];globalThis.WebSocket=class{constructor(){this.readyState=1;this.sent=[];socks.push(this);setTimeout(()=>this.onopen&&this.onopen())}send(x){this.sent.push(JSON.parse(x))}close(){this.readyState=3;this.onclose&&this.onclose()}};
 let n=70;globalThis.fetch=async()=>json(200,{ok:true,token:{access_token:jwt(++n)}});const realSet=globalThis.setTimeout;
 S.openSession({user:{id:'U',session:'s3'},token:{access_token:jwt(70)}});S.db.connectRealtime();S.db.connectRealtime();await tick(20);assert.equal(socks.length,1,'one line');
 const joins=socks[0].sent.filter(m=>m.event==='phx_join');assert.equal(joins.length,7);assert.ok(joins.every(j=>j.payload.access_token===jwt(70)),'each table is joined as the person');
 await S.freshLogin(true);const handed=socks[0].sent.filter(m=>m.event==='access_token');assert.equal(handed.length,6);assert.equal(handed[0].payload.access_token,jwt(71),'a renewed login is handed to the open line');
 globalThis.setTimeout=(f,ms)=>realSet(f,ms===3000?1:ms);socks[0].close();await tick(20);assert.equal(socks.length,2,'a dropped line comes back');S.db.disconnectRealtime();await tick(30);assert.equal(socks.length,2,'after signing out it stays closed');globalThis.setTimeout=realSet;
}
// 4. The screens.
{const React=require('react'),{act}=React,{createRoot}=require('react-dom/client');const {PasskeySetup,PasskeyButton,PasskeyManager,SecondStep,ResetPasskey,usePasskeys}=S.pk;
 window.PublicKeyCredential=function(){};Object.defineProperty(window.navigator,'userAgent',{value:'Macintosh; Intel Mac OS X',configurable:true});const buf=s=>new TextEncoder().encode(s).buffer;let ops=[],have=[],two=false,resets=[],old=false,cancel=false,seal=null;
 Object.defineProperty(window.navigator,'credentials',{value:{create:async()=>{if(cancel)throw Object.assign(new Error(),{name:'NotAllowedError'});return{id:'cred',response:{clientDataJSON:buf('c'),attestationObject:buf('a'),getTransports:()=>['internal']}}},get:async()=>{if(cancel)throw Object.assign(new Error(),{name:'NotAllowedError'});return{id:'cred',response:{clientDataJSON:buf('c'),authenticatorData:buf('a'),signature:buf('s')}}}},configurable:true});
 globalThis.fetch=async(url,o)=>{if(url.endsWith('/rpc/mw_braid_status')){assert.match(o.headers.Authorization,/^Bearer h\./);return json(200,seal)}const b=JSON.parse(o.body);ops.push(b);const O={challenge:'AAAA',user:{id:'AAAA'},excludeCredentials:[]};
  if(b.op==='status')return json(200,{ok:true,passkeys:have,twoStep:two});if(b.op==='verify_begin')return json(200,{ok:true,options:O});if(b.op==='two_step'){if(!b.on&&!b.proof)return json(403,{ok:false,code:'passkey',error:'x'});two=b.on;return json(200,{ok:true,passkeys:have,twoStep:two})}if(b.op==='reset')return json(...resets.shift());if(b.op==='register_begin')return old&&b.password!=='pw'?json(403,{ok:false,code:b.password?'wrong':'confirm'}):json(200,{ok:true,options:O});
  if(b.op==='register_finish'){have=[{id:'cred',label:'Mac',method:'Touch ID',createdAt:'2026-12-23'}];two=true;return json(200,{ok:true,passkeys:have,twoStep:two})}if(b.op==='remove'){if(two?!b.proof:b.password!=='pw')return json(403,{ok:false,code:'wrong'});have=[];two=false;return json(200,{ok:true,passkeys:have,twoStep:two})}
  if(b.op==='login_begin')return json(200,{ok:true,options:O});if(b.op==='login_finish')return json(200,{ok:true,user:{id:'U',session:'s9'},token:{access_token:jwt(1)}});return json(400,{ok:false})};
 S.openSession({user:{id:'U',session:'s4'},token:{access_token:jwt(1)}});
 const user={id:'U'};const App=()=>{const [p,set]=usePasskeys(user);return React.createElement(React.Fragment,null,React.createElement(PasskeyManager,{passkeys:p,setPasskeys:set}),React.createElement(PasskeySetup,{user,passkeys:p,setPasskeys:set}))};
 let root=createRoot(document.getElementById('root'));const show=async el=>act(async()=>{root.render(el);await tick(5)});const btn=t=>[...document.querySelectorAll('button')].find(b=>b.textContent.includes(t)||b.getAttribute('aria-label')===t);const click=async t=>act(async()=>{assert.ok(btn(t),'button '+t);btn(t).click();await tick(15)});
 const type=async(id,v)=>act(async()=>{const i=document.getElementById(id);Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,'value').set.call(i,v);i.dispatchEvent(new window.Event('input',{bubbles:true}))});
 await show(React.createElement(App));assert.ok(document.querySelector('[role=dialog]'),'the card pops up');assert.ok(btn('Finish your setup'));await click('Not now');assert.ok(!document.querySelector('[role=dialog]'),'Not now closes the card');assert.ok(btn('Finish your setup'),'the row stays until it is done');
 assert.equal(btn('Finish your setup').getAttribute('aria-expanded'),'false');await click('Finish your setup');assert.ok(document.getElementById('mw-pk-setup'));await click('Finish your setup');assert.ok(!document.getElementById('mw-pk-setup'),'it folds away');await click('Finish your setup');
 cancel=true;await click('Set up Touch ID');assert.equal(document.querySelector('[role=alert]'),null,'closing the device prompt is not an error');cancel=false;
 old=true;await click('Set up Touch ID');assert.ok(document.getElementById('mw-pk-pw'),'after 15 minutes the password is asked once');await type('mw-pk-pw','no');await click('Set up Touch ID');assert.match(document.querySelector('[role=alert]').textContent,/did not match/);
 await type('mw-pk-pw','pw');await click('Set up Touch ID');assert.match(document.querySelector('[role=status]').textContent,/You are set/);assert.ok(!btn('Finish your setup'),'gone once it is set up');assert.equal(ops.find(o=>o.op==='register_finish').method,'Touch ID');
 await act(async()=>root.unmount());root=createRoot(document.getElementById('root'));sessionStorage.removeItem('mw_passkey_later:U');await show(React.createElement(App));assert.ok(!document.querySelector('[role=dialog]')&&!btn('Finish your setup'),'and it stays gone next time');
 await click('Your sign-in and passkeys');assert.match(document.querySelector('[role=dialog]').textContent,/Mac >> Touch ID/);
 const sw=()=>document.querySelector('[role=switch]');const flip=async()=>act(async()=>{sw().click();await tick(15)});assert.equal(sw().getAttribute('aria-checked'),'true','on by default');cancel=true;await flip();assert.equal(sw().getAttribute('aria-checked'),'true','closing the prompt leaves it on');assert.ok(!ops.some(o=>o.op==='two_step'));cancel=false;await flip();assert.equal(sw().getAttribute('aria-checked'),'false');assert.match(sw().textContent,/Anyone with your password/);await flip();assert.equal(sw().getAttribute('aria-checked'),'true');
 await click('Remove');assert.ok(!document.getElementById('mw-pk-rm'),'the password does not remove it');assert.match(document.querySelector('[role=dialog]').textContent,/your only one/);await click('Remove this passkey');await click('Close');assert.ok(btn('Finish your setup'),'a removed passkey brings the setup row back');
 const look=async(ok,ago,trouble=[])=>{seal=ok===null?null:{ok,at:new Date(Date.now()-ago*60000).toISOString(),strands:[1,1,1,1,ok?1:0].map(w=>({seals:9,whole:!!w})),records:10709,keys:8,people:8,trouble};await click('Your sign-in and passkeys');const t=document.querySelector('[role=dialog]').textContent;await click('Close');return t};
 assert.ok(!/Database seal/.test(await look(null)),'only an admin sees the seal');assert.match(await look(true,3),/All whole.*10,709 records on five strands, last checked 3 min ago\. 8 of 8 sign-ins remembered/);assert.match(await look(false,3,['users']),/Needs a look.*in users/);assert.match(await look(true,90),/Check is late/);
 let got=null,err=null;await show(React.createElement(PasskeyButton,{onUser:u=>{got=u},onError:e=>{err=e}}));await click('Sign in with Touch ID');assert.deepEqual([got.id,err,S.savedUser().session],['U','','s9'],'one touch signs in');assert.equal(ops.at(-1).username,undefined);
 globalThis.fetch=(f=>async(u,o)=>{const b=o.body&&JSON.parse(o.body);return b&&b.op==='password'?json(403,{ok:false,code:'second',error:'x',options:{challenge:'AAAA',allowCredentials:[{id:'AAAA'}]}}):f(u,o)})(globalThis.fetch);S.closeSession();const half=await S.db.loginUser('a','b');assert.ok(half.second&&!half.user&&!half.error);assert.equal(S.savedUser(),null,'the right password alone signs nobody in');
 got=null;cancel=true;let back=0;const step=k=>React.createElement(SecondStep,{key:k,options:half.second,auto:true,extra:{clerkId:'c1'},onUser:u=>{got=u},onCancel:()=>back++});await show(step(1));await act(async()=>tick(15));assert.equal(got,null);assert.ok(btn('Continue with Touch ID'));cancel=false;await click('Continue with Touch ID');assert.deepEqual([got.id,got.clerkId,S.savedUser().session],['U','c1','s9']);await click('Back');assert.equal(back,1);got=null;await show(step(2));await act(async()=>tick(15));assert.equal(got.id,'U','the prompt opens by itself');
 {const said=[],el=()=>React.createElement(ResetPasskey,{user:{id:'L',name:'Lisa'},notify:m=>said.push(m)});await show(el());resets=[[403,{ok:false,code:'passkey',error:'x'}],[200,{ok:true,removed:1}]];await click('Reset Face ID');await click('Reset for Lisa');assert.match(said[0],/Lisa can sign in with the password/);assert.ok(ops.at(-1).proof&&ops.at(-1).user==='L');
  resets=[[403,{ok:false,code:'confirm'}],[403,{ok:false,code:'wrong'}]];await click('Reset Face ID');await click('Reset for Lisa');assert.ok(document.querySelector('input[type=password]'));}
 await show(React.createElement(PasskeyButton,{onUser:u=>{got=u},onError:e=>{err=e}}));
 cancel=true;got=null;await click('Sign in with Touch ID');assert.deepEqual([got,err],[null,'']);delete window.PublicKeyCredential;await show(React.createElement(PasskeyButton,{onUser(){},onError(){}}));assert.equal(document.getElementById('root').textContent,'','a browser without passkeys sees the password form only');
 await act(async()=>root.unmount());}
// 5. What the source must keep.
{const app=fs.readFileSync('../../src/App.jsx','utf8'),sup=fs.readFileSync('../../src/supabase.js','utf8');assert.ok(!/seedSafe|deleteAll/.test(app+sup),'the app can never write its sample records, or empty a table');
 assert.ok(app.indexOf('if (!currentUser) return loginScreen;')<app.indexOf('if (!appReady) return loadingScreen;'));assert.ok(!/role:"office",name:cu/.test(app),'signing in with Google never adds a person');
 for(const f of fs.readdirSync('../../src').filter(f=>/^App\d?\.jsx$/.test(f)))assert.ok(!/(?<![A-Za-z])fetch\(['"]\/api\//.test(fs.readFileSync('../../src/'+f,'utf8')),f+' asks its own server as the signed-in person');}
console.log('PASS sign-in: session, doors, live updates and Face ID screens');process.exit(0);
