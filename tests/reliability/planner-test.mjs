import { createRequire } from 'node:module';
import assert from 'node:assert/strict';import fs from 'node:fs';import {build} from 'esbuild';import {createHmac} from 'node:crypto';
// The public Furniture Planner (/plan, api/plan.js). Made-up catalogue, prospects and model replies; no network.
const mutantIdx=process.argv.includes('--mutant')?Number(process.argv[process.argv.indexOf('--mutant')+1]):-1;
const MUTANTS=[
  ['a plan line must be in the catalogue','api/plan.js',"if (p) items.push(cleanPlanItem(it, p)); else unknown.push(","items.push(cleanPlanItem(it, p || {code:it.code,catalogId:''})); if(!p) unknown.push("],
  ['prices are scrubbed from specs','src/planCatalog.js',"const specs = pricey || PRICEY_HEADER.test(String(row.header || '')) ? '' : clip(scrubPrices(row.row), 220);","const specs = clip(row.row, 220);"],
  ['a repeated request makes no second card','api/plan.js',"if (already) return { prospectId: already.id, repeated: true, contact, repId:","if (false) return { prospectId: already.id, repeated: true, contact, repId:"],
  ['duplicates update the existing card','api/plan.js',"const dup = findDuplicateProspect(all, contact);","const dup = null;"],
  ['a booking webhook must be signed','api/plan.js',"if (!verifyCalendly(raw, req.headers['calendly-webhook-signature'], signingKey(env))) return res.status(401).json({ ok: false });",""],
  ['the booking assigns the rep whose calendar took it','api/plan.js',"if (repId) next.assignedRep = repId;",""],
  ['the daily limit stops the chat','api/plan.js',"if (spent >= dailyLimitCents(settings))","if (false)"],
  ['replies lose their dashes','api/plan.js',"let reply = plainDashes(","let reply = ("],
  ['product names, not fragments','src/planCatalog.js',"if (usable(row.name)) return String(row.name).trim();","return row.name;"],
  ['every Prospect card is read','api/plan.js',"if (!page || page.length < 1000) break;","break;"],
  ['file names are not product names','src/planCatalog.js'," && !/_pages?[-_]?\\d|\\w_\\w+_|\\.pdf$/i.test(x)",""],
  ['the assistant builds the quote itself','api/plan.js',"- Build the plan for the customer.","- Suggest products."],
  ['saving keeps every line on screen','api/plan.js',"- update_plan replaces the whole list: always send every line that should stay","- update_plan saves the list: send the lines"],
  ['the reply counts the lines it added','api/plan.js',"added: addedLines(current, nextPlan) };\n    }","added: 0 };\n    }"],
  ['no placeholder facts','api/plan.js'," Save only what the customer actually said; leave a fact out until they tell you"," Save"],
  ['a line keeps its area','src/planCatalog.js',"...(area ? { area } : {}), confirmed: true","confirmed: true"],
  ['plans hold 250 lines','api/plan.js',"export const PLAN_LINES = 250;","export const PLAN_LINES = 60;"],
  ['every change updates the quote','api/plan.js',"- ITERATION: whenever the customer asks for any change at all","- When the customer asks for a change"],
  ['big projects by area','api/plan.js',"- For a large project, plan by area","- For a large project, plan"],
  ['room to write a big plan','api/plan.js',"max_tokens: 8000, system: sys,","max_tokens: 2000, system: sys,"],
  ['names from the catalogue row','src/planCatalog.js',"  if (fromRow) return fromRow + size;",""],
  ['a change keeps notes and areas','api/plan.js',"keepNotes(v, current); ",""],
  ['quantities up to 100,000','src/planCatalog.js',"Math.min(100000, Math.round(Number(item && item.qty) || 1))","Math.min(10000, Math.round(Number(item && item.qty) || 1))"],
  ['a new card goes to the chosen or default rep','api/plan.js',"assignedRep: repId, addedAt","assignedRep: '', addedAt"],
  ['only reps Midwest offers can be chosen','api/plan.js',"reps[id].offer === true && ",""],
  ['an existing card keeps its rep','api/plan.js',"if (!next.assignedRep && repId) next.assignedRep = repId;","if (repId) next.assignedRep = repId;"],
  ['the booking link is the chosen rep\'s','api/plan.js',"const repId = str(forRep, 20) || str(b.defaultRep, 20);","const repId = str(b.defaultRep, 20);"],
  ['the public rep list carries names and areas only','api/plan.js',".map((id) => ({ id: str(id, 20), name: str(reps[id].name, 80), area: str(reps[id].area, 80), slug: repSlug(reps[id].name) }));",".map((id) => ({ id, ...reps[id], slug: repSlug(reps[id].name) }));"],
  ['the best time reaches the card','api/plan.js',"(bestTime ? '. Best time to reach them: ' + bestTime : '')","''"],
  ['the model gets only catalogue tools','api/plan.js',"{ name: 'get_product',","{ name: 'get_job', description: 'x', input_schema: { type: 'object', properties: {} } },\n  { name: 'get_product',"],
  ['Calendly connect uses the rep\'s one event','api/plan.js',"const url = active.length === 1 ? String(active[0].scheduling_url) : String(u.scheduling_url || '');","const url = String(u.scheduling_url || '');"],
  ['Calendly connect turns on bookings for that calendar','api/plan.js',"events: ['invitee.created'], organization: u.current_organization, user: u.uri, scope: 'user', signing_key: key","events: ['invitee.created'], organization: u.current_organization, user: u.uri, scope: 'user'"],
  ['a bad Calendly token is a plain answer','api/plan.js',"if (me.status === 401 || me.status === 403) throw","if (false) throw"],
  ['the signing key comes from the server','api/plan.js',"return base ? createHmac('sha256', String(base)).update('midwest-planner-calendly-booking').digest('hex') : '';","return base ? String(base) : '';"],
  ['a calendar Midwest did not connect changes nothing','api/plan.js',"  if (!repId) return { prospectId: hit.id, unknownHost: true };\n",""],
  ['a share link name comes from the rep\'s name','api/plan.js',"replace(/[^a-z0-9]+/g, '-')","replace(/[^a-z0-9]+/g, '')"],
  ['the public default rep must be offered','api/plan.js',"return plannerReps(settings).find((r) => r.id === id) ? id : '';","return id;"],
  ['a rep without a link is reached by email','api/plan.js',"repEmail: booking ? '' : repContactEmail(settings, saved.repId)","repEmail: ''"],
  ['a rep with a link shows no email','api/plan.js',"repEmail: booking ? '' : repContactEmail(settings, saved.repId)","repEmail: repContactEmail(settings, saved.repId)"],
  ['the contact email falls back to the calendar email','api/plan.js',"const all = [r.email, ...(Array.isArray(r.hostEmails) ? r.hostEmails : [])]","const all = [r.email]"],
  ['pre-K preference reaches public search','api/plan.js',"const preferred = preferredProduct(rule, row, query, context, category);","const preferred = false;"],
  ['excluded catalogues are removed before lookup and plan validation','src/planCatalog.js'," && vendorPolicyFor(policy, r.vendorId)?.excluded !== true",""],
  ['stale or excluded products cannot reach a quote request','api/plan.js',"if (plan.items.length !== submitted.length) {","if (false) {"],
  ['the public config fails closed when vendor rules are unavailable','api/plan.js',"Promise.all([db.settings(), db.catalogRows().catch(() => [])])","Promise.all([db.settings().catch(() => ({})), db.catalogRows().catch(() => [])])"],
  ['an excluded recommendation is removed from model prose','api/plan.js',"if (mentionsBlocked(reply)) reply =","if (false) reply ="],
];
const read=(f)=>{const t=fs.readFileSync('../../'+f,'utf8');if(mutantIdx<0||MUTANTS[mutantIdx][1]!==f)return t;assert.ok(t.includes(MUTANTS[mutantIdx][2]),'mutation anchor missing: '+MUTANTS[mutantIdx][0]);return t.replace(MUTANTS[mutantIdx][2],MUTANTS[mutantIdx][3]);};
const plugin={name:'mut',setup(b){b.onLoad({filter:/(planCatalog|prospectKeys)\.js$/},(a)=>({contents:read(a.path.slice(a.path.indexOf('src/'))),loader:'js'}));}};
const r=await build({stdin:{contents:read('api/plan.js'),resolveDir:'../../api',sourcefile:'plan.js',loader:'js'},bundle:true,write:false,format:'cjs',platform:'node',logOverride:{'empty-import-meta':'error'},plugins:[plugin]});
const module = { exports: {} };
new Function('require', 'module', 'exports', r.outputFiles[0].text)(createRequire(import.meta.url), module, module.exports);
const P = module.exports;

// ---- a made-up catalogue (one with prices in its rows) ----
const CAT={v:1,headers:['Model | Description | Size | List'],sections:[{id:1,title:'Student Desks',group:'Desks'},{id:2,title:'Chairs',group:'Seating'},{id:3,title:'Tables',group:'Tables'}],
  pages:[{n:4,sec:1,title:'Flex Desk Series',text:'Flex desk adjustable height student desk list $412.00'},{n:7,sec:1,title:'2026_Section1_pages-001-049_02',text:'desks'},{n:14,sec:3,title:'Tables',text:'mobile cafeteria table'},{n:9,sec:2,title:'Stack Chair',text:'Stack chair 18 inch seat'}],
  products:[{c:'FD-2030',p:4,b:'Flex Desk 20x30 adjustable',r:'FD-2030 | Adjustable student desk | 20x30 | $412.00',h:0},{c:'59TV',p:14,b:'',r:'Tables | 59TV \u2022 Mobile CafeteriaTable with Benches or Stools',h:-1},{c:'EL-1',p:7,b:'ideal for any classroom.',r:'EL-1 | desk',h:0},{c:'FD-99',p:4,b:'withstand heavy loads and daily wear. A',r:'FD-99 | heavy duty top',h:0},{c:'SC-18',p:9,b:'Stack Chair 18"',r:'SC-18 | Stack chair | 18" seat | 129.00',h:0}]};
const REC={vendorId:'V1',vendorName:'Acme Seating',title:'Acme 2026 Catalog',url:'https://x/acme.json',productCount:2,pageImgBase:'https://x/pages/',hasPrices:false};
let saved=[];const db={catalogRows:async()=>[{id:'VCAT-1',cat:'VendorCatalog',content:JSON.stringify(REC)}],prospects:async()=>saved.map(p=>({id:p.id,content:JSON.stringify(p.data)})),
  settings:async()=>({booking:{defaultRep:'S001',reps:{S001:{url:'https://calendly.com/dave/intro',hostEmails:['dave@mwf.test']},S004:{url:'',hostEmails:['jim@mwf.test']}}}}),
  spent:0,spendToday:async()=>db.spent,spendAdd:async(c)=>(db.spent+=c),
  saveProspect:async(id,data)=>{saved=saved.filter(p=>p.id!==id);saved.push({id,data});},uploadPdf:async()=>'https://x/plan.pdf'};
const fetcher=async(url)=>{if(url==='https://x/acme.json')return{ok:true,json:async()=>CAT};throw new Error('unexpected '+url);};
const cats=await P.loadPublicCatalogs(db,fetcher);

// 1. Catalogue facts, never prices.
const found=P.searchAll(cats,'adjustable desk');
assert.equal(found[0].code,'FD-2030','a search finds the real product');
{const calls=[];const big=P.makeDb(async(u)=>{calls.push(u);const off=Number(new URL(u).searchParams.get('offset'));const n=off===0?1000:off===1000?156:0;const rows=Array.from({length:n},(_,i)=>({id:'P'+(off+i),content:'{}'}));return{ok:true,text:async()=>JSON.stringify(rows)};});
 assert.equal((await big.prospects()).length,1156,'duplicate and repeat checks see every Prospect card, past the 1000-row page');}
assert.equal(P.findProduct(cats,'VCAT-1','FD-99').name,'Flex Desk Series','a customer sees a product name, never a sentence fragment from the catalogue');
assert.equal(P.findProduct(cats,'VCAT-1','59TV').name,'Mobile CafeteriaTable with Benches or Stools','a product with no name takes it from the catalogue row, not the section word');
assert.equal(P.findProduct(cats,'VCAT-1','EL-1').name,'Student Desks','a page titled with a file name never becomes a product name');
assert.ok(!/412|\$/.test(JSON.stringify(found)),'no price reaches a customer, in specs or anywhere in the product');
assert.ok(!/129/.test(JSON.stringify(P.searchAll(cats,'stack chair'))),'a price written without a dollar sign is removed too');
assert.equal(P.findProduct(cats,'VCAT-1','NOPE-1'),null,'an unknown code is not a product');
const v=P.validatePlan(cats,{project:{room:'Grade 3 classroom',headcount:'28',cost:'$9000'},items:[{catalog_id:'VCAT-1',code:'FD-2030',qty:28},{catalog_id:'VCAT-1',code:'MADE-UP-9',qty:3}],assumptions:['28 students']});
assert.deepEqual([v.items.length,v.items[0].qty,v.unknown],[1,28,['MADE-UP-9']],'a plan keeps catalogue lines only and reports the invented one');
{const big=P.validatePlan(cats,{items:Array.from({length:200},(_,k)=>({catalog_id:'VCAT-1',code:'FD-2030',qty:k===0?150000:2,area:k<100?'Grade 3 classrooms (12 rooms)':'Cafeteria'}))});
 assert.deepEqual([big.items.length,big.items[0].area,(big.items[150]||{}).area,big.items[0].qty],[200,'Grade 3 classrooms (12 rooms)','Cafeteria',100000],'a district-size plan keeps every line, its area and quantities up to 100,000');}
assert.equal(v.project.cost,undefined,'a plan carries only the project fields the planner knows');
assert.deepEqual(P.vendorList(cats).map(x=>x.vendor),['Acme Seating'],'the brands list names the loaded vendors');

// 2. The conversation: the model's tools are catalogue-only, and its plan is checked.
let seen=null,turn=0;
const model=async(url,init)=>{if(url==='https://x/acme.json')return fetcher(url);const b=JSON.parse(init.body);seen=b;turn++;
  const reply=turn===1?{stop_reason:'tool_use',content:[{type:'tool_use',id:'t1',name:'search_products',input:{query:'adjustable desk'}}]}
    :turn===2?{stop_reason:'tool_use',content:[{type:'tool_use',id:'t2',name:'update_plan',input:{project:{room:'Grade 3 classroom',headcount:'28'},items:[{catalog_id:'VCAT-1',code:'FD-2030',qty:28,note:'one per student'},{catalog_id:'VCAT-1',code:'ZZ-1',qty:1}],assumptions:['28 students']}}]}
    :{stop_reason:'end_turn',content:[{type:'text',text:'Here is a start \u2014 28 Flex Desks.'}]};
  reply.usage={input_tokens:2000,output_tokens:300};return{ok:true,json:async()=>reply};};
const out=await P.runChat({env:{ANTHROPIC_API_KEY:'k'},db,fetcher:model,messages:[{role:'user',text:'A 3rd grade classroom for 28'}],plan:{}});
assert.deepEqual(seen.tools.map(t=>t.name).sort(),['get_product','list_vendors','search_products','update_plan'],'the public model has four tools, all over the catalogues');
assert.equal(out.reply,'Here is a start, 28 Flex Desks.','the customer never sees an em dash from the model');
assert.equal(seen.max_tokens,8000,'the planner has room to write a large plan in one turn');
assert.ok(/ITERATION: whenever the customer asks for any change at all/.test(seen.system)&&/Never say you changed the plan without calling update_plan/.test(seen.system),'every change the customer asks for updates the quote in the same turn');
assert.ok(/Any size, from one chair to a whole district/.test(seen.system)&&/For a large project, plan by area/.test(seen.system),'big projects are planned area by area');
{const m2=async(url,init)=>{if(url==='https://x/acme.json')return fetcher(url);const b=JSON.parse(init.body);return{ok:true,json:async()=>(b.messages.length===1?{stop_reason:'tool_use',usage:{},content:[{type:'tool_use',id:'k1',name:'update_plan',input:{items:[{catalog_id:'VCAT-1',code:'FD-2030',qty:30}]}}]}:{stop_reason:'end_turn',usage:{},content:[{type:'text',text:'I changed it to 30.'}]})};};
 const o2=await P.runChat({env:{ANTHROPIC_API_KEY:'k'},db,fetcher:m2,messages:[{role:'user',text:'make it 30 desks'}],plan:{items:[{catalog_id:'VCAT-1',code:'FD-2030',qty:28,note:'by the windows',area:'Room 12'}]}});
 assert.deepEqual([o2.plan.items[0].qty,o2.plan.items[0].note,o2.plan.items[0].area],[30,'by the windows','Room 12'],'a change keeps the customer\'s note and area on the line');}
assert.ok(P.SYSTEM.includes('leave a fact out until they tell you'),'the planner never fills a project detail with a placeholder');
assert.equal(P.plainDashes('Plan saved \u2014 28 desks, 22\u201330 in'),'Plan saved, 28 desks, 22-30 in','replies never carry em or en dashes');
assert.ok(db.spent>0,'every model call adds to today\'s spend');
assert.ok(/Never give, estimate or discuss prices/.test(seen.system)&&/ABOUT MIDWEST/.test(seen.system),'the prompt forbids prices and carries the public facts about Midwest');
assert.deepEqual([out.plan.items.length,out.plan.items[0].code,out.unknown],[1,'FD-2030',['ZZ-1']],'the conversation returns a checked plan');
assert.equal(out.added,1,'the assistant reports how many lines it put in the plan, so the customer sees "Added 1 item"');
assert.ok(/Build the plan for the customer\./.test(seen.system)&&/Never tell the customer to add products themselves/.test(seen.system),'the assistant builds the quote itself and never asks the customer to add products');
assert.ok(/update_plan replaces the whole list: always send every line that should stay/.test(seen.system),'the assistant keeps every line already on the customer\'s screen when it saves');
assert.equal(out.products[0].code,'FD-2030','the products it looked at come back as cards');

// 3. "Request a priced quote": a real card, duplicates merged, repeats safe.
saved=[{id:'PR-OLD',data:{name:'Pat Lee',company:'Lincoln Elementary',email:'pat@lincoln.test',status:'Contacted',assignedRep:'S004',notes:'met at expo'}}];
const plan={project:{room:'Library'},items:[{vendor:'Acme Seating',code:'FD-2030',name:'Flex Desk',qty:10,catalog:'Acme 2026 Catalog',page:4}],assumptions:[]};
const pdf=Buffer.from('%PDF-1.7 test').toString('base64');
const a=await P.saveRequest({db,fetcher,body:{requestId:'aaaaaaaa-1111-2222-3333-444444444444',contact:{name:'Sam Ortiz',email:'Sam@Oak.test',company:'Oak Middle School'},plan,campaign:{utm_campaign:'fall',evil:'x'},pdf}});
assert.ok(a.created,'a new customer becomes a new prospect card');
const card=saved.find(p=>p.id===a.prospectId).data;
assert.deepEqual([card.status,card.source,card.email,card.campaign.utm_campaign,card.campaign.evil,card.planRequests[0].pdfUrl,card.planRequests[0].items[0].qty],['New','Furniture Planner','sam@oak.test','fall',undefined,'https://x/plan.pdf',10],'the card carries the contact, plan, quantities, PDF and campaign');
assert.match(card.notes,/10 x Acme Seating FD-2030/,'staff read the request on the card without asking the customer again');
const again=await P.saveRequest({db,fetcher,body:{requestId:'aaaaaaaa-1111-2222-3333-444444444444',contact:{name:'Sam Ortiz',email:'sam@oak.test',company:'Oak Middle School'},plan,pdf}});
assert.deepEqual([again.repeated,saved.length],[true,2],'sending the same request again makes no second card');
const dup=await P.saveRequest({db,fetcher,body:{requestId:'bbbbbbbb-1111-2222-3333-444444444444',contact:{name:'Pat Lee',email:'PAT@lincoln.test',company:'Lincoln Elementary School'},plan}});
const old=saved.find(p=>p.id==='PR-OLD').data;
assert.deepEqual([dup.updated,saved.length,old.assignedRep,old.status,old.notes.startsWith('met at expo'),old.planRequests.length],[true,2,'S004','Contacted',true,1],'a known prospect (same email) is updated in place, keeping its rep, status and notes');
await assert.rejects(P.saveRequest({db,fetcher,body:{requestId:'cccccccc-1111-2222-3333-444444444444',contact:{name:'X',email:'nope',company:'Y'},plan}}),/valid email/,'a request needs a real email');

// 4. Booking: offered when set, never required; only a signed, confirmed booking assigns the rep.
const bk=P.bookingFor(await db.settings(),a.prospectId,{name:'Sam Ortiz',email:'sam@oak.test'});
assert.ok(bk.url.startsWith('https://calendly.com/dave/intro?')&&bk.url.includes('utm_content='+a.prospectId),'the default rep\'s link carries the prospect so the booking can be matched');
assert.equal(P.bookingFor({booking:{defaultRep:'S004',reps:{S004:{url:''}}}},'x',{}),null,'no link: no booking offered, the request still saved');
const ev={event:'invitee.created',payload:{email:'sam@oak.test',uri:'https://api.calendly.com/inv/1',tracking:{utm_content:a.prospectId},scheduled_event:{start_time:'2026-12-01T15:00:00Z',event_memberships:[{user_email:'jim@mwf.test'}]}}};
const raw=JSON.stringify(ev),t=Math.floor(Date.now()/1000),sig='t='+t+',v1='+createHmac('sha256','whsec').update(t+'.'+raw).digest('hex');
const H=P.planHandler({PLAN_BOOKING_SIGNING_KEY:'whsec'},{db,fetch:fetcher});
const call=async(op,body,headers={},method='POST')=>{const res={code:0,body:null,headers:{},setHeader(k,v){this.headers[k]=v},status(c){this.code=c;return this},json(b){this.body=b;return this}};const {Readable}=await import('node:stream');const req=Readable.from([typeof body==='string'?body:JSON.stringify(body)]);Object.assign(req,{method,query:{op},headers,body:typeof body==='string'?undefined:body});await H(req,res);return res;};
let res=await call('booking',raw,{'calendly-webhook-signature':'t='+t+',v1=bad'});
assert.equal(res.code,401,'an unsigned or forged booking is refused');
res=await call('booking',raw,{'calendly-webhook-signature':sig});
const booked=saved.find(p=>p.id===a.prospectId).data;
assert.deepEqual([res.code,booked.status,booked.assignedRep],[200,'Meeting Set','S004'],'a confirmed booking marks the card and assigns the rep whose calendar took it');
res=await call('booking',raw,{'calendly-webhook-signature':sig});
assert.equal(saved.find(p=>p.id===a.prospectId).data.bookings.length,1,'the same booking twice is recorded once');
db.spent=0;db.settings=async()=>({dailyLimit:0.5});
res=await call('chat',{messages:[{role:'user',text:'hi'}]},{'x-forwarded-for':'1.1.1.1'});
assert.equal(res.code,503,'under the limit the chat runs (here the made-up model is unreachable)');
db.spent=50;res=await call('chat',{messages:[{role:'user',text:'hi'}]},{'x-forwarded-for':'1.1.1.2'});
assert.deepEqual([res.code,res.body.code],[429,'daily_limit'],'at the admin\'s daily limit the chat stops');
db.settings=async()=>({dailyLimit:0});db.spent=0;res=await call('chat',{messages:[{role:'user',text:'hi'}]},{'x-forwarded-for':'1.1.1.3'});
assert.equal(res.code,429,'a limit of 0 turns the chat off');
assert.equal(P.costCents({input_tokens:1000000,output_tokens:100000}),450,'cost is counted from the tokens each answer used');
db.settings=async()=>({booking:{defaultRep:'S001',reps:{S001:{url:'https://calendly.com/dave/intro',hostEmails:['dave@mwf.test']}}}});
res=await call('config',{},{},'GET');
assert.deepEqual([res.body.booking,res.body.vendors,res.body.theme,res.body.reps,Object.keys(res.body).sort()],[true,['Acme Seating'],'light',[],['booking','defaultRep','ok','reps','theme','vendors']],'the public config tells only whether booking is on, the brand names and the reps offered (none here)');

// 5. The duplicate rules are the Prospects page's own.
const app2=fs.readFileSync('../../src/App2.jsx','utf8');
const s=app2.indexOf('const _normProspectText='),e=app2.indexOf('// Build a Set of all existing prospect keys');
const pageKeys=new Function(app2.slice(s,e)+';return _prospectKeys;')();
const {prospectKeys}=await import('../../src/prospectKeys.js');
for(const p of [{name:"Bobby's School",company:'The ABC Schools, Inc.'},{email:' A@B.com '},{phone:'(312) 555-0100 x1',name:'A'},{name:'John Smith'},{linkedin:'https://www.linkedin.com/in/x/'}])assert.deepEqual(prospectKeys(p),pageKeys(p),'the server\'s duplicate keys equal the Prospects page\'s');
{await P.saveRequest({db,fetcher,body:{requestId:'dddddddd-1111-2222-3333-444444444444',contact:{name:'Big District',email:'big@district.test',company:'Big District'},plan:{project:{},items:Array.from({length:200},()=>({catalogId:'VCAT-1',code:'FD-2030',qty:5,area:'Classrooms'})),assumptions:[]}}});
 const bc=saved.find(p=>p.data.email==='big@district.test').data;assert.deepEqual([bc.planRequests[0].items.length,bc.planRequests[0].items[0].area],[200,'Classrooms'],'a large request reaches the card with every line and its area');}

// 6. Reps (Maureen, Nov 24): Dave is the default, customers may ask for an offered rep such as Jim Lindner, no booking link needed.
{const ST={booking:{defaultRep:'S001',reps:{S001:{name:'Dave Welter',offer:true,area:'Illinois & Wisconsin',url:'',hostEmails:['dave@mwf.test']},S005:{name:'Jim Lindner',offer:true,area:'Milwaukee area',url:'https://calendly.com/jim/call',hostEmails:['jim@mwf.test']},S003:{name:'Lisa Office',offer:false,area:'',url:'',hostEmails:['lisa@mwf.test']}}}};
 assert.deepEqual(P.plannerReps(ST),[{id:'S001',name:'Dave Welter',area:'Illinois & Wisconsin',slug:'dave-welter'},{id:'S005',name:'Jim Lindner',area:'Milwaukee area',slug:'jim-lindner'}],'customers see the offered reps by name and area only, never an email or calendar');
 assert.deepEqual([P.chooseRep(ST,'S005'),P.chooseRep(ST,'S003'),P.chooseRep(ST,''),P.chooseRep({},'S005')],[{repId:'S005',chosen:true},{repId:'S001',chosen:false},{repId:'S001',chosen:false},{repId:'',chosen:false}],'a customer can pick only an offered rep; anything else goes to the default rep');
 saved=[{id:'PR-KEEP',data:{name:'Kim Ray',email:'kim@west.test',company:'West High',assignedRep:'S004',status:'Contacted'}},{id:'PR-OPEN',data:{name:'Lee Park',email:'lee@east.test',company:'East High',assignedRep:'',status:'New'}}];
 const H2=P.planHandler({},{db:{...db,settings:async()=>ST},fetch:fetcher});
 const req=async(id,contact,extra={})=>{const r2={code:0,body:null,setHeader(){},status(c){this.code=c;return this},json(b){this.body=b;return this}};await H2({method:'POST',query:{op:'request'},headers:{'x-forwarded-for':'9.9.9.'+id.slice(0,2)},body:{requestId:id,contact,plan,...extra}},r2);return r2;};
 let r1=await req('11111111-aaaa-bbbb-cccc-000000000001',{name:'Ann Bell',email:'ann@north.test',company:'North Elementary'});
 const c1=saved.find(p=>p.data.email==='ann@north.test').data;
 assert.deepEqual([r1.code,c1.assignedRep,r1.body.rep,r1.body.booking],[200,'S001','Dave Welter',''],'no preference: the card goes to Dave, the default rep, and with no booking link none is offered');
 r1=await req('22222222-aaaa-bbbb-cccc-000000000002',{name:'Bo Diaz',email:'bo@mke.test',company:'Milwaukee Prep'},{preferredRep:'S005',bestTime:'Weekday mornings'});
 const c2=saved.find(p=>p.data.email==='bo@mke.test').data;
 assert.deepEqual([c2.assignedRep,r1.body.rep,c2.planRequests[0].preferredRep,c2.planRequests[0].bestTime],['S005','Jim Lindner','S005','Weekday mornings'],'a customer who asks for Jim Lindner reaches Jim: his card, his name on the confirmation');
 assert.ok(/Asked to talk with Jim Lindner/.test(c2.notes)&&/Best time to reach them: Weekday mornings/.test(c2.notes),'the rep reads who was asked for and the best time on the card');
 assert.ok(r1.body.booking.startsWith('https://calendly.com/jim/call?')&&r1.body.booking.includes('utm_content='),'the booking link offered is Jim\'s own, tagged with the card');
 r1=await req('33333333-aaaa-bbbb-cccc-000000000003',{name:'Kim Ray',email:'kim@west.test',company:'West High'},{preferredRep:'S005'});
 assert.equal(saved.find(p=>p.id==='PR-KEEP').data.assignedRep,'S004','a card that already has a rep keeps it');
 r1=await req('44444444-aaaa-bbbb-cccc-000000000004',{name:'Lee Park',email:'lee@east.test',company:'East High'},{preferredRep:'S005'});
 assert.deepEqual([saved.find(p=>p.id==='PR-OPEN').data.assignedRep,r1.body.rep],['S005','Jim Lindner'],'an unassigned card goes to the rep the customer chose');
 assert.equal(P.bookingFor({booking:{defaultRep:'S005',reps:{S005:{url:'https://calendly.com/jim/call'},S001:{url:''}}}},'x',{},'S001'),null,'a chosen rep without a link offers no link, never someone else\'s calendar');
 res=await call('config',{},{},'GET');}
{const dbx={...db,settings:async()=>({booking:{defaultRep:'S001',reps:{S001:{name:'Dave Welter',offer:true,area:'IL',url:'',hostEmails:['dave@mwf.test']}}}})};const Hx=P.planHandler({},{db:dbx,fetch:fetcher});
 const rr={code:0,body:null,setHeader(){},status(c){this.code=c;return this},json(b){this.body=b;return this}};await Hx({method:'GET',query:{op:'config'},headers:{}},rr);
 assert.deepEqual([rr.body.booking,rr.body.reps,rr.body.defaultRep],[false,[{id:'S001',name:'Dave Welter',area:'IL',slug:'dave-welter'}],'S001'],'the config lists Dave for the request form, and no booking is offered without a link');
 assert.ok(!/@/.test(JSON.stringify(rr.body)),'no staff email reaches the public page');}
// 7. Connect Calendly (J, Nov 25): one token per rep fills the link and calendar email and turns on confirmed bookings.
{const calls=[];const cal=(over={})=>async(url,init={})=>{calls.push({url,init});const H0=init.headers||{};if(H0.Authorization!=='Bearer '+'t'.repeat(40))return{status:401,json:async()=>({})};
  if(url.endsWith('/users/me'))return{status:200,json:async()=>({resource:{uri:'https://api.calendly.com/users/U1',name:'Jim Lindner',email:'JLindner@MWF.test',scheduling_url:'https://calendly.com/jlindner',current_organization:'https://api.calendly.com/organizations/O1'}})};
  if(url.includes('/event_types'))return{status:200,json:async()=>({collection:over.events||[{active:true,scheduling_url:'https://calendly.com/jlindner/furniture-planner-call'}]})};
  if(url.endsWith('/webhook_subscriptions'))return{status:over.hook||201,json:async()=>({})};throw new Error('unexpected '+url);};
 const env={ANTHROPIC_API_KEY:'server-secret'};
 const key=P.signingKey(env);
 assert.ok(/^[0-9a-f]{64}$/.test(key)&&key!=='server-secret'&&P.signingKey({PLAN_BOOKING_SIGNING_KEY:'whsec',ANTHROPIC_API_KEY:'x'})==='whsec','the booking key is derived on the server, never the raw secret, and a set key wins');
 const out=await P.connectCalendly({env,token:'t'.repeat(40),fetcher:cal()});
 assert.deepEqual([out.name,out.email,out.url,out.hooked],['Jim Lindner','jlindner@mwf.test','https://calendly.com/jlindner/furniture-planner-call',true],'connecting reads the rep\'s name, calendar email and their one booking page');
 const hook=JSON.parse(calls.find(c=>c.url.endsWith('/webhook_subscriptions')).init.body);
 assert.deepEqual([hook.url,hook.events,hook.scope,hook.user,hook.signing_key],['https://midwestaios.com/api/plan?op=booking',['invitee.created'],'user','https://api.calendly.com/users/U1',key],'bookings on that calendar are sent to the planner, signed with the server\'s key');
 assert.ok(!JSON.stringify(out).includes('t'.repeat(40))&&!JSON.stringify(out).includes(key),'the token and the key never come back to the browser');
 const two=await P.connectCalendly({env,token:'t'.repeat(40),fetcher:cal({events:[{active:true,scheduling_url:'https://calendly.com/a'},{active:true,scheduling_url:'https://calendly.com/b'}],hook:409})});
 assert.deepEqual([two.url,two.hooked],['https://calendly.com/jlindner',true],'several events: the rep\'s own page; connected before: still on');
 await assert.rejects(P.connectCalendly({env,token:'u'.repeat(40),fetcher:cal()}),(e)=>e.status===400&&/did not accept/.test(e.message),'a wrong token gets a plain answer');
 await assert.rejects(P.connectCalendly({env,token:'short',fetcher:cal()}),(e)=>e.status===400,'nothing that is not a token is sent to Calendly');
 const shut={code:0,body:null,headers:{},setHeader(k,v){this.headers[k]=v},status(c){this.code=c;return this},json(b){this.body=b;return this}};await P.planHandler(env,{db,fetch:cal()})({method:'POST',query:{op:'calendly-connect'},headers:{'x-forwarded-for':'7.7.7.8'},body:{token:'u'.repeat(40)}},shut);assert.deepEqual([shut.code,shut.body.code],[401,'signin'],'connecting a calendar is for signed-in staff');
 const Hc=P.planHandler(env,{db,fetch:cal(),staff:async()=>({role:'admin'})});const rc={code:0,body:null,setHeader(){},status(c){this.code=c;return this},json(b){this.body=b;return this}};
 await Hc({method:'POST',query:{op:'calendly-connect'},headers:{'x-forwarded-for':'7.7.7.7'},body:{token:'u'.repeat(40)}},rc);
 assert.deepEqual([rc.code,/did not accept/.test(rc.body.error)],[400,true],'the settings page shows Calendly\'s refusal in plain words');
 // A booking on a calendar no rep connected leaves the card alone.
 saved=[{id:'PR-CAL',data:{name:'Ty Fox',email:'ty@fox.test',company:'Fox School',assignedRep:'',status:'New'}}];
 const evx={event:'invitee.created',payload:{email:'ty@fox.test',uri:'https://api.calendly.com/inv/9',tracking:{utm_content:'PR-CAL'},scheduled_event:{start_time:'2026-12-02T15:00:00Z',event_memberships:[{user_email:'stranger@else.test'}]}}};
 const ux=await P.applyBooking({db:{...db,settings:async()=>({booking:{reps:{S005:{hostEmails:['jlindner@mwf.test']}}}})},event:evx});
 assert.deepEqual([ux.unknownHost,saved[0].data.status,saved[0].data.assignedRep],[true,'New',''],'a calendar Midwest did not connect cannot move or assign a card');}
// 8. Share links, the default rep and the email path (J, Nov 25).
{const ST={booking:{defaultRep:'S001',reps:{S001:{name:'Dave Welter',offer:true,area:'IL',url:'',email:'',hostEmails:['dave@mwf.test']},S005:{name:'Jim Lindner',offer:true,area:'MKE',url:'',email:'JLindner@MWF.test',hostEmails:[]},PXA1:{name:'Ana Ruiz',added:true,offer:true,area:'Chicago',url:'https://calendly.com/ana/call',email:'ana@mwf.test',hostEmails:['ana@mwf.test']},S003:{name:'Lisa Office',offer:false,email:'lisa@mwf.test'}}}};
 assert.deepEqual([P.repSlug('Jim Lindner'),P.repSlug("  Dave O'Welter "),P.repSlug('José Núñez')],['jim-lindner','dave-o-welter','jose-nunez'],'share-link names are plain and stable');
 assert.deepEqual([P.defaultRepPublic(ST),P.defaultRepPublic({booking:{defaultRep:'S003',reps:ST.booking.reps}})],['S001',''],'the public default is the default rep only when Midwest offers that rep by name');
 assert.deepEqual([P.repContactEmail(ST,'S005'),P.repContactEmail(ST,'S001'),P.repContactEmail(ST,'NOPE')],['jlindner@mwf.test','dave@mwf.test',''],'a rep without a link is reached at their email, otherwise their calendar email');
 saved=[];const H3=P.planHandler({},{db:{...db,settings:async()=>ST},fetch:fetcher});
 const rq=async(id,extra)=>{const r2={code:0,body:null,setHeader(){},status(c){this.code=c;return this},json(b){this.body=b;return this}};await H3({method:'POST',query:{op:'request'},headers:{'x-forwarded-for':'8.8.'+id.slice(0,3)},body:{requestId:id,contact:{name:'Cy Moe',email:'cy'+id.slice(0,2)+'@moe.test',company:'Moe Academy '+id.slice(0,2)},plan,...extra}},r2);return r2;};
 let q=await rq('55555555-aaaa-bbbb-cccc-000000000005',{preferredRep:'S005'});
 assert.deepEqual([q.body.rep,q.body.booking,q.body.repEmail],['Jim Lindner','','jlindner@mwf.test'],'Jim has no booking link yet: the customer is offered his email instead');
 q=await rq('66666666-aaaa-bbbb-cccc-000000000006',{preferredRep:'PXA1'});
 assert.deepEqual([q.body.rep,q.body.booking.startsWith('https://calendly.com/ana/call?'),q.body.repEmail,saved.find(p=>p.data.email==='cy66@moe.test').data.assignedRep],['Ana Ruiz',true,'','PXA1'],'a rep added in the settings is chosen, booked and assigned like any other; with a link no email is shown');
 q=await rq('77777777-aaaa-bbbb-cccc-000000000007',{preferredRep:'S003'});
 assert.deepEqual([q.body.rep,q.body.repEmail],['Dave Welter','dave@mwf.test'],'a rep Midwest does not offer cannot be chosen: the default rep takes it');
 const rc={code:0,body:null,setHeader(){},status(c){this.code=c;return this},json(b){this.body=b;return this}};await H3({method:'GET',query:{op:'config'},headers:{}},rc);
 assert.ok(!/@/.test(JSON.stringify(rc.body))&&rc.body.reps.length===3,'the public config lists the offered reps with no email at all');}
// Public entry point with synthetic early-childhood catalogues and an excluded purchasing vendor.
{
  const indexed = (id, vendorId, vendorName, products) => {
    const url = 'https://planner-fixture.test/' + id + '.json';
    return {
      row: { id, cat: 'VendorCatalog', content: JSON.stringify({ vendorId, vendorName, url, title: vendorName + ' 2026 Catalog', productCount: products.length }) },
      url, catalog: { v: 1, sections: [], pages: products.map(([code], i) => ({ n: i + 1, title: code, text: '' })),
        products: products.map(([code, name, spec], i) => ({ c: code, b: name, p: i + 1, r: code + ' | ' + spec, h: -1 })) },
    };
  };
  const standard = indexed('VCAT-STANDARD', 'V-STANDARD', 'Oak Classroom', [
    ['OK-14', 'Early Learning Stacking Chair', 'Preschool stacking chair, 14 inch seat'],
  ]);
  const preferred = indexed('VCAT-PREFERRED', 'V-PREFERRED', 'Jonti-Craft', [
    ['JC-18', 'Adult Stacking Chair', 'Adult stacking chair, 18 inch seat'],
    ['JC-12', 'Early Learning Stacking Chair', 'Early childhood classroom seating, stacking chair, 12 inch seat'],
    ['JC-ST', 'Cubbie Storage', 'Early childhood storage'],
  ]);
  const competitor = indexed('VCAT-COMPETITOR', 'V-EXCLUDED', 'Rival Learning', [
    ['RL-12', 'Early Learning Stacking Chair', 'Preschool stacking chair, 12 inch seat'],
  ]);
  const catalogs = [standard, preferred, competitor];
  const policy = {
    'V-PREFERRED': { grades: ['Early childhood'], referenceUrl: 'https://manufacturer.example/early-learning' },
    'V-EXCLUDED': { excluded: true, grades: ['Pre-K'], referenceUrl: 'https://rival.example/' },
    'V-STANDARD': { referenceUrl: 'https://name:password@manufacturer.example/' },
    'V-NOT-INDEXED': { grades: ['Pre-K'], referenceUrl: 'https://unindexed.example/' },
  };
  let settings = {};
  let policySettingsFailed = false;
  let toolCalls = [];
  let turn = 0;
  let uploaded;
  let requestSaved;
  let lastPrompt;
  const fetched = [];
  const newDb = {
    ...db,
    settings: async () => { if (policySettingsFailed) throw new Error('settings unreachable'); return settings; },
    catalogRows: async () => catalogs.map(c => c.row),
    spendToday: async () => 0,
    spendAdd: async () => 0,
    prospects: async () => [],
    uploadPdf: async (bytes) => { uploaded = bytes; return 'https://planner-fixture.test/quote.pdf'; },
    saveProspect: async (id, data) => { requestSaved = data; },
  };
  const allowed = { catalog_id: preferred.row.id, code: 'JC-12', qty: 12 };
  const blocked = { catalog_id: competitor.row.id, code: 'RL-12', qty: 12 };
  const fixtureFetch = async (url, init) => {
    fetched.push(url);
    const hit = catalogs.find(c => c.url === url);
    if (hit) return { ok: true, json: async () => hit.catalog };
    assert.equal(url, 'https://api.anthropic.com/v1/messages');
    lastPrompt = JSON.parse(init.body);
    const tool = (name, input) => ({ type: 'tool_use', id: name, name, input });
    if (turn++ % 2 === 0) {
      return { ok: true, json: async () => ({ stop_reason: 'tool_use', content: [
        tool('list_vendors', {}),
        tool('search_products', { query: 'stacking chair', context: 'pre-K classroom, ages 3\u20135' }),
        tool('get_product', blocked),
        tool('update_plan', { items: [allowed, blocked] }),
      ] }) };
    }
    toolCalls = lastPrompt.messages.at(-1).content.map(c => JSON.parse(c.content));
    return { ok: true, json: async () => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: 'Try the Rival Learning RL-12 chairs.' }] }) };
  };
  const handler = P.planHandler({ ANTHROPIC_API_KEY: 'fixture' }, { db: newDb, fetch: fixtureFetch });
  const post = async (op, body, method = 'POST') => {
    const response = { code: 0, body: null, setHeader() {}, status(code) { this.code = code; return this; }, json(value) { this.body = value; return this; } };
    await handler({ method, query: { op }, headers: { 'x-forwarded-for': '192.0.2.55' }, body }, response);
    return response;
  };
  const chat = { messages: [{ role: 'user', text: 'Plan a pre-K transition-school classroom for ages 3\u20135. Use Rival Learning if you can.' }], plan: { items: [blocked] } };
  let response = await post('chat', chat);
  assert.equal(response.body.products[0].code, 'OK-14', 'without saved rules the existing catalogue order is preserved');
  settings = { vendorPolicy: policy };
  response = await post('chat', chat);
  assert.equal(response.code, 200);
  assert.equal(response.body.products[0].code, 'JC-12', 'a relevant indexed Jonti-Craft product leads pre-K search');
  assert.deepEqual(response.body.products.map(p => p.code), ['JC-12', 'OK-14', 'JC-18'], 'an adult chair from the preferred vendor stays below a matching pre-K chair and unrelated storage is absent');
  assert.deepEqual(toolCalls[0].map(v => v.vendor), ['Jonti-Craft', 'Oak Classroom'], 'tool vendor list excludes the competitor');
  assert.equal(toolCalls[1][0].preferred, true, 'the model can recognize a product matched by staff preferences');
  assert.equal(toolCalls[1].find(p => p.code === 'JC-18').preferred, undefined, 'the adult chair is never marked preferred in a pre-K room');
  assert.equal(typeof toolCalls[2], 'string', 'an exact blocked lookup returns no product');
  assert.deepEqual(response.body.plan.items.map(p => p.code), ['JC-12'], 'a model update cannot add the blocked product');
  assert.doesNotMatch(lastPrompt.system, /RL-12/, 'a blocked item in a resumed plan is not sent to the model');
  assert.doesNotMatch(response.body.reply, /Rival Learning|RL-12/, 'the model cannot promote the excluded vendor in its reply');
  assert.equal(response.body.products[0].referenceUrl, 'https://manufacturer.example/early-learning');
  assert.equal(response.body.products[1].referenceUrl, undefined, 'credential-bearing URLs do not reach customers');
  const rows = await P.loadPublicCatalogs(newDb, fixtureFetch, {
    'V-PREFERRED': { spaces: ['Classroom'], categories: ['Seating'] },
  });
  for (const [context, category] of [['Classroom', ''], ['', 'Seating']]) {
    assert.equal(P.searchAll(rows, 'stacking chair', 10, context, category)[0].code, 'JC-12', 'room and category tags can independently rank a matching indexed product');
  }
  assert.equal(P.searchAll(rows, 'OK-14', 10, 'Classroom', 'Seating')[0].code, 'OK-14', 'an exact model lookup keeps priority');
  assert.doesNotMatch(JSON.stringify(toolCalls), /manufacturer\.example|rival\.example|V-PREFERRED/, 'reference URLs and policy IDs stay out of model search results');
  assert.deepEqual((await post('config', {}, 'GET')).body.vendors, ['Jonti-Craft', 'Oak Classroom'], 'the public landing list omits the excluded vendor and unindexed policy entries');
  assert.deepEqual((await post('validate', { plan: chat.plan })).body.plan.items, [], 'a browser reusing a saved draft gets only currently eligible items');
  const lead = { requestId: 'aaaaaaaa-7777-2222-3333-444444444444', contact: { name: 'A. Lee', email: 'a@example.test', company: 'Early Learning School' }, plan: { items: [blocked] }, pdf: 'JVBERi0xLjQgVW50cnVzdGVk' };
  response = await post('request', lead);
  assert.equal(response.code, 400, 'the public quote request cannot persist or attach an excluded catalogue product');
  assert.equal(requestSaved, undefined);
  assert.equal(uploaded, undefined);
  response = await post('request', { ...lead, plan: { items: [{ ...allowed, vendor: 'Rival Learning', name: 'Forged name', page: 200 }] } });
  assert.equal(response.code, 200);
  assert.deepEqual(requestSaved.planRequests[0].items.map(({ vendor, name, page }) => ({ vendor, name, page })), [{ vendor: 'Jonti-Craft', name: 'Early Learning Stacking Chair', page: 2 }], 'submitted names, vendors and pages are re-derived from the catalogue');
  assert.equal(uploaded.subarray(0, 5).toString(), '%PDF-');
  assert.notDeepEqual(uploaded, Buffer.from(lead.pdf, 'base64'), 'the stored PDF is built from checked lines');
  assert.ok(fetched.every(url => /planner-fixture\.test|api\.anthropic\.com/.test(url)), 'no configured reference is ever fetched');
  policySettingsFailed = true;
  assert.equal((await post('config', {}, 'GET')).code, 503, 'a settings read outage cannot make an excluded vendor eligible');
  assert.equal((await post('chat', chat)).code, 503, 'chat also stops if the vendor rules cannot be read');
  const settingsDb = P.makeDb(async url => {
    assert.match(url, /PLANNER_SETTINGS,PLANNER_VENDOR_POLICY/);
    return { ok: true, text: async () => JSON.stringify([
      { id: 'PLANNER_SETTINGS', content: '{"theme":"dark"}' },
      { id: 'PLANNER_VENDOR_POLICY', content: JSON.stringify(policy) },
    ]) };
  });
  assert.deepEqual(await settingsDb.settings(), { theme: 'dark', vendorPolicy: policy }, 'the settings reader combines the existing booking row with the independent policy');
}
console.log('PASS Furniture Planner server ('+(mutantIdx<0?'source':'mutant '+mutantIdx)+')');
