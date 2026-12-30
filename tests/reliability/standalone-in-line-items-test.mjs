import {JSDOM} from 'jsdom';import {createRequire} from 'node:module';import assert from 'node:assert/strict';import fs from 'node:fs';
// A standalone bill for an item already priced on the project's line items (Woodfield ES Chairs,
// JOB-2026-963, Dec 30 2026). Made-up records shaped like the real ones: 20 chairs at $171.20 plus
// $125 freight on the line items ($3,549.00), and standalone bill 774970 for the backordered chair.
// Before the fix the project showed $3,720.20 because the bill was added on top of the line items.
// "Already counted in this project's line items" keeps the bill for payment and adds no cost.
const dom=new JSDOM('<div id="root"></div>',{url:'http://localhost/'});
Object.assign(globalThis,{window:dom.window,document:dom.window.document,HTMLElement:dom.window.HTMLElement,localStorage:dom.window.localStorage,sessionStorage:dom.window.sessionStorage,IS_REACT_ACT_ENVIRONMENT:true,requestAnimationFrame:f=>setTimeout(()=>f(performance.now()+1000),0),cancelAnimationFrame:clearTimeout});
window.matchMedia=()=>({matches:false,addListener(){},removeListener(){},addEventListener(){},removeEventListener(){}});globalThis.matchMedia=window.matchMedia;
Object.defineProperty(globalThis,'navigator',{value:window.navigator,configurable:true});
globalThis.fetch=async()=>{throw new Error('unexpected network call')};
globalThis.__db=new Proxy({fetchPeriodLocks:async()=>[]},{get:(o,k)=>o[k]||(async()=>({ok:true}))});
console.error=()=>{};
import {build} from 'esbuild';
const mutantIdx=process.argv.includes('--mutant')?Number(process.argv[process.argv.indexOf('--mutant')+1]):-1;
const MUTANTS=[
  ['project cost skips a bill already in the line items','../../src/App.jsx',"if (s.cat === 'StandaloneBill' && d.inLineItems === true) continue;",''],
  ['the Brain server cost skips it too','../../api/_tools.js',"if (row.cat === 'StandaloneBill' && d.inLineItems === true) continue;",''],
  ['saving the bill keeps the switch','../../src/App.jsx',"if(adjustMode==='bill'&&!isNoProject&&adjustForm.inLineItems===true)data.inLineItems=true;",''],
  ['opening the bill shows the saved switch','../../src/App.jsx',"checkNum:d.checkNum||'',inLineItems:d.inLineItems===true});","checkNum:d.checkNum||'',inLineItems:false});"],
  ['the Brain can set the switch','../../src/App2.jsx',"if (typeof u.in_line_items === 'boolean' && sop.cat === 'StandaloneBill') { if (u.in_line_items) d.inLineItems = true; else delete d.inLineItems; }",''],
  ['a credit is never skipped','../../src/App.jsx',"if (s.cat === 'StandaloneBill' && d.inLineItems === true) continue;","if (d.inLineItems === true) continue;"],
];
const readSrc=(f)=>{const t=fs.readFileSync(f,'utf8');if(mutantIdx<0||MUTANTS[mutantIdx][1]!==f)return t;assert.ok(t.includes(MUTANTS[mutantIdx][2]),'mutation anchor missing: '+MUTANTS[mutantIdx][0]);return t.replace(MUTANTS[mutantIdx][2],MUTANTS[mutantIdx][3]);};
const slice=(text,start,end)=>{const a=text.indexOf(start);assert.ok(a>=0,'slice start '+start);const b=text.indexOf(end,a);assert.ok(b>a,'slice end '+end);return text.slice(a,b+end.length);};

const job={id:'JOB-2026-963',name:'Woodfield ES - Chairs',customer:'C1',salesRep:'S1',createdDate:'2026-10-13',terms:'Net 30',phase:'Complete',paymentStatus:'paid',docStatuses:{}};
const vendor={id:'V-ef3i8suki',name:'Doane Keyes Associates'};
const items=[{id:'L1',jobId:job.id,vendor:vendor.id,description:'Box Arm Accent Chair',qtyOrdered:20,qtyReceived:20,qtyInvoiced:0,unitPrice:214,unitCost:171.2},{id:'L2',jobId:job.id,vendor:vendor.id,description:'Freight',qtyOrdered:1,qtyReceived:1,qtyInvoiced:0,unitPrice:187.5,unitCost:125}];
const billBody=(extra)=>({vendorId:vendor.id,vendorName:vendor.name,jobId:job.id,jobName:job.name,amount:171.2,creditDate:'2026-10-26',refNumber:'774970',memo:'Backordered chair',paid:true,payDate:'2026-11-18',checkNum:'9519',...extra});
const bill=(extra)=>({id:'SB-1',cat:'StandaloneBill',title:'Bill Doane Keyes Associates Woodfield ES - Chairs $171.20',icon:'receipt',custom:true,content:JSON.stringify(billBody(extra))});
const credit=(extra)=>({id:'VC-1',cat:'VendorCredit',title:'Credit',content:JSON.stringify({vendorId:vendor.id,jobId:job.id,amount:50,...extra})});

// ---- getJobFinancials, the single source of project cost ----
const appSrc=readSrc('../../src/App.jsx');
const finSrc=slice(appSrc,'const getJobItems = jobId =>','return {totalCost,totalRevenue,margin,totalReceived,totalOrdered,totalInvoiced,itemCount:items.length,rawCost,creditSum,standaloneBillSum};\n  };');
const fin=(sops)=>new Function('lineItems','customSops',finSrc+';return getJobFinancials;')(items,sops)(job.id);
const cents=n=>Math.round(n*100)/100;
assert.equal(cents(fin([]).totalCost),3549,'line items alone are $3,549.00');
assert.equal(cents(fin([bill()]).totalCost),3720.2,'an ordinary standalone bill still adds to cost (the $3,720.20 Maureen saw)');
assert.equal(cents(fin([bill({inLineItems:true})]).totalCost),3549,'a bill already in the line items adds nothing: $3,549.00');
assert.equal(fin([bill({inLineItems:true})]).standaloneBillSum,0);
assert.equal(cents(fin([bill({inLineItems:'yes'})]).totalCost),3720.2,'only a real true counts');
assert.equal(cents(fin([bill({inLineItems:true}),credit({inLineItems:true})]).totalCost),3499,'a credit always reduces cost, whatever it carries');

// ---- the Brain and MCP server computes cost the same way ----
const toolsSrc=readSrc('../../api/_tools.js');
const adjSrc=slice(toolsSrc,'async function costAdjustments() {','\n  return map;\n}');
const adj=async(rows)=>new Function('sb',adjSrc+';return costAdjustments;')(()=>({from:()=>({select:()=>({in:async()=>({data:rows,error:null})})})}))();
assert.deepEqual(await adj([bill()]),{[job.id]:{bills:171.2,credits:0}});
assert.deepEqual(await adj([bill({inLineItems:true})]),{},'the server skips the bill too');
assert.deepEqual(await adj([bill({inLineItems:true}),credit({inLineItems:true})]),{[job.id]:{bills:0,credits:50}});

// ---- the Brain tool can set and clear the switch ----
const app2Src=readSrc('../../src/App2.jsx');
const brainSrc=slice(app2Src,"if (toolName === 'update_vendor_credit') {","return {success: true, message: 'Updated '+sop.id+': '+Object.keys(u).join(', ')};\n      }");
const brain=(sops,input)=>{const saved=[];const r=new Function('toolName','input','customSops','findJob','addSop',brainSrc+';return null;')('update_vendor_credit',input,sops,()=>job,s=>saved.push(s));return {r,saved};};
let b=brain([bill()],{sop_id:'SB-1',updates:{in_line_items:true}});
assert.equal(b.r.success,true);assert.equal(JSON.parse(b.saved[0].content).inLineItems,true,'the Brain sets the switch');assert.equal(JSON.parse(b.saved[0].content).checkNum,'9519','and keeps the rest of the bill');
b=brain([bill({inLineItems:true})],{sop_id:'SB-1',updates:{in_line_items:false}});
assert.equal('inLineItems' in JSON.parse(b.saved[0].content),false,'and clears it');
b=brain([credit()],{sop_id:'VC-1',updates:{in_line_items:true}});
assert.equal('inLineItems' in JSON.parse(b.saved[0].content),false,'a credit never takes the switch');
assert.match(app2Src,/in_line_items:\{type:"boolean"/,'the Brain tool lists the field');

// ---- the Vendor Bills tab: tick the box, save, reopen ----
const chartNames=[...new Set(['App.jsx','App2.jsx','App3.jsx'].flatMap(f=>[...fs.readFileSync('../../src/'+f,'utf8').matchAll(/import\s*\{([^}]+)\}\s*from\s*["']recharts["']/g)].flatMap(m=>m[1].split(',').map(n=>n.trim().split(/\s+as\s+/)[0]))))];
const stubs={clerk:'export const ClerkProvider=({children})=>children;export const useUser=()=>({isLoaded:true,isSignedIn:false,user:null});export const useClerk=()=>({signOut:()=>{}});export const useAuth=()=>({getToken:async()=>null});export const SignIn=()=>null;export const UserButton=()=>null;',recharts:chartNames.map(n=>'export const '+n+'=()=>null;').join('\n'),xlsx:'export const read=()=>({});export const utils={};export default {read,utils};',db:'export const db=globalThis.__db;'};
const bundle='sb-line-items-bundle-'+(mutantIdx<0?'clean':mutantIdx)+'.cjs';
await build({entryPoints:['../../src/App.jsx'],bundle:true,format:'cjs',platform:'node',jsx:'automatic',external:['react','react-dom','react-dom/client'],define:{'import.meta.env':'{}'},outfile:bundle,logLevel:'silent',plugins:[{name:'offline-only',setup(bd){bd.onLoad({filter:/(App\.jsx|App2\.jsx|App3\.jsx)$/},a=>({contents:readSrc('../../src/'+a.path.split('/').pop()),loader:'jsx',resolveDir:'../../src'}));bd.onResolve({filter:/^(?:@clerk\/clerk-react|recharts|xlsx)$/},a=>({path:a.path,namespace:'stub'}));bd.onResolve({filter:/supabase\.js$/},()=>({path:'db',namespace:'stub'}));bd.onLoad({filter:/.*/,namespace:'stub'},a=>({contents:stubs[a.path==='@clerk/clerk-react'?'clerk':a.path],loader:'js'}));}}]});
const require=createRequire(import.meta.url);const React=require('react');const {act}=React;const {createRoot}=require('react-dom/client');const {DocumentsPage}=require('./'+bundle);
fs.unlinkSync(bundle);
async function mount(start){
  const saved=[];
  const props={jobs:[job],lineItems:items,vendors:[vendor],customers:[{id:'C1',name:'Waterford'}],reps:[{id:'S1',name:'Rep'}],getJobItems:id=>items.filter(i=>i.jobId===id),getJobFinancials:()=>({totalRevenue:4467.5,totalCost:3549,margin:20,totalOrdered:21,totalReceived:21}),_commissionFor:()=>0,setJobs:()=>{},setPage:()=>{},updateJob:()=>{},updateLineItem:()=>{},notify:()=>{},triggerPrint:()=>{},deleteSop:()=>{},lineItemShipTos:{},setLineItemShipTo:()=>{},confirm:async()=>false};
  document.body.innerHTML='<div id="root"></div>';localStorage.clear();
  function Fixture(){
    const [rows,setRows]=React.useState([{id:'DOC_STATUSES_GLOBAL',cat:'DocStatuses',content:'{}'},start]);
    const addSop=(record)=>{saved.push(record);setRows(prev=>[record,...prev.filter(r=>r.id!==record.id)]);return {ok:true};};
    return React.createElement(DocumentsPage,{...props,customSops:rows,addSop});
  }
  const root=createRoot(document.getElementById('root'));await act(async()=>root.render(React.createElement(Fixture)));
  const tab=[...document.querySelectorAll('button')].find(x=>x.textContent.startsWith('Vendor Bills'));assert.ok(tab,'Vendor Bills tab');await act(async()=>tab.click());
  return {root,saved};
}
const openBill=async()=>{const row=[...document.querySelectorAll('tr')].find(r=>r.textContent.includes('774970'));assert.ok(row,'the standalone bill is listed');await act(async()=>[...row.querySelectorAll('td')].find(td=>td.textContent.includes('774970')).click());};
const box=()=>document.querySelector('.sb-in-line-items input[type=checkbox]');
const save=async()=>{const btn=[...document.querySelectorAll('button')].reverse().find(x=>/^(Save|Update)/.test(x.textContent.trim()));assert.ok(btn,'save button');await act(async()=>btn.click());};
let m=await mount(bill());
await openBill();
assert.ok(box(),'the edit window offers the switch for a bill on a project');assert.equal(box().checked,false);
assert.match(document.body.textContent,/Already counted in this project's line items/);
await act(async()=>box().click());
await save();
let last=JSON.parse(m.saved.at(-1).content);
assert.equal(last.inLineItems,true,'saving keeps the switch');
assert.equal(last.amount,171.2,'the bill amount is unchanged');assert.equal(last.paid,true);assert.equal(last.checkNum,'9519','the payment stays');assert.equal(last.refNumber,'774970');
await act(async()=>m.root.unmount());
m=await mount(bill({inLineItems:true}));
await openBill();
assert.equal(box().checked,true,'reopening shows it on');
await act(async()=>box().click());
await save();
assert.equal('inLineItems' in JSON.parse(m.saved.at(-1).content),false,'unticking takes it off');
await act(async()=>m.root.unmount());
console.log('PASS standalone bill already in line items: cost $3,549.00, server and Brain match, switch saves and reopens');
process.exit(0);
