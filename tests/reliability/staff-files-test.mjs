// Staff files: private addresses, the ten minute link, and what stays public.
import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import {createRequire} from 'node:module';import {pathToFileURL} from 'node:url';
const require=createRequire(import.meta.url);const mutants=[
 ["/^(catalogs|planner)\\//.test(path)","/^(catalogs|planner|invoices)\\//.test(path)"],
 ["(r.status === 400 || r.status === 404)","true"],
 ["if (f.old && ","if ("],
 ["method: 'POST', headers: { 'Content-Type'","method: 'GET', headers: { 'Content-Type'"],
 ["e.preventDefault();",""],
 [" || !signed.startsWith('/object/sign/')",""],
 ["path.split('/').map(encodeURIComponent).join('/')","path"]];
let src=fs.readFileSync('../../src/staffFiles.js','utf8');const at=process.argv.indexOf('--mutant');
if(at>0){const [a,b]=mutants[Number(process.argv[at+1])];assert.ok(src.includes(a),'mutant anchor');src=src.replace(a,b)}
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'sf-'));fs.writeFileSync(path.join(dir,'package.json'),'{"type":"module"}');fs.writeFileSync(path.join(dir,'staffFiles.js'),src);
fs.writeFileSync(path.join(dir,'session.js'),"export const SB='https://db.test';export const authFetch=(...a)=>globalThis.__auth(...a);");
const F=await import(pathToFileURL(path.join(dir,'staffFiles.js')));
const pub='https://db.test/storage/v1/object/public/vendor-invoices/',mine='https://db.test/storage/v1/object/authenticated/staff-files/';
let asked=[],answer=[200,{signedURL:'/object/sign/staff-files/x?token=t'}];globalThis.__auth=async(u,o)=>{asked.push([u,o.method,o.body]);return {ok:answer[0]<300,status:answer[0],json:async()=>answer[1]}};
for(const p of ['invoices/a.pdf','payments/p.pdf','receipts/T1/r.png','credits/c.pdf','standalone-bills/s.pdf','files/f.xlsx','BILL-1/x.pdf'])assert.equal(F.homeOf('vendor-invoices',p),'staff-files',p);
for(const p of ['catalogs/V/a.json','planner/2026-12-23/a.pdf'])assert.equal(F.homeOf('vendor-invoices',p),'vendor-invoices',p);
assert.equal(F.homeOf('planner-attachments','invoices/a'),'planner-attachments');
for(const u of [pub+'invoices/a.pdf',mine+'invoices/a.pdf'])assert.ok(F.isStaffFile(u),u);
for(const u of [pub+'catalogs/V/a.pdf#page=3',pub+'planner/d/a.pdf','https://evil.test/storage/v1/object/public/vendor-invoices/invoices/a.pdf','',null,undefined,'mailto:x'])assert.ok(!F.isStaffFile(u),String(u));
assert.equal(await F.openableUrl(pub+'catalogs/V/a.pdf#page=3'),pub+'catalogs/V/a.pdf#page=3');assert.equal(asked.length,0,'public files ask nobody');
assert.equal(await F.openableUrl(pub+'invoices/a.pdf'),'https://db.test/storage/v1/object/sign/staff-files/x?token=t');assert.deepEqual(asked.pop(),['https://db.test/storage/v1/object/sign/staff-files/invoices/a.pdf','POST','{"expiresIn":600}']);
await F.openableUrl(pub+'BILL-1/179_Inv #22.pdf');assert.equal(asked.pop()[0],'https://db.test/storage/v1/object/sign/staff-files/BILL-1/179_Inv%20','an old name cut at # still finds its file');
await F.openableUrl(F.savedUrl('BILL-1/179_Inv #22.pdf'));assert.equal(asked.pop()[0],F.uploadUrl('BILL-1/179_Inv #22.pdf').replace('/object/','/object/sign/'),'a new name keeps its #');
assert.match(await F.openableUrl(mine+'files/a.xlsx','My sheet.xlsx'),/&download=My%20sheet\.xlsx$/);
answer=[400,{}];assert.equal(await F.openableUrl(pub+'invoices/a.pdf'),pub+'invoices/a.pdf','not moved yet: opens where it was');await assert.rejects(F.openableUrl(mine+'invoices/a.pdf'));
answer=[500,{}];await assert.rejects(F.openableUrl(pub+'invoices/a.pdf'),/Try again/);answer=[200,{signedURL:'https://evil.test/x'}];await assert.rejects(F.openableUrl(pub+'invoices/a.pdf'));
// The click.
answer=[200,{signedURL:'/object/sign/staff-files/x?token=t'}];const {JSDOM}=require('jsdom');const dom=new JSDOM('<a id=a href="'+pub+'invoices/a.pdf" target=_blank><b id=in>x</b></a><a id=c href="'+pub+'catalogs/a.pdf">c</a><a id=d download="N.pdf" href="'+mine+'files/n.pdf">d</a>',{url:'https://app.test/'});
const tabs=[];globalThis.window={open:(u,t)=>{const w={document:{body:{}},gone:'',opener:1,location:{replace:x=>{w.gone=x}},close(){}};tabs.push(w);assert.equal(u,'');return w}};
const stop=F.openStaffLinks(dom.window.document);const click=id=>{const e=new dom.window.MouseEvent('click',{bubbles:true,cancelable:true});dom.window.document.getElementById(id).dispatchEvent(e);return e.defaultPrevented};
assert.ok(click('in'));assert.equal(tabs.length,1,'the tab opens inside the click');await new Promise(r=>setTimeout(r,5));assert.equal(tabs[0].gone,'https://db.test/storage/v1/object/sign/staff-files/x?token=t');assert.equal(tabs[0].opener,null);
dom.window.document.addEventListener('click',e=>{if(e.target.id==='c'){assert.ok(!e.defaultPrevented,'catalogues open as before');e.preventDefault()}});click('c');assert.equal(tabs.length,1);
click('d');await new Promise(r=>setTimeout(r,5));assert.match(tabs[1].gone,/&download=N\.pdf$/);stop();
// What the source must keep.
{const app=['App','App2','App3'].map(f=>fs.readFileSync('../../src/'+f+'.jsx','utf8')).join('\n');assert.ok(!/(?<![A-Za-z])fetch\((input\.file_url|f\.url)\)/.test(app),'staff files are read through fetchFile');assert.ok(!/<(img|iframe) src=\{previewFile\.url\}/.test(app));assert.match(app,/openStaffLinks\(\)/);
 assert.match(fs.readFileSync('../../src/supabase.js','utf8'),/if \(locked\) return savedUrl\(path\);/);}
fs.rmSync(dir,{recursive:true,force:true});console.log('PASS staff files: private home, ten minute links, catalogues stay public');process.exit(0);
