// One sign-in for every tab, a second try when the service is busy, and one history save per burst of line item changes. Offline.
import {build} from 'esbuild';import {JSDOM} from 'jsdom';import assert from 'node:assert/strict';import fs from 'node:fs';import {createRequire} from 'node:module';
const M=[
 ['every tab shares the sign-in','src/session.js','if (localStorage) return localStorage;',''],
 ['an open tab keeps its sign-in','src/session.js','box().setItem(k, old);',''],
 ['signing out reaches the other tabs','src/session.js','out ? SIGNED_OUT : OTHER_PERSON','OTHER_PERSON'],
 ['a tab never works as someone else','src/session.js','if (id === shown) return;','if (id) return;'],
 ['a busy service is asked again','src/session.js',"if (!(a.http >= 500) ||","if (true ||"],
 ['a passkey answer is sent once','src/session.js',"|| !REPEATABLE.includes(op)",""],
 ['a login another tab renewed is used','src/session.js',"if (!login || login.session !== session || login.until - EARLY_MS <= Date.now()) login","if (!login) login"],
 ['one history save per burst','src/App.jsx','trailTimers.current.set(jobId, setTimeout(() => _saveTrail(jobId), 400));','_saveTrail(jobId);'],
 ['a job reloaded in between keeps its history','src/App.jsx',"[...logs.filter(l=>!have.has(JSON.stringify(l))),...(j.auditTrail||[])]",'[...(j.auditTrail||[])]'],
 ['leaving the page saves it','src/App.jsx',"window.addEventListener('pagehide',now)",''],
 ['the crash screen signs out','src/App.jsx','forgetSession();','void 0;'],
 ['moving a job to Invoiced warns','src/App.jsx',"if(jobIsInvoiced(id,lineItems,parseInvoiceRecords(customSops)))return;",'return;'],
];
if(process.argv.includes('--count')){console.log(M.length);process.exit()}
const mi=process.argv.indexOf('--mutant'),mutant=mi>0?M[Number(process.argv[mi+1])]:null;
const read=f=>{let s=fs.readFileSync('../../'+f,'utf8');if(mutant&&mutant[1]===f){if(s.split(mutant[2]).length!==2)throw new Error('mutation anchor: '+mutant[0]);s=s.replace(mutant[2],()=>mutant[3])}return s};
const mi2=mi>0?process.argv[mi+1]:'',out='shared-session'+mi2+'.cjs';const require=createRequire(import.meta.url);await build({stdin:{contents:read('src/session.js'),loader:'js'},platform:'node',format:'cjs',outfile:out,logLevel:'error'});
const json=(status,body)=>({status,ok:status<300,headers:{get:()=>null},json:async()=>body});const jwt=(n,life=3600)=>'h.'+Buffer.from(JSON.stringify({iat:1000,exp:1000+life,n})).toString('base64')+'.s';
const wait=globalThis.setTimeout;globalThis.setTimeout=(f,ms)=>wait(f,ms===1200?1:ms);
// Two tabs of one browser: one localStorage, a sessionStorage each, and the storage event the browser sends the others.
const shared=new JSDOM('',{url:'https://midwestaios.com/'}).window.localStorage;
const tab=(old={})=>{const w=new JSDOM('',{url:'https://midwestaios.com/'}).window;Object.entries(old).forEach(([k,v])=>w.sessionStorage.setItem(k,JSON.stringify(v)));
 const use=()=>Object.assign(globalThis,{window:w,sessionStorage:w.sessionStorage,Event:w.Event});Object.defineProperty(globalThis,'localStorage',{value:shared,configurable:true,writable:true});use();
 delete require.cache[require.resolve('./'+out)];const S=require('./'+out),said=[];w.addEventListener(S.SIGNED_OUT,()=>said.push('out'));w.addEventListener(S.OTHER_PERSON,()=>said.push('other'));
 return {S,said,w,run:f=>{use();return f(S)},hear:()=>{use();const e=new w.Event('storage');Object.defineProperty(e,'key',{value:'mw_user'});w.dispatchEvent(e)}}};
globalThis.fetch=async()=>json(200,{ok:true});
{const a=tab({mw_user:{id:'M',session:'s1'},mw_login:{jwt:jwt(1),session:'s1',until:Date.now()+3600000}});assert.equal(a.run(S=>S.savedUser()).id,'M','a tab open since before keeps its sign-in');assert.equal(a.w.sessionStorage.length,0);
 const b=tab();assert.equal(b.run(S=>S.savedUser()).id,'M','a new tab is already signed in');assert.equal(await b.run(S=>S.freshLogin()),jwt(1));
 a.run(S=>S.openSession({user:{id:'M',session:'s1'},token:{access_token:jwt(2)}}));b.hear();assert.deepEqual(b.said,[],'the same person: nothing happens');
 a.run(S=>S.openSession({user:{id:'L',session:'s2'},token:{access_token:jwt(3)}}));b.hear();assert.deepEqual(b.said,['other'],'someone else signed in: the tab opens again');
 const c=tab();c.run(S=>S.savedUser());a.run(S=>S.closeSession());c.hear();assert.deepEqual(c.said,['out'],'signing out signs out every tab');assert.equal(shared.length,0);
 const d=tab();assert.equal(d.run(S=>S.savedUser()),null);shared.setItem('mw_user',JSON.stringify({id:'Z',session:'z'}));shared.setItem('mw_login','1');d.run(S=>S.forgetSession());assert.equal(shared.length,0);a.run(S=>S.openSession({user:{id:'M',session:'s3'},token:{access_token:jwt(4)}}));d.hear();assert.deepEqual(d.said,['other'],'a tab on the sign-in screen comes in too');}
{const a=tab();let n=0;globalThis.fetch=async()=>json(200,{ok:true,token:{access_token:jwt(++n+10)}});a.run(S=>S.openSession({user:{id:'M',session:'s4'},token:{access_token:jwt(5,60)}}));
 shared.setItem('mw_login',JSON.stringify({jwt:jwt(6),session:'s4',until:Date.now()+3600000}));assert.equal(await a.run(S=>S.freshLogin()),jwt(6));assert.equal(n,0,'the login another tab renewed is used, not a third one');}
{const {S}=tab();let n=0;const down=json(503,{ok:false,code:'down',error:'Sign-in could not finish just now. Try again.'});
 globalThis.fetch=async()=>++n===1?down:json(200,{ok:true,user:{id:'M'}});assert.equal((await S.authCall('password',{})).ok,true);assert.equal(n,2,'asked once more');
 n=0;globalThis.fetch=async()=>{n++;return down};assert.match((await S.authCall('password',{})).error,/could not finish/);assert.equal(n,2,'and no more than that');
 n=0;await S.authCall('session',{});assert.equal(n,1,'renewing a session keeps to its own waits');
 n=0;await S.authCall('login_finish',{});await S.authCall('register_finish',{});assert.equal(n,2,'a passkey answer is never repeated');
 n=0;globalThis.fetch=async()=>{n++;return json(401,{ok:false,code:'wrong'})};await S.authCall('password',{});assert.equal(n,1,'a wrong password is not tried twice');}
// The app's own updaters, cut out of the source.
{const app=read('src/App.jsx'),cut=(a,b)=>{const i=app.indexOf(a),j=app.indexOf(b,i);assert.ok(i>0&&j>i,a);return app.slice(i,j)};
 let jobs=[{id:'J',name:'School',phase:'In Progress',paymentStatus:'unpaid',auditTrail:[]}],items=Array.from({length:30},(_,i)=>({id:'L'+i,jobId:'J',qtyInvoiced:0})),saves=[],notes=[],lines=[],filed=[],refs=[],leave={};
 const f=new Function('useRef','useEffect','window','jobs','setJobs','setLineItems','db','notify',cut('  const trailTimers','  let _liSeq=0;')+'return updateLineItem')(v=>refs[refs.push({current:v})-1],g=>g(),{addEventListener:(n,g)=>{leave[n]=g},removeEventListener(){}},jobs,g=>{jobs=g(jobs);refs[2].current=jobs},g=>{items=g(items)},{saveLineItem(){},patchJob:async(id,p)=>{saves.push([id,p]);return {ok:true}}},(...x)=>notes.push(x));
 items.slice().forEach(i=>f(i.id,{qtyInvoiced:1}));await new Promise(r=>wait(r,650));
 assert.equal(saves.length,1,'thirty line items, one history save');assert.equal(saves[0][1].auditTrail.length,30,'with every change in it');assert.equal(jobs[0].auditTrail.length,30);
 saves.length=0;f('L0',{qtyInvoiced:2});await new Promise(r=>wait(r,20));jobs=[{...jobs[0],auditTrail:[{type:'edit',from:'server'}]}];refs[2].current=jobs;await new Promise(r=>wait(r,500));assert.deepEqual([saves.length,saves[0][1].auditTrail.length],[1,2],'a job reloaded in between keeps both');
 saves.length=0;f('L1',{qtyInvoiced:2});await new Promise(r=>wait(r,20));leave.pagehide&&leave.pagehide();assert.equal(saves.length,1,'leaving the page saves what waits');await new Promise(r=>wait(r,450));assert.equal(saves.length,1);
 assert.match(app,/onClick=\{\(\)=>\{[^}]*forgetSession\(\)/,'the crash screen clears the shared sign-in');
 await import('../../src/balanceSheet.js').then(async({jobIsInvoiced})=>{const warn=new Function('jobs','jobIsInvoiced','lineItems','parseInvoiceRecords','customSops','notify',cut('  const _warnNotInvoiced','  const updateJob = ')+'return _warnNotInvoiced')(jobs,jobIsInvoiced,lines,()=>filed,[],(...x)=>notes.push(x));
  warn('J',{phase:'Invoiced'});await new Promise(r=>wait(r,5));assert.match(notes[0][0],/School has no invoiced line items/);notes.length=0;
  lines.push({jobId:'J',qtyInvoiced:1});warn('J',{phase:'Invoiced'});lines.length=0;filed.push({jobId:'J'});warn('J',{phase:'Invoiced'});filed.length=0;warn('J',{phase:'Complete'});warn('J',{phase:'Invoiced',paymentStatus:'paid'});await new Promise(r=>wait(r,5));assert.deepEqual(notes,[],'only when receivables would miss it');});
 assert.equal(jobs.length,1);}
console.log('PASS one sign-in across tabs, a second try, one history save per burst and the Invoiced warning');process.exit(0);
