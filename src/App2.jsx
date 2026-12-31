import {CatalogControls} from './CatalogControls.jsx';
import {archivedCatalogRecords, catalogChange, catalogData, selectCatalog} from './catalogLifecycle.js';
import DateInput from './DateInput.jsx';
import { poBillAmount } from './poBill.js';
import { ACCOUNTS_PAYABLE_CATEGORY, FURNISHINGS_CATEGORY, VENDOR_PAYMENT_CATEGORY, billLineCategory, bookedEntries, furnishingsBills, furnishingsForPeriod } from './furnishingsCost.js';
import { DOCUMENT_STATUSES_ID, documentStatusChanges, parseDocumentStatuses, readDocumentStatuses } from './documentStatuses.js';
import { SALES_LABEL, UNDATED_SALES_LABEL, invoiceSales, isCustomerDeposit } from './invoiceSales.js';
import { pnlLineName } from './pnlLabels.js';
import { BS_SYSTEM, DISTRIBUTIONS_CATEGORY, bsAccountLines, bsBookKeys, bsIsMoneyMarket, bsKeyFor, bsKindOf, bsLabel } from './balanceSheet.js';
import { buildFileIndex, latestVersions, isSpreadsheetFile, searchRecords, quickSearch, recordsToMarkdown, journalToMarkdown, journalFor, describeSheets, fmtUsd as fiUsd, fmtUs as fiUs, KIND_LABEL as FI_KIND } from './fileIndex.js';
import { catalogRecords, catalogsForVendor, loadCatalog as vcLoad, searchCatalog as vcSearch, getProduct as vcProduct, getPage as vcPage, overviewMarkdown as vcOverview, profileMarkdown as vcProfile, rowsToMarkdown as vcRows, pageRef as vcPageRef, promptLine as vcPromptLine, pageMarkdown as vcPageCard, _resetCatalogCache as vcReset, pdfLinks as vcPdfLinks, pdfPageUrl as vcPdfPage, pageImageUrl as vcImg } from './vendorCatalog.js';
import { groundingSources, groundingGaps, groundingNudge, groundingNotice } from './brainGrounding.js';
import { ingestCatalog as ciIngest, normalizeCatalogEdition as ciEdition, fetchCatalogFromLink as ciFromLink, clearDownload as ciClearDownload, aiProductsVia as ciAiProducts } from './catalogIngest.js';
import React, { useState, useEffect, useRef } from "react";
import { db } from "./supabase.js";
import { authFetch } from './session.js';
import { fetchFile } from './staffFiles.js';
import { StaffFile } from './StaffFile.jsx';
import { ResetPasskey } from './passkeys.jsx';
import { useUser, useClerk, SignIn, UserButton, useAuth } from "@clerk/clerk-react";
import{BarChart,Bar as RBar,XAxis,YAxis,Tooltip,ResponsiveContainer,LineChart,Line,PieChart,Pie,Cell}from"recharts";
import { AnimNum, AnimatedNumber, Badge, Bar, Btn, CUSTOMER_TYPES, Card, Check, CheckMinus, DEFAULT_SOPS, Dashboard, DocumentsPage, Header, I, LINK_KINDS, LinkChips, LinkPicker, LinkedItemsPanel, bankCategoryType, bankTxnFingerprint, commissionEarned, commissionEarnedDate, commissionQuarterLabel, commissionQuarterOf, customerTypeOptions, fmt, fmtN, getLinks, getProspectList, getRoles, inputStyle, invoiceAmount, isSalesRep, isoDay, openInvoiceRows, openLink, parseInvoiceRecords, parseLocalDate, pct, resolveLinkNames, shipKey, statusColor } from "./App.jsx";
import { PlannerBookingCard, PlannerLinkBar, PlannerVendorCard } from "./plannerSettings.jsx";
import { openAttachment as openPlannerFile, kindOf as plannerFileKind, KIND_LABEL as PLANNER_FILE_KIND, sizeLabel as plannerFileSize } from "./planner/attachments.js";   // Furniture Planner customer files (floor plans, photos)
import { vendorPurchaseHistory, vendorUsage } from "./vendorHistory.js";   // company purchase history with each vendor   // Furniture Planner booking (/plan)
import { FinancialsPage, parseVendorBills, billStatus, billTotal, billPaidTotal, billBalance } from "./App3.jsx";
// Every unpaid customer invoice as the Invoices tab reads it, aged from its own due date. The day a job
// was created says nothing about its invoice (Maureen, Dec 31 2026: the Brain listed invoices as overdue
// before they were due). unaged = jobs still marked unpaid whose invoice has no date, or whose
// invoices all read as paid; they are named, never given a made-up age.
function brainInvoiceAging(jobs,lineItems,customSops,now){
  const d=now||new Date();const today=isoDay(d.getFullYear(),d.getMonth(),d.getDate());const t0=parseLocalDate(today).getTime();
  const all=openInvoiceRows(jobs,lineItems,customSops,readDocumentStatuses(jobs,customSops),today);
  const open=all.filter(r=>r.dueDate).map(r=>({...r,daysOverdue:Math.round((t0-parseLocalDate(r.dueDate).getTime())/86400000)})).sort((a,b)=>b.daysOverdue-a.daysOverdue||String(a.invoiceNum).localeCompare(String(b.invoiceNum)));
  const aged=new Set(open.map(r=>r.job.id)),undated=new Set(all.filter(r=>!r.dueDate).map(r=>r.job.id)),invoiced=new Set(lineItems.filter(i=>Number(i.qtyInvoiced)>0).map(i=>i.jobId));
  const unaged=jobs.filter(j=>j.paymentStatus!=='paid'&&(undated.has(j.id)||(invoiced.has(j.id)&&!aged.has(j.id)))).map(job=>({job,reason:undated.has(job.id)?'no invoice date on file':'its invoices on file read as paid, but the job is still marked '+(job.paymentStatus||'unpaid')}));
  return {today,open,overdue:open.filter(r=>r.daysOverdue>0),unaged};
}
// ===============================================================
// COMMISSIONS -- Editable Reps + PDF Export
// ===============================================================
function CommissionsPage({jobs,reps,customers,updateRep,addRep,deleteRep,getJobFinancials,getJobItems,_commissionFor,setJobs,db,customSops,addSop,notify,triggerPrint,setPage,onGenerateStatement}){
  const [editingRep,setEditingRep]=useState(null);
  const [editForm,setEditForm]=useState({});
  const [addingRep,setAddingRep]=useState(false);
  const [newRepForm,setNewRepForm]=useState({name:"",email:"",territory:"",commissionRate:0.05,tier:"Associate"});
  // (Sep 30 2026) Reps are paid by quarter on commission EARNED in that quarter: the customer
  // has paid in full and the job is closed out, dated by whichever came last.
  const _cNow=new Date();const _cToday=isoDay(_cNow.getFullYear(),_cNow.getMonth(),_cNow.getDate());
  const [commPeriod,setCommPeriod]=useState(()=>commissionQuarterOf(_cToday)||"all");
  const _isQ=commPeriod!=="all";const _qL=(_isQ&&commissionQuarterLabel(commPeriod))||{short:"",range:""};
  const _commQuarters=(()=>{const set=new Set();const cur=commissionQuarterOf(_cToday);if(cur)set.add(cur);jobs.forEach(j=>{const q=commissionQuarterOf(commissionEarnedDate(j));if(q)set.add(q)});if(_isQ)set.add(commPeriod);return [...set].sort().reverse()})();


  // Doc statuses: read from jobs[].docStatuses + DOC_STATUSES_GLOBAL SOP record + localStorage fallback.
  // Mirrors DocumentsPage's persistence model so commission status badges stay in sync across pages.
  const allDocStatuses=jobs.reduce((acc,j)=>({...acc,...(j.docStatuses||{})}),{});
  const sopStatusRecord=(customSops||[]).find(s=>s.id==="DOC_STATUSES_GLOBAL");
  const sopStatuses=sopStatusRecord?(()=>{try{return JSON.parse(sopStatusRecord.content)}catch{return {}}})():{};
  const lsFallback=(()=>{try{return JSON.parse(localStorage.getItem("mw_doc_statuses_fallback")||"{}")}catch{return {}}})();
  const docStatuses={...allDocStatuses,...sopStatuses,...lsFallback};
  const stableNum=(prefix,a,b)=>prefix+(a||'').replace(/[^A-Z0-9]/gi,'').slice(-4).toUpperCase()+'-'+(b||'').replace(/[^A-Z0-9]/gi,'').slice(-4).toUpperCase();
  const StatusBadge=({docNum})=>{const s=docStatuses[docNum];if(!s)return <Badge label="new" color="#525252"/>;if(s==="drafted")return <Badge label="drafted" color="#fbbf24"/>;if(s==="sent")return <Badge label="sent" color="#34d399"/>;if(s==="approved")return <Badge label="approved" color="#a78bfa"/>;return <Badge label={s} color="#525252"/>};
  const setCommDocStatus=async(docNum,status)=>{
    // Write to SOP record (cross-device) and localStorage backup. Same persistence
    // pattern as DocumentsPage so status reads merge correctly across both pages.
    const updated={...sopStatuses,[docNum]:status};
    const result = await addSop({id: DOCUMENT_STATUSES_ID, title: 'Document Statuses', cat: 'DocStatuses',
      icon: 'file', content: JSON.stringify(updated), custom: true}, documentStatusChanges(sopStatuses, updated, [docNum]));
    if (result?.ok === false) return;
    try{const fb=JSON.parse(localStorage.getItem("mw_doc_statuses_fallback")||"{}");fb[docNum]=status;localStorage.setItem("mw_doc_statuses_fallback",JSON.stringify(fb))}catch{}
  };


  const startEdit=rep=>{setEditingRep(rep.id);setEditForm({...rep})};
  const saveEdit=()=>{updateRep(editingRep,{name:editForm.name,email:editForm.email,territory:editForm.territory,commissionRate:parseFloat(editForm.commissionRate)||0,tier:editForm.tier});setEditingRep(null);notify("Sales rep updated -- commissions recalculated everywhere")};
  const handleAddRep=()=>{if(!newRepForm.name)return;addRep({...newRepForm,commissionRate:parseFloat(newRepForm.commissionRate)||0.05});setAddingRep(false);setNewRepForm({name:"",email:"",territory:"",commissionRate:0.05,tier:"Associate"});notify("Sales rep added")};


  return <div style={{animation:"fadeUp 0.4s"}}><Header title="Commission Engine" sub="Editable reps, customizable rates -- auto-calculated on every job" action={<Btn onClick={()=>setAddingRep(true)}><I n="plus" s={14}/> Add Sales Rep</Btn>}/>
    <Card style={{marginBottom:14,padding:"12px 14px"}}><div style={{display:"flex",alignItems:"center",gap:10,flexWrap:"wrap"}}><span style={{fontSize:12,color:"#9a9a9a"}}>Statement period</span><select className="comm-period" value={commPeriod} onChange={e=>setCommPeriod(e.target.value)} style={{...inputStyle,width:"auto",minWidth:190,padding:"8px 12px"}}>{_commQuarters.map(q=>{const l=commissionQuarterLabel(q);return l?<option key={q} value={q}>{l.short+" ("+l.range+")"}</option>:null})}<option value="all">All time</option></select><span style={{fontSize:11,color:"#737373",flex:"1 1 260px"}}>A commission is earned once the customer has paid in full and the job is closed out (phase Complete). It counts in the quarter of whichever came last.</span></div></Card>


    {addingRep&&<Card style={{marginBottom:20,border:"1px solid #05966930"}}><div style={{fontSize:14,fontWeight:700,marginBottom:12,color:"#34d399"}}>Add New Sales Rep</div><div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(140px,1fr))",gap:12,marginBottom:12}}>{[["name","Name"],["email","Email"],["territory","Territory"],["tier","Tier"]].map(([k,l])=><div key={k}><label style={{fontSize:12,color:"#a3a3a3",display:"block",marginBottom:4}}>{l}</label>{k==="tier"?<select value={newRepForm[k]} onChange={e=>setNewRepForm({...newRepForm,[k]:e.target.value})} style={inputStyle}>{["Associate","Mid-Level","Senior"].map(t=><option key={t}>{t}</option>)}</select>:<input value={newRepForm[k]} onChange={e=>setNewRepForm({...newRepForm,[k]:e.target.value})} style={inputStyle}/>}</div>)}<div><label style={{fontSize:12,color:"#a3a3a3",display:"block",marginBottom:4}}>Commission Rate (%)</label><input type="number" step="0.5" value={(newRepForm.commissionRate*100)} onChange={e=>setNewRepForm({...newRepForm,commissionRate:parseFloat(e.target.value)/100||0})} style={inputStyle}/></div></div><div style={{display:"flex",gap:8}}><Btn onClick={handleAddRep}>Add Rep</Btn><Btn v="secondary" onClick={()=>setAddingRep(false)}>Cancel</Btn></div></Card>}


    <div>{reps.filter(r=>!r.id.includes("SEED_FLAG")&&isSalesRep(r)&&r.commissionRate>0).map(rep=>{
      const rj=jobs.filter(j=>j.salesRep===rep.id);
      const totalRev=rj.reduce((s,j)=>s+getJobFinancials(j.id).totalRevenue,0);
      const totalProfit=rj.reduce((s,j)=>{const f=getJobFinancials(j.id);return s+Math.max(0,(f.totalRevenue||0)-(f.totalCost||0))},0);
      const comm=rj.reduce((s,j)=>s+_commissionFor(j.id,rep.commissionRate||0),0);
      const earnedJobs=rj.filter(commissionEarned);
      const periodJobs=_isQ?earnedJobs.filter(j=>commissionQuarterOf(commissionEarnedDate(j))===commPeriod):earnedJobs;
      const paidRev=earnedJobs.reduce((s,j)=>s+getJobFinancials(j.id).totalRevenue,0);
      const paidComm=periodJobs.reduce((s,j)=>s+_commissionFor(j.id,rep.commissionRate||0),0);
      const unpaidComm=comm-earnedJobs.reduce((s,j)=>s+_commissionFor(j.id,rep.commissionRate||0),0);
      const awaitingClose=_isQ?rj.filter(j=>j.paymentStatus==="paid"&&j.phase!=="Complete"):[];
      const undated=_isQ?earnedJobs.filter(j=>!commissionEarnedDate(j)):[];
      const docNum=_isQ?stableNum('COMM-',rep.id,commPeriod.replace('-','')):stableNum('COMM-',rep.id,'stmt');
      const isEd=editingRep===rep.id;
      return <Card key={rep.id} style={{marginBottom:10,padding:14,border:isEd?"1px solid #2dd4bf44":(unpaidComm>0?"1px solid #d9770625":"1px solid #222222")}}>
        {isEd?<div style={{overflow:"hidden"}}>
          <div style={{fontSize:14,fontWeight:700,marginBottom:12,color:"#2dd4bf"}}>Edit Sales Rep</div>
          <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(160px,1fr))",gap:10,marginBottom:10}}>
            <div><label style={{fontSize:11,color:"#9a9a9a",display:"block",marginBottom:3}}>Name</label><input value={editForm.name} onChange={e=>setEditForm({...editForm,name:e.target.value})} style={inputStyle}/></div>
            <div><label style={{fontSize:11,color:"#9a9a9a",display:"block",marginBottom:3}}>Email</label><input value={editForm.email} onChange={e=>setEditForm({...editForm,email:e.target.value})} style={inputStyle}/></div>
            <div><label style={{fontSize:11,color:"#9a9a9a",display:"block",marginBottom:3}}>Territory</label><input value={editForm.territory} onChange={e=>setEditForm({...editForm,territory:e.target.value})} style={inputStyle}/></div>
            <div><label style={{fontSize:11,color:"#9a9a9a",display:"block",marginBottom:3}}>Rate (%)</label><input type="number" step="0.5" value={(editForm.commissionRate*100).toFixed(1)} onChange={e=>setEditForm({...editForm,commissionRate:parseFloat(e.target.value)/100||0})} style={inputStyle}/></div>
            <div><label style={{fontSize:11,color:"#9a9a9a",display:"block",marginBottom:3}}>Tier</label><select value={editForm.tier} onChange={e=>setEditForm({...editForm,tier:e.target.value})} style={inputStyle}>{["Associate","Mid-Level","Senior"].map(t=><option key={t}>{t}</option>)}</select></div>
          </div>
          <div style={{display:"flex",gap:6,flexWrap:"wrap"}}>
            <Btn style={{fontSize:12,padding:"6px 12px"}} onClick={saveEdit}>Save</Btn>
            <Btn v="secondary" style={{fontSize:12,padding:"6px 12px"}} onClick={()=>setEditingRep(null)}>Cancel</Btn>
            <Btn v="danger" style={{fontSize:12,padding:"6px 12px"}} onClick={()=>{deleteRep(rep.id);setEditingRep(null);notify("Sales rep removed")}}>Delete</Btn>
          </div>
        </div>:<>
        <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",flexWrap:"wrap",gap:10}}>
          <div style={{flex:1}}>
            <div style={{display:"flex",alignItems:"center",gap:8,marginBottom:6,flexWrap:"wrap"}}>
              <span style={{fontSize:15,fontWeight:700,color:"#e5e5e5"}}>{rep.name}</span>
              <Badge label={rep.tier} color="#2dd4bf"/>
              <Badge label={pct(rep.commissionRate*100)} color="#34d399"/>
              <StatusBadge docNum={docNum}/>
              <button onClick={()=>startEdit(rep)} style={{background:"none",border:"none",cursor:"pointer",color:"#a3a3a3",padding:2,marginLeft:"auto"}} title="Edit rep"><I n="edit" s={14}/></button>
            </div>
            <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(80px,1fr))",gap:6,fontSize:12}}>
              <div style={{padding:"6px 10px",background:"#111111",borderRadius:6,textAlign:"center"}}><div style={{fontSize:12,color:"#a3a3a3"}}>{_isQ?"Jobs earned":"Jobs"}</div><div style={{fontWeight:700,color:"#e5e5e5",fontFamily:"'JetBrains Mono',monospace"}}>{_isQ?periodJobs.length:rj.length}</div></div>
              <div style={{padding:"6px 10px",background:"#111111",borderRadius:6,textAlign:"center"}}><div style={{fontSize:12,color:"#a3a3a3"}}>Pipeline</div><div style={{fontWeight:700,color:"#2dd4bf",fontFamily:"'JetBrains Mono',monospace"}}>{fmt(totalRev)}</div></div>
              <div style={{padding:"6px 10px",background:"#05966910",borderRadius:6,textAlign:"center"}}><div className="comm-earned-label" style={{fontSize:12,color:"#34d399"}}>{_isQ?"Earned "+_qL.short:"Earned"}</div><div style={{fontWeight:700,color:"#34d399",fontFamily:"'JetBrains Mono',monospace"}}>{fmt(paidComm)}</div></div>
              <div style={{padding:"6px 10px",background:"#d9770610",borderRadius:6,textAlign:"center"}}><div style={{fontSize:12,color:"#fbbf24"}}>Pending</div><div style={{fontWeight:700,color:"#fbbf24",fontFamily:"'JetBrains Mono',monospace"}}>{fmt(unpaidComm)}</div></div>
              <div style={{padding:"6px 10px",background:"#2dd4bf10",borderRadius:6,textAlign:"center"}}><div style={{fontSize:12,color:"#2dd4bf"}}>Total Comm.</div><div style={{fontWeight:700,color:"#2dd4bf",fontFamily:"'JetBrains Mono',monospace"}}>{fmt(comm)}</div></div>
            </div>
          </div>
          <div style={{display:"flex",flexDirection:"column",gap:6,marginLeft:0,marginTop:8,minWidth:180}}>
            <Btn onClick={()=>{
              const _stJobs=_isQ?periodJobs:rj;
              const items=_stJobs.map(j=>{const f=getJobFinancials(j.id);const isEarned=commissionEarned(j);return{description:j.name+' -- '+(customers.find(c=>c.id===j.customer)?.name||'')+' -- '+(isEarned?'EARNED':'PENDING'),displayQty:1,displayPrice:_commissionFor(j.id,rep.commissionRate||0),profit:Math.max(0,(f.totalRevenue||0)-(f.totalCost||0)),earned:isEarned,statusLabel:isEarned?(_isQ?'Paid '+(j.endDate||'--')+(j.closedDate?'\nClosed '+j.closedDate:''):'EARNED'):'PENDING',jobId:j.id}});
              if(onGenerateStatement){onGenerateStatement({type:"commission",data:{rep,items,total:_isQ?paidComm:comm,docNum,period:_isQ?{key:commPeriod,label:_qL.short,range:_qL.range}:null,jobIds:_stJobs.map(j=>j.id)},job:{id:'ALL',name:rep.name+' Commission Statement'+(_isQ?' '+_qL.short:''),notes:_isQ?'Period: '+_qL.short+' ('+_qL.range+')\nEarned in '+_qL.short+': '+fmt(paidComm)+' on '+periodJobs.length+' job'+(periodJobs.length!==1?'s':''):'Period: All time\nEarned (paid and closed out): '+fmt(paidComm)+'\nPending (not yet earned): '+fmt(unpaidComm)+'\nTotal commission: '+fmt(comm)}});setPage("documents")}
            }}><I n="file" s={14}/> Generate Statement</Btn>
            {rj.length>0&&<div style={{display:"flex",gap:4}}>{["drafted","sent","approved"].map(s=><button key={s} onClick={()=>setCommDocStatus(docNum,s)} style={{padding:"4px 10px",borderRadius:6,flex:1,textAlign:"center",border:"1px solid "+(docStatuses[docNum]===s?"#2dd4bf":"#444"),background:docStatuses[docNum]===s?"#2dd4bf15":"transparent",color:docStatuses[docNum]===s?"#2dd4bf":"#c4c4c4",fontSize:12,fontFamily:"inherit",cursor:"pointer"}}>{s}</button>)}</div>}
          </div>
        </div>
        {rj.length>0&&<div style={{marginTop:10}}><Bar value={paidRev} max={totalRev||1} color="#34d399" height={3}/></div>}
        {_isQ&&<div className="comm-q-jobs" style={{marginTop:8,fontSize:12,color:"#a3a3a3"}}>{periodJobs.length>0?<><strong>Earned in {_qL.short}:</strong> {periodJobs.map(j=><span key={j.id} className="comm-q-job" style={{marginRight:10,display:"inline-block"}}><span style={{color:"#34d399"}}>*</span> {j.name} <span style={{color:"#737373"}}>(paid {j.endDate||"--"}{j.closedDate?", closed "+j.closedDate:""})</span> <span style={{fontFamily:"'JetBrains Mono',monospace",color:"#c4c4c4"}}>{fmt(_commissionFor(j.id,rep.commissionRate||0))}</span></span>)}</>:<span>Nothing earned in {_qL.short}.</span>}{awaitingClose.length>0&&<div className="comm-await" style={{marginTop:6,color:"#fbbf24"}}>Paid, waiting to be closed out ({awaitingClose.length}): {awaitingClose.map(j=>j.name).join(", ")}</div>}{undated.length>0&&<div className="comm-undated" style={{marginTop:6,color:"#f87171"}}>Closed out and marked paid, but no paid date (End Date) on the job, so it is not in any quarter ({undated.length}): {undated.map(j=>j.name).join(", ")}</div>}</div>}
        {!_isQ&&rj.length>0&&<div style={{marginTop:8,fontSize:12,color:"#a3a3a3"}}><strong>Jobs:</strong> {rj.map(j=>{const isPaid=commissionEarned(j);return <span key={j.id} style={{marginRight:8}}><span style={{color:isPaid?"#34d399":"#fbbf24"}}>{isPaid?"*":"o"}</span> {j.name} ({fmt(_commissionFor(j.id,rep.commissionRate||0))})</span>})}</div>}
        </>}
      </Card>;
    })}
    {reps.filter(r=>!r.id.includes("SEED_FLAG")&&isSalesRep(r)&&r.commissionRate===0&&jobs.some(j=>j.salesRep===r.id)).length>0&&<Card style={{marginTop:8,opacity:0.6}}><div style={{fontSize:13,color:"#a3a3a3"}}>Team members without commission rates: {reps.filter(r=>!r.id.includes("SEED_FLAG")&&isSalesRep(r)&&r.commissionRate===0).map(r=>r.name).join(', ')}</div></Card>}
    </div>
  </div>;
}


// ===============================================================
// SALES PORTAL
// ===============================================================
function SalesPortalPage({jobs,reps,customers,lineItems,getJobFinancials,getJobItems,_commissionFor,vendors,setPage,setSelectedJob,updateJob,notify,addSop,deleteSop,customSops,triggerPrint,jobNum,userRole,userRepId,jobReportDate}){
  // Sales-role users only ever see their own tab. Default activeRep to their
  // rep id so they land directly on their own portal instead of the global Overview.
  const isSalesRole=userRole==="sales"&&!!userRepId;
  // Team visibility is OWNER-ONLY (admin role: Maureen, Dave, Master). Office and
  // sales users are pinned to their own rep view and never see the Overview, other
  // reps' tabs, or the Team directory.
  const canSeeTeam=userRole==="admin";
  const [activeRep,setActiveRep]=useState(userRole==="admin"?"overview":(userRepId||"overview"));
  const [crmTab,setCrmTab]=useState("pipeline");
  const [noteText,setNoteText]=useState("");
  const [taskText,setTaskText]=useState("");
  const [taskDue,setTaskDue]=useState("");
  const [repDetail,setRepDetail]=useState(null);
  // Period filter -- same windows as the Command Center (Month / Quarter / YTD /
  // All Time), so salespeople can see their monthly, quarterly, and yearly numbers.
  const [spPeriod,setSpPeriod]=useState('all');
  // (Oct 1 2026) The Quarter view picks which quarter and which year (it was the current quarter only).
  const [spQ,setSpQ]=useState(()=>Math.floor(new Date().getMonth()/3)+1);
  const [spYear,setSpYear]=useState(()=>new Date().getFullYear());


  // Sales-role users can never enter Overview mode -- coerce 'overview' to their own rep id
  // in case state somehow gets out of sync (e.g. stale state, manual intervention).
  const effectiveActiveRep=canSeeTeam?activeRep:(userRepId||activeRep);
  const isOverview=effectiveActiveRep==="overview";
  const rep=reps.find(r=>r.id===effectiveActiveRep)||reps.filter(isSalesRep)[0]||reps[0];
  const _spNow=new Date();
  const _spInPeriod=(j)=>{if(spPeriod==='all')return true;const d=parseLocalDate(jobReportDate?jobReportDate(j):j.createdDate);if(!d)return true;if(spPeriod==='month'){const back=new Date(_spNow);back.setDate(back.getDate()-30);return d>=back;}if(spPeriod==='quarter')return Math.floor(d.getMonth()/3)+1===spQ&&d.getFullYear()===spYear;if(spPeriod==='ytd')return d.getFullYear()===_spNow.getFullYear();return true;};
  const spJobs=jobs.filter(_spInPeriod);
  const _spYears=(()=>{const set=new Set([_spNow.getFullYear(),spYear]);jobs.forEach(j=>{const d=parseLocalDate(jobReportDate?jobReportDate(j):j.createdDate);if(d)set.add(d.getFullYear())});return [...set].sort((a,b)=>b-a)})();
  const rj=isOverview?spJobs:spJobs.filter(j=>j.salesRep===effectiveActiveRep);
  const totalRev=rj.reduce((s,j)=>s+getJobFinancials(j.id).totalRevenue,0);
  const paidRev=rj.filter(j=>j.paymentStatus==="paid").reduce((s,j)=>s+getJobFinancials(j.id).totalRevenue,0);
  const totalCost=rj.reduce((s,j)=>s+getJobFinancials(j.id).totalCost,0);
  const avgMargin=totalRev>0?(1-totalCost/totalRev)*100:0;
  const quotingJobs=rj.filter(j=>j.phase==="Quoting");
  const activeJobs=rj.filter(j=>j.phase==="In Progress");
  const invoicedJobs=rj.filter(j=>j.phase==="Invoiced");
  const pendingItems=lineItems.filter(li=>rj.some(j=>j.id===li.jobId)&&li.qtyReceived<li.qtyOrdered);
  const commRate=isOverview?0:rep.commissionRate;
  const wonRev=rj.filter(j=>j.paymentStatus==="paid").reduce((s,j)=>s+getJobFinancials(j.id).totalRevenue,0);
  const lostJobs=0;
  const winRate=rj.length>0?Math.round((rj.filter(j=>j.phase!=="Quoting").length/rj.length)*100):0;


  // CRM: Activities from audit trails
  const allActivities=rj.flatMap(j=>(j.auditTrail||[]).map(a=>({...a,jobName:(jobNum?.(j.id)||"")+" "+j.name,jobId:j.id}))).sort((a,b)=>new Date(b.time)-new Date(a.time)).slice(0,30);
  // CRM: Tasks from job notes (lines starting with "TASK:")
  const allTasks=rj.flatMap(j=>{const notes=(j.orderNotes||"").split("\n").filter(l=>l.startsWith("TASK:")).map(l=>{const assignMatch=l.match(/\[assign:([^\]]+)\]/);const dueMatch=l.match(/\[due:([^\]]+)\]/);return{text:l.replace("TASK:","").trim(),jobId:j.id,jobName:(jobNum?.(j.id)||"")+" "+j.name,done:l.includes("[DONE]"),inProgress:l.includes("[IP]"),assignees:assignMatch?assignMatch[1].split(","):[],due:dueMatch?dueMatch[1]:""}});return notes});
  // CRM: Notes from job notes (lines starting with "NOTE:")
  const allNotes=rj.flatMap(j=>{const notes=(j.orderNotes||"").split("\n").filter(l=>l.startsWith("NOTE:")).map(l=>({text:l.replace("NOTE:","").trim(),jobId:j.id,jobName:(jobNum?.(j.id)||"")+" "+j.name,time:l.match(/\d{1,2}\/\d{1,2}\/\d{4}/)?.[0]||""}));return notes}).reverse().slice(0,20);


  const addNote=(jobId)=>{if(!noteText.trim())return;const job=jobs.find(j=>j.id===jobId);if(!job)return;const stamp=new Date().toLocaleDateString();const line="NOTE: "+noteText.trim()+" ("+stamp+")";updateJob(jobId,{orderNotes:(job.orderNotes||"")+"\n"+line});setNoteText("");notify("Note added")};
  const [taskAssignees,setTaskAssignees]=useState([]);
  const [taskStatus,setTaskStatus]=useState("To Do");
  const [showAddTask,setShowAddTask]=useState(false);
  const [editingNoteId,setEditingNoteId]=useState(null);
  const [editNoteTitle,setEditNoteTitle]=useState("");
  const [editNoteContent,setEditNoteContent]=useState("");
  const addTask=(jobId,status)=>{if(!taskText.trim())return;const job=jobs.find(j=>j.id===jobId);if(!job)return;const assignStr=taskAssignees.length>0?" [assign:"+taskAssignees.join(",")+"]":"";const statusTag=status==="In Progress"?" [IP]":status==="Done"?" [DONE]":"";const line="TASK: "+taskText.trim()+(taskDue?" [due:"+taskDue+"]":"")+assignStr+statusTag;updateJob(jobId,{orderNotes:(job.orderNotes||"")+"\n"+line});setTaskText("");setTaskDue("");setTaskAssignees([]);setTaskStatus("To Do");setShowAddTask(false);notify("Task added")};


  const kpi=(label,value,color)=><div style={{textAlign:"center",padding:"14px 10px",background:"#0a0a0a",borderRadius:10,flex:"1 1 100px"}}><div style={{fontSize:22,fontWeight:800,color:color||"#f0f0f0",fontFamily:"'JetBrains Mono',monospace",letterSpacing:-1}}><AnimNum value={String(value)}/></div><div style={{fontSize:11,color:"#9a9a9a",marginTop:2}}>{label}</div></div>;


  if(!canSeeTeam&&!userRepId){return <div style={{animation:"fadeUp 0.4s"}}><Header title="Sales Portal" sub="Your pipeline, CRM, and activity"/><Card><div style={{fontSize:13,color:"#9a9a9a",padding:"8px 0"}}>No sales profile is linked to your account. Ask an administrator to assign one in Users & Permissions.</div></Card></div>;}
  return <div style={{animation:"fadeUp 0.4s"}}><Header title="Sales Portal" sub={!canSeeTeam?"Your pipeline, CRM, and activity":"Pipeline management, CRM, and team performance"}/>
    <PlannerLinkBar notify={notify}/>
    {/* Rep selector. Sales-role users see only their own tab. */}
    <div style={{display:"flex",gap:6,marginBottom:20,flexWrap:"wrap",overflowX:"auto",WebkitOverflowScrolling:"touch"}}>
      {canSeeTeam&&<button onClick={()=>setActiveRep("overview")} style={{padding:"8px 16px",borderRadius:8,cursor:"pointer",background:isOverview?"#2dd4bf":"#111",color:isOverview?"#000":"#737373",fontSize:13,fontWeight:isOverview?600:400,fontFamily:"inherit",border:isOverview?"none":"1px solid rgba(255,255,255,0.06)",whiteSpace:"nowrap",flexShrink:0}}>Overview</button>}
      {reps.filter(r=>!r.id.includes("SEED_FLAG")&&isSalesRep(r)&&(canSeeTeam||r.id===userRepId)).map(r=><button key={r.id} onClick={()=>setActiveRep(r.id)} style={{padding:"8px 16px",borderRadius:8,cursor:"pointer",background:activeRep===r.id?"#2dd4bf":"#111",color:activeRep===r.id?"#000":"#737373",fontSize:13,fontWeight:activeRep===r.id?600:400,fontFamily:"inherit",border:activeRep===r.id?"none":"1px solid rgba(255,255,255,0.06)",whiteSpace:"nowrap",flexShrink:0}}>{r.name}</button>)}
    </div>


    {/* Period filter -- scopes the hero KPIs, pipeline, and Team directory */}
    <div style={{display:"flex",gap:3,background:"#111",padding:3,borderRadius:8,marginBottom:16,width:"fit-content"}}>{[["all","All Time"],["ytd","YTD"],["quarter","Quarter"],["month","30 Days"]].map(([v,l])=><button key={v} onClick={()=>setSpPeriod(v)} style={{padding:"5px 12px",borderRadius:6,border:"none",cursor:"pointer",background:spPeriod===v?"#2dd4bf":"transparent",color:spPeriod===v?"#000":"#525252",fontSize:11,fontWeight:spPeriod===v?600:400,fontFamily:"inherit",transition:"all 0.15s"}}>{l}</button>)}</div>
    {spPeriod==='quarter'&&<div className="sp-quarter-pick" style={{display:"flex",alignItems:"center",gap:8,flexWrap:"wrap",marginTop:-8,marginBottom:16}}><div style={{display:"flex",gap:3,background:"#111",padding:3,borderRadius:8}}>{[1,2,3,4].map(q=><button key={q} className="sp-q" onClick={()=>setSpQ(q)} style={{padding:"5px 12px",borderRadius:6,border:"none",cursor:"pointer",background:spQ===q?"#a78bfa":"transparent",color:spQ===q?"#000":"#737373",fontSize:11,fontWeight:spQ===q?600:400,fontFamily:"'JetBrains Mono',monospace"}}>Q{q}</button>)}</div><select className="sp-year" value={spYear} onChange={e=>setSpYear(parseInt(e.target.value,10)||_spNow.getFullYear())} style={{...inputStyle,width:"auto",padding:"6px 10px",fontSize:12,fontFamily:"'JetBrains Mono',monospace"}}>{_spYears.map(y=><option key={y} value={y}>{y}</option>)}</select><span className="sp-q-range" style={{fontSize:11,color:"#737373"}}>{(commissionQuarterLabel(spYear+'-Q'+spQ)||{range:''}).range}</span></div>}

    {/* Hero stats */}
    <Card style={{marginBottom:20,background:"linear-gradient(135deg,rgba(45,212,191,0.03),rgba(167,139,250,0.03))",border:"1px solid rgba(45,212,191,0.08)"}}>
      <div style={{marginBottom:16}}><div style={{fontSize:22,fontWeight:800,color:"#f0f0f0"}}>{isOverview?"Midwest Educational Furnishings":rep.name}</div><div style={{fontSize:13,color:"#9a9a9a"}}>{isOverview?"All team -- All territories":rep.territory+" -- "+rep.tier+(commRate>0?" -- "+pct(commRate*100)+" rate":"")}</div></div>
      <div style={{display:"flex",gap:10,flexWrap:"wrap"}}>
        {kpi("Pipeline",fmt(totalRev),"#2dd4bf")}
        {kpi("Won Revenue",fmt(wonRev),"#34d399")}
        {kpi("Avg Margin",pct(avgMargin),avgMargin>=30?"#34d399":"#fbbf24")}
        {kpi("Active",activeJobs.length,"#a78bfa")}
        {kpi("Quoting",quotingJobs.length,"#8b5cf6")}
        {kpi("Win Rate",winRate+"%",winRate>=70?"#34d399":"#fbbf24")}
        {!isOverview&&commRate>0&&kpi("Commission",fmt(rj.reduce((s,j)=>s+_commissionFor(j.id,commRate),0)),"#fbbf24")}
      </div>
    </Card>


    {/* CRM Tabs. Sales-role users do not see the Team tab -- they only see their own work. */}
    <div className="doc-tabs" style={{display:"flex",gap:0,marginBottom:20,background:"#111",borderRadius:10,padding:3,overflowX:"auto",WebkitOverflowScrolling:"touch"}}>
      {[["pipeline","Pipeline"],["activity","Activity Feed"],["tasks","Tasks"],["notes","Notes"],["team","Team"]].filter(([id])=>canSeeTeam||id!=="team").map(([id,label])=>
        <button key={id} onClick={()=>setCrmTab(id)} style={{padding:"10px 18px",borderRadius:8,border:"none",cursor:"pointer",background:crmTab===id?"#2dd4bf":"transparent",color:crmTab===id?"#000":"#737373",fontSize:13,fontWeight:crmTab===id?600:400,fontFamily:"inherit",whiteSpace:"nowrap",flexShrink:0}}>{label}</button>
      )}
    </div>


    {/* PIPELINE */}
    {crmTab==="pipeline"&&<>
      <div className="resp-grid-2" style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(280px,1fr))",gap:16,marginBottom:20}}>
        <Card><div style={{fontSize:15,fontWeight:700,color:"#f0f0f0",marginBottom:14}}>Pipeline by Phase</div>
          {["Quoting","In Progress","Invoiced","Complete"].map(phase=>{const pj=rj.filter(j=>j.phase===phase);const pRev=pj.reduce((s,j)=>s+getJobFinancials(j.id).totalRevenue,0);const maxRev=Math.max(...["Quoting","In Progress","Invoiced","Complete"].map(p=>rj.filter(j=>j.phase===p).reduce((s,j)=>s+getJobFinancials(j.id).totalRevenue,0)),1);return <div key={phase} style={{marginBottom:14}}><div style={{display:"flex",justifyContent:"space-between",marginBottom:4}}><span style={{fontSize:13,color:"#c4c4c4"}}>{phase} ({pj.length})</span><span style={{fontSize:13,fontWeight:700,color:statusColor(phase),fontFamily:"'JetBrains Mono',monospace"}}><AnimNum value={fmt(pRev)}/></span></div><div style={{height:6,background:"rgba(255,255,255,0.04)",borderRadius:3,overflow:"hidden"}}><div style={{height:"100%",width:(maxRev>0?(pRev/maxRev*100):0)+"%",background:statusColor(phase),borderRadius:3,transition:"width 0.8s ease-out"}}/></div></div>})}
        </Card>
        <Card><div style={{fontSize:15,fontWeight:700,color:"#f0f0f0",marginBottom:14}}>Pending Deliveries ({pendingItems.length})</div>
          {pendingItems.length===0?<div style={{fontSize:13,color:"#34d399",padding:"12px 0"}}>All deliveries complete</div>:pendingItems.slice(0,6).map(item=><div key={item.id} style={{display:"flex",justifyContent:"space-between",alignItems:"center",padding:"8px 0",borderBottom:"1px solid rgba(255,255,255,0.04)"}}><div style={{flex:1,minWidth:0}}><div style={{fontSize:12,color:"#c4c4c4",overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{item.description}</div><div style={{fontSize:11,color:"#737373"}}>{jobs.find(j=>j.id===item.jobId)?.name}</div></div><span style={{fontSize:12,color:"#fbbf24",fontFamily:"'JetBrains Mono',monospace",flexShrink:0}}>{fmtN(item.qtyOrdered-item.qtyReceived)} pending</span></div>)}
        </Card>
      </div>
      {/* Job cards */}
      <Card><div style={{fontSize:15,fontWeight:700,color:"#f0f0f0",marginBottom:14}}>{isOverview?"All Jobs":"Jobs for "+rep.name} ({rj.length})</div>
        {rj.sort((a,b)=>new Date(b.createdDate)-new Date(a.createdDate)).map(j=>{const f=getJobFinancials(j.id);const cust=customers.find(c=>c.id===j.customer);return <div key={j.id} onClick={()=>{setSelectedJob(j.id);setPage("jobs")}} className="hover-lift" style={{display:"flex",justifyContent:"space-between",alignItems:"center",padding:"14px 16px",background:"#0a0a0a",borderRadius:10,marginBottom:8,cursor:"pointer",border:"1px solid rgba(255,255,255,0.04)",transition:"all 0.2s",flexWrap:"wrap",gap:8}}>
          <div style={{flex:1,minWidth:200}}><div style={{fontSize:14,fontWeight:600,color:"#f0f0f0",marginBottom:4}}>{j.name}</div><div style={{display:"flex",gap:6,alignItems:"center",flexWrap:"wrap"}}><Badge label={j.phase} color={statusColor(j.phase)}/><Badge label={j.paymentStatus} color={statusColor(j.paymentStatus)}/><span style={{fontSize:12,color:"#9a9a9a"}}>{cust?.name}</span></div></div>
          <div style={{textAlign:"right"}}><div style={{fontSize:15,fontWeight:700,color:"#2dd4bf",fontFamily:"'JetBrains Mono',monospace"}}>{fmt(f.totalRevenue)}</div><div style={{fontSize:11,color:"#737373"}}>{f.margin.toFixed(0)}% margin</div></div>
        </div>})}
      </Card>
    </>}


    {/* ACTIVITY FEED */}
    {crmTab==="activity"&&<Card>
      <div style={{fontSize:15,fontWeight:700,color:"#f0f0f0",marginBottom:14}}>Activity Feed</div>
      {allActivities.length===0?<div style={{fontSize:13,color:"#737373",padding:"12px 0"}}>No activity recorded yet. Changes to jobs will appear here automatically.</div>:
      allActivities.map((a,i)=><div key={i} style={{display:"flex",gap:14,padding:"12px 0",borderBottom:"1px solid rgba(255,255,255,0.04)"}}>
        <div style={{width:10,height:10,borderRadius:"50%",background:a.type==="edit"?"#2dd4bf":"#a78bfa",marginTop:4,flexShrink:0}}/>
        <div style={{flex:1}}>
          <div style={{fontSize:13,color:"#e5e5e5",lineHeight:1.5}}>{a.fields?a.fields.map(f=>f.field+" changed to \""+String(f.to)+"\"").join(", "):a.type}</div>
          <div style={{fontSize:12,color:"#9a9a9a",marginTop:2}}>{a.jobName} -- {new Date(a.time).toLocaleDateString()} {new Date(a.time).toLocaleTimeString()}</div>{a.user&&<div style={{fontSize:11,color:"#2dd4bf",marginTop:2}}>{a.user}</div>}
        </div>
      </div>)}
    </Card>}


    {/* TASKS */}
    {crmTab==="tasks"&&<TasksKanban jobs={rj} allJobs={jobs} reps={reps} updateJob={updateJob} notify={notify} inputStyle={inputStyle} customSops={customSops} addSop={addSop} deleteSop={deleteSop} customers={customers} vendors={vendors} setPage={setPage} setSelectedJob={setSelectedJob}/>}


    {/* NOTES */}
    {crmTab==="notes"&&<NotesView customSops={customSops} addSop={addSop} deleteSop={deleteSop} jobs={rj} reps={reps} notify={notify} triggerPrint={triggerPrint}/>}


    {/* TEAM. Hidden entirely from sales-role users -- defense in depth even though
        the Team tab button is filtered out for them above. */}
    {crmTab==="team"&&!repDetail&&canSeeTeam&&<Card>
      <div style={{fontSize:15,fontWeight:700,color:"#f0f0f0",marginBottom:14}}>Team Directory</div>
      {reps.filter(r=>!r.id.includes("SEED_FLAG")&&isSalesRep(r)).map(r=>{const rJobs=spJobs.filter(j=>j.salesRep===r.id);const rv=rJobs.reduce((s,j)=>s+getJobFinancials(j.id).totalRevenue,0);const pRev=rJobs.filter(j=>j.paymentStatus==="paid").reduce((s,j)=>s+getJobFinancials(j.id).totalRevenue,0);const comm=rJobs.reduce((s,j)=>s+_commissionFor(j.id,r.commissionRate||0),0);const costTotal=rJobs.reduce((s,j)=>s+getJobFinancials(j.id).totalCost,0);const margin=rv>0?(1-costTotal/rv)*100:0;return <div key={r.id} onClick={()=>setRepDetail(r)} className="hover-lift" style={{display:"flex",alignItems:"center",gap:14,padding:"16px",background:"#0a0a0a",borderRadius:12,marginBottom:10,cursor:"pointer",border:"1px solid rgba(255,255,255,0.04)",transition:"all 0.2s"}}>
        <div style={{width:48,height:48,borderRadius:12,background:"linear-gradient(135deg,rgba(45,212,191,0.12),rgba(167,139,250,0.12))",display:"flex",alignItems:"center",justifyContent:"center",fontSize:18,fontWeight:800,color:"#2dd4bf",flexShrink:0}}>{r.name.split(" ").map(n=>n[0]).join("")}</div>
        <div style={{flex:1,minWidth:0}}><div style={{fontSize:15,fontWeight:600,color:"#f0f0f0"}}>{r.name}</div><div style={{fontSize:12,color:"#9a9a9a"}}>{r.territory} -- {r.tier} -- {rJobs.length} jobs</div></div>
        <div style={{display:"flex",gap:14,flexWrap:"wrap",flexShrink:0}}>
          <div style={{textAlign:"center"}}><div style={{fontSize:16,fontWeight:700,color:"#2dd4bf",fontFamily:"'JetBrains Mono',monospace"}}>{fmt(rv)}</div><div style={{fontSize:10,color:"#737373"}}>Pipeline</div></div>
          <div style={{textAlign:"center"}}><div style={{fontSize:16,fontWeight:700,color:margin>=30?"#34d399":"#fbbf24",fontFamily:"'JetBrains Mono',monospace"}}>{margin.toFixed(0)}%</div><div style={{fontSize:10,color:"#737373"}}>Margin</div></div>
          {r.commissionRate>0&&<div style={{textAlign:"center"}}><div style={{fontSize:16,fontWeight:700,color:"#fbbf24",fontFamily:"'JetBrains Mono',monospace"}}>{fmt(comm)}</div><div style={{fontSize:10,color:"#737373"}}>Comm</div></div>}
        </div>
      </div>})}
    </Card>}


    {/* REP PROFILE PAGE. Hidden from sales-role users. */}
    {crmTab==="team"&&repDetail&&canSeeTeam&&(()=>{
      const r=repDetail;const rJobs=jobs.filter(j=>j.salesRep===r.id);
      const rv=rJobs.reduce((s,j)=>s+getJobFinancials(j.id).totalRevenue,0);
      const costTotal=rJobs.reduce((s,j)=>s+getJobFinancials(j.id).totalCost,0);
      const margin=rv>0?(1-costTotal/rv)*100:0;
      const pRev=rJobs.filter(j=>j.paymentStatus==="paid").reduce((s,j)=>s+getJobFinancials(j.id).totalRevenue,0);
      const comm=rJobs.reduce((s,j)=>s+_commissionFor(j.id,r.commissionRate||0),0);const earnedComm=rJobs.filter(commissionEarned).reduce((s,j)=>s+_commissionFor(j.id,r.commissionRate||0),0);
      const custBreak={};rJobs.forEach(j=>{const c=customers.find(c=>c.id===j.customer);if(c)custBreak[c.name]=(custBreak[c.name]||0)+getJobFinancials(j.id).totalRevenue});
      const topCusts=Object.entries(custBreak).sort((a,b)=>b[1]-a[1]).slice(0,5);
      const activities=rJobs.flatMap(j=>(j.auditTrail||[]).map(a=>({...a,jobName:(jobNum?.(j.id)||"")+" "+j.name}))).sort((a,b)=>new Date(b.time)-new Date(a.time)).slice(0,15);
      return <>
        <div style={{display:"flex",alignItems:"center",gap:8,marginBottom:16}}>
          <span onClick={()=>setRepDetail(null)} style={{color:"#9a9a9a",cursor:"pointer",fontSize:14}} onMouseEnter={e=>e.currentTarget.style.color="#2dd4bf"} onMouseLeave={e=>e.currentTarget.style.color="#9a9a9a"}>Team</span>
          <span style={{color:"#525252"}}>/</span>
          <span style={{color:"#f0f0f0",fontWeight:600,fontSize:14}}>{r.name}</span>
        </div>
        <Card style={{marginBottom:20,background:"linear-gradient(135deg,rgba(45,212,191,0.04),rgba(167,139,250,0.04))",border:"1px solid rgba(45,212,191,0.1)"}}>
          <div style={{display:"flex",alignItems:"center",gap:16,flexWrap:"wrap"}}>
            <div style={{width:56,height:56,borderRadius:14,background:"linear-gradient(135deg,rgba(45,212,191,0.15),rgba(167,139,250,0.15))",display:"flex",alignItems:"center",justifyContent:"center",fontSize:22,fontWeight:800,color:"#2dd4bf",flexShrink:0}}>{r.name.split(" ").map(n=>n[0]).join("")}</div>
            <div style={{flex:1}}><div style={{fontSize:22,fontWeight:800,color:"#f0f0f0"}}>{r.name}</div><div style={{fontSize:13,color:"#9a9a9a"}}>{r.territory} -- {r.tier} -- {r.email}</div><div style={{fontSize:12,color:"#737373"}}>Commission rate: {(r.commissionRate*100).toFixed(1)}%</div></div>
          </div>
        </Card>
        <div className="resp-grid-4" style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(130px,1fr))",gap:12,marginBottom:20}}>
          {kpi("Pipeline",fmt(rv),"#2dd4bf")}
          {kpi("Won",fmt(pRev),"#34d399")}
          {kpi("Margin",margin.toFixed(1)+"%",margin>=30?"#34d399":"#fbbf24")}
          {kpi("Jobs",rJobs.length,"#a78bfa")}
          {r.commissionRate>0&&kpi("Total Comm",fmt(comm),"#fbbf24")}
          {r.commissionRate>0&&kpi("Earned",fmt(earnedComm),"#34d399")}
        </div>
        <div className="resp-grid-2" style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(280px,1fr))",gap:16,marginBottom:20}}>
          <Card><div style={{fontSize:15,fontWeight:700,color:"#f0f0f0",marginBottom:14}}>Jobs ({rJobs.length})</div>
            {rJobs.sort((a,b)=>new Date(b.createdDate)-new Date(a.createdDate)).map(j=>{const f=getJobFinancials(j.id);return <div key={j.id} onClick={()=>{setSelectedJob(j.id);setPage("jobs")}} style={{padding:"12px 14px",background:"#0a0a0a",borderRadius:10,marginBottom:8,cursor:"pointer",border:"1px solid rgba(255,255,255,0.04)"}}>
              <div style={{display:"flex",justifyContent:"space-between",marginBottom:4}}><span style={{fontSize:13,fontWeight:600,color:"#f0f0f0"}}><span style={{fontFamily:"'JetBrains Mono',monospace",color:"#525252",fontSize:10,marginRight:5}}>{jobNum?.(j.id)}</span>{j.name}</span><span style={{fontSize:13,fontWeight:700,color:"#2dd4bf",fontFamily:"'JetBrains Mono',monospace"}}>{fmt(f.totalRevenue)}</span></div>
              <div style={{display:"flex",gap:6}}><Badge label={j.phase} color={statusColor(j.phase)}/><Badge label={j.paymentStatus} color={statusColor(j.paymentStatus)}/></div>
            </div>})}
          </Card>
          <Card><div style={{fontSize:15,fontWeight:700,color:"#f0f0f0",marginBottom:14}}>Top Customers</div>
            {topCusts.length===0?<div style={{fontSize:13,color:"#737373"}}>No customer data yet.</div>:topCusts.map(([name,rev])=>{const mx=topCusts[0][1]||1;return <div key={name} style={{marginBottom:12}}>
              <div style={{display:"flex",justifyContent:"space-between",marginBottom:4}}><span style={{fontSize:13,color:"#c4c4c4"}}>{name}</span><span style={{fontSize:13,fontWeight:700,color:"#a78bfa",fontFamily:"'JetBrains Mono',monospace"}}>{fmt(rev)}</span></div>
              <div style={{height:4,background:"rgba(255,255,255,0.04)",borderRadius:2,overflow:"hidden"}}><div style={{height:"100%",width:(rev/mx*100)+"%",background:"linear-gradient(90deg,#a78bfa,#2dd4bf)",borderRadius:2}}/></div>
            </div>})}
          </Card>
        </div>
        {activities.length>0&&<Card><div style={{fontSize:15,fontWeight:700,color:"#f0f0f0",marginBottom:14}}>Recent Activity</div>
          {activities.map((a,i)=><div key={i} style={{display:"flex",gap:12,padding:"10px 0",borderBottom:"1px solid rgba(255,255,255,0.04)"}}>
            <div style={{width:8,height:8,borderRadius:"50%",background:"#2dd4bf",marginTop:4,flexShrink:0}}/>
            <div><div style={{fontSize:12,color:"#c4c4c4"}}>{a.fields?a.fields.map(f=>f.field+" updated").join(", "):a.type}</div><div style={{fontSize:11,color:"#737373"}}>{a.jobName} -- {new Date(a.time).toLocaleDateString()}{a.user?" - "+a.user:""}</div></div>
          </div>)}
        </Card>}
      </>
    })()}


    </div>;
}


// ===============================================================
// MIDWEST BRAIN
// ===============================================================


// ===============================================================
// CUSTOMER 360 - Full Customer Profile
// ===============================================================
function Customer360Page({jobs,lineItems,vendors,customers,reps,getJobFinancials,getJobItems,setPage,setSelectedJob,notify,updateCustomer,jobNum,customSops,addSop,deleteSop,setFocusSopId}){
  const custId=window._viewCustId||customers[0]?.id;
  const cust=customers.find(c=>c.id===custId);
  if(!cust) return <div style={{animation:"fadeUp 0.4s"}}><Header title="Customer Profile" sub="Select a customer from the Directory"/><Card style={{textAlign:"center",padding:40}}><div style={{color:"#737373",fontSize:14}}>No customer selected. Go to Directory and click a customer name.</div></Card></div>;


  const custJobs=jobs.filter(j=>j.customer===custId);
  const totalSpend=custJobs.reduce((s,j)=>s+getJobFinancials(j.id).totalRevenue,0);
  const totalCost=custJobs.reduce((s,j)=>s+getJobFinancials(j.id).totalCost,0);
  const avgMargin=totalSpend>0?(1-totalCost/totalSpend)*100:0;
  const avgJobSize=custJobs.length>0?totalSpend/custJobs.length:0;
  const paidJobs=custJobs.filter(j=>j.paymentStatus==="paid");
  const paymentScore=custJobs.length>0?Math.round(paidJobs.length/Math.max(custJobs.filter(j=>j.phase!=="Quoting").length,1)*100):0;
  const totalItems=custJobs.reduce((s,j)=>s+getJobItems(j.id).length,0);
  const totalOrdered=custJobs.reduce((s,j)=>s+getJobItems(j.id).reduce((a,i)=>a+i.qtyOrdered,0),0);
  const totalReceived=custJobs.reduce((s,j)=>s+getJobItems(j.id).reduce((a,i)=>a+i.qtyReceived,0),0);
  const vendorSpend={};
  custJobs.forEach(j=>{getJobItems(j.id).forEach(i=>{const v=vendors.find(v=>v.id===i.vendor);if(v){vendorSpend[v.name]=(vendorSpend[v.name]||0)+i.unitCost*i.qtyOrdered}})});
  const topVendors=Object.entries(vendorSpend).sort((a,b)=>b[1]-a[1]).slice(0,6);
  const allActivities=custJobs.flatMap(j=>(j.auditTrail||[]).map(a=>({...a,jobName:(jobNum?.(j.id)||"")+" "+j.name,jobId:j.id}))).sort((a,b)=>new Date(b.time)-new Date(a.time)).slice(0,20);
  const [editing,setEditing]=useState(false);
  const [editForm,setEditForm]=useState({...cust});


  const kpiStyle={textAlign:"center",padding:"18px 14px",background:"#0a0a0a",borderRadius:12,border:"1px solid rgba(255,255,255,0.04)"};
  const kpiVal=(v,c)=>({fontSize:28,fontWeight:800,color:c||"#f0f0f0",fontFamily:"'JetBrains Mono',monospace",letterSpacing:-1,lineHeight:1.1,marginBottom:4});
  const kpiLabel={fontSize:12,color:"#9a9a9a",fontWeight:500,letterSpacing:0.5};


  return <div style={{animation:"fadeUp 0.4s"}}>
    <div style={{display:"flex",alignItems:"center",gap:8,marginBottom:20}}>
      <span onClick={()=>setPage("directory")} style={{color:"#9a9a9a",cursor:"pointer",fontSize:14,transition:"color 0.15s"}} onMouseEnter={e=>e.currentTarget.style.color="#2dd4bf"} onMouseLeave={e=>e.currentTarget.style.color="#9a9a9a"}>Directory</span>
      <span style={{color:"#525252",fontSize:14}}>/</span>
      <span style={{color:"#f0f0f0",fontSize:14,fontWeight:600}}>{cust.name}</span>
    </div>


    <Card style={{marginBottom:28,background:"linear-gradient(135deg,rgba(45,212,191,0.04),rgba(167,139,250,0.04))",border:"1px solid rgba(45,212,191,0.12)"}}>
      <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",flexWrap:"wrap",gap:16}}>
        <div>
          <div style={{fontSize:28,fontWeight:800,color:"#f0f0f0",marginBottom:8,letterSpacing:-0.5}}>{cust.name}</div>
          <div style={{fontSize:14,color:"#c4c4c4",marginBottom:4}}>{cust.contact}{cust.email?" | "+cust.email:""}{cust.phone?" | "+cust.phone:""}</div>
          <div style={{fontSize:13,color:"#9a9a9a"}}>{cust.type}{cust.address?" | "+cust.address:""}</div>
        </div>
        <Btn v="secondary" onClick={()=>{setEditing(!editing);setEditForm({...cust})}}><I n="edit" s={14}/> Edit</Btn>
      </div>
    </Card>


    {editing&&<Card style={{marginBottom:20,border:"1px solid #2dd4bf30"}}><div style={{fontSize:15,fontWeight:700,marginBottom:14,color:"#2dd4bf"}}>Edit Customer</div>
      <div className="resp-grid-4" style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(180px,1fr))",gap:12,marginBottom:14}}>
        <div><label style={{fontSize:12,color:"#9a9a9a",display:"block",marginBottom:4}}>Name</label><input value={editForm.name} onChange={e=>setEditForm({...editForm,name:e.target.value})} style={inputStyle}/></div>
        <div><label style={{fontSize:12,color:"#9a9a9a",display:"block",marginBottom:4}}>Contact</label><input value={editForm.contact||""} onChange={e=>setEditForm({...editForm,contact:e.target.value})} style={inputStyle}/></div>
        <div><label style={{fontSize:12,color:"#9a9a9a",display:"block",marginBottom:4}}>Email</label><input value={editForm.email||""} onChange={e=>setEditForm({...editForm,email:e.target.value})} style={inputStyle}/></div>
        <div><label style={{fontSize:12,color:"#9a9a9a",display:"block",marginBottom:4}}>Phone</label><input value={editForm.phone||""} onChange={e=>setEditForm({...editForm,phone:e.target.value})} style={inputStyle}/></div>
      </div>
      <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(180px,1fr))",gap:12,marginBottom:14}}>
        <div><label style={{fontSize:12,color:"#9a9a9a",display:"block",marginBottom:4}}>Type</label><select value={editForm.type||""} onChange={e=>setEditForm({...editForm,type:e.target.value})} style={inputStyle}>{customerTypeOptions(editForm.type).map(t=><option key={t}>{t}</option>)}</select></div>
        <div><label style={{fontSize:12,color:"#9a9a9a",display:"block",marginBottom:4}}>Address</label><input value={editForm.address||""} onChange={e=>setEditForm({...editForm,address:e.target.value})} style={inputStyle}/></div>
      </div>
      <div style={{display:"flex",gap:8}}><Btn onClick={()=>{updateCustomer(custId,editForm);setEditing(false);notify("Customer updated")}}>Save</Btn><Btn v="secondary" onClick={()=>setEditing(false)}>Cancel</Btn></div>
    </Card>}


    <div className="resp-grid-4" style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(130px,1fr))",gap:14,marginBottom:28}}>
      <div style={kpiStyle}><div style={kpiVal(0,"#2dd4bf")}>{fmt(totalSpend)}</div><div style={kpiLabel}>Lifetime Spend</div></div>
      <div style={kpiStyle}><div style={kpiVal(0,"#a78bfa")}>{custJobs.length}</div><div style={kpiLabel}>Total Jobs</div></div>
      <div style={kpiStyle}><div style={kpiVal(0,"#34d399")}>{fmt(avgJobSize)}</div><div style={kpiLabel}>Avg Job Size</div></div>
      <div style={kpiStyle}><div style={kpiVal(0,avgMargin>=30?"#34d399":avgMargin>=20?"#fbbf24":"#f87171")}>{avgMargin.toFixed(1)}%</div><div style={kpiLabel}>Avg Margin</div></div>
      <div style={kpiStyle}><div style={kpiVal(0,paymentScore>=80?"#34d399":paymentScore>=50?"#fbbf24":"#f87171")}>{paymentScore}%</div><div style={{...kpiLabel}}>{paidJobs.length} of {custJobs.filter(j=>j.phase!=="Quoting").length} paid</div></div>
      <div style={kpiStyle}><div style={kpiVal(0,"#e5e5e5")}>{totalItems}</div><div style={kpiLabel}>Line Items</div></div>
    </div>


    <div className="resp-grid-2" style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(300px,1fr))",gap:20,marginBottom:28}}>
      <Card><div style={{fontSize:15,fontWeight:700,color:"#f0f0f0",marginBottom:14}}>Jobs ({custJobs.length})</div>
        {custJobs.length===0?<div style={{fontSize:13,color:"#737373",padding:"12px 0"}}>No jobs yet for this customer.</div>:
        custJobs.sort((a,b)=>new Date(b.createdDate)-new Date(a.createdDate)).map(j=>{
          const f=getJobFinancials(j.id);
          return <div key={j.id} onClick={()=>{setSelectedJob(j.id);setPage("jobs")}} className="hover-lift" style={{padding:"14px 16px",background:"#0a0a0a",borderRadius:10,cursor:"pointer",marginBottom:10,border:"1px solid rgba(255,255,255,0.04)",transition:"all 0.2s"}}>
            <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:6}}>
              <span style={{fontSize:14,fontWeight:600,color:"#f0f0f0"}}><span style={{fontFamily:"'JetBrains Mono',monospace",color:"#525252",fontSize:11,marginRight:6}}>{jobNum(j.id)}</span>{j.name}</span>
              <span style={{fontSize:14,fontWeight:700,color:"#2dd4bf",fontFamily:"'JetBrains Mono',monospace"}}>{fmt(f.totalRevenue)}</span>
            </div>
            <div style={{display:"flex",gap:6,alignItems:"center"}}>
              <Badge label={j.phase} color={statusColor(j.phase)}/>
              <Badge label={j.paymentStatus} color={statusColor(j.paymentStatus)}/>
              <span style={{fontSize:12,color:"#9a9a9a",marginLeft:"auto"}}>{j.createdDate}</span>
            </div>
          </div>
        })}
      </Card>
      <Card><div style={{fontSize:15,fontWeight:700,color:"#f0f0f0",marginBottom:14}}>Customer Spend Breakdown</div>
        {topVendors.length===0?<div style={{fontSize:13,color:"#737373",padding:"12px 0"}}>No vendor data yet.</div>:
        topVendors.map(([name,spend])=>{
          const max=topVendors[0][1]||1;
          return <div key={name} style={{marginBottom:14}}>
            <div style={{display:"flex",justifyContent:"space-between",marginBottom:6}}>
              <span style={{fontSize:13,color:"#c4c4c4"}}>{name}</span>
              <span style={{fontSize:13,fontWeight:700,color:"#a78bfa",fontFamily:"'JetBrains Mono',monospace"}}>{fmt(spend)}</span>
            </div>
            <div style={{height:5,background:"rgba(255,255,255,0.04)",borderRadius:3,overflow:"hidden"}}>
              <div style={{height:"100%",width:(spend/max*100)+"%",background:"linear-gradient(90deg,#a78bfa,#2dd4bf)",borderRadius:3}}/>
            </div>
          </div>
        })}
      </Card>
    </div>


    {totalOrdered>0&&<Card style={{marginBottom:28}}>
      <div style={{fontSize:15,fontWeight:700,color:"#f0f0f0",marginBottom:16}}>Delivery Progress</div>
      <div className="resp-grid-3" style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(140px,1fr))",gap:16,marginBottom:20,textAlign:"center"}}>
        <div><div style={{fontSize:32,fontWeight:800,color:"#2dd4bf",fontFamily:"'JetBrains Mono',monospace"}}>{totalOrdered>0?Math.round(totalReceived/totalOrdered*100):0}%</div><div style={{fontSize:13,color:"#9a9a9a"}}>Received</div></div>
        <div><div style={{fontSize:32,fontWeight:800,color:"#fbbf24",fontFamily:"'JetBrains Mono',monospace"}}>{(totalOrdered-totalReceived).toLocaleString()}</div><div style={{fontSize:13,color:"#9a9a9a"}}>Pending</div></div>
        <div><div style={{fontSize:32,fontWeight:800,color:"#a78bfa",fontFamily:"'JetBrains Mono',monospace"}}>{totalOrdered.toLocaleString()}</div><div style={{fontSize:13,color:"#9a9a9a"}}>Total Units</div></div>
      </div>
      <div style={{height:10,background:"rgba(255,255,255,0.04)",borderRadius:5,overflow:"hidden"}}>
        <div style={{height:"100%",width:(totalReceived/totalOrdered*100)+"%",background:"linear-gradient(90deg,#2dd4bf,#34d399)",borderRadius:5,transition:"width 1.5s ease"}}/>
      </div>
    </Card>}


    <LinkedItemsPanel kind="customer" id={cust.id} name={cust.name} customSops={customSops} addSop={addSop} deleteSop={deleteSop} notify={notify} setPage={setPage} setSelectedJob={setSelectedJob} setFocusSopId={setFocusSopId} style={{marginBottom:16}}/>


    <Card><div style={{fontSize:15,fontWeight:700,color:"#f0f0f0",marginBottom:14}}>Activity Timeline</div>
      {allActivities.length===0?<div style={{fontSize:13,color:"#737373",padding:"12px 0"}}>No activity recorded yet. Changes to jobs will appear here.</div>:
      allActivities.map((a,i)=><div key={i} style={{display:"flex",gap:14,padding:"12px 0",borderBottom:"1px solid rgba(255,255,255,0.04)"}}>
        <div style={{width:10,height:10,borderRadius:"50%",background:a.type==="edit"?"#2dd4bf":"#a78bfa",marginTop:4,flexShrink:0}}/>
        <div style={{flex:1}}>
          <div style={{fontSize:13,color:"#e5e5e5",lineHeight:1.5}}>{a.fields?a.fields.map(f=>f.field+" changed from \""+String(f.from||"empty")+"\" to \""+String(f.to)+"\"").join(", "):a.type}</div>
          <div style={{fontSize:12,color:"#9a9a9a",marginTop:2}}>{a.jobName} | {new Date(a.time).toLocaleDateString()} {new Date(a.time).toLocaleTimeString()}</div>{a.user&&<div style={{fontSize:11,color:"#2dd4bf",marginTop:2}}>{a.user}</div>}
        </div>
      </div>)}
    </Card>
  </div>;
}




// ===============================================================
// VENDOR 360 -- Full profile page mirroring Customer360Page
// ===============================================================
function Vendor360Page({jobs,lineItems,vendors,customers,reps,getJobFinancials,getJobItems,setPage,setSelectedJob,notify,updateVendor,jobNum,customSops,addSop,deleteSop,setFocusSopId,changeVendorCatalog}){
  const vendorId=window._viewVendorId||vendors[0]?.id;
  const vend=vendors.find(v=>v.id===vendorId);
  if(!vend) return <div style={{animation:"fadeUp 0.4s"}}><Header title="Vendor Profile" sub="Select a vendor from the Directory"/><Card style={{textAlign:"center",padding:40}}><div style={{color:"#737373",fontSize:14}}>No vendor selected. Go to Directory and click a vendor name.</div></Card></div>;


  // Spend = OUR cost spent with this vendor (unitCost * qtyOrdered).
  // Revenue = what WE charged customers for this vendor's items (unitPrice * qtyOrdered).
  // Margin = (revenue - spend) / revenue.
  const vItems=lineItems.filter(i=>i.vendor===vendorId);
  const jobIdSet=new Set(vItems.map(i=>i.jobId));
  const vJobs=jobs.filter(j=>jobIdSet.has(j.id));
  const totalSpend=vItems.reduce((s,i)=>s+(i.unitCost||0)*(i.qtyOrdered||0),0);
  const totalRevenue=vItems.reduce((s,i)=>s+(i.unitPrice||0)*(i.qtyOrdered||0),0);
  const avgMargin=totalRevenue>0?(1-totalSpend/totalRevenue)*100:0;
  const avgJobSize=vJobs.length>0?totalSpend/vJobs.length:0;
  const paidJobs=vJobs.filter(j=>j.paymentStatus==="paid");
  const paymentScore=vJobs.length>0?Math.round(paidJobs.length/Math.max(vJobs.filter(j=>j.phase!=="Quoting").length,1)*100):0;
  const totalItems=vItems.length;
  const totalOrdered=vItems.reduce((s,i)=>s+(i.qtyOrdered||0),0);
  const totalReceived=vItems.reduce((s,i)=>s+(i.qtyReceived||0),0);
  // Top customers by spend on this vendor's items
  const customerSpend={};
  vItems.forEach(i=>{const j=jobs.find(jj=>jj.id===i.jobId);if(!j)return;const c=customers.find(cc=>cc.id===j.customer);if(c){customerSpend[c.name]=(customerSpend[c.name]||0)+(i.unitCost||0)*(i.qtyOrdered||0)}});
  const topCustomers=Object.entries(customerSpend).sort((a,b)=>b[1]-a[1]).slice(0,6);
  const allActivities=vJobs.flatMap(j=>(j.auditTrail||[]).map(a=>({...a,jobName:(jobNum?.(j.id)||"")+" "+j.name,jobId:j.id}))).sort((a,b)=>new Date(b.time)-new Date(a.time)).slice(0,20);
  const [editing,setEditing]=useState(false);
  const [editForm,setEditForm]=useState({...vend});


  const kpiStyle={textAlign:"center",padding:"18px 14px",background:"#0a0a0a",borderRadius:12,border:"1px solid rgba(255,255,255,0.04)"};
  const kpiVal=(v,c)=>({fontSize:28,fontWeight:800,color:c||"#f0f0f0",fontFamily:"'JetBrains Mono',monospace",letterSpacing:-1,lineHeight:1.1,marginBottom:4});
  const kpiLabel={fontSize:12,color:"#9a9a9a",fontWeight:500,letterSpacing:0.5};


  return <div style={{animation:"fadeUp 0.4s"}}>
    <div style={{display:"flex",alignItems:"center",gap:8,marginBottom:20}}>
      <span onClick={()=>setPage("directory")} style={{color:"#9a9a9a",cursor:"pointer",fontSize:14,transition:"color 0.15s"}} onMouseEnter={e=>e.currentTarget.style.color="#2dd4bf"} onMouseLeave={e=>e.currentTarget.style.color="#9a9a9a"}>Directory</span>
      <span style={{color:"#525252",fontSize:14}}>/</span>
      <span style={{color:"#f0f0f0",fontSize:14,fontWeight:600}}>{vend.name}</span>
    </div>


    <Card style={{marginBottom:28,background:"linear-gradient(135deg,rgba(45,212,191,0.04),rgba(167,139,250,0.04))",border:"1px solid rgba(45,212,191,0.12)"}}>
      <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",flexWrap:"wrap",gap:16}}>
        <div>
          <div style={{fontSize:28,fontWeight:800,color:"#f0f0f0",marginBottom:8,letterSpacing:-0.5}}>{vend.name}</div>
          <div style={{fontSize:14,color:"#c4c4c4",marginBottom:4}}>{vend.contact}{vend.email?" | "+vend.email:""}{vend.phone?" | "+vend.phone:""}</div>
          <div style={{fontSize:13,color:"#9a9a9a"}}>{vend.category||"--"}{vend.address?" | "+vend.address:""}{vend.discountRate?" | Discount: "+((vend.discountType==="reciprocal"&&vend.reciprocalTiers)?vend.reciprocalTiers:((vend.discountRate*100).toFixed(0)+"%")):""}</div>
        </div>
        <Btn v="secondary" onClick={()=>{setEditing(!editing);setEditForm({...vend})}}><I n="edit" s={14}/> Edit</Btn>
      </div>
    </Card>


    {editing&&<Card style={{marginBottom:20,border:"1px solid #2dd4bf30"}}><div style={{fontSize:15,fontWeight:700,marginBottom:14,color:"#2dd4bf"}}>Edit Vendor</div>
      <div className="resp-grid-4" style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(180px,1fr))",gap:12,marginBottom:14}}>
        <div><label style={{fontSize:12,color:"#9a9a9a",display:"block",marginBottom:4}}>Name</label><input value={editForm.name} onChange={e=>setEditForm({...editForm,name:e.target.value})} style={inputStyle}/></div>
        <div><label style={{fontSize:12,color:"#9a9a9a",display:"block",marginBottom:4}}>Contact</label><input value={editForm.contact||""} onChange={e=>setEditForm({...editForm,contact:e.target.value})} style={inputStyle}/></div>
        <div><label style={{fontSize:12,color:"#9a9a9a",display:"block",marginBottom:4}}>Email</label><input value={editForm.email||""} onChange={e=>setEditForm({...editForm,email:e.target.value})} style={inputStyle}/></div>
        <div><label style={{fontSize:12,color:"#9a9a9a",display:"block",marginBottom:4}}>Phone</label><input value={editForm.phone||""} onChange={e=>setEditForm({...editForm,phone:e.target.value})} style={inputStyle}/></div>
      </div>
      <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(180px,1fr))",gap:12,marginBottom:14}}>
        <div><label style={{fontSize:12,color:"#9a9a9a",display:"block",marginBottom:4}}>Category</label><input value={editForm.category||""} onChange={e=>setEditForm({...editForm,category:e.target.value})} style={inputStyle}/></div>
        <div><label style={{fontSize:12,color:"#9a9a9a",display:"block",marginBottom:4}}>Address</label><input value={editForm.address||""} onChange={e=>setEditForm({...editForm,address:e.target.value})} style={inputStyle}/></div>
      </div>
      <div style={{display:"flex",gap:8}}><Btn onClick={()=>{updateVendor(vendorId,editForm);setEditing(false);notify("Vendor updated")}}>Save</Btn><Btn v="secondary" onClick={()=>setEditing(false)}>Cancel</Btn></div>
    </Card>}

    <VendorCatalogPanel key={vend.id} vendor={vend} customSops={customSops} setPage={setPage} addSop={addSop} notify={notify} changeVendorCatalog={changeVendorCatalog}/>


    <div className="resp-grid-4" style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(130px,1fr))",gap:14,marginBottom:28}}>
      <div style={kpiStyle}><div style={kpiVal(0,"#2dd4bf")}>{fmt(totalSpend)}</div><div style={kpiLabel}>Lifetime Spend</div></div>
      <div style={kpiStyle}><div style={kpiVal(0,"#a78bfa")}>{vJobs.length}</div><div style={kpiLabel}>Total Jobs</div></div>
      <div style={kpiStyle}><div style={kpiVal(0,"#34d399")}>{fmt(avgJobSize)}</div><div style={kpiLabel}>Avg Job Size</div></div>
      <div style={kpiStyle}><div style={kpiVal(0,avgMargin>=30?"#34d399":avgMargin>=20?"#fbbf24":"#f87171")}>{avgMargin.toFixed(1)}%</div><div style={kpiLabel}>Avg Margin</div></div>
      <div style={kpiStyle}><div style={kpiVal(0,paymentScore>=80?"#34d399":paymentScore>=50?"#fbbf24":"#f87171")}>{paymentScore}%</div><div style={{...kpiLabel}}>{paidJobs.length} of {vJobs.filter(j=>j.phase!=="Quoting").length} paid</div></div>
      <div style={kpiStyle}><div style={kpiVal(0,"#e5e5e5")}>{totalItems}</div><div style={kpiLabel}>Line Items</div></div>
    </div>


    <div className="resp-grid-2" style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(300px,1fr))",gap:20,marginBottom:28}}>
      <Card><div style={{fontSize:15,fontWeight:700,color:"#f0f0f0",marginBottom:14}}>Jobs ({vJobs.length})</div>
        {vJobs.length===0?<div style={{fontSize:13,color:"#737373",padding:"12px 0"}}>No jobs yet for this vendor.</div>:
        vJobs.sort((a,b)=>new Date(b.createdDate)-new Date(a.createdDate)).map(j=>{
          const f=getJobFinancials(j.id);
          const jSpend=vItems.filter(i=>i.jobId===j.id).reduce((s,i)=>s+(i.unitCost||0)*(i.qtyOrdered||0),0);
          return <div key={j.id} onClick={()=>{setSelectedJob(j.id);setPage("jobs")}} className="hover-lift" style={{padding:"14px 16px",background:"#0a0a0a",borderRadius:10,cursor:"pointer",marginBottom:10,border:"1px solid rgba(255,255,255,0.04)",transition:"all 0.2s"}}>
            <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:6}}>
              <span style={{fontSize:14,fontWeight:600,color:"#f0f0f0"}}><span style={{fontFamily:"'JetBrains Mono',monospace",color:"#525252",fontSize:11,marginRight:6}}>{jobNum(j.id)}</span>{j.name}</span>
              <span style={{fontSize:14,fontWeight:700,color:"#2dd4bf",fontFamily:"'JetBrains Mono',monospace"}}>{fmt(jSpend)}</span>
            </div>
            <div style={{display:"flex",gap:6,alignItems:"center"}}>
              <Badge label={j.phase} color={statusColor(j.phase)}/>
              <Badge label={j.paymentStatus} color={statusColor(j.paymentStatus)}/>
              <span style={{fontSize:12,color:"#9a9a9a",marginLeft:"auto"}}>{j.createdDate}</span>
            </div>
          </div>
        })}
      </Card>
      <Card><div style={{fontSize:15,fontWeight:700,color:"#f0f0f0",marginBottom:14}}>Vendor Spend Breakdown</div>
        {topCustomers.length===0?<div style={{fontSize:13,color:"#737373",padding:"12px 0"}}>No customer data yet.</div>:
        topCustomers.map(([name,spend])=>{
          const max=topCustomers[0][1]||1;
          return <div key={name} style={{marginBottom:14}}>
            <div style={{display:"flex",justifyContent:"space-between",marginBottom:6}}>
              <span style={{fontSize:13,color:"#c4c4c4"}}>{name}</span>
              <span style={{fontSize:13,fontWeight:700,color:"#a78bfa",fontFamily:"'JetBrains Mono',monospace"}}>{fmt(spend)}</span>
            </div>
            <div style={{height:5,background:"rgba(255,255,255,0.04)",borderRadius:3,overflow:"hidden"}}>
              <div style={{height:"100%",width:(spend/max*100)+"%",background:"linear-gradient(90deg,#a78bfa,#2dd4bf)",borderRadius:3}}/>
            </div>
          </div>
        })}
      </Card>
    </div>


    {totalOrdered>0&&<Card style={{marginBottom:28}}>
      <div style={{fontSize:15,fontWeight:700,color:"#f0f0f0",marginBottom:16}}>Delivery Progress</div>
      <div className="resp-grid-3" style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(140px,1fr))",gap:16,marginBottom:20,textAlign:"center"}}>
        <div><div style={{fontSize:32,fontWeight:800,color:"#2dd4bf",fontFamily:"'JetBrains Mono',monospace"}}>{totalOrdered>0?Math.round(totalReceived/totalOrdered*100):0}%</div><div style={{fontSize:13,color:"#9a9a9a"}}>Received</div></div>
        <div><div style={{fontSize:32,fontWeight:800,color:"#fbbf24",fontFamily:"'JetBrains Mono',monospace"}}>{(totalOrdered-totalReceived).toLocaleString()}</div><div style={{fontSize:13,color:"#9a9a9a"}}>Pending</div></div>
        <div><div style={{fontSize:32,fontWeight:800,color:"#a78bfa",fontFamily:"'JetBrains Mono',monospace"}}>{totalOrdered.toLocaleString()}</div><div style={{fontSize:13,color:"#9a9a9a"}}>Total Units</div></div>
      </div>
      <div style={{height:10,background:"rgba(255,255,255,0.04)",borderRadius:5,overflow:"hidden"}}>
        <div style={{height:"100%",width:(totalReceived/totalOrdered*100)+"%",background:"linear-gradient(90deg,#2dd4bf,#34d399)",borderRadius:5,transition:"width 1.5s ease"}}/>
      </div>
    </Card>}


    <LinkedItemsPanel kind="vendor" id={vend.id} name={vend.name} customSops={customSops} addSop={addSop} deleteSop={deleteSop} notify={notify} setPage={setPage} setSelectedJob={setSelectedJob} setFocusSopId={setFocusSopId} style={{marginBottom:16}}/>


    <Card><div style={{fontSize:15,fontWeight:700,color:"#f0f0f0",marginBottom:14}}>Activity Timeline</div>
      {allActivities.length===0?<div style={{fontSize:13,color:"#737373",padding:"12px 0"}}>No activity recorded yet. Changes to jobs will appear here.</div>:
      allActivities.map((a,i)=><div key={i} style={{display:"flex",gap:14,padding:"12px 0",borderBottom:"1px solid rgba(255,255,255,0.04)"}}>
        <div style={{width:10,height:10,borderRadius:"50%",background:a.type==="edit"?"#2dd4bf":"#a78bfa",marginTop:4,flexShrink:0}}/>
        <div style={{flex:1}}>
          <div style={{fontSize:13,color:"#e5e5e5",lineHeight:1.5}}>{a.fields?a.fields.map(f=>f.field+" changed from \""+String(f.from||"empty")+"\" to \""+String(f.to)+"\"").join(", "):a.type}</div>
          <div style={{fontSize:12,color:"#9a9a9a",marginTop:2}}>{a.jobName} | {new Date(a.time).toLocaleDateString()} {new Date(a.time).toLocaleTimeString()}</div>{a.user&&<div style={{fontSize:11,color:"#2dd4bf",marginTop:2}}>{a.user}</div>}
        </div>
      </div>)}
    </Card>
  </div>;
}




// ===============================================================
// VENDOR CATALOGUE (Vendor page): the vendor's whole catalogue, searchable. A `VendorCatalog` row in
// sops links the file to the vendor (see src/vendorCatalog.js). Shows nothing for a vendor with no catalogue.
// ===============================================================
// ===============================================================
// VENDOR CATALOGUE UPLOAD (Directory, vendor page and the Brain share this)
// ===============================================================
// Reads the PDF in the browser (no size limit that matters: 150 MB and more work), saves the structured
// catalogue, a picture of every page and the PDF itself in pieces, then links it to the vendor.
// A link instead of a file: the server downloads the PDF (any size) and it is read the same way. A link to a
// web page comes back as {links} (the PDFs found on that page) for the user to pick from.
async function runCatalogIngest({file,url,vendor,title,edition,hasPrices,onProgress,isCancelled,addSop}){
  let dl=null;
  if(!file&&url){
    dl=await ciFromLink({url,vendor,onProgress,isCancelled});
    if(dl.links&&dl.links.length===1)dl=await ciFromLink({url:dl.links[0].url,vendor,onProgress,isCancelled});
    if(dl.links)return dl;
    file=dl.file;
  }
  try{
    const out=await ciIngest({file,vendor,title,edition,hasPrices,sourceUrl:dl?dl.sourceUrl:'',onProgress,isCancelled,deps:{upload:(p,b)=>db.uploadFile('vendor-invoices',p,b),publicUrl:(p)=>db.getPublicUrl('vendor-invoices',p),aiProducts:ciAiProducts()}});
    if(isCancelled?.())throw new Error('Cancelled.');
    await addSop({id:out.id,title:out.rec.title,cat:'VendorCatalog',icon:'book',content:JSON.stringify(out.rec),custom:true});
    vcReset();
    return out;
  }finally{if(dl)ciClearDownload({vendor,token:dl.token,pieces:dl.pieces})}
}
const linkTitle=(u)=>{try{const t=decodeURIComponent(new URL(String(u).trim()).pathname.split('/').pop()||'');return /\.pdf$/i.test(t)?t.replace(/\.pdf$/i,'').replace(/[_+]+/g,' ').trim():''}catch{return ''}};
function CatalogUploadDialog({vendor,customSops,addSop,notify,setPage,onClose}){
  const [file,setFile]=useState(null);
  const [link,setLink]=useState('');
  const [choices,setChoices]=useState(null);
  const [title,setTitle]=useState('');
  const [titleTouched,setTitleTouched]=useState(false);
  const [edition,setEdition]=useState('');
  const [prices,setPrices]=useState('auto');
  const [busy,setBusy]=useState(false);
  const [prog,setProg]=useState(null);
  const [res,setRes]=useState(null);
  const [err,setErr]=useState('');
  const stopRef=useRef(false);
  const uploadBusyRef=useRef(false);
  const pickRef=useRef(null);
  const mono="'JetBrains Mono',monospace";
  const existing=catalogsForVendor(customSops,vendor.id);
  const pick=(f)=>{if(!f)return;setFile(f);setLink('');setChoices(null);setErr('');setRes(null);if(!titleTouched)setTitle(f.name.replace(/\.pdf$/i,''))};
  const typeLink=(v)=>{setLink(v);setChoices(null);setErr('');if(v.trim())setFile(null);const t=linkTitle(v);if(!titleTouched&&t)setTitle(t)};
  const pct=!prog?0:prog.stage==='download'?Math.round((prog.done/Math.max(1,prog.total))*10):prog.stage==='pages'?10+Math.round((prog.done/Math.max(1,prog.total))*70):({reading:10,structure:81,products:Math.round(82+(prog.done/Math.max(1,prog.total))*5),saving:88,pdf:94,done:100})[prog.stage]||0;
  const go=async(useLink,useTitle)=>{
    const ln=String(useLink||link).trim();
    const ttl=useTitle==null?title:useTitle;
    if(uploadBusyRef.current||(!file&&!ln))return;
    let ed;try{ed=ciEdition(edition)}catch(e){setErr(e.message);return}
    uploadBusyRef.current=true;
    setErr('');setRes(null);setChoices(null);setBusy(true);stopRef.current=false;setProg({stage:file?'reading':'download',done:0,total:1,message:'Starting...'});
    try{
      const out=await runCatalogIngest({file:file||null,url:file?'':ln,vendor,title:ttl,edition:ed,hasPrices:prices,addSop,onProgress:setProg,isCancelled:()=>stopRef.current});
      if(out.links){setChoices(out);if(useLink)setLink(ln)}
      else{setRes(out);notify('Catalogue loaded for '+vendor.name)}
    }catch(e){setErr(String((e&&e.message)||e))}
    uploadBusyRef.current=false;setBusy(false);
  };
  const row={display:"flex",flexDirection:"column",gap:4,marginBottom:12};
  const lab={fontSize:11,color:"#737373",fontWeight:600,textTransform:"uppercase",letterSpacing:0.5};
  return <div onClick={()=>{if(!busy)onClose()}} style={{position:"fixed",inset:0,zIndex:1200,background:"rgba(0,0,0,0.78)",display:"flex",alignItems:"center",justifyContent:"center",padding:16}}>
    <div onClick={e=>e.stopPropagation()} style={{width:"min(580px,94vw)",maxHeight:"92vh",overflowY:"auto",background:"#111111",border:"1px solid rgba(167,139,250,0.25)",borderRadius:14,padding:22}}>
      <div style={{fontSize:16,fontWeight:700,color:"#f0f0f0"}}>Upload catalogue &gt;&gt; {vendor.name}</div>
      <div style={{fontSize:12,color:"#9a9a9a",marginTop:4,marginBottom:14}}>Choose the PDF or paste a link to it (or to the vendor's catalogue page). Any size works, 150 MB and larger too. Every page, model code, product name and price is pulled out so the Brain can answer from it, and the original PDF is kept (in pieces when it is large).</div>
      {existing.length>0&&<div style={{fontSize:12,color:"#c4c4c4",marginBottom:12,padding:"8px 10px",background:"#0a0a0a",borderRadius:8,border:"1px solid rgba(255,255,255,0.06)"}}>Already loaded: {existing.map(r=>r.title+" (edition "+(r.edition||'unknown')+")").join("; ")}. Each upload adds a separate catalogue, even with the same title and edition. Select the catalogue on the vendor page to edit or delete it. Existing files are never replaced.</div>}
      {!res&&<div>
        <div style={row}><span style={lab}>PDF file</span>
          <input ref={pickRef} type="file" accept=".pdf,application/pdf" onChange={e=>{pick(e.target.files&&e.target.files[0]);e.target.value=""}} style={{display:"none"}}/>
          <div style={{display:"flex",gap:10,alignItems:"center",flexWrap:"wrap"}}><Btn v="secondary" onClick={()=>{if(!busy&&pickRef.current)pickRef.current.click()}}>{file?"Choose a different PDF":"Choose PDF"}</Btn>{file&&<span style={{fontSize:12,color:"#c4c4c4",wordBreak:"break-all"}}>{file.name} <span style={{fontFamily:mono,color:"#737373"}}>{(file.size/1048576).toFixed(1)} MB</span></span>}</div>
        </div>
        <div style={row}><span style={lab}>Or paste a link</span><input value={link} onChange={e=>typeLink(e.target.value)} disabled={busy} placeholder="https://vendor.com/catalog.pdf" style={{...inputStyle,fontFamily:mono,fontSize:12}}/><span style={{fontSize:11,color:"#737373"}}>A link to the PDF, a Google Drive or Dropbox share link, or the vendor's catalogue web page.</span></div>
        {choices&&<div style={{...row,padding:"10px 12px",background:"#0a0a0a",borderRadius:8,border:"1px solid rgba(45,212,191,0.18)"}}>
          <span style={{fontSize:12,color:"#c4c4c4"}}>That link is a web page{choices.title?" ("+choices.title+")":""}. These PDFs are on it; pick the catalogue:</span>
          {choices.links.map(l=><div key={l.url} style={{display:"flex",gap:8,alignItems:"center",justifyContent:"space-between",padding:"6px 0",borderTop:"1px solid rgba(255,255,255,0.05)"}}><span style={{fontSize:12,color:"#f0f0f0",wordBreak:"break-word"}}>{l.text}<span style={{display:"block",fontFamily:mono,fontSize:10,color:"#737373",wordBreak:"break-all"}}>{l.url}</span></span><Btn v="secondary" onClick={()=>{const t=titleTouched?title:(linkTitle(l.url)||title);setTitle(t);go(l.url,t)}}>Use this one</Btn></div>)}
        </div>}
        <div style={row}><span style={lab}>Catalogue title</span><input value={title} onChange={e=>{setTitle(e.target.value);setTitleTouched(true)}} placeholder="2026 Full Line Catalog" style={inputStyle}/></div>
        <div style={{display:"flex",gap:12,flexWrap:"wrap"}}>
          <div style={{...row,flex:"1 1 160px"}}><span style={lab}>Edition (optional)</span><input value={edition} onChange={e=>setEdition(e.target.value)} placeholder="2026 or 2026-07-31" style={{...inputStyle,fontFamily:mono}}/><span style={{fontSize:11,color:"#737373"}}>Use the year or date printed in the PDF; leave blank if unknown.</span></div>
          <div style={{...row,flex:"1 1 200px"}}><span style={lab}>Prices in this PDF</span><select value={prices} onChange={e=>setPrices(e.target.value)} style={inputStyle}><option value="auto">Detect automatically</option><option value="yes">Yes, it has prices</option><option value="no">No, no prices</option></select></div>
        </div>
      </div>}
      {busy&&prog&&<div style={{margin:"6px 0 14px"}}>
        <div style={{height:8,borderRadius:6,background:"#1a1a1a",overflow:"hidden"}}><div style={{height:"100%",width:pct+"%",background:"linear-gradient(90deg,#2dd4bf,#a78bfa)",transition:"width 0.3s"}}/></div>
        <div style={{display:"flex",justifyContent:"space-between",fontSize:12,color:"#c4c4c4",marginTop:6}}><span>{prog.message}</span><span style={{fontFamily:mono,color:"#737373"}}>{pct}%</span></div>
        <div style={{fontSize:11,color:"#737373",marginTop:4}}>Keep this window open until it finishes. A very large PDF can take a few minutes.</div>
      </div>}
      {err&&<div style={{fontSize:13,color:"#f87171",margin:"8px 0 12px"}}>{err}</div>}
      {res&&<div style={{marginBottom:14}}>
        <div style={{fontSize:14,fontWeight:700,color:"#34d399",marginBottom:8}}>Loaded: {res.rec.title}</div>
        <div style={{fontSize:13,color:"#c4c4c4",lineHeight:1.7}}>
          <div><span style={{fontFamily:mono}}>{res.stats.pages}</span> pages, <span style={{fontFamily:mono}}>{res.stats.rows}</span> model rows (<span style={{fontFamily:mono}}>{res.stats.codes}</span> distinct codes{res.stats.named?<>, <span style={{fontFamily:mono}}>{res.stats.named}</span> named products on pages with no codes</>:null}), <span style={{fontFamily:mono}}>{res.stats.sections}</span> sections</div>
          <div>{res.rec.hasPrices?"Prices found ("+res.stats.priceFigures+" dollar figures read). They show on the rows and pages as printed.":"No prices found in this PDF."}</div>
          <div><span style={{fontFamily:mono}}>{res.stats.images}</span> page pictures saved{res.stats.pdfPieces>1?"; the PDF is kept in "+res.stats.pdfPieces+" pieces":res.stats.pdfPieces===1?"; the PDF is kept":""}.</div>
        </div>
        {res.warnings.map((w,i)=><div key={i} style={{fontSize:12,color:"#fbbf24",marginTop:6}}>{w}</div>)}
        <div style={{fontSize:12,color:"#9a9a9a",marginTop:10}}>The Brain can read it now: ask about any model, series, option or page.</div>
      </div>}
      <div style={{display:"flex",gap:8,flexWrap:"wrap",justifyContent:"flex-end"}}>
        {!res&&!busy&&<Btn v="secondary" onClick={onClose}>Cancel</Btn>}
        {busy&&<Btn v="secondary" onClick={()=>{stopRef.current=true}}>Stop</Btn>}
        {!res&&<Btn onClick={()=>go()} style={{opacity:busy||(!file&&!link.trim())?0.5:1}}>{busy?"Working...":"Upload"}</Btn>}
        {res&&setPage&&<Btn v="secondary" onClick={()=>{window._viewVendorId=vendor.id;setPage("vendor360");onClose()}}>Open vendor page</Btn>}
        {res&&setPage&&<Btn v="secondary" onClick={()=>{setPage("brain");onClose()}}>Ask the Brain</Btn>}
        {res&&<Btn onClick={onClose}>Done</Btn>}
      </div>
    </div>
  </div>;
}

function VendorCatalogPanel({vendor,customSops,setPage,addSop,notify,changeVendorCatalog}){
  const [selectedId,setSelectedId]=useState('');
  const recs=catalogsForVendor(customSops,vendor.id).slice().sort((a,b)=>String(b.edition||'').localeCompare(String(a.edition||'')));
  const rec=recs.find(r=>r.id===selectedId)||recs[0]||null;
  const url=rec?rec.url:'';
  const [st,setSt]=useState({status:'loading',cat:null,err:''});
  const [tries,setTries]=useState(0);
  const [q,setQ]=useState('');
  const [sec,setSec]=useState('');
  const [pageN,setPageN]=useState(0);
  const [showUp,setShowUp]=useState(false);
  useEffect(()=>{
    if(!rec)return;
    let alive=true;
    setSt({status:'loading',cat:null,err:''});
    vcLoad(rec,{fetchImpl:(u)=>fetch(u)}).then(cat=>{if(alive)setSt({status:'ready',cat,err:''})}).catch(e=>{if(alive)setSt({status:'error',cat:null,err:String((e&&e.message)||e)})});
    return ()=>{alive=false};
  },[url,tries]);
  const upDialog=showUp&&addSop?<CatalogUploadDialog vendor={vendor} customSops={customSops} addSop={addSop} notify={notify||(()=>{})} setPage={setPage} onClose={()=>setShowUp(false)}/>:null;
  const controls=<CatalogControls key={vendor.id+':'+(rec?.id||'none')} vendor={vendor} customSops={customSops} rec={rec} changeVendorCatalog={changeVendorCatalog} notify={notify}/>;
  if(!rec)return addSop||changeVendorCatalog?<Card style={{marginBottom:28,border:"1px solid rgba(167,139,250,0.18)"}}>
    <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",flexWrap:"wrap",gap:12}}>
      <div><div style={{fontSize:15,fontWeight:700,color:"#a78bfa"}}>Vendor Catalogue</div><div style={{fontSize:12,color:"#9a9a9a",marginTop:4}}>No catalogue loaded for this vendor yet. Upload the PDF and the Brain can read every page, model and price in it.</div></div>
      <Btn onClick={()=>setShowUp(true)}>Upload catalogue</Btn>
    </div>{upDialog}{controls}
  </Card>:null;
  const cat=st.cat;
  const mono="'JetBrains Mono',monospace";
  const co=(cat&&cat.company)||{};
  const secs=cat?cat.sections.filter(s=>s.products!==false&&s.group!=="Front matter"):[];
  const groups=[...new Set(secs.map(s=>s.group))];
  const res=cat&&(q.trim()||sec)?vcSearch(cat,q,{section:sec,limit:60}):null;
  const pg=cat&&pageN?vcPage(cat,pageN):null;
  const chip={display:"inline-block",padding:"4px 10px",margin:"0 6px 6px 0",borderRadius:8,background:"#0a0a0a",border:"1px solid rgba(255,255,255,0.06)",fontSize:12,color:"#c4c4c4",cursor:"pointer"};
  const link={color:"#2dd4bf",cursor:"pointer",fontFamily:mono,fontSize:12};
  return <Card style={{marginBottom:28,border:"1px solid rgba(167,139,250,0.18)"}}>
    <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",flexWrap:"wrap",gap:12,marginBottom:14}}>
      <div>
        <div style={{fontSize:15,fontWeight:700,color:"#a78bfa"}}>Vendor Catalogue</div>
        <div style={{fontSize:14,color:"#f0f0f0",fontWeight:600,marginTop:4}}>{rec.title}</div>
        <div style={{fontSize:12,color:"#9a9a9a",marginTop:2,fontFamily:mono}}>edition {rec.edition||'unknown'} | {rec.pageCount} pages | {rec.productCount} model rows | {rec.hasPrices?"prices included":"no prices in this edition"}</div>
      </div>
      <div style={{display:"flex",gap:8,flexWrap:"wrap"}}>
        {vcPdfLinks(rec).map(l=><Btn key={l.url} v="secondary" onClick={()=>window.open(l.url,"_blank","noopener")}>{l.label}</Btn>)}
        {addSop&&<Btn v="secondary" onClick={()=>setShowUp(true)}>Upload catalogue</Btn>}
        {setPage&&<Btn v="secondary" onClick={()=>setPage("brain")}>Ask the Brain</Btn>}
      </div>
    </div>
    {upDialog}{controls}
    {recs.length>1&&<label style={{fontSize:12,color:'#9a9a9a'}}>Catalogue<select aria-label="Select catalogue" value={rec.id} onChange={e=>{setSelectedId(e.target.value);setPageN(0);setQ('');setSec('')}} style={{...inputStyle,margin:'6px 0 14px'}}>{recs.map(r=><option key={r.id} value={r.id}>{r.title} | edition {r.edition||'unknown'} | {r.id}</option>)}</select></label>}
    {st.status==="loading"&&<div style={{fontSize:13,color:"#9a9a9a"}}>Loading the catalogue...</div>}
    {st.status==="error"&&<div style={{fontSize:13,color:"#f87171"}}>Could not open the catalogue file ({st.err}). <span style={link} onClick={()=>setTries(tries+1)}>Try again</span></div>}
    {cat&&<div>
      <div style={{fontSize:13,color:"#c4c4c4",marginBottom:6}}>{[co.name,co.address,co.phone,co.email,co.web].filter(Boolean).join(" | ")}</div>
      {co.hours&&<div style={{fontSize:12,color:"#9a9a9a",marginBottom:6}}>{co.hours}</div>}
      {co.about&&<div style={{fontSize:12,color:"#9a9a9a",marginBottom:12}}>{co.about}</div>}
      {(cat.profilePages||[]).length>0&&<div style={{marginBottom:12}}>
        <span style={{fontSize:12,color:"#737373",marginRight:8}}>Company, ordering and warranty pages:</span>
        {cat.profilePages.map(n=>{const p=vcPage(cat,n);return p?<span key={n} style={chip} onClick={()=>setPageN(n)}>p.{n} {String(p.title||"").slice(0,32)}</span>:null})}
      </div>}
      <div style={{display:"flex",gap:8,flexWrap:"wrap",marginBottom:12}}>
        <input value={q} onChange={e=>setQ(e.target.value)} placeholder="Model code or words (EONP401, locker bench, 48 x 72 x 22, warranty)" style={{...inputStyle,flex:"1 1 260px"}}/>
        <select value={sec} onChange={e=>setSec(e.target.value)} style={{...inputStyle,flex:"0 1 280px"}}>
          <option value="">All sections</option>
          {groups.map(g=><optgroup key={g} label={g}><option value={g}>{g} (all)</option>{secs.filter(s=>s.group===g).map(s=><option key={s.id} value={s.title}>{s.title}</option>)}</optgroup>)}
        </select>
        {(q||sec)&&<Btn v="secondary" onClick={()=>{setQ("");setSec("")}}>Clear</Btn>}
      </div>
      {res&&res.error&&<div style={{fontSize:13,color:"#9a9a9a"}}>{res.error}</div>}
      {res&&!res.error&&<div style={{marginBottom:12}}>
        <div style={{fontSize:12,color:"#9a9a9a",marginBottom:8}}>{res.total} model row{res.total===1?"":"s"} ({res.codes} distinct model code{res.codes===1?"":"s"}){res.total>res.rows.length?", showing the first "+res.rows.length+". Type more to narrow.":""}</div>
        {res.rows.length>0&&<div style={{overflowX:"auto",maxHeight:420,overflowY:"auto"}}><table style={{width:"100%",borderCollapse:"collapse",fontSize:12}}>
          <thead><tr>{["Model","Page","Section","Row"].map(h=><th key={h} style={{textAlign:"left",padding:"6px 8px",color:"#737373",fontWeight:600,borderBottom:"1px solid rgba(255,255,255,0.06)"}}>{h}</th>)}</tr></thead>
          <tbody>{res.rows.map((r,i)=><tr key={i} style={{borderBottom:"1px solid rgba(255,255,255,0.03)"}}>
            <td style={{padding:"6px 8px",color:"#2dd4bf",fontFamily:mono,whiteSpace:"nowrap"}}>{r.code}</td>
            <td style={{padding:"6px 8px"}}><span style={link} onClick={()=>setPageN(r.page)}>p.{r.page}</span></td>
            <td style={{padding:"6px 8px",color:"#9a9a9a"}}>{r.section}</td>
            <td style={{padding:"6px 8px",color:"#c4c4c4"}} title={r.row}>{(r.name?r.name+" >> ":"")+r.row.slice(0,150)}</td>
          </tr>)}</tbody></table></div>}
        {res.pages.length>0&&<div style={{marginTop:10}}>
          <div style={{fontSize:12,color:"#737373",marginBottom:6}}>Pages that mention it ({res.pageTotal})</div>
          {res.pages.map(p=><div key={p.n} style={{fontSize:12,color:"#9a9a9a",marginBottom:4}}><span style={link} onClick={()=>setPageN(p.n)}>p.{p.n}</span> <span style={{color:"#c4c4c4"}}>{p.title}</span> {p.snippet}</div>)}
        </div>}
      </div>}
      {!res&&<div style={{marginBottom:12}}>
        {groups.map(g=><div key={g} style={{marginBottom:8}}>
          <div style={{fontSize:12,fontWeight:700,color:"#2dd4bf",marginBottom:4}}>{g}</div>
          {secs.filter(s=>s.group===g).map(s=><span key={s.id} style={chip} onClick={()=>setSec(s.title)}>{s.title} <span style={{color:"#737373",fontFamily:mono}}>p.{s.page}{s.end>s.page?"-"+s.end:""}</span></span>)}
        </div>)}
      </div>}
      {pg&&<div style={{background:"#0a0a0a",border:"1px solid rgba(255,255,255,0.06)",borderRadius:10,padding:14}}>
        <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",flexWrap:"wrap",gap:8,marginBottom:8}}>
          <div style={{fontSize:13,color:"#f0f0f0",fontWeight:600}}>Page {pg.n}{pg.pn?" (printed "+pg.pn+")":""}: {pg.title} <span style={{color:"#737373",fontWeight:400}}>{pg.group} &gt;&gt; {pg.section}</span></div>
          <div style={{display:"flex",gap:8}}>
            {pg.n>1&&<Btn v="secondary" onClick={()=>setPageN(pg.n-1)}>Previous</Btn>}
            {pg.n<cat.pageCount&&<Btn v="secondary" onClick={()=>setPageN(pg.n+1)}>Next</Btn>}
            {vcPdfPage(rec,pg.n)&&<Btn v="secondary" onClick={()=>window.open(vcPdfPage(rec,pg.n),"_blank","noopener")}>This page in the PDF</Btn>}
            <Btn v="secondary" onClick={()=>setPageN(0)}>Close</Btn>
          </div>
        </div>
        <div style={{display:"flex",gap:14,flexWrap:"wrap",alignItems:"flex-start"}}>
          {vcImg(rec,pg.n)&&<a href={vcImg(rec,pg.n)} target="_blank" rel="noopener noreferrer" style={{flex:"1 1 340px",maxWidth:560,borderRadius:8,overflow:"hidden",border:"1px solid rgba(255,255,255,0.08)",background:"#fff"}}><img src={vcImg(rec,pg.n)} alt={"Page "+pg.n} loading="lazy" style={{display:"block",width:"100%",height:"auto"}}/></a>}
          <pre style={{flex:"1 1 320px",margin:0,whiteSpace:"pre-wrap",wordBreak:"break-word",fontFamily:mono,fontSize:11,lineHeight:1.5,color:"#c4c4c4",maxHeight:640,overflow:"auto"}}>{pg.text}</pre>
        </div>
      </div>}
      <div style={{fontSize:11,color:"#525252",marginTop:10}}>Read from the vendor's own catalogue. These are the vendor's specs, not our quotes or costs. Page numbers are PDF pages.</div>
    </div>}
  </Card>;
}

// ===============================================================
// PLAYBOOK & SOPs
// ===============================================================
function PlaybookPage({jobs,reps,vendors,customers,lineItems,getJobFinancials,setPage,customSops,addSop,deleteSop,notify}){
  const [activeDoc,setActiveDoc]=useState(null);
  const [search,setSearch]=useState("");
  // customSops comes from props (Supabase-backed)
  const [showNewSop,setShowNewSop]=useState(false);
  const [editingSop,setEditingSop]=useState(null);
  const [newSop,setNewSop]=useState({title:'',cat:'Company',content:'',icon:'file'});
  // addSop/deleteSop come from props
  const iconOpts=['shield','send','users','receipt','download','dollar','file','truck','package','check','alert','chart','brain','edit','settings','book'];
  const catOpts=['Company','Workflow','Financial','Operations','Strategic','Custom'];


  // Rich SOP renderer
  const RichSOP=({doc})=>{
    const sections=doc.content.split('\n\n').filter(Boolean);
    return <div style={{animation:"fadeUp 0.3s"}}>
      <div style={{display:"flex",alignItems:"center",gap:8,marginBottom:16}}>
        <span onClick={()=>setActiveDoc(null)} style={{color:"#525252",cursor:"pointer",fontSize:13}} onMouseEnter={e=>e.currentTarget.style.color="#2dd4bf"} onMouseLeave={e=>e.currentTarget.style.color="#525252"}>Playbook</span>
        <span style={{color:"#333",fontSize:13}}>/</span>
        <span style={{color:"#e5e5e5",fontSize:13,fontWeight:600}}>{doc.title}</span><Btn v="ghost" style={{fontSize:11,padding:"3px 10px",marginLeft:12}} onClick={()=>{if(doc.custom){setEditingSop(doc)}else{setEditingSop({...doc,id:"SOP-"+Math.random().toString(36).slice(2,8),overrideId:doc.id,custom:true})}setActiveDoc(null)}}>{"Edit"}</Btn>{doc.custom&&<Btn v="danger" style={{fontSize:11,padding:"3px 10px",marginLeft:4}} onClick={()=>{deleteSop(doc.id);setActiveDoc(null);notify("SOP deleted")}}>Delete</Btn>}
      </div>
      <Card style={{border:"1px solid rgba(45,212,191,0.1)",background:"linear-gradient(180deg,rgba(45,212,191,0.02),transparent)"}}>
        <div style={{display:"flex",alignItems:"center",gap:14,marginBottom:28}}>
          <div style={{width:48,height:48,borderRadius:12,background:"linear-gradient(135deg,rgba(45,212,191,0.12),rgba(167,139,250,0.12))",display:"flex",alignItems:"center",justifyContent:"center",color:"#2dd4bf"}}><I n={doc.icon} s={22}/></div>
          <div><div style={{fontSize:20,fontWeight:800,color:"#f0f0f0",letterSpacing:-0.5}}>{doc.title}</div><div style={{fontSize:12,color:"#2dd4bf",fontWeight:600,textTransform:"uppercase",letterSpacing:1.5}}>{doc.cat}</div></div>
        </div>
        {sections.map((section,si)=>{
          const lines=section.split('\n').filter(Boolean);
          const firstLine=lines[0]||'';
          const isHeading=firstLine===firstLine.toUpperCase()&&firstLine.length<80&&!firstLine.startsWith('-')&&!firstLine.startsWith('*');
          const isNumberedList=lines.some(l=>/^\d+[\.\)]\s/.test(l));
          const isBulletList=lines.every(l=>l.startsWith('-')||l.startsWith('*'));
          const isFlowSteps=isNumberedList&&lines.filter(l=>/^\d+[\.\)]\s/.test(l)).length>=3;


          if(isFlowSteps){
            const steps=lines.filter(l=>/^\d+[\.\)]\s/.test(l)).map(l=>l.replace(/^\d+[\.\)]\s*/,''));
            return <div key={si} style={{marginBottom:28}}>
              {isHeading&&<div style={{fontSize:14,fontWeight:700,color:"#a78bfa",textTransform:"uppercase",letterSpacing:1.5,marginBottom:16,display:"flex",alignItems:"center",gap:8}}><div style={{width:20,height:2,background:"linear-gradient(90deg,#a78bfa,transparent)",borderRadius:1}}/>{firstLine}</div>}
              <div style={{position:"relative",paddingLeft:24}}>
                <div style={{position:"absolute",left:11,top:12,bottom:12,width:2,background:"linear-gradient(180deg,#2dd4bf,#a78bfa,rgba(167,139,250,0.2))",borderRadius:1}}/>
                {steps.map((step,i)=>{
                  const parts=step.split(':');
                  const hasLabel=parts.length>1&&parts[0].length<30;
                  return <div key={i} style={{display:"flex",alignItems:"flex-start",gap:14,marginBottom:i<steps.length-1?20:0,position:"relative"}}>
                    <div style={{width:24,height:24,borderRadius:"50%",background:i===0?"rgba(45,212,191,0.15)":i===steps.length-1?"rgba(52,211,153,0.15)":"rgba(167,139,250,0.1)",border:"2px solid "+(i===0?"#2dd4bf":i===steps.length-1?"#34d399":"#a78bfa"),display:"flex",alignItems:"center",justifyContent:"center",fontSize:11,fontWeight:700,color:i===0?"#2dd4bf":i===steps.length-1?"#34d399":"#a78bfa",flexShrink:0,zIndex:1}}>{i+1}</div>
                    <div style={{flex:1,paddingTop:2}}>
                      {hasLabel?<><span style={{fontSize:13,fontWeight:700,color:"#e5e5e5"}}>{parts[0].trim()}</span><span style={{fontSize:13,color:"#9a9a9a"}}>{': '+parts.slice(1).join(':').trim()}</span></>:<span style={{fontSize:13,color:"#c4c4c4",lineHeight:1.7}}>{step}</span>}
                    </div>
                  </div>
                })}
              </div>
            </div>
          }


          if(isBulletList){
            return <div key={si} style={{marginBottom:24}}>
              {lines.map((line,li)=><div key={li} style={{display:"flex",alignItems:"flex-start",gap:10,marginBottom:8}}>
                <div style={{width:6,height:6,borderRadius:"50%",background:"#2dd4bf",marginTop:6,flexShrink:0}}/>
                <span style={{fontSize:13,color:"#c4c4c4",lineHeight:1.7}}>{line.replace(/^[-*]\s*/,'')}</span>
              </div>)}
            </div>
          }


          if(isHeading){
            const rest=lines.slice(1);
            return <div key={si} style={{marginBottom:28}}>
              <div style={{fontSize:14,fontWeight:700,color:"#a78bfa",textTransform:"uppercase",letterSpacing:1.5,marginBottom:12,display:"flex",alignItems:"center",gap:8}}><div style={{width:20,height:2,background:"linear-gradient(90deg,#a78bfa,transparent)",borderRadius:1}}/>{firstLine}</div>
              {rest.map((line,li)=>{
                if(line.startsWith('-')||line.startsWith('*'))return <div key={li} style={{display:"flex",alignItems:"flex-start",gap:10,marginBottom:6,paddingLeft:4}}><div style={{width:6,height:6,borderRadius:"50%",background:"#2dd4bf",marginTop:6,flexShrink:0}}/><span style={{fontSize:13,color:"#c4c4c4",lineHeight:1.7}}>{line.replace(/^[-*]\s*/,'')}</span></div>;
                const kv=line.split(':');
                if(kv.length>=2&&kv[0].length<25)return <div key={li} style={{marginBottom:6,paddingLeft:4}}><span style={{fontSize:13,fontWeight:600,color:"#2dd4bf"}}>{kv[0].trim()}</span><span style={{fontSize:13,color:"#9a9a9a"}}>{': '+kv.slice(1).join(':').trim()}</span></div>;
                return <div key={li} style={{fontSize:13,color:"#c4c4c4",lineHeight:1.8,marginBottom:4,paddingLeft:4}}>{line}</div>
              })}
            </div>
          }


          // Default paragraph
          return <div key={si} style={{marginBottom:20}}>
            {lines.map((line,li)=>{
              const kv=line.split(':');
              if(kv.length>=2&&kv[0].length<30&&kv[0]===kv[0].toUpperCase())return <div key={li} style={{marginBottom:6}}><span style={{fontSize:13,fontWeight:700,color:"#2dd4bf"}}>{kv[0].trim()}</span><span style={{fontSize:13,color:"#c4c4c4"}}>{': '+kv.slice(1).join(':').trim()}</span></div>;
              if(line.startsWith('-')||line.startsWith('*'))return <div key={li} style={{display:"flex",alignItems:"flex-start",gap:10,marginBottom:6}}><div style={{width:6,height:6,borderRadius:"50%",background:"#2dd4bf",marginTop:6,flexShrink:0}}/><span style={{fontSize:13,color:"#c4c4c4",lineHeight:1.7}}>{line.replace(/^[-*]\s*/,'')}</span></div>;
              return <div key={li} style={{fontSize:13,color:"#c4c4c4",lineHeight:1.8,marginBottom:4}}>{line}</div>
            })}
          </div>
        })}
      </Card>
    </div>
  };


  // DEFAULT_SOPS defined at module level


  // Categories that share the `sops` table but are NOT user-facing SOPs. The sops table is
  // polymorphic -- it stores actual SOPs alongside internal infrastructure records (Brain
  // memories, prospects, file index, line item ship-to overrides, Plaid connection state,
  // doc status registry, vendor credit/bill SOP entries, etc). These categories MUST be
  // filtered out so the Playbook & SOPs page only shows real SOP documents to the user.
  // Each of these categories has its own dedicated page or is purely internal:
  //   Notes / Task -> Tasks + Notes pages
  //   DocStatuses -> internal doc state registry (not user-facing)
  //   ManualTxn -> Financials page (28k+ Plaid transactions)
  //   HistoricalDoc -> internal archive
  //   Settings -> internal config
  //   BrainMemory -> Brain page memory store
  //   Prospect -> Prospects page (295 records)
  //   Config -> internal config
  //   File -> Files page
  //   LineItemShipTo -> per-line ship-to overrides applied silently in PO generation
  //   PlaidConn -> Plaid connection token storage
  //   VendorCredit / StandaloneBill -> Documents > Vendor Bills tab
  const internalCats=new Set(["Notes","Task","DocStatuses","ManualTxn","HistoricalDoc","Settings","BrainMemory","Prospect","Config","File","LineItemShipTo","PlaidConn","VendorCredit","StandaloneBill","ExpenseCheck","BankBalances","Invoice","VendorBill","VendorCatalog","VendorCatalogDeleted"]);
  const customIds=new Set((customSops||[]).filter(s=>!internalCats.has(s.cat)).map(s=>s.overrideId||s.id));const allSops=[...DEFAULT_SOPS.filter(d=>!customIds.has(d.id)),...(customSops||[])].filter(s=>!internalCats.has(s.cat));
  const cats=[...new Set(allSops.map(s=>s.cat))];
  const filtered=search?allSops.filter(s=>s.title.toLowerCase().includes(search.toLowerCase())||s.content.toLowerCase().includes(search.toLowerCase())):allSops;


  if(activeDoc){const doc=allSops.find(s=>s.id===activeDoc);if(!doc){setActiveDoc(null);return null}return <RichSOP doc={doc}/>}


  return <div style={{animation:"fadeUp 0.4s"}}>
    <Header title="Playbook & SOPs" sub={"Documented systems, workflows, and operating procedures -- "+allSops.length+" documents"}/>
    <div style={{display:"flex",gap:12,alignItems:"center",marginBottom:24,flexWrap:"wrap"}}>
      <input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search SOPs..." style={{...inputStyle,flex:1,minWidth:200,maxWidth:400}}/>
      <Btn onClick={()=>setShowNewSop(!showNewSop)} v={showNewSop?"secondary":"primary"}><I n="plus" s={14}/> {showNewSop?"Cancel":"New SOP"}</Btn>
    </div>
    {showNewSop&&<Card style={{marginBottom:24,border:"1px solid rgba(45,212,191,0.2)",background:"linear-gradient(135deg,rgba(45,212,191,0.02),transparent)"}}>
      <div style={{fontSize:15,fontWeight:700,color:"#2dd4bf",marginBottom:16}}>Create New SOP</div>
      <div className="resp-grid-3" style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(160px,1fr))",gap:12,marginBottom:14}}>
        <div><label style={{fontSize:12,color:"#9a9a9a",display:"block",marginBottom:4}}>Title</label><input value={newSop.title} onChange={e=>setNewSop({...newSop,title:e.target.value})} placeholder="e.g., Vendor Returns Process" style={inputStyle}/></div>
        <div><label style={{fontSize:12,color:"#9a9a9a",display:"block",marginBottom:4}}>Category</label><select value={newSop.cat} onChange={e=>setNewSop({...newSop,cat:e.target.value})} style={inputStyle}>{catOpts.map(c=><option key={c}>{c}</option>)}</select></div>
        <div><label style={{fontSize:12,color:"#9a9a9a",display:"block",marginBottom:4}}>Icon</label><div style={{display:"flex",gap:4,flexWrap:"wrap"}}>{iconOpts.slice(0,12).map(ic=><div key={ic} onClick={()=>setNewSop({...newSop,icon:ic})} style={{width:28,height:28,borderRadius:6,background:newSop.icon===ic?"rgba(45,212,191,0.15)":"transparent",border:"1px solid "+(newSop.icon===ic?"#2dd4bf":"rgba(255,255,255,0.06)"),display:"flex",alignItems:"center",justifyContent:"center",cursor:"pointer",color:newSop.icon===ic?"#2dd4bf":"#525252",transition:"all 0.15s"}}><I n={ic} s={13}/></div>)}</div></div>
      </div>
      <div style={{marginBottom:14}}><label style={{fontSize:12,color:"#9a9a9a",display:"block",marginBottom:4}}>Content</label>
        <div style={{fontSize:11,color:"#737373",marginBottom:6}}>ALL CAPS = section headers. "- " = bullets. "1. 2. 3." = flow steps. Blank lines = section breaks.</div>
        <textarea value={newSop.content} onChange={e=>setNewSop({...newSop,content:e.target.value})} placeholder={"SECTION HEADER\nContent goes here.\n\nWORKFLOW STEPS\n1. First step: Do this\n2. Second step: Then this\n3. Third step: Finally this\n\nKEY NOTES\n- Important point\n- Another point"} rows={10} style={{...inputStyle,resize:"vertical",minHeight:180,lineHeight:1.6}}/>
      </div>
      <div style={{display:"flex",gap:8}}><Btn onClick={()=>{if(!newSop.title||!newSop.content){notify("Title and content are required","error");return}const sop={id:"SOP-"+Math.random().toString(36).slice(2,8),title:newSop.title,cat:newSop.cat,icon:newSop.icon,content:newSop.content,custom:true};addSop(sop);setNewSop({title:"",cat:"Company",content:"",icon:"file"});setShowNewSop(false);notify("SOP created")}}>Save SOP</Btn><Btn v="secondary" onClick={()=>setShowNewSop(false)}>Cancel</Btn></div>
    </Card>}
    {editingSop&&<Card style={{marginBottom:24,border:"1px solid rgba(167,139,250,0.2)",background:"linear-gradient(135deg,rgba(167,139,250,0.02),transparent)"}}>
      <div style={{fontSize:15,fontWeight:700,color:"#a78bfa",marginBottom:16}}>Edit SOP</div>
      <div className="resp-grid-3" style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(160px,1fr))",gap:12,marginBottom:14}}>
        <div><label style={{fontSize:12,color:"#9a9a9a",display:"block",marginBottom:4}}>Title</label><input value={editingSop.title} onChange={e=>setEditingSop({...editingSop,title:e.target.value})} style={inputStyle}/></div>
        <div><label style={{fontSize:12,color:"#9a9a9a",display:"block",marginBottom:4}}>Category</label><select value={editingSop.cat} onChange={e=>setEditingSop({...editingSop,cat:e.target.value})} style={inputStyle}>{catOpts.map(c=><option key={c}>{c}</option>)}</select></div>
        <div><label style={{fontSize:12,color:"#9a9a9a",display:"block",marginBottom:4}}>Icon</label><div style={{display:"flex",gap:4,flexWrap:"wrap"}}>{iconOpts.slice(0,12).map(ic=><div key={ic} onClick={()=>setEditingSop({...editingSop,icon:ic})} style={{width:28,height:28,borderRadius:6,background:editingSop.icon===ic?"rgba(167,139,250,0.15)":"transparent",border:"1px solid "+(editingSop.icon===ic?"#a78bfa":"rgba(255,255,255,0.06)"),display:"flex",alignItems:"center",justifyContent:"center",cursor:"pointer",color:editingSop.icon===ic?"#a78bfa":"#525252",transition:"all 0.15s"}}><I n={ic} s={13}/></div>)}</div></div>
      </div>
      <div style={{marginBottom:14}}><label style={{fontSize:12,color:"#9a9a9a",display:"block",marginBottom:4}}>Content</label>
        <textarea value={editingSop.content} onChange={e=>setEditingSop({...editingSop,content:e.target.value})} rows={10} style={{...inputStyle,resize:"vertical",minHeight:180,lineHeight:1.6}}/>
      </div>
      <div style={{display:"flex",gap:8}}><Btn onClick={()=>{if(!editingSop.title){notify("Title required","error");return}addSop({...editingSop,custom:true});setEditingSop(null);notify("SOP updated")}}>Save Changes</Btn><Btn v="secondary" onClick={()=>setEditingSop(null)}>Cancel</Btn><Btn v="danger" onClick={()=>{deleteSop(editingSop.id);setEditingSop(null);notify("SOP deleted")}}>Delete SOP</Btn></div>
    </Card>}
    {cats.map(cat=>{const cd=filtered.filter(s=>s.cat===cat);if(!cd.length)return null;return <div key={cat} style={{marginBottom:32}}>
      <div style={{fontSize:11,fontWeight:600,textTransform:"uppercase",letterSpacing:1.5,color:"#444",marginBottom:12}}>{cat}</div>
      <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fill,minmax(260px,1fr))",gap:12}}>
        {cd.map(doc=><div key={doc.id} onClick={()=>setActiveDoc(doc.id)} className="hover-lift" style={{padding:16,background:"#111111",borderRadius:12,border:"1px solid rgba(255,255,255,0.06)",cursor:"pointer",transition:"all 0.2s"}}>
          <div style={{display:"flex",alignItems:"center",gap:10,marginBottom:8}}>
            <div style={{width:32,height:32,borderRadius:8,background:"rgba(45,212,191,0.06)",display:"flex",alignItems:"center",justifyContent:"center",color:"#2dd4bf"}}><I n={doc.icon} s={16}/></div>
            <div style={{fontSize:14,fontWeight:600,color:"#e5e5e5"}}>{doc.title}</div>
          </div>
          <div style={{fontSize:12,color:"#737373",lineHeight:1.5}}>{doc.content.split('\n').filter(Boolean).slice(0,2).join('. ').slice(0,100)}...</div>
        </div>)}
      </div>
    </div>})}
  </div>;
}


// ===============================================================
// TASKS KANBAN (drag-and-drop, used in Sales Portal + standalone)
// ===============================================================
// A task set for a FUTURE date no longer emails the assignee the moment it is
// created -- that was the one day they did not need telling. The daily reminder
// job (api/task-reminders.js) sends it on the morning of the day the task is
// actually set for. Undated, due-today and overdue tasks still notify at once,
// because for those there is no later moment to wait for.
// Local calendar date, not UTC: a bare YYYY-MM-DD due date is a wall-clock date,
// so comparing it against toISOString() would call "tomorrow" today for the last
// few hours of every Central evening.
const localToday=()=>{const d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')};
const isFutureDue=(due)=>{const v=String(due==null?'':due).trim();return /^\d{4}-\d{2}-\d{2}$/.test(v)&&v>localToday()};
const dueDateLabel=(due)=>{const v=String(due==null?'':due).trim();if(!/^\d{4}-\d{2}-\d{2}$/.test(v))return v;const p=v.split('-');return p[1]+'/'+p[2]+'/'+p[0]};

function TasksKanban({jobs,allJobs,reps,updateJob,notify,customSops,addSop,deleteSop,filterRep,filterJob,currentUser,customers,vendors,setPage,setSelectedJob,focusSopId,setFocusSopId}){
  const [editTask,setEditTask]=useState(null);
  const [dragId,setDragId]=useState(null);


  const allTasks=(customSops||[]).filter(s=>s.cat==="Task").map(s=>{try{const d=JSON.parse(s.content);return{...d,id:s.id,sopId:s.id}}catch{return{id:s.id,sopId:s.id,text:s.title,status:"To Do",assignees:[],due:"",jobId:"",jobName:"",notes:"",link:"",priority:"normal"}}});
  const filtered=allTasks.filter(t=>{if(filterRep&&filterRep!=="all"&&!(t.assignees||[]).includes(filterRep))return false;if(filterJob&&filterJob!=="all"&&t.jobId!==filterJob)return false;return true});
  // Opened from somewhere else (the calendar, a job, a customer, a vendor):
  // focus that exact task so the click lands on the record, not just the board.
  useEffect(()=>{
    if(!focusSopId)return;
    const hit=allTasks.find(t=>t.sopId===focusSopId);
    if(hit){setEditTask(hit);if(setFocusSopId)setFocusSopId(null)}
  },[focusSopId,customSops]);
  const cols={"To Do":[],"In Progress":[],"Done":[]};
  filtered.forEach(t=>{const s=t.status||"To Do";if(cols[s])cols[s].push(t);else cols["To Do"].push(t)});
  const colColors={"To Do":"#fbbf24","In Progress":"#2dd4bf","Done":"#34d399"};
  const priColors={"high":"#f87171","normal":"#525252","low":"#333"};


  // Email notifications. Sends via the existing /api/send-email Resend endpoint.
  // Fire-and-forget -- failures are surfaced via notify() but never block the save.
  // Recipient names are looked up against the reps directory for email addresses;
  // reps with no email on record are skipped with a notify (so the user knows the
  // task did save, but the email could not deliver to that person).
  //
  // kind:
  //   'assigned'        -- you've just been put on a task (new task OR added later)
  //   'status_changed'  -- task you're on moved to a different status
  //   'manual'          -- user clicked "Send Email" in the edit overlay
  const _sendTaskEmail = async ({task, recipients, kind, oldStatus}) => {
    try {
      if (!Array.isArray(recipients) || recipients.length === 0) return;
      // Map assignee names -> rep emails. Missing emails are tracked separately.
      const targets = []; const missing = [];
      recipients.forEach(name => {
        const rep = (reps||[]).find(r => r.name === name);
        if (rep && rep.email) targets.push({name, email: rep.email});
        else missing.push(name);
      });
      if (missing.length > 0) notify('Email skipped (no address on record): '+missing.join(', '), 'error');
      if (targets.length === 0) return;
      // From: prefer the logged-in user's rep email; fall back to a sensible default.
      let fromEmail = '';
      try {
        if (currentUser && currentUser.rep_id) {
          const me = (reps||[]).find(r => r.id === currentUser.rep_id);
          if (me && me.email) fromEmail = me.email;
        }
      } catch {}
      if (!fromEmail) fromEmail = 'tasks@mwfurnishings.com';
      // Subject + heading per notification kind.
      const taskText = task.text || 'Untitled task';
      let subject = '';
      let heading = '';
      if (kind === 'assigned') {
        subject = 'New Task Assigned: ' + taskText;
        heading = 'You have been assigned a new task';
      } else if (kind === 'status_changed') {
        subject = 'Task Status Updated: ' + taskText;
        heading = 'A task you are on changed status (' + (oldStatus||'') + ' &rarr; ' + (task.status||'') + ')';
      } else {
        subject = 'Task Update: ' + taskText;
        heading = 'Task update from ' + (currentUser?.name || 'Midwest AIOS');
      }
      // Build the body. Plain HTML, no logo header -- this is internal team comms.
      const esc = (s) => String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
      const rows = [];
      rows.push(['Status', esc(task.status||'To Do')]);
      if (task.jobName) rows.push(['Project', esc(task.jobName)]);
      if (task.due) rows.push(['Due', esc(task.due)]);
      if (task.priority && task.priority !== 'normal') rows.push(['Priority', esc(task.priority).toUpperCase()]);
      const meta = rows.map(([k,v]) => '<tr><td style="padding:4px 12px 4px 0;color:#888;font-size:13px;vertical-align:top;white-space:nowrap">'+k+'</td><td style="padding:4px 0;font-size:13px;color:#111">'+v+'</td></tr>').join('');
      const notesBlock = task.notes ? '<div style="margin-top:14px;padding:10px 14px;background:#f7f7f5;border-left:3px solid #d4d4d4;font-size:13px;color:#333;line-height:1.55;white-space:pre-wrap">'+esc(task.notes)+'</div>' : '';
      const linkBlock = task.link ? '<div style="margin-top:12px;font-size:13px"><a href="'+esc(task.link)+'" style="color:#2dd4bf;text-decoration:underline">'+esc(task.link)+'</a></div>' : '';
      const html =
        '<div style="font-family:Arial,Helvetica,sans-serif;background:#fff;color:#111;padding:24px;max-width:600px;margin:0 auto">'+
          '<div style="font-size:12px;color:#888;text-transform:uppercase;letter-spacing:1.2px;margin-bottom:6px">Midwest AIOS &middot; Task Notification</div>'+
          '<div style="font-size:18px;font-weight:700;color:#111;margin-bottom:14px">'+heading+'</div>'+
          '<div style="font-size:16px;font-weight:600;color:#111;margin-bottom:10px;padding:12px 14px;background:#f7f7f5;border-radius:6px">'+esc(taskText)+'</div>'+
          '<table style="border-collapse:collapse;margin-top:6px">'+meta+'</table>'+
          notesBlock+
          linkBlock+
          '<div style="margin-top:22px;font-size:13px;color:#555;line-height:1.6">Open <a href="https://midwestaios.com/tasks" style="color:#2dd4bf;text-decoration:underline">Midwest AIOS &rsaquo; Tasks</a> to view all of your assigned tasks.</div>'+
          '<div style="margin-top:22px;font-size:11px;color:#aaa;border-top:1px solid #eee;padding-top:12px">This notification was sent automatically by Midwest AIOS. Sender: '+esc(currentUser?.name||'Midwest AIOS')+'</div>'+
        '</div>';
      // Send one request per recipient so a single bad address does not block the others.
      let okCount = 0; const failures = [];
      for (const t of targets) {
        try {
          const resp = await authFetch('/api/send-email', {
            method: 'POST',
            headers: {'Content-Type':'application/json'},
            body: JSON.stringify({to: t.email, from: fromEmail, subject, html})
          });
          if (resp.ok) okCount++;
          else { const d = await resp.json().catch(()=>({})); failures.push(t.name+' ('+(d.error||resp.status)+')'); }
        } catch(e) { failures.push(t.name+' (network)'); }
      }
      if (okCount > 0) notify('Email sent to '+okCount+' assignee'+(okCount===1?'':'s'));
      if (failures.length > 0) notify('Email failed for: '+failures.join(', '), 'error');
    } catch (e) {
      // Defensive: notifications must never break task save.
      try { notify('Task email error: '+e.message, 'error'); } catch {}
    }
  };


  const saveTask=(td,existingId)=>{
    const jn=td.jobId?(allJobs||jobs).find(j=>j.id===td.jobId)?.name||"":"";
    // Capture the prior state BEFORE saving so we can diff assignees + status.
    // (After addSop runs, allTasks won't reflect the change until the next render
    // anyway, but capturing here is the cleanest pattern.)
    const oldTask = existingId ? allTasks.find(t => t.sopId === existingId) : null;
    const oldAssignees = (oldTask && Array.isArray(oldTask.assignees)) ? oldTask.assignees : [];
    const newAssignees = Array.isArray(td.assignees) ? td.assignees : [];
    const addedAssignees = newAssignees.filter(a => !oldAssignees.includes(a));
    const statusChanged = !!(oldTask && oldTask.status !== td.status);
    const {id:_id,sopId:_sid,isNew:_n,...cleanTd}=td;
    // Stamp a display name next to every linked id so chips read correctly on the
    // calendar, on the linked record, and anywhere else this task is rendered.
    const enrichedTd = resolveLinkNames({...cleanTd, jobName: jn},{jobs:(allJobs||jobs),customers,vendors,prospects:getProspectList(customSops)});
    const sop={id:existingId||("TASK-"+Math.random().toString(36).slice(2,8)),title:td.text||"Untitled",cat:"Task",icon:"check",content:JSON.stringify(enrichedTd),custom:true};
    addSop(sop);
    notify(existingId?"Task updated":"Task created");
    // Fire notifications AFTER the save commits. Wrapped in try so any failure here
    // is fully isolated from the save itself.
    // Dated ahead? The reminder job owns it. Tell the user so the absence of an
    // email right now reads as intended behaviour rather than a broken feature.
    const deferToDueDate = isFutureDue(enrichedTd.due);
    try {
      if (deferToDueDate && (newAssignees.length > 0)) {
        notify('Reminder scheduled for '+dueDateLabel(enrichedTd.due)+' -- the assignee is emailed that morning, not today');
      }
      if (!oldTask) {
        // Brand-new task: notify every assignee (if any).
        if (newAssignees.length > 0 && !deferToDueDate) {
          _sendTaskEmail({task: enrichedTd, recipients: newAssignees, kind: 'assigned'});
        }
      } else {
        // Existing task update. Split recipients:
        //   - addedAssignees get an 'assigned' email (more informative -- includes status)
        //   - assignees who were already on it AND remain on it get a 'status_changed' email
        //     IF the status actually changed
        if (addedAssignees.length > 0 && !deferToDueDate) {
          _sendTaskEmail({task: enrichedTd, recipients: addedAssignees, kind: 'assigned'});
        }
        // Status changes are announced immediately whatever the due date --
        // "this moved to Done" is news today, not on the due date.
        if (statusChanged) {
          const continuing = oldAssignees.filter(a => newAssignees.includes(a) && !addedAssignees.includes(a));
          if (continuing.length > 0) {
            _sendTaskEmail({task: enrichedTd, recipients: continuing, kind: 'status_changed', oldStatus: oldTask.status});
          }
        }
      }
    } catch {}
  };
  const moveTask=(id,newStatus)=>{const t=allTasks.find(x=>x.id===id);if(t)saveTask({...t,status:newStatus},t.sopId)};
  const handleDragStart=(e,id)=>{setDragId(id);e.dataTransfer.setData("taskId",id);e.dataTransfer.effectAllowed="move"};
  const handleDrop=(e,status)=>{e.preventDefault();const id=e.dataTransfer.getData("taskId")||dragId;if(id)moveTask(id,status);setDragId(null)};
  const handleDragOver=(e)=>{e.preventDefault();e.dataTransfer.dropEffect="move"};


  




  return <div>
    {editTask&&<EditTaskOverlay task={editTask} setEditTask={setEditTask} jobs={jobs} reps={reps} customers={customers} vendors={vendors} prospects={getProspectList(customSops)} saveTask={saveTask} deleteSop={deleteSop} notify={notify} inputStyle={inputStyle} sendTaskEmail={_sendTaskEmail}/>}
    <div className="resp-grid-3" style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(260px,1fr))",gap:14}}>
      {["To Do","In Progress","Done"].map(status=><div key={status} onDrop={e=>handleDrop(e,status)} onDragOver={handleDragOver} style={{background:"#0a0a0a",borderRadius:14,border:"1px solid rgba(255,255,255,0.04)",padding:16,minHeight:200,transition:"border-color 0.2s"}} onDragEnter={e=>{e.currentTarget.style.borderColor=colColors[status]+"60"}} onDragLeave={e=>{e.currentTarget.style.borderColor="rgba(255,255,255,0.04)"}}>
        <div style={{display:"flex",alignItems:"center",gap:10,marginBottom:16}}><div style={{width:12,height:12,borderRadius:"50%",background:colColors[status]}}/><span style={{fontSize:16,fontWeight:800,color:"#f0f0f0"}}>{status}</span><span style={{fontSize:13,color:"#525252",background:"rgba(255,255,255,0.04)",padding:"2px 10px",borderRadius:12,marginLeft:"auto",fontFamily:"'JetBrains Mono',monospace"}}>{cols[status].length}</span><button onClick={()=>setEditTask({text:"",due:"",assignees:[],status:status,jobId:"",notes:"",link:"",priority:"normal",isNew:true})} style={{width:28,height:28,borderRadius:8,border:"1px dashed rgba(255,255,255,0.12)",background:"transparent",color:"#2dd4bf",cursor:"pointer",display:"flex",alignItems:"center",justifyContent:"center",fontSize:18,fontFamily:"inherit"}}>+</button></div>
        {cols[status].length===0&&<div style={{fontSize:13,color:"#333",padding:"28px 0",textAlign:"center",border:"1px dashed rgba(255,255,255,0.06)",borderRadius:10}}>Drop tasks here</div>}
        {cols[status].map(t=><div key={t.id} draggable onDragStart={e=>handleDragStart(e,t.id)} onClick={()=>setEditTask(t)} style={{padding:"14px 16px",background:"#111",borderRadius:12,marginBottom:10,border:"1px solid rgba(255,255,255,0.04)",cursor:"grab",transition:"all 0.15s",borderLeft:"3px solid "+(priColors[t.priority]||"#525252")}} onMouseEnter={e=>{e.currentTarget.style.borderColor="rgba(45,212,191,0.15)";e.currentTarget.style.transform="translateY(-1px)"}} onMouseLeave={e=>{e.currentTarget.style.borderColor="rgba(255,255,255,0.04)";e.currentTarget.style.transform="translateY(0)"}}>
          <div style={{fontSize:15,fontWeight:600,color:status==="Done"?"#737373":"#f0f0f0",textDecoration:status==="Done"?"line-through":"none",marginBottom:8,lineHeight:1.4}}>{t.text}</div>
          <div style={{display:"flex",gap:6,alignItems:"center",flexWrap:"wrap"}}><LinkChips data={t} onOpen={l=>openLink(l,{setPage,setSelectedJob})}/>{(t.assignees||[]).map(a=><span key={a} style={{fontSize:11,padding:"2px 8px",borderRadius:5,background:"rgba(167,139,250,0.06)",color:"#a78bfa"}}>{a}</span>)}{t.priority==="high"&&<span style={{fontSize:10,padding:"2px 6px",borderRadius:4,background:"rgba(248,113,113,0.08)",color:"#f87171",fontWeight:600}}>HIGH</span>}</div>
          {t.notes&&<div style={{fontSize:13,color:"#c4c4c4",marginTop:8,padding:"8px 12px",background:"rgba(255,255,255,0.03)",borderRadius:8,lineHeight:1.6,overflow:"hidden",display:"-webkit-box",WebkitLineClamp:3,WebkitBoxOrient:"vertical",borderLeft:"2px solid rgba(167,139,250,0.2)"}}><span style={{fontSize:10,color:"#a78bfa",fontWeight:600,textTransform:"uppercase",letterSpacing:1,display:"block",marginBottom:3}}>Notes</span>{t.notes}</div>}
          {t.link&&<a href={t.link} target="_blank" rel="noopener" onClick={e=>e.stopPropagation()} style={{fontSize:11,color:"#2dd4bf",marginTop:4,display:"block",overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{t.link}</a>}
        </div>)}
      </div>)}
    </div>
  </div>;
}


// Edit Task Overlay (click blank space to close)
function EditTaskOverlay({task,setEditTask,jobs,reps,customers,vendors,prospects,saveTask,deleteSop,notify,inputStyle,sendTaskEmail}){
  const [t,setT]=useState({...task});
  const [emailSending,setEmailSending]=useState(false);
  const handleSave=()=>{if(t.text?.trim()){saveTask(t,t.isNew?null:(t.sopId||t.id))}setEditTask(null)};
  const handleDelete=()=>{const id=t.sopId||t.id;if(id){deleteSop(id)}setEditTask(null);notify("Task deleted")};
  // Manual send: ping all current assignees with the task's current (possibly edited)
  // state. Does NOT save the task -- the user can hit Save afterward if they also want
  // to persist their edits. Button is disabled when there are no assignees because
  // there is nobody to send to. Also disabled while a send is in flight.
  const assigneeCount = Array.isArray(t.assignees) ? t.assignees.length : 0;
  const handleSendEmail = async () => {
    if (assigneeCount === 0) { notify('No assignees on this task to email','error'); return; }
    if (!t.text?.trim()) { notify('Add a task title first','error'); return; }
    setEmailSending(true);
    try {
      const jn = t.jobId ? (jobs||[]).find(j => j.id === t.jobId)?.name || '' : '';
      await sendTaskEmail({task: {...t, jobName: jn}, recipients: t.assignees, kind: 'manual'});
    } finally { setEmailSending(false); }
  };
  return <div onClick={(e)=>{if(e.target===e.currentTarget)setEditTask(null)}} style={{position:"fixed",inset:0,zIndex:9999,background:"rgba(10,10,10,0.75)",backdropFilter:"blur(40px) saturate(180%)",WebkitBackdropFilter:"blur(40px) saturate(180%)",display:"flex",alignItems:"center",justifyContent:"center",padding:20}}>
    <div onClick={e=>e.stopPropagation()} style={{background:"#0a0a0a",borderRadius:16,border:"1px solid rgba(45,212,191,0.15)",padding:24,width:"100%",maxWidth:480,maxHeight:"85vh",overflow:"auto"}}>
      <div style={{fontSize:16,fontWeight:700,color:t.isNew?"#2dd4bf":"#f0f0f0",marginBottom:12}}>{t.isNew?"New Task":"Edit Task"}</div>
      <input value={t.text||""} onChange={e=>setT({...t,text:e.target.value})} autoFocus placeholder="What needs to be done?" style={{...inputStyle,fontSize:18,fontWeight:700,background:"transparent",border:"none",padding:"8px 0",color:"#f0f0f0",marginBottom:12}}/>
      <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(140px,1fr))",gap:8,marginBottom:12}}>
        <div><label style={{fontSize:11,color:"#737373",display:"block",marginBottom:3}}>Status</label><select value={t.status||"To Do"} onChange={e=>setT({...t,status:e.target.value})} style={inputStyle}><option>To Do</option><option>In Progress</option><option>Done</option></select></div>
        <div><label style={{fontSize:11,color:"#737373",display:"block",marginBottom:3}}>Due</label><DateInput type="date" value={t.due||""} onChange={e=>setT({...t,due:e.target.value})} style={inputStyle}/>{isFutureDue(t.due)&&<div style={{fontSize:10,color:"#2dd4bf",marginTop:4,lineHeight:1.4}}>Assignees are emailed on the morning of {dueDateLabel(t.due)}, not today.</div>}</div>
        <div><label style={{fontSize:11,color:"#737373",display:"block",marginBottom:3}}>Priority</label><select value={t.priority||"normal"} onChange={e=>setT({...t,priority:e.target.value})} style={inputStyle}><option value="normal">Normal</option><option value="high">High</option><option value="low">Low</option></select></div>
        </div>
      <div style={{marginBottom:12,padding:12,borderRadius:12,background:"rgba(255,255,255,0.02)",border:"1px solid rgba(255,255,255,0.05)"}}>
        <div style={{fontSize:10,fontWeight:700,color:"#525252",letterSpacing:1.8,marginBottom:8}}>LINK THIS TASK TO</div>
        <LinkPicker value={t} onChange={next=>setT({...t,...next})} jobs={jobs} customers={customers} vendors={vendors} prospects={prospects} showDate={false}/>
        <div style={{fontSize:10,color:"#525252",marginTop:8,lineHeight:1.5}}>Whatever you link shows this task on its own page. A due date also puts it on the Delivery Calendar.</div>
      </div>
      <div style={{marginBottom:12}}><label style={{fontSize:11,color:"#737373",display:"block",marginBottom:3}}>Assign</label><div style={{display:"flex",gap:4,flexWrap:"wrap"}}>{reps.filter(r=>!r.id.includes("SEED_FLAG")&&isSalesRep(r)).map(r=>{const on=(t.assignees||[]).includes(r.name);return <button key={r.id} onClick={()=>setT({...t,assignees:on?(t.assignees||[]).filter(a=>a!==r.name):[...(t.assignees||[]),r.name]})} style={{padding:"4px 10px",borderRadius:6,border:"1px solid "+(on?"#2dd4bf":"rgba(255,255,255,0.08)"),background:on?"rgba(45,212,191,0.1)":"transparent",color:on?"#2dd4bf":"#737373",fontSize:12,cursor:"pointer",fontFamily:"inherit"}}>{r.name.split(" ")[0]}</button>})}</div></div>
      <div style={{marginBottom:12}}><label style={{fontSize:11,color:"#737373",display:"block",marginBottom:3}}>Notes</label><textarea value={t.notes||""} onChange={e=>setT({...t,notes:e.target.value})} rows={3} placeholder="Details, context, follow-ups..." style={{...inputStyle,resize:"vertical"}}/></div>
      <div style={{marginBottom:16}}><label style={{fontSize:11,color:"#737373",display:"block",marginBottom:3}}>Link</label><input value={t.link||""} onChange={e=>setT({...t,link:e.target.value})} placeholder="https://..." style={inputStyle}/></div>
      <div style={{display:"flex",gap:8,flexWrap:"wrap"}}>
        <Btn onClick={handleSave}>Save</Btn>
        <button onClick={handleSendEmail} disabled={assigneeCount===0||emailSending||!t.text?.trim()} title={assigneeCount===0?"Assign someone first to enable email":(emailSending?"Sending...":"Send this task to "+assigneeCount+" assignee"+(assigneeCount===1?"":"s")+" via email")} style={{padding:"8px 16px",borderRadius:8,border:"1px solid "+(assigneeCount===0||emailSending||!t.text?.trim()?"rgba(255,255,255,0.08)":"#a78bfa40"),background:assigneeCount===0||emailSending||!t.text?.trim()?"transparent":"rgba(167,139,250,0.08)",color:assigneeCount===0||emailSending||!t.text?.trim()?"#525252":"#a78bfa",fontSize:13,fontWeight:600,cursor:assigneeCount===0||emailSending||!t.text?.trim()?"not-allowed":"pointer",fontFamily:"inherit",display:"inline-flex",alignItems:"center",gap:6}}>{emailSending?"Sending...":"Send Email"+(assigneeCount>0?" ("+assigneeCount+")":"")}</button>
        <Btn v="danger" onClick={handleDelete}>Delete</Btn>
        <Btn v="secondary" onClick={()=>setEditTask(null)}>Cancel</Btn>
      </div>
    </div>
  </div>;
}


function TasksPage({jobs,reps,updateJob,notify,customSops,addSop,deleteSop,currentUser,customers,vendors,setPage,setSelectedJob,focusSopId,setFocusSopId}){
  const [filterRep,setFilterRep]=useState("all");
  const [filterJob,setFilterJob]=useState("all");
  const open=(customSops||[]).filter(s=>s.cat==="Task").filter(s=>{try{return JSON.parse(s.content).status!=="Done"}catch{return true}}).length;
  return <div style={{animation:"fadeUp 0.4s"}}><Header title="Tasks" sub={open+" open tasks"}/>
    <div style={{display:"flex",gap:8,marginBottom:16,flexWrap:"wrap",alignItems:"center"}}>
      <select value={filterRep} onChange={e=>setFilterRep(e.target.value)} style={{...inputStyle,width:160,padding:"6px 10px",fontSize:12}}><option value="all">Everyone</option>{reps.filter(r=>!r.id.includes("SEED_FLAG")&&isSalesRep(r)).map(r=><option key={r.id} value={r.name}>{r.name}</option>)}</select>
      <select value={filterJob} onChange={e=>setFilterJob(e.target.value)} style={{...inputStyle,width:180,padding:"6px 10px",fontSize:12}}><option value="all">All Projects</option>{jobs.map(j=><option key={j.id} value={j.id}>{j.name}</option>)}</select>
    </div>
    <TasksKanban jobs={jobs} allJobs={jobs} reps={reps} updateJob={updateJob} notify={notify} customSops={customSops} addSop={addSop} deleteSop={deleteSop} filterRep={filterRep} filterJob={filterJob} currentUser={currentUser} customers={customers} vendors={vendors} setPage={setPage} setSelectedJob={setSelectedJob} focusSopId={focusSopId} setFocusSopId={setFocusSopId}/>
  </div>;
}


// ===============================================================
// NOTES
// ===============================================================
// ===============================================================
// NOTE RICH TEXT -- one renderer, used live and when saved
// ===============================================================
// The note editor and the saved note now run through the SAME renderer, so
// what Maureen sees while she is typing is exactly what gets stored. Before,
// **bold** stayed as literal asterisks until the note was saved and reopened.
//
// The text is HTML-escaped BEFORE the markdown replacements. The output goes
// through dangerouslySetInnerHTML, so a note containing something like
// <img onerror=...> would otherwise have run as markup the moment the note was
// opened. Escaping first means the note shows those characters as typed.
//
// Order matters: ** before * (otherwise bold gets eaten as two italics), and
// the character classes stop at a newline so an unclosed marker cannot run
// away and swallow the rest of the note.
const _noteEscape=(v)=>String(v==null?"":v).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;");
const noteInlineHtml=(line)=>_noteEscape(line)
  .replace(/\*\*([^*\n]+)\*\*/g,"<b>$1</b>")
  .replace(/__([^_\n]+)__/g,"<u>$1</u>")
  .replace(/\*([^*\n]+)\*/g,"<i>$1</i>");

// onToggle is optional. The saved note passes it so the checkboxes tick; the
// live preview leaves it off so the preview never writes to a note.
function NoteBody({text,onToggle}){
  const rows=String(text==null?"":text).split("\n");
  const hit=(i)=>{if(onToggle)onToggle(i)};
  const cur=onToggle?"pointer":"default";
  return <div style={{fontSize:14,color:"#c4c4c4",lineHeight:1.9}}>
    {rows.map((line,i)=>{
      if(line.startsWith("[x] "))return <div key={i} style={{display:"flex",gap:10,alignItems:"center",padding:"4px 0",cursor:cur}}><div style={{flexShrink:0}}><Check checked={true} size={18} onChange={()=>hit(i)}/></div><span onClick={()=>hit(i)} style={{textDecoration:"line-through",color:"#525252",cursor:cur}} dangerouslySetInnerHTML={{__html:noteInlineHtml(line.slice(4))}}/></div>;
      if(line.startsWith("[ ] "))return <div key={i} style={{display:"flex",gap:10,alignItems:"center",padding:"4px 0",cursor:cur}}><div style={{flexShrink:0}}><Check checked={false} size={18} onChange={()=>hit(i)}/></div><span onClick={()=>hit(i)} style={{cursor:cur}} dangerouslySetInnerHTML={{__html:noteInlineHtml(line.slice(4))}}/></div>;
      if(line.startsWith("- "))return <div key={i} style={{display:"flex",gap:10,alignItems:"flex-start",padding:"3px 0"}}><div style={{width:6,height:6,borderRadius:"50%",background:"#2dd4bf",marginTop:8,flexShrink:0}}/><span dangerouslySetInnerHTML={{__html:noteInlineHtml(line.slice(2))}}/></div>;
      if(!line)return <div key={i} style={{padding:"2px 0",minHeight:16}}/>;
      return <div key={i} style={{padding:"2px 0"}} dangerouslySetInnerHTML={{__html:noteInlineHtml(line)}}/>;
    })}
  </div>;
}

const NOTE_PREVIEW_HINT="Bold, italic, underline, bullets and checklists format here as you type. Nothing needs to be saved first.";

function NotesView({customSops,addSop,deleteSop,jobs,reps,customers,vendors,notify,triggerPrint,setPage,setSelectedJob,focusSopId,setFocusSopId}){
  const [content,setContent]=useState("");
  const [folder,setFolder]=useState("General");
  const [newFolder,setNewFolder]=useState("");
  const [showNewFolder,setShowNewFolder]=useState(false);
  const [search,setSearch]=useState("");
  const [activeNote,setActiveNote]=useState(null);
  const [editId,setEditId]=useState(null);
  const [editContent,setEditContent]=useState("");
  const editorRef=useRef(null);
  const [draftId,setDraftId]=useState(()=>"NOTE-"+Math.random().toString(36).slice(2,8));
  const [saved,setSaved]=useState(false);
  const saveTimerRef=useRef(null);
  // Links live on the note record itself, so a note written here also shows on the
  // job / customer / vendor / prospect it belongs to, and on the Delivery Calendar.
  const [linkDraft,setLinkDraft]=useState({});
  const [showDraftLinks,setShowDraftLinks]=useState(false);
  const [showViewLinks,setShowViewLinks]=useState(false);
  const [viewLinks,setViewLinks]=useState({});


  const notes=(customSops||[]).filter(s=>s.cat==="Notes").sort((a,b)=>b.id.localeCompare(a.id));
  const parseNote=(n)=>{try{return JSON.parse(n.content)}catch{return{text:n.content,folder:"General"}}};
  const allFolders=[...new Set(["General",...notes.map(n=>(parseNote(n).folder||"General"))])].sort();
  const folders=["All",...allFolders];
  const filtered=notes.filter(n=>{if(search){const q=search.toLowerCase();if(!n.title.toLowerCase().includes(q)&&!(parseNote(n).text||"").toLowerCase().includes(q))return false}if(folder!=="All"&&(parseNote(n).folder||"General")!==folder)return false;return true});
  const prospectList=getProspectList(customSops);
  // Opened from the calendar or from a linked record: jump straight to that note.
  useEffect(()=>{
    if(!focusSopId)return;
    if(notes.some(n=>n.id===focusSopId)){setActiveNote(focusSopId);setEditId(null);setShowViewLinks(false);if(setFocusSopId)setFocusSopId(null)}
  },[focusSopId,customSops]);


  // Auto-save as you type
  const persistDraft=(text,links)=>{const title=text.split("\n")[0].replace(/^#+\s*/,"").slice(0,60)||"Untitled";const data={text,folder:folder==="All"?"General":folder,date:new Date().toISOString(),...resolveLinkNames({...(links||{})},{jobs,customers,vendors,prospects:prospectList})};const existing=(customSops||[]).find(s=>s.id===draftId);if(existing)deleteSop(draftId);addSop({id:draftId,title,cat:"Notes",icon:"file",content:JSON.stringify(data),custom:true});setSaved(true)};
  const autoSave=(text)=>{setContent(text);setSaved(false);if(saveTimerRef.current)clearTimeout(saveTimerRef.current);if(!text.trim())return;saveTimerRef.current=setTimeout(()=>persistDraft(text,linkDraft),800)};
  // Changing a link on a note that already has text saves it right away, so the
  // link can never be lost by clicking away before the typing timer fires.
  const changeDraftLinks=(next)=>{setLinkDraft(next);if(content.trim())persistDraft(content,next)};


  const finishNote=()=>{if(!content.trim())return;const id=draftId;setContent("");setActiveNote(id);setDraftId("NOTE-"+Math.random().toString(36).slice(2,8));setSaved(false);setLinkDraft({});setShowDraftLinks(false)};


  const updateNote=(note,newText)=>{const data=parseNote(note);const title=(newText||data.text||"").split("\n")[0].replace(/^#+\s*/,"").slice(0,60)||"Untitled";addSop({...note,title,content:JSON.stringify({...data,text:newText||data.text})});notify("Saved")};
  const toggleItem=(note,idx)=>{const data=parseNote(note);const lines=(data.text||"").split("\n");if(idx<lines.length){const l=lines[idx];if(l.startsWith("[x] "))lines[idx]="[ ] "+l.slice(4);else if(l.startsWith("[ ] "))lines[idx]="[x] "+l.slice(4);updateNote(note,lines.join("\n"))}};
  const exportPDF=(note)=>{const data=parseNote(note);const body=String(data.text||"").split("<").join("&lt;");const html="<div style=\"font-family:sans-serif;max-width:700px;margin:0 auto;padding:40px\"><h1>"+note.title+"</h1><div style=\"font-size:12px;color:#888;margin-bottom:20px\">"+(data.date?new Date(data.date).toLocaleDateString():"")+"</div><div style=\"font-size:14px;line-height:1.8;white-space:pre-wrap\">"+body+"</div></div>";if(triggerPrint)triggerPrint(note.title,html);else{const w=window.open("","_blank");w.document.write(html);w.print()}};
  const createFolder=()=>{if(!newFolder.trim())return;setFolder(newFolder.trim());setShowNewFolder(false);setNewFolder("");notify("Folder created")};


  // Toolbar actions - insert at cursor
  const insertAt=(prefix,suffix)=>{const el=editorRef.current;if(!el)return;const start=el.selectionStart;const end=el.selectionEnd;const text=content;const selected=text.slice(start,end);const newText=text.slice(0,start)+prefix+selected+suffix+text.slice(end);autoSave(newText);setTimeout(()=>{el.selectionStart=start+prefix.length;el.selectionEnd=start+prefix.length+selected.length;el.focus()},10)};
  const insertLine=(prefix)=>{const el=editorRef.current;if(!el)return;const pos=el.selectionStart;const before=content.slice(0,pos);const needsNewline=before.length>0&&!before.endsWith("\n");autoSave(before+(needsNewline?"\n":"")+prefix+content.slice(pos));setTimeout(()=>{el.selectionStart=el.selectionEnd=pos+(needsNewline?1:0)+prefix.length;el.focus()},10)};


  const viewing=activeNote?notes.find(n=>n.id===activeNote):null;
  const viewData=viewing?parseNote(viewing):null;


  return <div className="notes-layout" style={{display:"flex",gap:16,minHeight:400}}>
    {/* Sidebar */}
    <div style={{width:220,flexShrink:0,display:"flex",flexDirection:"column",gap:8}}>
      <input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search..." style={{...inputStyle,padding:"8px 12px",fontSize:12}}/>
      <div style={{display:"flex",gap:4,flexWrap:"wrap"}}>{folders.map(f=><button key={f} onClick={()=>setFolder(f)} style={{padding:"3px 8px",borderRadius:6,border:"none",background:folder===f?"#2dd4bf":"rgba(255,255,255,0.04)",color:folder===f?"#000":"#737373",fontSize:10,fontWeight:folder===f?600:400,cursor:"pointer",fontFamily:"inherit"}}>{f}</button>)}<button onClick={()=>setShowNewFolder(true)} style={{padding:"3px 8px",borderRadius:6,border:"1px dashed rgba(255,255,255,0.1)",background:"transparent",color:"#525252",fontSize:10,cursor:"pointer",fontFamily:"inherit"}}>+</button></div>
      {showNewFolder&&<div style={{display:"flex",gap:4}}><input value={newFolder} onChange={e=>setNewFolder(e.target.value)} onKeyDown={e=>{if(e.key==="Enter")createFolder()}} placeholder="Name" autoFocus style={{...inputStyle,padding:"4px 8px",fontSize:11,flex:1}}/><Btn style={{fontSize:10,padding:"3px 8px"}} onClick={createFolder}>Add</Btn></div>}
      <div style={{flex:1,overflow:"auto",display:"flex",flexDirection:"column",gap:3}}>
        <div onClick={()=>{setActiveNote(null);setEditId(null);setContent("")}} style={{padding:"8px 10px",borderRadius:8,background:!activeNote?"rgba(45,212,191,0.06)":"transparent",border:"1px solid "+(!activeNote?"rgba(45,212,191,0.12)":"transparent"),cursor:"pointer"}}><div style={{fontSize:12,fontWeight:600,color:"#2dd4bf"}}>+ New Note</div></div>
        {filtered.map(n=>{const d=parseNote(n);return <div key={n.id} onClick={()=>{setActiveNote(n.id);setEditId(null)}} style={{padding:"8px 10px",borderRadius:8,background:activeNote===n.id?"rgba(255,255,255,0.03)":"transparent",border:"1px solid "+(activeNote===n.id?"rgba(255,255,255,0.06)":"transparent"),cursor:"pointer"}}><div style={{fontSize:12,fontWeight:600,color:activeNote===n.id?"#f0f0f0":"#a3a3a3",overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{n.title}</div><div style={{fontSize:10,color:"#525252",display:"flex",alignItems:"center",gap:5,flexWrap:"wrap"}}>{d.date?new Date(d.date).toLocaleDateString():""}{d.calDate?<span style={{color:"#fbbf24",fontFamily:"'JetBrains Mono',monospace"}}>{d.calDate}</span>:null}{getLinks(d).map(l=><span key={l.k} title={l.label+": "+l.name} style={{width:6,height:6,borderRadius:"50%",background:l.color,display:"inline-block",flexShrink:0}}/>)}</div></div>})}
      </div>
    </div>


    {/* Main editor area */}
    <div style={{flex:1,minWidth:0,display:"flex",flexDirection:"column"}}>


      {/* NEW NOTE: Always-ready editor */}
      {!activeNote&&<div style={{flex:1,display:"flex",flexDirection:"column"}}>
        {/* Toolbar */}
        <div style={{display:"flex",gap:4,marginBottom:8,flexWrap:"wrap",alignItems:"center"}}>
          <button onClick={()=>insertAt("**","**")} style={{padding:"4px 10px",borderRadius:6,border:"1px solid rgba(255,255,255,0.08)",background:"transparent",color:"#a3a3a3",cursor:"pointer",fontFamily:"inherit",fontWeight:700,fontSize:11}}>Bold</button>
          <button onClick={()=>insertAt("*","*")} style={{padding:"4px 10px",borderRadius:6,border:"1px solid rgba(255,255,255,0.08)",background:"transparent",color:"#a3a3a3",cursor:"pointer",fontFamily:"inherit",fontStyle:"italic",fontSize:11}}>Italic</button>
          <button onClick={()=>insertAt("__","__")} style={{padding:"4px 10px",borderRadius:6,border:"1px solid rgba(255,255,255,0.08)",background:"transparent",color:"#a3a3a3",cursor:"pointer",fontFamily:"inherit",textDecoration:"underline",fontSize:11}}>Underline</button>
          <div style={{width:1,height:20,background:"rgba(255,255,255,0.06)",margin:"0 4px"}}/>
          <button onClick={()=>insertLine("- ")} style={{padding:"4px 10px",borderRadius:6,border:"1px solid rgba(255,255,255,0.08)",background:"transparent",color:"#a3a3a3",cursor:"pointer",fontFamily:"inherit",fontSize:11}}>Bullet</button>
          <button onClick={()=>insertLine("[ ] ")} style={{padding:"4px 10px",borderRadius:6,border:"1px solid rgba(255,255,255,0.08)",background:"transparent",color:"#2dd4bf",cursor:"pointer",fontFamily:"inherit",fontSize:11}}>Checklist</button>
          <div style={{width:1,height:20,background:"rgba(255,255,255,0.06)",margin:"0 4px"}}/>
          <select value={folder==="All"?"General":folder} onChange={e=>{if(e.target.value==="__new")setShowNewFolder(true);else setFolder(e.target.value)}} style={{...inputStyle,width:110,padding:"4px 8px",fontSize:11}}>{[...new Set(["General",...allFolders])].map(f=><option key={f}>{f}</option>)}<option value="__new">+ Folder</option></select>
          {(()=>{const lc=getLinks(linkDraft).length+(linkDraft.calDate?1:0);const hot=showDraftLinks||lc>0;return <button onClick={()=>setShowDraftLinks(v=>!v)} title="Attach this note to a project, customer, vendor or prospect, and put it on the Delivery Calendar" style={{padding:"4px 10px",borderRadius:6,border:"1px solid "+(hot?"rgba(45,212,191,0.4)":"rgba(255,255,255,0.08)"),background:showDraftLinks?"rgba(45,212,191,0.08)":"transparent",color:hot?"#2dd4bf":"#a3a3a3",cursor:"pointer",fontFamily:"inherit",fontSize:11,display:"inline-flex",alignItems:"center",gap:5,transition:"all 0.15s"}}><span style={{display:"flex",flexShrink:0}}><I n="link" s={11}/></span>Link{lc>0?" ("+lc+")":""}</button>})()}
          <div style={{marginLeft:"auto",display:"flex",alignItems:"center",gap:8}}>
            {content.trim()&&<span style={{fontSize:11,color:saved?"#34d399":"#525252"}}>{saved?"Saved":"..."}</span>}
            {content.trim()&&<Btn v="ghost" style={{fontSize:11,padding:"4px 10px"}} onClick={finishNote}>Done</Btn>}
          </div>
        </div>
        {showDraftLinks&&<div style={{marginBottom:10,padding:12,borderRadius:12,background:"#0a0a0a",border:"1px solid rgba(45,212,191,0.18)",animation:"fadeUp 0.2s"}}>
          <div style={{fontSize:10,fontWeight:700,color:"#525252",letterSpacing:1.8,marginBottom:8}}>LINK THIS NOTE TO</div>
          <LinkPicker value={linkDraft} onChange={changeDraftLinks} jobs={jobs} customers={customers} vendors={vendors} prospects={prospectList} dateLabel="On calendar"/>
          <div style={{fontSize:10,color:"#525252",marginTop:8,lineHeight:1.5}}>Linked records show this note on their own page. A calendar date puts it on the Delivery Calendar.</div>
        </div>}
        {!showDraftLinks&&(getLinks(linkDraft).length>0||linkDraft.calDate)?<div style={{marginBottom:8}}><LinkChips data={linkDraft} onOpen={l=>openLink(l,{setPage,setSelectedJob})}/></div>:null}
        {/* Editor */}
        <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:12,flex:1,minHeight:0}} className="resp-grid-2">
        <textarea ref={editorRef} value={content} onChange={e=>autoSave(e.target.value)} onKeyDown={e=>{if(e.key==="Enter"&&!e.shiftKey){const lines=content.slice(0,e.target.selectionStart).split("\n");const last=lines[lines.length-1]||"";if(last.startsWith("[ ] ")||last.startsWith("[x] ")){e.preventDefault();autoSave(content.slice(0,e.target.selectionStart)+"\n[ ] "+content.slice(e.target.selectionEnd))}else if(last.startsWith("- ")){e.preventDefault();autoSave(content.slice(0,e.target.selectionStart)+"\n- "+content.slice(e.target.selectionEnd))}}}} placeholder={"Start typing...\n\nFirst line becomes the title.\nAuto-saves as you type."} style={{flex:1,width:"100%",padding:20,background:"#000",border:"1px solid rgba(255,255,255,0.06)",borderRadius:14,color:"#e5e5e5",fontSize:15,lineHeight:1.8,fontFamily:"inherit",resize:"none",minHeight:320,outline:"none"}}/>
        <div style={{background:"#000",border:"1px solid rgba(45,212,191,0.14)",borderRadius:14,padding:20,minHeight:320,overflowY:"auto"}}>
          <div style={{fontSize:10,fontWeight:700,color:"#525252",letterSpacing:1.8,marginBottom:10}}>LIVE PREVIEW</div>
          {content.trim()?<NoteBody text={content}/>:<div style={{fontSize:12.5,color:"#333",lineHeight:1.7}}>{NOTE_PREVIEW_HINT}</div>}
        </div>
        </div>
      </div>}


      {/* VIEW existing note */}
      {viewing&&!editId&&<div>
        <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",marginBottom:16,gap:12,flexWrap:"wrap"}}>
          <div style={{flex:1}}><div style={{fontSize:22,fontWeight:800,color:"#f0f0f0",marginBottom:4}}>{viewing.title}</div><div style={{fontSize:12,color:"#525252"}}>{viewData?.date?new Date(viewData.date).toLocaleDateString():""}{viewData?.folder&&viewData.folder!=="General"?" | "+viewData.folder:""}</div>{(getLinks(viewData).length>0||viewData?.calDate)?<div style={{marginTop:8}}><LinkChips data={viewData} onOpen={l=>openLink(l,{setPage,setSelectedJob})}/></div>:null}</div>
          <div style={{display:"flex",gap:6,flexShrink:0}}><Btn v="ghost" style={{fontSize:11,padding:"4px 10px"}} onClick={()=>{setViewLinks({...(viewData||{})});setShowViewLinks(v=>!v)}}>Links</Btn><Btn v="ghost" style={{fontSize:11,padding:"4px 10px"}} onClick={()=>{setEditId(viewing.id);setEditContent(viewData?.text||"")}}>Edit</Btn><Btn v="ghost" style={{fontSize:11,padding:"4px 10px"}} onClick={()=>exportPDF(viewing)}>PDF</Btn><Btn v="danger" style={{fontSize:11,padding:"4px 10px"}} onClick={()=>{deleteSop(viewing.id);setActiveNote(null);notify("Deleted")}}>Delete</Btn></div>
        </div>
        {showViewLinks&&<div style={{marginBottom:16,padding:12,borderRadius:12,background:"#0a0a0a",border:"1px solid rgba(45,212,191,0.18)",animation:"fadeUp 0.2s"}}>
          <div style={{fontSize:10,fontWeight:700,color:"#525252",letterSpacing:1.8,marginBottom:8}}>LINK THIS NOTE TO</div>
          <LinkPicker value={viewLinks} onChange={setViewLinks} jobs={jobs} customers={customers} vendors={vendors} prospects={prospectList} dateLabel="On calendar"/>
          <div style={{display:"flex",gap:8,marginTop:10,alignItems:"center",flexWrap:"wrap"}}>
            <Btn style={{fontSize:11,padding:"5px 12px"}} onClick={()=>{const merged=resolveLinkNames({...(viewData||{}),...viewLinks},{jobs,customers,vendors,prospects:prospectList});addSop({...viewing,content:JSON.stringify(merged)});setShowViewLinks(false);notify("Links saved")}}>Save Links</Btn>
            <Btn v="secondary" style={{fontSize:11,padding:"5px 12px"}} onClick={()=>setShowViewLinks(false)}>Cancel</Btn>
            <span style={{fontSize:10,color:"#525252"}}>A calendar date puts this note on the Delivery Calendar.</span>
          </div>
        </div>}
        <NoteBody text={viewData?.text||""} onToggle={(idx)=>toggleItem(viewing,idx)}/>
      </div>}


      {/* EDIT existing note */}
      {editId&&<div style={{flex:1,display:"flex",flexDirection:"column"}}>
        <div style={{display:"flex",gap:4,marginBottom:8}}>
          <button onClick={()=>{const el=document.getElementById("editTA");if(el){const s=el.selectionStart,e2=el.selectionEnd,sel=editContent.slice(s,e2);setEditContent(editContent.slice(0,s)+"**"+sel+"**"+editContent.slice(e2))}}} style={{width:30,height:30,borderRadius:6,border:"1px solid rgba(255,255,255,0.08)",background:"transparent",color:"#a3a3a3",cursor:"pointer",fontWeight:700,fontSize:13,fontFamily:"inherit"}}>B</button>
          <button onClick={()=>{const el=document.getElementById("editTA");if(el){const s=el.selectionStart,e2=el.selectionEnd,sel=editContent.slice(s,e2);setEditContent(editContent.slice(0,s)+"*"+sel+"*"+editContent.slice(e2))}}} style={{width:30,height:30,borderRadius:6,border:"1px solid rgba(255,255,255,0.08)",background:"transparent",color:"#a3a3a3",cursor:"pointer",fontStyle:"italic",fontSize:13,fontFamily:"inherit"}}>I</button>
          <button onClick={()=>{const el=document.getElementById("editTA");if(el){const s=el.selectionStart,e2=el.selectionEnd,sel=editContent.slice(s,e2);setEditContent(editContent.slice(0,s)+"__"+sel+"__"+editContent.slice(e2))}}} style={{width:30,height:30,borderRadius:6,border:"1px solid rgba(255,255,255,0.08)",background:"transparent",color:"#a3a3a3",cursor:"pointer",textDecoration:"underline",fontSize:13,fontFamily:"inherit"}}>U</button>
          <div style={{width:1,height:20,background:"rgba(255,255,255,0.06)",margin:"0 4px"}}/>
          <button onClick={()=>setEditContent(c=>c+(c?"\n":"")+"- ")} style={{width:30,height:30,borderRadius:6,border:"1px solid rgba(255,255,255,0.08)",background:"transparent",color:"#a3a3a3",cursor:"pointer",fontSize:14,fontFamily:"inherit"}}>*</button>
          <button onClick={()=>setEditContent(c=>c+(c?"\n":"")+"[ ] ")} style={{width:30,height:30,borderRadius:6,border:"1px solid rgba(255,255,255,0.08)",background:"transparent",color:"#2dd4bf",cursor:"pointer",fontSize:11,fontFamily:"inherit"}}>&#9745;</button>
        </div>
        <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:12,flex:1,minHeight:0}} className="resp-grid-2">
        <textarea id="editTA" value={editContent} onChange={e=>setEditContent(e.target.value)} style={{flex:1,width:"100%",padding:20,background:"#000",border:"1px solid rgba(167,139,250,0.15)",borderRadius:14,color:"#e5e5e5",fontSize:15,lineHeight:1.8,fontFamily:"inherit",resize:"none",minHeight:320,outline:"none"}}/>
        <div style={{background:"#000",border:"1px solid rgba(167,139,250,0.15)",borderRadius:14,padding:20,minHeight:320,overflowY:"auto"}}>
          <div style={{fontSize:10,fontWeight:700,color:"#525252",letterSpacing:1.8,marginBottom:10}}>LIVE PREVIEW</div>
          {editContent.trim()?<NoteBody text={editContent}/>:<div style={{fontSize:12.5,color:"#333",lineHeight:1.7}}>{NOTE_PREVIEW_HINT}</div>}
        </div>
        </div>
        <div style={{display:"flex",gap:8,marginTop:10}}>
          <Btn onClick={()=>{const note=notes.find(n=>n.id===editId);if(note)updateNote(note,editContent);setEditId(null);setActiveNote(editId)}}>Save</Btn>
          <Btn v="secondary" onClick={()=>setEditId(null)}>Cancel</Btn>
        </div>
      </div>}
    </div>
  </div>;
}


function NotesPage({customSops,addSop,deleteSop,jobs,reps,customers,vendors,notify,triggerPrint,setPage,setSelectedJob,focusSopId,setFocusSopId}){
  return <div style={{animation:"fadeUp 0.4s"}}><Header title="Notes" sub={(customSops||[]).filter(s=>s.cat==="Notes").length+" notes saved"}/><NotesView customSops={customSops} addSop={addSop} deleteSop={deleteSop} jobs={jobs} reps={reps} customers={customers} vendors={vendors} notify={notify} triggerPrint={triggerPrint} setPage={setPage} setSelectedJob={setSelectedJob} focusSopId={focusSopId} setFocusSopId={setFocusSopId}/></div>;
}


function BrainPage({jobs,allJobs,jobNum,reps,lineItems,vendors,customers,getJobFinancials,getJobItems,_commissionFor,_bankTxnHash,brainQuery,setBrainQuery,customSops,addSop:_rawAddSop,deleteSop:_rawDeleteSop,brainLoading,setBrainLoading,brainHistory,setBrainHistory,updateJob:_rawUpdateJob,addJob:_rawAddJob,updateLineItem:_rawUpdateLineItem,addLineItem:_rawAddLineItem,deleteLineItem:_rawDeleteLineItem,updateRep:_rawUpdateRep,addRep:_rawAddRep,addCustomer:_rawAddCustomer,updateCustomer:_rawUpdateCustomer,addVendor:_rawAddVendor,updateVendor:_rawUpdateVendor,notify,setPage,deleteJob:_rawDeleteJob,pendingBrainFile,setPendingBrainFile,pendingBrainEmail,setPendingBrainEmail,currentUser,lineItemShipTos,jobReportDate,userRole,setJobs,forceDeleteLineItem,forceDeleteCustomer,forceDeleteVendor,forceDeleteRep,confirmJobId,changeVendorCatalog}){
  // ==============================================================
  // UNDO RECORDING (Oct 7 2026)
  // While a confirmed batch of Brain actions runs, every write the Brain makes goes through
  // these recorders, which keep what the record looked like before (first time it is touched
  // in the batch) and after (the last write). Outside a confirmed batch they pass straight
  // through. The batch is saved to sops BRAIN_UNDO_LOG and undo_last_action puts it back.
  // ==============================================================
  const brainCatalogExecuting=useRef(false);
  const brainUndoRec=useRef(null);
  const brainUndoCache=useRef(null);
  const _uRec=()=>brainUndoRec.current;
  const _uClone=(o)=>{if(o===undefined)return undefined;try{return JSON.parse(JSON.stringify(o))}catch{return null}};
  const _uKeep=(v)=>v===undefined?{__u:1}:_uClone(v);
  const _uFrom=(rec,base)=>{const o={};Object.keys(base).forEach(k=>{o[k]=_uKeep(rec?rec[k]:undefined)});return o};
  const addSop=(x)=>{const g=_uRec();if(g&&x&&x.id){let e=g.entries.find(z=>z.k==='sop'&&z.id===x.id);if(!e){const cur=(customSops||[]).find(z=>z&&z.id===x.id);e={k:'sop',id:x.id,before:_uClone(cur||null)};g.entries.push(e)}e.after=_uClone(x)}return _rawAddSop(x)};
  const deleteSop=(id)=>{const g=_uRec();if(g&&id){let e=g.entries.find(z=>z.k==='sop'&&z.id===id);if(!e){const cur=(customSops||[]).find(z=>z&&z.id===id);e={k:'sop',id,before:_uClone(cur||null)};g.entries.push(e)}e.after=null}return _rawDeleteSop(id)};
  // A field update: keep the value each field had before the batch, and the value it was set to.
  const _uPatch=(k,id,u,list)=>{const g=_uRec();if(!g||!id||!u||typeof u!=='object')return;const added=g.entries.find(z=>z.k===k&&z.op==='add'&&z.id===id);if(added){Object.keys(u).forEach(f=>{if(f!=='auditTrail')added.after[f]=_uClone(u[f])});return}const cur=(list||[]).find(z=>z&&z.id===id);if(!cur)return;let e=g.entries.find(z=>z.k===k&&z.op==='update'&&z.id===id);if(!e){e={k,op:'update',id,before:{},after:{}};g.entries.push(e)}const keys=Object.keys(u).filter(f=>f!=='auditTrail');const extra=k==='job'?[...(keys.includes('phase')?['closedDate']:[]),...(keys.includes('paymentStatus')?['endDate']:[])]:[];[...keys,...extra].forEach(f=>{if(!(f in e.before))e.before[f]=_uKeep(cur[f])});keys.forEach(f=>{e.after[f]=_uClone(u[f])})};
  const _uAdd=(k,obj,prefix)=>{const g=_uRec();let x=obj;if(g&&x&&typeof x==='object'){if(!x.id)x={...x,id:prefix+Date.now()+'-'+Math.random().toString(36).slice(2,7)};g.entries.push({k,op:'add',id:x.id,after:_uClone(x)})}return x};
  const updateJob=(id,u)=>{_uPatch('job',id,u,jobs);return _rawUpdateJob(id,u)};
  const addJob=(job)=>{const r=_rawAddJob(job);const fid=(typeof r==='string'&&r)||(job&&job.id);const g=_uRec();if(g&&fid)g.entries.push({k:'job',op:'add',id:fid,after:_uClone({...job,id:fid})});return r};
  // Waits until a new job is in the database and returns the id it got (another tab may have taken the first one).
  const _uConfirmJob=async(id)=>{let f=id;try{f=confirmJobId?await confirmJobId(id):id}catch{f=id}f=f||id;if(f!==id){const g=_uRec();if(g)g.entries.forEach(e=>{if(e.k==='job'&&e.op==='add'&&e.id===id){e.id=f;if(e.after)e.after.id=f}})}return f};
  const deleteJob=(id)=>{const g=_uRec();if(g&&id){const cur=(jobs||[]).find(j=>j.id===id);if(cur)g.entries.push({k:'job',op:'delete',id,before:_uClone(cur),items:_uClone((lineItems||[]).filter(i=>i&&i.jobId===id))})}return _rawDeleteJob(id)};
  const updateLineItem=(id,u)=>{_uPatch('li',id,u,lineItems);return _rawUpdateLineItem(id,u)};
  const addLineItem=(item)=>_rawAddLineItem(_uAdd('li',item,'LI-'));
  const deleteLineItem=(id)=>{const g=_uRec();if(g&&id){const ai=g.entries.findIndex(z=>z.k==='li'&&z.op==='add'&&z.id===id);if(ai>=0)g.entries.splice(ai,1);else{const cur=(lineItems||[]).find(i=>i&&i.id===id);if(cur)g.entries.push({k:'li',op:'delete',id,before:_uClone(cur)})}}return _rawDeleteLineItem(id)};
  const addCustomer=(c)=>_rawAddCustomer(_uAdd('cust',c,'C-'));
  const updateCustomer=(id,u)=>{_uPatch('cust',id,u,customers);return _rawUpdateCustomer(id,u)};
  const addVendor=(v)=>_rawAddVendor(_uAdd('vend',v,'V-'));
  const updateVendor=(id,u)=>{_uPatch('vend',id,u,vendors);return _rawUpdateVendor(id,u)};
  const addRep=(r)=>_rawAddRep(_uAdd('rep',r,'S-'));
  const updateRep=(id,u)=>{_uPatch('rep',id,u,reps);return _rawUpdateRep(id,u)};
  // Sales-role scoping: the Brain must only know what the logged-in user is allowed
  // to see. jobs arrives pre-filtered (visibleJobs), but line items arrive
  // unfiltered -- without this filter a sales login could ask the Brain about other
  // reps' jobs, costs, and margins and get real answers. Office and admin are
  // untouched (they see all jobs in the UI already).
  // Period locks: the DB refuses writes into closed periods; the Brain checks first
  // so the user gets a clear answer instead of a silent failure.
  const [brainLocks,setBrainLocks]=useState([]);
  useEffect(()=>{db.fetchPeriodLocks().then(l=>{if(l)setBrainLocks(l)}).catch(()=>{})},[]);
  const _brainClosed=new Set((brainLocks||[]).filter(l=>l.status==='closed').map(l=>l.period));
  const _brainLockCheck=(d)=>{const mp=String(d||'').slice(0,7);return _brainClosed.has(mp)?('Period '+mp+' is closed. Date the entry in an open period, or have an admin reopen it from Financials > Close.'):null};
  // The company's purchase history with each vendor is open to every login (vendor_purchase_history); sales logins
  // get it without dollars. Kept before the sales filter below, which scopes everything else.
  const _companyJobs=allJobs||jobs;const _companyLineItems=lineItems;
  if(currentUser&&currentUser.role==='sales'){
    const _visIds=new Set((jobs||[]).map(j=>j.id));
    lineItems=(lineItems||[]).filter(li=>_visIds.has(li.jobId));
  }
  const [brainFile, setBrainFile] = useState(null);
  const [brainFilePreview, setBrainFilePreview] = useState(null);
  const [brainFileContext, setBrainFileContext] = useState(null);
  // Most recent binary attachment in this Brain session (paperclip upload or file
  // loaded from the Files page). Lets tools like attach_file_to_bill use the file
  // the user just attached without needing a URL or re-supplied base64 -- the model
  // cannot re-emit megabytes of base64 into tool arguments, which is why 'attach
  // this PDF to the bill' previously failed. Reported by Maureen Jul 17 2026.
  const brainLastFileRef = useRef(null);
  const brainFileRef = React.useRef(null);
  const brainCatalogFileRef = React.useRef(null);
  const [brainEmailSending, setBrainEmailSending] = useState(false);
  // Consume pending file from Files page (Read with Brain)
  useEffect(()=>{
    if(pendingBrainFile){
      setBrainFileContext(pendingBrainFile);
      try{const _db=(pendingBrainFile.blocks||[]).find(b=>b&&(b.type==='document'||b.type==='image')&&b.source&&b.source.type==='base64'&&b.source.data);if(_db)brainLastFileRef.current={name:pendingBrainFile.name||'attachment',base64:_db.source.data,mediaType:_db.source.media_type||'application/pdf'};}catch{}
      setPendingBrainFile(null);
      notify('Loaded "'+pendingBrainFile.name+'" into Brain. Ask away.');
    }
  },[pendingBrainFile]);
  const history=brainHistory;const setHistory=setBrainHistory;
  // === BRAIN MEMORY SYSTEM ===
  const [brainMemory, setBrainMemory] = useState([]);
  const memoryLoaded = useRef(false);
  useEffect(() => {
    if (memoryLoaded.current) return;
    memoryLoaded.current = true;
    const existing = (customSops || []).filter(s => s.cat === "BrainMemory");
    if (existing.length > 0) setBrainMemory(existing);
  }, [customSops]);
  const saveMemory = (category, content, metadata) => {
    const id = "MEM-" + category.replace(/\s+/g, "-").toLowerCase() + "-" + Date.now();
    const mem = { id, title: category, cat: "BrainMemory", icon: "brain", content: JSON.stringify({ text: content, metadata: metadata || {}, updatedAt: new Date().toISOString() }), custom: true };
    addSop(mem); setBrainMemory(p => [...p.filter(m => m.title !== category), mem]); return mem;
  };
  const updateMemory = (category, content, metadata) => {
    const existing = brainMemory.find(m => m.title === category);
    if (existing) {
      let parsed = {}; try { parsed = JSON.parse(existing.content); } catch {}
      const updated = { ...existing, content: JSON.stringify({ ...parsed, text: content, metadata: { ...parsed.metadata, ...metadata }, updatedAt: new Date().toISOString() }) };
      addSop(updated); setBrainMemory(p => p.map(m => m.title === category ? updated : m)); return updated;
    }
    return saveMemory(category, content, metadata);
  };
  const getMemoryText = () => {
    if (brainMemory.length === 0) return "";
    return brainMemory.map(m => { try { const d = JSON.parse(m.content); return "## " + m.title + " (updated: " + (d.updatedAt || "unknown") + ")\n" + d.text; } catch { return "## " + m.title + "\n" + m.content; } }).join("\n\n");
  };
  const suggestedQueries=["What were Q3 gross profit dollars by sales rep?",...((userRole||(currentUser&&currentUser.role)||"admin")==="admin"?["Show me the P&L for last quarter","Which Balance Sheet lines have no QuickBooks book balance yet?"]:[]),"Show me the Hopewell Valley job details","What is our total pipeline revenue?","Which vendor do we spend the most with?","Run a health check on the business","Draft a follow-up email for pending quotes","What anomalies should I know about?","List all jobs with deliveries pending","What are our margins by vendor?","Summarize our commission obligations","Which jobs are past due?","Compare our top 5 jobs by revenue","What is our cash position outlook?"];
  const chatRef=useRef(null);
  const [animatingIdx,setAnimatingIdx]=useState(-1);
  const [pendingActions,setPendingActions]=useState([]);
  // Agent loop state (Oct 6 2026): the conversation waiting on Confirm, and the latest
  // executeTool/buildContext so a step after a write reads the fresh records.
  const brainAgentRef=useRef(null);
  const brainLiveRef=useRef({});
  // Streaming state for the typewriter effect on Brain responses.
  // isStreaming: true while text deltas are arriving for the most recent assistant
  // message. Used to render a blinking cursor next to the live message.
  const [isStreaming,setIsStreaming]=useState(false);
  // === VOICE INPUT ===
  const [isListening, setIsListening] = useState(false);
  const [isCleaningTranscript, setIsCleaningTranscript] = useState(false);
  const recognitionRef = useRef(null);
  const listeningRef = useRef(false);
  const rawTranscriptRef = useRef("");
  // AI-powered transcript cleanup using the existing Brain API
  const cleanTranscript = async (raw) => {
    if (!raw.trim()) return raw;
    setIsCleaningTranscript(true);
    try {
      const resp = await authFetch("/api/brain", {
        method: "POST", headers: {"Content-Type": "application/json"},
        body: JSON.stringify({
          system: "You are a transcript cleaner for a furniture business called Midwest Educational Furnishings. Fix the speech-to-text transcript below. Rules:\n1. Fix capitalization, punctuation, and grammar\n2. Fix industry terms: KI, Virco, Marco, NPS (National Public Seating), Ruckus, MyPlace, STEM, CUSD, USD, DuPage, Naperville, Glenbrook, Kildeer\n3. Fix common mishearings: 'ki' -> 'KI', 'marco' -> 'Marco', 'virco' -> 'Virco', 'nps' -> 'NPS', 'see you SD' -> 'CUSD', 'do page' -> 'DuPage'\n4. Fix numbers and dollar amounts: 'three hundred dollars' -> '$300', 'twenty five' -> '25'\n5. Keep the meaning identical. Do NOT add content, rephrase, or summarize.\n6. Return ONLY the cleaned transcript text. No quotes, no explanation, no preamble.",
          messages: [{role: "user", content: "Clean this transcript:\n\n" + raw}],
          tools: []
        })
      });
      const data = await resp.json();
      const cleaned = (data.content || []).filter(b => b.type === "text").map(b => b.text).join("").trim();
      if (cleaned && cleaned.length > 0) {
        setIsCleaningTranscript(false);
        return cleaned;
      }
    } catch (e) { console.error("Transcript cleanup error:", e); }
    setIsCleaningTranscript(false);
    // Fallback: basic local cleanup
    let t = raw.trim();
    if (t.length > 0) t = t.charAt(0).toUpperCase() + t.slice(1);
    t = t.replace(/\bi\b/g, 'I');
    return t;
  };
  const startListening = () => {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) { notify("Voice input not supported on this browser"); return; }
    if (isListening) {
      // Stop listening -- clean up transcript with AI
      listeningRef.current = false;
      setIsListening(false);
      if (recognitionRef.current) { try { recognitionRef.current.stop(); } catch(e2) {} }
      recognitionRef.current = null;
      // Send raw transcript through AI for cleanup
      const raw = rawTranscriptRef.current;
      if (raw.trim()) {
        cleanTranscript(raw).then(cleaned => { setBrainQuery(cleaned); });
      }
      return;
    }
    const recognition = new SR();
    recognition.lang = "en-US";
    recognition.interimResults = true;
    recognition.continuous = true;
    recognition.maxAlternatives = 3;
    let finalTranscript = brainQuery || "";
    let interimTranscript = "";
    rawTranscriptRef.current = finalTranscript;
    recognition.onstart = () => { setIsListening(true); listeningRef.current = true; };
    recognition.onresult = (event) => {
      interimTranscript = "";
      for (let i = event.resultIndex; i < event.results.length; i++) {
        let bestIdx = 0;
        let bestConf = 0;
        for (let a = 0; a < event.results[i].length; a++) {
          if (event.results[i][a].confidence > bestConf) { bestConf = event.results[i][a].confidence; bestIdx = a; }
        }
        const t = event.results[i][bestIdx].transcript;
        if (event.results[i].isFinal) {
          finalTranscript += t + " ";
        } else {
          interimTranscript = t;
        }
      }
      rawTranscriptRef.current = finalTranscript;
      setBrainQuery(finalTranscript + interimTranscript);
    };
    recognition.onend = () => {
      if (listeningRef.current) {
        try { recognitionRef.current?.start(); } catch(e2) {
          listeningRef.current = false;
          setIsListening(false);
          recognitionRef.current = null;
        }
        return;
      }
      setIsListening(false);
      recognitionRef.current = null;
    };
    recognition.onerror = (e) => {
      if (e.error === "no-speech" && listeningRef.current) {
        try { recognitionRef.current?.start(); } catch(e2) {}
        return;
      }
      if (e.error === "aborted") return;
      listeningRef.current = false;
      setIsListening(false);
      recognitionRef.current = null;
      notify("Voice error: " + e.error);
    };
    finalTranscript = brainQuery || "";
    rawTranscriptRef.current = finalTranscript;
    recognitionRef.current = recognition;
    recognition.start();
  };
  useEffect(()=>{if(chatRef.current)chatRef.current.scrollTop=chatRef.current.scrollHeight},[history,animatingIdx,pendingActions]);


  // Tool definitions for Claude function calling
  // Helper: find job by ID or name keywords
  const findJob=(ref)=>{if(!ref)return null;const r=ref.toLowerCase();return jobs.find(j=>j.id.toLowerCase()===r)||jobs.find(j=>j.name.toLowerCase().includes(r))||jobs.find(j=>{const words=r.split(/\s+/).filter(w=>w.length>3);return words.length>0&&words.every(w=>j.name.toLowerCase().includes(w))})};
  const findVendor=(ref)=>{if(!ref)return null;const r=ref.toLowerCase();return vendors.find(v=>v.id===ref)||vendors.find(v=>v.name.toLowerCase().includes(r))};
  const findCustomer=(ref)=>{if(!ref)return null;const r=ref.toLowerCase();return customers.find(c=>c.id===ref)||customers.find(c=>c.name.toLowerCase().includes(r))};
  // ==============================================================
  // REPORTS, BOOKKEEPING AND THE QUICKBOOKS TIE-OUT (Oct 6 2026)
  // Maureen reconciles the AIOS to QuickBooks and asks the Brain for rep results by quarter.
  // These read the same records with the same rules as the pages: account exclusions and the
  // account filter (Financials), the P&L exclusions, period locks, QuickBooks book balances,
  // job report dates (Sales Portal, Financials) and the commission-earned rule (Commissions),
  // so what the Brain says matches what she sees.
  // ==============================================================
  const _bkRole=userRole||(currentUser&&currentUser.role)||'admin';
  const _bkAdminErr=()=>_bkRole==='admin'?null:{error:'Only an admin can use the Financials tools.'};
  // Files tab: the newest version of every stored file, and the searchable index of the QuickBooks spreadsheets among them.
  const _qbFiles=()=>(customSops||[]).filter(x=>x&&x.cat==='File').map(x=>{try{const d=JSON.parse(x.content);return d&&typeof d==='object'&&!Array.isArray(d)?{id:x.id,...d}:null}catch{return null}}).filter(Boolean);
  const _qbIndex=()=>buildFileIndex(_qbFiles(),{importXlsx:()=>import('xlsx'),fetchImpl:(u)=>fetchFile(u)});
  // Vendor catalogues (Vendor page and Brain): the file each VendorCatalog row points at. A priced catalogue is kept from the sales role.
  const _vcRecs=()=>catalogRecords(customSops);
  const _vcPick=async(vendor)=>{const recs=_vcRecs();if(!recs.length)return {error:'No vendor catalogues are loaded yet.'};const q=String(vendor==null?'':vendor).trim().toLowerCase();let m=recs;if(q){const exactId=recs.filter(r=>String(r.id).toLowerCase()===q);m=exactId.length?exactId:recs.filter(r=>String(r.vendorId||'').toLowerCase()===q||String(r.vendorName||'').toLowerCase().includes(q)||String(r.title||'').toLowerCase().includes(q));if(!m.length)return {error:'No catalogue matches "'+vendor+'". Loaded: '+recs.map(r=>r.vendorName).join(', ')+'.'}}if(m.length>1&&m.every(r=>r.vendorId===m[0].vendorId))m=m.slice().sort((a,b)=>String(b.edition||'').localeCompare(String(a.edition||'')));else if(m.length>1)return {error:'More than one catalogue is loaded. Say which vendor: '+m.map(r=>r.vendorName).join(', ')+'.'};try{return {rec:m[0],cat:await vcLoad(m[0],{fetchImpl:(u)=>fetch(u)})}}catch(e){return {error:'Could not open the '+m[0].vendorName+' catalogue file ('+((e&&e.message)||'error')+'). Try again in a moment.'}}};
  const _vcSrc=(rec)=>'\n\nCatalog ID: '+rec.id+'\nSource: '+rec.vendorName+' >> '+rec.title+' (edition '+(rec.edition||'unknown')+'). Page numbers are PDF pages.'+vcPdfLinks(rec).map(l=>' ['+l.label+']('+l.url+')').join('');
  const _bkIso=(d)=>d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
  const _bkIsDate=(v)=>{const x=String(v==null?'':v);if(!/^\d{4}-\d{2}-\d{2}$/.test(x))return false;const d=parseLocalDate(x);return !!d&&_bkIso(d)===x};
  const _bkMoney=(n)=>{const v=Number(n);return isFinite(v)?Math.round(v*100)/100:0};
  const _bkAmt=(v)=>{if(typeof v==='number')return isFinite(v)?_bkMoney(v):NaN;let x=String(v==null?'':v).replace(/[$,\s]/g,'');if(x==='')return NaN;const neg=/^\(.*\)$/.test(x);if(neg)x=x.slice(1,-1);if(!/^[-+]?(\d+\.?\d*|\.\d+)$/.test(x))return NaN;const n=Number(x);return isFinite(n)?_bkMoney(neg?-n:n):NaN};
  const _bkUsd=(n)=>{const v=_bkMoney(n);return (v<0?'-$':'$')+Math.abs(v).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2})};
  const _bkCell=(v)=>String(v==null?'':v).replace(/[\r\n]+/g,' ').replace(/\|/g,'/').trim()||'--';
  const _bkSopJson=(id,fb)=>{const r=(customSops||[]).find(x=>x&&x.id===id);if(!r)return fb;try{const v=JSON.parse(r.content);return v==null?fb:v}catch{return fb}};
  const _bkTxns=()=>(customSops||[]).filter(x=>x&&x.cat==='ManualTxn').map(x=>{try{const d=JSON.parse(x.content);return d&&typeof d==='object'&&!Array.isArray(d)?{id:x.id,...d}:null}catch{return null}}).filter(Boolean);
  const _bkMeta=()=>{const m=_bkSopJson('BANK_ACCOUNT_META',{});return m&&typeof m==='object'&&!Array.isArray(m)?m:{}};
  const _bkBalAccts=()=>{const d=_bkSopJson('BANK_BALANCES_GLOBAL',{});return d&&Array.isArray(d.accounts)?d.accounts.filter(a=>a&&typeof a==='object'):[]};
  // The Financials account view: excluded accounts never count; when accounts are picked in the
  // account filter, only those count.
  const _bkView=(txns)=>{const meta=_bkMeta();const all=Array.from(new Set(txns.map(t=>t.account).filter(Boolean)));const raw=Array.isArray(meta._filterSelection)?meta._filterSelection:[];const sel=raw.filter(id=>all.includes(id)&&!(meta[id]&&meta[id].excluded));return {meta,all,sel,active:sel.length>0}};
  const _bkInView=(t,v)=>!(t.account&&v.meta[t.account]&&v.meta[t.account].excluded)&&!(v.active&&!v.sel.includes(t.account));
  const _bkAcctName=(id,meta)=>{if(!id)return '--';const m=(meta||_bkMeta())[id];const b=_bkBalAccts().find(a=>a.id===id);const base=m&&m.nickname?String(m.nickname):b?String(b.name||'').trim():(String(id).length>20?String(id).slice(0,12)+'...':String(id));return base+(b&&b.mask?' ***'+b.mask:'')};
  // Which account an entry goes on: the one named (nickname, last four digits, bank name or id),
  // else the account the Financials pages are filtered to, else the busiest one in the books.
  const _bkResolveAcct=(ref,txns)=>{
    const v=_bkView(txns);const bal=_bkBalAccts();
    const known=Array.from(new Set([...v.all,...bal.map(a=>a.id),...Object.keys(v.meta).filter(k=>k&&k.charAt(0)!=='_')])).filter(Boolean);
    const r=String(ref==null?'':ref).trim();
    if(!r){if(v.sel.length)return {id:v.sel[0]};const cnt={};txns.forEach(t=>{if(t.account&&!(v.meta[t.account]&&v.meta[t.account].excluded))cnt[t.account]=(cnt[t.account]||0)+1});const top=Object.entries(cnt).sort((a,b)=>b[1]-a[1])[0];return {id:top?top[0]:'Operating'}}
    if(known.includes(r))return {id:r};
    const lr=r.toLowerCase();const one=(arr)=>arr.length===1?arr[0]:null;
    const nick=one(known.filter(id=>v.meta[id]&&String(v.meta[id].nickname||'').trim().toLowerCase()===lr));if(nick)return {id:nick};
    const mm=/(\d{4})\s*$/.exec(r);if(mm){const byMask=one(bal.filter(a=>String(a.mask||'')===mm[1]));if(byMask)return {id:byMask.id}}
    const byName=one(bal.filter(a=>String(a.name||'').trim().toLowerCase()===lr));if(byName)return {id:byName.id};
    const legacy=v.all.find(a=>String(a).toLowerCase()===lr);if(legacy)return {id:legacy};
    return {error:'No account called "'+r+'". The accounts are: '+known.map(id=>_bkAcctName(id,v.meta)).join(', ')+'.'};
  };
  // A period from tool input: from/to, quarter (1-4) with year, month (YYYY-MM), year, or period
  // ytd (default), quarter (this quarter), month (this month), all.
  const _bkPeriod=(inp)=>{
    const i=inp&&typeof inp==='object'?inp:{};const now=new Date();const y0=now.getFullYear();
    const yn=Number(i.year);const yr=(isFinite(yn)&&yn>=2000&&yn<=2100)?Math.floor(yn):y0;
    const mk=(f,t,label)=>{const a=parseLocalDate(f),b=parseLocalDate(t);return {from:f,to:t,label,fromD:a,toD:new Date(b.getFullYear(),b.getMonth(),b.getDate(),23,59,59)}};
    if(i.from||i.to){if(!_bkIsDate(i.from)||!_bkIsDate(i.to))return {error:'Give the period as two dates, from and to, like 2026-07-01 and 2026-09-30.'};if(i.from>i.to)return {error:'The from date is after the to date.'};return mk(i.from,i.to,i.from+' to '+i.to)}
    const qn=Number(i.quarter);
    if(qn>=1&&qn<=4&&Math.floor(qn)===qn){const lab=commissionQuarterLabel(yr+'-Q'+qn);return mk(_bkIso(new Date(yr,(qn-1)*3,1)),_bkIso(new Date(yr,qn*3,0)),'Q'+qn+' '+yr+(lab?' ('+lab.range+')':''))}
    const mo=/^(\d{4})-(\d{2})$/.exec(String(i.month||''));
    if(mo){const yy=+mo[1],mn=+mo[2];if(mn<1||mn>12||yy<2000||yy>2100)return {error:'Give the month as YYYY-MM, like 2026-09.'};return mk(_bkIso(new Date(yy,mn-1,1)),_bkIso(new Date(yy,mn,0)),new Date(yy,mn-1,1).toLocaleDateString('en-US',{month:'long',year:'numeric'}))}
    const p=String(i.period||'').toLowerCase();
    if(p==='quarter')return _bkPeriod({quarter:Math.floor(now.getMonth()/3)+1,year:yr});
    if(p==='month')return _bkPeriod({month:_bkIso(now).slice(0,7)});
    if(p==='all')return mk('2000-01-01',_bkIso(now),'All time');
    if(p==='year'||(i.year&&p!=='ytd'))return mk(yr+'-01-01',yr+'-12-31',String(yr));
    return mk(y0+'-01-01',_bkIso(now),'Year to date '+y0);
  };
  const _bkJobDate=(j)=>parseLocalDate(jobReportDate?jobReportDate(j):(j&&j.createdDate));
  const _bkIn=(d,P)=>!!d&&d>=P.fromD&&d<=P.toD;
  const _bkMatchRep=(ref)=>{const r=String(ref||'').trim().toLowerCase();const list=(reps||[]).filter(x=>x&&!String(x.id||'').includes('SEED_FLAG'));const ex=list.filter(x=>String(x.name||'').toLowerCase()===r||String(x.id||'').toLowerCase()===r);if(ex.length===1)return {rep:ex[0]};const inc=list.filter(x=>String(x.name||'').toLowerCase().includes(r));if(inc.length===1)return {rep:inc[0]};return {error:(inc.length?'More than one rep matches "'+ref+'": ':'No rep called "'+ref+'". Reps: ')+(inc.length?inc:list).map(x=>x.name).join(', ')+'.'}};
  const _bkRepName=(id)=>{const r=(reps||[]).find(x=>x.id===id);return r?r.name:(id||'No rep')};
  // P&L for a period, added up the way Financials >> P&L does: sales from the invoices by
  // invoice date, furnishings cost from the vendor bills by bill date, manual revenue (never customer
  // deposits, which settle Accounts Receivable) and expense entries (never bank-feed or statement rows, transfers, owner moves, bill payments
  // or balance-sheet entries), vendor bill lines by bill date. Commissions
  // count where they are booked (CGS Commissions, payroll), never worked out again from rep rates.
  const _BK_OFF_PL=new Set(['Transfer','Owner Draw','Owner Investment',DISTRIBUTIONS_CATEGORY,ACCOUNTS_PAYABLE_CATEGORY,'Bill Payment',VENDOR_PAYMENT_CATEGORY]);
  const _bkOnPL=(t)=>!t.plaidId&&!t.billId&&t.source!=='statement'&&!_BK_OFF_PL.has(t.category)&&t.type!=='asset'&&t.type!=='liability'&&t.category!=='asset'&&t.category!=='liability';
  const _bkPL=(P)=>{
    const txns=_bkTxns();const v=_bkView(txns);
    const rows=txns.filter(t=>{if(!_bkInView(t,v))return false;if(!t.date)return true;const d=parseLocalDate(t.date)||new Date(t.date);return d>=P.fromD&&d<=P.toD}).filter(_bkOnPL);
    const pj=(jobs||[]).filter(j=>_bkIn(_bkJobDate(j),P));
    const statuses=readDocumentStatuses(jobs||[],customSops);
    const sales=invoiceSales({jobs,allJobs,lineItems,records:parseInvoiceRecords(customSops),statuses,amountOf:invoiceAmount,getJobFinancials,reportDate:jobReportDate,inRange:(iso)=>_bkIn(parseLocalDate(iso),P)});
    let deposits=0,depositTotal=0;
    const rev={},exp={},bill={};
    const renamed={};
    const lab=(c,w)=>{if(!c||c==='Uncategorized')return 'Uncategorized '+w;const n=pnlLineName(c);if(n!==c)renamed[c]=n;return n};
    rows.forEach(t=>{const a=parseFloat(t.amount)||0;if(isCustomerDeposit(t)){deposits++;depositTotal+=a}else if(t.type==='revenue'){const c=lab(t.category,'Revenue');rev[c]=(rev[c]||0)+a}else if(t.type==='expense'){const c=lab(t.category,'Expenses');exp[c]=(exp[c]||0)+a}});
    const liveBills=parseVendorBills(customSops).filter(b=>b.void!==true);
    const booked=bookedEntries(txns.filter(t=>_bkInView(t,v)&&_bkOnPL(t)&&t.type==='expense'),liveBills);
    const furn=furnishingsForPeriod(furnishingsBills({jobs,lineItems,vendors,statuses,sops:customSops,booked,shipKey}),P.from,P.to);
    const bills=liveBills.filter(b=>_bkIn(parseLocalDate(b&&b.date),P));
    bills.forEach(b=>(Array.isArray(b.lines)?b.lines:[]).forEach(l=>{const c=lab(billLineCategory(l&&l.category),'Expenses');bill[c]=(bill[c]||0)+_bkMoney(l&&l.amount)}));
    const sum=(o)=>Object.values(o).reduce((a,x)=>a+x,0);
    const manualRev=sum(rev),manualExp=sum(exp),billExp=_bkMoney(sum(bill));
    const totalRev=sales.total+sales.undatedTotal+manualRev,totalCost=furn.total+manualExp+billExp;
    return {pj,renamed,sales,deposits,depositTotal,furn,rev,exp,bill,manualRev,manualExp,billExp,totalRev,totalCost,gross:totalRev-totalCost,net:totalRev-totalCost,view:v.active?v.sel.map(id=>_bkAcctName(id,v.meta)).join(', '):'all accounts except the excluded ones'};
  };
  // QuickBooks book balances (Financials >> Balance Sheet): sops BS_BOOK_BALANCES,
  // {lines:{key:{amount,asOf,memo,setAt,setBy}}}, key cash|cash_mm|cash_hand|ar|inventory|ap|commissions or
  // '<asset|liability|equity>:<account>'. A line uses its book balance once the sheet's date is
  // on or after the book balance date. Accounts sum their entries through that date.
  const _BK_BOOK_ID='BS_BOOK_BALANCES';
  const _bkBookRaw=()=>{const d=_bkSopJson(_BK_BOOK_ID,null);const l=d&&typeof d==='object'?d.lines:null;return l&&typeof l==='object'&&!Array.isArray(l)?l:{}};
  const _bkBookOf=(raw,key,asOfD)=>{const x=raw[key];if(!x||typeof x!=='object')return null;const a=Number(x.amount);if(!isFinite(a)||!_bkIsDate(x.asOf))return null;return {amount:_bkMoney(a),asOf:x.asOf,memo:String(x.memo||''),applies:parseLocalDate(x.asOf)<=asOfD}};
  const _bkBSAccounts=(asOfD)=>{
    const txns=_bkTxns();const v=_bkView(txns);const raw=_bkBookRaw();
    const ents=txns.filter(t=>{if(!bsKindOf(t)||!_bkInView(t,v))return false;if(!t.date)return true;const d=parseLocalDate(t.date)||new Date(t.date);return !isNaN(d.getTime())&&d<=asOfD});
    return bsAccountLines(ents,raw,(k)=>_bkBookOf(raw,k,asOfD)).map(l=>({...l,count:l.txns.length}));
  };
  // ==============================================================
  // UNDO (Oct 7 2026): the log of confirmed Brain changes and putting one back.
  // sops BRAIN_UNDO_LOG {groups:[{id,at,by,tools:[{name,label}],entries:[...],undone}]}, the
  // last 10 batches. A record changed since the Brain touched it is left alone and named;
  // nothing in a closed month is touched (the database would refuse it).
  // ==============================================================
  const BRAIN_UNDO_ID='BRAIN_UNDO_LOG';
  const _uUser=()=>(currentUser&&(currentUser.name||currentUser.email))||'Brain';
  const _uParse=(txt)=>{let d=null;try{d=JSON.parse(txt||'{}')}catch{d=null}return d&&Array.isArray(d.groups)?d.groups.filter(g=>g&&typeof g==='object'&&g.id&&Array.isArray(g.entries)):[]};
  const _undoLog=()=>{const r=(customSops||[]).find(x=>x&&x.id===BRAIN_UNDO_ID);const txt=r?String(r.content||''):'';const c=brainUndoCache.current;if(c&&c.base===txt)return _uParse(c.written);return _uParse(txt)};
  const _undoWrite=(groups)=>{const r=(customSops||[]).find(x=>x&&x.id===BRAIN_UNDO_ID);const base=r?String(r.content||''):'';let gs=groups.slice(-10);let txt=JSON.stringify({groups:gs});while(gs.length>1&&txt.length>500000){gs=gs.slice(1);txt=JSON.stringify({groups:gs})}brainUndoCache.current={base,written:txt};_rawAddSop({id:BRAIN_UNDO_ID,title:'Brain undo history',cat:'Settings',icon:'brain',content:txt,custom:true})};
  const _uWhen=(iso)=>{const d=new Date(iso);return isNaN(d.getTime())?String(iso||''):d.toLocaleString('en-US',{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'})};
  const _uSame=(a,b)=>{const x=a&&a.__u?undefined:a,y=b&&b.__u?undefined:b;if((x===undefined||x===null)&&(y===undefined||y===null))return true;if(x!==null&&y!==null&&typeof x==='object'&&typeof y==='object')return JSON.stringify(x)===JSON.stringify(y);return String(x)===String(y)};
  const _uVal=(b,a)=>b&&b.__u?(typeof a==='string'?'':typeof a==='number'?0:typeof a==='boolean'?false:null):b;
  const _uLock=(x)=>{if(!x||!['ManualTxn','StandaloneBill','VendorCredit','VendorBill'].includes(x.cat))return null;let d=null;try{d=JSON.parse(x.content||'{}')}catch{d=null}if(!d||typeof d!=='object')return null;return _brainLockCheck(d.date||d.creditDate||String(d.createdAt||'').slice(0,10))};
  const _uSopName=(x)=>{if(!x)return 'a record';let d={};try{d=JSON.parse(x.content||'{}')||{}}catch{d={}}if(x.cat==='ManualTxn')return 'transaction '+_bkCell(String(d.description||x.title||'').slice(0,40))+' ('+(d.date||'')+' '+_bkUsd(parseFloat(d.amount)||0)+')';if(x.id==='BS_BOOK_BALANCES')return 'the QuickBooks book balances';if(x.id==='DOC_STATUSES_GLOBAL')return 'document statuses';if(x.cat==='Task')return 'task "'+String(d.text||x.title||'').slice(0,40)+'"';if(x.cat==='VendorBill'||x.cat==='StandaloneBill'||x.cat==='VendorCredit')return (x.cat==='VendorCredit'?'credit ':'bill ')+_bkCell(String(d.vendorName||'').slice(0,30))+' '+x.id;return '"'+String(x.title||x.id).slice(0,40)+'"'};
  // Removing a transaction the Brain added leaves a delete tombstone (database trigger) that would
  // refuse re-entering the same row. It did not exist before the Brain added it, so the undo allows it again.
  const _uReleaseTombs=async(ids)=>{const want=new Set(ids);for(let t=0;t<6&&want.size;t++){await new Promise(r=>setTimeout(r,t?900:400));let tb=null;try{tb=await db.fetchTombstones()}catch{tb=null}(Array.isArray(tb)?tb:[]).forEach(x=>{if(x&&want.has(x.sopId)&&x.id!=null){want.delete(x.sopId);Promise.resolve(db.restoreTombstone(x.id)).catch(()=>{})}})}};
  const _uLiName=(i)=>'line item '+String((i&&i.description)||'').split('\n')[0].slice(0,40)+(i&&i.tag?' ('+i.tag+')':'');
  const _undoApply=async(grp)=>{
    const done=[],skipped=[],release=[];const gone=new Set(),back=new Set(),goneJobs=new Set(),stuck=new Set();
    const liNow=(id)=>back.has(id)||(!gone.has(id)&&(lineItems||[]).some(i=>i&&i.id===id));
    const liCur=(id)=>gone.has(id)?null:(lineItems||[]).find(i=>i&&i.id===id)||null;
    const changed=(cur,after)=>Object.keys(after||{}).filter(f=>!_uSame(cur[f],after[f]));
    const patchOf=(e)=>{const o={};Object.keys(e.before).forEach(f=>{o[f]=_uVal(e.before[f],e.after[f])});return o};
    for (const entry of [...grp.entries].reverse()) await (async e => {try{
      if(e.k==='sop'){
        const cur=(customSops||[]).find(x=>x&&x.id===e.id)||null;const nm=_uSopName(e.before||e.after||cur);
        if(e.after===null){if(cur){if(e.before&&_uSame(cur.content,e.before.content))return done.push(nm);return skipped.push(nm+': it was added again since')}}
        else if(!cur||!_uSame(cur.content,e.after.content))return skipped.push(nm+': it has changed since');
        const lk=_uLock(e.before)||_uLock(e.after);if(lk)return skipped.push(nm+': '+lk);
        if(e.id===DOCUMENT_STATUSES_ID){
          const before=parseDocumentStatuses(cur?.content);
          const after=parseDocumentStatuses(e.before?.content);
          const keys=new Set([...Object.keys(before),...Object.keys(after)].filter(key=>!_uSame(before[key],after[key])));
          const saved=await _rawAddSop(e.before||cur,documentStatusChanges(before,after,keys));
          return saved?.ok===false?skipped.push(nm+': the save was not confirmed'):done.push(nm);
        }
        if(e.before)_rawAddSop(e.before);else{_rawDeleteSop(e.id);if(e.after&&e.after.cat==='ManualTxn')release.push(e.id)}
        return done.push(nm);
      }
      if(e.k==='job'){
        const cur=goneJobs.has(e.id)?null:(jobs||[]).find(j=>j&&j.id===e.id)||null;const nm='job '+((cur||e.after||e.before||{}).name||e.id);
        if(e.op==='update'){if(!cur)return skipped.push(nm+': it is no longer there');const ch=changed(cur,e.after);if(ch.length)return skipped.push(nm+': '+ch.join(', ')+' changed since');_rawUpdateJob(e.id,patchOf(e));return done.push(nm+' ('+Object.keys(e.after).join(', ')+')')}
        if(e.op==='add'){if(!cur)return done.push(nm+' (already removed)');const items=(lineItems||[]).filter(i=>i&&i.jobId===e.id&&!gone.has(i.id));if(items.some(i=>stuck.has(i.id)))return skipped.push(nm+': a line item on it has changed since');const mine=new Set(grp.entries.filter(x=>x.k==='li'&&x.op==='add').map(x=>x.id));const other=items.filter(i=>!mine.has(i.id));if(other.length)return skipped.push(nm+': '+other.length+' line item'+(other.length!==1?'s were':' was')+' added to it since');items.forEach(i=>{if(forceDeleteLineItem)forceDeleteLineItem(i.id);gone.add(i.id)});if(setJobs)setJobs(p=>p.filter(j=>j.id!==e.id));db.deleteJob(e.id);goneJobs.add(e.id);return done.push('removed '+nm)}
        if(e.op==='delete'){if(cur)return done.push(nm+' (still there)');_rawAddJob(e.before);let n=0;(e.items||[]).forEach(i=>{if(!liNow(i.id)){_rawAddLineItem(i);back.add(i.id);n++}});return done.push('restored '+nm+' with '+n+' line item'+(n!==1?'s':''))}
      }
      if(e.k==='li'){
        const cur=liCur(e.id);const nm=_uLiName(cur||e.after||e.before);
        if(e.op==='update'){if(!cur)return skipped.push(nm+': it is no longer there');const ch=changed(cur,e.after);if(ch.length){stuck.add(e.id);return skipped.push(nm+': '+ch.join(', ')+' changed since')}_rawUpdateLineItem(e.id,patchOf(e));return done.push(nm+' ('+Object.keys(e.after).join(', ')+')')}
        if(e.op==='add'){if(!cur)return done.push(nm+' (already removed)');const ch=changed(cur,e.after);if(ch.length){stuck.add(e.id);return skipped.push(nm+': '+ch.join(', ')+' changed since')}if(forceDeleteLineItem)forceDeleteLineItem(e.id);gone.add(e.id);return done.push('removed '+nm)}
        if(e.op==='delete'){if(liNow(e.id))return done.push(nm+' (still there)');_rawAddLineItem(e.before);back.add(e.id);return done.push('restored '+nm)}
      }
      if(e.k==='cust'||e.k==='vend'||e.k==='rep'){
        const list=e.k==='cust'?customers:e.k==='vend'?vendors:reps;const cur=(list||[]).find(x=>x&&x.id===e.id)||null;const nm=(e.k==='cust'?'customer ':e.k==='vend'?'vendor ':'rep ')+((cur||e.after||{}).name||e.id);
        const upd=e.k==='cust'?_rawUpdateCustomer:e.k==='vend'?_rawUpdateVendor:_rawUpdateRep;const del=e.k==='cust'?forceDeleteCustomer:e.k==='vend'?forceDeleteVendor:forceDeleteRep;
        if(e.op==='update'){if(!cur)return skipped.push(nm+': it is no longer there');const ch=changed(cur,e.after);if(ch.length)return skipped.push(nm+': '+ch.join(', ')+' changed since');upd(e.id,patchOf(e));return done.push(nm+' ('+Object.keys(e.after).join(', ')+')')}
        if(e.op==='add'){if(!cur)return done.push(nm+' (already removed)');const used=e.k==='vend'?(lineItems||[]).some(i=>i&&i.vendor===e.id&&!gone.has(i.id)):(jobs||[]).some(j=>j&&!goneJobs.has(j.id)&&(e.k==='cust'?j.customer===e.id:j.salesRep===e.id));if(used)return skipped.push(nm+': other records use it now');if(!del)return skipped.push(nm+': cannot be removed from here');del(e.id);return done.push('removed '+nm)}
      }
      if(e.k==='ls'){try{const fb=JSON.parse(localStorage.getItem(e.key)||'{}');if(e.had)fb[e.field]=e.before;else delete fb[e.field];localStorage.setItem(e.key,JSON.stringify(fb))}catch{}return}
    }catch(err){skipped.push('one record could not be put back ('+((err&&err.message)||err)+')')}})(entry);
    return {done,skipped,release};
  };
  // Effects outside the AIOS records that an undo cannot take back.
  const _BK_UNDO_NOTES={attach_file_to_bill:'the uploaded file stays in storage',create_payment_link:'a Stripe payment link already made stays live'};
  const _bkLiveCash=()=>{const r=(customSops||[]).find(x=>x&&x.id==='BANK_BALANCES_GLOBAL');if(!r)return null;try{const d=JSON.parse(r.content||'{}');if(!Array.isArray(d.accounts)||d.accounts.length===0)return null;const meta=_bkMeta();const own=d.accounts.filter(a=>(a.type||'')==='depository'&&!(a.id&&meta[a.id]&&meta[a.id].excluded));const total=(mm)=>own.filter(a=>bsIsMoneyMarket(a)===mm).reduce((a2,a)=>a2+(Number(a.current)||0),0);return {cash:Math.max(0,total(false)),cash_mm:total(true)}}catch{return null}};


  const brainTools=[
    // ==============================================================
    // REPORTS AND BOOKKEEPING (Oct 6 2026). Read tools run at once and come back to you.
    // ==============================================================
    {name:"sales_report",description:"Sales, cost, gross profit, margin and commission by sales rep for a period: a calendar quarter (Q1 Jan-Mar, Q2 Apr-Jun, Q3 Jul-Sep, Q4 Oct-Dec), a month, a year, year to date or a date range. Two views: sales in the period, dated by the job report date (the Sales Portal and Financials rule), and commission earned in the period (paid in full and closed out, the Commissions page rule). ALWAYS use this for questions like 'what were the 3rd quarter gross profit dollars for Jim Harris', 'what did each rep sell in Q2', 'on how much sales was the 37.8% margin', 'commission earned last quarter'. Runs immediately and the result comes back to you.",input_schema:{type:"object",properties:{quarter:{type:"number",description:"1 to 4"},year:{type:"number",description:"Defaults to this year"},month:{type:"string",description:"YYYY-MM"},from:{type:"string",description:"YYYY-MM-DD, with to"},to:{type:"string",description:"YYYY-MM-DD, with from"},period:{type:"string",enum:["quarter","month","ytd","year","all"],description:"When no quarter, month or dates are given: this quarter, this month, year to date (default), the whole year, all time"},rep:{type:"string",description:"Optional rep name; also lists that rep's jobs"},basis:{type:"string",enum:["both","sales","earned"],description:"Which view; default both"},list_jobs:{type:"boolean",description:"List every job in the period"}}}},
    {name:"profit_and_loss",description:"Profit & Loss for a period with the same figures as Financials >> P&L: sales from the invoices by invoice date (40000 Sales), furnishings cost from the vendor bills by bill date, manual revenue (customer deposits settle Accounts Receivable and are not income) and expense entries by category, vendor bill lines by category, gross profit and net income. Commissions show under the categories they are booked to. Counts the accounts the Financials pages count. Admin only. Runs immediately and the result comes back to you.",input_schema:{type:"object",properties:{quarter:{type:"number"},year:{type:"number"},month:{type:"string",description:"YYYY-MM"},from:{type:"string",description:"YYYY-MM-DD"},to:{type:"string",description:"YYYY-MM-DD"},period:{type:"string",enum:["quarter","month","ytd","year","all"]}}}},
    {name:"list_transactions",description:"Find bank-feed and manual transactions on the Financials page, with their ids. Filter by period, account, category, type, words in the description, amount range or source. Use it before update_transactions or delete_transactions, and to check what is already entered before adding. Admin only. Runs immediately and the result comes back to you.",input_schema:{type:"object",properties:{from:{type:"string"},to:{type:"string"},quarter:{type:"number"},year:{type:"number"},month:{type:"string"},period:{type:"string",enum:["quarter","month","ytd","year","all"]},account:{type:"string",description:"Account nickname or last four digits, or 'all' for every account including excluded ones. Default: the accounts the Financials pages count."},category:{type:"string",description:"Category contains"},type:{type:"string",enum:["expense","revenue","asset","liability","equity"]},search:{type:"string",description:"Words in the description, or a transaction id"},min_amount:{type:"number"},max_amount:{type:"number"},source:{type:"string",enum:["all","bank","manual","brain"],description:"bank = bank feed and uploaded statements; manual = typed entries; brain = entries the Brain added"},sort:{type:"string",enum:["date","amount"]},limit:{type:"number",description:"Rows to show, up to 300 (default 50)"}}}},
    {name:"add_transactions",description:"Enter one or many transactions on the Financials page in ONE action with one confirmation, e.g. every line of a QuickBooks payroll report or journal entry, or balance-sheet entries. Types: expense, revenue, asset, liability, equity. Amounts may be negative (a credit, Accumulated Depreciation, Distributions). Entries go on the account the Financials pages count unless an account is named. Exact repeats of an entry already in the books are skipped; rows in a closed period are refused. Admin only.",input_schema:{type:"object",properties:{account:{type:"string",description:"Optional account for every row (nickname or last four digits)"},transactions:{type:"array",items:{type:"object",properties:{date:{type:"string",description:"YYYY-MM-DD"},description:{type:"string"},category:{type:"string"},amount:{type:"number"},type:{type:"string",enum:["expense","revenue","asset","liability","equity"]},account:{type:"string"}},required:["date","description","amount"]}}},required:["transactions"]}},
    {name:"update_transactions",description:"Change the category, type, account, date, amount or description of transactions by id (ids from list_transactions). Bank-feed rows keep the bank's date, amount, description and account; only their category and type can change. Rows paid against a vendor bill and rows in a closed period are refused. Admin only.",input_schema:{type:"object",properties:{ids:{type:"array",items:{type:"string"}},updates:{type:"object",properties:{category:{type:"string"},type:{type:"string",enum:["expense","revenue","asset","liability","equity"]},account:{type:"string"},date:{type:"string"},amount:{type:"number"},description:{type:"string"}}}},required:["ids","updates"]}},
    {name:"delete_transactions",description:"Delete transactions by id (ids from list_transactions), e.g. entries added twice. A deleted bank-feed row is remembered so the feed does not bring it back. Never use this to make a total match QuickBooks; use set_book_balances. Admin only.",input_schema:{type:"object",properties:{ids:{type:"array",items:{type:"string"}}},required:["ids"]}},
    {name:"balance_sheet_lines",description:"Balance Sheet lines as of a date, for tying out to QuickBooks: every asset, liability and equity account with the AIOS figure (its entries through that date), the QuickBooks book balance if one is set, and the figure the sheet uses; the book balances on cash, receivables, inventory, payables and commissions (with live bank cash); and net income for the year to that date. Admin only. Runs immediately and the result comes back to you.",input_schema:{type:"object",properties:{as_of:{type:"string",description:"YYYY-MM-DD, default today"}}}},
    {name:"recent_actions",description:"List the changes the Brain made in its last 10 confirmed steps: when, by whom, what each step did, how many records it touched, whether it was undone, and its id. Use when the user asks what the Brain just did, or before undo_last_action when it is not clear which step they mean. Runs immediately and the result comes back to you.",input_schema:{type:"object",properties:{}}},
    {name:"undo_last_action",description:"Undo a confirmed Brain change: puts every record that step created, changed or deleted back the way it was (jobs and their line items, prices, transactions, bills, credits, book balances, tasks, notes, customers, vendors, document statuses). Use when the user says undo, take that back, revert, put it back, or says the Brain made a mistake (e.g. 'you combined two jobs together'). Without group_id it undoes the most recent change that has not been undone. Records changed since are left alone and named; nothing in a closed month is touched; an email already sent cannot be unsent. Needs Confirm.",input_schema:{type:"object",properties:{group_id:{type:"string",description:"The id from recent_actions, to undo an earlier step"}}}},
    {name:"set_book_balances",description:"Set or clear QuickBooks book balances on Balance Sheet lines, several at once. A line is checking (the live bank account), money market, cash on hand, accounts receivable, inventory, accounts payable, or an account by name with kind asset, liability or equity (a new name adds a QuickBooks line, e.g. Capital Stock, Retained Earnings). From its as-of date on, the line shows the QuickBooks figure and the AIOS figure stays underneath. Amounts may be negative. Use this, never deletions, when an account holds loan advances and payments instead of a balance. Admin only.",input_schema:{type:"object",properties:{lines:{type:"array",items:{type:"object",properties:{line:{type:"string",description:"checking, money market, cash on hand, accounts receivable, inventory, accounts payable, or the account name"},kind:{type:"string",enum:["asset","liability","equity"],description:"For account lines"},amount:{type:"number"},as_of:{type:"string",description:"YYYY-MM-DD"},memo:{type:"string"},clear:{type:"boolean",description:"true removes the book balance"}},required:["line"]}}},required:["lines"]}},
    {name:"update_job",description:"Update a job's phase, payment status, notes, due date, or other fields.",input_schema:{type:"object",properties:{job_id:{type:"string",description:"Job ID or name keywords"},updates:{type:"object",properties:{phase:{type:"string"},paymentStatus:{type:"string"},notes:{type:"string"},dueDate:{type:"string"},paymentTerms:{type:"string"},shipTo:{type:"string"},poNumber:{type:"string"}}}},required:["job_id","updates"]}},
    {name:"create_job",description:"Create a new job record.",input_schema:{type:"object",properties:{name:{type:"string"},customer_name:{type:"string",description:"Customer name to link"},sales_rep_name:{type:"string",description:"Rep name to link"},phase:{type:"string"},notes:{type:"string"}},required:["name"]}},
    {name:"update_line_item",description:"Update a line item by ID or by job + description match. Can update price, cost, qty, description, color, model number, received qty, and more. Use when user says 'change the price on the desks to $300' or 'update the chair qty to 25'. A worksheet tag (S4, C12, L13) often covers several rows, one per ship-to: to change a tag, pass job_id and tag and EVERY row with that tag is updated (e.g. 'update JOB-2026-925 the 28 S4 to new net pricing of $908.98' is tag S4, updates.unitCost 908.98). Net price or net pricing is the dealer cost, unitCost.",input_schema:{type:"object",properties:{item_id:{type:"string",description:"Line item ID (if known)"},tag:{type:"string",description:"Worksheet tag; with job_id, every row carrying this tag is updated"},model_number:{type:"string",description:"Optional, with tag: only rows whose model number contains this"},job_id:{type:"string",description:"Job ID or name (used with item_description to find the item)"},item_description:{type:"string",description:"Keywords to match the line item (e.g. 'desk', 'apex chair', 'table dolly')"},updates:{type:"object",properties:{qtyOrdered:{type:"number"},qtyReceived:{type:"number"},unitPrice:{type:"number"},unitCost:{type:"number"},listPrice:{type:"number"},description:{type:"string"},color:{type:"string"},modelNumber:{type:"string"},manufacturer:{type:"string"},shippingPerUnit:{type:"number"},installPerUnit:{type:"number"},deliveryDate:{type:"string"}}}},required:["updates"]}},
    {name:"get_job_details",description:"Get full details of a job including ALL line items formatted as a table. Use when user says 'show me the Hopewell job', 'pull up job details', 'what line items are on this job', 'show me the line items'. Returns job info and a markdown table of all line items with prices, quantities, and status.",input_schema:{type:"object",properties:{job_id:{type:"string",description:"Job ID or name keywords"}},required:["job_id"]}},
    {name:"bulk_edit_line_items",description:"Update multiple line items on a job at once. Use when user says 'change all prices by 10%', 'mark everything as received', 'update shipping on all items'. Can filter by description keywords and apply the same update to all matches.",input_schema:{type:"object",properties:{job_id:{type:"string",description:"Job ID or name"},filter_description:{type:"string",description:"Optional keywords to filter which items to update (e.g. 'chair', 'KI'). Leave empty to update ALL items."},filter_tag:{type:"string",description:"Optional worksheet tag (S4, C12): only rows carrying exactly this tag"},updates:{type:"object",properties:{qtyReceived:{type:"number"},unitPrice:{type:"number"},unitCost:{type:"number"},shippingPerUnit:{type:"number"},installPerUnit:{type:"number"},price_multiply:{type:"number",description:"Multiply current unitPrice by this factor (e.g. 1.10 for +10%)"},cost_multiply:{type:"number",description:"Multiply current unitCost by this factor"}}}},required:["job_id","updates"]}},
    {name:"log_delivery",description:"Log a specific quantity received for a line item on a job. Use when user says 'log 25 desks received' or 'received 10 chairs on job X'. Finds the item by description keywords.",input_schema:{type:"object",properties:{job_id:{type:"string",description:"Job ID or name"},item_description:{type:"string",description:"Keywords to match the line item description (e.g. 'desk', 'chair', 'table')"},quantity:{type:"number",description:"Number of units received"}},required:["job_id","item_description","quantity"]}},
    {name:"bulk_update_jobs",description:"Update multiple jobs at once based on a filter. Use for 'mark all Quoting jobs as Ordered' or 'set all delivered jobs to paid'.",input_schema:{type:"object",properties:{filter:{type:"object",description:"Filter criteria",properties:{phase:{type:"string",description:"Match jobs in this phase"},paymentStatus:{type:"string",description:"Match jobs with this payment status"},all_delivered:{type:"boolean",description:"Match jobs where all items are received"}}},updates:{type:"object",properties:{phase:{type:"string"},paymentStatus:{type:"string"},notes:{type:"string"}}}},required:["filter","updates"]}},
    {name:"create_task",description:"Create a new task/to-do.",input_schema:{type:"object",properties:{text:{type:"string"},assignees:{type:"array",items:{type:"string"}},due:{type:"string"},priority:{type:"string"},status:{type:"string"},job_id:{type:"string"}},required:["text"]}},
    {name:"add_note",description:"Create a note.",input_schema:{type:"object",properties:{title:{type:"string"},content:{type:"string"},folder:{type:"string"}},required:["content"]}},
    {name:"update_payment_status",description:"Update payment status on a job.",input_schema:{type:"object",properties:{job_id:{type:"string"},status:{type:"string"},amount:{type:"number"},method:{type:"string"}},required:["job_id","status"]}},
    {name:"create_payment_link",description:"Create a Stripe payment link for a job's invoice. Returns a payment URL to share with the customer.",input_schema:{type:"object",properties:{job_id:{type:"string",description:"Job ID or name"}},required:["job_id"]}},
    {name:"add_vendor",description:"Add a new vendor/manufacturer to the directory.",input_schema:{type:"object",properties:{name:{type:"string"},category:{type:"string",description:"e.g. Furniture, Cafeteria, STEM, Technology"},contact:{type:"string"},email:{type:"string"},phone:{type:"string"},discount_rate:{type:"number",description:"Decimal, e.g. 0.35 for 35%"}},required:["name"]}},
    {name:"update_vendor",description:"Update an existing vendor's info (discount rate, contact, email, category, etc).",input_schema:{type:"object",properties:{vendor_name:{type:"string",description:"Vendor name to find"},updates:{type:"object",properties:{name:{type:"string"},category:{type:"string"},contact:{type:"string"},email:{type:"string"},phone:{type:"string"},discountRate:{type:"number"}}}},required:["vendor_name","updates"]}},
    {name:"add_customer",description:"Add a new customer/organization to the directory.",input_schema:{type:"object",properties:{name:{type:"string"},type:{type:"string",description:"School District, Private School, Charter School, University, Other"},contact:{type:"string"},email:{type:"string"},phone:{type:"string"},address:{type:"string"}},required:["name"]}},
    {name:"update_customer",description:"Update an existing customer's info.",input_schema:{type:"object",properties:{customer_name:{type:"string"},updates:{type:"object",properties:{name:{type:"string"},type:{type:"string"},contact:{type:"string"},email:{type:"string"},phone:{type:"string"},address:{type:"string"}}}},required:["customer_name","updates"]}},
    {name:"create_sop",description:"Create a new SOP/playbook document.",input_schema:{type:"object",properties:{title:{type:"string"},category:{type:"string",description:"Company, Workflow, Financial, Operations, Strategic, Custom"},content:{type:"string",description:"The full SOP content"}},required:["title","content"]}},
    {name:"conditional_update",description:"Find all jobs matching a condition, then update them. Use for: 'For every job that is In Progress with all items received, change phase to Delivered' or 'Mark all jobs with payment status partial as paid'. First finds matching jobs and shows them, then updates on confirm.",input_schema:{type:"object",properties:{condition_description:{type:"string",description:"Human-readable description of the condition"},filters:{type:"object",description:"Filter criteria to match jobs",properties:{phase:{type:"string"},paymentStatus:{type:"string"},all_items_received:{type:"boolean",description:"true to match only jobs where qtyReceived >= qtyOrdered for ALL items"},has_invoiced_items:{type:"boolean"},customer_name:{type:"string"},rep_name:{type:"string"}}},updates:{type:"object",description:"What to change on matched jobs",properties:{phase:{type:"string"},paymentStatus:{type:"string"},notes:{type:"string"},dueDate:{type:"string"}}}},required:["condition_description","filters","updates"]}},
    {name:"generate_document",description:"Generate and open a document preview (invoice, quote, or PO) for a specific job. Use when user says 'generate invoice for X', 'create the quote for Y', 'show me the PO for Z'. This navigates to the Documents page and opens the document preview.",input_schema:{type:"object",properties:{job_id:{type:"string",description:"Job ID or name keywords"},doc_type:{type:"string",description:"invoice, quote, or po"}},required:["job_id","doc_type"]}},
    {name:"delete_job",description:"Delete a job and all its line items. Use when user says 'delete this job', 'remove the test job', etc. Always confirm the job name before deleting.",input_schema:{type:"object",properties:{job_id:{type:"string",description:"Job ID or name keywords"}},required:["job_id"]}},
    {name:"duplicate_job",description:"Duplicate a job with all its line items, customer, and rep. Resets phase to Quoting and payment to unpaid. Use when user says 'duplicate this job', 'copy the job for next year', 'clone this project'.",input_schema:{type:"object",properties:{job_id:{type:"string",description:"Job ID or name keywords to duplicate"},new_name:{type:"string",description:"Optional new name for the duplicated job. If not provided, appends ' (Copy)' to the original name."}},required:["job_id"]}},
    {name:"search_and_report",description:"Search and filter jobs, vendors, customers, or line items by complex criteria and return a formatted report. Use for 'list all jobs over $50K', 'show me vendors with spend over $10K', 'find all unpaid jobs for College of DuPage', 'which jobs have the lowest margin'.",input_schema:{type:"object",properties:{entity:{type:"string",description:"What to search: jobs, vendors, customers, or items"},filters:{type:"object",description:"Filter criteria",properties:{min_revenue:{type:"number"},max_revenue:{type:"number"},min_margin:{type:"number"},max_margin:{type:"number"},phase:{type:"string"},paymentStatus:{type:"string"},customer_name:{type:"string"},vendor_name:{type:"string"},rep_name:{type:"string"},min_spend:{type:"number",description:"For vendors: minimum total spend across all jobs"}}},sort_by:{type:"string",description:"Sort field: revenue, cost, margin, name, spend"},limit:{type:"number",description:"Max results to return (default 20)"}},required:["entity"]}},
    {name:"add_line_items",description:"Add one or more line items to a job. Use when user says 'add 20 desks to the Lincoln job at $297 each', 'add a line item for chairs', etc.",input_schema:{type:"object",properties:{job_id:{type:"string",description:"Job ID or name keywords"},items:{type:"array",description:"Array of items to add",items:{type:"object",properties:{description:{type:"string"},manufacturer:{type:"string"},model_number:{type:"string"},color:{type:"string"},quantity:{type:"number"},unit_price:{type:"number",description:"Customer price per unit"},unit_cost:{type:"number",description:"Dealer cost per unit"},vendor_name:{type:"string",description:"Vendor/manufacturer name"}}}}},required:["job_id","items"]}},
    {name:"navigate_to_page",description:"Navigate to a page in the app.",input_schema:{type:"object",properties:{page:{type:"string"}},required:["page"]}},
    {name:"save_memory",description:"Save or update a persistent memory that the Brain remembers across all future conversations. Use PROACTIVELY to remember user preferences, business patterns, vendor quirks, customer preferences, seasonal patterns, key decisions, frequently asked questions. Categories: UserPreferences, BusinessPatterns, VendorIntel, CustomerIntel, Decisions, FrequentQueries, SeasonalNotes, ProcessNotes, FinancialPatterns.",input_schema:{type:"object",properties:{category:{type:"string"},content:{type:"string"},metadata:{type:"object"}},required:["category","content"]}},
    {name:"recall_memory",description:"Search saved memories. Check what you already know before answering recurring questions.",input_schema:{type:"object",properties:{query:{type:"string"}},required:["query"]}},
    {name:"detect_anomalies",description:"Scan all business data for anomalies: overdue payments, stalled jobs, price mismatches, missing deliveries, margin outliers, vendor concentration risk. Returns prioritized findings.",input_schema:{type:"object",properties:{focus:{type:"string",description:"payments, deliveries, margins, vendors, all"}},required:[]}},
    {name:"analyze_trends",description:"Analyze business trends: revenue by month, vendor spend patterns, margin trends, rep performance, seasonal cycles.",input_schema:{type:"object",properties:{metric:{type:"string",description:"revenue, margins, vendor_spend, rep_performance, customer_growth"},period:{type:"string",description:"monthly, quarterly, ytd, all_time"}},required:["metric"]}},
    {name:"workflow_trigger",description:"Execute multi-step workflow automations. Examples: flag all overdue invoices and draft collection emails, find all received-but-not-invoiced items, check jobs past due and create tasks.",input_schema:{type:"object",properties:{workflow:{type:"string"},dry_run:{type:"boolean",description:"If true, preview without executing"}},required:["workflow"]}},
    {name:"summarize_context",description:"Generate a comprehensive briefing on any job, vendor, customer, or the entire business. Use for 'brief me on X', 'what do I need to know about Y'.",input_schema:{type:"object",properties:{entity_type:{type:"string",description:"job, vendor, customer, rep, or business"},entity_name:{type:"string",description:"Name or ID. Use 'all' for full business briefing."}},required:["entity_type"]}},
    {name:"predictive_flag",description:"Surface jobs/customers/vendors at risk. Predicts payment delays, delivery misses, margin erosion. Uses historical patterns and current data.",input_schema:{type:"object",properties:{focus:{type:"string",description:"payment_risk, delivery_risk, margin_risk, cash_flow, all"}},required:["focus"]}},
    {name:"database_query",description:"Run a structured query against the live database. Query jobs, line_items, vendors, customers, reps tables with filters. Use for complex lookups like 'how many jobs created in March' or 'total cost of all items from Virco'.",input_schema:{type:"object",properties:{table:{type:"string",description:"jobs, line_items, vendors, customers, reps, sops"},filters:{type:"object",description:"Key:value filter pairs. Keys are field names."},order_by:{type:"string"},limit:{type:"number",description:"Max rows (default 50)"}},required:["table"]}},
    {name:"parse_uploaded_file",description:"Parse and extract data from an uploaded file (PDF, image, CSV, Excel) using Claude Vision or structured parsing. Returns structured JSON.",input_schema:{type:"object",properties:{file_url:{type:"string",description:"Public URL of the uploaded file"},file_type:{type:"string",description:"pdf, image, csv, excel, json"},scan_type:{type:"string",description:"vendor_invoice, delivery_receipt, quote_document, customer_list, vendor_list, general"},extra_context:{type:"string"}},required:["file_url","file_type"]}},
    {name:"create_job_from_file",description:"Create a complete new job with line items extracted from an attached file (quote, invoice, spreadsheet). Use this when user attaches a file and says 'create a job from this', 'import this quote', 'add this to the system', etc. Extracts all line items and creates everything in one action.",input_schema:{type:"object",properties:{job_name:{type:"string",description:"Name for the new job"},customer_name:{type:"string",description:"Customer/school name"},sales_rep_name:{type:"string",description:"Sales rep name"},items:{type:"array",description:"Line items extracted from the file",items:{type:"object",properties:{description:{type:"string"},manufacturer:{type:"string"},model_number:{type:"string"},color:{type:"string"},quantity:{type:"number"},list_price:{type:"number"},unit_cost:{type:"number",description:"Dealer net cost per unit"},unit_price:{type:"number",description:"Customer sell price per unit"},shipping:{type:"number"},install:{type:"number"},tag:{type:"string"},vendor_name:{type:"string"}}}},notes:{type:"string"},terms:{type:"string",description:"Net 30, Net 15, Due Upon Receipt"},po_number:{type:"string"}},required:["job_name","items"]}},
    {name:"compare_quote_to_job",description:"Compare an attached vendor quote/price list against an existing job's line items. Finds matching products and highlights price differences, missing items, and potential savings. Use when user says 'compare this quote to job X', 'check these prices against the Hopewell job', etc.",input_schema:{type:"object",properties:{job_id:{type:"string",description:"Job ID or name to compare against"},items:{type:"array",description:"Items extracted from the attached file to compare",items:{type:"object",properties:{description:{type:"string"},model_number:{type:"string"},manufacturer:{type:"string"},unit_cost:{type:"number"},unit_price:{type:"number"},quantity:{type:"number"}}}}},required:["job_id","items"]}},
    {name:"import_customers_from_file",description:"Import customers/schools from an attached file (CSV, Excel, or list). Creates customer records in the directory. Use when user attaches a customer list, school directory, or district roster.",input_schema:{type:"object",properties:{customers:{type:"array",items:{type:"object",properties:{name:{type:"string"},contact:{type:"string"},email:{type:"string"},phone:{type:"string"},type:{type:"string",description:"K-12 District, Private School, University, Government, Corporate"},address:{type:"string"}}}}},required:["customers"]}},
    {name:"import_vendors_from_file",description:"Import vendors/manufacturers from an attached file. Creates vendor records in the directory.",input_schema:{type:"object",properties:{vendors:{type:"array",items:{type:"object",properties:{name:{type:"string"},contact:{type:"string"},email:{type:"string"},phone:{type:"string"},category:{type:"string"},address:{type:"string"},discount_rate:{type:"number",description:"Decimal e.g. 0.40 for 40%"}}}}},required:["vendors"]}},
    {name:"set_doc_status",description:"Set the status of a document (quote, PO, invoice, commission statement). Use when user says 'mark the Hopewell quote as sent', 'approve the PO for Marco', 'set the invoice to drafted'. Statuses: new, drafted, sent, approved.",input_schema:{type:"object",properties:{job_id:{type:"string",description:"Job ID or name"},doc_type:{type:"string",description:"quote, po, invoice, commission"},vendor_name:{type:"string",description:"For POs: which vendor's PO to update"},status:{type:"string",description:"new, drafted, sent, approved"}},required:["job_id","doc_type","status"]}},
    {name:"calculate_financials",description:"Calculate detailed financial breakdown for a job or across all jobs. Returns revenue, cost, margin, shipping total, install total, commission, and per-vendor breakdown. Use for 'what's the margin on Hopewell', 'break down costs by vendor', 'what's our total commission exposure'.",input_schema:{type:"object",properties:{job_id:{type:"string",description:"Job ID or name. Use 'all' for entire business."},include_vendor_breakdown:{type:"boolean",description:"Include per-vendor cost breakdown"}},required:["job_id"]}},
    {name:"schedule_followup",description:"Create a follow-up task tied to a job with a specific due date. Use when user says 'remind me to follow up on the Lincoln quote next Tuesday', 'schedule a check-in with Naperville in 2 weeks'.",input_schema:{type:"object",properties:{job_id:{type:"string",description:"Job ID or name"},text:{type:"string",description:"What to follow up on"},due_date:{type:"string",description:"Due date (YYYY-MM-DD or relative like 'next Tuesday', '2 weeks')"},assignee:{type:"string",description:"Who to assign to"}},required:["text","due_date"]}},
    {name:"export_data",description:"Export job line items, vendor list, customer list, or financial summary as a formatted table the user can copy. Use when user says 'export the Hopewell items', 'give me a vendor list I can copy', 'export all jobs as a table'.",input_schema:{type:"object",properties:{type:{type:"string",description:"job_items, jobs_list, vendors, customers, reps, financials"},job_id:{type:"string",description:"For job_items: which job"},format:{type:"string",description:"table (markdown) or csv"}},required:["type"]}},
    {name:"create_transaction",description:"Create ONE transaction on the Financials page. Use when user says 'add an expense for $500 rent', 'log a payment of $1200 from customer', 'record a $300 office supply purchase', 'add a deposit of $5000'. For more than one, use add_transactions.",input_schema:{type:"object",properties:{description:{type:"string",description:"What the transaction is for"},amount:{type:"number",description:"Dollar amount (balance-sheet entries may be negative)"},type:{type:"string",description:"expense, revenue, asset, liability or equity",enum:["expense","revenue","asset","liability","equity"]},category:{type:"string",description:"Category like Operating - Rent, COGS - Vendor Payments, Revenue - Product Sales, etc."},date:{type:"string",description:"Date in YYYY-MM-DD format. Defaults to today."},account:{type:"string",description:"Account nickname or last four digits. Defaults to the account the Financials pages count."}},required:["description","amount"]}},
    {name:"categorize_transaction",description:"Change the category on an existing banking transaction. Use when user says 'categorize the Chesapeake payment as insurance', 'change the United Airlines charge to travel', 'mark that $500 as rent'.",input_schema:{type:"object",properties:{transaction_description:{type:"string",description:"Description keywords to find the transaction"},category:{type:"string",description:"New category to assign"},date:{type:"string",description:"Date to narrow search if needed"}},required:["transaction_description","category"]}},
    {name:"get_banking_summary",description:"Get a summary of banking transactions -- totals by category, recent transactions, account balances, cash flow. Use when user says 'what did we spend this month', 'show me our expenses by category', 'what is our cash position', 'banking summary', 'how much have we spent on rent'.",input_schema:{type:"object",properties:{period:{type:"string",description:"month, quarter, ytd, year, all. Defaults to ytd."},category_filter:{type:"string",description:"Optional: filter to a specific category"}},required:[]}},
    {name:"get_payables_summary",description:"Get accounts payable / vendor bills summary -- what is owed, what is overdue, upcoming payments. Use when user says 'what do we owe vendors', 'show overdue bills', 'AP aging', 'what bills are due this week'.",input_schema:{type:"object",properties:{},required:[]}},
    {name:"draft_email",description:"Draft an email for the user to review before sending. ALWAYS use this first when the user asks to write, draft, compose, or send an email. The user reviews the draft inline and clicks Send to actually send it. Use when user says 'draft an email to', 'write an email to', 'compose an email to', 'email maureen about', 'send an email to' (still drafts first for safety). The recipient can be specified by name (looks up customer/vendor/rep email) or direct email address.",input_schema:{type:"object",properties:{recipient_email:{type:"string",description:"Direct email address. Use this if user provides one explicitly."},customer_name:{type:"string",description:"Customer name to look up email for. Use if user references a customer."},vendor_name:{type:"string",description:"Vendor name to look up email for."},rep_name:{type:"string",description:"Sales rep name to look up email for."},subject:{type:"string",description:"Email subject line"},body:{type:"string",description:"Plain text email body. Will be formatted into a clean HTML email automatically. Use natural paragraph breaks. End with 'Best regards,' on its own line, then 'Midwest Educational Furnishings' on the next line. Do not sign with a personal name -- always sign off as the business."}},required:["subject","body"]}},
    {name:"send_email",description:"Send an email IMMEDIATELY without showing a draft preview first. Only use this when the user explicitly says 'send right now', 'send it without showing me', or has just reviewed a draft and confirms 'send it'. Default to draft_email instead -- it is much safer. Same recipient/content schema as draft_email.",input_schema:{type:"object",properties:{recipient_email:{type:"string",description:"Direct email address."},customer_name:{type:"string",description:"Customer name to look up email for."},vendor_name:{type:"string",description:"Vendor name to look up email for."},rep_name:{type:"string",description:"Sales rep name to look up email for."},subject:{type:"string",description:"Email subject line"},body:{type:"string",description:"Plain text email body."}},required:["subject","body"]}},
    {name:"list_prospects",description:"List/search/filter prospects on the Prospects board. Returns a count and a sample of matching records as a markdown table. Use when user says \'show me prospects\', \'list Illinois prospects\', \'find prospects at Chicago Public Schools\', \'how many prospects in Wisconsin\'. Use a high limit (or omit) for an unfiltered count; use small limit for a sample.",input_schema:{type:"object",properties:{state:{type:"string",description:"Filter by state name, e.g. Illinois, Wisconsin. Partial match supported. Empty string matches blank state."},status:{type:"string",description:"Filter by prospect status: New, Contacted, Replied, Meeting Set, Proposal, Won, Lost, Nurture"},company_contains:{type:"string",description:"Substring match on company name (case-insensitive)"},name_contains:{type:"string",description:"Substring match on contact name (case-insensitive)"},assigned_rep_name:{type:"string",description:"Filter by assigned rep name (case-insensitive partial match)"},unassigned_only:{type:"boolean",description:"If true, only return prospects with no assigned rep"},limit:{type:"number",description:"Max records to show in the sample table (default 25, max 100)"}},required:[]}},
    {name:"update_prospect",description:"Update a single prospect record. Find the prospect by name + company (or email). Updates ONE prospect; if more than one matches the identifier the tool returns an error listing the candidates so you can disambiguate. Use when user says \'mark Mark Altmayer as Contacted\', \'change the email on the Huntley contact to ...\', \'assign Dave to the Chicago prospects\' (use bulk_update_prospects for the last one if it spans many).",input_schema:{type:"object",properties:{prospect_id:{type:"string",description:"Internal prospect ID (PROS-...) if known"},name:{type:"string",description:"Contact name to match exactly or partially"},company:{type:"string",description:"Company name to disambiguate when multiple people share a name"},email:{type:"string",description:"Email address to match exactly"},updates:{type:"object",description:"Fields to update. Any subset of: status, notes, assignedRep (rep ID or name), state, city, title, email, phone, linkedin, website, employees, tier, rank, address",properties:{status:{type:"string"},notes:{type:"string"},assignedRep:{type:"string"},state:{type:"string"},city:{type:"string"},title:{type:"string"},email:{type:"string"},phone:{type:"string"},linkedin:{type:"string"},website:{type:"string"},employees:{type:"string"},tier:{type:"string"},rank:{type:"number"},address:{type:"string"},name:{type:"string"},company:{type:"string"}}}},required:["updates"]}},
    {name:"delete_prospect",description:"Delete a SINGLE prospect record permanently. Find by name+company or email. Returns an error if more than one record matches the identifier so you can disambiguate. For deleting many at once (e.g. \'remove all Ohio prospects\') use bulk_delete_prospects instead. Use when user says \'delete this prospect\', \'remove Mark Altmayer from prospects\'.",input_schema:{type:"object",properties:{prospect_id:{type:"string",description:"Internal prospect ID (PROS-...) if known"},name:{type:"string",description:"Contact name to match"},company:{type:"string",description:"Company name to disambiguate"},email:{type:"string",description:"Email to match exactly"}},required:[]}},
    {name:"bulk_update_prospects",description:"Apply the same update to every prospect matching a filter. Use for sweeps like \'mark all Wisconsin prospects as Nurture\', \'assign Dave to all Cook County prospects\'. Requires confirm:true to actually apply; without confirm it returns a dry-run preview showing how many records would be affected.",input_schema:{type:"object",properties:{filter:{type:"object",description:"Match criteria. Combine multiple for AND logic.",properties:{state:{type:"string"},status:{type:"string"},company_contains:{type:"string"},name_contains:{type:"string"},assigned_rep_name:{type:"string"},unassigned_only:{type:"boolean"}}},updates:{type:"object",description:"Fields to apply to every matched prospect",properties:{status:{type:"string"},notes:{type:"string"},assignedRep:{type:"string"},state:{type:"string"},city:{type:"string"},tier:{type:"string"}}},confirm:{type:"boolean",description:"Must be true to actually apply. Without confirm, returns a dry-run preview."}},required:["filter","updates"]}},
    {name:"bulk_delete_prospects",description:"Delete every prospect matching a filter, in one operation. Use for cleanup like \'delete all prospects outside Illinois and Wisconsin\', \'remove every Ohio and Michigan prospect\', \'clear out all Lost prospects from last year\'. Requires confirm:true to actually delete; without confirm it returns a dry-run preview showing exactly how many records and which states/statuses would be affected. ALWAYS run the dry-run first and surface the count to the user before deleting.",input_schema:{type:"object",properties:{filter:{type:"object",description:"Match criteria. Combine multiple for AND logic. Use exclude_states to delete everything except the listed states (the common Maureen-style cleanup).",properties:{state:{type:"string",description:"Match prospects in this state"},exclude_states:{type:"array",items:{type:"string"},description:"Keep these states, delete everything else. E.g. [\"Illinois\",\"Wisconsin\"] deletes all non-IL/WI prospects."},status:{type:"string"},company_contains:{type:"string"},name_contains:{type:"string"},assigned_rep_name:{type:"string"},unassigned_only:{type:"boolean"}}},confirm:{type:"boolean",description:"Must be true to actually delete. Without confirm, returns a dry-run preview."}},required:["filter"]}},
    // ==============================================================
    // VENDOR BILLS, CREDITS, AND STANDALONE BILLS (16 tools, May 20 2026)
    // ==============================================================
    // Files tab: what each stored file is, and the QuickBooks records inside the spreadsheets
    {name:"list_files",description:"List the files stored in the Files tab (newest version of each) with category, folder, size and upload date and, for spreadsheets, what is inside each sheet (for example 'Invoices: 313 invoices, 01/02/2026 to 11/05/2026'). Use when the user asks what files or documents exist, what a file is, or before searching inside them.",input_schema:{type:"object",properties:{category:{type:"string",description:"Optional exact category, e.g. 'Customer Invoice', 'Purchase Order', 'Vendor Payment'"},query:{type:"string",description:"Optional words to find in the file name, category or tags"}}}},
    {name:"search_file_records",description:"Search INSIDE the QuickBooks export spreadsheets in the Files tab: invoices, purchase orders, bill (vendor) payments, customer payments, and checks and expenses. Returns a table (date, type, number, name, amount, and the exact file > sheet > row it came from) plus a total over ALL matches. Use for 'find invoice 10367', 'what did we pay Spectrum Industries this year', 'checks to Maureen', 'POs over $5,000', 'the roughly $17K Homer invoice', 'vendor payments by month'. These are QuickBooks numbers, not the app's INV-/PO- numbers. Admin only.",input_schema:{type:"object",properties:{kind:{type:"string",description:"invoice | purchase_order | vendor_payment | customer_payment | check_expense (omit to search all)"},number:{type:"string",description:"QuickBooks document or check number, e.g. 10367 or 9165"},name:{type:"string",description:"Customer, project, vendor or payee (partial match)"},text:{type:"string",description:"Words that must all appear in the name, memo, number or account"},amount:{type:"number",description:"Exact dollar amount"},amount_min:{type:"number"},amount_max:{type:"number"},date_from:{type:"string",description:"YYYY-MM-DD"},date_to:{type:"string",description:"YYYY-MM-DD"},group_by:{type:"string",description:"name | month | kind | file: also return counts and totals per group"},file:{type:"string",description:"Only records from files whose name contains this"},limit:{type:"number",description:"Rows to show (default 25, max 200); totals always cover every match"}}}},
    {name:"get_file_record",description:"Open one QuickBooks record in full: every field plus its Journal Detail lines (accounts, debits, credits, memos) and the file it came from. Use after search_file_records, or when the user gives a QuickBooks number. Admin only.",input_schema:{type:"object",properties:{number:{type:"string",description:"QuickBooks number, e.g. 10367 or 9165"},kind:{type:"string",description:"invoice | purchase_order | vendor_payment | customer_payment | check_expense"},name:{type:"string",description:"Optional customer or vendor to narrow duplicates"}},required:["number"]}},
    {name:"load_file",description:"Load a stored PDF, image, text or CSV file from the Files tab into this chat so it can be read. The file is attached to the user's NEXT message, so after calling this tell the user it is loaded and ask what they want to know about it. Spreadsheets are not loaded this way; use search_file_records.",input_schema:{type:"object",properties:{file:{type:"string",description:"The file id (from list_files) or part of its name"}},required:["file"]}},
    // Vendor catalogues: a vendor's whole catalogue, read from the file linked to the vendor
    {name:"list_vendor_catalogs",description:"List the vendor catalogues that are loaded, or show the contents of one: its sections with page ranges and model-row counts, edition, whether it has prices, and the company details. With topic set, returns the catalogue's own company, ordering, warranty, materials and green-initiative pages instead. Use first for 'what do we have for WB', 'what does the WB catalogue cover', 'what is WB's warranty', 'how do I place an order with WB'.",input_schema:{type:"object",properties:{vendor:{type:"string",description:"Vendor name or exact catalog_id from list_vendor_catalogs. Optional when only one catalogue is loaded."},topic:{type:"string",description:"Optional. Any text (for example 'company' or 'warranty') returns the catalogue's company, ordering, warranty and policy pages."}},required:[]}},
    {name:"search_vendor_catalog",description:"Search a vendor's catalogue for model codes and words. Returns the matching model rows (model code, PDF page, section, the row as printed: size, weight, description) and the pages that mention the words. Use for 'find ELS7601', 'which WB locker benches do they make', 'what 48 x 72 tables are there', 'WB student desks', 'show every model in the Bookcases section'. A section name with no query lists that section's models. The catalogue has no prices unless list_vendor_catalogs says so.",input_schema:{type:"object",properties:{query:{type:"string",description:"A model code or words. Part of a model code works."},vendor:{type:"string",description:"Vendor name or exact catalog_id from list_vendor_catalogs. Optional when only one catalogue is loaded."},section:{type:"string",description:"Optional section or group to search inside, e.g. 'Seating', 'Lockers and Cubbies'"},limit:{type:"number",description:"Rows to return, up to 60 (default 25)"}},required:[]}},
    {name:"vendor_purchase_history",description:"The COMPANY's full purchase history with a vendor (every job Midwest ordered that vendor's products on, across all reps): jobs, dates, customers, products, model codes and quantities, newest first. With no vendor, ranks which vendors Midwest uses most, optionally only for items matching words. Use for 'what have we bought from Virco', 'purchase history with KI', 'which vendors do we use most for student desks', 'have we ordered this model before'. Open to every role; sales logins get it without dollar amounts.",input_schema:{type:"object",properties:{vendor:{type:"string",description:"Vendor name (partial match). Omit to rank vendors by how often Midwest orders from them."},item:{type:"string",description:"Optional words or a model code to narrow to matching items, e.g. 'student desk' or '4400A'"},limit:{type:"number",description:"Jobs (or vendors) to list, up to 100 (default 25)"}}}},
    {name:"get_catalog_product",description:"Look up one model code in a vendor's catalogue: every row it appears in, with page, section, size and weight columns as printed. Use after search_vendor_catalog or when the user gives an exact model code such as EONP401-EJA. Then use read_catalog_page for the options, colors and specs on its page.",input_schema:{type:"object",properties:{code:{type:"string",description:"The model code, e.g. EONP401-EJA"},vendor:{type:"string",description:"Vendor name or exact catalog_id from list_vendor_catalogs. Optional when only one catalogue is loaded."}},required:["code"]}},
    {name:"read_catalog_page",description:"Show a whole page of a vendor's catalogue to the user: the page picture, every model row on it with sizes, weights and prices when printed, and every line of text on the page. Use the PDF page number the other catalogue tools give. Use this for any question about a product, series, options, colors, materials, how to build a model number, ordering rules or warranty, then explain what is on the page in your own words without repeating the whole page. Set to for a run of pages (up to 4). Set see to true only when the user asks what the page looks like or when you need the picture itself (layout, colors, diagrams): it lets you look at the page image.",input_schema:{type:"object",properties:{page:{type:"number",description:"PDF page number"},to:{type:"number",description:"Optional last page of a run, up to 3 pages after the first"},see:{type:"boolean",description:"True to look at the page picture yourself (costs more; use only when the picture matters)"},vendor:{type:"string",description:"Vendor name or exact catalog_id from list_vendor_catalogs. Optional when only one catalogue is loaded."}},required:["page"]}},
    {name:"edit_vendor_catalog",description:"Edit only one catalogue's title and/or edition. Does not change its PDF, products, prices, vendor, URLs or files. Use list_vendor_catalogs for the exact catalog_id; never infer a bulk change or silently select an edition. Requires the user's on-screen confirmation. Upload a separate catalogue for replacement content.",input_schema:{type:"object",properties:{vendor:{type:"string"},catalog_id:{type:"string"},updates:{type:"object",properties:{title:{type:"string"},edition:{type:"string",description:"YYYY or YYYY-MM-DD from the source; blank if unknown."}},additionalProperties:false}},required:["vendor","catalog_id","updates"]}},
    {name:"delete_vendor_catalog",description:"Recoverably remove exactly one catalogue from its vendor and Brain answers. Files are kept and can be restored on the vendor page. Use list_vendor_catalogs for the exact catalog_id. Never guess, select the newest, or perform broad deletion. Requires the user's on-screen confirmation.",input_schema:{type:"object",properties:{vendor:{type:"string"},catalog_id:{type:"string"}},required:["vendor","catalog_id"]}},
    {name:"ingest_vendor_catalog",description:"Load a vendor's catalogue from the PDF the user attached in this chat, or from a link the user pasted (a PDF link, a Google Drive or Dropbox share link, or the vendor's catalogue web page). Any size, 150 MB and more is fine. It reads every page, model code, product name and price, saves a picture of each page, keeps the PDF, and links all of it to the vendor so list_vendor_catalogs, search_vendor_catalog and read_catalog_page work on it. Use when the user attaches or links a catalogue or price list and says which vendor it belongs to ('load this as WB's catalogue', 'add this link to Fomcore'). Needs the vendor to exist in the Directory. A web page link with several PDFs on it comes back as a list: show it and ask which one, then call again with that PDF's url. Takes a while for a big PDF.",input_schema:{type:"object",properties:{vendor:{type:"string",description:"Vendor name from the Directory, for example 'WB Mfg'"},url:{type:"string",description:"The catalogue link the user pasted, copied exactly. Leave out to use the PDF attached in this chat."},title:{type:"string",description:"Optional catalogue title, for example '2026 Full Line Catalog'. Defaults to the file name."},edition:{type:"string",description:"Optional edition year (YYYY) or date (YYYY-MM-DD), only when stated in the PDF. Omit if unknown; never use the upload date as the edition."},has_prices:{type:"string",enum:["auto","yes","no"],description:"Whether the PDF has prices. Default auto (detected)."}},required:["vendor"]}},
    // Vendor Bills: queries
    {name:"list_vendor_bills",description:"List vendor bills with rich filters. Returns a markdown table. Use when the user says 'show me unpaid bills', 'what bills are due this week', 'list all bills from Marco Group', 'overdue bills', 'show me bills for the Sandburg job', 'show deleted bills'. Bills include both PO-derived bills (auto-generated from purchase orders) and standalone bills (created ad-hoc). Default behavior with no filters returns the 25 most-due-soon unpaid bills.",input_schema:{type:"object",properties:{vendor_name:{type:"string",description:"Filter by vendor name (partial match, case-insensitive)"},job_id:{type:"string",description:"Filter by job ID or name keywords"},status:{type:"string",description:"unpaid | paid | overdue | check_sent | void | deleted | all (default: unpaid)"},due_within_days:{type:"number",description:"Only show bills due within N days from today"},date_from:{type:"string",description:"Bill date from (YYYY-MM-DD)"},date_to:{type:"string",description:"Bill date to (YYYY-MM-DD)"},has_file:{type:"boolean",description:"true to show only bills with attached invoice files, false to show only bills without"},amount_min:{type:"number",description:"Minimum bill amount"},amount_max:{type:"number",description:"Maximum bill amount"},limit:{type:"number",description:"Max rows to return (default 25)"}}}},
    {name:"get_vendor_bill",description:"Get the full record of a vendor bill by its docNum (e.g. BILL-1234-VENDR or a standalone SB-/VC- id). Returns bill details, line items if PO-derived, payment history, and attached file info. Use when user says 'show me bill BILL-6100-SUKI', 'pull up the Doane Keyes bill on G103', 'get the full record for the Marco credit'.",input_schema:{type:"object",properties:{bill_doc_num:{type:"string",description:"The billDocNum (e.g. BILL-1234-VENDR) or standalone SOP id (e.g. SB-xxxxxx, VC-xxxxxx)"}},required:["bill_doc_num"]}},
    {name:"search_bills_by_amount",description:"Find bills within a dollar amount range. Useful for fuzzy lookups like 'find that ~$5K Marco bill' or 'show me all bills between $1000 and $2000'. Searches both unpaid and paid bills unless status is specified.",input_schema:{type:"object",properties:{amount_min:{type:"number",description:"Minimum amount"},amount_max:{type:"number",description:"Maximum amount"},vendor_name:{type:"string",description:"Optional vendor name filter (partial match)"},status:{type:"string",description:"unpaid | paid | all (default: all)"}},required:["amount_min","amount_max"]}},
    {name:"get_bills_summary",description:"Get aggregate totals across all vendor bills: total owed, total paid YTD, total overdue, count of unpaid bills, total credits. Can be broken down by vendor or by job. Use when user says 'how much do we owe vendors right now', 'what is the total outstanding to Marco', 'give me a bills summary', 'how much have we paid out this year'.",input_schema:{type:"object",properties:{group_by:{type:"string",description:"Optional: 'vendor' or 'job' to break down totals by that dimension"},job_id:{type:"string",description:"Optional: restrict summary to a single job"},vendor_name:{type:"string",description:"Optional: restrict summary to a single vendor (partial match)"}}}},
    // Financials-page vendor bills (cat 'VendorBill', VB- ids) -- a different record from the PO-derived bills above. Read-only.
    {name:"list_financials_vendor_bills",description:"List the vendor bills entered on the Financials page (Bills tab, VB- ids): QuickBooks-style bills with a vendor, bill date, due date, category lines and a payment history matched to the bank feed. Returns a markdown table with derived status (open | partial | paid | void), total, paid, balance, overdue flag, lines and payments. Use for 'what do we owe on the Financials bills', 'which bills are overdue', 'show Marco bills entered this month', 'how was the Staples bill paid'. NOT the PO-derived BILL-/SB-/VC- records (use list_vendor_bills for those). Default with no filters: open bills, soonest due first.",input_schema:{type:"object",properties:{status:{type:"string",description:"open (default) | partial | paid | all (all includes void)"},vendor:{type:"string",description:"Filter by vendor name (partial match, case-insensitive)"},date_from:{type:"string",description:"Bill date from (YYYY-MM-DD, inclusive)"},date_to:{type:"string",description:"Bill date to (YYYY-MM-DD, inclusive)"},limit:{type:"number",description:"Max rows to return (default 25, max 200)"}}}},
    // Vendor Bills: actions
    {name:"mark_bill_paid",description:"Mark a vendor bill as paid. Sets status to paid, records check number, pay date, and optional memo. Use when user says 'mark the Marco bill paid with check 1234', 'log payment on BILL-6100-SUKI'. If no pay_date provided, defaults to today.",input_schema:{type:"object",properties:{bill_doc_num:{type:"string",description:"The billDocNum or standalone SOP id"},check_num:{type:"string",description:"Check number (optional but recommended)"},pay_date:{type:"string",description:"Payment date YYYY-MM-DD (defaults to today)"},memo:{type:"string",description:"Optional payment memo"}},required:["bill_doc_num"]}},
    {name:"void_bill",description:"Void a vendor bill (set status to void). Works on BOTH PO-derived bills (BILL-...) and standalone bills (SB-...). The bill stays on record for the audit trail but stops counting toward job cost and Total Owed. Reversible via unvoid_bill. Use when a bill was a duplicate or entered in error.",input_schema:{type:"object",properties:{bill_doc_num:{type:"string"},memo:{type:"string",description:"Optional reason for voiding"}},required:["bill_doc_num"]}},
    {name:"unvoid_bill",description:"Reverse a void on a bill (PO-derived or standalone), returning it to unpaid status.",input_schema:{type:"object",properties:{bill_doc_num:{type:"string"}},required:["bill_doc_num"]}},
    {name:"restore_deleted_bill",description:"Restore a bill that was previously deleted, KEEPING all prior data (payment info, invoice attachment, memo, check number). Equivalent to clicking the green Restore button on the deleted bill row. Use when user says 'restore the bill that was accidentally deleted', 'bring back BILL-XXXX'.",input_schema:{type:"object",properties:{bill_doc_num:{type:"string"}},required:["bill_doc_num"]}},
    {name:"reset_and_restore_bill",description:"Restore a deleted bill as a FRESH unpaid bill, WIPING all prior data (paid status, payment date, check number, invoice attachment, memo, date overrides). Use when prior bill data was wrong (e.g. wrong invoice attached, paid status was a mistake). Equivalent to clicking the yellow Reset & Restore button.",input_schema:{type:"object",properties:{bill_doc_num:{type:"string"}},required:["bill_doc_num"]}},
    {name:"attach_file_to_bill",description:"Attach a PDF or image file to a vendor bill. Uploads to the vendor-invoices storage bucket and links it to the bill. THREE sources, in order of preference: (1) if the user attached the file in THIS chat (paperclip) or loaded it from the Files page, call with JUST bill_doc_num -- the most recently attached file is used automatically; (2) a public file_url; (3) file_base64 with file_name and content_type. Use when user says 'attach this PDF to BILL-XXXX', 'add this invoice to the bill'.",input_schema:{type:"object",properties:{bill_doc_num:{type:"string"},file_url:{type:"string",description:"Public URL of the file to fetch and re-upload"},file_base64:{type:"string",description:"Alternative to file_url: base64-encoded file content"},file_name:{type:"string",description:"Required when using file_base64; recommended for file_url"},content_type:{type:"string",description:"MIME type (e.g. application/pdf, image/jpeg)"}},required:["bill_doc_num"]}},
    {name:"update_bill_details",description:"Update details on an existing PO-tied vendor bill: vendor invoice number, memo, bill date, and due date. Use when user says 'add invoice number 771566 to BILL-6289-SUKI', 'set the vendor invoice number on that bill', 'change the memo'. For standalone bills (SB-/VC- records) use update_vendor_credit. For attaching a PDF use attach_file_to_bill.",input_schema:{type:"object",properties:{bill_doc_num:{type:"string",description:"The bill doc number (e.g. BILL-6289-SUKI)"},vendor_invoice_num:{type:"string",description:"The vendor's invoice number to record on the bill"},memo:{type:"string"},bill_date:{type:"string",description:"Bill date YYYY-MM-DD"},due_date:{type:"string",description:"Due date YYYY-MM-DD"}},required:["bill_doc_num"]}},
    {name:"update_bill_due_date",description:"Override a bill's due date. Stored as a date-override key separate from the bill record so it can be cleared without touching payment data. Use when user says 'push the Marco bill due date out to June 15', 'change the due date on BILL-XXXX'.",input_schema:{type:"object",properties:{bill_doc_num:{type:"string"},due_date:{type:"string",description:"New due date YYYY-MM-DD. Pass an empty string to clear the override and revert to the default (bill date + 30 days)."}},required:["bill_doc_num","due_date"]}},
    {name:"batch_mark_paid",description:"Mark multiple bills paid in one operation. Provide an array of bill_doc_nums, or a filter (vendor + status) to select bills. Set check_num if paying via one check, or method='ach' for ACH. Requires confirm:true to actually apply; without confirm returns a dry-run preview with the count and total.",input_schema:{type:"object",properties:{bill_doc_nums:{type:"array",items:{type:"string"},description:"Explicit list of bill docNums to mark paid"},filter:{type:"object",properties:{vendor_name:{type:"string"},job_id:{type:"string"},status:{type:"string",description:"Filter to unpaid | check_sent | overdue (default unpaid)"}}},check_num:{type:"string",description:"Check number to apply to all selected bills"},method:{type:"string",description:"'check' | 'ach' | 'wire' (defaults to check if check_num provided, else ach)"},pay_date:{type:"string",description:"YYYY-MM-DD, defaults to today"},memo:{type:"string"},confirm:{type:"boolean",description:"Must be true to actually mark paid. Without confirm, returns dry-run preview."}}}},
    // Vendor Credits & Standalone Bills
    {name:"create_vendor_credit",description:"Create a new vendor credit attached to a project. Credits reduce the project's cost and lift margin. Use when a vendor issues a credit memo (e.g. Marco Group credited $1,245.94 for damaged goods on Sandburg MS).",input_schema:{type:"object",properties:{vendor_name:{type:"string",description:"Vendor name (partial match)"},job_id:{type:"string",description:"Job ID or name keywords"},amount:{type:"number",description:"Credit amount in dollars"},credit_date:{type:"string",description:"YYYY-MM-DD (defaults to today)"},ref_number:{type:"string",description:"Vendor credit memo number / reference"},memo:{type:"string",description:"Notes about the credit"},file_url:{type:"string",description:"Optional URL of the credit memo PDF to attach"}},required:["vendor_name","job_id","amount"]}},
    {name:"record_bill_against_po",description:"Enter/record a vendor bill AGAINST an existing purchase order -- the PO-tied bill flow, identical to opening the PO's bill in Documents >> Vendor Bills and entering it. This ATTACHES the bill to the project: the amount reconciles against the cost already on the job's line items instead of adding new cost. ALWAYS PREFER this over create_standalone_bill when the job has a PO for that vendor. Calling it again on an existing bill UPDATES it in place -- e.g. to add the vendor invoice number or correct dates after creation. Use when user says 'enter the Doane Keyes invoice against the PO', 'record bill 771566 on PO-6289-SUKI', 'attach this vendor invoice to the job', 'enter this bill on the project'.",input_schema:{type:"object",properties:{po_doc_num:{type:"string",description:"The PO doc number (e.g. PO-6289-SUKI). If unknown, provide job_id and vendor_name instead."},job_id:{type:"string",description:"Job ID or name keywords -- used with vendor_name to find the PO when po_doc_num is not given"},vendor_name:{type:"string",description:"Vendor name (partial match) -- used with job_id to find the PO"},vendor_invoice_num:{type:"string",description:"The vendor's invoice number to record on the bill"},bill_date:{type:"string",description:"Bill date YYYY-MM-DD (sets the bill date override)"},due_date:{type:"string",description:"Due date YYYY-MM-DD (defaults to bill date + 30 days)"},memo:{type:"string",description:"Optional memo"}}}},
    {name:"create_standalone_bill",description:"Create a standalone vendor bill not tied to a PO. ONLY for charges with no purchase order behind them (one-off vendor charges, freight that arrived without a PO, rebill scenarios). IMPORTANT: standalone bills ADD cost on top of the job's line items. If the job has a PO for this vendor the call is BLOCKED and you must use record_bill_against_po instead (second/third invoices from the same vendor belong on the PO bill, not as standalone). Pass force_standalone: true only for a genuine extra charge with no PO behind it.",input_schema:{type:"object",properties:{vendor_name:{type:"string"},job_id:{type:"string"},amount:{type:"number"},bill_date:{type:"string",description:"YYYY-MM-DD (defaults to today)"},ref_number:{type:"string",description:"Vendor invoice number"},memo:{type:"string"},file_url:{type:"string",description:"Optional URL of the bill PDF to attach"},force_standalone:{type:"boolean",description:"Set true ONLY after confirming this is a true extra charge not covered by any PO on the job -- overrides the duplicate-cost guard"}},required:["vendor_name","job_id","amount"]}},
    {name:"update_vendor_credit",description:"Update an existing vendor credit or standalone bill record. Match by sop_id (VC-xxx or SB-xxx) or by vendor + job + approximate amount. Fields: amount, ref_number, memo, credit_date, paid status, in_line_items. Set in_line_items true on a standalone bill for an item already priced on the job's line items (for example a backordered piece billed on its own invoice): the bill stays for payment but no longer adds to job cost. Prefer this over deleting such a bill.",input_schema:{type:"object",properties:{sop_id:{type:"string",description:"The credit/bill SOP id (VC-xxxxxx or SB-xxxxxx)"},vendor_name:{type:"string",description:"Vendor name for disambiguation when sop_id is unknown"},job_id:{type:"string",description:"Job for disambiguation"},updates:{type:"object",properties:{amount:{type:"number"},ref_number:{type:"string"},memo:{type:"string"},credit_date:{type:"string"},paid:{type:"boolean"},pay_date:{type:"string"},check_num:{type:"string"},in_line_items:{type:"boolean",description:"Standalone bills only: true = already counted in the job's line items, so not added to job cost"}}}},required:["updates"]}},
    {name:"delete_vendor_credit",description:"Delete a vendor credit or standalone bill record. Permanent. Match by sop_id, or by vendor + job + amount. The underlying job/PO/line items are untouched.",input_schema:{type:"object",properties:{sop_id:{type:"string",description:"The credit/bill SOP id"},vendor_name:{type:"string"},job_id:{type:"string"},amount:{type:"number",description:"Used with vendor+job to disambiguate"}}}},
    {name:"list_vendor_credits",description:"List vendor credits and standalone bills with filters. Returns a markdown table. Use when user says 'show me all open credits', 'list Marco credits', 'what credits do we have on the Sandburg job'.",input_schema:{type:"object",properties:{vendor_name:{type:"string"},job_id:{type:"string"},kind:{type:"string",description:"'credit' | 'standalone_bill' | 'all' (default all)"},applied_status:{type:"string",description:"'applied' to show only credits applied to a specific bill, 'unapplied' for unapplied, 'all' for both (default all)"},limit:{type:"number"}}}},
    {name:"apply_credit_to_bill",description:"Reserve an open vendor credit for one of the same vendor's bills. Reserving does not pay anything by itself: when that bill is paid in Documents >> Vendor Bills (tick the bill, then Print Batch Check or Mark Paid, or the bill's Pay button) the Apply Credits window opens with this credit already ticked, the check is written for the bill less the credit, and the credit prints on the check stub next to the invoice. Any open credit can also just be ticked in that window at payment time without reserving it first. Use when user says 'apply the Marco credit to BILL-XXXX'.",input_schema:{type:"object",properties:{credit_sop_id:{type:"string",description:"The VC-xxxxxx SOP id of the credit"},bill_doc_num:{type:"string",description:"The bill to link the credit to"}},required:["credit_sop_id","bill_doc_num"]}},
    {name:"find_unmatched_credits",description:"Find open vendor credits: credits with an amount still left to apply (not used up, not void) that are not reserved for a bill. Useful when reviewing what credits are still available to apply at payment time, or auditing unallocated credits at month-end. Returns a markdown table with the amount left on each, sorted by amount left desc.",input_schema:{type:"object",properties:{vendor_name:{type:"string",description:"Optional vendor name filter"},job_id:{type:"string",description:"Optional job filter"}}}},
    // ==============================================================
    // PURCHASE ORDERS (6 tools, May 21 2026)
    // ==============================================================
    {name:"list_pos",description:"List purchase orders with filters. Returns a markdown table. Use when user says 'show me all open POs', 'list POs for Marco Group', 'what POs are still in new status', 'show me the POs for the Sandburg job'. PO status reflects docStatuses: new (default, not yet drafted), drafted, sent, approved.",input_schema:{type:"object",properties:{job_id:{type:"string",description:"Job ID or name keywords (partial match)"},vendor_name:{type:"string",description:"Vendor name (partial match)"},status:{type:"string",description:"new | drafted | sent | approved | all (default: all)"},older_than_days:{type:"number",description:"Only show POs created more than N days ago"},limit:{type:"number",description:"Max rows to return (default 30)"}}}},
    {name:"get_po",description:"Get the full record of a purchase order by its docNum (e.g. PO-1234-VENDR or PO-1234-VENDR-Sxxxx for ship-to variants). Returns vendor info, job info, all line items with cost/qty/received status, total, and current PO status. Use when user says 'pull up PO-1234-MARCO', 'show me the McCourt PO on North Shore'.",input_schema:{type:"object",properties:{po_doc_num:{type:"string",description:"The PO docNum (PO-XXXX-YYYY or with -SXXXX ship-to suffix)"}},required:["po_doc_num"]}},
    {name:"update_po_status",description:"Set the status of a purchase order to drafted, sent, or approved. Use when user says 'mark PO-XXXX as sent', 'approve the Marco PO on Sandburg'. Once a PO transitions to drafted/sent/approved, the corresponding vendor bill becomes visible in the Vendor Bills tab.",input_schema:{type:"object",properties:{po_doc_num:{type:"string"},status:{type:"string",description:"new | drafted | sent | approved"}},required:["po_doc_num","status"]}},
    {name:"mark_items_received",description:"Bump qtyReceived on one or more line items on a job. The programmatic equivalent of clicking Receive in the Delivery Tracker. Items can be selected by job + description keywords, or by item_id. If quantity is omitted, marks the item fully received (qtyReceived = qtyOrdered). Use when user says 'log 25 chairs received on Sandburg', 'mark the McCourt freight as received', 'receive all items on PO-XXXX'.",input_schema:{type:"object",properties:{job_id:{type:"string",description:"Job ID or name keywords (used with item_description to find items)"},po_doc_num:{type:"string",description:"Alternative: receive items on a specific PO"},item_description:{type:"string",description:"Keywords matching the line item description (omit to apply to all items on the job/PO)"},item_id:{type:"string",description:"Direct line item ID (overrides job+description matching)"},quantity:{type:"number",description:"Number of units received this time. Omit to mark fully received (qtyReceived = qtyOrdered)."},delivery_date:{type:"string",description:"Optional delivery date (YYYY-MM-DD, defaults to today)"}}}},
    {name:"create_po_from_quote",description:"Promote all of a job's POs from 'new' to 'drafted' once the underlying quote is approved or sent. This is the programmatic equivalent of opening each PO in the UI and saving the draft. Side effect: makes the associated vendor bills appear in the Vendor Bills tab. Use when user says 'draft all POs on Sandburg', 'now that the quote is approved, push the POs', 'create POs for this job'.",input_schema:{type:"object",properties:{job_id:{type:"string",description:"Job ID or name keywords"}},required:["job_id"]}},
    {name:"find_pos_awaiting_action",description:"Find purchase orders that are stuck in a state requiring action: created but never drafted, drafted but never sent, sent but never approved. Returns a markdown table sorted by age. Use when user says 'what POs need attention', 'find stuck POs', 'show me POs that have been sitting in new for a week'.",input_schema:{type:"object",properties:{older_than_days:{type:"number",description:"Only flag POs older than this many days (default 7)"},stuck_in_status:{type:"string",description:"Filter to POs stuck in a single status: new | drafted | sent (default: any of the above)"}}}},
    // ==============================================================
    // CUSTOMER INVOICES (7 tools, May 21 2026)
    // ==============================================================
    {name:"list_invoices",description:"List customer invoices with filters. Each job has an invoice (INV-XXXX docNum). Status reflects docStatuses (drafted/sent/approved) AND job.paymentStatus (unpaid/partial/paid). Use when user says 'show me unpaid invoices', 'list invoices for Pewaukee', 'what invoices have been sent but not paid'.",input_schema:{type:"object",properties:{customer_name:{type:"string",description:"Customer name (partial match)"},job_id:{type:"string",description:"Job ID or name keywords"},status:{type:"string",description:"unpaid | paid | partial | sent | drafted | overdue | all (default: unpaid)"},limit:{type:"number"}}}},
    {name:"generate_invoice",description:"Generate a customer invoice for a job in one of five modes. PARTIAL (default): invoice only items where qtyReceived > qtyInvoiced. FULL: invoice all ordered quantities (used when allReceived). ADVANCE: real invoice for items not yet shipped (prepay scenarios), bumps qtyInvoiced to qtyOrdered when accepted. PROFORMA: non-financial 'for approval' invoice. CREDIT_MEMO: credit against prior invoice. Sets the invoice docStatus to 'drafted' and (for ADVANCE) bumps qtyInvoiced on items. Use when user says 'generate an invoice for X', 'create the advance invoice for Y', 'draft a proforma for Z'.",input_schema:{type:"object",properties:{job_id:{type:"string",description:"Job ID or name keywords"},mode:{type:"string",description:"partial | full | advance | proforma | credit_memo (default: partial)"},mark_qty_invoiced:{type:"boolean",description:"For advance mode: if true, bumps qtyInvoiced = qtyOrdered on all items (recording the bill as issued). Defaults to true for advance, false for proforma/credit_memo."}},required:["job_id"]}},
    {name:"mark_all_invoiced_for_job",description:"Set qtyInvoiced = qtyOrdered on every line item for a job. The programmatic equivalent of the 'Mark All Invoiced' button in the invoice preview. Use after generating a full or advance invoice to record that the customer has been billed for all items. Use when user says 'mark everything invoiced on Sandburg', 'we billed them in full'.",input_schema:{type:"object",properties:{job_id:{type:"string"}},required:["job_id"]}},
    {name:"send_invoice_email",description:"Draft an email to the customer with the invoice information. The email is staged in the Brain's pending email panel for the user to review, edit, and send (not sent automatically). Use when user says 'email the Sandburg invoice', 'send the invoice to the Pewaukee contact'. The draft prefills to the customer's on-file email and pulls the invoice docNum + total into the subject/body.",input_schema:{type:"object",properties:{job_id:{type:"string",description:"Job ID or name keywords"},custom_message:{type:"string",description:"Optional additional message to include in the email body"},from_email:{type:"string",description:"Sender email address (e.g. mwelter@mwfurnishings.com)"}},required:["job_id"]}},
    {name:"record_payment",description:"Log a customer payment against a job's invoice. Sets job.paymentStatus and records payment metadata (date, amount, method, ref). Use when user says 'log $5,000 payment on Sandburg via check 8421', 'mark Pewaukee paid in full'. If amount equals or exceeds invoiced total, sets status to paid; otherwise partial.",input_schema:{type:"object",properties:{job_id:{type:"string"},amount:{type:"number",description:"Payment amount in dollars"},pay_date:{type:"string",description:"YYYY-MM-DD (defaults to today)"},method:{type:"string",description:"check | ach | wire | card | cash"},reference:{type:"string",description:"Check number, transaction ID, etc."},memo:{type:"string"}},required:["job_id","amount"]}},
    {name:"find_overdue_invoices",description:"Find customer invoices that are past their payment terms. Returns aging buckets (1-30, 31-60, 60+ days overdue) with total outstanding per bucket. Use when user says 'show me overdue invoices', 'who owes us money', 'aging report'. Each invoice is aged from its own due date, less payments on file; invoices not due yet are never listed as overdue. Give the invoice numbers, dates and days exactly as returned, and pass on the not-aged list.",input_schema:{type:"object",properties:{customer_name:{type:"string",description:"Optional customer name filter"},min_days_overdue:{type:"number",description:"Only show invoices overdue by at least this many days"}}}},
    {name:"generate_payment_reminder_email",description:"Draft a warm-but-firm payment reminder email for an overdue invoice. Stages the draft in the Brain's pending email panel for the user to review and send. Use when user says 'draft a reminder for the Pewaukee overdue invoice', 'send a payment reminder to Hopewell Valley'. Pulls customer contact, terms, and the oldest unpaid invoice's number, balance, due date and days overdue automatically. Firm and final notices are refused for an invoice that is not past due.",input_schema:{type:"object",properties:{job_id:{type:"string",description:"Job ID or name keywords"},tone:{type:"string",description:"warm (default) | firm | final"},from_email:{type:"string"}},required:["job_id"]}}
  ];


  // Execute a tool call locally
  const executeTool=async(toolName,input,catalogProposal)=>{
    try{
      if(toolName==="sales_report"){
        const P=_bkPeriod(input);if(P.error)return{error:P.error};
        let repF=null;if(input&&input.rep){const m=_bkMatchRep(input.rep);if(m.error)return{error:m.error};repF=m.rep}
        const basis=['sales','earned','both'].includes(String(input&&input.basis||'').toLowerCase())?String(input.basis).toLowerCase():'both';
        const rateOf=(id)=>{const r=(reps||[]).find(x=>x.id===id);return (r&&r.commissionRate)||0};
        const inScope=(j)=>!repF||j.salesRep===repF.id;
        const custName=(j)=>{const c=(customers||[]).find(x=>x.id===j.customer);return c?c.name:''};
        const pct=(rv,c)=>rv>0?((rv-c)/rv*100).toFixed(1)+'%':'--';
        let msg='## Sales report: '+P.label+(repF?' -- '+repF.name:'')+'\n';
        if(basis!=='earned'){
          const pj=(jobs||[]).filter(j=>inScope(j)&&_bkIn(_bkJobDate(j),P));
          const by={};pj.forEach(j=>{const k=j.salesRep||'';if(!by[k])by[k]={jobs:0,rev:0,cost:0,comm:0};const f=getJobFinancials(j.id)||{};by[k].jobs++;by[k].rev+=f.totalRevenue||0;by[k].cost+=f.totalCost||0;by[k].comm+=_commissionFor(j.id,rateOf(j.salesRep))});
          msg+='\n### Sales in the period\nJobs dated in the period by their report date (invoice date, else last delivery, else due date, else created), as on the Sales Portal and Financials.\n\n| Rep | Jobs | Sales | Cost | Gross profit | Margin | Commission on these jobs |\n| --- | --- | --- | --- | --- | --- | --- |\n';
          const keys=Object.keys(by).sort((a,b)=>by[b].rev-by[a].rev);const tot={jobs:0,rev:0,cost:0,comm:0};
          keys.forEach(k=>{const x=by[k];tot.jobs+=x.jobs;tot.rev+=x.rev;tot.cost+=x.cost;tot.comm+=x.comm;msg+='| '+_bkCell(_bkRepName(k))+' | '+x.jobs+' | '+_bkUsd(x.rev)+' | '+_bkUsd(x.cost)+' | '+_bkUsd(x.rev-x.cost)+' | '+pct(x.rev,x.cost)+' | '+_bkUsd(x.comm)+' |\n'});
          if(!keys.length)msg+='| No jobs dated in this period | 0 | $0.00 | $0.00 | $0.00 | -- | $0.00 |\n';
          else if(keys.length>1)msg+='| Total | '+tot.jobs+' | '+_bkUsd(tot.rev)+' | '+_bkUsd(tot.cost)+' | '+_bkUsd(tot.rev-tot.cost)+' | '+pct(tot.rev,tot.cost)+' | '+_bkUsd(tot.comm)+' |\n';
          if((repF||(input&&input.list_jobs))&&pj.length){
            msg+='\n| Job | Customer | Date | Sales | Cost | Gross profit | Margin | Paid / phase |\n| --- | --- | --- | --- | --- | --- | --- | --- |\n';
            pj.slice().sort((a,b)=>_bkJobDate(a)-_bkJobDate(b)).slice(0,80).forEach(j=>{const f=getJobFinancials(j.id)||{};const rv=f.totalRevenue||0,c=f.totalCost||0;msg+='| '+_bkCell(j.name)+' ('+j.id+') | '+_bkCell(custName(j))+' | '+_bkIso(_bkJobDate(j))+' | '+_bkUsd(rv)+' | '+_bkUsd(c)+' | '+_bkUsd(rv-c)+' | '+pct(rv,c)+' | '+_bkCell((j.paymentStatus||'unpaid')+' / '+(j.phase||''))+' |\n'});
            if(pj.length>80)msg+='\n'+(pj.length-80)+' more jobs not listed.\n';
          }
        }
        if(basis!=='sales'){
          const ej=(jobs||[]).filter(j=>inScope(j)&&commissionEarned(j)&&_bkIn(parseLocalDate(commissionEarnedDate(j)),P));
          const by={};ej.forEach(j=>{const k=j.salesRep||'';if(!by[k])by[k]={jobs:0,rev:0,profit:0,comm:0};const f=getJobFinancials(j.id)||{};by[k].jobs++;by[k].rev+=f.totalRevenue||0;by[k].profit+=Math.max(0,(f.totalRevenue||0)-(f.totalCost||0));by[k].comm+=_commissionFor(j.id,rateOf(j.salesRep))});
          msg+='\n### Commission earned in the period\nJobs paid in full AND closed out, dated by whichever came last, as on the Commissions page.\n\n| Rep | Jobs earned | Sales | Profit | Commission earned |\n| --- | --- | --- | --- | --- |\n';
          const keys=Object.keys(by).sort((a,b)=>by[b].comm-by[a].comm);
          keys.forEach(k=>{const x=by[k];msg+='| '+_bkCell(_bkRepName(k))+' | '+x.jobs+' | '+_bkUsd(x.rev)+' | '+_bkUsd(x.profit)+' | '+_bkUsd(x.comm)+' |\n'});
          if(!keys.length)msg+='| No commission earned in this period | 0 | $0.00 | $0.00 | $0.00 |\n';
          const undated=(jobs||[]).filter(j=>inScope(j)&&commissionEarned(j)&&!commissionEarnedDate(j)).length;
          if(undated)msg+='\n'+undated+' job'+(undated!==1?'s are':' is')+' paid and closed out but '+(undated!==1?'have':'has')+' no paid date, so '+(undated!==1?'they fall':'it falls')+' in no period until one is added.\n';
        }
        return{success:true,message:msg};
      }
      if(toolName==="profit_and_loss"){
        const ae=_bkAdminErr();if(ae)return ae;
        const P=_bkPeriod(input);if(P.error)return{error:P.error};
        const R=_bkPL(P);
        const ord=(o)=>Object.entries(o).filter(([,v])=>Math.abs(v)>=0.005).sort((a,b)=>Math.abs(b[1])-Math.abs(a[1]));
        let msg='## Profit & Loss: '+P.label+'\nThe same figures as Financials >> P&L with From '+P.from+' and To '+P.to+'. Accounts counted: '+R.view+'. Bank-feed rows, transfers, bill payments and balance-sheet entries stay off the P&L, as on the page.\n\n| Line | Amount |\n| --- | --- |\n';
        const nInv=(n)=>n+' invoice'+(n!==1?'s':'');
        msg+='| '+SALES_LABEL+' ('+nInv(R.sales.invoices.length)+' by invoice date) | '+_bkUsd(R.sales.total)+' |\n';
        if(R.sales.undated.length)msg+='| '+UNDATED_SALES_LABEL+' ('+nInv(R.sales.undated.length)+', placed by job date) | '+_bkUsd(R.sales.undatedTotal)+' |\n';
        ord(R.rev).forEach(([c,v])=>{msg+='| Revenue: '+_bkCell(c)+' | '+_bkUsd(v)+' |\n'});
        msg+='| Total revenue | '+_bkUsd(R.totalRev)+' |\n';
        const ex={[FURNISHINGS_CATEGORY]:R.furn.total};Object.entries(R.exp).forEach(([c,v])=>{ex[c]=(ex[c]||0)+v});Object.entries(R.bill).forEach(([c,v])=>{ex[c]=(ex[c]||0)+v});
        ord(ex).forEach(([c,v])=>{msg+='| Expense: '+_bkCell(c)+(R.bill[c]&&Math.abs(R.bill[c])>=0.005?' (incl. '+_bkUsd(R.bill[c])+' from vendor bills)':'')+' | '+_bkUsd(v)+' |\n'});
        msg+='| Total costs and expenses | '+_bkUsd(R.totalCost)+' |\n| Gross profit | '+_bkUsd(R.gross)+' |\n| Net income | '+_bkUsd(R.net)+' |\n';
        if(R.deposits)msg+='\n'+R.deposits+' customer deposit'+(R.deposits!==1?'s':'')+' totaling '+_bkUsd(R.depositTotal)+' applied to Accounts Receivable, not counted as income.\n';
        const own=Object.entries(R.renamed);if(own.length)msg+='\nShown under QuickBooks account names. The entries keep these categories, so use them to list or change transactions: '+own.map(([c,n])=>_bkCell(c)+' (on '+_bkCell(n)+')').join('; ')+'.\n';
        R.sales.duplicates.forEach(d=>{msg+='\nInvoice #'+_bkCell(d.invoiceNum)+' ('+_bkUsd(d.amount)+') repeats another invoice on '+_bkCell(d.name||d.jobId)+' and is counted once.\n'});
        return{success:true,message:msg};
      }
      if(toolName==="list_transactions"){
        const ae=_bkAdminErr();if(ae)return ae;
        const i=input||{};const hasP=!!(i.from||i.to||i.quarter||i.month||i.year||i.period);
        const P=_bkPeriod(hasP?i:{period:'all'});if(P.error)return{error:P.error};
        const txns=_bkTxns();const v=_bkView(txns);
        const aRef=String(i.account||'').trim();const allA=aRef.toLowerCase()==='all';let acctId=null;
        if(aRef&&!allA){const a=_bkResolveAcct(aRef,txns);if(a.error)return{error:a.error};acctId=a.id}
        const q=String(i.search||'').toLowerCase().trim(),cat=String(i.category||'').toLowerCase().trim(),typ=String(i.type||'').toLowerCase().trim(),src=String(i.source||'all').toLowerCase();
        const minA=_bkAmt(i.min_amount),maxA=_bkAmt(i.max_amount);
        const srcOf=(t)=>t.plaidId?'bank feed':t.source==='statement'?'statement':'manual';
        const rows=txns.filter(t=>{
          if(acctId){if(t.account!==acctId)return false}else if(!allA&&!_bkInView(t,v))return false;
          if(t.date){const d=parseLocalDate(t.date);if(!d||d<P.fromD||d>P.toD)return false}else if(hasP)return false;
          if(typ&&String(t.type||'expense').toLowerCase()!==typ)return false;
          if(cat&&!String(t.category||'Uncategorized').toLowerCase().includes(cat))return false;
          if(q&&!(String(t.description||'').toLowerCase().includes(q)||String(t.category||'').toLowerCase().includes(q)||String(t.id).toLowerCase()===q))return false;
          const a=Math.abs(parseFloat(t.amount)||0);if(isFinite(minA)&&a<Math.abs(minA)-0.0001)return false;if(isFinite(maxA)&&a>Math.abs(maxA)+0.0001)return false;
          if(src==='bank'&&srcOf(t)==='manual')return false;if(src==='manual'&&srcOf(t)!=='manual')return false;if(src==='brain'&&t.addedVia!=='brain')return false;
          return true});
        if(String(i.sort||'')==='amount')rows.sort((a,b)=>Math.abs(parseFloat(b.amount)||0)-Math.abs(parseFloat(a.amount)||0));else rows.sort((a,b)=>String(b.date||'').localeCompare(String(a.date||'')));
        const lim=Math.max(1,Math.min(300,Math.floor(Number(i.limit)||50)));
        const byT={};rows.forEach(t=>{const k=t.type||'expense';byT[k]=(byT[k]||0)+(parseFloat(t.amount)||0)});
        let msg='## Transactions: '+P.label+' -- '+rows.length+' found\n'+(acctId?'Account: '+_bkAcctName(acctId,v.meta):allA?'Every account, including excluded ones':'Accounts the Financials pages count: '+(v.active?v.sel.map(id=>_bkAcctName(id,v.meta)).join(', '):'all except excluded'))+'. Totals: '+(Object.keys(byT).map(k=>k+' '+_bkUsd(byT[k])).join(', ')||'none')+'\n\n';
        if(rows.length){msg+='| ID | Date | Description | Category | Type | Account | Amount | Source |\n| --- | --- | --- | --- | --- | --- | --- | --- |\n';rows.slice(0,lim).forEach(t=>{msg+='| '+t.id+' | '+(t.date||'--')+' | '+_bkCell(String(t.description||'').slice(0,70))+' | '+_bkCell(t.category||'Uncategorized')+' | '+(t.type||'expense')+' | '+_bkCell(_bkAcctName(t.account,v.meta))+' | '+_bkUsd(parseFloat(t.amount)||0)+' | '+srcOf(t)+(t.billId?', paid a bill':'')+' |\n'});if(rows.length>lim)msg+='\n'+(rows.length-lim)+' more not shown. Narrow the search or raise the limit (up to 300).\n'}
        return{success:true,message:msg};
      }
      if(toolName==="add_transactions"){
        const ae=_bkAdminErr();if(ae)return ae;
        const list=Array.isArray(input&&input.transactions)?input.transactions:[];
        if(!list.length)return{error:'No transactions to add.'};
        if(list.length>300)return{error:'That is '+list.length+' transactions. Add up to 300 at a time.'};
        const txns=_bkTxns();const v=_bkView(txns);
        const defA=_bkResolveAcct(input.account,txns);if(defA.error)return{error:defA.error};
        let tombs=null;try{tombs=await db.fetchTombstones()}catch{tombs=null}
        const deadFp=new Set((Array.isArray(tombs)?tombs:[]).filter(x=>x&&!x.restoredAt).map(x=>x.fingerprint||bankTxnFingerprint(x)));
        const exactKey=(t)=>[t.account||'',t.date||'',_bkMoney(parseFloat(t.amount)||0).toFixed(2),String(t.description||'').trim().toLowerCase(),String(t.category||'').trim().toLowerCase(),t.type||'expense'].join('|');
        const have=new Set(txns.map(exactKey));const looks=new Map();txns.forEach(t=>looks.set(bankTxnFingerprint(t),t));
        const TYPES=['expense','revenue','asset','liability','equity'];const ok=[],skipped=[],flags=[];
        list.forEach((r,ix)=>{
          const n=ix+1;const x=r&&typeof r==='object'?r:{};
          const date=String(x.date||'').trim();const desc=String(x.description||'').trim().replace(/\s+/g,' ').slice(0,200);
          const category=String(x.category||'').trim().slice(0,80)||'Uncategorized';
          let type=String(x.type||'').toLowerCase().trim();if(!type)type=/^revenue/i.test(category)?'revenue':'expense';
          const amt=_bkAmt(x.amount);
          if(!_bkIsDate(date))return skipped.push('row '+n+': "'+date+'" is not a real date (YYYY-MM-DD)');
          if(!desc)return skipped.push('row '+n+': no description');
          if(!TYPES.includes(type))return skipped.push('row '+n+': type must be expense, revenue, asset, liability or equity');
          if(!isFinite(amt)||amt===0)return skipped.push('row '+n+': amount "'+x.amount+'" is not a number other than zero');
          const lk=_brainLockCheck(date);if(lk)return skipped.push('row '+n+': '+lk);
          let acct=defA.id;if(x.account){const a=_bkResolveAcct(x.account,txns);if(a.error)return skipped.push('row '+n+': '+a.error);acct=a.id}
          const rec={date,description:desc,category,amount:String(amt),type,account:acct};
          const ek=exactKey(rec);if(have.has(ek))return skipped.push('row '+n+': already in the books ('+date+' '+_bkUsd(amt)+' '+desc.slice(0,40)+')');
          const fp=bankTxnFingerprint(rec);if(deadFp.has(fp))return skipped.push('row '+n+': matches a deleted bank transaction ('+date+' '+_bkUsd(amt)+'); allow it again on Financials >> Review first');
          const near=looks.get(fp);if(near)flags.push('row '+n+' ('+date+' '+_bkUsd(amt)+' '+desc.slice(0,40)+') and '+near.id+' "'+String(near.description||'').slice(0,40)+'"');
          have.add(ek);looks.set(fp,{...rec,id:'row '+n});ok.push(rec);
        });
        if(!ok.length)return{error:'Nothing was added. '+skipped.slice(0,12).join('; ')+(skipped.length>12?'; and '+(skipped.length-12)+' more':'')};
        const stamp=Date.now();const by=(currentUser&&(currentUser.name||currentUser.email))||'Brain';const at=new Date().toISOString();
        ok.forEach((rec,k)=>{addSop({id:'TXN-'+stamp+'-'+Math.random().toString(36).slice(2,6)+'-b'+k,title:rec.description,cat:'ManualTxn',icon:'dollar',content:JSON.stringify({...rec,addedVia:'brain',addedBy:by,addedAt:at}),custom:true})});
        const byT={};ok.forEach(r2=>{byT[r2.type]=(byT[r2.type]||0)+Number(r2.amount)});
        const accts=Array.from(new Set(ok.map(r2=>r2.account)));
        const off=(a)=>v.meta[a]&&v.meta[a].excluded?' (an excluded account, so these stay off the P&L and Balance Sheet)':(v.active&&!v.sel.includes(a))?' (not in the Financials account filter, so these stay off the P&L and Balance Sheet until it is picked there)':'';
        let msg='Added '+ok.length+' transaction'+(ok.length!==1?'s':'')+' ('+Object.keys(byT).map(k=>k+' '+_bkUsd(byT[k])).join(', ')+') on '+accts.map(a=>_bkAcctName(a,v.meta)+off(a)).join(', ')+'.';
        if(skipped.length)msg+=' Skipped '+skipped.length+': '+skipped.slice(0,15).join('; ')+(skipped.length>15?'; and '+(skipped.length-15)+' more':'')+'.';
        if(flags.length)msg+=' Worth a look, same date, amount and first words: '+flags.slice(0,10).join('; ')+(flags.length>10?'; and '+(flags.length-10)+' more':'')+'.';
        return{success:true,message:msg};
      }
      if(toolName==="update_transactions"){
        const ae=_bkAdminErr();if(ae)return ae;
        const ids=Array.isArray(input&&input.ids)?input.ids.map(String):[];const u=input&&input.updates&&typeof input.updates==='object'?input.updates:{};
        if(!ids.length)return{error:'Give the ids of the transactions to change (list_transactions shows them).'};
        if(ids.length>300)return{error:'Change up to 300 transactions at a time.'};
        const fields=['category','type','account','date','amount','description'].filter(k=>u[k]!==undefined&&u[k]!==null&&String(u[k]).trim()!=='');
        if(!fields.length)return{error:'Say what to change: category, type, account, date, amount or description.'};
        const txns=_bkTxns();const TYPES=['expense','revenue','asset','liability','equity'];
        let nAcct=null;if(fields.includes('account')){const a=_bkResolveAcct(u.account,txns);if(a.error)return{error:a.error};nAcct=a.id}
        const nType=fields.includes('type')?String(u.type).toLowerCase().trim():null;if(nType&&!TYPES.includes(nType))return{error:'Type must be expense, revenue, asset, liability or equity.'};
        const nDate=fields.includes('date')?String(u.date).trim():null;if(nDate&&!_bkIsDate(nDate))return{error:'The new date must be a real date, YYYY-MM-DD.'};
        let nAmt=null;if(fields.includes('amount')){nAmt=_bkAmt(u.amount);if(!isFinite(nAmt)||nAmt===0)return{error:'The new amount must be a number other than zero.'}}
        const done=[],skipped=[];const at=new Date().toISOString();
        ids.forEach(id=>{
          const t=txns.find(x=>x.id===id);if(!t)return skipped.push(id+': not found');
          if((t.plaidId||t.source==='statement')&&fields.some(f=>['account','date','amount','description'].includes(f)))return skipped.push(id+': a bank row keeps the bank\'s date, amount, description and account; only its category and type can change');
          if(t.billId&&(fields.includes('category')||fields.includes('type')))return skipped.push(id+': paid against a vendor bill; remove that payment on the Bills tab first');
          const lk=_brainLockCheck(t.date)||(nDate?_brainLockCheck(nDate):null);if(lk)return skipped.push(id+': '+lk);
          const nx={...t};delete nx.id;
          if(fields.includes('category'))nx.category=String(u.category).trim().slice(0,80);
          if(nType)nx.type=nType;else if(fields.includes('category'))nx.type=bankCategoryType(nx.category,t.type||'expense');
          if(nAcct)nx.account=nAcct;if(nDate)nx.date=nDate;if(nAmt!==null)nx.amount=String(nAmt);if(fields.includes('description'))nx.description=String(u.description).trim().replace(/\s+/g,' ').slice(0,200);
          nx.editedVia='brain';nx.editedAt=at;
          addSop({id:t.id,title:nx.description||'Transaction',cat:'ManualTxn',icon:'dollar',content:JSON.stringify(nx),custom:true});
          done.push(t);
        });
        if(!done.length)return{error:'Nothing changed. '+skipped.slice(0,12).join('; ')+(skipped.length>12?'; and '+(skipped.length-12)+' more':'')};
        const what=fields.map(f=>f+' to '+(f==='account'?_bkAcctName(nAcct):f==='amount'?_bkUsd(nAmt):String(u[f]).trim())).join(', ');
        return{success:true,message:'Changed '+done.length+' transaction'+(done.length!==1?'s':'')+': '+what+'.'+(skipped.length?' Skipped '+skipped.length+': '+skipped.slice(0,12).join('; ')+'.':'')};
      }
      if(toolName==="delete_transactions"){
        const ae=_bkAdminErr();if(ae)return ae;
        const ids=Array.isArray(input&&input.ids)?input.ids.map(String):[];if(!ids.length)return{error:'Give the ids of the transactions to delete (list_transactions shows them).'};
        if(ids.length>200)return{error:'Delete up to 200 transactions at a time.'};
        const txns=_bkTxns();const done=[],skipped=[];
        ids.forEach(id=>{const t=txns.find(x=>x.id===id);if(!t)return skipped.push(id+': not found');if(t.billId)return skipped.push(id+': paid against a vendor bill; remove that payment on the Bills tab first');const lk=_brainLockCheck(t.date);if(lk)return skipped.push(id+': '+lk);deleteSop(id);done.push(t)});
        if(!done.length)return{error:'Nothing was deleted. '+skipped.slice(0,12).join('; ')};
        const bank=done.filter(t=>t.plaidId||t.source==='statement').length;
        return{success:true,message:'Deleted '+done.length+' transaction'+(done.length!==1?'s':'')+' ('+_bkUsd(done.reduce((a,t)=>a+(parseFloat(t.amount)||0),0))+').'+(bank?' '+bank+' came from the bank, so the AIOS remembers '+(bank!==1?'them':'it')+' as deleted and the bank feed will not bring '+(bank!==1?'them':'it')+' back (Financials >> Review can allow one again).':'')+(skipped.length?' Skipped '+skipped.length+': '+skipped.slice(0,12).join('; ')+'.':'')};
      }
      if(toolName==="balance_sheet_lines"){
        const ae=_bkAdminErr();if(ae)return ae;
        const asOf=String(input&&input.as_of||'').trim()||_bkIso(new Date());if(!_bkIsDate(asOf))return{error:'Give the date as YYYY-MM-DD.'};
        const d0=parseLocalDate(asOf);const asOfD=new Date(d0.getFullYear(),d0.getMonth(),d0.getDate(),23,59,59);
        const raw=_bkBookRaw();const accts=_bkBSAccounts(asOfD);const cash=_bkLiveCash();
        const bk=(b)=>b?_bkUsd(b.amount)+' as of '+b.asOf+(b.applies?'':' (dated after '+asOf+', not used)'):'--';
        let msg='## Balance Sheet lines as of '+asOf+'\nThe full statement is Financials >> Balance Sheet with To '+asOf+'. A line uses its QuickBooks book balance once that date has come; otherwise the AIOS figure.\n\n| Line | AIOS figure | QuickBooks book balance | On the sheet |\n| --- | --- | --- | --- |\n';
        Object.keys(BS_SYSTEM).forEach(k=>{const b=_bkBookOf(raw,k,asOfD);if(k==='commissions'&&!(b&&b.applies&&b.amount))return;const comp=k==='cash_hand'?0:k==='cash_mm'?(cash?cash.cash_mm:0):k==='cash'&&cash!==null?cash.cash:null;msg+='| '+BS_SYSTEM[k]+' | '+(comp!==null?_bkUsd(comp)+(k==='cash_hand'||!comp?'':' (live bank)'):'see the Balance Sheet page')+' | '+bk(b)+' | '+(b&&b.applies?_bkUsd(b.amount):comp!==null?_bkUsd(comp):'the page figure')+' |\n'});
        accts.forEach(a=>{msg+='| '+_bkCell(a.label)+' ('+a.kind+') | '+_bkUsd(a.computed)+' ('+a.count+' entr'+(a.count!==1?'ies':'y')+') | '+bk(a.book)+' | '+_bkUsd(a.value)+' |\n'});
        const pl=_bkPL(_bkPeriod({from:asOf.slice(0,4)+'-01-01',to:asOf}));
        msg+='| Net Income (Jan 1 to '+asOf+') | '+_bkUsd(pl.net)+' | never typed over | '+_bkUsd(pl.net)+' |\n';
        return{success:true,message:msg};
      }
      if(toolName==="recent_actions"){
        const groups=_undoLog();
        if(!groups.length)return{success:true,message:'The Brain has no confirmed changes on record yet. It keeps its last 10.'};
        let msg='## What the Brain changed recently\n\n| When | By | What it did | Records | Undone | Id |\n| --- | --- | --- | --- | --- | --- |\n';
        groups.slice().reverse().forEach(g=>{msg+='| '+_uWhen(g.at)+' | '+_bkCell(g.by)+' | '+_bkCell((g.tools||[]).map(t=>t.label).join('; ').slice(0,220))+' | '+g.entries.length+' | '+(g.undone?'yes, '+_uWhen(g.undoneAt):'no')+' | '+g.id+' |\n'});
        return{success:true,message:msg};
      }
      if(toolName==="undo_last_action"){
        const groups=_undoLog();const me=_uUser();const mine=(g)=>_bkRole==='admin'||g.by===me;
        let g=null;
        if(input&&input.group_id){g=groups.find(x=>x.id===String(input.group_id));if(!g)return{error:'No change with id '+input.group_id+' in the Brain\'s history (it keeps its last 10).'};if(g.undone)return{error:'That change was already undone on '+_uWhen(g.undoneAt)+'.'};if(!mine(g))return{error:'Only an admin can undo a change someone else made.'}}
        else g=groups.filter(x=>!x.undone&&mine(x)).pop()||null;
        if(!g)return{error:'There is no change from the Brain left to undo. It keeps its last 10 confirmed changes.'};
        const r=await _undoApply(g);
        if(r.release.length)_uReleaseTombs(r.release).catch(()=>{});
        // A step where nothing could be put back stays undoable (e.g. after its month is reopened).
        if(r.done.length)_undoWrite(groups.map(x=>x.id===g.id?{...x,undone:true,undoneAt:new Date().toISOString(),undoneBy:me,undoSkipped:r.skipped}:x));
        const what=(g.tools||[]).map(t=>t.label).join('; ');
        const notes=Array.from(new Set((g.tools||[]).map(t=>_BK_UNDO_NOTES[t.name]).filter(Boolean)));
        if(!r.done.length)return{error:'Nothing could be undone for the change from '+_uWhen(g.at)+'. '+r.skipped.join('; ')+'. It stays on the list, so it can be undone once that is sorted out.'};
        return{success:true,message:'Undid the change from '+_uWhen(g.at)+' ('+what.slice(0,200)+'). Put back: '+r.done.join('; ')+'.'+(r.skipped.length?' Left alone: '+r.skipped.join('; ')+'.':'')+(notes.length?' Note: '+notes.join('; ')+'.':'')};
      }
      if(toolName==="set_book_balances"){
        const ae=_bkAdminErr();if(ae)return ae;
        const lines=Array.isArray(input&&input.lines)?input.lines:[];if(!lines.length)return{error:'No book balances given.'};if(lines.length>100)return{error:'Set up to 100 lines at a time.'};
        const raw=_bkBookRaw();const next={...raw};const accts=_bkBSAccounts(new Date(2100,0,1));
        const SYS={'cash':'cash','bank accounts':'cash','checking':'cash','cornerstone bank checking':'cash','10110 cornerstone bank checking':'cash','money market':'cash_mm','cornerstone money market':'cash_mm','10120 cornerstone money market':'cash_mm','cash on hand':'cash_hand','11000 accounts receivable':'ar','20000 accounts payable':'ap','inventory asset-1':'inventory','cash & cash equivalents':'cash','cash and cash equivalents':'cash','ar':'ar','a/r':'ar','accounts receivable':'ar','receivables':'ar','inventory':'inventory','inventory (in transit)':'inventory','ap':'ap','a/p':'ap','accounts payable':'ap','payables':'ap','commissions':'commissions','commissions payable':'commissions','commission payable':'commissions'};
        const by=(currentUser&&(currentUser.name||currentUser.email))||'admin';const at=new Date().toISOString();const done=[],skipped=[];
        lines.forEach((l,ix)=>{
          const x=l&&typeof l==='object'?l:{};const n=ix+1;
          const name=String(x.line||x.account||'').trim().replace(/\s+/g,' ');if(!name)return skipped.push('line '+n+': no line name');
          let key=SYS[name.toLowerCase()]||null;let label=key?BS_SYSTEM[key]:'';
          if(!key){
            const kind=String(x.kind||'').toLowerCase().trim();const ln=name.toLowerCase();
            const hits=accts.filter(a=>(a.name.toLowerCase()===ln||a.label.toLowerCase()===ln)&&(!kind||a.kind===kind));
            const bookHits=Object.keys(raw).filter(k=>{const c=k.indexOf(':');return c>0&&k.slice(c+1).toLowerCase()===ln&&(!kind||k.slice(0,c)===kind)});
            if(hits.length===1){key=hits[0].key;label=hits[0].label}
            else if(!hits.length&&bookHits.length===1){const c=bookHits[0].indexOf(':');key=bsKeyFor(bookHits[0].slice(0,c),bookHits[0].slice(c+1));label=bsLabel(key)}
            else if(['asset','liability','equity'].includes(kind)){key=bsKeyFor(kind,name.slice(0,80));label=bsLabel(key)}
            else return skipped.push(name+': say whether it is an asset, liability or equity account');
          }
          const prev=next[key];
          if(prev&&typeof prev==='object'&&_bkIsDate(prev.asOf)){const lk=_brainLockCheck(prev.asOf);if(lk)return skipped.push(label+': '+lk)}
          if(x.clear===true){const same=bsBookKeys(next,key);if(!same.length)return skipped.push(label+': has no book balance to clear');const shut=same.map(k=>next[k]&&next[k].asOf).filter(_bkIsDate).map(_brainLockCheck).find(Boolean);if(shut)return skipped.push(label+': '+shut);same.forEach(k=>delete next[k]);return done.push('cleared '+label)}
          const amt=_bkAmt(x.amount);if(!isFinite(amt))return skipped.push(label+': amount "'+x.amount+'" is not a number');
          const asOf=String(x.as_of||'').trim();if(!_bkIsDate(asOf))return skipped.push(label+': as_of must be a real date, YYYY-MM-DD');
          const lk2=_brainLockCheck(asOf);if(lk2)return skipped.push(label+': '+lk2);
          next[key]={amount:amt,asOf,memo:String(x.memo||'').trim().slice(0,200),setAt:at,setBy:by};
          done.push(label+' '+_bkUsd(amt)+' as of '+asOf);
        });
        if(!done.length)return{error:'No book balances changed. '+skipped.join('; ')};
        addSop({id:_BK_BOOK_ID,title:'Balance Sheet book balances',cat:'Settings',icon:'file',content:JSON.stringify({lines:next,updatedAt:at,updatedBy:by}),custom:true});
        return{success:true,message:'QuickBooks book balances: '+done.join('; ')+'.'+(skipped.length?' Skipped: '+skipped.join('; ')+'.':'')+' Each shows on Financials >> Balance Sheet whenever the To date is on or after its date, with the AIOS figure underneath.'};
      }
      if(toolName==="update_job"){
        const job=findJob(input.job_id);
        if(!job)return{error:"Job not found: "+input.job_id};
        updateJob(job.id,input.updates||{});
        return{success:true,message:"Updated "+job.name+": "+Object.entries(input.updates||{}).map(([k,v])=>k+"="+v).join(", ")};
      }
      if(toolName==="create_job"){
        let id="JOB-"+new Date().getFullYear()+"-"+String(jobs.length+1).padStart(3,"0");
        const cust=input.customer_name?findCustomer(input.customer_name):null;
        const rep=input.sales_rep_name?reps.find(r=>r.name.toLowerCase().includes(input.sales_rep_name.toLowerCase())):null;
        id=addJob({id,name:input.name,customer:cust?.id||"",salesRep:rep?.id||"",phase:input.phase||"Quoting",paymentStatus:"unpaid",notes:input.notes||""})||id;
        id=await _uConfirmJob(id);
        return{success:true,message:"Created job: "+input.name+" ("+id+")"+(cust?" for "+cust.name:"")+(rep?" rep: "+rep.name:"")};
      }
      if(toolName==="update_line_item"){
        if(input.tag&&input.job_id){
          const job=findJob(input.job_id);if(!job)return{error:"Job not found: "+input.job_id};
          const tg=String(input.tag).trim().toLowerCase();const all=getJobItems(job.id);
          let rows=all.filter(i=>String(i.tag||'').trim().toLowerCase()===tg);
          if(input.model_number){const mn=String(input.model_number).trim().toLowerCase();rows=rows.filter(i=>String(i.modelNumber||'').toLowerCase().includes(mn))}
          if(!rows.length){const tags=Array.from(new Set(all.map(i=>String(i.tag||'').trim()).filter(Boolean))).sort();return{error:'No line items tagged "'+String(input.tag).trim()+'"'+(input.model_number?' with model '+input.model_number:'')+' on '+job.name+'. Tags on this job: '+(tags.join(', ')||'none')+'.'}}
          if(!input.updates||typeof input.updates!=='object'||!Object.keys(input.updates).length)return{error:'Say what to change on the '+String(input.tag).trim()+' rows.'};
          rows.forEach(i=>updateLineItem(i.id,input.updates));
          const units=rows.reduce((a,i)=>a+(Number(i.qtyOrdered)||0),0);
          return{success:true,message:'Updated '+rows.length+' line item'+(rows.length!==1?'s':'')+' tagged '+String(input.tag).trim()+' on '+job.name+' ('+units+' unit'+(units!==1?'s':'')+'): '+Object.entries(input.updates).map(([k,v])=>k+'='+v).join(', ')};
        }
        let item=null;
        if(input.item_id)item=lineItems.find(i=>i.id===input.item_id);
        if(!item&&input.job_id&&input.item_description){
          const job=findJob(input.job_id);
          if(!job)return{error:"Job not found: "+input.job_id};
          const jobItems=getJobItems(job.id);
          const desc=(input.item_description||'').toLowerCase();
          item=jobItems.find(i=>i.description.toLowerCase().includes(desc))||jobItems.find(i=>(i.modelNumber||'').toLowerCase().includes(desc))||jobItems.find(i=>(i.manufacturer||'').toLowerCase().includes(desc));
        }
        if(!item)return{error:"Line item not found. Provide item_id or job_id + item_description."};
        updateLineItem(item.id,input.updates||{});
        return{success:true,message:"Updated line item: "+item.description+" on job "+item.jobId};
      }
      if(toolName==="get_job_details"){
        const job=findJob(input.job_id);
        if(!job)return{error:"Job not found: "+input.job_id};
        const items=getJobItems(job.id);
        const f=getJobFinancials(job.id);
        const cust=customers.find(c=>c.id===job.customer);
        const rep=reps.find(r=>r.id===job.salesRep);
        const clean=(s)=>(s||'--').replace(/\n/g,' ').replace(/\r/g,'').replace(/\|/g,'/').replace(/\s+/g,' ').trim()||'--';
        let msg="**"+job.name+"** ("+job.id+")\n";
        msg+="Customer: "+(cust?.name||"--")+" | Rep: "+(rep?.name||"--")+" | Phase: "+job.phase+" | Payment: "+job.paymentStatus+"\n";
        msg+="Revenue: $"+f.totalRevenue.toFixed(2)+" | Cost: $"+f.totalCost.toFixed(2)+" | Margin: "+f.margin.toFixed(1)+"% | Items: "+items.length+"\n";
        if(job.terms)msg+="Terms: "+job.terms+(job.poNumber?" | PO#: "+job.poNumber:"")+(job.dueDate?" | Due: "+job.dueDate:"")+"\n";
        msg+="\n| # | Tag | Description | Vendor | Model | Color | Qty | Cost | Price | Line Total | Received | Invoiced | Status |\n";
        msg+="| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |\n";
        items.forEach((it,idx)=>{
          const v=vendors.find(v2=>v2.id===it.vendor);
          const total=((it.priceExtended&&it.priceExtended>0)?it.priceExtended:(it.unitPrice||0)*(it.qtyOrdered||0));
          const status=it.qtyReceived>=it.qtyOrdered?"complete":it.qtyReceived>0?"partial":"ordered";
          msg+="| "+(idx+1)+" | "+clean(it.tag)+" | "+clean(it.description)+" | "+clean(v?.name||it.manufacturer)+" | "+clean(it.modelNumber)+" | "+clean(it.color)+" | "+it.qtyOrdered+" | $"+(it.unitCost||0).toFixed(2)+" | $"+(it.unitPrice||0).toFixed(2)+" | $"+total.toFixed(2)+" | "+it.qtyReceived+"/"+it.qtyOrdered+" | "+(Number(it.qtyInvoiced)||0)+"/"+it.qtyOrdered+" | "+status+" |\n";
        });
        msg+="\nYou can ask me to update any line item by description (e.g. 'change the desk price to $300') or make bulk changes.";
        return{success:true,message:msg};
      }
      if(toolName==="bulk_edit_line_items"){
        const job=findJob(input.job_id);
        if(!job)return{error:"Job not found: "+input.job_id};
        const allItems=getJobItems(job.id);
        const filter=(input.filter_description||'').toLowerCase();
        const _ftag=String(input.filter_tag||'').trim().toLowerCase();
        const targets=(filter?allItems.filter(i=>i.description.toLowerCase().includes(filter)||(i.manufacturer||'').toLowerCase().includes(filter)||(i.modelNumber||'').toLowerCase().includes(filter)):allItems).filter(i=>!_ftag||String(i.tag||'').trim().toLowerCase()===_ftag);
        if(targets.length===0)return{error:"No items matched filter: "+(input.filter_description||"")+(_ftag?" tag "+input.filter_tag:"")+(!filter&&!_ftag?"(all)":"")};
        let ct=0;const u=input.updates||{};
        targets.forEach(item=>{
          const changes={};
          if(u.qtyReceived!==undefined)changes.qtyReceived=u.qtyReceived;
          if(u.unitPrice!==undefined)changes.unitPrice=u.unitPrice;
          if(u.unitCost!==undefined)changes.unitCost=u.unitCost;
          if(u.shippingPerUnit!==undefined)changes.shippingPerUnit=u.shippingPerUnit;
          if(u.installPerUnit!==undefined)changes.installPerUnit=u.installPerUnit;
          if(u.price_multiply)changes.unitPrice=Math.round(item.unitPrice*u.price_multiply*100)/100;
          if(u.cost_multiply)changes.unitCost=Math.round(item.unitCost*u.cost_multiply*100)/100;
          if(Object.keys(changes).length>0){updateLineItem(item.id,changes);ct++}
        });
        return{success:true,message:"Updated "+ct+" line items on "+job.name+(filter?" (filter: "+input.filter_description+")":"")+(_ftag?" (tag "+String(input.filter_tag).trim()+")":"")};
      }
      if(toolName==="log_delivery"){
        const job=findJob(input.job_id);
        if(!job)return{error:"Job not found: "+input.job_id};
        const items=getJobItems(job.id);
        const kw=(input.item_description||"").toLowerCase();
        const item=items.find(i=>i.description.toLowerCase().includes(kw))||items.find(i=>{const words=kw.split(/\s+/);return words.some(w=>w.length>2&&i.description.toLowerCase().includes(w))});
        if(!item)return{error:"No line item matching '"+input.item_description+"' on "+job.name+". Items: "+items.map(i=>i.description).join(", ")};
        const qty=input.quantity||0;
        const newRcv=Math.min(item.qtyReceived+qty,item.qtyOrdered);
        updateLineItem(item.id,{qtyReceived:newRcv,deliveryDate:new Date().toISOString().split("T")[0]});
        return{success:true,message:"Logged "+qty+" received for '"+item.description+"' on "+job.name+" (now "+newRcv+"/"+item.qtyOrdered+")"};
      }
      if(toolName==="bulk_update_jobs"){
        const f=input.filter||{};const u=input.updates||{};
        let matched=jobs;
        if(f.phase)matched=matched.filter(j=>j.phase.toLowerCase()===f.phase.toLowerCase());
        if(f.paymentStatus)matched=matched.filter(j=>j.paymentStatus===f.paymentStatus);
        if(f.all_delivered)matched=matched.filter(j=>{const items=getJobItems(j.id);return items.length>0&&items.every(i=>i.qtyReceived>=i.qtyOrdered)});
        if(matched.length===0)return{error:"No jobs matched the filter: "+JSON.stringify(f)};
        matched.forEach(j=>updateJob(j.id,u));
        return{success:true,message:"Updated "+matched.length+" jobs: "+matched.map(j=>j.name).join(", ")+" >> "+Object.entries(u).map(([k,v])=>k+"="+v).join(", ")};
      }
      if(toolName==="create_task"){
        const id="TASK-"+Math.random().toString(36).slice(2,8);
        const job=input.job_id?findJob(input.job_id):null;
        addSop({id,title:input.text||"Untitled",cat:"Task",icon:"check",content:JSON.stringify({text:input.text,assignees:input.assignees||[],due:input.due||"",priority:input.priority||"normal",status:input.status||"To Do",jobId:job?.id||"",jobName:job?.name||"",notes:"",link:""}),custom:true});
        return{success:true,message:"Created task: "+input.text+(input.assignees?.length?" (assigned to "+input.assignees.join(", ")+")":"")+(input.due?" due "+input.due:"")};
      }
      if(toolName==="add_note"){
        const id="NOTE-"+Math.random().toString(36).slice(2,8);
        const title=input.title||(input.content||"").split("\n")[0].slice(0,60)||"Untitled";
        addSop({id,title,cat:"Notes",icon:"file",content:JSON.stringify({text:input.content,folder:input.folder||"General",date:new Date().toISOString()}),custom:true});
        return{success:true,message:"Note saved: "+title};
      }
      if(toolName==="update_payment_status"){
        const job=findJob(input.job_id);
        if(!job)return{error:"Job not found: "+input.job_id};
        updateJob(job.id,{paymentStatus:input.status,endDate:input.status==="paid"?new Date().toISOString().split("T")[0]:job.endDate||""});
        return{success:true,message:job.name+" payment >> "+input.status};
      }
      if(toolName==="create_payment_link"){
        const job=findJob(input.job_id);
        if(!job)return{error:"Job not found: "+input.job_id};
        const f=getJobFinancials(job.id);const cust=customers.find(c=>c.id===job.customer);
        if(f.totalRevenue<=0)return{error:job.name+" has $0 revenue -- cannot create payment link"};
        try{
          const r=await authFetch("/api/stripe-pay",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"create_checkout",job_name:job.name,customer_name:cust?.name||"",customer_email:cust?.email||"",amount_cents:Math.round(f.totalRevenue*100),job_id:job.id})});
          const data=await r.json();
          if(data.url)return{success:true,message:"Payment link created for "+job.name+" ($"+f.totalRevenue.toLocaleString()+"): "+data.url,paymentUrl:data.url};
          return{error:"Stripe error: "+(data.error||"Failed")};
        }catch(err){return{error:"Stripe error: "+err.message}}
      }
      if(toolName==="add_vendor"){
        const existing=vendors.find(v=>v.name.toLowerCase()===input.name.toLowerCase());
        if(existing)return{error:"Vendor already exists: "+existing.name};
        const id="V-"+Date.now()+"-"+Math.random().toString(36).slice(2,6);
        addVendor({id,name:input.name,category:input.category||"Furniture",contact:input.contact||"",email:input.email||"",phone:input.phone||"",discountRate:input.discount_rate||0});
        return{success:true,message:"Added vendor: "+input.name+(input.category?" ("+input.category+")":"")+(input.discount_rate?" at "+Math.round(input.discount_rate*100)+"% discount":"")};
      }
      if(toolName==="update_vendor"){
        const v=findVendor(input.vendor_name);
        if(!v)return{error:"Vendor not found: "+input.vendor_name};
        updateVendor(v.id,input.updates||{});
        return{success:true,message:"Updated "+v.name+": "+Object.entries(input.updates||{}).map(([k,val])=>k+"="+val).join(", ")};
      }
      if(toolName==="add_customer"){
        const existing=customers.find(c=>c.name.toLowerCase()===input.name.toLowerCase());
        if(existing)return{error:"Customer already exists: "+existing.name};
        const id="C-"+Date.now()+"-"+Math.random().toString(36).slice(2,6);
        addCustomer({id,name:input.name,type:input.type||"School District",contact:input.contact||"",email:input.email||"",phone:input.phone||"",address:input.address||""});
        return{success:true,message:"Added customer: "+input.name+(input.type?" ("+input.type+")":"")};
      }
      if(toolName==="update_customer"){
        const c=findCustomer(input.customer_name);
        if(!c)return{error:"Customer not found: "+input.customer_name};
        updateCustomer(c.id,input.updates||{});
        return{success:true,message:"Updated "+c.name+": "+Object.entries(input.updates||{}).map(([k,val])=>k+"="+val).join(", ")};
      }
      if(toolName==="create_sop"){
        const id="SOP-"+Math.random().toString(36).slice(2,8);
        addSop({id,title:input.title,cat:input.category||"Custom",icon:"file",content:input.content,custom:true});
        return{success:true,message:"Created SOP: "+input.title+" ["+( input.category||"Custom")+"]"};
      }
      if(toolName==="conditional_update"){
        const f=input.filters||{};const u=input.updates||{};
        let matched=[...jobs];
        if(f.phase)matched=matched.filter(j=>j.phase.toLowerCase()===f.phase.toLowerCase());
        if(f.paymentStatus)matched=matched.filter(j=>j.paymentStatus===f.paymentStatus);
        if(f.all_items_received)matched=matched.filter(j=>{const items=getJobItems(j.id);return items.length>0&&items.every(i=>i.qtyReceived>=i.qtyOrdered)});
        if(f.has_invoiced_items)matched=matched.filter(j=>{const items=getJobItems(j.id);return items.some(i=>i.qtyInvoiced>0)});
        if(f.customer_name){const cn=f.customer_name.toLowerCase();matched=matched.filter(j=>{const c=customers.find(c2=>c2.id===j.customer);return c&&c.name.toLowerCase().includes(cn)})}
        if(f.rep_name){const rn=f.rep_name.toLowerCase();matched=matched.filter(j=>{const r=reps.find(r2=>r2.id===j.salesRep);return r&&r.name.toLowerCase().includes(rn)})}
        if(matched.length===0)return{error:"No jobs matched: "+input.condition_description+". Filters: "+JSON.stringify(f)};
        matched.forEach(j=>updateJob(j.id,u));
        const details=matched.map(j=>{const c=customers.find(c2=>c2.id===j.customer);return j.name+(c?" ("+c.name+")":"")}).join(", ");
        return{success:true,message:"Condition: "+input.condition_description+"\nMatched "+matched.length+" jobs: "+details+"\nApplied: "+Object.entries(u).map(([k,v])=>k+" >> "+v).join(", ")};
      }
      if(toolName==="generate_document"){
        const job=findJob(input.job_id);
        if(!job)return{error:"Job not found: "+input.job_id};
        const dt=(input.doc_type||"").toLowerCase();
        // Navigate to documents page and set up for the right tab
        if(setPage)setPage("documents");
        // Store the target document info globally so DocumentsPage can pick it up
        window._brainDocTarget={jobId:job.id,docType:dt,timestamp:Date.now()};
        const docLabel=dt==="invoice"?"Invoice":dt==="quote"?"Quote":dt==="po"?"Purchase Orders":"Document";
        return{success:true,message:"Opening "+docLabel+" for "+job.name+". Navigate to the "+docLabel+" tab in Documents to view and export it."};
      }
      if(toolName==="delete_job"){
        const job=findJob(input.job_id);
        if(!job)return{error:"Job not found: "+input.job_id};
        const jobItems=getJobItems(job.id);
        jobItems.forEach(i=>deleteLineItem(i.id));
        deleteJob(job.id);
        return{success:true,message:"Deleted job '"+job.name+"' and "+jobItems.length+" line items."};
      }
      if(toolName==="duplicate_job"){
        const job=findJob(input.job_id);
        if(!job)return{error:"Job not found: "+input.job_id};
        let newId="JOB-"+new Date().getFullYear()+"-"+String(jobs.length+1).padStart(3,"0");
        const newName=input.new_name||job.name+" (Copy)";
        newId=addJob({id:newId,name:newName,customer:job.customer,salesRep:job.salesRep,phase:"Quoting",paymentStatus:"unpaid",notes:job.notes||"",terms:job.terms||"Net 30",shipTo:job.shipTo||"",billTo:job.billTo||""})||newId;
        newId=await _uConfirmJob(newId);
        const srcItems=getJobItems(job.id);
        let ct=0;
        srcItems.forEach(item=>{
          const newItemId=newId+"-item-"+String(ct+1).padStart(3,"0");
          addLineItem({id:newItemId,jobId:newId,description:item.description,vendor:item.vendor,tag:item.tag||"",manufacturer:item.manufacturer||"",modelNumber:item.modelNumber||"",color:item.color||"",unitCost:item.unitCost,unitPrice:item.unitPrice,shippingPerUnit:item.shippingPerUnit||0,installPerUnit:item.installPerUnit||0,qtyOrdered:item.qtyOrdered,qtyReceived:0,qtyInvoiced:0,listPrice:item.listPrice||0});
          ct++;
        });
        const cust=customers.find(c=>c.id===job.customer);
        return{success:true,message:"Duplicated '"+job.name+"' as '"+newName+"' ("+newId+") with "+ct+" line items. Phase: Quoting. Customer: "+(cust?.name||"same")+"."};
      }
      if(toolName==="search_and_report"){
        const f=input.filters||{};const entity=(input.report_type||"jobs").toLowerCase();const limit=input.limit||20;
        if(entity==="jobs"||entity==="job"){
          let results=[...jobs];
          if(f.phase)results=results.filter(j=>j.phase.toLowerCase()===f.phase.toLowerCase());
          if(f.paymentStatus)results=results.filter(j=>j.paymentStatus===f.paymentStatus);
          if(f.customer_name){const cn=f.customer_name.toLowerCase();results=results.filter(j=>{const c=customers.find(c2=>c2.id===j.customer);return c&&c.name.toLowerCase().includes(cn)})}
          if(f.rep_name){const rn=f.rep_name.toLowerCase();results=results.filter(j=>{const r=reps.find(r2=>r2.id===j.salesRep);return r&&r.name.toLowerCase().includes(rn)})}
          results=results.map(j=>{const fin=getJobFinancials(j.id);const c=customers.find(c2=>c2.id===j.customer);const r=reps.find(r2=>r2.id===j.salesRep);return{...j,revenue:fin.totalRevenue,cost:fin.totalCost,margin:fin.margin,customerName:c?.name||"",repName:r?.name||""}});
          if(f.min_revenue)results=results.filter(j=>j.revenue>=f.min_revenue);
          if(f.max_revenue)results=results.filter(j=>j.revenue<=f.max_revenue);
          if(f.min_margin)results=results.filter(j=>j.margin>=f.min_margin);
          if(f.max_margin)results=results.filter(j=>j.margin<=f.max_margin);
          const sortKey=input.sort_by||"revenue";
          results.sort((a,b)=>(b[sortKey]||0)-(a[sortKey]||0));
          results=results.slice(0,limit);
          if(results.length===0)return{success:true,message:"No jobs matched the criteria."};
          const report=results.map((j,i)=>(i+1)+". **"+j.name+"** | "+j.phase+" | Rev: $"+Math.round(j.revenue).toLocaleString()+" | Cost: $"+Math.round(j.cost).toLocaleString()+" | Margin: "+j.margin.toFixed(1)+"% | Pay: "+j.paymentStatus+" | Customer: "+j.customerName+" | Rep: "+j.repName).join("\n");
          return{success:true,message:"Found "+results.length+" jobs:\n\n"+report};
        }
        if(entity==="vendors"||entity==="vendor"){
          let results=vendors.map(v=>{const spend=lineItems.filter(i=>i.vendor===v.id||i.vendor===v.name).reduce((s,i)=>s+(i.unitCost||0)*i.qtyOrdered,0);const jobCount=new Set(lineItems.filter(i=>i.vendor===v.id||i.vendor===v.name).map(i=>i.jobId)).size;return{...v,spend,jobCount}});
          if(f.min_spend)results=results.filter(v=>v.spend>=f.min_spend);
          if(f.vendor_name)results=results.filter(v=>v.name.toLowerCase().includes(f.vendor_name.toLowerCase()));
          results.sort((a,b)=>b.spend-a.spend);
          results=results.filter(v=>v.spend>0).slice(0,limit);
          if(results.length===0)return{success:true,message:"No vendors matched the criteria."};
          const report=results.map((v,i)=>(i+1)+". **"+v.name+"** | Spend: $"+Math.round(v.spend).toLocaleString()+" | "+v.jobCount+" jobs | Cat: "+(v.category||"--")+" | Discount: "+(v.discountRate?(v.discountRate*100).toFixed(0)+"%":"--")).join("\n");
          return{success:true,message:"Found "+results.length+" vendors:\n\n"+report};
        }
        if(entity==="customers"||entity==="customer"){
          let results=customers.map(c=>{const cJobs=jobs.filter(j=>j.customer===c.id);const revenue=cJobs.reduce((s,j)=>s+getJobFinancials(j.id).totalRevenue,0);return{...c,revenue,jobCount:cJobs.length}});
          if(f.customer_name)results=results.filter(c=>c.name.toLowerCase().includes(f.customer_name.toLowerCase()));
          if(f.min_revenue)results=results.filter(c=>c.revenue>=f.min_revenue);
          results.sort((a,b)=>b.revenue-a.revenue);
          results=results.filter(c=>c.revenue>0).slice(0,limit);
          if(results.length===0)return{success:true,message:"No customers matched the criteria."};
          const report=results.map((c,i)=>(i+1)+". **"+c.name+"** | Revenue: $"+Math.round(c.revenue).toLocaleString()+" | "+c.jobCount+" jobs | Type: "+(c.type||"--")).join("\n");
          return{success:true,message:"Found "+results.length+" customers:\n\n"+report};
        }
        return{error:"Unknown entity type: "+entity+". Use: jobs, vendors, or customers"};
      }
      if(toolName==="add_line_items"){
        const job=findJob(input.job_id);
        if(!job)return{error:"Job not found: "+input.job_id};
        const items=input.items||[];
        if(items.length===0)return{error:"No items provided"};
        let ct=0;const existingCount=getJobItems(job.id).length;
        items.forEach((item,idx)=>{
          const itemId=job.id+"-item-"+String(existingCount+idx+1).padStart(3,"0");
          const vendor=item.vendor?findVendor(item.vendor):(item.vendor_name?findVendor(item.vendor_name):null);
          addLineItem({id:itemId,jobId:job.id,description:item.description||"",manufacturer:item.manufacturer||"",modelNumber:item.model_number||"",color:item.color||"",vendor:vendor?.id||item.vendor_name||"",unitPrice:item.unit_price||0,unitCost:item.unit_cost||0,qtyOrdered:item.quantity||1,qtyReceived:0,qtyInvoiced:0,shippingPerUnit:0,installPerUnit:0,listPrice:0,tag:""});
          ct++;
        });
        const totalRev=items.reduce((s,i)=>(s+(i.unit_price||0)*(i.quantity||1)),0);
        return{success:true,message:"Added "+ct+" line item"+(ct!==1?"s":"")+" to "+job.name+":\n"+items.map(i=>"- "+(i.quantity||1)+"x "+(i.description||i.manufacturer||"item")+" @ $"+(i.unit_price||0).toLocaleString()+" each").join("\n")+"\nTotal added: $"+totalRev.toLocaleString()};
      }
      if(toolName==="navigate_to_page"){
        const pageMap={dashboard:"dashboard",jobs:"jobs",documents:"documents",deliveries:"deliveries",financials:"financials",playbook:"playbook",tasks:"tasks",notes:"notes",brain:"brain",commissions:"commissions",salesportal:"salesportal",import:"jobs",sales:"salesportal"};
        const p=pageMap[(input.page||"").toLowerCase()]||input.page;
        if(p&&setPage)setPage(p);
        return{success:true,message:"Navigated to "+p};
      }
      if(toolName==="save_memory"){
        const mem=updateMemory(input.category,input.content,input.metadata);
        return{success:true,message:"Memory saved: ["+input.category+"] "+input.content.slice(0,100)+(input.content.length>100?"...":"")};
      }
      if(toolName==="recall_memory"){
        const q2=(input.query||"").toLowerCase();
        const matches=brainMemory.filter(m=>{const title=(m.title||"").toLowerCase();let text="";try{text=JSON.parse(m.content).text||""}catch{text=m.content||""}text=text.toLowerCase();return q2.split(/\s+/).filter(w=>w.length>2).some(w=>title.includes(w)||text.includes(w))});
        if(matches.length===0)return{success:true,message:"No memories found matching '"+input.query+"'. "+brainMemory.length+" total memories stored."};
        const results=matches.map(m=>{try{const d=JSON.parse(m.content);return"["+m.title+"] "+d.text}catch{return"["+m.title+"] "+m.content}}).join("\n\n");
        return{success:true,message:"Found "+matches.length+" memories:\n\n"+results};
      }
      if(toolName==="detect_anomalies"){
        const findings=[];const focus=(input.focus||"all").toLowerCase();
        if(focus==="all"||focus==="payments"){
          const {overdue}=brainInvoiceAging(jobs,lineItems,customSops);
          if(overdue.length>0)findings.push({severity:"HIGH",area:"Payments",detail:overdue.length+" overdue invoices totaling $"+Math.round(overdue.reduce((s,r)=>s+r.open,0)).toLocaleString()});
        }
        if(focus==="all"||focus==="deliveries"){
          const stalled=jobs.filter(j=>{const items=getJobItems(j.id);return j.phase==="Ordered"&&items.length>0&&items.every(i=>i.qtyReceived===0)&&new Date()-new Date(j.createdDate)>14*86400000});
          if(stalled.length>0)findings.push({severity:"MEDIUM",area:"Deliveries",detail:stalled.length+" jobs ordered 14+ days ago with zero deliveries"});
        }
        if(focus==="all"||focus==="margins"){
          const lowMargin=jobs.filter(j=>{const f=getJobFinancials(j.id);return f.totalRevenue>1000&&f.margin<15});
          if(lowMargin.length>0)findings.push({severity:"HIGH",area:"Margins",detail:lowMargin.length+" jobs below 15% margin: "+lowMargin.map(j=>j.name+" ("+getJobFinancials(j.id).margin.toFixed(1)+"%)").join(", ")});
        }
        if(focus==="all"||focus==="vendors"){
          const vs={};lineItems.forEach(i=>{const v=vendors.find(v2=>v2.id===i.vendor);if(v){vs[v.name]=(vs[v.name]||0)+i.unitCost*i.qtyOrdered}});
          const tot=Object.values(vs).reduce((s,v)=>s+v,0);const top=Object.entries(vs).sort((a,b)=>b[1]-a[1])[0];
          if(top&&tot>0&&top[1]/tot>0.4)findings.push({severity:"MEDIUM",area:"Vendors",detail:"Concentration risk: "+top[0]+" = "+Math.round(top[1]/tot*100)+"% of spend"});
        }
        if(findings.length===0)return{success:true,message:"No anomalies detected. Business looks healthy."};
        return{success:true,message:"Found "+findings.length+" items:\n\n"+findings.sort((a,b)=>(a.severity==="HIGH"?0:1)-(b.severity==="HIGH"?0:1)).map(f=>"**["+f.severity+"] "+f.area+":** "+f.detail).join("\n\n")};
      }
      if(toolName==="analyze_trends"){
        const metric=(input.metric||"revenue").toLowerCase();
        if(metric.includes("revenue")){
          const monthly={};jobs.forEach(j=>{const d=new Date(j.createdDate);const key=d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0");monthly[key]=(monthly[key]||0)+getJobFinancials(j.id).totalRevenue});
          const sorted=Object.entries(monthly).sort((a,b)=>a[0].localeCompare(b[0]));
          return{success:true,message:"**Revenue by Month:**\n\n"+sorted.map(([m,v])=>m+": $"+Math.round(v).toLocaleString()).join("\n")+"\n\nTotal: $"+Math.round(sorted.reduce((s,e)=>s+e[1],0)).toLocaleString()};
        }
        if(metric.includes("margin")){
          const jm=jobs.map(j=>({name:j.name,margin:getJobFinancials(j.id).margin,rev:getJobFinancials(j.id).totalRevenue})).filter(j=>j.rev>0).sort((a,b)=>a.margin-b.margin);
          const avg=jm.reduce((s,j)=>s+j.margin,0)/jm.length;
          return{success:true,message:"**Margin Analysis:**\nAvg: "+avg.toFixed(1)+"%\nLowest: "+jm.slice(0,3).map(j=>j.name+" ("+j.margin.toFixed(1)+"%)").join(", ")+"\nHighest: "+jm.slice(-3).reverse().map(j=>j.name+" ("+j.margin.toFixed(1)+"%)").join(", ")};
        }
        if(metric.includes("vendor")){
          const vs={};lineItems.forEach(i=>{const v=vendors.find(v2=>v2.id===i.vendor);if(v){vs[v.name]=(vs[v.name]||0)+i.unitCost*i.qtyOrdered}});
          return{success:true,message:"**Top Vendor Spend:**\n\n"+Object.entries(vs).sort((a,b)=>b[1]-a[1]).slice(0,10).map(([n,s],i)=>(i+1)+". "+n+": $"+Math.round(s).toLocaleString()).join("\n")};
        }
        if(metric.includes("rep")){
          const rd=reps.filter(r=>!r.id.includes("SEED_FLAG")).map(r=>{const rj=jobs.filter(j=>j.salesRep===r.id);return{name:r.name,jobs:rj.length,rev:rj.reduce((s,j)=>s+getJobFinancials(j.id).totalRevenue,0)}}).sort((a,b)=>b.rev-a.rev);
          return{success:true,message:"**Rep Performance:**\n\n"+rd.map((r,i)=>(i+1)+". "+r.name+": "+r.jobs+" jobs, $"+Math.round(r.rev).toLocaleString()).join("\n")};
        }
        return{success:true,message:"Available metrics: revenue, margins, vendor_spend, rep_performance"};
      }
      if(toolName==="workflow_trigger"){
        const w=(input.workflow||"").toLowerCase();const results=[];
        if(w.includes("overdue")&&(w.includes("email")||w.includes("remind")||w.includes("collect"))){
          const {overdue:oi}=brainInvoiceAging(jobs,lineItems,customSops);
          results.push("Found "+oi.length+" overdue invoices:");
          oi.forEach(r=>{const c=customers.find(c2=>c2.id===r.job.customer);results.push("- #"+r.invoiceNum+" "+r.job.name+" ("+(c?.name||"")+": $"+r.open.toFixed(2)+", due "+r.dueDate+", "+r.daysOverdue+" days past due)")});
        } else if(w.includes("uninvoiced")||w.includes("not yet invoiced")||(w.includes("received")&&w.includes("invoice"))){
          const ui=lineItems.filter(i=>i.qtyReceived>i.qtyInvoiced);const byJob={};
          ui.forEach(i=>{const j=jobs.find(j2=>j2.id===i.jobId);byJob[j?.name||i.jobId]=(byJob[j?.name||i.jobId]||[]);byJob[j?.name||i.jobId].push(i)});
          results.push("Found "+ui.length+" items received but not invoiced:");
          Object.entries(byJob).forEach(([n,items])=>{results.push("- "+n+": "+items.length+" items, $"+Math.round(items.reduce((s,i)=>s+i.unitPrice*(i.qtyReceived-i.qtyInvoiced),0)).toLocaleString())});
        } else {results.push("Available workflows: overdue collection emails, uninvoiced items flagging, past-due task creation")}
        if(input.dry_run!==false)results.push("\n**DRY RUN** -- no actions taken.");
        return{success:true,message:results.join("\n")};
      }
      if(toolName==="summarize_context"){
        const type=(input.entity_type||"").toLowerCase();
        if(type==="business"||input.entity_name==="all"){
          const tr=jobs.reduce((s,j)=>s+getJobFinancials(j.id).totalRevenue,0);const tc=jobs.reduce((s,j)=>s+getJobFinancials(j.id).totalCost,0);
          const phases={};jobs.forEach(j=>{phases[j.phase]=(phases[j.phase]||0)+1});
          return{success:true,message:"**BUSINESS BRIEFING**\n\nPipeline: "+jobs.length+" jobs | $"+Math.round(tr).toLocaleString()+" revenue | "+(tr>0?((tr-tc)/tr*100).toFixed(1):0)+"% margin\nBy Phase: "+Object.entries(phases).map(([p,c])=>p+": "+c).join(", ")+"\nVendors: "+vendors.length+" | Customers: "+customers.length+" | Reps: "+reps.filter(r=>!r.id.includes("SEED_FLAG")).length+"\nItems: "+lineItems.length+" total, "+lineItems.filter(i=>i.qtyOrdered>i.qtyReceived).length+" pending delivery"};
        }
        if(type==="job"){const job=findJob(input.entity_name);if(!job)return{error:"Job not found"};const f=getJobFinancials(job.id);const items=getJobItems(job.id);const c=customers.find(c2=>c2.id===job.customer);const r=reps.find(r2=>r2.id===job.salesRep);return{success:true,message:"**JOB: "+job.name+"**\n"+job.phase+" | "+(job.paymentStatus||"unpaid")+"\nCustomer: "+(c?.name||"--")+" | Rep: "+(r?.name||"--")+"\nRev: $"+Math.round(f.totalRevenue).toLocaleString()+" | Cost: $"+Math.round(f.totalCost).toLocaleString()+" | Margin: "+f.margin.toFixed(1)+"%\nItems: "+items.length+", "+f.totalReceived+"/"+f.totalOrdered+" received"+(job.notes?"\nNotes: "+job.notes:"")};}
        if(type==="vendor"){const v=findVendor(input.entity_name);if(!v)return{error:"Vendor not found"};const vi=lineItems.filter(i=>i.vendor===v.id);const spend=vi.reduce((s,i)=>s+i.unitCost*i.qtyOrdered,0);return{success:true,message:"**VENDOR: "+v.name+"**\n"+v.category+" | Discount: "+(v.discountRate*100).toFixed(0)+"%\nContact: "+(v.contact||"--")+" | "+(v.email||"--")+"\nSpend: $"+Math.round(spend).toLocaleString()+" across "+[...new Set(vi.map(i=>i.jobId))].length+" jobs"};}
        if(type==="customer"){const c2=findCustomer(input.entity_name);if(!c2)return{error:"Customer not found"};const cj=jobs.filter(j=>j.customer===c2.id);return{success:true,message:"**CUSTOMER: "+c2.name+"**\n"+c2.type+" | "+(c2.email||"--")+" | "+(c2.phone||"--")+"\nJobs: "+cj.length+" | Revenue: $"+Math.round(cj.reduce((s,j)=>s+getJobFinancials(j.id).totalRevenue,0)).toLocaleString()};}
        return{error:"Use entity_type: job, vendor, customer, or business"};
      }
      if(toolName==="predictive_flag"){
        const flags=[];const f2=(input.focus||"all").toLowerCase();
        if(f2.includes("payment")||f2==="all"){
          brainInvoiceAging(jobs,lineItems,customSops).overdue.forEach(r=>{
            flags.push({risk:r.daysOverdue>15?"HIGH":"MEDIUM",type:"Payment",detail:r.job.name+": invoice #"+r.invoiceNum+", $"+r.open.toFixed(2)+" is "+r.daysOverdue+" days past due"});
          });
        }
        if(f2.includes("delivery")||f2==="all"){
          jobs.filter(j=>["Ordered","In Production"].includes(j.phase)).forEach(j=>{
            const pending=getJobItems(j.id).filter(i=>i.qtyOrdered>i.qtyReceived);
            if(pending.length>0&&j.dueDate){const dt=Math.round((new Date(j.dueDate)-new Date())/86400000);
              if(dt<0)flags.push({risk:"HIGH",type:"Delivery",detail:j.name+": PAST DUE "+Math.abs(dt)+" days, "+pending.length+" items pending"});
              else if(dt<7)flags.push({risk:"HIGH",type:"Delivery",detail:j.name+": due in "+dt+" days, "+pending.length+" items pending"});
            }
          });
        }
        if(f2.includes("margin")||f2==="all"){
          jobs.forEach(j=>{const ff=getJobFinancials(j.id);if(ff.totalRevenue>5000&&ff.margin<10)flags.push({risk:"HIGH",type:"Margin",detail:j.name+": "+ff.margin.toFixed(1)+"% on $"+Math.round(ff.totalRevenue).toLocaleString()})});
        }
        if(flags.length===0)return{success:true,message:"No significant risks detected."};
        return{success:true,message:"**RISK FLAGS** ("+flags.length+"):\n\n"+flags.sort((a,b)=>(a.risk==="HIGH"?0:1)-(b.risk==="HIGH"?0:1)).map(f=>"**["+f.risk+"] "+f.type+":** "+f.detail).join("\n\n")};
      }
      if(toolName==="database_query"){
        try{
          const table=input.table||"jobs";let data2;
          if(table==="jobs")data2=jobs;else if(table==="line_items")data2=lineItems;else if(table==="vendors")data2=vendors;else if(table==="customers")data2=customers;else if(table==="reps")data2=reps.filter(r=>!r.id.includes("SEED_FLAG"));else return{error:"Invalid table"};
          if(input.filters){Object.entries(input.filters).forEach(([k,v])=>{data2=data2.filter(row=>{const rv=row[k]||row[k.replace(/_([a-z])/g,(_,c)=>c.toUpperCase())]||"";if(typeof v==="string")return String(rv).toLowerCase().includes(v.toLowerCase());return rv===v})});}
          data2=data2.slice(0,input.limit||50);
          if(data2.length===0)return{success:true,message:"No results in "+table+"."};
          if(table==="jobs")return{success:true,message:"Found "+data2.length+" jobs:\n"+data2.map(j=>{const f=getJobFinancials(j.id);return j.name+" ["+j.phase+"] $"+Math.round(f.totalRevenue).toLocaleString()+" "+f.margin.toFixed(1)+"% "+j.paymentStatus}).join("\n")};
          if(table==="line_items")return{success:true,message:"Found "+data2.length+" items:\n"+data2.map(i=>(i.description||'').replace(/\n/g,' ').trim()+" qty:"+i.qtyOrdered+" $"+i.unitPrice).join("\n")};
          if(table==="vendors")return{success:true,message:"Found "+data2.length+" vendors:\n"+data2.map(v=>v.name+" ["+v.category+"] "+(v.discountRate*100).toFixed(0)+"%").join("\n")};
          return{success:true,message:"Found "+data2.length+" records:\n"+JSON.stringify(data2.slice(0,10),null,2).slice(0,2000)};
        }catch(e){return{error:"Query error: "+e.message}}
      }
      if(toolName==="parse_uploaded_file"){
        try{
          if(!input.file_url)return{error:"file_url required"};
          const ft=(input.file_type||"").toLowerCase();
          if(ft==="csv"||ft==="json"){
            const resp=await fetchFile(input.file_url);if(!resp.ok)return{error:"Could not fetch file"};
            const text=await resp.text();
            if(ft==="json"){try{return{success:true,message:"Parsed JSON:\n"+JSON.stringify(JSON.parse(text),null,2).slice(0,3000)}}catch(e2){return{error:"Invalid JSON"}}}
            const rows=text.split("\n").filter(r=>r.trim());
            return{success:true,message:"CSV: "+rows.length+" rows. Header: "+rows[0]+"\nFirst 20:\n"+rows.slice(0,21).join("\n").slice(0,3000)};
          }
          const resp=await fetchFile(input.file_url);if(!resp.ok)return{error:"Could not fetch file"};
          const blob=await resp.blob();const reader=new FileReader();
          const base64=await new Promise((res,rej)=>{reader.onload=()=>res(reader.result.split(",")[1]);reader.onerror=rej;reader.readAsDataURL(blob)});
          const sr=await authFetch("/api/ai-scan",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({image_data:base64,media_type:blob.type||"application/pdf",scan_type:input.scan_type||"general",extra_context:input.extra_context||""})});
          const sd=await sr.json();if(sd.error)return{error:"Scan error: "+(sd.error.message||JSON.stringify(sd.error))};
          return{success:true,message:"Parsed:\n"+(sd.content||[]).filter(b=>b.type==="text").map(b=>b.text).join("\n").slice(0,4000)};
        }catch(e3){return{error:"Parse error: "+e3.message}}
      }
      if(toolName==="create_job_from_file"){
        try{
          const maxNum=jobs.reduce((mx,j)=>{const m=j.id.match(/JOB-\d+-(\d+)/);return m?Math.max(mx,parseInt(m[1])):mx},0);
          let jid='JOB-2026-'+String(maxNum+1).padStart(3,'0');
          const custMatch=input.customer_name?customers.find(c=>c.name.toLowerCase().includes(input.customer_name.toLowerCase())):null;
          const repMatch=input.sales_rep_name?reps.find(r=>r.name.toLowerCase().includes(input.sales_rep_name.toLowerCase())):null;
          let custId=custMatch?.id||'';
          if(input.customer_name&&!custMatch){custId='C-'+Date.now();addCustomer({id:custId,name:input.customer_name,contact:'',email:'',phone:'',type:'K-12 District',address:''})}
          jid=addJob({id:jid,name:input.job_name,customer:custId,salesRep:repMatch?.id||reps[0]?.id||'',phase:'Quoting',createdDate:new Date().toISOString().split('T')[0],startDate:'',dueDate:'',endDate:'',notes:input.notes||'Created from uploaded file via Brain',paymentStatus:'unpaid',terms:input.terms||'Net 30',poNumber:input.po_number||'',shipTo:'',shipVia:'',billTo:'',orderNotes:'',docStatuses:{},activities:[],auditTrail:[]})||jid;
          jid=await _uConfirmJob(jid);
          const existNames=new Set(vendors.map(v=>v.name.toLowerCase().trim()));
          const vMap={};vendors.forEach(v=>{vMap[v.name.toLowerCase().trim()]=v.id});
          let ct=0;
          for(const item of (input.items||[])){
            const mfr=item.manufacturer||item.vendor_name||'';
            const vk=mfr.toLowerCase().trim();
            if(vk&&!existNames.has(vk)){const vid='V-'+Date.now()+'-'+Math.random().toString(36).slice(2,6);addVendor({id:vid,name:mfr,contact:'',email:'',phone:'',category:'Furniture',address:'',discountRate:0});vMap[vk]=vid;existNames.add(vk)}
            addLineItem({jobId:jid,description:item.description||'',vendor:vMap[vk]||'',tag:item.tag||'',group:'',manufacturer:mfr,modelNumber:item.model_number||'',color:item.color||'',listPrice:parseFloat(item.list_price)||0,unitCost:parseFloat(item.unit_cost)||0,unitPrice:parseFloat(item.unit_price)||parseFloat(item.list_price)||0,shippingPerUnit:parseFloat(item.shipping)||0,installPerUnit:parseFloat(item.install)||0,priceExtended:0,qtyOrdered:parseInt(item.quantity)||1,qtyReceived:0,qtyInvoiced:0,poDate:'',deliveryDate:'',invoiceDate:''});
            ct++;
          }
          window._brainNavJob=jid;
          return{success:true,message:'Created job "'+input.job_name+'" ('+jid+') with '+ct+' line items.'+(input.customer_name&&!custMatch?' New customer "'+input.customer_name+'" also created.':'')+' Click "View Job" below to see it.'};        }catch(e){return{error:'Failed to create job: '+e.message}}
      }
      if(toolName==="compare_quote_to_job"){
        try{
          const job=jobs.find(j=>j.id===input.job_id)||jobs.find(j=>j.name.toLowerCase().includes((input.job_id||'').toLowerCase()));
          if(!job)return{error:'Job not found: '+input.job_id};
          const jobItems=getJobItems(job.id);
          const results=[];
          for(const qi of (input.items||[])){
            const match=jobItems.find(ji=>{
              if(qi.model_number&&ji.modelNumber&&ji.modelNumber.toLowerCase()===qi.model_number.toLowerCase())return true;
              if(qi.description&&ji.description.toLowerCase().includes(qi.description.toLowerCase().slice(0,20)))return true;
              return false;
            });
            if(match){
              const costDiff=qi.unit_cost&&match.unitCost?(qi.unit_cost-match.unitCost).toFixed(2):null;
              const priceDiff=qi.unit_price&&match.unitPrice?(qi.unit_price-match.unitPrice).toFixed(2):null;
              results.push((qi.description||qi.model_number)+': MATCH found -- '+(costDiff?'Cost diff: $'+costDiff+' ':'')+(priceDiff?'Price diff: $'+priceDiff:'')+((!costDiff&&!priceDiff)?'prices match':''));
            }else{
              results.push((qi.description||qi.model_number)+': NO MATCH in job');
            }
          }
          return{success:true,message:'Comparison against "'+job.name+'" ('+jobItems.length+' items):\n'+results.join('\n')};
        }catch(e){return{error:'Compare error: '+e.message}}
      }
      if(toolName==="import_customers_from_file"){
        try{
          let ct=0;
          for(const c of (input.customers||[])){
            if(!c.name)continue;
            if(customers.find(ex=>ex.name.toLowerCase()===c.name.toLowerCase()))continue;
            addCustomer({name:c.name,contact:c.contact||'',email:c.email||'',phone:c.phone||'',type:c.type||'K-12 District',address:c.address||''});ct++;
          }
          return{success:true,message:'Imported '+ct+' new customers. '+(input.customers.length-ct)+' skipped (duplicates or missing name).'};
        }catch(e){return{error:'Import error: '+e.message}}
      }
      if(toolName==="import_vendors_from_file"){
        try{
          let ct=0;
          for(const v of (input.vendors||[])){
            if(!v.name)continue;
            if(vendors.find(ex=>ex.name.toLowerCase()===v.name.toLowerCase()))continue;
            addVendor({name:v.name,contact:v.contact||'',email:v.email||'',phone:v.phone||'',category:v.category||'',address:v.address||'',discountRate:parseFloat(v.discount_rate)||0});ct++;
          }
          return{success:true,message:'Imported '+ct+' new vendors. '+(input.vendors.length-ct)+' skipped (duplicates or missing name).'};
        }catch(e){return{error:'Import error: '+e.message}}
      }
      if(toolName==="set_doc_status"){
        const job=findJob(input.job_id);
        if(!job)return{error:"Job not found: "+input.job_id};
        const stableNum2=(prefix,a,b)=>prefix+(a||'').replace(/[^A-Z0-9]/gi,'').slice(-4).toUpperCase()+'-'+(b||'').replace(/[^A-Z0-9]/gi,'').slice(-4).toUpperCase();
        let docNum='';
        if(input.doc_type==='quote')docNum=stableNum2('QT-',job.id,job.customer);
        else if(input.doc_type==='invoice')docNum=stableNum2('INV-',job.id,job.customer);
        else if(input.doc_type==='commission'){const rep2=reps.find(r=>r.id===job.salesRep);docNum=stableNum2('COMM-',rep2?.id||'',  'stmt')}
        else if(input.doc_type==='po'&&input.vendor_name){const v=findVendor(input.vendor_name);docNum=stableNum2('PO-',job.id,v?.id||'')}
        else return{error:"For POs, provide vendor_name to identify which PO"};
        const ds={...(job.docStatuses||{}),[docNum]:input.status};
        updateJob(job.id,{docStatuses:ds});
        return{success:true,message:"Set "+input.doc_type+" "+docNum+" to "+input.status+" on "+job.name};
      }
      if(toolName==="calculate_financials"){
        const isAll=!input.job_id||input.job_id==='all';
        const targetJobs=isAll?jobs:[findJob(input.job_id)].filter(Boolean);
        if(targetJobs.length===0)return{error:"Job not found: "+input.job_id};
        let totalRev2=0,totalCost2=0,totalShip=0,totalInstall=0,totalComm=0;
        const vendorSpend={};
        targetJobs.forEach(j=>{
          const f=getJobFinancials(j.id);const items=getJobItems(j.id);
          totalRev2+=f.totalRevenue;totalCost2+=f.totalCost;
          totalShip+=items.reduce((s,i)=>(s+(i.shippingPerUnit||0)*i.qtyOrdered),0);
          totalInstall+=items.reduce((s,i)=>(s+(i.installPerUnit||0)*i.qtyOrdered),0);
          const rep2=reps.find(r=>r.id===j.salesRep);totalComm+=_commissionFor(j.id,rep2?.commissionRate||0);
          if(input.include_vendor_breakdown)items.forEach(i=>{const v=vendors.find(v2=>v2.id===i.vendor);const vn=v?.name||'Unknown';vendorSpend[vn]=(vendorSpend[vn]||0)+i.unitCost*i.qtyOrdered});
        });
        const margin=totalRev2>0?((totalRev2-totalCost2)/totalRev2*100):0;
        let msg="**Financial Summary"+(isAll?" (All Jobs)":" -- "+targetJobs[0].name)+"**\n\n";
        msg+="| Metric | Amount |\n| --- | --- |\n";
        msg+="| Revenue | $"+totalRev2.toFixed(2)+" |\n";
        msg+="| Cost | $"+totalCost2.toFixed(2)+" |\n";
        msg+="| Gross Profit | $"+(totalRev2-totalCost2).toFixed(2)+" |\n";
        msg+="| Margin | "+margin.toFixed(1)+"% |\n";
        msg+="| Shipping | $"+totalShip.toFixed(2)+" |\n";
        msg+="| Install | $"+totalInstall.toFixed(2)+" |\n";
        msg+="| Commission Exposure | $"+totalComm.toFixed(2)+" |\n";
        msg+="| Net After Commission | $"+(totalRev2-totalCost2-totalComm).toFixed(2)+" |\n";
        if(input.include_vendor_breakdown&&Object.keys(vendorSpend).length>0){
          msg+="\n**Vendor Cost Breakdown:**\n\n| Vendor | Spend | % of Cost |\n| --- | --- | --- |\n";
          Object.entries(vendorSpend).sort((a,b)=>b[1]-a[1]).forEach(([vn,s])=>{msg+="| "+vn+" | $"+s.toFixed(2)+" | "+(totalCost2>0?(s/totalCost2*100).toFixed(1):0)+"% |\n"});
        }
        return{success:true,message:msg};
      }
      if(toolName==="schedule_followup"){
        let dueDate=input.due_date;
        // Parse relative dates
        if(dueDate&&!/^\d{4}-\d{2}-\d{2}$/.test(dueDate)){
          const d=new Date();const lower=dueDate.toLowerCase();
          if(lower.includes('tomorrow'))d.setDate(d.getDate()+1);
          else if(lower.includes('next week')||lower.includes('1 week'))d.setDate(d.getDate()+7);
          else if(lower.includes('2 week'))d.setDate(d.getDate()+14);
          else if(lower.includes('next month')||lower.includes('1 month'))d.setMonth(d.getMonth()+1);
          else if(lower.includes('monday'))d.setDate(d.getDate()+((1-d.getDay()+7)%7||7));
          else if(lower.includes('tuesday'))d.setDate(d.getDate()+((2-d.getDay()+7)%7||7));
          else if(lower.includes('wednesday'))d.setDate(d.getDate()+((3-d.getDay()+7)%7||7));
          else if(lower.includes('thursday'))d.setDate(d.getDate()+((4-d.getDay()+7)%7||7));
          else if(lower.includes('friday'))d.setDate(d.getDate()+((5-d.getDay()+7)%7||7));
          else{const numMatch=lower.match(/(\d+)\s*day/);if(numMatch)d.setDate(d.getDate()+parseInt(numMatch[1]))}
          dueDate=d.toISOString().split('T')[0];
        }
        const job=input.job_id?findJob(input.job_id):null;
        const taskText='FOLLOW-UP: '+input.text+(job?' ['+job.name+']':'');
        addSop({id:'TASK-'+Date.now(),title:taskText,cat:'Task',icon:'check',content:JSON.stringify({text:taskText,status:'todo',priority:'normal',due:dueDate,assignees:[input.assignee||''],jobId:job?.id||'',createdAt:new Date().toISOString()}),custom:true});
        return{success:true,message:'Follow-up scheduled for '+dueDate+': "'+input.text+'"'+(job?' on '+job.name:'')};
      }
      if(toolName==="export_data"){
        const fmt3=n=>'$'+Number(n||0).toFixed(2);
        const clean2=(s)=>(s||'--').replace(/\n/g,' ').replace(/\r/g,'').replace(/\|/g,'/').replace(/\s+/g,' ').trim()||'--';
        const isCsv=input.format==='csv';
        const sep=isCsv?',':' | ';
        if(input.type==='job_items'){
          const job=findJob(input.job_id);if(!job)return{error:"Job not found"};
          const items=getJobItems(job.id);
          let msg=isCsv?"Tag,Manufacturer,Model,Description,Color,Qty,Cost,Price,Line Total,Status\n":
            "| Tag | Manufacturer | Model | Description | Qty | Cost | Price | Line Total | Status |\n| --- | --- | --- | --- | --- | --- | --- | --- | --- |\n";
          items.forEach(it=>{const v=vendors.find(v2=>v2.id===it.vendor);const total=(it.unitPrice||0)*it.qtyOrdered;const status=it.qtyReceived>=it.qtyOrdered?'complete':it.qtyReceived>0?'partial':'ordered';
            msg+=isCsv?[it.tag,v?.name||it.manufacturer,it.modelNumber,'"'+(it.description||'').replace(/"/g,'""').replace(/\n/g,' ')+'"',it.color,it.qtyOrdered,it.unitCost,it.unitPrice,total.toFixed(2),status].join(',')+"\n":
              "| "+clean2(it.tag)+" | "+clean2(v?.name||it.manufacturer)+" | "+clean2(it.modelNumber)+" | "+clean2(it.description)+" | "+it.qtyOrdered+" | "+fmt3(it.unitCost)+" | "+fmt3(it.unitPrice)+" | "+fmt3(total)+" | "+status+" |\n";
          });
          return{success:true,message:"**"+job.name+" -- "+items.length+" line items:**\n\n"+msg};
        }
        if(input.type==='jobs_list'){
          let msg=isCsv?"ID,Name,Customer,Rep,Phase,Revenue,Cost,Margin,Payment\n":
            "| ID | Name | Customer | Rep | Phase | Revenue | Margin | Payment |\n| --- | --- | --- | --- | --- | --- | --- | --- |\n";
          jobs.forEach(j=>{const f=getJobFinancials(j.id);const c=customers.find(c2=>c2.id===j.customer);const r=reps.find(r2=>r2.id===j.salesRep);
            msg+=isCsv?[j.id,'"'+j.name+'"',c?.name||'',r?.name||'',j.phase,f.totalRevenue.toFixed(2),f.totalCost.toFixed(2),f.margin.toFixed(1)+'%',j.paymentStatus].join(',')+"\n":
              "| "+j.id+" | "+j.name+" | "+(c?.name||"--")+" | "+(r?.name||"--")+" | "+j.phase+" | "+fmt3(f.totalRevenue)+" | "+f.margin.toFixed(1)+"% | "+j.paymentStatus+" |\n";
          });
          return{success:true,message:"**All Jobs ("+jobs.length+"):**\n\n"+msg};
        }
        if(input.type==='vendors'){
          let msg="| Name | Category | Contact | Email | Phone | Discount |\n| --- | --- | --- | --- | --- | --- |\n";
          vendors.filter(v=>v.name&&!v.id.includes('SEED')).forEach(v=>{msg+="| "+v.name+" | "+(v.category||"--")+" | "+(v.contact||"--")+" | "+(v.email||"--")+" | "+(v.phone||"--")+" | "+((v.discountRate||0)*100).toFixed(0)+"% |\n"});
          return{success:true,message:"**Vendors ("+vendors.length+"):**\n\n"+msg};
        }
        if(input.type==='customers'){
          let msg="| Name | Type | Contact | Email | Phone |\n| --- | --- | --- | --- | --- |\n";
          customers.forEach(c=>{msg+="| "+c.name+" | "+(c.type||"--")+" | "+(c.contact||"--")+" | "+(c.email||"--")+" | "+(c.phone||"--")+" |\n"});
          return{success:true,message:"**Customers ("+customers.length+"):**\n\n"+msg};
        }
        return{error:"Unknown export type: "+input.type};
      }
      if(toolName==="create_transaction"){
        const _ae=_bkAdminErr();if(_ae)return _ae;
        const txnDate=input.date||_bkIso(new Date());
        if(!_bkIsDate(txnDate))return{error:'The date must be a real date, YYYY-MM-DD.'};
        const _lockErr=_brainLockCheck(txnDate);
        if(_lockErr)return{error:_lockErr};
        const txnType=['expense','revenue','asset','liability','equity'].includes(input.type)?input.type:'expense';
        const txnCat=input.category||(txnType==='revenue'?'Revenue - Product Sales':'Uncategorized');
        const _ta=_bkResolveAcct(input.account,_bkTxns());if(_ta.error)return{error:_ta.error};
        const txnAcct=_ta.id;
        const txnAmt=String(['asset','liability','equity'].includes(txnType)?_bkMoney(Number(input.amount)||0):Math.abs(Number(input.amount)||0));
        // Dedup against current ManualTxn store. Same shared _bankTxnHash that
        // the manual UI add and Plaid sync use. Brain can't bypass dedup -- if
        // it's told twice or asked to create a row that already exists from
        // Plaid sync, the duplicate is rejected with a clear message so Claude
        // can explain to the user.
        const _txnsNow=(customSops||[]).filter(s=>s.cat==='ManualTxn').map(s=>{try{return JSON.parse(s.content)}catch{return null}}).filter(Boolean);
        const _candHash=_bankTxnHash({date:txnDate,amount:txnAmt,description:input.description||''});
        if(Math.abs(Number(input.amount)||0)>0&&_txnsNow.some(t=>_bankTxnHash(t)===_candHash)){
          return{error:'Duplicate transaction -- a record with the same date, amount, and description already exists. Use categorize_transaction to update the existing record instead, or change the date / amount / description if this is genuinely a separate transaction.'};
        }
        const id='TXN-'+Date.now()+'-'+Math.random().toString(36).slice(2,6);
        addSop({id,title:input.description||'Transaction',cat:'ManualTxn',icon:'dollar',content:JSON.stringify({date:txnDate,description:input.description||'',category:txnCat,amount:txnAmt,type:txnType,account:txnAcct}),custom:true});
        return{success:true,message:'Created '+txnType+': $'+Number(txnAmt).toFixed(2)+' -- "'+input.description+'" ['+txnCat+'] on '+txnDate+' ('+_bkAcctName(txnAcct)+')'};
      }
      if(toolName==="categorize_transaction"){
        const txns=(customSops||[]).filter(s=>s.cat==='ManualTxn').map(s=>{try{return{id:s.id,...JSON.parse(s.content)}}catch{return null}}).filter(Boolean);
        const desc=(input.transaction_description||'').toLowerCase();
        const dateFilter=input.date||'';
        let matches=txns.filter(t=>(t.description||'').toLowerCase().includes(desc));
        if(dateFilter)matches=matches.filter(t=>t.date===dateFilter);
        if(matches.length===0)return{error:'No transaction found matching "'+input.transaction_description+'"'+(dateFilter?' on '+dateFilter:'')};
        const t=matches[0];
        if(t.billId&&input.category!==ACCOUNTS_PAYABLE_CATEGORY)return{error:'That transaction is paid against a vendor bill; remove the payment on the Bills tab first.'};
        const _clk=_brainLockCheck(t.date);if(_clk)return{error:_clk};
        const newType=bankCategoryType(input.category,t.type||'expense');
        addSop({id:t.id,title:t.description||'Transaction',cat:'ManualTxn',icon:'dollar',content:JSON.stringify({...t,category:input.category,type:newType}),custom:true});
        return{success:true,message:'Categorized "'+t.description+'" ($'+Number(t.amount||0).toFixed(2)+') as '+input.category+(matches.length>1?' (matched first of '+matches.length+' results)':'')};
      }
      if(toolName==="get_banking_summary"){
        const txns=(customSops||[]).filter(s=>s.cat==='ManualTxn').map(s=>{try{return{id:s.id,...JSON.parse(s.content)}}catch{return null}}).filter(Boolean);
        const now2=new Date();const y=now2.getFullYear();const m=now2.getMonth();
        let fromDate='2020-01-01';
        const period=input.period||'ytd';
        if(period==='month')fromDate=new Date(y,m,1).toISOString().split('T')[0];
        else if(period==='quarter'){const qm=Math.floor(m/3)*3;fromDate=new Date(y,qm,1).toISOString().split('T')[0]}
        else if(period==='ytd')fromDate=new Date(y,0,1).toISOString().split('T')[0];
        else if(period==='year')fromDate=new Date(y-1,m,now2.getDate()).toISOString().split('T')[0];
        const filtered=txns.filter(t=>{if(!t.date)return true;return t.date>=fromDate});
        const catFilter=(input.category_filter||'').toLowerCase();
        const final=catFilter?filtered.filter(t=>(t.category||'').toLowerCase().includes(catFilter)):filtered;
        const totalIn=final.filter(t=>t.type==='revenue').reduce((s,t)=>s+(parseFloat(t.amount)||0),0);
        const totalOut=final.filter(t=>t.type==='expense').reduce((s,t)=>s+(parseFloat(t.amount)||0),0);
        // Group by category
        const byCat={};final.forEach(t=>{const c=t.category||'Uncategorized';byCat[c]=(byCat[c]||0)+(t.type==='revenue'?1:-1)*(parseFloat(t.amount)||0)});
        let msg='## Banking Summary ('+period.toUpperCase()+')\n\n';
        msg+='| Metric | Amount |\n| --- | --- |\n';
        msg+='| Total In (deposits) | $'+totalIn.toFixed(2)+' |\n';
        msg+='| Total Out (payments) | $'+totalOut.toFixed(2)+' |\n';
        msg+='| Net | $'+(totalIn-totalOut).toFixed(2)+' |\n';
        msg+='| Transactions | '+final.length+' |\n';
        if(Object.keys(byCat).length>0){
          msg+='\n## By Category\n\n| Category | Amount | Type |\n| --- | --- | --- |\n';
          Object.entries(byCat).sort((a,b)=>Math.abs(b[1])-Math.abs(a[1])).forEach(([c,v])=>{
            const catTxns=final.filter(t=>(t.category||'Uncategorized')===c);
            const catTotal=catTxns.reduce((s,t)=>s+(parseFloat(t.amount)||0),0);
            msg+='| '+c+' | $'+catTotal.toFixed(2)+' | '+(catTxns[0]?.type||'expense')+' |\n';
          });
        }
        if(final.length>0){
          msg+='\n## Recent Transactions\n\n| Date | Description | Category | Account | Amount |\n| --- | --- | --- | --- | --- |\n';
          final.sort((a,b)=>(b.date||'').localeCompare(a.date||'')).slice(0,15).forEach(t=>{
            msg+='| '+(t.date||'--')+' | '+(t.description||'--')+' | '+(t.category||'--')+' | '+(t.account||'Operating')+' | '+(t.type==='revenue'?'+':'-')+'$'+(parseFloat(t.amount)||0).toFixed(2)+' |\n';
          });
        }
        return{success:true,message:msg};
      }
      if(toolName==="get_payables_summary"){
        const f2=getJobFinancials;const gi=getJobItems;
        let allBills2=[];
        jobs.forEach(j=>{
          const items2=gi(j.id);const pos2=[];
          const byVendor={};items2.forEach(it=>{const vid=it.vendor||'unknown';if(!byVendor[vid])byVendor[vid]=[];byVendor[vid].push(it)});
          Object.entries(byVendor).forEach(([vid,vitems])=>{
            const v=vendors.find(v2=>v2.id===vid);
            const cost=vitems.reduce((s,it)=>s+(it.unitCost||0)*it.qtyOrdered,0);
            if(cost>0){
              const poDoc='PO-'+(j.id||'').replace(/[^A-Z0-9]/gi,'').slice(-4).toUpperCase()+'-'+(vid||'').replace(/[^A-Z0-9]/gi,'').slice(-4).toUpperCase();
              const ds=typeof docStatuses[poDoc]==='object'&&docStatuses[poDoc]?docStatuses[poDoc]:{};
              const paid=ds.status==='paid'||ds.paid;
              const voided=ds.status==='void';
              if(!paid&&!voided){
                const created=new Date(j.createdDate||Date.now());
                const due=new Date(created);due.setDate(due.getDate()+30);
                const daysUntil=Math.floor((due-new Date())/(1000*60*60*24));
                const _bd=typeof docStatuses['BILL-'+poDoc.replace('PO-','')]==='object'&&docStatuses['BILL-'+poDoc.replace('PO-','')]?docStatuses['BILL-'+poDoc.replace('PO-','')]:{};
                const _entered=!!(_bd.status||_bd.vendorInvNum||(Array.isArray(_bd.payments)&&_bd.payments.length>0)||_bd.paid||_bd.checkNum||_bd.payDate);
                allBills2.push({vendor:v?.name||'Unknown',job:j.name,amount:cost,dueDate:due.toISOString().split('T')[0],daysUntil,overdue:daysUntil<0&&_entered,poDoc});
              }
            }
          });
        });
        allBills2.sort((a,b)=>a.daysUntil-b.daysUntil);
        const totalOwed=allBills2.reduce((s,b)=>s+b.amount,0);
        const overdueBills=allBills2.filter(b=>b.overdue);
        const overdueAmt=overdueBills.reduce((s,b)=>s+b.amount,0);
        const dueSoon=allBills2.filter(b=>!b.overdue&&b.daysUntil<=14);
        let msg='## Accounts Payable Summary\n\n';
        msg+='| Metric | Amount |\n| --- | --- |\n';
        msg+='| Total Outstanding | $'+totalOwed.toFixed(2)+' |\n';
        msg+='| Overdue | $'+overdueAmt.toFixed(2)+' ('+overdueBills.length+' bills) |\n';
        msg+='| Due in 14 Days | $'+dueSoon.reduce((s,b)=>s+b.amount,0).toFixed(2)+' ('+dueSoon.length+' bills) |\n';
        msg+='| Total Open Bills | '+allBills2.length+' |\n';
        if(allBills2.length>0){
          msg+='\n## Open Bills\n\n| Vendor | Job | Amount | Due Date | Status |\n| --- | --- | --- | --- | --- |\n';
          allBills2.slice(0,20).forEach(b=>{
            msg+='| '+b.vendor+' | '+b.job+' | $'+b.amount.toFixed(2)+' | '+b.dueDate+' | '+(b.overdue?'OVERDUE ('+Math.abs(b.daysUntil)+'d)':b.daysUntil<=14?'Due soon ('+b.daysUntil+'d)':'OK ('+b.daysUntil+'d)')+' |\n';
          });
        }
        return{success:true,message:msg};
      }
      if(toolName==="draft_email"||toolName==="send_email"){
        // Resolve recipient email
        let recipient=input.recipient_email||'';
        let recipientLabel='';
        if(!recipient&&input.customer_name){const c=findCustomer(input.customer_name);if(c){recipient=c.email||'';recipientLabel=c.name||''}else{return{error:'Customer "'+input.customer_name+'" not found in directory.'}}}
        if(!recipient&&input.vendor_name){const v=findVendor(input.vendor_name);if(v){recipient=v.email||'';recipientLabel=v.name||''}else{return{error:'Vendor "'+input.vendor_name+'" not found in directory.'}}}
        if(!recipient&&input.rep_name){const r=reps.find(x=>x.name.toLowerCase().includes(input.rep_name.toLowerCase()));if(r){recipient=r.email||'';recipientLabel=r.name||''}else{return{error:'Sales rep "'+input.rep_name+'" not found.'}}}
        if(!recipient){
          if(input.customer_name||input.vendor_name||input.rep_name)return{error:'No email address on file for '+(recipientLabel||input.customer_name||input.vendor_name||input.rep_name)+'. Please ask the user for the email address, or have them add it in the Directory.'};
          return{error:'No recipient. Provide recipient_email, customer_name, vendor_name, or rep_name.'};
        }
        // Derive the sender's email from their rep record (the users table has
        // no email column -- the real address lives on reps via rep_id).
        let _senderEmail='';
        try{if(currentUser&&currentUser.rep_id&&Array.isArray(reps)){const _r=reps.find(x=>x.id===currentUser.rep_id);if(_r&&_r.email)_senderEmail=_r.email}}catch{}
        const draft={to:recipient,toLabel:recipientLabel,subject:input.subject||'',body:input.body||'',from:_senderEmail,autoSend:toolName==="send_email"};
        setPendingBrainEmail(draft);
        if(toolName==="send_email"){
          return{success:true,message:'Email staged for '+recipient+(recipientLabel?' ('+recipientLabel+')':'')+'. The user is being shown a one-click send confirmation. Subject: "'+(input.subject||'')+'"'};
        }
        return{success:true,message:'Email draft prepared for '+recipient+(recipientLabel?' ('+recipientLabel+')':'')+'. The user can review, edit, and click Send. Subject: "'+(input.subject||'')+'"'};
      }
      // ===== PROSPECT TOOLS =====
      // All five tools below give the Brain read/write/delete access to the
      // Prospects board. Prospect records live in customSops with cat=='Prospect'
      // and content as a JSON-encoded blob mirroring the ProspectsPage editForm
      // shape (name, company, email, phone, state, city, status, assignedRep,
      // notes, etc.). Writes go through addSop (upsert by id) and deleteSop --
      // the exact same primitives the on-screen Prospects page uses, so anything
      // the Brain does is indistinguishable from a manual click on that page.

      // Shared helpers (scoped to this branch so they cannot leak out).
      const _getProspects=()=>(customSops||[]).filter(s=>s.cat==='Prospect').map(s=>{try{return{_sopId:s.id,data:JSON.parse(s.content||'{}')}}catch(_e){return null}}).filter(Boolean);
      const _matchFilter=(p,filter)=>{
        if(!filter)return true;
        if(filter.state!==undefined){
          const sf=String(filter.state||'').toLowerCase();
          const ps=String(p.data.state||'').toLowerCase();
          if(sf===''){if(ps!=='')return false;}
          else if(!ps.includes(sf))return false;
        }
        if(filter.exclude_states&&Array.isArray(filter.exclude_states)){
          const excludes=filter.exclude_states.map(s=>String(s||'').toLowerCase());
          const ps=String(p.data.state||'').toLowerCase();
          if(excludes.some(ex=>ex&&ps===ex))return false;
        }
        if(filter.status&&p.data.status!==filter.status)return false;
        if(filter.company_contains&&!String(p.data.company||'').toLowerCase().includes(String(filter.company_contains).toLowerCase()))return false;
        if(filter.name_contains&&!String(p.data.name||'').toLowerCase().includes(String(filter.name_contains).toLowerCase()))return false;
        if(filter.unassigned_only&&p.data.assignedRep)return false;
        if(filter.assigned_rep_name){
          const r=reps.find(x=>(x.name||'').toLowerCase().includes(String(filter.assigned_rep_name).toLowerCase()));
          if(!r||p.data.assignedRep!==r.id)return false;
        }
        return true;
      };
      const _matchIdentifier=(p,input)=>{
        if(input.prospect_id&&p._sopId===input.prospect_id)return true;
        if(input.email&&String(p.data.email||'').toLowerCase()===String(input.email).toLowerCase())return true;
        if(input.name||input.company){
          const nm=input.name?String(p.data.name||'').toLowerCase().includes(String(input.name).toLowerCase()):true;
          const cm=input.company?String(p.data.company||'').toLowerCase().includes(String(input.company).toLowerCase()):true;
          return nm&&cm;
        }
        return false;
      };
      const _resolveRepRef=(repRef)=>{
        // Allows assignedRep to be specified by ID or by name; returns the ID or '' if not found.
        if(!repRef)return '';
        const direct=reps.find(r=>r.id===repRef);if(direct)return direct.id;
        const byName=reps.find(r=>(r.name||'').toLowerCase().includes(String(repRef).toLowerCase()));
        return byName?byName.id:'';
      };

      if(toolName==='list_prospects'){
        const all=_getProspects();
        const matched=all.filter(p=>_matchFilter(p,input||{}));
        const limit=Math.min(100,Math.max(1,Number(input?.limit)||25));
        const sample=matched.slice(0,limit);
        const totalLine='**'+matched.length+' prospect'+(matched.length===1?'':'s')+' matched** (out of '+all.length+' total).\n\n';
        if(matched.length===0)return{success:true,message:totalLine+'No matches for the filter you provided.'};
        let table='| Name | Company | State | Status | Rep | Email |\n| --- | --- | --- | --- | --- | --- |\n';
        sample.forEach(p=>{
          const rep=reps.find(r=>r.id===p.data.assignedRep);
          table+='| '+(p.data.name||'')+' | '+(p.data.company||'')+' | '+(p.data.state||'')+' | '+(p.data.status||'')+' | '+(rep?rep.name:'(unassigned)')+' | '+(p.data.email||'')+' |\n';
        });
        const more=matched.length>limit?'\n_Showing first '+limit+' of '+matched.length+'. Use a tighter filter or higher limit for more._':'';
        return{success:true,message:totalLine+table+more};
      }

      if(toolName==='update_prospect'){
        const all=_getProspects();
        const candidates=all.filter(p=>_matchIdentifier(p,input||{}));
        if(candidates.length===0)return{error:'No prospect found matching the identifier you provided. Try list_prospects first to find the exact record.'};
        if(candidates.length>1){
          const preview=candidates.slice(0,8).map(p=>'- '+(p.data.name||'(no name)')+' | '+(p.data.company||'')+' | '+(p.data.state||'')+' | '+(p.data.email||'')).join('\n');
          return{error:candidates.length+' prospects match that identifier. Be more specific (e.g. add company or use email). Top matches:\n'+preview};
        }
        const target=candidates[0];
        const updates=input.updates||{};
        const next={...target.data};
        Object.keys(updates).forEach(k=>{
          if(updates[k]===undefined||updates[k]===null)return;
          if(k==='assignedRep'){next.assignedRep=_resolveRepRef(updates[k])}
          else next[k]=updates[k];
        });
        addSop({id:target._sopId,title:next.name||'Prospect',cat:'Prospect',icon:'target',content:JSON.stringify(next),custom:true});
        const changedFields=Object.keys(updates).filter(k=>updates[k]!==undefined);
        return{success:true,message:'Updated **'+(next.name||target._sopId)+'** ('+(next.company||'')+'). Fields changed: '+changedFields.join(', ')+'.'};
      }

      if(toolName==='delete_prospect'){
        const all=_getProspects();
        const candidates=all.filter(p=>_matchIdentifier(p,input||{}));
        if(candidates.length===0)return{error:'No prospect found matching the identifier you provided.'};
        if(candidates.length>1){
          const preview=candidates.slice(0,8).map(p=>'- '+(p.data.name||'(no name)')+' | '+(p.data.company||'')+' | '+(p.data.state||'')+' | '+(p.data.email||'')).join('\n');
          return{error:candidates.length+' prospects match. Be more specific, or use bulk_delete_prospects if you want all of them. Top matches:\n'+preview};
        }
        const target=candidates[0];
        deleteSop(target._sopId);
        return{success:true,message:'Deleted prospect: **'+(target.data.name||target._sopId)+'** ('+(target.data.company||'')+').'};
      }

      if(toolName==='bulk_update_prospects'){
        const all=_getProspects();
        const filter=input?.filter||{};
        const updates=input?.updates||{};
        if(Object.keys(filter).length===0)return{error:'bulk_update_prospects requires at least one filter criterion (refusing to update every prospect). Use update_prospect for single records.'};
        if(Object.keys(updates).length===0)return{error:'bulk_update_prospects requires at least one field in updates.'};
        const matched=all.filter(p=>_matchFilter(p,filter));
        if(matched.length===0)return{success:true,message:'No prospects match the filter. Nothing to update.'};
        if(!input.confirm){
          const sample=matched.slice(0,5).map(p=>'- '+(p.data.name||'')+' | '+(p.data.company||'')+' | '+(p.data.state||'')).join('\n');
          return{success:true,message:'**Dry run -- '+matched.length+' prospect'+(matched.length===1?'':'s')+' would be updated** with fields: '+Object.keys(updates).join(', ')+'.\n\nSample of affected records:\n'+sample+'\n\nRe-run with confirm:true to apply.'};
        }
        let applied=0;
        matched.forEach(target=>{
          const next={...target.data};
          Object.keys(updates).forEach(k=>{
            if(updates[k]===undefined||updates[k]===null)return;
            if(k==='assignedRep'){next.assignedRep=_resolveRepRef(updates[k])}
            else next[k]=updates[k];
          });
          addSop({id:target._sopId,title:next.name||'Prospect',cat:'Prospect',icon:'target',content:JSON.stringify(next),custom:true});
          applied++;
        });
        return{success:true,message:'Updated **'+applied+' prospect'+(applied===1?'':'s')+'**. Fields changed: '+Object.keys(updates).join(', ')+'.'};
      }

      if(toolName==='bulk_delete_prospects'){
        const all=_getProspects();
        const filter=input?.filter||{};
        const hasFilter=Object.keys(filter).some(k=>filter[k]!==undefined&&filter[k]!==null&&filter[k]!==''&&!(Array.isArray(filter[k])&&filter[k].length===0));
        if(!hasFilter)return{error:'bulk_delete_prospects requires at least one filter criterion (refusing to delete every prospect). To delete a single record use delete_prospect.'};
        const matched=all.filter(p=>_matchFilter(p,filter));
        if(matched.length===0)return{success:true,message:'No prospects match the filter. Nothing to delete.'};
        // Group by state for the preview so the user can sanity-check the cut.
        const byState={};
        matched.forEach(p=>{const s=p.data.state||'(no state)';byState[s]=(byState[s]||0)+1});
        const stateBreakdown=Object.entries(byState).sort((a,b)=>b[1]-a[1]).map(([s,n])=>'- '+s+': '+n).join('\n');
        if(!input.confirm){
          const sample=matched.slice(0,5).map(p=>'- '+(p.data.name||'')+' | '+(p.data.company||'')+' | '+(p.data.state||'')).join('\n');
          return{success:true,message:'**Dry run -- '+matched.length+' prospect'+(matched.length===1?'':'s')+' would be PERMANENTLY DELETED.**\n\nBy state:\n'+stateBreakdown+'\n\nSample of affected records:\n'+sample+'\n\nRe-run with confirm:true to actually delete. This cannot be undone.'};
        }
        let removed=0;
        matched.forEach(target=>{deleteSop(target._sopId);removed++});
        return{success:true,message:'**Deleted '+removed+' prospect'+(removed===1?'':'s')+'**\n\nBy state:\n'+stateBreakdown};
      }

      // ==============================================================
      // VENDOR BILLS, CREDITS, AND STANDALONE BILLS (16 tools, May 20 2026)
      // ==============================================================
      // Shared helpers, defined once and reused across the 16 bill/credit tools below.
      // These reconstruct the same merged docStatuses + bills list that DocumentsPage
      // renders, but from primitives that ARE in ctx (customSops, jobs, lineItems,
      // vendors, addSop, deleteSop). DocumentsPage owns the canonical merge, so this
      // intentionally mirrors its logic. If DocumentsPage logic changes, update here.
      //
      // The PO/quote/invoice/COMM doc numbering uses the same `stableNum` formula
      // DocumentsPage uses, inlined here so the Brain doesn't depend on DocumentsPage
      // being mounted. The `genPOs` equivalent is also inlined (_genPOsForJob) since
      // DocumentsPage's genPOs is in its own component scope.
      const _stableNumBrain = (prefix, a, b) => prefix + (a||'').replace(/[^A-Z0-9]/gi,'').slice(-4).toUpperCase() + '-' + (b||'').replace(/[^A-Z0-9]/gi,'').slice(-4).toUpperCase();
      const _genPOsForJob = (job) => {
        const items = getJobItems(job.id);
        const lst = lineItemShipTos || {};
        const groups = {};
        items.forEach(i => {
          const sv = lst[i.id];
          const ship = (sv && String(sv).trim()) ? sv : ((i.shipTo && String(i.shipTo).trim()) ? i.shipTo : '');
          const key = (i.vendor||'') + '||' + (ship||'');
          if (!groups[key]) groups[key] = { vid: i.vendor||'', shipTo: ship||'', items: [] };
          groups[key].items.push({...i, shipTo: ship||''});
        });
        return Object.values(groups).map(g => {
          const sk = (typeof shipKey === 'function') ? shipKey(g.shipTo) : '';
          const docNum = sk ? (_stableNumBrain('PO-', job.id, g.vid) + '-S' + sk) : _stableNumBrain('PO-', job.id, g.vid);
          return {
            vendor: vendors.find(v => v.id === g.vid),
            items: g.items.map(i => ({...i, displayQty: i.qtyOrdered, displayPrice: i.unitCost})),
            total: g.items.reduce((s,i) => s + (i.unitCost||0)*i.qtyOrdered, 0),
            job, docNum, shipTo: g.shipTo
          };
        });
      };
      const _getDocStatusesBrain = () => readDocumentStatuses(jobs, customSops);
      const _setDocStatusBrain = async (docNum, value) => {
        const sop = customSops?.find(row => row.id === DOCUMENT_STATUSES_ID);
        const before = parseDocumentStatuses(sop?.content);
        const changes = documentStatusChanges(before, {[docNum]: value}, [docNum]);
        const next = {...before, [docNum]: value};
        const record = {id: DOCUMENT_STATUSES_ID, title: 'Document Statuses', cat: 'DocStatuses',
          icon: 'file', content: JSON.stringify(next), custom: true};
        const saved = await _rawAddSop(record, changes);
        if (saved?.ok === false) throw new Error('Document save not confirmed. Review the latest details before trying again.');
        const group = _uRec();
        if (group) {
          const current = saved?.row || record;
          const previous = {...parseDocumentStatuses(current.content)};
          if (Object.hasOwn(before, docNum)) previous[docNum] = before[docNum];
          else delete previous[docNum];
          const existing = group.entries.find(entry => entry.k === 'sop' && entry.id === DOCUMENT_STATUSES_ID);
          if (existing) existing.after = _uClone(current);
          else group.entries.push({k:'sop',id:DOCUMENT_STATUSES_ID,before:{...current,content:JSON.stringify(previous)},after:_uClone(current)});
        }
        try {
          const fb = parseDocumentStatuses(localStorage.getItem('mw_doc_statuses_fallback'));
          if (group && !group.entries.some(z=>z.k==='ls'&&z.field===docNum)) group.entries.push({k:'ls',key:'mw_doc_statuses_fallback',field:docNum,had:Object.hasOwn(fb,docNum),before:_uClone(fb[docNum])});
          fb[docNum] = value;
          localStorage.setItem('mw_doc_statuses_fallback', JSON.stringify(fb));
        } catch {}
      };
      const _buildBillsList = () => {
        // Reconstruct the same allBills array DocumentsPage builds. Returns the same
        // shape so all bill tools can share a single lookup model.
        const docStatuses = _getDocStatusesBrain();
        const allBills = [];
        // PO-derived bills
        jobs.forEach(job => {
          const jobPOs = _genPOsForJob(job);
          jobPOs.forEach(po => {
            const vid = po.vendor?.id || 'unknown';
            const v = po.vendor;
            const poDocNum = po.docNum;
            const poStatus = docStatuses[poDocNum];
            const anyReceived = (po.items||[]).some(i => (Number(i.qtyReceived)||0) > 0);
            const isPoActive = poStatus && poStatus !== 'new';
            if (!isPoActive && !anyReceived) return;
            const vItems = po.items;
            // Match the UI: bill on RECEIVED quantity, not ordered. Vendors invoice on
            // shipment, so the bill amount is unitCost * qtyReceived. The full PO
            // commitment is also exposed as orderValue.
            const cost = poBillAmount(vItems, (() => { const d = docStatuses['BILL-'+poDocNum.replace('PO-','')]; return d && typeof d === 'object' ? d : {}; })()).cost;
            const orderValue = vItems.reduce((s,i) => s + (i.unitCost||0)*(Number(i.qtyOrdered)||0), 0);
            // Structurally-empty PO guard: skip only if no value committed at all. A PO
            // with value committed but nothing yet received is a valid $0-currently-owed
            // bill that should still appear in the Brain's tool output.
            if (orderValue <= 0) return;
            const poDate = vItems[0]?.poDate || job.createdDate || '';
            const billDocNum = 'BILL-' + poDocNum.replace('PO-','');
            const billDateOverride = docStatuses[billDocNum+'__date'] || '';
            const billDueOverride = docStatuses[billDocNum+'__due'] || '';
            let baseBillDate = billDateOverride ? new Date(billDateOverride+'T12:00:00') : (poDate ? new Date(poDate) : new Date());
            if (!baseBillDate || isNaN(baseBillDate.getTime())) baseBillDate = new Date();
            let dueDate2 = billDueOverride ? new Date(billDueOverride+'T12:00:00') : new Date(baseBillDate.getTime() + 30*86400000);
            if (!dueDate2 || isNaN(dueDate2.getTime())) dueDate2 = new Date(baseBillDate.getTime() + 30*86400000);
            let dueStr = '';
            try { dueStr = dueDate2.toISOString().split('T')[0]; } catch {}
            const billData = typeof docStatuses[billDocNum] === 'object' ? docStatuses[billDocNum] : {};
            // Payment history (mirrors the UI helpers in DocumentsPage). When a bill has
            // a payments[] array, paid is derived from sum(payments) >= cost. Legacy
            // single-payment bills synthesize one entry so the Brain reports the same
            // numbers the UI shows.
            const _payments = Array.isArray(billData?.payments)
              ? billData.payments
              : ((billData?.paid || billData?.checkNum || billData?.payDate) && billData?.status !== 'unpaid' && billData?.status !== 'void'
                ? [{date: billData.payDate||'', amount: cost, checkNum: billData.checkNum||'', memo: billData.memo||'', method:'legacy', isLegacy:true}]
                : []);
            const _totalPaid = _payments.reduce((s,p) => s + (Number(p.amount)||0), 0);
            const _balance = Math.max(0, cost - _totalPaid);
            const _isFullyPaid = cost > 0.005 && _totalPaid >= cost - 0.005;
            const _isPartiallyPaid = _totalPaid > 0.005 && !_isFullyPaid;
            const paid = (billData.status==='void'||billData.status==='unpaid') ? false : (billData.status==='paid' ? true : _isFullyPaid);
            const daysUntil = isNaN(dueDate2.getTime()) ? 0 : Math.floor((dueDate2 - new Date())/86400000);
            allBills.push({
              job, vendor: v, vendorId: vid, vendorName: v?.name||'Unknown',
              items: vItems, cost, orderValue, poDocNum, billDocNum, poDate, dueDate: dueStr, daysUntil,
              paid, voided: billData.status==='void', entered: !!(billData.status||billData.vendorInvNum||(_payments&&_payments.length>0)),
              vendorInvNum: billData.vendorInvNum||'', checkNum: billData.checkNum||'',
              payDate: billData.payDate||'', memo: billData.memo||'',
              payments: _payments, totalPaid: _totalPaid, balance: _balance, isPartiallyPaid: _isPartiallyPaid,
              status: billData.status||(paid?'paid':(_isPartiallyPaid?'partial':'unpaid')),
              _isDeleted: billData.deleted===true,
              _isStandalone: false,
              _fileUrl: billData.invoiceFileUrl||'', _fileName: billData.invoiceFileName||''
            });
          });
        });
        // Standalone credits/bills
        (customSops||[]).forEach(s => {
          if (!s || (s.cat !== 'VendorCredit' && s.cat !== 'StandaloneBill')) return;
          let d = null;
          try { d = JSON.parse(s.content||'{}'); } catch { return; }
          if (!d) return;
          // No-project standalone bills get a sentinel job. Mirrors UI behavior so
          // Brain tools (list_vendor_bills, mark_bill_paid, pay_bills_batch) operate
          // on the same dataset Maureen sees in the app.
          const hasProj = d.jobId && d.jobId !== '';
          let job2;
          if (hasProj) {
            job2 = jobs.find(j => j.id === d.jobId);
            if (!job2) return;
          } else {
            job2 = {id:'', name:'(No Project)', _noProject:true};
          }
          const amt = Number(d.amount);
          if (!isFinite(amt) || amt <= 0) return;
          const v2 = (vendors||[]).find(vv => vv.id === d.vendorId) || null;
          // (Oct 1 2026) A vendor credit used across payments keeps its full amount (job
          // cost) and tracks appliedAmount; what is open is the amount left.
          const _isCred = s.cat === 'VendorCredit';
          const _credUsed = _isCred ? Math.max(0, Number(d.appliedAmount)||0) : 0;
          const _credLeft = _isCred ? Math.max(0, Math.round((amt - _credUsed) * 100) / 100) : 0;
          const _stdPaid = d.paid===true || (_isCred && _credLeft <= 0.005);
          const _open = _isCred && !_stdPaid ? _credLeft : amt;
          allBills.push({
            job: job2, vendor: v2, vendorId: d.vendorId||'unknown',
            vendorName: d.vendorName || (v2?v2.name:'Unknown'),
            items: [], cost: _open, orderValue: amt,
            poDocNum: d.refNumber||'', billDocNum: s.id,
            poDate: d.creditDate||'', dueDate: d.creditDate||'',
            daysUntil: 0, paid: _stdPaid, voided: d.void===true,
            vendorInvNum: d.refNumber||'', checkNum: d.checkNum||'',
            payDate: d.payDate||'', memo: d.memo||'',
            // Standalone bills don't track multi-payment history -- balance is full
            // amount or zero. Surface the same shape for Brain consumer uniformity.
            payments: _stdPaid ? [{date: d.payDate||'', amount: amt, checkNum: d.checkNum||'', memo: d.memo||'', method:'standalone'}] : [],
            totalPaid: _stdPaid ? amt : 0,
            balance: _stdPaid ? 0 : _open,
            isPartiallyPaid: false,
            status: d.void===true?'void':(_stdPaid?'paid':'unpaid'),
            _isDeleted: false,
            _isStandalone: true, _standaloneKind: s.cat, _sopId: s.id,
            _fileUrl: d.fileUrl||'', _fileName: d.fileName||'',
            _appliedToBill: d.appliedToBill||'',
            _creditOriginal: _isCred ? amt : undefined, _creditApplied: _credUsed
          });
        });
        return allBills;
      };
      const _findBill = (docNum) => {
        if (!docNum) return null;
        const bills = _buildBillsList();
        const want = String(docNum).toLowerCase();
        return bills.find(b => (b.billDocNum||'').toLowerCase() === want) || null;
      };
      const _formatBillsTable = (bills, max) => {
        if (!bills || bills.length === 0) return 'No bills found.';
        const limit = Math.min(max||25, bills.length);
        const head = '| # | Bill | Vendor | Job | Amount | Status | Due | Days | File |\n| --- | --- | --- | --- | --- | --- | --- | --- | --- |';
        const rows = bills.slice(0, limit).map((b,i)=>{
          const amt = (b._standaloneKind==='VendorCredit'?'-':'')+'$'+(b.cost||0).toFixed(2);
          const status = b._isDeleted?'deleted':b.voided?'void':b.paid?'paid':b.daysUntil<0?'overdue':b.status||'unpaid';
          const file = b._fileUrl?'yes':'no';
          return '| '+(i+1)+' | '+b.billDocNum+' | '+(b.vendorName||'--')+' | '+(b.job?.name||'--')+' | '+amt+' | '+status+' | '+(b.dueDate||'--')+' | '+(isFinite(b.daysUntil)?b.daysUntil:'--')+' | '+file+' |';
        }).join('\n');
        const tail = bills.length > limit ? '\n\n... and '+(bills.length-limit)+' more.' : '';
        return head+'\n'+rows+tail;
      };

      // ----------- VENDOR BILLS: QUERIES -----------
      if (toolName === 'list_vendor_bills') {
        let bills = _buildBillsList();
        const status = (input.status||'unpaid').toLowerCase();
        if (status === 'deleted') { bills = bills.filter(b => b._isDeleted); }
        else if (status === 'all') { /* keep everything */ }
        else if (status === 'unpaid') { bills = bills.filter(b => !b._isDeleted && !b.paid && !b.voided); }
        else if (status === 'paid') { bills = bills.filter(b => !b._isDeleted && b.paid); }
        else if (status === 'overdue') { bills = bills.filter(b => !b._isDeleted && !b.paid && !b.voided && b.daysUntil < 0); }
        else if (status === 'check_sent') { bills = bills.filter(b => !b._isDeleted && b.status === 'check_sent'); }
        else if (status === 'void') { bills = bills.filter(b => b.voided); }
        if (input.vendor_name) { const q = input.vendor_name.toLowerCase(); bills = bills.filter(b => (b.vendorName||'').toLowerCase().includes(q)); }
        if (input.job_id) { const job = findJob(input.job_id); if (job) bills = bills.filter(b => b.job?.id === job.id); else return {error: 'Job not found: '+input.job_id}; }
        if (typeof input.due_within_days === 'number') { bills = bills.filter(b => b.daysUntil <= input.due_within_days); }
        if (input.date_from) { bills = bills.filter(b => (b.poDate||b.dueDate||'') >= input.date_from); }
        if (input.date_to) { bills = bills.filter(b => (b.poDate||b.dueDate||'') <= input.date_to); }
        if (typeof input.has_file === 'boolean') { bills = bills.filter(b => !!b._fileUrl === input.has_file); }
        if (typeof input.amount_min === 'number') { bills = bills.filter(b => b.cost >= input.amount_min); }
        if (typeof input.amount_max === 'number') { bills = bills.filter(b => b.cost <= input.amount_max); }
        bills.sort((a,b) => (a.daysUntil||0) - (b.daysUntil||0));
        const total = bills.reduce((s,b) => s+(b._standaloneKind==='VendorCredit'?-b.cost:b.cost), 0);
        const msg = '**Vendor Bills ('+bills.length+' matching, status='+status+')**\n\nNet total: $'+total.toFixed(2)+'\n\n'+_formatBillsTable(bills, input.limit||25);
        return {success: true, message: msg};
      }
      if (toolName === 'get_vendor_bill') {
        const b = _findBill(input.bill_doc_num);
        if (!b) return {error: 'Bill not found: '+input.bill_doc_num};
        let msg = '**'+b.billDocNum+'**\n\n';
        msg += '- Vendor: '+b.vendorName+'\n- Job: '+(b.job?.name||'--')+'\n- Amount: $'+b.cost.toFixed(2);
        if (b._standaloneKind === 'VendorCredit') msg += ' (CREDIT)';
        msg += '\n- Status: '+(b._isDeleted?'deleted':b.voided?'void':b.paid?'paid':b.daysUntil<0?'overdue':b.status||'unpaid');
        msg += '\n- Bill date: '+(b.poDate||'--')+'\n- Due date: '+(b.dueDate||'--')+' ('+(isFinite(b.daysUntil)?b.daysUntil+' days':'--')+')';
        if (b.vendorInvNum) msg += '\n- Vendor invoice #: '+b.vendorInvNum;
        if (b.checkNum) msg += '\n- Check #: '+b.checkNum;
        if (b.payDate) msg += '\n- Pay date: '+b.payDate;
        if (b.memo) msg += '\n- Memo: '+b.memo;
        if (b._fileUrl) msg += '\n- File: '+(b._fileName||'attached')+' ('+b._fileUrl+')';
        if (b._appliedToBill) msg += '\n- Applied to bill: '+b._appliedToBill;
        if (b.items && b.items.length > 0) {
          msg += '\n\n**Line items ('+b.items.length+'):**\n| Description | Qty | Unit Cost | Line Total |\n| --- | --- | --- | --- |\n';
          b.items.forEach(it => { msg += '| '+(it.description||'--')+' | '+it.qtyOrdered+' | $'+(it.unitCost||0).toFixed(2)+' | $'+((it.unitCost||0)*it.qtyOrdered).toFixed(2)+' |\n'; });
        }
        return {success: true, message: msg};
      }
      // ----------- VENDOR CATALOGUES -----------
      if (toolName === 'edit_vendor_catalog' || toolName === 'delete_vendor_catalog') {
        if (_bkRole !== 'admin' && _bkRole !== 'office') return {error:'Only the office can change vendor catalogues.'};
        if (!catalogProposal?.sop || catalogProposal.error || !changeVendorCatalog) return {error:catalogProposal?.error || 'Choose one exact catalogue and confirm the proposed change first.'};
        const action=toolName === 'delete_vendor_catalog' ? 'delete' : 'edit';
        const current=(customSops||[]).find(s=>s.id===catalogProposal.sop.id);
        if (!current || ['cat','content','title'].some(k=>current[k]!==catalogProposal.sop[k])) return {error:'Catalogue changed after confirmation was prepared. Ask again to review the new record.'};
        const saved=await changeVendorCatalog(catalogProposal.sop,action,input.updates);
        if (!saved || saved.id!==catalogProposal.sop.id) return {error:'Could not verify the catalogue change. Refresh before trying again.'};
        vcReset();
        return {success:true,message:(action==='delete'?'Deleted catalogue (files kept; restore on the vendor page): ':'Updated catalogue title/edition (content and files kept): ')+catalogProposal.vendor.name+' >> '+catalogProposal.sop.title+' ['+catalogProposal.sop.id+']'};
      }
      if (toolName === 'list_vendor_catalogs') {
        const recs = _vcRecs();
        if (!recs.length) return {success: true, message: 'No vendor catalogues are loaded yet.'};
        if (recs.length > 1 && (!input.vendor || recs.filter(r=>[r.vendorId,r.vendorName,r.title].some(v=>String(v||'').toLowerCase().includes(String(input.vendor).toLowerCase()))).length>1)) return {success: true, message: '**Vendor catalogues**\n'+recs.map(r => '- '+r.vendorName+': '+r.title+' [catalog_id: '+r.id+'] (edition '+(r.edition||'unknown')+', '+r.pageCount+' pages, '+r.productCount+' model rows'+(r.hasPrices?'':', no prices')+')').join('\n')+'\n\nName a vendor to see its contents.'};
        const p = await _vcPick(input.vendor);
        if (p.error) return {error: p.error+'\nLoaded catalogue records (files may be unavailable):\n'+recs.map(r=>r.vendorName+' >> '+r.title+' | edition '+(r.edition||'unknown')+' | catalog_id: '+r.id).join('\n')};
        const topic = String(input.topic||'').trim();
        return {success: true, message: (topic ? '**'+p.rec.vendorName+' >> company, ordering, warranty and policy pages**\n\n'+vcProfile(p.cat) : vcOverview(p.cat, p.rec)) + _vcSrc(p.rec)};
      }
      if (toolName === 'vendor_purchase_history') {
        const withMoney = !(currentUser && currentUser.role === 'sales');
        const lim = Math.max(1, Math.min(100, Number(input.limit) || 25));
        const item = String(input.item || '').trim();
        const want = String(input.vendor || '').trim().toLowerCase();
        if (!want) {
          const rows = vendorUsage({ vendors, jobs: _companyJobs, lineItems: _companyLineItems, query: item });
          if (!rows.length) return {success: true, message: 'No orders on record'+(item?' for items matching "'+item+'"':'')+'.'};
          return {success: true, message: '**Vendors Midwest uses most'+(item?' for "'+item+'"':'')+' (whole company)**\n\n| Vendor | Jobs | Units | Last ordered |\n|---|---|---|---|\n'+rows.slice(0, lim).map(r => '| '+r.vendor+' | '+r.jobs+' | '+r.units.toLocaleString()+' | '+(r.last||'--')+' |').join('\n')+(rows.length>lim?'\n_(top '+lim+' of '+rows.length+')_':'')};
        }
        const v = vendors.find(x => String(x.name||'').toLowerCase() === want) || vendors.find(x => String(x.name||'').toLowerCase().includes(want));
        if (!v) return {error: 'No vendor named "'+input.vendor+'" in the Directory.'};
        const h = vendorPurchaseHistory({ vendorId: v.id, jobs: _companyJobs, lineItems: _companyLineItems, customers, jobNum, withMoney, query: item });
        if (!h.jobCount) return {success: true, message: 'No orders with '+v.name+' on record'+(item?' for items matching "'+item+'"':'')+'.'};
        const repName = (id) => (reps.find(r => r.id === id)||{}).name || '--';
        let msg = '**'+v.name+' >> company purchase history'+(item?' for "'+item+'"':'')+'**\n\n'+h.jobCount+' job'+(h.jobCount===1?'':'s')+', '+h.units.toLocaleString()+' units ordered, '+(h.first||'--')+' to '+(h.last||'--')+(withMoney?', $'+Math.round(h.spend).toLocaleString()+' cost':'')+'.\n\n**Most ordered products**\n| Product | Model | Units | Jobs | Last ordered |\n|---|---|---|---|---|\n'+h.products.slice(0, 15).map(p => '| '+p.label.replace(/\|/g,'/')+' | '+(p.model||'--')+' | '+p.units.toLocaleString()+' | '+p.jobs+' | '+(p.last||'--')+' |').join('\n');
        msg += '\n\n**Jobs, newest first**\n| Date | Job | Customer | Rep | Units'+(withMoney?' | Cost':'')+' |\n|---|---|---|---|---'+(withMoney?'|---':'')+'|\n'+h.orders.slice(0, lim).map(o => '| '+(o.date||'--')+' | '+o.num+' '+String(o.job).replace(/\|/g,'/')+' | '+(o.customer||'--')+' | '+repName(o.rep)+' | '+o.units.toLocaleString()+(withMoney?' | $'+Math.round(o.spend).toLocaleString():'')+' |').join('\n')+(h.orders.length>lim?'\n_(newest '+lim+' of '+h.orders.length+' jobs)_':'');
        return {success: true, message: msg};
      }
      if (toolName === 'search_vendor_catalog') {
        const p = await _vcPick(input.vendor);
        if (p.error) return {error: p.error};
        const r = vcSearch(p.cat, input.query, {section: input.section, limit: input.limit});
        if (r.error) return {error: r.error};
        if (!r.total && !r.pageTotal) return {success: true, message: 'Nothing in the '+p.rec.vendorName+' catalogue matches "'+String(input.query||'').trim()+'"'+(input.section?' in '+input.section:'')+'. Try fewer words or part of the model code.', modelNote: 'Nothing was found. If another search does not find it either, tell the user it is not in the loaded '+p.rec.vendorName+' catalogue. Do not answer from general knowledge or the web.'};
        let msg = '**'+r.total+' model row'+(r.total===1?'':'s')+'** ('+r.codes+' distinct model code'+(r.codes===1?'':'s')+') in the '+p.rec.vendorName+' catalogue';
        if (r.rows.length) msg += '\n\n'+vcRows(r.rows, p.rec)+(r.total>r.rows.length?'\n_(showing '+r.rows.length+' of '+r.total+'; narrow with more words or a section)_':'');
        if (r.pages.length) msg += '\n\n**Pages that mention it ('+r.pageTotal+')**\n'+r.pages.map(x => '- '+vcPageRef(p.rec, x.n)+' >> '+x.title+' ('+x.section+'): '+x.snippet).join('\n');
        const _pgs = [...new Set(r.rows.map(x => x.page))];
        const _top = _pgs.length === 1 ? _pgs[0] : (!r.rows.length && r.pages.length ? r.pages[0].n : 0);
        if (_top) msg += '\n\n'+vcPageCard(p.cat, p.rec, _top);
        return {success: true, message: msg + _vcSrc(p.rec), modelNote: _top ? 'The page card above is already on the user\'s screen. Explain what matters for their question; do not repeat it and do not just point at the page number.' : (r.rows.length || r.pages.length ? 'These results are only pointers. Call read_catalog_page on the best page or pages so the user sees the actual details; never answer with just a page number.' : '')};
      }
      if (toolName === 'get_catalog_product') {
        const code = String(input.code == null ? '' : input.code).trim();
        if (!code) return {error: 'Give the model code, for example EONP401-EJA.'};
        const p = await _vcPick(input.vendor);
        if (p.error) return {error: p.error};
        const g = vcProduct(p.cat, code);
        if (!g.rows.length) return {error: 'No model code "'+code+'" in the '+p.rec.vendorName+' catalogue. Use search_vendor_catalog to look for part of it.'};
        let msg = (g.exact ? '**'+g.rows[0].code+'** is in '+g.rows.length+' row'+(g.rows.length===1?'':'s') : 'No exact match for "'+code+'". '+g.rows.length+' row'+(g.rows.length===1?'':'s')+' start with it')+' in the '+p.rec.vendorName+' catalogue\n\n'+vcRows(g.rows.slice(0, 40), p.rec);
        const hs = [...new Set(g.rows.map(x => x.header).filter(Boolean))].slice(0, 6);
        if (hs.length) msg += '\n\nColumn headings printed above those rows:\n'+hs.map(h => '- '+h).join('\n');
        const _gp = [...new Set(g.rows.map(x => x.page))];
        if (_gp.length === 1) msg += '\n\n'+vcPageCard(p.cat, p.rec, _gp[0]);
        return {success: true, message: msg + _vcSrc(p.rec), modelNote: _gp.length === 1 ? 'The page card above is already on the user\'s screen. Explain what matters for their question; do not repeat it and do not just point at the page number.' : 'This model is on several pages. Call read_catalog_page for the page that fits the question so the user sees the actual details; never answer with just a page number.'};
      }
      if (toolName === 'read_catalog_page') {
        const n = Number(input.page);
        if (!Number.isInteger(n) || n < 1) return {error: 'Give the PDF page number, for example 12.'};
        const p = await _vcPick(input.vendor);
        if (p.error) return {error: p.error};
        if (!vcPage(p.cat, n)) return {error: 'The '+p.rec.vendorName+' catalogue has pages 1 to '+p.cat.pageCount+'.'};
        let last = Number(input.to); if (!Number.isInteger(last) || last < n) last = n; last = Math.min(last, n + 3, p.cat.pageCount);
        const nums = []; for (let k = n; k <= last; k++) nums.push(k);
        const cards = nums.map(k => vcPageCard(p.cat, p.rec, k));
        const imgs = input.see ? nums.map(k => vcImg(p.rec, k)).filter(Boolean).slice(0, 2) : [];
        const r = {success: true, message: cards.join('\n\n---\n\n') + _vcSrc(p.rec), modelNote: 'The page card above is already on the user\'s screen. Add a short plain explanation of what matters for their question (the models, sizes, weights, options, colors and any prices that apply). Do not repeat the card and do not just point at the page number.'};
        if (imgs.length) r.images = imgs;
        return r;
      }
      if (toolName === 'ingest_vendor_catalog') {
        if (_bkRole === 'sales') return {error: 'Only the office can load vendor catalogues.'};
        const link = String(input.url == null ? '' : input.url).trim();
        const f = link ? null : brainCatalogFileRef.current;
        if (!f && !link) return {error: 'No catalogue PDF is attached and no link was given. Attach the PDF with the paperclip in this chat (150 MB and more is fine) or paste a link to it, then ask me again.'};
        const q = String(input.vendor == null ? '' : input.vendor).trim().toLowerCase();
        const exact = (vendors || []).filter(v => q && (String(v.id).toLowerCase() === q || String(v.name || '').toLowerCase() === q));
        const hits = exact.length ? exact : (vendors || []).filter(v => q && String(v.name || '').toLowerCase().includes(q));
        if (!hits.length) return {error: 'No vendor named "'+String(input.vendor||'').trim()+'" in the Directory. Add the vendor in the Directory first, or check the spelling.'};
        if (hits.length > 1) return {error: 'More than one vendor matches: '+hits.map(v => v.name).join(', ')+'. Say which one.'};
        let lastNote = '';
        try {
          const out = await runCatalogIngest({file: f, url: link, vendor: hits[0], title: input.title || (link ? linkTitle(link) : ''), edition: input.edition, hasPrices: input.has_prices === 'yes' || input.has_prices === 'no' ? input.has_prices : 'auto', addSop: _rawAddSop, onProgress: (p) => { const k = p.stage + (p.stage === 'pages' ? Math.floor(p.done / 25) : ''); if (k !== lastNote) { lastNote = k; notify('Catalogue: ' + p.message); } }});
          if (out.links) return {success: true, message: '**That link is a web page'+(out.title ? ' ('+out.title+')' : '')+', not a PDF.** These PDFs are on it:\n\n'+out.links.map((l, i) => (i+1)+'. ['+String(l.text).replace(/[\[\]]/g, '')+']('+l.url+')').join('\n')+'\n\nWhich one is the '+hits[0].name+' catalogue?', modelNote: 'Nothing was loaded yet. Ask the user which PDF is the catalogue, then call ingest_vendor_catalog again with that PDF url.'};
          if (!link) brainCatalogFileRef.current = null;
          const st = out.stats;
          return {success: true, message: '**Loaded "'+out.rec.title+'" as the '+hits[0].name+' catalogue**\n'+st.pages+' pages, '+st.rows+' model rows ('+st.codes+' distinct model codes'+(st.named ? ', '+st.named+' named products on pages with no codes' : '')+'), '+st.sections+' sections. '+(out.rec.hasPrices ? 'Prices were found ('+st.priceFigures+' dollar figures) and show on the rows and pages as printed.' : 'No prices were found in this PDF.')+' '+st.images+' page pictures saved; the PDF is kept'+(st.pdfPieces > 1 ? ' in '+st.pdfPieces+' pieces' : '')+'.'+(out.warnings.length ? '\n\n'+out.warnings.map(w => '- '+w).join('\n') : '')+'\n\nYou can ask about any model, series, option or page in it now.'};
        } catch (e) {
          return {error: 'Could not load the catalogue: '+String((e && e.message) || e)};
        }
      }
      // ----------- FILES TAB: QuickBooks exports -----------
      if (toolName === 'list_files') {
        const folders = _bkSopJson('FILE_FOLDERS', []);
        const folderName = (id) => { const f = Array.isArray(folders) ? folders.find(x => x && x.id === id) : null; return f ? f.name : '--'; };
        const cat = String(input.category||'').trim().toLowerCase(), qy = String(input.query||'').trim().toLowerCase();
        const all = latestVersions(_qbFiles());
        let fl = all;
        if (cat) fl = fl.filter(f => String(f.category||'Other').toLowerCase() === cat);
        if (qy) fl = fl.filter(f => [f.name, f.originalName, f.category, ...(Array.isArray(f.tags)?f.tags:[])].join(' ').toLowerCase().includes(qy));
        fl = fl.slice().sort((a,b) => String(b.uploadedAt||'').localeCompare(String(a.uploadedAt||'')));
        if (!fl.length) return {success: true, message: 'No files match. The Files tab has '+all.length+' file'+(all.length===1?'':'s')+' in total.'};
        let msg = '**'+fl.length+' file'+(fl.length===1?'':'s')+' in the Files tab**\n\n| File | Category | Folder | Uploaded | Size | Id |\n|---|---|---|---|---|---|\n' + fl.slice(0,60).map(f => '| '+[_bkCell(f.name), _bkCell(f.category||'Other'), _bkCell(folderName(f.folderId)), _bkCell(String(f.uploadedAt||'').slice(0,10)), Math.round((f.size||0)/1024)+' KB', _bkCell(f.id)].join(' | ')+' |').join('\n') + (fl.length>60?'\n_(showing 60 of '+fl.length+')_':'');
        const sheetFiles = fl.filter(f => isSpreadsheetFile(f));
        if (_bkRole === 'admin' && sheetFiles.length) {
          const idx = await _qbIndex();
          const ids = new Set(sheetFiles.map(f => f.id));
          const lines = describeSheets(idx).filter(x => ids.has(x.fileId)).map(x => '- '+x.text);
          if (lines.length) msg += '\n\n**Inside the spreadsheets**\n'+lines.join('\n');
          if (idx.errors.length) msg += '\n\nCould not read: '+idx.errors.map(e => e.fileName+' ('+e.message+')').join('; ');
        }
        return {success: true, message: msg};
      }
      if (toolName === 'search_file_records') {
        if (_bkRole !== 'admin') return {error: 'Only an admin can search the QuickBooks files.'};
        const idx = await _qbIndex();
        if (!idx.records.length) return {error: idx.fileCount ? 'The spreadsheets in the Files tab have no QuickBooks transaction tables I recognise. Use list_files to see what is inside them.'+(idx.errors.length?' Could not read: '+idx.errors.map(e => e.fileName).join(', ')+'.':'') : 'There are no spreadsheets in the Files tab yet. Upload the QuickBooks exports to Files and I can search them.'};
        const r = searchRecords(idx, {kind: input.kind, number: input.number, name: input.name, text: input.text, amount: input.amount, amountMin: input.amount_min, amountMax: input.amount_max, dateFrom: input.date_from, dateTo: input.date_to, file: input.file, groupBy: input.group_by, limit: input.limit});
        if (r.error) return {error: r.error};
        let msg = '**'+r.total+' record'+(r.total===1?'':'s')+'**'+(r.total?' totaling '+fiUsd(r.amount):'')+(r.loose?' (no exact number match, so these are numbers that contain it)':'');
        if (r.groups && r.groups.length) msg += '\n\n| Group | Records | Total |\n|---|---|---|\n' + r.groups.slice(0,40).map(g => '| '+_bkCell(g.key)+' | '+g.count+' | '+fiUsd(g.amount)+' |').join('\n') + (r.groups.length>40?'\n_(showing 40 of '+r.groups.length+' groups)_':'');
        if (r.rows.length) msg += '\n\n' + recordsToMarkdown(r.rows) + (r.truncated?'\n_(showing '+r.rows.length+' of '+r.total+'; totals above cover all '+r.total+')_':'');
        const files = _qbFiles();
        const used = [...new Set(r.rows.map(x => x.fileId))].map(id => files.find(f => f.id === id)).filter(f => f && f.url);
        if (used.length) msg += '\n\nSource: '+used.map(f => '['+String(f.name).replace(/[\[\]]/g,'')+']('+f.url+')').join(', ');
        if (idx.errors.length) msg += '\n\nCould not read: '+idx.errors.map(e => e.fileName+' ('+e.message+')').join('; ')+' -- results may be incomplete.';
        return {success: true, message: msg};
      }
      if (toolName === 'get_file_record') {
        if (_bkRole !== 'admin') return {error: 'Only an admin can open the QuickBooks records.'};
        const num = String(input.number == null ? '' : input.number).trim();
        if (!num) return {error: 'Give the QuickBooks number, for example 10367 or 9165.'};
        const idx = await _qbIndex();
        const r = searchRecords(idx, {number: num, kind: input.kind, name: input.name, limit: 5});
        if (r.error) return {error: r.error};
        if (!r.total) return {error: 'No QuickBooks record numbered '+num+' in the '+idx.fileCount+' spreadsheet'+(idx.fileCount===1?'':'s')+' in the Files tab.'};
        const files = _qbFiles();
        const blocks = r.rows.map(rec => {
          const f = files.find(x => x.id === rec.fileId);
          const ls = [];
          ls.push('### '+(rec.type||FI_KIND[rec.kind]||'Record')+' '+rec.num+(rec.name?' -- '+rec.name:''));
          ls.push('- Date: '+fiUs(rec.date));
          if (rec.amount != null) ls.push('- Amount: '+fiUsd(rec.amount));
          if (rec.customer && rec.project) ls.push('- Customer / project: '+rec.customer+' / '+rec.project);
          if (rec.paidFrom) ls.push('- Paid from / deposited to: '+rec.paidFrom);
          if (rec.method) ls.push('- Payment method: '+rec.method);
          if (rec.account) ls.push('- Account: '+rec.account);
          if (rec.memo) ls.push('- Memo: '+rec.memo);
          ls.push('- Source: '+(f&&f.url?'['+String(f.name).replace(/[\[\]]/g,'')+']('+f.url+')':rec.fileName)+' > '+rec.sheet+' row '+rec.row);
          return ls.join('\n') + '\n\n' + journalToMarkdown(journalFor(idx, rec));
        });
        return {success: true, message: (r.total > 5 ? 'Showing 5 of '+r.total+' records with that number. Add a kind or name to narrow.\n\n' : '') + blocks.join('\n\n---\n\n')};
      }
      if (toolName === 'load_file') {
        const q = String(input.file || '').trim();
        if (!q) return {error: 'Say which file: its id or part of its name.'};
        const fl = latestVersions(_qbFiles());
        let m = fl.filter(f => f.id === q);
        if (!m.length) m = fl.filter(f => String(f.originalName||f.name||'').toLowerCase().includes(q.toLowerCase()));
        if (!m.length) return {error: 'No file in the Files tab matches "'+q+'". Use list_files to see them.'};
        if (m.length > 1) return {error: 'More than one file matches: '+m.slice(0,8).map(f => f.name).join('; ')+'. Name one of them.'};
        const f = m[0], nm = String(f.name||'file');
        if (isSpreadsheetFile(f)) return {error: '"'+nm+'" is a spreadsheet. Search inside it with search_file_records instead of loading it.'};
        if (!f.url) return {error: '"'+nm+'" has no stored copy to load.'};
        if ((f.size||0) > 15*1024*1024) return {error: '"'+nm+'" is over 15 MB, which is too large to load into the chat.'};
        const resp = await fetchFile(f.url);
        if (!resp.ok) return {error: 'Could not fetch "'+nm+'" from storage (HTTP '+resp.status+').'};
        const blob = await resp.blob();
        const ty = String(f.type||'').toLowerCase(), ext = nm.includes('.') ? nm.split('.').pop().toLowerCase() : '';
        const isPdfF = ty.includes('pdf') || ext === 'pdf';
        const isImgF = ty.startsWith('image/') || ['png','jpg','jpeg','gif','webp'].includes(ext);
        if (isPdfF || isImgF) {
          const b64 = await new Promise((resolve, reject) => { const fr = new FileReader(); fr.onload = () => resolve(String(fr.result).split(',')[1]); fr.onerror = () => reject(new Error('Read failed')); fr.readAsDataURL(blob); });
          const mt = isPdfF ? 'application/pdf' : (ty.startsWith('image/') ? ty : 'image/'+(ext === 'jpg' ? 'jpeg' : ext));
          setBrainFileContext({name: nm, content: '', blocks: [isPdfF ? {type:'document', source:{type:'base64', media_type:mt, data:b64}} : {type:'image', source:{type:'base64', media_type:mt, data:b64}}], hasDoc: true});
          brainLastFileRef.current = {name: nm, base64: b64, mediaType: mt};
        } else {
          setBrainFileContext({name: nm, content: (await blob.text()).slice(0, 200000), blocks: [], hasDoc: false});
        }
        return {success: true, message: 'Loaded "'+nm+'". It is attached to the user\'s next message. Tell them it is loaded and ask what they want to know about it.'};
      }
      if (toolName === 'search_bills_by_amount') {
        let bills = _buildBillsList().filter(b => !b._isDeleted);
        const lo = Number(input.amount_min)||0, hi = Number(input.amount_max)||Infinity;
        bills = bills.filter(b => b.cost >= lo && b.cost <= hi);
        if (input.vendor_name) { const q = input.vendor_name.toLowerCase(); bills = bills.filter(b => (b.vendorName||'').toLowerCase().includes(q)); }
        const status = (input.status||'all').toLowerCase();
        if (status === 'unpaid') bills = bills.filter(b => !b.paid && !b.voided);
        else if (status === 'paid') bills = bills.filter(b => b.paid);
        bills.sort((a,b) => b.cost - a.cost);
        return {success: true, message: '**'+bills.length+' bills in range $'+lo.toFixed(2)+' -- $'+(isFinite(hi)?hi.toFixed(2):'inf')+'**\n\n'+_formatBillsTable(bills, 25)};
      }
      if (toolName === 'get_bills_summary') {
        let bills = _buildBillsList().filter(b => !b._isDeleted && !b.voided);
        if (input.job_id) { const job = findJob(input.job_id); if (job) bills = bills.filter(b => b.job?.id === job.id); }
        if (input.vendor_name) { const q = input.vendor_name.toLowerCase(); bills = bills.filter(b => (b.vendorName||'').toLowerCase().includes(q)); }
        const unpaid = bills.filter(b => !b.paid);
        const paid = bills.filter(b => b.paid);
        const overdue = unpaid.filter(b => b.daysUntil < 0 && b.entered);
        const credits = bills.filter(b => b._standaloneKind === 'VendorCredit');
        const totalOwed = unpaid.reduce((s,b) => s+(b._standaloneKind==='VendorCredit'?-b.cost:b.cost), 0);
        const totalPaid = paid.reduce((s,b) => s+b.cost, 0);
        const totalOverdue = overdue.reduce((s,b) => s+b.cost, 0);
        const totalCredits = credits.reduce((s,b) => s+b.cost, 0);
        const thisYear = new Date().getFullYear();
        const paidYTD = paid.filter(b => (b.payDate||'').startsWith(String(thisYear))).reduce((s,b)=>s+b.cost,0);
        let msg = '**Bills Summary**\n\n';
        msg += '- Total Owed (unpaid net of credits): $'+totalOwed.toFixed(2)+'\n';
        msg += '- Unpaid bills: '+unpaid.length+'\n- Overdue bills: '+overdue.length+' ($'+totalOverdue.toFixed(2)+')\n';
        msg += '- Paid this year (YTD '+thisYear+'): $'+paidYTD.toFixed(2)+' ('+paid.filter(b => (b.payDate||'').startsWith(String(thisYear))).length+' bills)\n';
        msg += '- Total paid (all time): $'+totalPaid.toFixed(2)+'\n';
        msg += '- Vendor credits: '+credits.length+' ($'+totalCredits.toFixed(2)+')\n';
        if (input.group_by === 'vendor') {
          const byVendor = {};
          unpaid.forEach(b => { const v = b.vendorName||'Unknown'; byVendor[v] = (byVendor[v]||0) + (b._standaloneKind==='VendorCredit'?-b.cost:b.cost); });
          const rows = Object.entries(byVendor).sort((a,b)=>b[1]-a[1]).slice(0,20);
          msg += '\n**By vendor (top 20 unpaid):**\n| Vendor | Owed |\n| --- | --- |\n';
          rows.forEach(([v,a]) => { msg += '| '+v+' | $'+a.toFixed(2)+' |\n'; });
        } else if (input.group_by === 'job') {
          const byJob = {};
          unpaid.forEach(b => { const j = b.job?.name||'Unknown'; byJob[j] = (byJob[j]||0) + (b._standaloneKind==='VendorCredit'?-b.cost:b.cost); });
          const rows = Object.entries(byJob).sort((a,b)=>b[1]-a[1]).slice(0,20);
          msg += '\n**By job (top 20 unpaid):**\n| Job | Owed |\n| --- | --- |\n';
          rows.forEach(([j,a]) => { msg += '| '+j+' | $'+a.toFixed(2)+' |\n'; });
        }
        return {success: true, message: msg};
      }

      // ----------- VENDOR BILLS: ACTIONS -----------
      if (toolName === 'mark_bill_paid') {
        const b = _findBill(input.bill_doc_num);
        if (!b) return {error: 'Bill not found: '+input.bill_doc_num};
        if (b._isDeleted) return {error: 'Bill is deleted. Restore it first.'};
        const today = new Date().toISOString().split('T')[0];
        if (b._isStandalone) {
          // Standalone credits/bills are stored as SOPs
          const sop = (customSops||[]).find(s => s.id === b._sopId);
          if (!sop) return {error: 'Underlying SOP record missing'};
          let d = {}; try { d = JSON.parse(sop.content||'{}'); } catch {}
          d.paid = true;
          d.payDate = input.pay_date || today;
          if (input.check_num) d.checkNum = input.check_num;
          if (input.memo) d.memo = input.memo;
          addSop({...sop, content: JSON.stringify(d)});
        } else {
          // PO-derived bills use the payment history model. Append a payment entry for
          // the remaining balance so partial-paid bills get completed (not double-counted),
          // and the new payment is itemized in the UI's payment history.
          const ds = _getDocStatusesBrain();
          const existing = typeof ds[b.billDocNum] === 'object' ? ds[b.billDocNum] : {};
          const prevPayments = (b.payments||[]);
          const bal = typeof b.balance==='number' ? b.balance : b.cost;
          const newPayment = {
            date: input.pay_date || today,
            amount: bal > 0.005 ? bal : 0,
            checkNum: input.check_num || '',
            memo: input.memo || '',
            method: 'brain'
          };
          const newPayments = bal > 0.005 ? [...prevPayments, newPayment] : prevPayments;
          await _setDocStatusBrain(b.billDocNum, {
            ...existing,
            payments: newPayments,
            status:'paid', paid:true,
            payDate: input.pay_date || today,
            checkNum: input.check_num || existing.checkNum || '',
            memo: input.memo || existing.memo || ''
          });
        }
        return {success: true, message: 'Marked paid: '+b.billDocNum+' ('+b.vendorName+', $'+b.cost.toFixed(2)+')'};
      }
      if (toolName === 'void_bill' || toolName === 'unvoid_bill') {
        const b = _findBill(input.bill_doc_num);
        if (!b) return {error: 'Bill not found: '+input.bill_doc_num};
        if (b._isStandalone) {
          // Standalone bills/credits live in a SOP record -- void is a flag on the
          // record itself (d.void). Every consumer respects it: Documents bills tab,
          // AP aging, getJobFinancials cost adjustments, and Brain summaries. The
          // record is kept for the audit trail and is reversible via unvoid_bill.
          const sop = (customSops||[]).find(s => s.id === b._sopId);
          if (!sop) return {error: 'Underlying SOP record missing'};
          let d = {}; try { d = JSON.parse(sop.content||'{}'); } catch {}
          if (toolName === 'void_bill') {
            d.void = true; d.paid = false; d.voidDate = new Date().toISOString().split('T')[0];
            if (input.memo) d.voidMemo = input.memo;
            addSop({...sop, content: JSON.stringify(d)});
            return {success: true, message: 'Voided: '+b.billDocNum+' ('+b.vendorName+', $'+(b.cost||0).toFixed(2)+'). No longer counts toward job cost or Total Owed; record kept for the audit trail. Reversible via unvoid_bill.'};
          } else {
            delete d.void; delete d.voidDate; delete d.voidMemo;
            addSop({...sop, content: JSON.stringify(d)});
            return {success: true, message: 'Unvoided: '+b.billDocNum+' ('+b.vendorName+') -- active again'};
          }
        }
        const ds = _getDocStatusesBrain();
        const existing = typeof ds[b.billDocNum] === 'object' ? ds[b.billDocNum] : {};
        if (toolName === 'void_bill') {
          await _setDocStatusBrain(b.billDocNum, {...existing, status:'void', paid:false, memo: input.memo || existing.memo || ''});
          return {success: true, message: 'Voided: '+b.billDocNum};
        } else {
          await _setDocStatusBrain(b.billDocNum, {...existing, status:'unpaid', paid:false});
          return {success: true, message: 'Unvoided: '+b.billDocNum+' (now unpaid)'};
        }
      }
      if (toolName === 'restore_deleted_bill') {
        const ds = _getDocStatusesBrain();
        const existing = typeof ds[input.bill_doc_num] === 'object' ? ds[input.bill_doc_num] : {};
        if (existing.deleted !== true) return {error: 'Bill is not deleted: '+input.bill_doc_num};
        const {deleted:_d, ...rest} = existing;
        await _setDocStatusBrain(input.bill_doc_num, rest);
        return {success: true, message: 'Restored bill (kept prior data): '+input.bill_doc_num};
      }
      if (toolName === 'reset_and_restore_bill') {
        const ds = _getDocStatusesBrain();
        const existing = typeof ds[input.bill_doc_num] === 'object' ? ds[input.bill_doc_num] : {};
        if (existing.deleted !== true) return {error: 'Bill is not deleted: '+input.bill_doc_num};
        await _setDocStatusBrain(input.bill_doc_num, {});
        // Also clear date/due overrides
        if (ds[input.bill_doc_num+'__date'] !== undefined) await _setDocStatusBrain(input.bill_doc_num+'__date', '');
        if (ds[input.bill_doc_num+'__due'] !== undefined) await _setDocStatusBrain(input.bill_doc_num+'__due', '');
        return {success: true, message: 'Reset and restored as fresh unpaid bill: '+input.bill_doc_num+' (all prior payment data, attachments, and overrides wiped)'};
      }
      if (toolName === 'attach_file_to_bill') {
        const b = _findBill(input.bill_doc_num);
        if (!b) return {error: 'Bill not found: '+input.bill_doc_num};
        if (typeof window === 'undefined' || !window._supabase || typeof window._supabase.uploadFile !== 'function') return {error: 'Storage not ready -- file uploads require browser context.'};
        try {
          let file;
          let fileName = input.file_name || 'attachment-'+Date.now()+'.pdf';
          const contentType = input.content_type || 'application/pdf';
          if (input.file_url) {
            const resp = await fetchFile(input.file_url);
            if (!resp.ok) return {error: 'Failed to fetch file: HTTP '+resp.status};
            const blob = await resp.blob();
            file = new File([blob], fileName, {type: contentType});
          } else if (input.file_base64) {
            const bin = atob(input.file_base64);
            const arr = new Uint8Array(bin.length);
            for (let i=0;i<bin.length;i++) arr[i] = bin.charCodeAt(i);
            file = new File([arr], fileName, {type: contentType});
          } else if (brainLastFileRef.current && brainLastFileRef.current.base64) {
            // No explicit source -- use the most recent file attached in this chat
            // (paperclip upload or file loaded from the Files page). This is the
            // normal path when the user says 'attach this PDF to BILL-XXXX'.
            const att = brainLastFileRef.current;
            if (!input.file_name && att.name) fileName = att.name;
            const bin = atob(att.base64);
            const arr = new Uint8Array(bin.length);
            for (let i=0;i<bin.length;i++) arr[i] = bin.charCodeAt(i);
            file = new File([arr], fileName, {type: att.mediaType || contentType});
          } else {
            return {error: 'No file available. Attach the file in this chat (paperclip) and call again with just bill_doc_num, or provide file_url / file_base64.'};
          }
          const path = b.billDocNum + '/' + Date.now() + '_' + fileName;
          const url = await window._supabase.uploadFile('vendor-invoices', path, file);
          if (b._isStandalone) {
            const sop = (customSops||[]).find(s => s.id === b._sopId);
            if (!sop) return {error: 'Underlying SOP record missing'};
            let d = {}; try { d = JSON.parse(sop.content||'{}'); } catch {}
            d.fileUrl = url; d.fileName = fileName; d.uploadDate = new Date().toISOString();
            addSop({...sop, content: JSON.stringify(d)});
          } else {
            const ds = _getDocStatusesBrain();
            const existing = typeof ds[b.billDocNum] === 'object' ? ds[b.billDocNum] : {};
            await _setDocStatusBrain(b.billDocNum, {...existing, invoiceFileUrl:url, invoiceFileName:fileName, invoiceUploadDate: new Date().toISOString()});
          }
          return {success: true, message: 'Attached '+fileName+' to '+b.billDocNum};
        } catch (e) { return {error: 'Attach failed: '+(e.message||String(e))}; }
      }
      if (toolName === 'update_bill_details') {
        const b = _findBill(input.bill_doc_num);
        if (!b) return {error: 'Bill not found: '+input.bill_doc_num};
        if (b._isStandalone) return {error: 'Use update_vendor_credit for standalone bills (SB-/VC- records).'};
        for (const dk of ['bill_date','due_date']) {
          if (input[dk] && !/^\d{4}-\d{2}-\d{2}$/.test(String(input[dk]).trim())) return {error: dk+' must be YYYY-MM-DD format'};
        }
        const dsBD = _getDocStatusesBrain();
        const existing = (typeof dsBD[b.billDocNum] === 'object' && dsBD[b.billDocNum]) ? dsBD[b.billDocNum] : {};
        const patch = {...existing};
        if (input.vendor_invoice_num !== undefined) patch.vendorInvNum = String(input.vendor_invoice_num);
        if (input.memo !== undefined) patch.memo = String(input.memo);
        // An update on a never-entered bill also marks it entered (status unpaid),
        // matching what the UI's bill-entry screen does.
        if (!patch.status) { patch.status = 'unpaid'; patch.paid = false; }
        await _setDocStatusBrain(b.billDocNum, patch);
        if (input.bill_date) await _setDocStatusBrain(b.billDocNum+'__date', String(input.bill_date).trim());
        if (input.due_date) await _setDocStatusBrain(b.billDocNum+'__due', String(input.due_date).trim());
        return {success: true, message: 'Updated '+b.billDocNum+(input.vendor_invoice_num!==undefined?' -- vendor invoice #'+input.vendor_invoice_num:'')+(input.bill_date?', bill date '+input.bill_date:'')+(input.due_date?', due '+input.due_date:'')+(input.memo!==undefined?', memo saved':'')+'.'};
      }
      if (toolName === 'update_bill_due_date') {
        const b = _findBill(input.bill_doc_num);
        if (!b) return {error: 'Bill not found: '+input.bill_doc_num};
        if (b._isStandalone) return {error: 'Due date override is only supported for PO-derived bills. For standalone records, use update_vendor_credit with credit_date.'};
        const due = (input.due_date||'').trim();
        if (due && !/^\d{4}-\d{2}-\d{2}$/.test(due)) return {error: 'due_date must be YYYY-MM-DD format or empty string to clear'};
        await _setDocStatusBrain(b.billDocNum+'__due', due);
        return {success: true, message: due ? ('Due date set to '+due+' for '+b.billDocNum) : ('Cleared due date override for '+b.billDocNum)};
      }
      if (toolName === 'batch_mark_paid') {
        let bills = _buildBillsList().filter(b => !b._isDeleted && !b.voided && !b.paid);
        if (Array.isArray(input.bill_doc_nums) && input.bill_doc_nums.length > 0) {
          const wanted = new Set(input.bill_doc_nums.map(x => String(x).toLowerCase()));
          bills = bills.filter(b => wanted.has((b.billDocNum||'').toLowerCase()));
        } else if (input.filter) {
          if (input.filter.vendor_name) { const q = input.filter.vendor_name.toLowerCase(); bills = bills.filter(b => (b.vendorName||'').toLowerCase().includes(q)); }
          if (input.filter.job_id) { const job = findJob(input.filter.job_id); if (job) bills = bills.filter(b => b.job?.id === job.id); }
          const st = (input.filter.status||'unpaid').toLowerCase();
          if (st === 'check_sent') bills = bills.filter(b => b.status === 'check_sent');
          else if (st === 'overdue') bills = bills.filter(b => b.daysUntil < 0);
        } else {
          return {error: 'Provide bill_doc_nums (array) or filter (object).'};
        }
        if (bills.length === 0) return {error: 'No matching unpaid bills found.'};
        const total = bills.reduce((s,b)=>s+b.cost,0);
        if (!input.confirm) {
          return {success: true, message: '**DRY RUN -- '+bills.length+' bill'+(bills.length===1?'':'s')+' would be marked paid**\n\nTotal: $'+total.toFixed(2)+'\n\n'+_formatBillsTable(bills, 50)+'\n\nRe-run with confirm:true to apply.'};
        }
        const today = input.pay_date || new Date().toISOString().split('T')[0];
        const checkNum = input.check_num || '';
        const method = input.method || (checkNum ? 'check' : 'ach');
        const memo = input.memo || ('Batch '+method+(checkNum?' #'+checkNum:''));
        let n = 0;
        for (const b of bills) {
          if (b._isStandalone) {
            const sop = (customSops||[]).find(s => s.id === b._sopId);
            if (!sop) continue;
            let d = {}; try { d = JSON.parse(sop.content||'{}'); } catch {}
            d.paid = true; d.payDate = today; if (checkNum) d.checkNum = checkNum; d.memo = memo;
            addSop({...sop, content: JSON.stringify(d)});
          } else {
            const ds = _getDocStatusesBrain();
            const existing = typeof ds[b.billDocNum] === 'object' ? ds[b.billDocNum] : {};
            // Append a payment entry for the remaining balance (matches mark_bill_paid).
            // Partial-paid bills get a payment that finishes them off without
            // double-counting prior partial payments.
            const prevPayments = (b.payments||[]);
            const bal = typeof b.balance==='number' ? b.balance : b.cost;
            const newPayments = bal > 0.005
              ? [...prevPayments, {date: today, amount: bal, checkNum: checkNum||'', memo, method: method||'check'}]
              : prevPayments;
            await _setDocStatusBrain(b.billDocNum, {...existing, payments: newPayments, status:'paid', paid:true, payDate:today, checkNum:checkNum||existing.checkNum||'', memo});
          }
          n++;
        }
        return {success: true, message: 'Marked '+n+' bill'+(n===1?'':'s')+' paid via '+method+' (total $'+total.toFixed(2)+', date '+today+(checkNum?', check #'+checkNum:'')+')'};
      }

      if (toolName === 'record_bill_against_po') {
        // PO-tied bill entry -- the same action as opening the PO's bill row in
        // Documents >> Vendor Bills and entering it. Writes the bill's docStatuses
        // record (which is what makes a PO bill 'entered'), so the amount reconciles
        // against the job's existing line-item cost and NOTHING is added to job cost.
        // Closes the gap Maureen reported Jul 16 2026: the Brain could previously only
        // create standalone bills, which inflated project cost and tanked margins.
        let poDocNum = String(input.po_doc_num||'').trim().toUpperCase();
        let poObj = null;
        if (poDocNum) {
          for (let ji = 0; ji < jobs.length && !poObj; ji++) {
            const hit = _genPOsForJob(jobs[ji]).find(p => String(p.docNum||'').toUpperCase() === poDocNum);
            if (hit) poObj = hit;
          }
          if (!poObj) return {error: 'PO not found: '+poDocNum+'. Check the doc number, or pass job_id + vendor_name instead.'};
          poDocNum = poObj.docNum;
        } else {
          const job = findJob(input.job_id);
          if (!job) return {error: 'Provide po_doc_num, or job_id + vendor_name. Job not found: '+(input.job_id||'(none)')};
          const vq = (input.vendor_name||'').toLowerCase();
          const pos = _genPOsForJob(job).filter(p => !vq || (p.vendor?.name||'').toLowerCase().includes(vq));
          if (pos.length === 0) return {error: 'No PO found on '+job.name+(vq?' for vendor "'+input.vendor_name+'"':'')+'. Generate the POs first (create_po_from_quote), then record the bill against one.'};
          if (pos.length > 1) return {error: pos.length+' POs match on '+job.name+' -- specify po_doc_num. Candidates: '+pos.map(p=>p.docNum+' ('+(p.vendor?.name||'Unknown')+', $'+(p.total||0).toFixed(2)+')').join(', ')};
          poObj = pos[0];
          poDocNum = poObj.docNum;
        }
        const dsPO = _getDocStatusesBrain();
        const billDocNum = 'BILL-' + poDocNum.replace('PO-','');
        const existing = (typeof dsPO[billDocNum] === 'object' && dsPO[billDocNum]) ? dsPO[billDocNum] : {};
        if (existing.deleted === true) return {error: 'That bill exists but is deleted ('+billDocNum+'). Use restore_deleted_bill first, then record against it.'};
        // Activate the PO if still new/unset -- bills only render in the Vendor Bills
        // tab for active or received POs, so this guarantees the entered bill is visible.
        const poStatus = dsPO[poDocNum];
        if (!poStatus || poStatus === 'new') await _setDocStatusBrain(poDocNum, 'drafted');
        const newStatus = (existing.status && existing.status !== 'void') ? existing.status : 'unpaid';
        await _setDocStatusBrain(billDocNum, {
          ...existing,
          status: newStatus,
          paid: newStatus === 'paid',
          vendorInvNum: input.vendor_invoice_num || existing.vendorInvNum || '',
          memo: input.memo || existing.memo || ''
        });
        if (input.bill_date) await _setDocStatusBrain(billDocNum+'__date', input.bill_date);
        if (input.due_date) await _setDocStatusBrain(billDocNum+'__due', input.due_date);
        const costRecv = poBillAmount(poObj.items, existing).cost;
        const orderVal = (poObj.items||[]).reduce((s,i)=>s+(i.unitCost||0)*(Number(i.qtyOrdered)||0),0);
        return {success: true, message: 'Recorded bill '+billDocNum+' against '+poDocNum+' ('+(poObj.vendor?.name||'Unknown')+' on '+poObj.job.name+')'+(input.vendor_invoice_num?', vendor invoice #'+input.vendor_invoice_num:'')+'. Currently owed $'+costRecv.toFixed(2)+' of the $'+orderVal.toFixed(2)+' PO total (bill amounts track received quantities). The bill reconciles against the job\'s existing line-item cost -- nothing was added to job cost. Record payments with mark_bill_paid.'};
      }
      // ----------- VENDOR CREDITS & STANDALONE BILLS -----------
      if (toolName === 'create_vendor_credit' || toolName === 'create_standalone_bill') {
        const isCredit = toolName === 'create_vendor_credit';
        const v = vendors.find(vv => (vv.name||'').toLowerCase().includes((input.vendor_name||'').toLowerCase()));
        if (!v) return {error: 'Vendor not found: '+input.vendor_name};
        const job = findJob(input.job_id);
        if (!job) return {error: 'Job not found: '+input.job_id};
        const amt = Number(input.amount);
        if (!isFinite(amt) || amt <= 0) return {error: 'amount must be a positive number'};
        const _lockErr2=_brainLockCheck(input.date||input.credit_date||new Date().toISOString().split('T')[0]);
        if (_lockErr2) return {error: _lockErr2};
        // Duplicate-cost guard. A standalone bill ADDS its amount to job cost on top
        // of the line items. When the job already has a PO for this vendor, a second
        // (or third) vendor invoice almost always covers items that are -- or should
        // be -- line items on that PO, so a standalone entry double-counts the cost.
        // This is the recurring McHenry-style problem Maureen reported Jul 23 2026.
        if (toolName === 'create_standalone_bill' && input.force_standalone !== true) {
          const _dupPO = _genPOsForJob(job).find(p => p.vendor && p.vendor.id === v.id && (p.items||[]).reduce((s2,i2)=>s2+((i2.unitCost||0)*(Number(i2.qtyOrdered)||0)),0) > 0);
          if (_dupPO) return {error: 'BLOCKED to prevent a double-count: '+job.name+' already has a PO for '+v.name+' ('+_dupPO.docNum+'). If this invoice covers items already on the job, record it against the PO instead: record_bill_against_po (add the invoice number via vendor_invoice_num), then mark_bill_paid when paid. If the invoice is for NEW items not on the job yet, add them as line items first so they flow through the PO. Only if this is a true extra charge with no PO behind it, retry with force_standalone: true.'};
        }
        const id = (isCredit?'VC-':'SB-') + Math.random().toString(36).slice(2,10);
        const dateStr = input.credit_date || input.bill_date || new Date().toISOString().split('T')[0];
        const content = {
          vendorId: v.id, vendorName: v.name,
          jobId: job.id, jobName: job.name,
          amount: amt, creditDate: dateStr,
          refNumber: input.ref_number || '', memo: input.memo || '',
          fileUrl: input.file_url || '', fileName: input.file_url ? (input.file_url.split('/').pop()||'') : '',
          uploadDate: input.file_url ? new Date().toISOString() : '',
          paid: false, payDate: '', checkNum: '',
          createdAt: new Date().toISOString()
        };
        addSop({id, title: (isCredit?'Credit ':'Bill ')+v.name+' '+job.name+' $'+amt.toFixed(2), cat: isCredit?'VendorCredit':'StandaloneBill', icon:'receipt', content: JSON.stringify(content), custom:true});
        return {success: true, message: 'Created '+(isCredit?'vendor credit':'standalone bill')+' '+id+': '+v.name+' / '+job.name+' / $'+amt.toFixed(2)};
      }
      if (toolName === 'update_vendor_credit') {
        let sop = null;
        if (input.sop_id) sop = (customSops||[]).find(s => s.id === input.sop_id);
        if (!sop && (input.vendor_name || input.job_id)) {
          const candidates = (customSops||[]).filter(s => s.cat==='VendorCredit' || s.cat==='StandaloneBill').map(s => {
            let d = {}; try { d = JSON.parse(s.content||'{}'); } catch {}
            return {sop: s, d};
          });
          let filtered = candidates;
          if (input.vendor_name) { const q = input.vendor_name.toLowerCase(); filtered = filtered.filter(x => (x.d.vendorName||'').toLowerCase().includes(q)); }
          if (input.job_id) { const job = findJob(input.job_id); if (job) filtered = filtered.filter(x => x.d.jobId === job.id); }
          if (filtered.length === 0) return {error: 'No matching credit/bill found'};
          if (filtered.length > 1) return {error: filtered.length+' matches -- provide sop_id to disambiguate. Candidates: '+filtered.map(x=>x.sop.id+' ($'+x.d.amount+')').join(', ')};
          sop = filtered[0].sop;
        }
        if (!sop) return {error: 'Credit/bill not found. Provide sop_id or vendor_name + job_id.'};
        let d = {}; try { d = JSON.parse(sop.content||'{}'); } catch {}
        const u = input.updates || {};
        if (typeof u.amount === 'number') d.amount = u.amount;
        if (typeof u.ref_number === 'string') d.refNumber = u.ref_number;
        if (typeof u.memo === 'string') d.memo = u.memo;
        if (typeof u.credit_date === 'string') d.creditDate = u.credit_date;
        if (typeof u.paid === 'boolean') d.paid = u.paid;
        if (typeof u.pay_date === 'string') d.payDate = u.pay_date;
        if (typeof u.check_num === 'string') d.checkNum = u.check_num;
        if (typeof u.in_line_items === 'boolean' && sop.cat === 'StandaloneBill') { if (u.in_line_items) d.inLineItems = true; else delete d.inLineItems; }
        addSop({...sop, content: JSON.stringify(d)});
        return {success: true, message: 'Updated '+sop.id+': '+Object.keys(u).join(', ')};
      }
      if (toolName === 'delete_vendor_credit') {
        let sop = null;
        if (input.sop_id) sop = (customSops||[]).find(s => s.id === input.sop_id);
        if (!sop && (input.vendor_name || input.job_id || input.amount)) {
          const candidates = (customSops||[]).filter(s => s.cat==='VendorCredit' || s.cat==='StandaloneBill').map(s => {
            let d = {}; try { d = JSON.parse(s.content||'{}'); } catch {}
            return {sop: s, d};
          });
          let filtered = candidates;
          if (input.vendor_name) { const q = input.vendor_name.toLowerCase(); filtered = filtered.filter(x => (x.d.vendorName||'').toLowerCase().includes(q)); }
          if (input.job_id) { const job = findJob(input.job_id); if (job) filtered = filtered.filter(x => x.d.jobId === job.id); }
          if (typeof input.amount === 'number') filtered = filtered.filter(x => Math.abs(Number(x.d.amount) - input.amount) < 0.01);
          if (filtered.length === 0) return {error: 'No matching credit/bill found'};
          if (filtered.length > 1) return {error: filtered.length+' matches -- provide sop_id. Candidates: '+filtered.map(x=>x.sop.id+' ($'+x.d.amount+')').join(', ')};
          sop = filtered[0].sop;
        }
        if (!sop) return {error: 'Credit/bill not found.'};
        deleteSop(sop.id);
        return {success: true, message: 'Deleted '+sop.id};
      }
      if (toolName === 'list_vendor_credits') {
        const kind = (input.kind||'all').toLowerCase();
        let records = (customSops||[]).filter(s => {
          if (kind === 'credit') return s.cat === 'VendorCredit';
          if (kind === 'standalone_bill') return s.cat === 'StandaloneBill';
          return s.cat === 'VendorCredit' || s.cat === 'StandaloneBill';
        }).map(s => { let d = {}; try { d = JSON.parse(s.content||'{}'); } catch {} return {sop: s, d}; });
        if (input.vendor_name) { const q = input.vendor_name.toLowerCase(); records = records.filter(x => (x.d.vendorName||'').toLowerCase().includes(q)); }
        if (input.job_id) { const job = findJob(input.job_id); if (job) records = records.filter(x => x.d.jobId === job.id); }
        const ap = (input.applied_status||'all').toLowerCase();
        if (ap === 'applied') records = records.filter(x => x.d.appliedToBill);
        else if (ap === 'unapplied') records = records.filter(x => !x.d.appliedToBill);
        records.sort((a,b) => (b.d.amount||0) - (a.d.amount||0));
        const limit = Math.min(input.limit||25, records.length);
        let msg = '**'+records.length+' '+(kind==='all'?'credits & standalone bills':kind)+' matching**\n\n';
        msg += '| # | ID | Kind | Vendor | Job | Amount | Left | Date | Ref | Applied to | Paid |\n| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |\n';
        const _left = (x) => x.sop.cat !== 'VendorCredit' ? '--' : '$' + Math.max(0, (Number(x.d.amount)||0) - Math.max(0, Number(x.d.appliedAmount)||0)).toFixed(2);
        records.slice(0,limit).forEach((x,i) => {
          msg += '| '+(i+1)+' | '+x.sop.id+' | '+(x.sop.cat==='VendorCredit'?'credit':'bill')+' | '+(x.d.vendorName||'--')+' | '+(x.d.jobName||'--')+' | $'+Number(x.d.amount||0).toFixed(2)+' | '+_left(x)+' | '+(x.d.creditDate||'--')+' | '+(x.d.refNumber||'--')+' | '+(x.d.appliedToBill||'--')+' | '+(x.d.paid?'yes':'no')+' |\n';
        });
        if (records.length > limit) msg += '\n... and '+(records.length-limit)+' more.';
        return {success: true, message: msg};
      }
      if (toolName === 'apply_credit_to_bill') {
        const sop = (customSops||[]).find(s => s.id === input.credit_sop_id);
        if (!sop || sop.cat !== 'VendorCredit') return {error: 'Credit not found: '+input.credit_sop_id};
        const bill = _findBill(input.bill_doc_num);
        if (!bill) return {error: 'Bill not found: '+input.bill_doc_num};
        if (bill._isDeleted) return {error: 'Cannot apply credit to a deleted bill. Restore the bill first.'};
        let d = {}; try { d = JSON.parse(sop.content||'{}'); } catch {}
        const _left = Math.max(0, Math.round(((Number(d.amount)||0) - Math.max(0, Number(d.appliedAmount)||0)) * 100) / 100);
        if (d.void === true) return {error: 'Credit '+sop.id+' is void.'};
        if (d.paid === true || _left <= 0.005) return {error: 'Credit '+sop.id+' is already used up.'};
        if (bill._standaloneKind === 'VendorCredit') return {error: bill.billDocNum+' is a credit, not a bill.'};
        if (bill.paid) return {error: 'Bill '+bill.billDocNum+' is already paid.'};
        if (d.vendorId && bill.vendorId && d.vendorId !== bill.vendorId) return {error: 'Credit '+sop.id+' is from '+(d.vendorName||'another vendor')+' but bill '+bill.billDocNum+' is from '+bill.vendorName+'. A credit can only go against the same vendor\'s bills.'};
        d.appliedToBill = bill.billDocNum;
        d.appliedDate = new Date().toISOString().split('T')[0];
        addSop({...sop, content: JSON.stringify(d)});
        return {success: true, message: 'Reserved credit '+sop.id+' ($'+_left.toFixed(2)+' left) for bill '+bill.billDocNum+' ('+bill.vendorName+'). Nothing is paid yet. When that bill is paid in Documents >> Vendor Bills (Print Batch Check, Mark Paid, or its Pay button), the Apply Credits window opens with this credit ticked, the payment is the bill less the credit, and the credit prints on the check stub.'};
      }
      if (toolName === 'find_unmatched_credits') {
        let records = (customSops||[]).filter(s => s.cat === 'VendorCredit').map(s => { let d = {}; try { d = JSON.parse(s.content||'{}'); } catch {} return {sop:s, d}; });
        const _leftOf = (x) => Math.max(0, Math.round(((Number(x.d.amount)||0) - Math.max(0, Number(x.d.appliedAmount)||0)) * 100) / 100);
        records = records.filter(x => !x.d.appliedToBill && x.d.paid !== true && x.d.void !== true && _leftOf(x) > 0.005);
        if (input.vendor_name) { const q = input.vendor_name.toLowerCase(); records = records.filter(x => (x.d.vendorName||'').toLowerCase().includes(q)); }
        if (input.job_id) { const job = findJob(input.job_id); if (job) records = records.filter(x => x.d.jobId === job.id); }
        records.sort((a,b) => _leftOf(b) - _leftOf(a));
        const total = records.reduce((s,x) => s + _leftOf(x), 0);
        let msg = '**'+records.length+' unapplied vendor credit'+(records.length===1?'':'s')+'**\n\nTotal unapplied: $'+total.toFixed(2)+'\n\n';
        msg += '| # | ID | Vendor | Job | Amount | Left | Date | Ref |\n| --- | --- | --- | --- | --- | --- | --- | --- |\n';
        records.forEach((x,i) => { msg += '| '+(i+1)+' | '+x.sop.id+' | '+(x.d.vendorName||'--')+' | '+(x.d.jobName||'--')+' | $'+Number(x.d.amount||0).toFixed(2)+' | $'+_leftOf(x).toFixed(2)+' | '+(x.d.creditDate||'--')+' | '+(x.d.refNumber||'--')+' |\n'; });
        return {success: true, message: msg};
      }

      // ==============================================================
      // PURCHASE ORDERS (6 tools, May 21 2026)
      // ==============================================================
      // PO and Invoice tools reuse the helpers defined at the top of the vendor-bills
      // block above: _genPOsForJob, _stableNumBrain, _getDocStatusesBrain, _setDocStatusBrain.
      const _formatDateAge = (dateStr) => {
        if (!dateStr) return '--';
        const d = new Date(dateStr);
        if (isNaN(d.getTime())) return '--';
        const days = Math.floor((Date.now() - d.getTime()) / 86400000);
        if (days < 1) return 'today';
        if (days === 1) return '1 day ago';
        return days + ' days ago';
      };
      const _buildAllPOs = () => {
        const ds = _getDocStatusesBrain();
        const out = [];
        jobs.forEach(job => {
          const pos = _genPOsForJob(job);
          pos.forEach(po => {
            const status = ds[po.docNum] || 'new';
            const poDate = po.items?.[0]?.poDate || job.createdDate || '';
            out.push({ ...po, status, poDate, jobId: job.id, jobName: job.name });
          });
        });
        return out;
      };
      if (toolName === 'list_pos') {
        let pos = _buildAllPOs();
        if (input.job_id) { const job = findJob(input.job_id); if (!job) return {error:'Job not found: '+input.job_id}; pos = pos.filter(p => p.jobId === job.id); }
        if (input.vendor_name) { const q = input.vendor_name.toLowerCase(); pos = pos.filter(p => (p.vendor?.name||'').toLowerCase().includes(q)); }
        const status = (input.status||'all').toLowerCase();
        if (status !== 'all') pos = pos.filter(p => (p.status||'new').toLowerCase() === status);
        if (typeof input.older_than_days === 'number') {
          const cutoff = Date.now() - input.older_than_days * 86400000;
          pos = pos.filter(p => { const d = new Date(p.poDate); return !isNaN(d.getTime()) && d.getTime() < cutoff; });
        }
        pos.sort((a,b) => (a.poDate||'').localeCompare(b.poDate||''));
        const limit = Math.min(input.limit||30, pos.length);
        const total = pos.reduce((s,p) => s + (p.total||0), 0);
        let msg = '**Purchase Orders ('+pos.length+' matching, status='+status+')**\n\nTotal cost across matches: $'+total.toFixed(2)+'\n\n';
        msg += '| # | PO | Vendor | Job | Items | Total | Status | Age | Ship To |\n| --- | --- | --- | --- | --- | --- | --- | --- | --- |\n';
        pos.slice(0,limit).forEach((p,i) => {
          const ship = p.shipTo ? (p.shipTo.split('\n')[0].slice(0,30)+(p.shipTo.length>30?'...':'')) : '--';
          msg += '| '+(i+1)+' | '+p.docNum+' | '+(p.vendor?.name||'--')+' | '+p.jobName+' | '+(p.items?.length||0)+' | $'+(p.total||0).toFixed(2)+' | '+p.status+' | '+_formatDateAge(p.poDate)+' | '+ship+' |\n';
        });
        if (pos.length > limit) msg += '\n... and '+(pos.length-limit)+' more.';
        return {success:true, message: msg};
      }
      if (toolName === 'get_po') {
        const all = _buildAllPOs();
        const po = all.find(p => (p.docNum||'').toLowerCase() === String(input.po_doc_num||'').toLowerCase());
        if (!po) return {error:'PO not found: '+input.po_doc_num};
        let msg = '**'+po.docNum+'**\n\n';
        msg += '- Vendor: '+(po.vendor?.name||'--')+'\n- Job: '+po.jobName+' ('+po.jobId+')\n- Status: '+po.status+'\n- PO Date: '+(po.poDate||'--')+'\n- Total: $'+(po.total||0).toFixed(2)+'\n- Items: '+(po.items?.length||0);
        if (po.shipTo) msg += '\n- Ship To: '+po.shipTo;
        if (po.items && po.items.length) {
          msg += '\n\n**Line items:**\n| Description | Qty Ord | Qty Recv | Unit Cost | Line Total | Status |\n| --- | --- | --- | --- | --- | --- |\n';
          po.items.forEach(it => {
            const lt = (it.unitCost||0)*it.qtyOrdered;
            const st = it.qtyReceived >= it.qtyOrdered ? 'complete' : it.qtyReceived > 0 ? 'partial' : 'ordered';
            msg += '| '+(it.description||'--')+' | '+it.qtyOrdered+' | '+it.qtyReceived+' | $'+(it.unitCost||0).toFixed(2)+' | $'+lt.toFixed(2)+' | '+st+' |\n';
          });
        }
        const billDocNum = 'BILL-' + po.docNum.replace('PO-','');
        const ds = _getDocStatusesBrain();
        const billData = typeof ds[billDocNum] === 'object' ? ds[billDocNum] : {};
        if (billData && Object.keys(billData).length) {
          msg += '\n**Associated bill ('+billDocNum+'):** status='+(billData.status||(billData.paid?'paid':'unpaid'))+(billData.vendorInvNum?', vendor inv #'+billData.vendorInvNum:'')+(billData.deleted?' [DELETED]':'');
        }
        return {success:true, message: msg};
      }
      if (toolName === 'update_po_status') {
        const all = _buildAllPOs();
        const po = all.find(p => (p.docNum||'').toLowerCase() === String(input.po_doc_num||'').toLowerCase());
        if (!po) return {error:'PO not found: '+input.po_doc_num};
        const valid = ['new','drafted','sent','approved'];
        const newStatus = String(input.status||'').toLowerCase();
        if (!valid.includes(newStatus)) return {error:'Invalid status: '+input.status+'. Must be one of: '+valid.join(', ')};
        await _setDocStatusBrain(po.docNum, newStatus);
        return {success:true, message:'PO '+po.docNum+' status: '+po.status+' >> '+newStatus};
      }
      if (toolName === 'mark_items_received') {
        let targets = [];
        const today = input.delivery_date || new Date().toISOString().split('T')[0];
        // Detect the "legacy/job-only" call shape: only job_id provided, no narrower
        // targeting. In that case preserve the prior tool's side effect of bumping
        // job.phase to Delivered after all items are marked received. Item-level or
        // PO-level calls do NOT touch phase.
        const isJobLevelOnly = !!input.job_id && !input.po_doc_num && !input.item_description && !input.item_id && typeof input.quantity !== 'number';
        let parentJob = null;
        if (input.item_id) {
          const it = lineItems.find(i => i.id === input.item_id);
          if (!it) return {error:'Item not found: '+input.item_id};
          targets = [it];
        } else if (input.po_doc_num) {
          const all = _buildAllPOs();
          const po = all.find(p => (p.docNum||'').toLowerCase() === String(input.po_doc_num).toLowerCase());
          if (!po) return {error:'PO not found: '+input.po_doc_num};
          targets = po.items || [];
          if (input.item_description) { const q = input.item_description.toLowerCase(); targets = targets.filter(it => (it.description||'').toLowerCase().includes(q)); }
        } else if (input.job_id) {
          const job = findJob(input.job_id);
          if (!job) return {error:'Job not found: '+input.job_id};
          parentJob = job;
          targets = getJobItems(job.id);
          if (input.item_description) { const q = input.item_description.toLowerCase(); targets = targets.filter(it => (it.description||'').toLowerCase().includes(q)); }
        } else {
          return {error:'Provide item_id, po_doc_num, or job_id'};
        }
        if (targets.length === 0) return {error:'No items matched the filter'};
        if (typeof input.quantity === 'number' && targets.length > 1) return {error:targets.length+' items matched but a single quantity was given. Provide item_id, or omit quantity to mark all matched items fully received.'};
        let updated = 0;
        targets.forEach(it => {
          const remaining = (it.qtyOrdered||0) - (it.qtyReceived||0);
          if (remaining <= 0) return;
          let qty;
          if (typeof input.quantity === 'number') qty = Math.min(input.quantity, remaining);
          else qty = remaining;
          const newRecv = (it.qtyReceived||0) + qty;
          updateLineItem(it.id, { qtyReceived: newRecv, deliveryDate: today });
          updated++;
        });
        let phaseMsg = '';
        if (isJobLevelOnly && parentJob) {
          updateJob(parentJob.id, { phase: 'Delivered' });
          phaseMsg = ' Phase >> Delivered.';
        }
        return {success:true, message:'Marked '+updated+' item'+(updated===1?'':'s')+' received'+(typeof input.quantity==='number'?(' (qty '+input.quantity+' each)'):' (fully)')+' on '+today+'.'+phaseMsg};
      }
      if (toolName === 'create_po_from_quote') {
        const job = findJob(input.job_id);
        if (!job) return {error:'Job not found: '+input.job_id};
        const quoteDocNum = _stableNumBrain('QT-', job.id, job.customer);
        const ds = _getDocStatusesBrain();
        const quoteStatus = ds[quoteDocNum];
        if (quoteStatus !== 'approved' && quoteStatus !== 'sent') {
          return {error:'Quote '+quoteDocNum+' is not approved or sent (status: '+(quoteStatus||'new')+'). Approve or send the quote first using update_po_status on the quote docNum, or via the UI.'};
        }
        const pos = _genPOsForJob(job);
        if (pos.length === 0) return {error:'No line items on this job -- nothing to PO'};
        let drafted = 0;
        const promoted = [];
        for (const po of pos) {
          const cur = ds[po.docNum];
          if (cur === 'drafted' || cur === 'sent' || cur === 'approved') continue;
          await _setDocStatusBrain(po.docNum, 'drafted');
          drafted++;
          promoted.push(po.docNum+' ('+(po.vendor?.name||'?')+', $'+(po.total||0).toFixed(2)+')');
        }
        if (drafted === 0) return {success:true, message:'All '+pos.length+' POs on '+job.name+' are already drafted/sent/approved'};
        return {success:true, message:'Drafted '+drafted+' PO'+(drafted===1?'':'s')+' on '+job.name+':\n- '+promoted.join('\n- ')};
      }
      if (toolName === 'find_pos_awaiting_action') {
        const cutoffDays = typeof input.older_than_days === 'number' ? input.older_than_days : 7;
        const cutoff = Date.now() - cutoffDays * 86400000;
        const stuck = String(input.stuck_in_status||'').toLowerCase();
        let pos = _buildAllPOs().filter(p => {
          const status = (p.status||'new').toLowerCase();
          if (stuck && status !== stuck) return false;
          if (!stuck && !['new','drafted','sent'].includes(status)) return false;
          const d = new Date(p.poDate);
          if (isNaN(d.getTime())) return false;
          return d.getTime() < cutoff;
        });
        pos.sort((a,b) => (a.poDate||'').localeCompare(b.poDate||''));
        let msg = '**'+pos.length+' PO'+(pos.length===1?'':'s')+' awaiting action**\n\nFilter: '+(stuck||'any of new/drafted/sent')+', older than '+cutoffDays+' days\n\n';
        if (pos.length === 0) { msg += 'All POs are moving along nicely.'; return {success:true, message: msg}; }
        msg += '| # | PO | Vendor | Job | Status | Total | Age |\n| --- | --- | --- | --- | --- | --- | --- |\n';
        pos.slice(0,50).forEach((p,i) => {
          msg += '| '+(i+1)+' | '+p.docNum+' | '+(p.vendor?.name||'--')+' | '+p.jobName+' | '+p.status+' | $'+(p.total||0).toFixed(2)+' | '+_formatDateAge(p.poDate)+' |\n';
        });
        if (pos.length > 50) msg += '\n... and '+(pos.length-50)+' more.';
        return {success:true, message: msg};
      }

      // ==============================================================
      // CUSTOMER INVOICES (7 tools, May 21 2026)
      // ==============================================================
      // Local genInvoice equivalent so the Brain doesn't depend on DocumentsPage scope.
      const _genInvoiceForJob = (job, full) => {
        const allItems = getJobItems(job.id);
        const _svc = i => { const m = (i.modelNumber||'').trim(); return /instal|labor|assembl/i.test(i.description||'') && (m==='' || /^(instal|labor|assembl|union|setup)/i.test(m)); };
        const _allRecv = allItems.filter(i => !_svc(i)).every(i => (i.qtyReceived||0) >= (i.qtyOrdered||0));
        const _iq = i => _svc(i) ? Math.max((_allRecv ? (i.qtyOrdered||0) : (i.qtyReceived||0)) - (i.qtyInvoiced||0), 0) : ((i.qtyReceived||0) - (i.qtyInvoiced||0));
        const items = full
          ? allItems.filter(i => (i.qtyOrdered||0) > 0)
          : allItems.filter(i => _iq(i) > 0);
        const isPartial = !full && allItems.some(i => !_svc(i) && (i.qtyOrdered||0) > (i.qtyReceived||0));
        return {
          customer: customers.find(c => c.id === job.customer),
          items: items.map(i => ({
            ...i,
            displayQty: full ? (i.qtyOrdered||0) : _iq(i),
            displayPrice: i.unitPrice||0
          })),
          total: items.reduce((s,i) => s + (i.unitPrice||0) * (full ? (i.qtyOrdered||0) : _iq(i)), 0),
          job,
          docNum: _stableNumBrain('INV-', job.id, job.customer),
          isPartial,
          isFull: !!full
        };
      };
      if (toolName === 'list_invoices') {
        const ds = _getDocStatusesBrain();
        const aging = brainInvoiceAging(jobs, lineItems, customSops);
        let rows = jobs.map(job => {
          const items = getJobItems(job.id);
          if (items.length === 0) return null;
          const fullTotal = items.reduce((s,i) => s + (i.unitPrice||0)*(i.qtyOrdered||0), 0);
          const invoicedTotal = items.reduce((s,i) => s + (i.unitPrice||0)*(i.qtyInvoiced||0), 0);
          const isFullyInvoiced = items.length > 0 && items.every(i => (i.qtyInvoiced||0) >= (i.qtyOrdered||0));
          const hasInvoiced = items.some(i => (i.qtyInvoiced||0) > 0);
          const docNum = _stableNumBrain('INV-', job.id, job.customer);
          const docStatus = ds[docNum] || 'new';
          const customer = customers.find(c => c.id === job.customer);
          // The job's oldest unpaid invoice decides; open rows come most overdue first.
          const oldest = aging.open.find(r => r.job.id === job.id);
          const due = oldest ? oldest.dueDate : '';
          const overdue = !!oldest && oldest.daysOverdue > 0;
          return { job, items, docNum, docStatus, customer, fullTotal, invoicedTotal, isFullyInvoiced, hasInvoiced, overdue, due, paymentStatus: job.paymentStatus||'unpaid', terms: job.terms||'Net 30' };
        }).filter(Boolean);
        if (input.customer_name) { const q = input.customer_name.toLowerCase(); rows = rows.filter(r => (r.customer?.name||'').toLowerCase().includes(q)); }
        if (input.job_id) { const job = findJob(input.job_id); if (job) rows = rows.filter(r => r.job.id === job.id); else return {error:'Job not found: '+input.job_id}; }
        const status = String(input.status||'unpaid').toLowerCase();
        if (status === 'unpaid') rows = rows.filter(r => r.hasInvoiced && r.paymentStatus !== 'paid');
        else if (status === 'paid') rows = rows.filter(r => r.paymentStatus === 'paid');
        else if (status === 'partial') rows = rows.filter(r => r.paymentStatus === 'partial');
        else if (status === 'overdue') rows = rows.filter(r => r.overdue);
        else if (status === 'sent') rows = rows.filter(r => r.docStatus === 'sent');
        else if (status === 'drafted') rows = rows.filter(r => r.docStatus === 'drafted');
        // 'all' = keep all
        rows.sort((a,b) => (b.invoicedTotal||0) - (a.invoicedTotal||0));
        const limit = Math.min(input.limit||30, rows.length);
        const totalUnpaid = rows.reduce((s,r) => r.paymentStatus !== 'paid' ? s + r.invoicedTotal : s, 0);
        let msg = '**'+rows.length+' invoice'+(rows.length===1?'':'s')+' (status='+status+')**\n\nUnpaid total in this view: $'+totalUnpaid.toFixed(2)+'\n\n';
        msg += '| # | INV | Customer | Job | Invoiced | Order Total | Doc Status | Payment | Terms | Overdue |\n| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |\n';
        rows.slice(0,limit).forEach((r,i) => {
          msg += '| '+(i+1)+' | '+r.docNum+' | '+(r.customer?.name||'--')+' | '+r.job.name+' | $'+r.invoicedTotal.toFixed(2)+' | $'+r.fullTotal.toFixed(2)+' | '+r.docStatus+' | '+r.paymentStatus+' | '+r.terms+' | '+(r.overdue?'yes':'no')+(r.due?', due '+r.due:'')+' |\n';
        });
        if (rows.length > limit) msg += '\n... and '+(rows.length-limit)+' more.';
        return {success:true, message: msg};
      }
      if (toolName === 'generate_invoice') {
        const job = findJob(input.job_id);
        if (!job) return {error:'Job not found: '+input.job_id};
        const mode = String(input.mode||'partial').toLowerCase();
        const validModes = ['partial','full','advance','proforma','credit_memo'];
        if (!validModes.includes(mode)) return {error:'Invalid mode: '+mode+'. Must be one of: '+validModes.join(', ')};
        const items = getJobItems(job.id);
        if (items.length === 0) return {error:'No line items on this job'};
        const full = (mode === 'full' || mode === 'advance' || mode === 'proforma' || mode === 'credit_memo');
        const inv = _genInvoiceForJob(job, full);
        if (mode === 'partial' && inv.items.length === 0) return {error:'No items ready to invoice (no qtyReceived > qtyInvoiced delta). Use mode=advance for prepay scenarios, or mark items received first.'};
        if (inv.total <= 0 && mode !== 'credit_memo') return {error:'Invoice total is $0 -- nothing to invoice'};
        await _setDocStatusBrain(inv.docNum, 'drafted');
        const shouldMark = (typeof input.mark_qty_invoiced === 'boolean')
          ? input.mark_qty_invoiced
          : (mode === 'advance');
        let bumped = 0;
        if (shouldMark) {
          inv.items.forEach(it => {
            const real = items.find(x => x.id === it.id);
            if (!real) return;
            const newQI = Math.min(real.qtyOrdered||0, (real.qtyInvoiced||0) + (it.displayQty||0));
            if (newQI !== real.qtyInvoiced) {
              updateLineItem(real.id, { qtyInvoiced: newQI });
              bumped++;
            }
          });
        }
        const label = mode === 'partial' ? 'Partial' : mode === 'full' ? 'Full' : mode === 'advance' ? 'Advance' : mode === 'proforma' ? 'ProForma' : 'Credit Memo';
        let msg = '**'+label+' invoice drafted: '+inv.docNum+'**\n\n';
        msg += '- Job: '+job.name+'\n- Customer: '+(inv.customer?.name||'--')+'\n- Total: $'+inv.total.toFixed(2)+'\n- Line items in invoice: '+inv.items.length+'\n- Doc status set to: drafted';
        if (bumped > 0) msg += '\n- Bumped qtyInvoiced on '+bumped+' line item'+(bumped===1?'':'s');
        if (mode === 'advance') msg += '\n\nNote: this is an ADVANCE invoice. Items have not yet shipped. The customer is being billed up front.';
        if (mode === 'proforma') msg += '\n\nNote: this is a PROFORMA invoice (for approval only -- not a real bill). qtyInvoiced was not changed.';
        if (mode === 'credit_memo') msg += '\n\nNote: this is a CREDIT MEMO -- it should reduce the customer balance, not add to it.';
        return {success:true, message: msg};
      }
      if (toolName === 'mark_all_invoiced_for_job') {
        const job = findJob(input.job_id);
        if (!job) return {error:'Job not found: '+input.job_id};
        const items = getJobItems(job.id);
        if (items.length === 0) return {error:'No line items on this job'};
        let bumped = 0;
        items.forEach(it => {
          if ((it.qtyInvoiced||0) < (it.qtyOrdered||0)) {
            updateLineItem(it.id, { qtyInvoiced: it.qtyOrdered });
            bumped++;
          }
        });
        return {success:true, message:'Marked '+bumped+' item'+(bumped===1?'':'s')+' as fully invoiced on '+job.name+' (total items: '+items.length+')'};
      }
      if (toolName === 'send_invoice_email') {
        const job = findJob(input.job_id);
        if (!job) return {error:'Job not found: '+input.job_id};
        const customer = customers.find(c => c.id === job.customer);
        if (!customer) return {error:'Customer not found for job: '+job.name};
        const to = customer.email || '';
        if (!to) return {error:'Customer '+(customer.name||'')+' has no email on file. Add one via update_customer, or pass a recipient explicitly.'};
        const items = getJobItems(job.id);
        const invoicedTotal = items.reduce((s,i) => s + (i.unitPrice||0)*(i.qtyInvoiced||0), 0);
        const docNum = _stableNumBrain('INV-', job.id, job.customer);
        const subject = 'Invoice '+docNum+' - '+job.name+' - Midwest Educational Furnishings';
        let body = 'Dear '+(customer.contact || customer.name || 'Customer')+',\n\nPlease find the invoice for '+job.name+' (Invoice #'+docNum+', Amount: '+(new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(invoicedTotal))+').\n\nTerms: '+(job.terms||'Net 30')+'\n';
        if (input.custom_message) body += '\n'+input.custom_message+'\n';
        body += '\nThank you for your business.\n\nBlessings,\nMidwest Educational Furnishings\n(847) 847-1865';
        if (typeof setPendingBrainEmail === 'function') {
          setPendingBrainEmail({
            to, from: input.from_email || '', subject, body, toLabel: customer.name || customer.contact || to
          });
          return {success:true, message:'Drafted email to '+to+' for invoice '+docNum+' ('+(new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(invoicedTotal))+'). Review and edit it in the pending email panel below, then click Send.'};
        }
        return {error:'Email staging is unavailable in this context.'};
      }
      if (toolName === 'record_payment') {
        const job = findJob(input.job_id);
        if (!job) return {error:'Job not found: '+input.job_id};
        const amount = Number(input.amount);
        if (!isFinite(amount) || amount <= 0) return {error:'amount must be a positive number'};
        const items = getJobItems(job.id);
        const invoicedTotal = items.reduce((s,i) => s + (i.unitPrice||0)*(i.qtyInvoiced||0), 0);
        const today = input.pay_date || new Date().toISOString().split('T')[0];
        const newStatus = amount + 0.005 >= invoicedTotal && invoicedTotal > 0 ? 'paid' : 'partial';
        updateJob(job.id, { paymentStatus: newStatus });
        const invDocNum = _stableNumBrain('INV-', job.id, job.customer);
        // Log the payment as a docStatuses entry keyed PAY-<docNum>-<timestamp> for audit trail.
        const payId = 'PAY-'+invDocNum+'-'+Date.now();
        await _setDocStatusBrain(payId, {
          jobId: job.id,
          customer: (customers.find(c => c.id === job.customer)||{}).name || '',
          jobName: job.name,
          amount,
          date: today,
          method: input.method || 'check',
          ref: input.reference || '',
          memo: input.memo || '',
          invoiceNum: invDocNum
        });
        const fmtMoney = n => new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(n);
        return {success:true, message:'Logged '+fmtMoney(amount)+' '+(input.method||'check')+' payment on '+job.name+' ('+invDocNum+'). Job payment status >> '+newStatus+'. Invoiced total: '+fmtMoney(invoicedTotal)+(input.reference?(', ref '+input.reference):'')};
      }
      if (toolName === 'find_overdue_invoices') {
        const minDays = typeof input.min_days_overdue === 'number' ? Math.max(1, input.min_days_overdue) : 1;
        const customerQ = (input.customer_name||'').toLowerCase();
        const custOf = job => customers.find(c => c.id === job.customer)?.name || '';
        const wanted = r => !customerQ || custOf(r.job).toLowerCase().includes(customerQ);
        const aging = brainInvoiceAging(jobs, lineItems, customSops);
        const rows = aging.overdue.filter(r => wanted(r) && r.daysOverdue >= minDays);
        const bucket = { '1-30':0, '31-60':0, '60+':0 };
        const bucketCount = { '1-30':0, '31-60':0, '60+':0 };
        rows.forEach(r => {
          const b = r.daysOverdue <= 30 ? '1-30' : r.daysOverdue <= 60 ? '31-60' : '60+';
          bucket[b] += r.open;
          bucketCount[b]++;
        });
        const grandTotal = rows.reduce((s,r) => s + r.open, 0);
        let msg = '**Overdue Invoices ('+rows.length+' total, $'+grandTotal.toFixed(2)+' outstanding)**\n\nAs of '+aging.today+'. Days are counted from each invoice\'s own due date.\n\n';
        msg += '**Aging buckets:**\n- 1-30 days: '+bucketCount['1-30']+' invoice(s), $'+bucket['1-30'].toFixed(2)+'\n- 31-60 days: '+bucketCount['31-60']+' invoice(s), $'+bucket['31-60'].toFixed(2)+'\n- 60+ days: '+bucketCount['60+']+' invoice(s), $'+bucket['60+'].toFixed(2)+'\n\n';
        if (rows.length === 0) msg += 'No overdue invoices.\n';
        else {
          msg += '**Details:**\n| # | Invoice | Customer | Job | Invoice Date | Due Date | Open Balance | Days Overdue |\n| --- | --- | --- | --- | --- | --- | --- | --- |\n';
          rows.slice(0,50).forEach((r,i) => {
            msg += '| '+(i+1)+' | '+r.invoiceNum+' | '+(custOf(r.job)||'--')+' | '+r.job.name+' | '+r.date+' | '+r.dueDate+' | $'+r.open.toFixed(2)+' | '+r.daysOverdue+' |\n';
          });
          if (rows.length > 50) msg += '\n... and '+(rows.length-50)+' more.\n';
        }
        const notDue = aging.open.filter(r => wanted(r) && r.daysOverdue <= 0);
        if (notDue.length) msg += '\n**Not due yet:** '+notDue.length+' open invoice(s), $'+notDue.reduce((s,r) => s + r.open, 0).toFixed(2)+'. The next one is due '+notDue[0].dueDate+'.\n';
        const unaged = aging.unaged.filter(wanted);
        if (unaged.length) msg += '\n**Not aged, please check:**\n'+unaged.map(u => '- '+u.job.name+' ('+(custOf(u.job)||'--')+'): '+u.reason).join('\n')+'\n';
        return {success:true, message: msg};
      }
      if (toolName === 'generate_payment_reminder_email') {
        const job = findJob(input.job_id);
        if (!job) return {error:'Job not found: '+input.job_id};
        const customer = customers.find(c => c.id === job.customer);
        if (!customer) return {error:'Customer not found for job: '+job.name};
        const to = customer.email || '';
        if (!to) return {error:'Customer '+(customer.name||'')+' has no email on file.'};
        // The job's oldest unpaid invoice, with its own number, balance and due date.
        const jobOpen = brainInvoiceAging([job], lineItems, customSops).open;
        if (!jobOpen.length) return {error:'No unpaid invoice with an invoice date is on file for '+job.name+', so no reminder was drafted. Check its invoices and payments in Documents >> Invoices first.'};
        const invoicedTotal = jobOpen[0].open;
        const docNum = jobOpen[0].invoiceNum;
        const daysOverdue = Math.max(0, jobOpen[0].daysOverdue);
        const dueText = jobOpen[0].dueDate;
        const tone = String(input.tone||'warm').toLowerCase();
        if (daysOverdue === 0 && (tone === 'final' || tone === 'firm')) return {error:'Invoice '+docNum+' for '+job.name+' is not past due. It is due '+dueText+', so no '+tone+' notice was drafted.'};
        const fmtMoney = n => new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(n);
        let subject, body;
        if (tone === 'final') {
          subject = 'FINAL NOTICE - Past Due Invoice '+docNum+' - Midwest Educational Furnishings';
          body = 'Dear '+(customer.contact || customer.name || 'Customer')+',\n\nThis is a final notice that invoice '+docNum+' for '+job.name+' in the amount of '+fmtMoney(invoicedTotal)+' is now '+daysOverdue+' days past due.\n\nTerms: '+(job.terms||'Net 30')+'\n\nWe ask that payment be remitted within the next five business days. Please contact us immediately if there is an issue with this invoice or you need to make alternative arrangements.\n\nBlessings,\nMidwest Educational Furnishings\n(847) 847-1865';
        } else if (tone === 'firm') {
          subject = 'Past Due - Invoice '+docNum+' - Midwest Educational Furnishings';
          body = 'Dear '+(customer.contact || customer.name || 'Customer')+',\n\nInvoice '+docNum+' for '+job.name+' in the amount of '+fmtMoney(invoicedTotal)+' is now '+daysOverdue+' days past due.\n\nTerms: '+(job.terms||'Net 30')+'\n\nWe would appreciate it if you could remit payment at your earliest opportunity. If you have any questions or concerns about this invoice, please reach out directly so we can resolve them quickly.\n\nBlessings,\nMidwest Educational Furnishings\n(847) 847-1865';
        } else {
          subject = 'Friendly Payment Reminder - Invoice '+docNum+' - Midwest Educational Furnishings';
          body = 'Dear '+(customer.contact || customer.name || 'Customer')+',\n\nThis is a friendly reminder that invoice '+docNum+' for '+job.name+' in the amount of '+fmtMoney(invoicedTotal)+' '+(daysOverdue>0?('was due '+dueText+' and is '+daysOverdue+' days past due'):('is due '+dueText))+'.\n\nTerms: '+(job.terms||'Net 30')+'\n\nIf payment has already been sent, please disregard this note. Otherwise, we appreciate you remitting at your earliest convenience.\n\nBlessings,\nMidwest Educational Furnishings\n(847) 847-1865';
        }
        if (typeof setPendingBrainEmail === 'function') {
          setPendingBrainEmail({
            to, from: input.from_email || '', subject, body, toLabel: customer.name || customer.contact || to
          });
          return {success:true, message:'Drafted '+tone+' reminder email to '+to+' for '+docNum+' ('+fmtMoney(invoicedTotal)+', '+(daysOverdue>0?daysOverdue+' days overdue':'not due until '+dueText)+').'+(jobOpen.length>1?' This job has '+(jobOpen.length-1)+' more unpaid invoice(s): '+jobOpen.slice(1).map(r=>r.invoiceNum+' due '+r.dueDate).join(', ')+'.':'')+' Review and edit it in the pending email panel below, then click Send.'};
        }
        return {error:'Email staging is unavailable in this context.'};
      }

      // ----------- FINANCIALS VENDOR BILLS (cat 'VendorBill', VB- ids): read-only -----------
      // Uses the module-scope helpers (parseVendorBills, billTotal, billPaidTotal, billBalance, billStatus)
      // so the Brain and the Financials page can never disagree on what a bill's status or balance is.
      if (toolName === 'list_financials_vendor_bills') {
        const vbStatus = String(input.status||'open').toLowerCase().trim();
        if (!['open','partial','paid','all'].includes(vbStatus)) return {error:'status must be one of: open, partial, paid, all'};
        const vbVendorQ = String(input.vendor||'').trim().toLowerCase();
        const vbFrom = /^\d{4}-\d{2}-\d{2}/.test(String(input.date_from||'')) ? String(input.date_from).slice(0,10) : '';
        const vbTo = /^\d{4}-\d{2}-\d{2}/.test(String(input.date_to||'')) ? String(input.date_to).slice(0,10) : '';
        const vbNow = new Date(); const vbToday = new Date(vbNow.getFullYear(), vbNow.getMonth(), vbNow.getDate()).getTime();
        const vbCell = s => String(s==null?'':s).replace(/\|/g,'/').replace(/\s+/g,' ').trim();
        const vbUsd = n => '$'+(Number(n)||0).toFixed(2);
        let vbRows = parseVendorBills(customSops).map(b => {
          const st = billStatus(b); const due = parseLocalDate(b.dueDate);
          const overdue = st!=='paid' && st!=='void' && !!due && due.getTime() < vbToday;
          return {b, st, total: billTotal(b), paid: billPaidTotal(b), balance: st==='void' ? 0 : billBalance(b), overdue};
        });
        if (vbStatus !== 'all') vbRows = vbRows.filter(x => x.st === vbStatus);
        if (vbVendorQ) vbRows = vbRows.filter(x => String(x.b.vendorName||'').toLowerCase().includes(vbVendorQ));
        if (vbFrom) vbRows = vbRows.filter(x => !!x.b.date && String(x.b.date).slice(0,10) >= vbFrom);
        if (vbTo) vbRows = vbRows.filter(x => !!x.b.date && String(x.b.date).slice(0,10) <= vbTo);
        vbRows.sort((x,y) => String(x.b.dueDate||x.b.date||'').localeCompare(String(y.b.dueDate||y.b.date||'')) || String(x.b.id).localeCompare(String(y.b.id)));
        const vbLimit = Math.min(Math.max(Number(input.limit)||25,1),200);
        const vbShown = vbRows.slice(0, vbLimit);
        const vbBalance = vbRows.reduce((s,x) => s+x.balance, 0);
        const vbOverdueN = vbRows.filter(x => x.overdue).length;
        let vbMsg = '**Financials Vendor Bills ('+vbRows.length+' matching, status='+vbStatus+')**\n\nBalance due: '+vbUsd(vbBalance)+' | Overdue: '+vbOverdueN+'\n\n';
        if (!vbShown.length) vbMsg += 'No vendor bills found.';
        else {
          vbMsg += '| # | Bill | Vendor | Ref | Bill Date | Due | Total | Paid | Balance | Status | Lines |\n| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |\n';
          vbMsg += vbShown.map((x,i) => {
            const lines = (Array.isArray(x.b.lines)?x.b.lines:[]).map(l => vbCell((l&&l.category)||'Uncategorized')+' '+vbUsd(l&&l.amount)).join('; ');
            return '| '+(i+1)+' | '+vbCell(x.b.id)+' | '+(vbCell(x.b.vendorName)||'--')+' | '+(vbCell(x.b.ref)||'--')+' | '+(vbCell(x.b.date)||'--')+' | '+(vbCell(x.b.dueDate)||'--')+(x.overdue?' (overdue)':'')+' | '+vbUsd(x.total)+' | '+vbUsd(x.paid)+' | '+vbUsd(x.balance)+' | '+x.st+' | '+(lines||'--')+' |';
          }).join('\n');
          if (vbRows.length > vbShown.length) vbMsg += '\n\n... and '+(vbRows.length-vbShown.length)+' more.';
          const vbPaid = vbShown.filter(x => Array.isArray(x.b.payments) && x.b.payments.length);
          if (vbPaid.length) vbMsg += '\n\nPayments:\n'+vbPaid.map(x => '- '+vbCell(x.b.id)+': '+x.b.payments.map(p => (vbCell(p&&p.date)||'--')+' '+vbUsd(p&&p.amount)+(p&&p.method?' '+vbCell(p.method):'')+(p&&p.ref?' #'+vbCell(p.ref):'')+(p&&p.txnId?' (bank txn '+vbCell(p.txnId)+(p.txnDescription?': '+vbCell(p.txnDescription):'')+')':'')).join('; ')).join('\n');
        }
        return {success:true, message:vbMsg, count:vbRows.length, balance_due:Math.round(vbBalance*100)/100, overdue_count:vbOverdueN};
      }
      // ----------- END FINANCIALS VENDOR BILLS -----------

      return{error:"Unknown tool: "+toolName};
    }catch(err){return{error:"Execution error: "+err.message}}
  };


  const buildContext = (query) => {
    const q = (query || "").toLowerCase();
    const memoryText = getMemoryText();
    const wantsSops = /sop|playbook|process|procedure|how.?to|training|workflow|step|guide|protocol|policy|onboard/i.test(q);
    const wantsItems = /item|line.?item|deliver|ship|receive|product|furniture|chair|desk|table|model|vendor.*order|what.*order|what.*deliver|po |purchase.?order|detail|breakdown|specific/i.test(q);
    const wantsFinancials = /financ|revenue|cost|margin|profit|loss|p&l|balance|expense|money|dollar|budget|invoice|payment|commission|paid|unpaid|overdue|ar |ap |receivable|payable/i.test(q);
    const today = new Date().toLocaleDateString("en-US", {weekday:"long",year:"numeric",month:"long",day:"numeric"});
    const totalRev = jobs.reduce((s,j)=>s+getJobFinancials(j.id).totalRevenue,0);
    const totalCost = jobs.reduce((s,j)=>s+getJobFinancials(j.id).totalCost,0);
    // Vendor bills entered on the Financials page (cat 'VendorBill'): one compact line, via the module-scope helpers.
    const vbAll = parseVendorBills(customSops);
    const vbOpen = vbAll.filter(b=>{const st=billStatus(b);return st==='open'||st==='partial'});
    const vbTodayMs = (()=>{const n=new Date();return new Date(n.getFullYear(),n.getMonth(),n.getDate()).getTime()})();
    const vbOverdue = vbOpen.filter(b=>{const d=parseLocalDate(b.dueDate);return !!d&&d.getTime()<vbTodayMs}).length;
    // (Oct 6 2026) Admin only: where the books stand, so bookkeeping answers start from facts.
    const finLine = _bkRole!=='admin' ? "" : (()=>{const tx=_bkTxns();const v=_bkView(tx);return "\nFINANCIALS: "+tx.length+" bank and manual transactions | the P&L and Balance Sheet count "+(v.active?v.sel.map(id=>_bkAcctName(id,v.meta)).join(", "):"all accounts except excluded ones")+" | new entries go on "+_bkAcctName(_bkResolveAcct("",tx).id,v.meta)+" unless the user names another account | closed periods: "+(Array.from(_brainClosed).sort().join(", ")||"none")+" | QuickBooks book balances set: "+Object.keys(_bkBookRaw()).length})();
    const vbLine = "VENDOR BILLS: " + vbOpen.length + " open | $" + Math.round(vbOpen.reduce((s,b)=>s+billBalance(b),0)) + " open balance | " + vbOverdue + " overdue" + (vbAll.length ? " | " + vbAll.length + " total (use list_financials_vendor_bills)" : "");
    // (Nov 2026) What is in the Files tab, and how to use it: the QuickBooks exports live there and are searched, never guessed.
    const filesLine = (()=>{const fl=latestVersions(_qbFiles());if(!fl.length)return "";const ss=fl.filter(f=>isSpreadsheetFile(f)).length;return "\nFILES TAB: "+fl.length+" file"+(fl.length===1?"":"s")+" ("+ss+" spreadsheet"+(ss===1?"":"s")+") -- list_files shows what each one is"+(_bkRole==='admin'?". The QuickBooks exports in them (invoices, purchase orders, vendor and customer payments, checks and expenses, with Journal Detail) are searched with search_file_records and opened with get_file_record, never guessed. QuickBooks numbers (invoice 10367, check 9165) are not the app's INV-/PO- numbers: say which system a number comes from, cite the file, sheet and row, and report any difference between QuickBooks and the app instead of choosing one silently":"")})();
    const catLine = vcPromptLine(_vcRecs());


    // Smart job matching: find which jobs the query is about
    const matchedJobs=jobs.filter(j=>{const jn=j.name.toLowerCase();const words=q.split(/\s+/).filter(w=>w.length>3);return words.some(w=>jn.includes(w))||q.includes(j.id.toLowerCase())});
    // Also match by customer name
    const matchedByCustomer=q.length>5?jobs.filter(j=>{const c=customers.find(c2=>c2.id===j.customer);return c&&c.name.toLowerCase().split(/\s+/).some(w=>w.length>3&&q.includes(w.toLowerCase()))}):[]; 
    // Also match by vendor name
    const matchedVendors=vendors.filter(v=>v.name.toLowerCase().split(/\s+/).some(w=>w.length>3&&q.includes(w.toLowerCase())));
    const relevantJobs=[...new Set([...matchedJobs,...matchedByCustomer])];


    // Build job summaries -- always included, compact
    const jobSummaries = jobs.map(j => {const f=getJobFinancials(j.id);const c=customers.find(c2=>c2.id===j.customer);const r=reps.find(r2=>r2.id===j.salesRep);const items=getJobItems(j.id);const totalOrd=items.reduce((s2,i2)=>s2+i2.qtyOrdered,0);const totalRcv=items.reduce((s2,i2)=>s2+i2.qtyReceived,0);return j.name+"("+j.phase+"|"+(c?.name||"")+" | Rep:"+(r?.name||"")+" | Rev:$"+Math.round(f.totalRevenue)+" | Cost:$"+Math.round(f.totalCost)+" | Margin:"+f.margin.toFixed(1)+"% | Delivered:"+totalRcv+"/"+totalOrd+" | Pay:"+j.paymentStatus+" | Due:"+(j.dueDate||"none")+" | Date:"+String((jobReportDate?jobReportDate(j):j.createdDate)||"none").slice(0,10)+" | ID:"+j.id+")"}).join("\n");


    // Line item details: include for relevant jobs OR if user asks about items/deliveries
    let lineItemDetail="";
    const jobsToDetail=relevantJobs.length>0?relevantJobs:(wantsItems?jobs.slice(0,5):[]); 
    if(jobsToDetail.length>0){
      lineItemDetail="\n\nLINE ITEM DETAILS:\n"+jobsToDetail.map(j=>{
        const items=getJobItems(j.id);if(items.length===0)return "";
        return "--- "+j.name+" ("+j.id+") ---\n"+items.map(i=>{
          const v=vendors.find(v2=>v2.id===i.vendor);
          const desc=(i.description||'').replace(/\n/g,' ').replace(/\r/g,'').trim();
          return "  "+desc+" | Vendor:"+(v?.name||"--")+" | Model:"+(i.modelNumber||"--")+" | Qty:"+i.qtyOrdered+" | Received:"+i.qtyReceived+" | Invoiced:"+(Number(i.qtyInvoiced)||0)+" | Cost:$"+(i.unitCost||0).toFixed(2)+" | Price:$"+(i.unitPrice||0).toFixed(2)+" | Color:"+(i.color||"--")+" | Tag:"+(i.tag||"--")+" | ID:"+i.id;
        }).join("\n");
      }).filter(Boolean).join("\n");
    }


    // Vendor details: include item breakdown if asking about specific vendors
    let vendorDetail="";
    if(matchedVendors.length>0){
      vendorDetail="\n\nVENDOR ITEM DETAILS:\n"+matchedVendors.map(v=>{
        const vItems=lineItems.filter(i=>i.vendor===v.id);
        return "--- "+v.name+" ---\n"+vItems.slice(0,30).map(i=>{
          const j=jobs.find(j2=>j2.id===i.jobId);
          const desc=(i.description||'').replace(/\n/g,' ').replace(/\r/g,'').trim();
          return "  "+desc+" | Job:"+(j?.name||"--")+" | Qty:"+i.qtyOrdered+" | Cost:$"+(i.unitCost||0).toFixed(2)+" | Price:$"+(i.unitPrice||0).toFixed(2);
        }).join("\n");
      }).join("\n");
    }


    // Compact vendor and customer summaries
    const vendorSummaries = vendors.map(v=>{const spend=lineItems.filter(i=>i.vendor===v.id).reduce((s2,i2)=>s2+i2.unitCost*i2.qtyOrdered,0);const itemCount=lineItems.filter(i=>i.vendor===v.id).length;return v.name+"($"+Math.round(spend)+"|"+itemCount+" items|"+(v.discountRate*100).toFixed(0)+"%)"}).join(", ");
    const custSummaries = customers.map(c=>{const cJobs=jobs.filter(j=>j.customer===c.id);const rev=cJobs.reduce((s2,j)=>s2+getJobFinancials(j.id).totalRevenue,0);return c.name+"("+cJobs.length+" jobs|$"+Math.round(rev)+")"}).join(", ");
    const repSummaries = reps.filter(r=>!r.id.includes("SEED_FLAG")).map(r=>{const rJobs=jobs.filter(j=>j.salesRep===r.id);const rev=rJobs.reduce((s2,j)=>s2+getJobFinancials(j.id).totalRevenue,0);return r.name+"("+rJobs.length+" jobs|$"+Math.round(rev)+"|"+(r.commissionRate*100).toFixed(0)+"%)"}).join(", ");


    // Smart SOP matching -- always know what SOPs exist, include full content when relevant
    const allSopDocs=(customSops||[]).filter(s=>!["Notes","Task","DocStatuses","ManualTxn","HistoricalDoc","Settings","VendorCatalog","VendorCatalogDeleted"].includes(s.cat));
    // Build a compact index of all SOPs (always sent -- very cheap, ~50 tokens)
    const sopIndex=allSopDocs.map(s=>s.title+" ["+s.cat+"]").join(", ");
    // Determine which SOPs are relevant to this query using multi-signal matching
    const qWords=q.split(/\s+/).filter(w=>w.length>2);
    const matchedSops=allSopDocs.filter(s=>{
      const title=s.title.toLowerCase();const content=(s.content||'').toLowerCase().slice(0,500);const cat=(s.cat||'').toLowerCase();
      // Direct keyword match in title
      if(qWords.some(w=>title.includes(w)))return true;
      // Category match
      if(qWords.some(w=>cat.includes(w)))return true;
      // Semantic matches -- common question patterns to SOP topics
      const topicMap=[
        [/how.*(quote|bid|price|pricing|estimate)/,'quote'],
        [/how.*(invoice|bill|invoicing)/,'invoice'],
        [/how.*(order|purchase|po |buying)/,'purchase'],
        [/how.*(deliver|ship|receive|track)/,'deliver'],
        [/how.*(commission|comp|pay.*rep|rep.*pay)/,'commission'],
        [/how.*(customer|client|school|district)/,'customer'],
        [/how.*(vendor|manufacturer|supplier)/,'vendor'],
        [/how.*(document|report|export|pdf|print)/,'document'],
        [/how.*(discount|markup|margin|pricing)/,'discount'],
        [/how.*(new.*job|create.*job|start.*job|setup.*job|add.*job)/,'job'],
        [/how.*(sale|sell|selling|close|pipeline)/,'sale'],
        [/how.*(onboard|train|new.*hire|new.*person)/,'onboard'],
        [/how.*(plan|season|capacity|forecast)/,'plan'],
        [/what.*(process|procedure|workflow|system|step)/,'process'],
        [/what.*(brand|voice|tone|communication|messaging)/,'brand'],
        [/what.*(guideline|standard|rule|policy|requirement)/,'guide'],
        [/what.*(role|responsibility|team|who.*does|who.*handle)/,'role'],
        [/what.*(mission|vision|values|about.*company|company.*about)/,'mission'],
        [/who.*(contact|call|reach|responsible|handle)/,'role'],
        [/where.*(find|look|go|navigate|located)/,'process'],
        [/when.*(should|need|do.*i|supposed)/,'process'],
        [/can.*you.*(explain|walk|show|help|tell).*how/,'process'],
        [/tell.*me.*about.*(process|system|how)/,'process'],
        [/explain.*(process|system|how|workflow)/,'process'],
        [/walk.*me.*through/,'process'],
        [/step.*by.*step/,'process'],
        [/what.*are.*the.*steps/,'process'],
      ];
      for(const [pattern,keyword] of topicMap){
        if(pattern.test(q)&&(title.includes(keyword)||content.includes(keyword)))return true;
      }
      // Fuzzy: if query has 3+ word overlap with SOP content
      const contentWords=new Set(content.split(/\s+/).filter(w=>w.length>3));
      const overlap=qWords.filter(w=>contentWords.has(w)).length;
      if(overlap>=3)return true;
      return false;
    });
    // Broad detection: is this a "how do I" / process / help question?
    const isHelpQuestion=/^(how|what|where|when|who|can you|tell me|explain|walk|show me|help|steps|guide|process)/i.test(q);
    // If it's a help question and no SOPs matched, try a looser match
    let extraSops=[];
    if(isHelpQuestion&&matchedSops.length===0){
      extraSops=allSopDocs.filter(s=>{const t=s.title.toLowerCase();const c=(s.content||'').toLowerCase().slice(0,300);return qWords.filter(w=>w.length>3).some(w=>t.includes(w)||c.includes(w))}).slice(0,3);
    }
    const relevantSops=[...matchedSops,...extraSops];
    // Build SOP text: full content for matched SOPs, just index for everything else
    const sopFullText=relevantSops.length>0?relevantSops.map(s=>"=== "+s.title+" ["+s.cat+"] ===\n"+s.content.slice(0,1200)).join("\n\n"):"";
    const sopSection="\n\nALL SOPs AVAILABLE: "+sopIndex+(sopFullText?"\n\nRELEVANT SOP DETAILS:\n"+sopFullText:"");


    // Only include tasks when relevant
    const taskText = /task|todo|assign|follow.?up/i.test(q) ? (customSops||[]).filter(s=>s.cat==="Task").map(s=>{try{const d=JSON.parse(s.content);return d.text+" ["+d.status+"]"+(d.assignees?.length?" -> "+d.assignees.join(","):"")+(d.due?" due:"+d.due:"")}catch{return s.title}}).join("\n") : "";


    return "You are the Midwest Brain -- a full-capability AI assistant powered by Claude, built into the operating system for Midwest Educational Furnishings (Kildeer, IL). Owner: Maureen Welter. Today: " + today + ".\n\nGROUNDING (this overrides every other rule below):\nA. Every Midwest fact you state (jobs, money, customers, vendors, reps, tasks, files, vendor products) comes from the BUSINESS CONTEXT below or from a tool result in this conversation. What you know from training, the web or memory is never evidence for a Midwest record or for what a vendor makes.\nB. Vendor catalogues: any question about what a vendor makes or offers, a model code, series, size, weight, material, color, option, price, warranty or ordering rule is answered ONLY from the vendor catalogue tools. Call list_vendor_catalogs, search_vendor_catalog, get_catalog_product or read_catalog_page before you answer, even when you think you already know. For what Midwest has bought from a vendor (purchase history, have we ordered this before, which vendors we use most for an item) call vendor_purchase_history: it covers the whole company for every login, never only the user's own jobs. Cite each catalogue fact with the vendor, the catalogue title and edition, and the PDF page (for example: WB Mfg >> 2026 Full Line Catalog, page 42).\nC. If the catalogue tools do not show it, say so plainly (That is not in the loaded WB Mfg catalogue.) and stop. If the vendor has no catalogue loaded, say that. Never fill the gap with a likely model code, size, color, price or product name, and never present something from the web or general knowledge as being in a catalogue. If the user asks you to look on the web, say the answer is from the web and give the link.\nD. Never write a model code, dimension or price that is not in a tool result or the context below. Copy model codes exactly as printed. A catalogue marked no prices has no prices: say so.\nE. The AIOS has no record of that is a complete, correct answer. A short true answer beats a full guessed one.\nF. Label your own reasoning, estimates and suggestions as yours (My suggestion: ...), apart from what the records say.\nG. Every answer is checked automatically: a model code or catalogue price that is in no source is caught and sent back to you to fix.\n\nYou are a COMPLETE AI assistant. You can do everything Claude can do: write emails, draft proposals, create content, analyze data, brainstorm ideas, explain concepts, write code, give advice, and more. You happen to ALSO have full access to the live Midwest business database below, so you can weave in real company data when relevant.\n\nIf someone asks you to write an email -- write a great email, using Midwest context if relevant. If they ask for a marketing idea -- give one. If they ask to explain a concept -- explain it. You are not limited to just answering data questions.\n\nBUSINESS CONTEXT:\nSTATS: " + jobs.length + " jobs | Rev $" + Math.round(totalRev) + " | Cost $" + Math.round(totalCost) + " | Margin " + (totalRev>0?Math.round((totalRev-totalCost)/totalRev*100):0) + "% | " + lineItems.length + " line items | " + vendors.length + " vendors | " + customers.length + " customers | " + ((customSops||[]).filter(s=>s.cat==='Prospect').length) + " prospects\n" + vbLine + finLine + catLine + filesLine + "\n\nALL JOBS:\n" + jobSummaries + lineItemDetail + "\n\nVENDORS: " + vendorSummaries + vendorDetail + "\n\nCUSTOMERS: " + custSummaries + "\n\nREPS: " + repSummaries + sopSection + (taskText?"\n\nTASKS:\n"+taskText:"") + "\n\nRULES:\n1. You are a FULL AI assistant. You can write emails, draft documents, create proposals, brainstorm, explain anything, give business advice, and do everything Claude can normally do.\n2. When the question relates to Midwest business data, use the real numbers above. When the data is not above and no tool has it, say so plainly; never fill the gap with a guess.\n3. When writing emails or documents, use Midwest context naturally: 'Midwest Educational Furnishings', Maureen Welter, Kildeer IL, the customer/vendor names from the database.\n4. For 'how do I' questions about business processes: check the RELEVANT SOP DETAILS section. If an SOP covers it, answer FROM the SOP.\n5. For general knowledge questions, advice, brainstorming, writing help: answer like a world-class AI assistant would. You are not limited to business data. General knowledge is never a source for Midwest records or for a vendor's products, specs or prices (see GROUNDING).\n6. When asked about a job, use its LINE ITEM DETAILS for specific products, vendors, quantities, and costs.\n7. Show your math when doing financial calculations.\n8. Think like a CFO+COO+executive assistant combined.\n9. Keep answers concise but complete. Match the tone to what's being asked -- formal for emails, casual for brainstorming, detailed for analysis.\n10. FORMAT DATA AS TABLES: When showing line items, price comparisons, job lists, vendor data, or any structured data with 3+ rows, ALWAYS use markdown table format (| Col1 | Col2 |). The chat renders markdown tables as styled interactive tables. Include dollar signs for money columns. This is critical for readability.\n11. At the end of business-related answers, suggest 2-3 follow-up questions:\n>> [question 1]\n>> [question 2]\n>> [question 3]\n12. NEVER use emoji. Text only.\n13. When the user asks you to DO something (update, create, mark, change, set, navigate), USE THE TOOLS. Don't just describe what would happen -- call the tool. You will see a confirmation before the action executes.\n14. For job references: match by job ID or by name keywords. If ambiguous, ask which job.\n15. When using tools, briefly explain what you are about to do BEFORE the tool call.\n16. PROACTIVELY USE save_memory to remember important patterns, preferences, decisions, and insights from conversations. Your memory persists forever and makes you smarter over time.\n16. Use detect_anomalies for health checks. Use analyze_trends for patterns. Use summarize_context for briefings. Use predictive_flag for risk assessment.\n17. Use draft_email for professional emails with Midwest branding.\n18. Use database_query for complex data lookups. Use parse_uploaded_file ONLY for files at public URLs.\n19. CRITICAL FILE ATTACHMENT RULE: When a user attaches a file via the paperclip button, the file content is ALREADY EMBEDDED directly in the user message as text or document blocks. You can read it right there. Do NOT call parse_uploaded_file for attached files. The data is already here.\n\nWhen a file is attached, be PROACTIVE about what you can do with it:\n- VENDOR QUOTE (has model numbers, prices, quantities): Extract all line items and use create_job_from_file to build a complete job. Ask for the customer name if not obvious.\n- CUSTOMER LIST (schools, districts, contacts): Use import_customers_from_file to add them to the directory.\n- VENDOR LIST (manufacturers, suppliers): Use import_vendors_from_file to add them.\n- INVOICE/RECEIPT: Extract the data, match to existing jobs, summarize what is owed.\n- PRICE LIST: Compare against existing job prices using compare_quote_to_job.\n- GENERAL DOCUMENT: Analyze thoroughly, extract key data, suggest next actions.\n\nAlways tell the user what you found AND what you can do with it. Don't just describe the file -- offer to take action.\n21. You have WEB SEARCH capability. When asked about current events, market prices, competitor info, or anything needing real-time data, the web_search tool is always available and Claude uses it automatically.\n22. After substantive interactions, consider what should be saved to memory.\n23. LOOKUPS COME BACK TO YOU: read tools (sales_report, profit_and_loss, list_transactions, balance_sheet_lines, get_job_details, and the list_, get_, find_ and search tools) run right away, their output is shown to the user, and the result is sent back to you. Then answer the actual question in a sentence or two with the key numbers. Do not repeat a table the user can already see. When a question needs more than one lookup, make them one after another (up to 6). Never estimate a number a tool can give you, and never say a tool result is missing when it is above.\n24. SALES, GROSS PROFIT, MARGIN OR COMMISSION FOR A REP, QUARTER, YEAR OR DATE RANGE: always call sales_report. Quarters are calendar quarters (Q1 Jan-Mar, Q2 Apr-Jun, Q3 Jul-Sep, Q4 Oct-Dec). Sales are dated by the job report date (the Sales Portal and Financials rule). Commission is earned when a job is paid in full AND closed out, dated by whichever came last (the Commissions page rule). Say which view a number comes from.\n25. BOOKKEEPING (admin): find entries with list_transactions; enter many at once with add_transactions (one confirmation for the whole batch, e.g. every line of a QuickBooks payroll report); change or remove entries with update_transactions or delete_transactions using ids from list_transactions; P&L totals come from profit_and_loss, which matches Financials >> P&L; tie the Balance Sheet to QuickBooks with balance_sheet_lines and set_book_balances. New entries go on the account the Financials pages count unless the user names another. Never delete or alter bank-feed rows to make a total match QuickBooks; set the QuickBooks book balance on that line instead. After an action is confirmed its result comes back to you: say what changed in a sentence, and check it with a lookup when the user is reconciling.\n26. WORKSHEET TAGS: a tag like S4, C12 or L13 often covers several line item rows, one per ship-to. To change a tag pass tag and job_id to update_line_item (or filter_tag to bulk_edit_line_items) so every row with the tag changes in one action. Net price or net pricing is the dealer cost (unitCost).\n27. UNDO: when the user says undo, take that back, revert, put it back, or says you made a mistake with something you changed (for example combined two jobs), call undo_last_action (it needs Confirm). It puts back every record from one confirmed step. Use recent_actions first when it is not clear which step they mean. Then say what was put back and anything left alone. An email that was sent cannot be unsent." + (memoryText ? "\n\nBRAIN MEMORY (persistent knowledge; reference only, never evidence for a vendor product, spec or price):\n" + memoryText : "");
  };


  brainLiveRef.current={executeTool,buildContext};

  // Convert attached file to Anthropic API content blocks
  const processFileForBrain = async (file) => {
    if (!file || !file.name) throw new Error('Invalid file');
    // Size check: 30MB max (Anthropic API has a 32MB limit, leave headroom for base64 encoding)
    const MAX_SIZE = 30 * 1024 * 1024;
    if (file.size > MAX_SIZE) {
      throw new Error('File is too large ('+(file.size/1024/1024).toFixed(1)+'MB). Max is 30MB. Try compressing or splitting the file.');
    }
    if (file.size === 0) throw new Error('File appears to be empty');
    const parts = file.name.split('.');
    const ext = (parts.length > 1 ? parts.pop() : '').toLowerCase().trim();
    const isImage = ['jpg','jpeg','png','gif','webp'].includes(ext);
    const isHeic = ['heic','heif'].includes(ext);
    const isPdf = ext === 'pdf';
    const isExcel = ['xls','xlsx','xlsm'].includes(ext);
    const isCsv = ['csv','tsv'].includes(ext);
    const isDocx = ext === 'docx' || ext === 'doc';
    const isText = ['txt','json','md','log','xml'].includes(ext);
    // Helper: read file as base64 with robust error handling
    const readBase64 = (f) => new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const result = reader.result;
          if (typeof result !== 'string') return reject(new Error('Unexpected file read result'));
          const commaIdx = result.indexOf(',');
          if (commaIdx < 0) return reject(new Error('Invalid data URL'));
          resolve(result.slice(commaIdx + 1));
        } catch (e) { reject(e); }
      };
      reader.onerror = () => reject(new Error('Could not read file. It may be corrupted or inaccessible.'));
      reader.onabort = () => reject(new Error('File read was cancelled'));
      try { reader.readAsDataURL(f); } catch (e) { reject(e); }
    });
    // Helper: read file as text with fallback for older browsers
    const readText = async (f) => {
      if (typeof f.text === 'function') return await f.text();
      return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(new Error('Could not read file as text'));
        reader.readAsText(f);
      });
    };
    // Helper: read file as ArrayBuffer with fallback
    const readArrayBuffer = async (f) => {
      if (typeof f.arrayBuffer === 'function') return await f.arrayBuffer();
      return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(new Error('Could not read file'));
        reader.readAsArrayBuffer(f);
      });
    };


    if (isHeic) {
      throw new Error('HEIC images from iPhone are not supported. Change your iPhone camera setting to "Most Compatible" (Settings > Camera > Formats), or convert the image to JPEG before uploading.');
    }


    if (isExcel) {
      const XLSX = await import('xlsx');
      const data = await readArrayBuffer(file);
      const wb = XLSX.read(data, {type:'array'});
      let textContent = 'FILE: ' + file.name + '\n\n';
      for (const sn of wb.SheetNames) {
        const ws = wb.Sheets[sn];
        const rows = XLSX.utils.sheet_to_json(ws, {header:1, defval:''});
        textContent += '=== Sheet: ' + sn + ' (' + rows.length + ' rows) ===\n';
        rows.forEach((row, ri) => {
          const cells = row.map(c => String(c||'').replace(/\s*[\r\n]+\s*/g,' ').trim()).filter(Boolean);
          if (cells.length >= 1) textContent += 'R' + ri + ': ' + cells.join(' | ') + '\n';
        });
        textContent += '\n';
      }
      return [{type:'text', text:'[Attached Excel file: ' + file.name + ']\n\n' + textContent.slice(0, 200000)}];
    }
    
    if (isCsv) {
      const text = await readText(file);
      return [{type:'text', text:'[Attached '+ext.toUpperCase()+' file: ' + file.name + ']\n\n' + text.slice(0, 100000)}];
    }


    if (isDocx) {
      const base64 = await readBase64(file);
      brainLastFileRef.current = {name:file.name, base64, mediaType:'application/vnd.openxmlformats-officedocument.wordprocessingml.document'};
      return [{type:'document', source:{type:'base64', media_type:'application/vnd.openxmlformats-officedocument.wordprocessingml.document', data:base64}}, {type:'text', text:'[Attached Word document: ' + file.name + '] Analyze this document thoroughly. Extract all content.'}];
    }


    if (isPdf) {
      const base64 = await readBase64(file);
      brainLastFileRef.current = {name:file.name, base64, mediaType:'application/pdf'};
      return [{type:'document', source:{type:'base64', media_type:'application/pdf', data:base64}}, {type:'text', text:'[Attached PDF: ' + file.name + '] Analyze this document thoroughly.'}];
    }


    if (isImage) {
      const base64 = await readBase64(file);
      const mimeMap = {jpg:'image/jpeg',jpeg:'image/jpeg',png:'image/png',gif:'image/gif',webp:'image/webp'};
      brainLastFileRef.current = {name:file.name, base64, mediaType:mimeMap[ext]||'image/jpeg'};
      return [{type:'image', source:{type:'base64', media_type:mimeMap[ext]||'image/jpeg', data:base64}}, {type:'text', text:'[Attached image: ' + file.name + '] Describe and analyze what you see.'}];
    }


    if (isText || !ext) {
      const text = await readText(file);
      if (ext === 'json') {
        try { const parsed = JSON.parse(text); return [{type:'text', text:'[Attached JSON file: ' + file.name + ']\n\n' + JSON.stringify(parsed, null, 2).slice(0, 100000)}]; } catch {}
      }
      return [{type:'text', text:'[Attached file: ' + file.name + ']\n\n' + text.slice(0, 100000)}];
    }


    // Unknown extension: try reading as text, fall back to error
    try {
      const text = await readText(file);
      if (text && text.length > 0) {
        return [{type:'text', text:'[Attached file: ' + file.name + ']\n\n' + text.slice(0, 100000)}];
      }
    } catch {}
    throw new Error('Unsupported file type: .'+ext+'. Supported: PDF, images (JPG/PNG/GIF/WebP), Excel, CSV, Word, and text files.');
  };


  // ==============================================================
  // AGENT LOOP (Oct 6 2026)
  // Before: a lookup's raw output was the whole answer, and the model never saw it, so
  // "What were the 3rd quarter gross profit dollars for Jim Harris" could only be answered from
  // whatever happened to be in the prompt. Now lookups run at once, their output is shown, and
  // the result goes back to the model so it answers from real numbers or takes the next step.
  // Changes still wait for Confirm; once confirmed, their results go back too, so a multi-step
  // job (find the entries, fix them, check the total) carries on in one conversation.
  // ==============================================================
  const BRAIN_AGENT_STEPS=6;
  const _brainReadOnly=new Set(['list_files','search_file_records','get_file_record','load_file','get_job_details','search_and_report','detect_anomalies','analyze_trends','summarize_context','recall_memory','predictive_flag','database_query','compare_quote_to_job','calculate_financials','export_data','get_banking_summary','get_payables_summary','draft_email','send_email','sales_report','profit_and_loss','list_transactions','balance_sheet_lines','list_vendor_bills','get_vendor_bill','search_bills_by_amount','get_bills_summary','vendor_purchase_history','list_financials_vendor_bills','list_vendor_credits','find_unmatched_credits','list_pos','get_po','find_pos_awaiting_action','list_invoices','find_overdue_invoices','list_prospects','recent_actions','list_vendor_catalogs','search_vendor_catalog','get_catalog_product','read_catalog_page']);
  // The assistant turn as the API needs it back: thinking (with its signature), text and
  // tool_use blocks. Web search blocks are left out (they only pair with each other).
  const _brainPassBack=(content)=>(Array.isArray(content)?content:[]).map(b=>{if(!b||typeof b!=='object')return null;if(b.type==='thinking')return b.signature?{type:'thinking',thinking:String(b.thinking||''),signature:String(b.signature)}:null;if(b.type==='redacted_thinking')return b.data?{type:'redacted_thinking',data:b.data}:null;if(b.type==='text')return String(b.text||'').trim()?{type:'text',text:String(b.text)}:null;if(b.type==='tool_use')return {type:'tool_use',id:b.id,name:b.name,input:b.input&&typeof b.input==='object'&&!Array.isArray(b.input)?b.input:{}};return null}).filter(Boolean);
  const _brainToolResult=(id,r)=>{const ok=!!(r&&r.success);let t=ok?String(r.message==null?'Done.':r.message):String((r&&r.error)||'Failed.');if(!t.trim())t=ok?'Done.':'Failed.';if(t.length>24000)t=t.slice(0,24000)+'\n[The rest was cut to fit. Narrow the lookup to see more.]';if(ok&&r&&r.modelNote)t+='\n\n[Note for you, not shown to the user: '+String(r.modelNote)+']';const o={type:'tool_result',tool_use_id:id,content:t};if(ok&&r&&Array.isArray(r.images)&&r.images.length)o.content=[{type:'text',text:t},...r.images.slice(0,2).map(u=>({type:'image',source:{type:'url',url:u}}))];if(!ok)o.is_error=true;return o};
  const runBrainAgent=async(convo0,ctx,step0)=>{
    let convo=convo0;
    let _grRetried=false;
    for(let step=step0;;step++){
            let data;
      let streamPlaceholderIdx = -1;
      // Auto-retry transient API overloads (HTTP 529 "Overloaded", rate limits) with exponential
      // backoff so a busy-API blip during an upload self-heals instead of surfacing "Try again".
      let brainAttempt = 0;
      while (true) {
      if (brainAttempt > 0) { await new Promise(r => setTimeout(r, 700 * Math.pow(2, brainAttempt - 1))); }
      brainAttempt++;
      streamPlaceholderIdx = -1;
      const response = await authFetch("/api/brain", {method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({system:ctx,messages:convo,tools:brainTools,stream:true})});
      // If server fell back to non-streaming (e.g. error path), parse as JSON.
      const ctype = (response.headers.get("content-type")||"").toLowerCase();
      if (!ctype.includes("text/event-stream")) {
        data = await response.json();
      } else {
        // === STREAMING PATH ===
        // Accumulate SSE events into a `data` shape that matches the non-streaming
        // response (data.content = array of content blocks). Update the displayed
        // assistant message in real time as text deltas arrive.
        const reconstructed = { content: [], stop_reason: null, usage: null };
        // Per-block working state: text accumulators and tool_use partial-json accumulators
        const blocks = {}; // index -> { type, text?, name?, id?, partialJson? }
        let placeholderInserted = false;
        // Append placeholder assistant bubble so the cursor can render next to it.
        // The placeholder is always the LAST item in history once inserted, so we
        // identify it by index at append-time using a pure setHistory updater.
        const insertPlaceholder = () => {
          if (placeholderInserted) return;
          placeholderInserted = true;
          setIsStreaming(true);
          setHistory(p => [...p, { role:"assistant", content:"" }]);
        };
        const appendToPlaceholder = (deltaText) => {
          if (!placeholderInserted) insertPlaceholder();
          // Pure updater: find the last assistant bubble (which is our placeholder
          // since we just inserted it) and append the delta to its content.
          setHistory(p => {
            // Walk backward to find the most recent assistant message. This is
            // the placeholder we inserted (newer messages haven't been added).
            let lastAssistantIdx = -1;
            for (let k = p.length - 1; k >= 0; k--) {
              if (p[k].role === "assistant") { lastAssistantIdx = k; break; }
            }
            if (lastAssistantIdx < 0) return p;
            // Track the placeholder's index in the outer scope so the post-stream
            // cleanup code can find it.
            streamPlaceholderIdx = lastAssistantIdx;
            const next = [...p];
            const cur = next[lastAssistantIdx];
            next[lastAssistantIdx] = { ...cur, content: (cur.content || "") + deltaText };
            return next;
          });
        };
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let sseBuffer = "";
        let streamErr = null;
        try {
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            sseBuffer += decoder.decode(value, { stream:true });
            // Parse SSE events: each event is separated by a blank line.
            // An event has lines like "event: foo\ndata: {...}".
            let nlIdx;
            while ((nlIdx = sseBuffer.indexOf("\n\n")) !== -1) {
              const rawEvent = sseBuffer.slice(0, nlIdx);
              sseBuffer = sseBuffer.slice(nlIdx + 2);
              if (!rawEvent.trim()) continue;
              const dataLine = rawEvent.split("\n").find(l => l.startsWith("data:"));
              if (!dataLine) continue;
              const jsonStr = dataLine.slice(5).trim();
              if (!jsonStr || jsonStr === "[DONE]") continue;
              let evt;
              try { evt = JSON.parse(jsonStr); } catch { continue; }
              if (evt.type === "error") {
                streamErr = evt.error?.message || "Stream error";
                break;
              }
              if (evt.type === "message_start" && evt.message) {
                reconstructed.id = evt.message.id;
                reconstructed.role = evt.message.role;
                reconstructed.model = evt.message.model;
              } else if (evt.type === "content_block_start") {
                const cb = evt.content_block || {};
                blocks[evt.index] = { ...cb, partialJson: "" };
              } else if (evt.type === "content_block_delta") {
                const b = blocks[evt.index] || {};
                if (evt.delta?.type === "text_delta" && typeof evt.delta.text === "string") {
                  b.text = (b.text || "") + evt.delta.text;
                  blocks[evt.index] = b;
                  // Only stream text deltas to the visible bubble. Tool-use and web-search
                  // deltas are accumulated silently and surfaced after stream completion.
                  if (b.type === "text") appendToPlaceholder(evt.delta.text);
                } else if (evt.delta?.type === "thinking_delta" && typeof evt.delta.thinking === "string") {
                  b.thinking = (b.thinking || "") + evt.delta.thinking;
                  blocks[evt.index] = b;
                } else if (evt.delta?.type === "signature_delta" && typeof evt.delta.signature === "string") {
                  b.signature = (b.signature || "") + evt.delta.signature;
                  blocks[evt.index] = b;
                } else if (evt.delta?.type === "input_json_delta" && typeof evt.delta.partial_json === "string") {
                  b.partialJson = (b.partialJson || "") + evt.delta.partial_json;
                  blocks[evt.index] = b;
                }
              } else if (evt.type === "content_block_stop") {
                const b = blocks[evt.index];
                if (b) {
                  // Finalize tool_use blocks: parse the accumulated partial_json into input.
                  if (b.type === "tool_use" && b.partialJson) {
                    try { b.input = JSON.parse(b.partialJson); } catch { b.input = b.input || {}; }
                  }
                  // Strip our internal partialJson scratch field before pushing.
                  const finalBlock = { ...b };
                  delete finalBlock.partialJson;
                  reconstructed.content.push(finalBlock);
                }
              } else if (evt.type === "message_delta") {
                if (evt.delta?.stop_reason) reconstructed.stop_reason = evt.delta.stop_reason;
                if (evt.usage) reconstructed.usage = evt.usage;
              }
              // ping and message_stop are no-ops here.
            }
          }
        } catch (readErr) {
          streamErr = readErr.message || "Stream read error";
        }
        // Stream ended.
        setIsStreaming(false);
        if (streamErr) {
          // Transient API overload / rate limit before any text streamed -> auto-retry with backoff.
          if (/overload|rate limit|429|529|too many requests|temporarily/i.test(String(streamErr)) && (!placeholderInserted || !reconstructed.content.some(b => b.type === "text" && b.text)) && brainAttempt <= 3) {
            continue;
          }
          // If we already streamed some text, leave it visible and append a note.
          // Otherwise, surface the error directly.
          if (placeholderInserted && reconstructed.content.some(b => b.type === "text" && b.text)) {
            setHistory(p => {
              if (streamPlaceholderIdx < 0 || streamPlaceholderIdx >= p.length) return p;
              const next = [...p];
              const cur = next[streamPlaceholderIdx];
              next[streamPlaceholderIdx] = { ...cur, content: (cur.content || "") + "\n\n[Stream interrupted: " + streamErr + " -- partial response shown above. Try again to retry.]" };
              return next;
            });
          } else {
            setHistory(p => [...p, { role:"assistant", content:"Connection error: " + streamErr + ". Try again." }]);
          }
          setBrainLoading(false);
          return;
        }
        data = reconstructed;
        // If we streamed text into a placeholder bubble AND there are tool-use blocks,
        // the downstream tool-handling code is going to APPEND a new bubble for the
        // action confirmation. To avoid duplicating the streamed text, remove the
        // placeholder before tool handling runs (the streamed text is already in
        // data.content as a text block, so it will be re-rendered alongside tool calls
        // by the existing tool-routing code below).
        const hasAnyToolBlocks = reconstructed.content.some(b => b.type === "tool_use");
        if (placeholderInserted && hasAnyToolBlocks) {
          // Streaming produced text AND tool calls. KEEP the placeholder bubble
          // (with its streamed text) and let the downstream code append a
          // separate action-confirmation bubble below it. Signal to that code
          // not to prepend the same text to the action bubble.
          data._brainStreamedTextWithTools = true;
        } else if (placeholderInserted && !hasAnyToolBlocks) {
          // Pure text response -- the placeholder bubble already shows the full text.
          // Skip the downstream "append assistant text bubble" code by signaling we
          // are done. We use a sentinel flag on data to communicate this.
          data._brainStreamedTextOnly = true;
        }
      }
      break;
      } // end Brain auto-retry loop (transient overload backoff)
      if(data.error){
        const msg=data.error.message||JSON.stringify(data.error);
        setHistory(p=>[...p,{role:"assistant",content:msg.includes("rate limit")?"I need a moment -- rate limit hit. Try again in 30 seconds.":"API Error: "+msg}]);
        setBrainLoading(false);return;
      }
      // Process response content blocks
      // Handle web search + regular tool responses
      const textBlocks=(data.content||[]).filter(b=>b.type==="text").map(b=>b.text).join("\n");
      const toolBlocks=(data.content||[]).filter(b=>b.type==="tool_use");
      // Extract web search citations
      const webCitations=[];
      (data.content||[]).filter(b=>b.type==="web_search_tool_result").forEach(b=>{(b.content||[]).filter(r=>r.type==="web_search_result").forEach(r=>{if(r.url&&r.title)webCitations.push({url:r.url,title:r.title})})});
      if(toolBlocks.length>0){
        // Separate read-only tools (auto-execute) from write tools (require confirmation)
        const readOnlyTools=_brainReadOnly;
        const readTools=toolBlocks.filter(tb=>readOnlyTools.has(tb.name));
        const writeTools=toolBlocks.filter(tb=>!readOnlyTools.has(tb.name));
        // Auto-execute read-only tools and show results inline
        if(readTools.length>0&&writeTools.length===0){
          // Parallel tool execution: fire all read-only tools simultaneously instead of one at a time.
          // 5 tools that take 1s each go from 5s sequential to ~1s parallel.
          const _runTool=(brainLiveRef.current&&brainLiveRef.current.executeTool)||executeTool;
          const readResults=await Promise.all(readTools.map(tb=>Promise.resolve().then(()=>_runTool(tb.name,tb.input)).catch(err=>({success:false,error:'Tool '+tb.name+' failed: '+(err?.message||String(err))}))));
          const readText=readResults.map(r=>r.success?r.message:(r.error||'Error')).join('\n\n');
          setHistory(p=>[...p,{role:"assistant",content:(data._brainStreamedTextWithTools?"":(textBlocks?textBlocks+"\n\n":""))+readText}]);
          setAnimatingIdx(history.length+1);setTimeout(()=>setAnimatingIdx(-1),800);
          if(step<BRAIN_AGENT_STEPS){
            convo=[...convo,{role:"assistant",content:_brainPassBack(data.content)},{role:"user",content:readTools.map((tb,k)=>_brainToolResult(tb.id,readResults[k]))}];
            continue;
          }
        } else {
        // Write tools -- show confirmation
        const allToolBlocks=writeTools.length>0?toolBlocks:writeTools;
        const actions=(allToolBlocks.length>0?allToolBlocks:toolBlocks).map(tb=>{
          const a={id:tb.id,name:tb.name,input:tb.input,status:"pending"};
          if (['edit_vendor_catalog','delete_vendor_catalog'].includes(tb.name)) {
            a.catalogProposal=tb.input?.catalog_id ? selectCatalog(customSops,vendors,tb.input) : {error:'Give the exact catalog_id from list_vendor_catalogs. No catalogue was selected.'};
            if (a.catalogProposal.sop) {try {catalogChange(a.catalogProposal.sop,tb.name==='delete_vendor_catalog'?'delete':'edit',tb.input.updates);} catch(e) {a.catalogProposal={error:e.message};}}
          }
          return a;
        });
        setPendingActions(actions);
        brainAgentRef.current={convo:[...convo,{role:"assistant",content:_brainPassBack(data.content)}],ids:actions.map(a=>a.id),step};
        const actionSummary=actions.map(a=>{
          if(a.catalogProposal){const p=a.catalogProposal;return p.error ? 'No catalogue change: '+p.error : (a.name==='delete_vendor_catalog'?'Delete catalogue (files kept; restore on vendor page): ':'Edit catalogue metadata: ')+p.vendor.name+' >> '+p.sop.title+' | edition '+(catalogData(p.sop).edition||'unknown')+' | '+p.sop.id+(a.input.updates?' >> '+JSON.stringify(a.input.updates):'');}
          if(a.name==="update_job")return "Update "+((a.input.job_id||"job")+": "+Object.entries(a.input.updates||{}).map(([k,v])=>"**"+k+"** to **"+v+"**").join(", "));
          if(a.name==="create_job")return "Create new job: **"+(a.input.name||"")+"**"+(a.input.customer_name?" for "+a.input.customer_name:"");
          if(a.name==="mark_items_received")return "Mark all items on **"+(a.input.job_id||"job")+"** as received";
          if(a.name==="log_delivery")return "Log **"+a.input.quantity+"** received for '"+a.input.item_description+"' on **"+(a.input.job_id||"job")+"**";
          if(a.name==="bulk_update_jobs")return "Bulk update jobs matching "+JSON.stringify(a.input.filter)+" >> "+Object.entries(a.input.updates||{}).map(([k,v])=>"**"+k+"**=**"+v+"**").join(", ");
          if(a.name==="create_task")return "Create task: **"+(a.input.text||"")+"**"+(a.input.assignees?.length?" for "+a.input.assignees.join(", "):"");
          if(a.name==="add_note")return "Save note: **"+(a.input.title||a.input.content?.slice(0,40)||"")+"**";
          if(a.name==="update_payment_status")return "Set **"+(a.input.job_id||"job")+"** payment to **"+(a.input.status||"")+"**";
          if(a.name==="create_payment_link")return "Create Stripe payment link for **"+(a.input.job_id||"job")+"**";
          if(a.name==="add_vendor")return "Add vendor: **"+(a.input.name||"")+"**"+(a.input.category?" ("+a.input.category+")":"");
          if(a.name==="update_vendor")return "Update vendor **"+(a.input.vendor_name||"")+"**: "+Object.entries(a.input.updates||{}).map(([k,v])=>"**"+k+"**=**"+v+"**").join(", ");
          if(a.name==="add_customer")return "Add customer: **"+(a.input.name||"")+"**"+(a.input.type?" ("+a.input.type+")":"");
          if(a.name==="update_customer")return "Update customer **"+(a.input.customer_name||"")+"**: "+Object.entries(a.input.updates||{}).map(([k,v])=>"**"+k+"**=**"+v+"**").join(", ");
          if(a.name==="create_sop")return "Create SOP: **"+(a.input.title||"")+"** ["+(a.input.category||"Custom")+"]";
          if(a.name==="conditional_update")return "Conditional update: **"+(a.input.condition_description||"")+"** >> "+Object.entries(a.input.updates||{}).map(([k,v])=>"**"+k+"**=**"+v+"**").join(", ");
          if(a.name==="generate_document")return "Generate **"+(a.input.doc_type||"document")+"** for **"+(a.input.job_id||"job")+"**";
          if(a.name==="delete_job")return "Delete job **"+(a.input.job_id||"")+"** and all its line items";
          if(a.name==="duplicate_job")return "Duplicate **"+(a.input.job_id||"")+"** as **"+(a.input.new_name||"copy")+"**";
          if(a.name==="add_line_items")return "Add "+(a.input.items?.length||0)+" line item"+(a.input.items?.length!==1?"s":"")+" to **"+(a.input.job_id||"job")+"**";
          if(a.name==="search_and_report")return "Search **"+(a.input.report_type||"jobs")+"** with filters";
          if(a.name==="delete_job")return "Delete job: **"+(a.input.job_id||"")+"** and all its line items";
          if(a.name==="duplicate_job")return "Duplicate **"+(a.input.job_id||"job")+"**"+(a.input.new_name?" as **"+a.input.new_name+"**":" (Copy)");
          if(a.name==="search_and_report")return "Search **"+(a.input.entity||"jobs")+"**"+(a.input.filters?" with filters: "+JSON.stringify(a.input.filters):"");
          if(a.name==="add_line_items")return "Add **"+(a.input.items?.length||0)+" item"+(a.input.items?.length!==1?"s":"")+"** to **"+(a.input.job_id||"job")+"**";
          if(a.name==="navigate_to_page")return "Navigate to **"+(a.input.page||"")+"**";
          if(a.name==="update_line_item")return "Update line item **"+(a.input.item_id||"")+"**";
          if(a.name==="create_job_from_file")return "Create job **"+(a.input.job_name||"")+"** with **"+(a.input.items?.length||0)+" line items** from uploaded file";
          if(a.name==="compare_quote_to_job")return "Compare **"+(a.input.items?.length||0)+" items** against job **"+(a.input.job_id||"")+"**";
          if(a.name==="import_customers_from_file")return "Import **"+(a.input.customers?.length||0)+" customers** from file";
          if(a.name==="import_vendors_from_file")return "Import **"+(a.input.vendors?.length||0)+" vendors** from file";
          if(a.name==="get_job_details")return "Pull details for **"+(a.input.job_id||"job")+"**";
          if(a.name==="bulk_edit_line_items")return "Bulk update **"+(a.input.filter_description||"all")+"** items on **"+(a.input.job_id||"job")+"**";
          if(a.name==="set_doc_status")return "Set **"+(a.input.doc_type||"document")+"** on **"+(a.input.job_id||"job")+"** to **"+(a.input.status||"")+"**";
          if(a.name==="schedule_followup")return "Schedule follow-up: **"+(a.input.text||"")+"** due **"+(a.input.due_date||"")+"**";
          if(a.name==="calculate_financials")return "Calculate financials for **"+(a.input.job_id||"all jobs")+"**";
          if(a.name==="export_data")return "Export **"+(a.input.type||"data")+"**"+(a.input.job_id?" for **"+a.input.job_id+"**":"");
          if(a.name==="create_transaction")return "Add "+(a.input.type||"expense")+": **$"+(a.input.amount||0)+"** -- "+(a.input.description||"transaction")+" ["+(a.input.category||"Uncategorized")+"]";
          if(a.name==="categorize_transaction")return "Categorize **"+(a.input.transaction_description||"transaction")+"** as **"+(a.input.category||"")+"**";
          if(a.name==="update_line_item")return "Update line item: **"+(a.input.item_description||a.input.item_id||"")+"**"+(a.input.updates?" >> "+Object.entries(a.input.updates).map(([k,v])=>k+"="+v).join(", "):"");
          if(a.name==="add_transactions"){const L=Array.isArray(a.input.transactions)?a.input.transactions:[];const tot=L.reduce((t2,r)=>{const v=_bkAmt(r&&r.amount);return t2+(isFinite(v)?v:0)},0);return "Add **"+L.length+" transaction"+(L.length!==1?"s":"")+"** totaling **"+_bkUsd(tot)+"**"+(a.input.account?" on **"+a.input.account+"**":"")+L.slice(0,8).map(r=>"\n"+_bkCell(r&&r.date)+" "+_bkUsd(_bkAmt(r&&r.amount)||0)+" "+_bkCell(String(r&&r.description||"").slice(0,60))+" ["+_bkCell((r&&r.category)||"Uncategorized")+"]").join("")+(L.length>8?"\n...and "+(L.length-8)+" more":"")}
          if(a.name==="update_transactions"||a.name==="delete_transactions"){const T=_bkTxns();const ids=Array.isArray(a.input.ids)?a.input.ids:[];return (a.name==="delete_transactions"?"Delete **":"Change **")+ids.length+" transaction"+(ids.length!==1?"s":"")+"**"+(a.name==="update_transactions"?": "+Object.entries(a.input.updates||{}).map(([k,v])=>"**"+k+"** to **"+v+"**").join(", "):"")+ids.slice(0,8).map(id=>{const t=T.find(x=>x.id===id);return "\n"+(t?_bkCell(t.date)+" "+_bkUsd(parseFloat(t.amount)||0)+" "+_bkCell(String(t.description||"").slice(0,60))+" ["+_bkCell(t.category||"Uncategorized")+"]":_bkCell(id)+" (not found)")}).join("")+(ids.length>8?"\n...and "+(ids.length-8)+" more":"")}
          if(a.name==="undo_last_action"){const gs=_undoLog();const g=a.input&&a.input.group_id?gs.find(x=>x.id===String(a.input.group_id)):gs.filter(x=>!x.undone&&(_bkRole==="admin"||x.by===_uUser())).pop();return g?"Undo the change from **"+_uWhen(g.at)+"** ("+g.entries.length+" record"+(g.entries.length!==1?"s":"")+"): "+(g.tools||[]).map(t=>t.label).join("; ").slice(0,300):"Undo the last change the Brain made"}
          if(a.name==="set_book_balances")return "Set QuickBooks book balances: "+(Array.isArray(a.input.lines)?a.input.lines:[]).map(l=>l&&(l.clear?"clear **"+_bkCell(l.line||l.account)+"**":"**"+_bkCell(l.line||l.account)+"** "+_bkUsd(_bkAmt(l.amount)||0)+" as of "+_bkCell(l.as_of))).join("; ");
          return a.name+"("+JSON.stringify(a.input).slice(0,60)+")";
        }).join("\n");
        setHistory(p=>[...p,{role:"assistant",content:(data._brainStreamedTextWithTools?"":(textBlocks?textBlocks+"\n\n":""))+"I'd like to take these actions:\n"+actionSummary,actions}]);
        setAnimatingIdx(history.length+1);setTimeout(()=>setAnimatingIdx(-1),800);
        }
      } else if(textBlocks){
        // Grounding check: a model code (or, after a catalogue lookup, a price) that is in no record,
        // no catalogue page and nothing the user typed came from nowhere. Send the Brain back once
        // to look it up or take it out; if it is still there, say so under the answer.
        const _gr=groundingGaps(textBlocks,groundingSources(ctx,convo),_vcRecs().map(r=>r.vendorName));
        if(_gr.any&&!_grRetried){
          _grRetried=true;
          if(data._brainStreamedTextOnly)setHistory(p=>{for(let k=p.length-1;k>=0;k--)if(p[k]&&p[k].role==="assistant")return p.filter((_,i)=>i!==k);return p;});
          convo=[...convo,{role:"assistant",content:_brainPassBack(data.content)},{role:"user",content:[{type:"text",text:groundingNudge(_gr)}]}];
          continue;
        }
        const citeText=(webCitations.length>0?"\n\n**Sources:**\n"+webCitations.slice(0,5).map(c=>"- ["+c.title+"]("+c.url+")").join("\n"):"")+(_gr.any?groundingNotice(_gr):"");
        if (data._brainStreamedTextOnly && streamPlaceholderIdx >= 0) {
          // The streaming path already displayed the text in a placeholder bubble.
          // Just append citations (if any) to that same bubble.
          if (citeText) {
            setHistory(p => {
              if (streamPlaceholderIdx >= p.length) return p;
              const next = [...p];
              const cur = next[streamPlaceholderIdx];
              next[streamPlaceholderIdx] = { ...cur, content: (cur.content || "") + citeText };
              return next;
            });
          }
          setAnimatingIdx(streamPlaceholderIdx);setTimeout(()=>setAnimatingIdx(-1),800);
        } else {
          setHistory(p=>[...p,{role:"assistant",content:textBlocks+citeText}]);
          setAnimatingIdx(history.length+1);setTimeout(()=>setAnimatingIdx(-1),800);
        }
      } else {
        // Nothing renderable came back -- no text and no tool calls. The usual cause
        // is a turn that spends its whole budget on an internal reasoning block and
        // stops at the token ceiling, which used to dump the raw API payload into the
        // conversation. Say something the user can act on instead, and keep the JSON
        // out of the transcript.
        const _stop=data&&data.stop_reason;
        const _blocks=Array.isArray(data&&data.content)?data.content:[];
        const _thinkOnly=_blocks.length>0&&_blocks.every(b=>b&&(b.type==="thinking"||b.type==="redacted_thinking"));
        const _msg=_stop==="max_tokens"
          ?"That answer ran past the length limit before I finished writing it. Nothing on your side was changed. Ask it again, or narrow it a little -- one job, one month, one vendor -- and I will get it in a single pass."
          :(_thinkOnly
            ?"I worked that one through but the response closed before the answer came back. Please ask it again."
            :"I did not get a usable answer back that time. Please ask again, and if it keeps happening let J know.");
        setHistory(p=>[...p,{role:"assistant",content:_msg}]);
      }
      break;
    }
  };
  const handleQuery = async () => {
    if (!brainQuery.trim() && !brainFile) return;
    const q = brainQuery.trim();
    setBrainQuery("");
    setHistory(p => [...p, { role: "user", content: (brainFile ? "[Attached: " + brainFile.name + "] " : "") + q }]);
    setBrainLoading(true);
    setPendingActions([]);
    try {
      const ctx = buildContext(q);
      // Build message content - include attached file if present
      let userContent = q;
      if (brainFile && /\.pdf$/i.test(brainFile.name)) brainCatalogFileRef.current = brainFile;
      if (brainFile && /\.pdf$/i.test(brainFile.name) && brainFile.size > 25 * 1024 * 1024) {
        // a catalogue-sized PDF is never sent to the model; it is held for ingest_vendor_catalog
        userContent = [{type:'text', text:'[Attached: '+brainFile.name+' ('+(brainFile.size/1048576).toFixed(0)+' MB PDF). It is too big to read page by page here. It is held ready for ingest_vendor_catalog, which loads a PDF as a vendor catalogue.]\n\n'+(q || 'Load this PDF as a vendor catalogue. If I did not say which vendor, ask me.')}];
        setBrainFileContext(null); setBrainFile(null); setBrainFilePreview(null);
      } else if (brainFile) {
        try {
          const fileBlocks = await processFileForBrain(brainFile);
          userContent = [...fileBlocks, {type:'text', text:(q || 'A file has been attached. Analyze it thoroughly: identify what type of document this is (quote, invoice, customer list, vendor list, price sheet, etc), extract ALL data including line items/rows/entries, and then tell me what you found and what actions you can take with it (create a job, import customers, import vendors, compare prices, etc). Be specific about the data you extracted.') + '\n\n[SYSTEM: The file content is embedded above. Read it directly. Do NOT call parse_uploaded_file. The data is already here in this message.]'}];
          // Save file context for follow-up messages
          const textBlock = fileBlocks.find(b => b.type === 'text');
          const hasDoc = fileBlocks.some(b => b.type === 'document' || b.type === 'image');
          setBrainFileContext({name: brainFile.name, content: textBlock?.text || '', blocks: fileBlocks, hasDoc});
          setBrainFile(null); setBrainFilePreview(null);
        } catch(e) {
          notify('File error: ' + e.message, 'error');
          setHistory(p => [...p, {role:"assistant", content: "I couldn't read that file. " + e.message + "\n\nPlease try again with a different file or format."}]);
          setBrainFile(null); setBrainFilePreview(null);
          setBrainLoading(false);
          return;
        }
      } else if (brainFileContext) {
        // Include file context in follow-up messages so the AI remembers the file
        if (brainFileContext.hasDoc && brainFileContext.blocks) {
          // For PDFs/images, re-send the actual document/image blocks so Claude can see them
          userContent = [...brainFileContext.blocks, {type:'text', text:q + '\n\n[SYSTEM: The previously attached file "' + brainFileContext.name + '" is embedded above. Read it directly.]'}];
        } else {
          userContent = [{type:'text', text:'[Context: Previously uploaded file "' + brainFileContext.name + '" -- the full file content is below. Read it directly, do NOT call parse_uploaded_file.]\n' + (brainFileContext.content || '').slice(0, 30000) + '\n\n' + q}];
        }
      }
      const msgs = [...history.filter(h=>h.role==="user"||h.role==="assistant").slice(-8).map(h=>({role:h.role,content:typeof h.content==="string"?h.content:h.content})),{role:"user",content:userContent}];
      brainAgentRef.current=null;
      await runBrainAgent(msgs, ctx, 0);
    } catch (err) {
      setHistory(p => [...p, { role: "assistant", content: "Connection error: " + err.message }]);
    }
    setBrainLoading(false);
    // Auto-log interaction to memory
    try{const el=brainMemory.find(m=>m.title==="InteractionLog");let log=[];if(el){try{log=JSON.parse(JSON.parse(el.content).text||"[]")}catch{}}log.push({q:q.slice(0,80),t:new Date().toISOString().split("T")[0]});if(log.length>50)log=log.slice(-50);updateMemory("InteractionLog",JSON.stringify(log),{type:"auto"})}catch(e){}
  };


  // Execute pending actions after user confirms
  const executeActions=async()=>{
    if(brainCatalogExecuting.current)return;
    brainCatalogExecuting.current=true;
    try {
    setBrainLoading(true);
    const results=[];
    // (Oct 7 2026) Record what this confirmed batch changes so it can be undone.
    const _ug={id:'UG-'+Date.now().toString(36)+Math.random().toString(36).slice(2,6),at:new Date().toISOString(),by:_uUser(),tools:[],entries:[]};
    brainUndoRec.current=_ug;
    try{
      for(const action of pendingActions){
        const result=await executeTool(action.name,action.input,action.catalogProposal);
        results.push({...action,result});
        if(result&&result.success)_ug.tools.push({name:action.name,label:(action.name.replace(/_/g,' ')+': '+String(result.message||'done')).replace(/\s+/g,' ').slice(0,160)});
      }
    }finally{brainUndoRec.current=null}
    const _uSaved=_ug.entries.length>0&&_ug.tools.length>0;
    if(_uSaved){try{_undoWrite([..._undoLog(),_ug])}catch{}}
    const summary=results.map(r=>r.result.success?"Done: "+r.result.message:"Failed: "+(r.result.error||"Unknown error")).join("\n");
    setHistory(p=>[...p,{role:"assistant",content:summary,actionResults:results,undoGroupId:_uSaved?_ug.id:null}]);
    setPendingActions([]);
    notify(results.filter(r=>r.result.success).length+" action"+(results.length!==1?"s":"")+" completed");
    setAnimatingIdx(history.length+1);setTimeout(()=>setAnimatingIdx(-1),800);
    const _ag=brainAgentRef.current;brainAgentRef.current=null;
    if(_ag&&_ag.step<BRAIN_AGENT_STEPS*2){
      try{
        // Let the writes render so the next step reads fresh records.
        await new Promise(r=>setTimeout(r,60));
        const _live=brainLiveRef.current||{};
        const _q=(()=>{for(let k=history.length-1;k>=0;k--){if(history[k]&&history[k].role==="user")return String(history[k].content||"")}return ""})();
        const _ctx=_live.buildContext?_live.buildContext(_q):buildContext(_q);
        await runBrainAgent([..._ag.convo,{role:"user",content:(_ag.ids||[]).map(id=>{const r=results.find(x=>x.id===id);return _brainToolResult(id,r?r.result:{success:false,error:'Not run.'})})}],_ctx,_ag.step+1);
      }catch(e){setHistory(p=>[...p,{role:"assistant",content:"Connection error: "+((e&&e.message)||String(e))}])}
    }
    } finally {setBrainLoading(false);brainCatalogExecuting.current=false;}
  };
  // The Undo button under a result asks for the same confirmation as "undo that" in chat.
  const proposeUndo=(gid)=>{const g=_undoLog().find(x=>x.id===gid);if(!g||g.undone){notify('That change was already undone','error');return}brainAgentRef.current=null;const act={id:'undo_'+Date.now(),name:'undo_last_action',input:{group_id:gid},status:'pending'};setPendingActions([act]);setHistory(p=>[...p,{role:"assistant",content:"I'd like to take these actions:\nUndo the change from **"+_uWhen(g.at)+"** ("+g.entries.length+" record"+(g.entries.length!==1?"s":"")+"): "+(g.tools||[]).map(t=>t.label).join("; ").slice(0,300),actions:[act]}])};
  const cancelActions=()=>{if(brainCatalogExecuting.current)return;brainAgentRef.current=null;setPendingActions([]);setHistory(p=>[...p,{role:"assistant",content:"Actions cancelled. No changes were made."}])};


  const renderMsg = (msg) => {
    const text=typeof msg.content==="string"?msg.content:JSON.stringify(msg.content);
    const hasActions=msg.actions&&msg.actions.length>0;
    const hasResults=msg.actionResults&&msg.actionResults.length>0;
    // Parse markdown tables from text
    const renderContent=(text)=>{
      const lines=text.split("\n");
      const result=[];let i=0;
      while(i<lines.length){
        // Detect markdown table: line with |, next line with |---|
        if(lines[i]&&lines[i].includes("|")&&lines[i].trim().startsWith("|")&&i+1<lines.length&&lines[i+1]&&/^\|[\s\-:|]+\|$/.test(lines[i+1].trim())){
          const headers=lines[i].split("|").slice(1,-1).map(h=>h.trim());
          i+=2; // skip header and separator
          const rows=[];
          while(i<lines.length&&lines[i]&&lines[i].includes("|")&&lines[i].trim().startsWith("|")){
            rows.push(lines[i].split("|").slice(1,-1).map(c=>c.trim()));i++;
          }
          result.push(<div key={"tbl-"+i} style={{overflowX:"auto",margin:"8px 0",borderRadius:8,border:"1px solid rgba(255,255,255,0.06)"}}>
            <table style={{width:"100%",borderCollapse:"collapse",fontSize:11,minWidth:Math.max(400,headers.length*100)}}>
              <thead><tr style={{background:"#0a0a0a"}}>{headers.map((h,hi)=><th key={hi} style={{padding:"6px 8px",textAlign:hi>0&&/^\$|^\d/.test(rows[0]?.[hi]||"")?"right":"left",fontWeight:600,color:"#737373",fontSize:10,textTransform:"uppercase",letterSpacing:0.5,borderBottom:"1px solid #222",whiteSpace:"nowrap"}}>{h}</th>)}</tr></thead>
              <tbody>{rows.map((row,ri)=><tr key={ri} style={{borderBottom:"1px solid rgba(255,255,255,0.03)"}}>{row.map((cell,ci)=>{
                const isNum=/^\$?[\d,.]+%?$/.test(cell.trim());
                const isMoney=/^\$/.test(cell.trim());
                return <td key={ci} style={{padding:"5px 8px",textAlign:isNum?"right":"left",color:isMoney?"#2dd4bf":ci===0?"#e5e5e5":"#a3a3a3",fontFamily:isNum?"'JetBrains Mono',monospace":"inherit",fontSize:11,fontWeight:isMoney?600:400}}>{cell}</td>;
              })}</tr>)}</tbody>
            </table>
          </div>);
          continue;
        }
        const line=lines[i];
        const bold=line.replace(/\*\*([^*]+)\*\*/g,"<strong>$1</strong>").replace(/`([^`]+)`/g,'<code style="background:#1a1a1a;padding:1px 5px;borderRadius:4;fontSize:11;fontFamily:JetBrains Mono,monospace;color:#2dd4bf">$1</code>').replace(/\[([^\]<>]+)\]\((https:\/\/[^)\s"'<>]+)\)/g,'<a href="$2" target="_blank" rel="noopener noreferrer" style="color:#2dd4bf;text-decoration:underline">$1</a>');
        const _im=/^!\[([^\]<>]*)\]\((https:\/\/kogjthgceejpzxnekprr\.supabase\.co\/storage\/v1\/object\/public\/[^)\s"'<>]+)\)\s*$/.exec(line);
        // Headings
        if(_im)result.push(<a key={i} href={_im[2]} target="_blank" rel="noopener noreferrer" style={{display:"block",margin:"8px 0",maxWidth:560,borderRadius:10,overflow:"hidden",border:"1px solid rgba(255,255,255,0.08)",background:"#fff"}}><img src={_im[2]} alt={_im[1]} loading="lazy" style={{display:"block",width:"100%",height:"auto"}}/></a>);
        else if(line.startsWith("### "))result.push(<div key={i} style={{fontSize:14,fontWeight:700,color:"#e5e5e5",margin:"12px 0 4px",borderBottom:"1px solid #1a1a1a",paddingBottom:4}} dangerouslySetInnerHTML={{__html:bold.slice(4)}}/>);
        else if(line.startsWith("## "))result.push(<div key={i} style={{fontSize:15,fontWeight:800,color:"#f0f0f0",margin:"14px 0 6px",borderBottom:"1px solid #222",paddingBottom:6}} dangerouslySetInnerHTML={{__html:bold.slice(3)}}/>);
        // Suggested follow-ups
        else if(line.startsWith(">> "))result.push(<div key={i} onClick={()=>{setBrainQuery(line.slice(3));setTimeout(handleQuery,50)}} style={{padding:"6px 12px",margin:"3px 0",borderRadius:8,border:"1px solid rgba(45,212,191,0.12)",background:"rgba(45,212,191,0.03)",color:"#2dd4bf",fontSize:12,cursor:"pointer",transition:"all 0.15s"}} onMouseEnter={e=>{e.currentTarget.style.background="rgba(45,212,191,0.08)"}} onMouseLeave={e=>{e.currentTarget.style.background="rgba(45,212,191,0.03)"}}>{line.slice(3)}</div>);
        // Bullet lists
        else if(line.startsWith("- ")||line.startsWith("* "))result.push(<div key={i} style={{display:"flex",gap:8,padding:"2px 0"}}><div style={{width:4,height:4,borderRadius:"50%",background:"#2dd4bf",marginTop:8,flexShrink:0}}/><span dangerouslySetInnerHTML={{__html:bold.slice(2)}}/></div>);
        // Numbered lists
        else if(/^\d+\.\s/.test(line)){const numEnd=line.indexOf('. ');result.push(<div key={i} style={{display:"flex",gap:8,padding:"2px 0"}}><span style={{color:"#2dd4bf",fontWeight:600,fontSize:12,minWidth:16,flexShrink:0}}>{line.slice(0,numEnd+1)}</span><span dangerouslySetInnerHTML={{__html:bold.slice(numEnd+2)}}/></div>)}
        // Bold text
        else if(bold!==line)result.push(<div key={i} style={{padding:"2px 0"}} dangerouslySetInnerHTML={{__html:bold}}/>);
        else result.push(<div key={i} style={{padding:"2px 0",minHeight:line?"auto":8}}>{line}</div>);
        i++;
      }
      return result;
    };
    return <div>
      {renderContent(text)}
      {/* Show View Job button when an action result created a job */}
      {hasResults&&msg.actionResults.some(r=>r.result.success&&r.result.message&&/Created job/.test(r.result.message))&&(()=>{
        const m=msg.actionResults.find(r=>r.result.message&&/Created job/.test(r.result.message));
        const jidMatch=m?.result.message.match(/\((JOB-[^)]+)\)/);
        return jidMatch?<button onClick={()=>{window._brainNavJob=jidMatch[1];setPage("jobs")}} style={{marginTop:8,padding:"8px 16px",borderRadius:10,border:"1px solid rgba(45,212,191,0.2)",background:"rgba(45,212,191,0.06)",color:"#2dd4bf",fontSize:12,fontWeight:600,cursor:"pointer",fontFamily:"inherit",display:"flex",alignItems:"center",gap:6,transition:"all 0.15s"}} onMouseEnter={e=>{e.currentTarget.style.background="rgba(45,212,191,0.12)"}} onMouseLeave={e=>{e.currentTarget.style.background="rgba(45,212,191,0.06)"}}>View Job: {jidMatch[1]}</button>:null;
      })()}
      {hasActions&&pendingActions.length>0&&<div style={{marginTop:12,padding:"12px 16px",background:"linear-gradient(135deg,rgba(167,139,250,0.06),rgba(45,212,191,0.04))",border:"1px solid rgba(167,139,250,0.15)",borderRadius:12}}>
        <div style={{display:"flex",alignItems:"center",gap:6,marginBottom:10}}><div style={{width:8,height:8,borderRadius:"50%",background:"#a78bfa",animation:"pulse 1.5s infinite"}}/><span style={{fontSize:12,fontWeight:700,color:"#a78bfa",letterSpacing:0.5}}>ACTIONS READY</span></div>
        {pendingActions.map((a,i)=><div key={i} style={{display:"flex",alignItems:"center",gap:8,padding:"6px 0",fontSize:12,color:"#d4d4d4"}}><div style={{width:6,height:6,borderRadius:2,background:"#a78bfa",flexShrink:0}}/><span>{a.name.replace(/_/g," ")}: <strong>{a.name==="update_job"?(a.input.job_id||"")+" >> "+Object.entries(a.input.updates||{}).map(([k,v])=>k+"="+v).join(", "):a.name==="create_job"?a.input.name:a.name==="create_task"?a.input.text:a.name==="mark_items_received"?a.input.job_id:a.name==="navigate_to_page"?a.input.page:JSON.stringify(a.input).slice(0,60)}</strong></span></div>)}
        <div style={{display:"flex",gap:8,marginTop:12}}>
          <button onClick={executeActions} style={{padding:"8px 20px",borderRadius:10,border:"none",background:"linear-gradient(135deg,#2dd4bf,#14b8a6)",color:"#000",fontWeight:700,fontSize:13,cursor:"pointer",fontFamily:"inherit",boxShadow:"0 4px 16px rgba(45,212,191,0.3)",transition:"all 0.2s"}} onMouseEnter={e=>{e.currentTarget.style.transform="translateY(-1px)"}} onMouseLeave={e=>{e.currentTarget.style.transform="translateY(0)"}}>Confirm</button>
          <button onClick={cancelActions} style={{padding:"8px 16px",borderRadius:10,border:"1px solid #333",background:"transparent",color:"#737373",fontSize:13,cursor:"pointer",fontFamily:"inherit",transition:"all 0.15s"}} onMouseEnter={e=>{e.currentTarget.style.color="#f87171"}} onMouseLeave={e=>{e.currentTarget.style.color="#737373"}}>Cancel</button>
        </div>
      </div>}
      {hasResults&&msg.undoGroupId&&!pendingActions.length&&(()=>{const g=_undoLog().find(x=>x.id===msg.undoGroupId);return g&&!g.undone?<button className="brain-undo" onClick={()=>proposeUndo(msg.undoGroupId)} style={{marginTop:8,padding:"5px 12px",borderRadius:8,border:"1px solid #333",background:"transparent",color:"#a3a3a3",fontSize:11.5,cursor:"pointer",fontFamily:"inherit"}}>Undo</button>:g&&g.undone?<div className="brain-undone" style={{marginTop:8,fontSize:11,color:"#737373"}}>Undone</div>:null})()}
      {hasResults&&<div style={{marginTop:10}}>
        {msg.actionResults.map((r,i)=><div key={i} style={{display:"flex",alignItems:"center",gap:8,padding:"6px 10px",marginBottom:4,borderRadius:8,background:r.result.success?"rgba(52,211,153,0.06)":"rgba(248,113,113,0.06)",border:"1px solid "+(r.result.success?"rgba(52,211,153,0.12)":"rgba(248,113,113,0.12)"),fontSize:12}}>
          <div style={{width:18,height:18,borderRadius:"50%",background:r.result.success?"#34d399":"#f87171",display:"flex",alignItems:"center",justifyContent:"center",flexShrink:0}}><span style={{color:"#000",fontSize:11,fontWeight:700}}>{r.result.success?"✓":"!"}</span></div>
          <span style={{color:r.result.success?"#34d399":"#f87171"}}>{r.result.message||r.result.error}</span>
        </div>)}
      </div>}
    </div>;
  };


  return <div className="brain-page" style={{display:"flex",flexDirection:"column",height:"calc(100vh - 80px)",background:"#000"}}>
    <div style={{display:"flex",alignItems:"center",gap:8,padding:"12px 16px",flexShrink:0}}>
      <div style={{width:10,height:10,borderRadius:"50%",background:"#34d399",boxShadow:"0 0 8px #34d39980"}}/>
      <span style={{fontSize:13,color:"#34d399",fontWeight:600}}>Live</span>
      <span style={{fontSize:13,fontWeight:700,color:"#f0f0f0"}}>Brain</span>
      <span style={{fontSize:11,color:"#333"}}>|</span>
      <span style={{fontSize:11,color:"#525252"}}>{jobs.length} jobs, {vendors.length} vendors, {customers.length} customers</span>
      <div style={{marginLeft:"auto",display:"flex",gap:4}}>
        {history.length>1&&<button onClick={()=>{setBrainHistory([history[0]]);setPendingActions([]);setBrainFileContext(null)}} title="Clear chat" style={{padding:"4px 10px",borderRadius:6,border:"1px solid #222",background:"transparent",color:"#525252",fontSize:11,cursor:"pointer",fontFamily:"inherit",transition:"all 0.15s"}} onMouseEnter={e=>{e.currentTarget.style.color="#f87171";e.currentTarget.style.borderColor="#f8717130"}} onMouseLeave={e=>{e.currentTarget.style.color="#525252";e.currentTarget.style.borderColor="#222"}}>Clear</button>}
      </div>
    </div>
    <div ref={chatRef} style={{flex:1,overflowY:"auto",padding:"8px 16px",display:"flex",flexDirection:"column",gap:8,background:"#000",minHeight:0}}>
      {history.map((msg,i)=><div key={i} style={{display:"flex",justifyContent:msg.role==="user"?"flex-end":"flex-start",animation:i===animatingIdx?"fadeUp 0.5s ease-out":"none"}}>
        {msg.role==="user"?
          <div style={{maxWidth:"75%",padding:"10px 16px",borderRadius:"18px 18px 4px 18px",background:"#1a1a1a",border:"1px solid #222",color:"#f0f0f0",fontSize:13,lineHeight:1.6}}>{msg.content}</div>
        :msg.role==="system"?
          <div style={{maxWidth:"85%",padding:"10px 0",color:"#525252",fontSize:13,lineHeight:1.6,fontStyle:"italic"}}>{msg.content}</div>
        :
          <div style={{maxWidth:"85%",padding:"2px 0",color:"#d4d4d4",fontSize:13,lineHeight:1.7,animation:i===animatingIdx?"fadeUp 0.5s ease-out":"none"}}>{renderMsg(msg)}{isStreaming&&i===history.length-1&&<span style={{display:"inline-block",width:8,height:14,marginLeft:2,verticalAlign:"middle",background:"#2dd4bf",borderRadius:1,animation:"brainCursor 0.9s steps(2) infinite"}}/>}</div>
        }
      </div>)}
      {brainLoading&&!isStreaming&&<div style={{display:"flex",gap:4,padding:"8px 0"}}><div style={{width:6,height:6,borderRadius:"50%",background:"#2dd4bf",animation:"pulse 1s infinite"}}/>
        <div style={{width:6,height:6,borderRadius:"50%",background:"#2dd4bf",animation:"pulse 1s infinite 0.2s"}}/>
        <div style={{width:6,height:6,borderRadius:"50%",background:"#2dd4bf",animation:"pulse 1s infinite 0.4s"}}/></div>}
    </div>
    {/* Brain-drafted email -- editable inline before send */}
    {pendingBrainEmail&&<div style={{padding:"12px 16px",flexShrink:0,borderTop:"1px solid #111",background:"linear-gradient(135deg,rgba(167,139,250,0.04),rgba(45,212,191,0.03))"}}>
      <div style={{display:"flex",alignItems:"center",gap:8,marginBottom:10}}>
        <div style={{width:8,height:8,borderRadius:"50%",background:"#a78bfa",animation:"pulse 1.5s infinite"}}/>
        <span style={{fontSize:11,fontWeight:700,color:"#a78bfa",letterSpacing:0.5,fontFamily:"'JetBrains Mono',monospace"}}>EMAIL DRAFT READY</span>
        {pendingBrainEmail.toLabel&&<span style={{fontSize:11,color:"#a3a3a3"}}>to {pendingBrainEmail.toLabel}</span>}
        <button onClick={()=>setPendingBrainEmail(null)} style={{marginLeft:"auto",background:"transparent",border:"1px solid #1a1a1a",color:"#a3a3a3",cursor:"pointer",fontSize:10,fontFamily:"'JetBrains Mono',monospace",padding:"4px 10px",borderRadius:5}} onMouseEnter={e=>{e.currentTarget.style.color="#f87171";e.currentTarget.style.borderColor="#f8717130"}} onMouseLeave={e=>{e.currentTarget.style.color="#a3a3a3";e.currentTarget.style.borderColor="#1a1a1a"}}>DISCARD</button>
      </div>
      <div style={{display:"grid",gridTemplateColumns:"60px 1fr",gap:6,marginBottom:6,alignItems:"center"}}>
        <label style={{fontSize:11,color:"#c4c4c4",fontFamily:"'JetBrains Mono',monospace"}}>From:</label>
        <input value={pendingBrainEmail.from||''} onChange={e=>setPendingBrainEmail({...pendingBrainEmail,from:e.target.value})} placeholder="your@mwfurnishings.com" style={{padding:"6px 10px",background:"#0a0a0a",border:"1px solid #1a1a1a",borderRadius:6,color:"#f0f0f0",fontSize:12,fontFamily:"inherit",outline:"none"}}/>
        <label style={{fontSize:11,color:"#c4c4c4",fontFamily:"'JetBrains Mono',monospace"}}>To:</label>
        <input value={pendingBrainEmail.to||''} onChange={e=>setPendingBrainEmail({...pendingBrainEmail,to:e.target.value})} placeholder="recipient@email.com" style={{padding:"6px 10px",background:"#0a0a0a",border:"1px solid #1a1a1a",borderRadius:6,color:"#f0f0f0",fontSize:12,fontFamily:"inherit",outline:"none"}}/>
        <label style={{fontSize:11,color:"#c4c4c4",fontFamily:"'JetBrains Mono',monospace"}}>Subject:</label>
        <input value={pendingBrainEmail.subject||''} onChange={e=>setPendingBrainEmail({...pendingBrainEmail,subject:e.target.value})} placeholder="Subject" style={{padding:"6px 10px",background:"#0a0a0a",border:"1px solid #1a1a1a",borderRadius:6,color:"#f0f0f0",fontSize:12,fontFamily:"inherit",outline:"none"}}/>
      </div>
      <textarea value={pendingBrainEmail.body||''} onChange={e=>setPendingBrainEmail({...pendingBrainEmail,body:e.target.value})} placeholder="Email body" rows={16} style={{width:"100%",padding:"8px 12px",background:"#0a0a0a",border:"1px solid #1a1a1a",borderRadius:6,color:"#f0f0f0",fontSize:12,fontFamily:"inherit",outline:"none",resize:"vertical",minHeight:320,boxSizing:"border-box",lineHeight:1.5}}/>
      <div style={{display:"flex",gap:6,marginTop:8,alignItems:"center"}}>
        <button onClick={async()=>{
          if(!pendingBrainEmail.to||!pendingBrainEmail.subject||!pendingBrainEmail.body){notify("Fill in To, Subject, and Body","error");return}
          if(!pendingBrainEmail.from){notify("Fill in From email address","error");return}
          // Format-check the From field locally so the user gets a clear message
          // instead of Resend's cryptic "Invalid reply_to field" error.
          {
            const _f=String(pendingBrainEmail.from).trim();
            const _bare2=/^[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}$/;
            const _named2=/^.+\s*<\s*[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}\s*>$/;
            if(!_bare2.test(_f)&&!_named2.test(_f)){notify("From must be a valid email address (e.g. lisa@mwfurnishings.com)","error");setBrainEmailSending(false);return}
            // Same check on To so we surface bad recipients before the send too.
            const _t=String(pendingBrainEmail.to||"").trim();
            if(!_bare2.test(_t)&&!_named2.test(_t)){notify("To must be a valid email address","error");setBrainEmailSending(false);return}
          }
          setBrainEmailSending(true);
          try{
            const bodyHtml=(pendingBrainEmail.body||'').split('\n').map(l=>l.trim()===''?'<br/>':'<p style="font-size:14px;color:#222;line-height:1.6;margin:0 0 8px;text-align:left">'+l.replace(/</g,'&lt;')+'</p>').join('');
            const wrapper='<div style="font-family:Arial,Helvetica,sans-serif;background:#fff;color:#111;padding:24px;text-align:left">'+bodyHtml+'</div>';
            const resp=await authFetch('/api/send-email',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({to:pendingBrainEmail.to,from:pendingBrainEmail.from,subject:pendingBrainEmail.subject,html:wrapper})});
            const data=await resp.json();
            if(resp.ok){notify("Email sent to "+pendingBrainEmail.to);setPendingBrainEmail(null)}
            else{notify("Email error: "+(data.error||"Failed"),"error")}
          }catch(e){notify("Network error: "+e.message,"error")}
          setBrainEmailSending(false);
        }} disabled={brainEmailSending} style={{padding:"8px 20px",borderRadius:10,border:"none",background:brainEmailSending?"#1a1a1a":"linear-gradient(135deg,#2dd4bf,#14b8a6)",color:brainEmailSending?"#525252":"#000",fontWeight:700,fontSize:13,cursor:brainEmailSending?"wait":"pointer",fontFamily:"inherit",boxShadow:brainEmailSending?"none":"0 4px 16px rgba(45,212,191,0.3)",transition:"all 0.2s"}}>{brainEmailSending?"Sending...":"Send Email"}</button>
        <button onClick={()=>setPendingBrainEmail(null)} disabled={brainEmailSending} style={{padding:"8px 16px",borderRadius:10,border:"1px solid #333",background:"transparent",color:"#a3a3a3",fontSize:13,cursor:"pointer",fontFamily:"inherit",transition:"all 0.15s"}}>Cancel</button>
        <span style={{marginLeft:"auto",fontSize:10,color:"#a3a3a3",fontFamily:"'JetBrains Mono',monospace"}}>Edit any field above before sending</span>
      </div>
    </div>}
    {history.length<=1&&<div style={{display:"flex",flexWrap:"wrap",gap:6,padding:"8px 16px",flexShrink:0,maxHeight:"40vh",overflowY:"auto"}}>{suggestedQueries.map(q=><button key={q} onClick={()=>{setBrainQuery(q);setTimeout(handleQuery,50)}} style={{padding:"6px 12px",borderRadius:8,border:"1px solid #1a1a1a",background:"transparent",color:"#525252",fontSize:11,cursor:"pointer",fontFamily:"inherit",transition:"all 0.2s"}} onMouseEnter={e=>{e.currentTarget.style.borderColor="#2dd4bf30";e.currentTarget.style.color="#2dd4bf"}} onMouseLeave={e=>{e.currentTarget.style.borderColor="#1a1a1a";e.currentTarget.style.color="#525252"}}>{q}</button>)}</div>}
    <div style={{display:"flex",gap:8,padding:"12px 16px",background:"#000",flexShrink:0,borderTop:"1px solid #111",alignItems:"center"}}>
      <input ref={brainFileRef} type="file" accept=".pdf,.png,.jpg,.jpeg,.gif,.webp,.heic,.heif,.xls,.xlsx,.xlsm,.csv,.tsv,.txt,.json,.md,.doc,.docx,application/pdf,image/*,text/*" onChange={e=>{
        const f=e.target.files?.[0];
        if(f){
          const MAX=30*1024*1024;
          if(f.size>MAX&&!/\.pdf$/i.test(f.name)){notify('File too large: '+(f.size/1024/1024).toFixed(1)+'MB. Max 30MB.','error');e.target.value='';return}
          if(f.size===0){notify('File appears to be empty','error');e.target.value='';return}
          setBrainFile(f);setBrainFilePreview(f.name);notify("File attached: "+f.name);
        }
        e.target.value="";
      }} style={{display:"none"}}/>
      {brainFileContext&&!brainFile&&!brainFilePreview&&<div style={{display:"flex",alignItems:"center",gap:4,padding:"3px 8px",background:"rgba(45,212,191,0.05)",borderRadius:12,fontSize:10,color:"#525252",maxWidth:110,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap",flexShrink:0}}><svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z"/><path d="M14 2v6h6"/></svg>{brainFileContext.name}<span onClick={()=>setBrainFileContext(null)} style={{cursor:"pointer",marginLeft:2,color:"#444",fontSize:12,padding:"0 4px",minHeight:24,display:"inline-flex",alignItems:"center"}}>x</span></div>}
      {brainFilePreview&&<div style={{display:"flex",alignItems:"center",gap:4,padding:"3px 8px",background:"rgba(45,212,191,0.08)",borderRadius:12,fontSize:11,color:"#2dd4bf",maxWidth:120,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap",flexShrink:0}}><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{flexShrink:0}}><path d="M21.44 11.05l-9.19 9.19a6 6 0 01-8.49-8.49l9.19-9.19a4 4 0 015.66 5.66l-9.2 9.19a2 2 0 01-2.83-2.83l8.49-8.48"/></svg>{brainFilePreview}<span onClick={()=>{setBrainFile(null);setBrainFilePreview(null)}} style={{cursor:"pointer",marginLeft:2,color:"#737373",fontSize:14,padding:"0 4px",minHeight:24,display:"inline-flex",alignItems:"center"}}>×</span></div>}
      <button onClick={()=>brainFileRef.current?.click()} aria-label="Attach a file" title="Attach a file (PDF, image, Excel, CSV, Word)" style={{background:"transparent",border:"none",cursor:"pointer",color:brainFile?"#2dd4bf":"#525252",fontSize:18,padding:"10px 10px",borderRadius:8,transition:"color 0.15s",flexShrink:0,display:"flex",alignItems:"center",justifyContent:"center",minWidth:40,minHeight:40,touchAction:"manipulation"}} onMouseEnter={e=>{e.currentTarget.style.color="#2dd4bf"}} onMouseLeave={e=>{if(!brainFile)e.currentTarget.style.color="#525252"}}><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21.44 11.05l-9.19 9.19a6 6 0 01-8.49-8.49l9.19-9.19a4 4 0 015.66 5.66l-9.2 9.19a2 2 0 01-2.83-2.83l8.49-8.48"/></svg></button>
      <input value={brainQuery} onChange={e=>setBrainQuery(e.target.value)} onKeyDown={e=>{if(e.key==="Enter"&&!isCleaningTranscript)handleQuery()}} placeholder={isCleaningTranscript?"Cleaning up transcript...":isListening?"Listening... click DONE when finished":brainFile?"Ask about "+brainFile.name+"...":brainFileContext?"Ask about "+brainFileContext.name+"...":"Ask the Brain anything..."} style={{flex:1,padding:"10px 16px",background:"#0a0a0a",border:isCleaningTranscript?"1px solid rgba(167,139,250,0.4)":isListening?"1px solid rgba(248,113,113,0.4)":brainFile?"1px solid rgba(45,212,191,0.2)":"1px solid #1a1a1a",borderRadius:24,color:"#f0f0f0",fontSize:13,outline:"none",fontFamily:"inherit",transition:"border-color 0.3s"}} onFocus={e=>{if(!isListening)e.currentTarget.style.borderColor="#2dd4bf30"}} onBlur={e=>{if(!isListening&&!brainFile)e.currentTarget.style.borderColor="#1a1a1a"}}/>
      <button onClick={startListening} title={isListening?"Click to stop dictation":"Voice input (continuous)"} style={{width:40,height:40,borderRadius:20,border:"none",background:isListening?"rgba(248,113,113,0.15)":"#0a0a0a",color:isListening?"#f87171":"#525252",cursor:"pointer",display:"flex",alignItems:"center",justifyContent:"center",transition:"all 0.2s",flexShrink:0,position:"relative"}} onMouseEnter={e=>{if(!isListening)e.currentTarget.style.color="#2dd4bf"}} onMouseLeave={e=>{if(!isListening)e.currentTarget.style.color="#525252"}}>{isListening&&<div style={{position:"absolute",inset:-2,borderRadius:22,border:"2px solid #f87171",animation:"pulse 1.5s infinite",opacity:0.6}}/>}{isListening?<span style={{fontSize:10,fontWeight:700,letterSpacing:0.5}}>DONE</span>:<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" y1="19" x2="12" y2="22"/></svg>}</button>
      <button onClick={handleQuery} disabled={brainLoading} style={{width:40,height:40,borderRadius:20,border:"none",background:brainQuery.trim()?"#2dd4bf":"#1a1a1a",color:brainQuery.trim()?"#000":"#333",cursor:"pointer",display:"flex",alignItems:"center",justifyContent:"center",transition:"all 0.2s",flexShrink:0}} onMouseEnter={e=>{if(brainQuery.trim())e.currentTarget.style.background="#34d399"}} onMouseLeave={e=>{e.currentTarget.style.background=brainQuery.trim()?"#2dd4bf":"#1a1a1a"}}><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M12 19V5M5 12l7-7 7 7"/></svg></button>
    </div>
  </div>;
}
// The files a customer attached in the Furniture Planner (midwestaios.com/plan): floor plans, room photos, drawings.
// They live in the private planner-attachments bucket; each opens by its exact path from this card.
function PlannerFiles({prospect,notify}){
  const files=(Array.isArray(prospect&&prospect.planRequests)?prospect.planRequests:[]).flatMap(q=>(Array.isArray(q&&q.attachments)?q.attachments:[]).map(f=>({...f,at:q.at})));
  const seen=new Set();const list=files.filter(f=>f&&f.path&&!seen.has(f.path)&&seen.add(f.path));
  if(!list.length)return null;
  return <div style={{marginTop:14}} data-planner-files={list.length}>
    <div style={{fontSize:12,color:'#525252',fontFamily:"'JetBrains Mono',monospace",textTransform:'uppercase',letterSpacing:1,marginBottom:6}}>PLANNER FILES ({list.length})</div>
    <div style={{display:'flex',gap:8,flexWrap:'wrap'}}>{list.map(f=>
      <button key={f.path} type="button" onClick={async()=>{if(!(await openPlannerFile(f,authFetch)))notify('Could not open '+f.name+'. Try again.')}} title={'Open '+f.name}
        style={{display:'flex',alignItems:'center',gap:10,maxWidth:320,padding:'8px 12px',borderRadius:8,background:'#0f0f0f',border:'1px solid #262626',color:'#f0f0f0',cursor:'pointer',textAlign:'left'}}
        onMouseEnter={e=>{e.currentTarget.style.borderColor='#2dd4bf'}} onMouseLeave={e=>{e.currentTarget.style.borderColor='#262626'}}>
        <span style={{flex:'0 0 auto',fontSize:10,fontWeight:700,color:'#2dd4bf',border:'1px solid #2dd4bf30',background:'#2dd4bf10',borderRadius:5,padding:'3px 6px',fontFamily:"'JetBrains Mono',monospace",letterSpacing:0.5}}>{(PLANNER_FILE_KIND[plannerFileKind(f.type)]||'File').toUpperCase()}</span>
        <span style={{minWidth:0}}><span style={{display:'block',fontSize:12.5,fontWeight:600,whiteSpace:'nowrap',overflow:'hidden',textOverflow:'ellipsis'}}>{f.name}</span><span style={{display:'block',fontSize:11,color:'#737373',fontFamily:"'JetBrains Mono',monospace"}}>{plannerFileSize(f.size)}{f.at?' >> '+String(f.at).slice(0,10):''}</span></span>
      </button>)}</div>
  </div>;
}
function ProspectsPage({reps,customSops,addSop,deleteSop,notify,currentUser,userRepId,setPage,setFocusSopId}){
  const [search,setSearch]=useState('');
  const [statusFilter,setStatusFilter]=useState('all');
  const [stateFilter,setStateFilter]=useState('all');
  const [repFilter,setRepFilter]=useState('all');
  const [typeFilter,setTypeFilter]=useState('all');
  const [sortCol,setSortCol]=useState('rank');
  const [sortDir,setSortDir]=useState('asc');
  const [editing,setEditing]=useState(null);
  const [editForm,setEditForm]=useState({});
  const [showAdd,setShowAdd]=useState(false);
  const [addForm,setAddForm]=useState({name:'',title:'',company:'',email:'',phone:'',city:'',state:'',linkedin:'',website:'',twitter:'',employees:'',status:'New',notes:'',address:'',assignedRep:'',revenue:'',funding:'',type:''});
  const [selected,setSelected]=useState(new Set());
  const [expandedId,setExpandedId]=useState(null);
  const [viewMode,setViewMode]=useState(currentUser&&currentUser.role==='sales'?'kanban':'table');
  const [pageNum,setPageNum]=useState(0);
  const PAGE_SIZE=50;
  const fileRef=React.useRef(null);


  const _allProspects=(customSops||[]).filter(s=>s.cat==='Prospect').map(s=>{try{return{id:s.id,...JSON.parse(s.content)}}catch{return null}}).filter(Boolean);
  // Sales-role scoping: a sales login sees ONLY the prospects assigned to them --
  // stats, chips, board and table all read through this, mirroring visibleJobs.
  // Dedup/enrich on CSV upload still checks _allProspects so a sales upload can
  // never silently duplicate a record that belongs to another rep.
  const _isSales=!!(currentUser&&currentUser.role==='sales'&&userRepId);
  const prospects=_isSales?_allProspects.filter(p2=>p2.assignedRep===userRepId):_allProspects;
  const statuses=['New','Contacted','Replied','Meeting Set','Proposal','Won','Lost','Nurture'];
  const sc={New:'#525252',Contacted:'#a78bfa',Replied:'#2dd4bf','Meeting Set':'#fbbf24',Proposal:'#f97316',Won:'#34d399',Lost:'#f87171',Nurture:'#8b5cf6'};


  const allStates=[...new Set(prospects.map(p=>p.state).filter(Boolean))].sort();
  // Customer type on a prospect reads the SAME shared CUSTOMER_TYPES list the customer
  // records use, so a prospect that converts carries its type across unchanged. The
  // filter offers the types already in use first, then the rest of the standard list.
  const allTypes=[...new Set(prospects.map(p=>p.type).filter(Boolean))].sort();
  const typeOptions=[...new Set([...allTypes,...CUSTOMER_TYPES])];
  let filtered=prospects;
  if(search){const q=search.toLowerCase();filtered=filtered.filter(p=>[p.name,p.company,p.email,p.city,p.title,p.state,p.address,p.type].some(f=>(f||'').toLowerCase().includes(q)))}
  if(statusFilter!=='all')filtered=filtered.filter(p=>p.status===statusFilter);
  if(stateFilter!=='all')filtered=filtered.filter(p=>p.state===stateFilter);
  if(repFilter!=='all')filtered=filtered.filter(p=>p.assignedRep===repFilter);
  if(typeFilter!=='all')filtered=filtered.filter(p=>(p.type||'')===typeFilter);
  filtered.sort((a,b)=>{let va=a[sortCol]||'',vb=b[sortCol]||'';if(['employees','rank'].includes(sortCol)){va=parseInt(va)||0;vb=parseInt(vb)||0}else{va=String(va).toLowerCase();vb=String(vb).toLowerCase()}return sortDir==='asc'?(va<vb?-1:va>vb?1:0):(va>vb?-1:va<vb?1:0)});


  const totalPages=Math.ceil(filtered.length/PAGE_SIZE);
  const paged=filtered.slice(pageNum*PAGE_SIZE,(pageNum+1)*PAGE_SIZE);
  const statusCounts={};statuses.forEach(s=>{statusCounts[s]=prospects.filter(p=>p.status===s).length});


  const save=(id,data)=>{addSop({id,title:data.name||'Prospect',cat:'Prospect',icon:'target',content:JSON.stringify(data),custom:true})};
  const del=(id)=>{deleteSop(id);notify('Prospect deleted')};
  const handleSort=(col)=>{if(sortCol===col)setSortDir(d=>d==='asc'?'desc':'asc');else{setSortCol(col);setSortDir('asc')}};


  // ---------- Prospect duplicate detection ----------
  // A prospect is considered a duplicate of an existing one if ANY of three keys collide:
  // Strict normalization for dedup:
  //   1. Normalized name + normalized company (case-insensitive, punctuation-stripped, org-suffix-stripped)
  //   2. Normalized email (case-insensitive, trimmed)
  //   3. Normalized LinkedIn URL (scheme/www/trailing-slash stripped, lowercased)
  //   4. Normalized phone (digits-only, last 10) -- catches cross-source dupes (LinkedIn export + Apollo export
  //      of the same person where the work-vs-personal email differs but mobile is the same).
  //   5. Name-only fallback (n:<normalized-name>) -- ONLY when no other identifier is present, so bare lead
  //      lists with just names don't bypass dedup entirely. Two rows of "John Smith" with nothing else will
  //      now be caught. (Two genuinely-different "John Smith"s with company/email differ would each have
  //      their own nc:/e:/l:/p: key and never fall back to n:, so they remain distinct.)
  // Apostrophes (including curly U+2019) are removed entirely so "Bobby's School" === "Bobbys School".
  // Other punctuation becomes whitespace, then whitespace is collapsed. Common org suffixes
  // (Inc, LLC, Corp, Co, Ltd, "The") are stripped so "ABC Schools, Inc." === "ABC Schools".
  const _normProspectText=(s)=>String(s||'').toLowerCase().replace(/['\u2018\u2019`]/g,'').replace(/[.,"\u201C\u201D&()\/\\]/g,' ').replace(/\s+/g,' ').trim();
  const _normProspectCompany=(s)=>{let n=_normProspectText(s);if(n.startsWith('the '))n=n.slice(4);n=n.replace(/\b(inc|incorporated|llc|ltd|limited|corp|corporation|co|company|the)\b/g,' ').replace(/\s+/g,' ').trim();return n};
  const _normProspectEmail=(s)=>String(s||'').toLowerCase().trim();
  const _normProspectLinkedin=(s)=>String(s||'').toLowerCase().trim().replace(/^https?:\/\//,'').replace(/^www\./,'').replace(/\/+$/,'');
  const _normProspectPhone=(s)=>{const d=String(s||'').replace(/\D/g,'');return d.length>=10?d.slice(-10):''};
  const _prospectKeys=(p)=>{
    const name=_normProspectText(p.name);
    const company=_normProspectCompany(p.company);
    const email=_normProspectEmail(p.email);
    const linkedin=_normProspectLinkedin(p.linkedin);
    const phone=_normProspectPhone(p.phone);
    const keys=[];
    if(name&&company)keys.push('nc:'+name+'|'+company);
    if(email)keys.push('e:'+email);
    if(linkedin)keys.push('l:'+linkedin);
    if(phone)keys.push('p:'+phone);
    // Name-only fallback ONLY when the row has no other identifier at all. Without this, a bare name-only
    // row produced zero keys and was un-dedup-able.
    if(name&&!company&&!email&&!linkedin&&!phone)keys.push('n:'+name);
    return keys;
  };
  // Build a Set of all existing prospect keys, ready to test new uploads against.
  const _buildExistingProspectKeys=()=>{
    const set=new Set();
    _allProspects.forEach(p=>_prospectKeys(p).forEach(k=>set.add(k)));
    return set;
  };
  // Test a candidate against an existing-keys Set. Returns either null (not a dup) or the
  // first matching key so we can report WHY it was flagged. The same Set is mutated as we
  // add new prospects, which also catches in-batch duplicates within a single CSV.
  const _checkProspectDup=(candidate,keysSet)=>{
    const keys=_prospectKeys(candidate);
    for(const k of keys){if(keysSet.has(k))return k}
    keys.forEach(k=>keysSet.add(k));
    return null;
  };


  // Rep chosen in the "CSV assign" dropdown -- every lead in the next bulk CSV
  // upload is assigned to this salesperson (empty = unassigned, prior behavior).
  const [csvRep,setCsvRep]=useState('');
  const handleCsv=async(e)=>{
    const file=e.target.files?.[0];if(!file)return;e.target.value='';
    try{
      const text=await file.text();const lines=text.split('\n').filter(l=>l.trim());if(lines.length<2){notify('Empty CSV');return}
      const sep=lines[0].includes('\t')?'\t':',';
      const parseRow=(line)=>{const r=[];let c='';let q=false;for(let i=0;i<line.length;i++){const ch=line[i];if(ch==='"')q=!q;else if(ch===sep&&!q){r.push(c.trim());c=''}else c+=ch}r.push(c.trim());return r};
      const hdr=parseRow(lines[0]).map(h=>h.replace(/^"|"$/g,'').trim().toLowerCase());
      const col=(names)=>hdr.findIndex(h=>names.some(n=>h.includes(n)));
      const ci={name:col(['name','full name']),title:col(['title','job title']),company:col(['company','organization']),email:col(['email']),
        mobile:col(['mobile']),directPhone:col(['direct','work phone']),corpPhone:col(['corporate phone']),compPhone:col(['company phone']),otherPhone:col(['other phone']),
        // Generic fallback: a column named just "Phone" / "Telephone" / "Cell" matched
        // NONE of the specific patterns above, so reformatted spreadsheets silently
        // lost every phone number. Reported by Maureen Aug 1 2026.
        anyPhone:col(['phone','telephone','cell']),
        linkedin:col(['linkedin']),compLinkedin:col(['company linkedin']),website:col(['website']),twitter:col(['twitter']),
        emp:col(['employee','# employees']),city:col(['city']),state:col(['state']),address:col(['address','street']),
        tier:col(['tier']),status:col(['status']),notes:col(['notes']),rank:col(['rank','#'])};
      const g=(row,idx)=>(idx>=0?(row[idx]||''):'').replace(/^"|"$/g,'').trim();
      const existingKeys=_buildExistingProspectKeys();
      // Key -> existing prospect map, so duplicate rows can ENRICH the record they
      // matched instead of being thrown away. This is the "can they be added in
      // bulk?" answer: re-upload a fuller spreadsheet and every matching prospect
      // gets its EMPTY fields (address, phone, email, title, city, ...) filled in.
      // Nothing already entered is ever overwritten.
      const _keyToProspect={};_allProspects.forEach(pr=>{_prospectKeys(pr).forEach(k=>{if(!_keyToProspect[k])_keyToProspect[k]=pr})});
      let added=0,skipped=0,enriched=0;const skipReasons={nc:0,e:0,l:0,p:0,n:0};
      for(let i=1;i<lines.length;i++){
        const row=parseRow(lines[i]);if(row.length<3)continue;
        const name=g(row,ci.name);const company=g(row,ci.company);if(!name)continue;
        const phone=g(row,ci.mobile)||g(row,ci.directPhone)||g(row,ci.corpPhone)||g(row,ci.compPhone)||g(row,ci.otherPhone)||g(row,ci.anyPhone);
        const candidate={name,company,email:g(row,ci.email),linkedin:g(row,ci.linkedin),phone};
        const rowData={rank:parseInt(g(row,ci.rank))||i,name,title:g(row,ci.title),company,email:g(row,ci.email),phone,
          linkedin:g(row,ci.linkedin),companyLinkedin:g(row,ci.compLinkedin),website:g(row,ci.website),twitter:g(row,ci.twitter),
          employees:g(row,ci.emp).replace(/,/g,''),city:g(row,ci.city),state:g(row,ci.state),address:g(row,ci.address),
          status:g(row,ci.status)||'New',notes:g(row,ci.notes)};
        const dupKey=_checkProspectDup(candidate,existingKeys);
        if(dupKey){
          const ex=_keyToProspect[dupKey];
          if(ex){
            const patch={};
            ['title','company','email','phone','linkedin','companyLinkedin','website','twitter','employees','city','state','address'].forEach(f2=>{if(!ex[f2]&&rowData[f2])patch[f2]=rowData[f2]});
            if(!ex.assignedRep&&csvRep)patch.assignedRep=csvRep;
            if(Object.keys(patch).length>0){const{id:_pid,...exData}=ex;const merged={id:_pid,...exData,...patch};save(_pid,{...exData,...patch});_prospectKeys(merged).forEach(k2=>{_keyToProspect[k2]=merged});enriched++;continue;}
          }
          skipped++;const prefix=dupKey.split(':')[0];if(skipReasons[prefix]!==undefined)skipReasons[prefix]++;continue}
        save('PROS-'+Date.now()+'-'+Math.random().toString(36).slice(2,7),{...rowData,assignedRep:csvRep||'',addedAt:new Date().toISOString()});added++;
      }
      // Primary notification: always shown, same shape as before so existing UX is preserved.
      const _csvRepName=csvRep?((reps||[]).find(r=>r.id===csvRep)?.name||''):'';
      notify(added+' new prospect'+(added!==1?'s':'')+(_csvRepName?' -- assigned to '+_csvRepName:'')+(enriched>0?', '+enriched+' existing updated with new info':'')+(skipped>0?', '+skipped+' unchanged duplicates skipped':''));
      // Secondary breakdown only when matches happened on email, LinkedIn, phone, or name-only.
      if(skipped>0&&(skipReasons.e>0||skipReasons.l>0||skipReasons.p>0||skipReasons.n>0)){
        const bits=[];
        if(skipReasons.nc>0)bits.push(skipReasons.nc+' by name+company');
        if(skipReasons.e>0)bits.push(skipReasons.e+' by email');
        if(skipReasons.l>0)bits.push(skipReasons.l+' by LinkedIn');
        if(skipReasons.p>0)bits.push(skipReasons.p+' by phone');
        if(skipReasons.n>0)bits.push(skipReasons.n+' by name (no other identifier)');
        notify('Duplicates: '+bits.join(', '));
      }
    }catch(err){notify('CSV error: '+err.message,'error')}
  };


  const addSingle=()=>{
    if(!addForm.name.trim()){notify('Name required');return}
    // Dedup: rebuild the keys-set fresh each time (prospects state changes between renders).
    const existingKeys=_buildExistingProspectKeys();
    const candidate={name:addForm.name,company:addForm.company,email:addForm.email,linkedin:addForm.linkedin,phone:addForm.phone};
    const dupKey=_checkProspectDup(candidate,existingKeys);
    if(dupKey){
      const prefix=dupKey.split(':')[0];
      const reason=prefix==='e'?'email already exists':prefix==='l'?'LinkedIn already exists':prefix==='p'?'phone number already exists':prefix==='n'?'name already exists (no other identifier on the record)':'name + company already exists';
      notify('Duplicate prospect -- '+reason,'error');
      return;
    }
    save('PROS-'+Date.now()+'-'+Math.random().toString(36).slice(2,7),{...addForm,rank:_allProspects.length+1,addedAt:new Date().toISOString()});
    setAddForm({name:'',title:'',company:'',email:'',phone:'',city:'',state:'',linkedin:'',website:'',twitter:'',employees:'',status:'New',notes:'',address:'',assignedRep:'',revenue:'',funding:'',type:''});
    setShowAdd(false);
    notify('Added: '+addForm.name);
  };
  const bulkStatus=(s)=>{selected.forEach(id=>{const p=prospects.find(x=>x.id===id);if(p)save(id,{...p,status:s})});notify(selected.size+' >> '+s);setSelected(new Set())};
  const bulkDel=()=>{if(!confirm('Delete '+selected.size+' prospects?'))return;selected.forEach(id=>deleteSop(id));notify(selected.size+' deleted');setSelected(new Set())};
  const bulkAssign=(rid)=>{selected.forEach(id=>{const p=prospects.find(x=>x.id===id);if(p)save(id,{...p,assignedRep:rid})});notify(selected.size+' assigned');setSelected(new Set())};
  const selectAll=()=>{if(selected.size===paged.length)setSelected(new Set());else setSelected(new Set(paged.map(p=>p.id)))};
  const is=({...inputStyle,padding:'8px 12px',fontSize:12,borderRadius:8});
  const fN=n=>{const v=parseInt(String(n).replace(/,/g,''));if(isNaN(v))return'--';if(v>=1000000)return(v/1000000).toFixed(1)+'M';if(v>=1000)return(v/1000).toFixed(v>=10000?0:1)+'k';return String(v)};


  return <div style={{animation:'fadeUp 0.4s'}}>
    <Header title="Prospects" sub={"Sales prospecting and lead tracking -- "+prospects.length+" total contacts"}/>


    {/* KPI Dashboard Cards */}
    <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(130px,1fr))',gap:10,marginBottom:18}}>
      {[
        {label:'TOTAL LEADS',value:String(prospects.length),color:'#2dd4bf'},
        {label:'NEW',value:String(statusCounts['New']||0),color:'#525252'},
        {label:'CONTACTED',value:String(statusCounts['Contacted']||0),color:'#a78bfa'},
        {label:'REPLIED',value:String(statusCounts['Replied']||0),color:'#2dd4bf'},
        {label:'MEETINGS',value:String(statusCounts['Meeting Set']||0),color:'#fbbf24'},
        {label:'PROPOSALS',value:String(statusCounts['Proposal']||0),color:'#f97316'},
        {label:'WON',value:String(statusCounts['Won']||0),color:'#34d399'},
        {label:'RESPONSE RATE',value:(prospects.length>0?((((statusCounts['Replied']||0)+(statusCounts['Meeting Set']||0)+(statusCounts['Proposal']||0)+(statusCounts['Won']||0))/prospects.length)*100).toFixed(1):'0')+'%',color:((statusCounts['Replied']||0)+(statusCounts['Meeting Set']||0)+(statusCounts['Proposal']||0)+(statusCounts['Won']||0))>0?'#34d399':'#525252'},
      ].map((kpi,i)=><Card key={i} style={{padding:14,textAlign:'center',transition:'all 0.25s'}} hover>
        <div style={{fontSize:9,color:'#525252',fontWeight:700,letterSpacing:2,fontFamily:"'JetBrains Mono',monospace",marginBottom:6}}>{kpi.label}</div>
        <div style={{fontSize:'clamp(20px,4vw,28px)',fontWeight:800,color:kpi.color,fontFamily:"'JetBrains Mono',monospace",lineHeight:1}}><AnimNum value={kpi.value}/></div>
      </Card>)}
    </div>


    {/* Status pipeline */}
    <div style={{display:'flex',gap:4,flexWrap:'wrap',marginBottom:16,overflowX:'auto',WebkitOverflowScrolling:'touch',paddingBottom:4}}>
      <button onClick={()=>{setStatusFilter('all');setPageNum(0)}} style={{padding:'5px 12px',borderRadius:20,border:statusFilter==='all'?'1px solid #2dd4bf':'1px solid #1a1a1a',background:statusFilter==='all'?'#2dd4bf12':'transparent',color:statusFilter==='all'?'#2dd4bf':'#525252',fontSize:12,fontWeight:600,cursor:'pointer',fontFamily:"'JetBrains Mono',monospace",whiteSpace:'nowrap',transition:'all 0.15s'}}>ALL {prospects.length}</button>
      {statuses.map(s=><button key={s} onClick={()=>{setStatusFilter(statusFilter===s?'all':s);setPageNum(0)}} style={{padding:'5px 12px',borderRadius:20,border:'1px solid '+(statusFilter===s?(sc[s]||'#333')+'60':'#1a1a1a'),background:statusFilter===s?(sc[s]||'#333')+'12':'transparent',color:statusFilter===s?sc[s]||'#f0f0f0':'#333',fontSize:12,fontWeight:600,cursor:'pointer',fontFamily:"'JetBrains Mono',monospace",whiteSpace:'nowrap',transition:'all 0.15s'}}>{s} {statusCounts[s]||0}</button>)}
    </div>
    {/* Toolbar */}
    <div style={{display:'flex',gap:8,flexWrap:'wrap',alignItems:'center',marginBottom:12}}>
      <input value={search} onChange={e=>{setSearch(e.target.value);setPageNum(0)}} placeholder={"Search "+filtered.length+" prospects..."} style={{...inputStyle,maxWidth:300,background:'#111',border:'1px solid #222',padding:'10px 16px',fontSize:13}}/>
      <select value={stateFilter} onChange={e=>{setStateFilter(e.target.value);setPageNum(0)}} style={{...inputStyle,width:'auto',background:'#111',border:'1px solid #222',padding:'10px 16px',fontSize:13}}><option value="all">All States</option>{allStates.map(s=><option key={s} value={s}>{s}</option>)}</select>
      <select value={typeFilter} onChange={e=>{setTypeFilter(e.target.value);setPageNum(0)}} title="Filter prospects by customer type" style={{...inputStyle,width:'auto',background:'#111',border:'1px solid #222',padding:'10px 16px',fontSize:13}}><option value="all">All Customer Types</option>{typeOptions.map(t=><option key={t} value={t}>{t}</option>)}</select>
      {!_isSales&&<select value={repFilter} onChange={e=>{setRepFilter(e.target.value);setPageNum(0)}} style={{...inputStyle,width:'auto',background:'#111',border:'1px solid #222',padding:'10px 16px',fontSize:13}}><option value="all">All Reps</option><option value="">Unassigned</option>{reps.filter(r=>!r.id.includes('SEED')).map(r=><option key={r.id} value={r.id}>{r.name}</option>)}</select>}
      <div style={{marginLeft:'auto',display:'flex',gap:6,alignItems:'center'}}>
        <div style={{display:'flex',borderRadius:8,overflow:'hidden',border:'1px solid #1a1a1a'}}>
          <button onClick={()=>setViewMode('table')} style={{padding:'6px 12px',border:'none',background:viewMode==='table'?'#2dd4bf15':'transparent',color:viewMode==='table'?'#2dd4bf':'#525252',fontSize:11,cursor:'pointer',fontFamily:"'JetBrains Mono',monospace",fontWeight:600}}>TABLE</button>
          <button onClick={()=>setViewMode('kanban')} style={{padding:'6px 12px',border:'none',borderLeft:'1px solid #1a1a1a',background:viewMode==='kanban'?'#2dd4bf15':'transparent',color:viewMode==='kanban'?'#2dd4bf':'#525252',fontSize:11,cursor:'pointer',fontFamily:"'JetBrains Mono',monospace",fontWeight:600}}>BOARD</button>
        </div>
        <div title="Every lead in the next CSV upload is assigned to this salesperson" style={{display:'flex',alignItems:'center',gap:8,padding:'5px 6px 5px 12px',background:csvRep?'linear-gradient(135deg,rgba(45,212,191,0.10),rgba(45,212,191,0.03))':'#0a0a0a',border:'1px solid '+(csvRep?'rgba(45,212,191,0.45)':'#1a1a1a'),borderRadius:10,boxShadow:csvRep?'0 0 12px rgba(45,212,191,0.12)':'none',transition:'all 0.25s'}}>
          <span style={{display:'flex',alignItems:'center',color:csvRep?'#2dd4bf':'#525252'}}><I n="users" s={13}/></span>
          <div style={{display:'flex',flexDirection:'column',lineHeight:1.1}}>
            <span style={{fontSize:8.5,color:csvRep?'#2dd4bf':'#525252',fontWeight:700,letterSpacing:1.2,textTransform:'uppercase'}}>Assign uploads to</span>
            <select value={csvRep} onChange={e=>setCsvRep(e.target.value)} style={{padding:'1px 0',background:'transparent',border:'none',color:csvRep?'#f0f0f0':'#737373',fontSize:12,fontWeight:600,fontFamily:'inherit',outline:'none',cursor:'pointer'}}>
              <option value="">No one (manual)</option>
              {(reps||[]).filter(r=>!r.id.includes('SEED_FLAG')&&isSalesRep(r)).map(r=><option key={r.id} value={r.id}>{r.name}</option>)}
            </select>
          </div>
          {csvRep&&<span style={{width:22,height:22,borderRadius:'50%',background:'rgba(45,212,191,0.15)',border:'1px solid rgba(45,212,191,0.4)',display:'flex',alignItems:'center',justifyContent:'center',fontSize:9,fontWeight:800,color:'#2dd4bf',fontFamily:"'JetBrains Mono',monospace",flexShrink:0}}>{((reps||[]).find(r=>r.id===csvRep)?.name||'?').split(' ').map(n2=>n2[0]).join('').slice(0,2)}</span>}
        </div>
        <input ref={fileRef} type="file" accept=".csv,.tsv" onChange={handleCsv} style={{display:'none'}}/>
        <Btn v="secondary" onClick={()=>fileRef.current?.click()} style={{fontSize:11,padding:'7px 14px'}}><I n="upload" s={13}/> CSV</Btn>
        <Btn onClick={()=>setShowAdd(!showAdd)} style={{fontSize:11,padding:'7px 14px'}}><I n="plus" s={13}/> Add</Btn>
      </div>
    </div>
    {/* Bulk */}
    {selected.size>0&&<div style={{display:'flex',alignItems:'center',gap:8,padding:'8px 14px',marginBottom:10,background:'rgba(45,212,191,0.04)',border:'1px solid rgba(45,212,191,0.12)',borderRadius:10,flexWrap:'wrap'}}>
      <span style={{fontSize:12,color:'#2dd4bf',fontWeight:700,fontFamily:"'JetBrains Mono',monospace"}}>{selected.size} selected</span>
      <select onChange={e=>{if(e.target.value)bulkStatus(e.target.value);e.target.value=''}} style={{...is,width:'auto',fontSize:11,padding:'4px 8px'}}><option value="">Status...</option>{statuses.map(s=><option key={s}>{s}</option>)}</select>
      <select onChange={e=>{if(e.target.value==='__none')bulkAssign('');else if(e.target.value)bulkAssign(e.target.value);e.target.value=''}} style={{...is,width:'auto',fontSize:11,padding:'4px 8px'}}><option value="">Assign...</option><option value="__none">Unassign</option>{reps.filter(r=>!r.id.includes('SEED')).map(r=><option key={r.id} value={r.id}>{r.name}</option>)}</select>
      <button onClick={bulkDel} style={{padding:'4px 10px',borderRadius:6,border:'1px solid #f8717125',background:'transparent',color:'#f87171',fontSize:11,cursor:'pointer',fontFamily:'inherit'}}>Delete</button>
      <button onClick={()=>setSelected(new Set())} style={{background:'none',border:'none',color:'#737373',cursor:'pointer',fontSize:12,fontFamily:'inherit'}}>Clear</button>
    </div>}
    {/* Add form */}
    {showAdd&&<Card style={{padding:16,marginBottom:14,border:'1px solid rgba(45,212,191,0.1)'}}>
      <div style={{fontSize:13,fontWeight:700,color:'#f0f0f0',marginBottom:10}}>New Prospect</div>
      <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(170px,1fr))',gap:8,marginBottom:10}}>
        {[['name','Name *'],['title','Title'],['company','Company'],['email','Email'],['phone','Phone'],['city','City'],['state','State'],['address','Address'],['linkedin','LinkedIn URL'],['website','Website'],['twitter','Twitter'],['employees','Employees'],['revenue','Annual Revenue'],['funding','Latest Funding']].map(([k,label])=>
          <div key={k}><label style={{fontSize:12,color:'#737373',display:'block',marginBottom:2,fontFamily:"'JetBrains Mono',monospace",textTransform:'uppercase',letterSpacing:0.5}}>{label}</label><input value={addForm[k]||''} onChange={e=>setAddForm({...addForm,[k]:e.target.value})} style={{...is,fontSize:11}} placeholder={label}/></div>
        )}
        <div><label style={{fontSize:12,color:'#737373',display:'block',marginBottom:2,fontFamily:"'JetBrains Mono',monospace",textTransform:'uppercase',letterSpacing:0.5}}>Customer Type</label><select value={addForm.type||''} onChange={e=>setAddForm({...addForm,type:e.target.value})} style={{...is,fontSize:11}}><option value="">--</option>{customerTypeOptions(addForm.type).map(t=><option key={t} value={t}>{t}</option>)}</select></div>
        <div><label style={{fontSize:12,color:'#737373',display:'block',marginBottom:2,fontFamily:"'JetBrains Mono',monospace",textTransform:'uppercase',letterSpacing:0.5}}>Rep</label><select value={addForm.assignedRep||''} onChange={e=>setAddForm({...addForm,assignedRep:e.target.value})} style={{...is,fontSize:11}}><option value="">--</option>{reps.filter(r=>!r.id.includes('SEED')).map(r=><option key={r.id} value={r.id}>{r.name}</option>)}</select></div>
      </div>
      <div style={{display:'flex',gap:6}}><Btn onClick={addSingle} style={{fontSize:11}}>Save</Btn><Btn v="secondary" onClick={()=>setShowAdd(false)} style={{fontSize:11}}>Cancel</Btn></div>
    </Card>}
    {/* Kanban Board View */}
    {viewMode==='kanban'&&<div style={{display:'flex',gap:10,overflowX:'auto',paddingBottom:16,WebkitOverflowScrolling:'touch',minHeight:400}}>
      {statuses.map(status=>{
        const col=filtered.filter(p=>p.status===status);
        return <div key={status} style={{minWidth:240,maxWidth:280,flex:'0 0 260px',background:'#050505',borderRadius:12,border:'1px solid #1a1a1a',display:'flex',flexDirection:'column',maxHeight:'70vh'}}>
          <div style={{padding:'12px 14px',borderBottom:'1px solid #1a1a1a',display:'flex',alignItems:'center',justifyContent:'space-between',flexShrink:0}}>
            <div style={{display:'flex',alignItems:'center',gap:8}}>
              <div style={{width:8,height:8,borderRadius:'50%',background:sc[status]||'#525252'}}/>
              <span style={{fontSize:12,fontWeight:700,color:'#e5e5e5',fontFamily:"'JetBrains Mono',monospace"}}>{status}</span>
            </div>
            <span style={{fontSize:11,color:'#525252',fontFamily:"'JetBrains Mono',monospace"}}>{col.length}</span>
          </div>
          <div style={{flex:1,overflowY:'auto',padding:8,display:'flex',flexDirection:'column',gap:6}}>
            {col.slice(0,30).map(p=>{
              const rep2=reps.find(r=>r.id===p.assignedRep);
              return <div key={p.id} style={{padding:'10px 12px',background:'#0a0a0a',borderRadius:8,border:'1px solid #111',transition:'all 0.15s',cursor:'pointer'}} onClick={()=>{setViewMode('table');setExpandedId(p.id);setStatusFilter('all');setPageNum(0)}} onMouseEnter={e=>{e.currentTarget.style.borderColor='#2dd4bf30';e.currentTarget.style.transform='translateY(-1px)'}} onMouseLeave={e=>{e.currentTarget.style.borderColor='#111';e.currentTarget.style.transform='translateY(0)'}}>
                <div style={{fontSize:12,fontWeight:600,color:'#f0f0f0',marginBottom:3}}>{p.name}</div>
                <div style={{fontSize:11,color:'#a3a3a3',marginBottom:2}}>{p.title||'--'}</div>
                <div style={{fontSize:11,color:'#2dd4bf',marginBottom:4}}>{p.company||'--'}</div>
                <div style={{display:'flex',justifyContent:'space-between',alignItems:'center'}}>
                  <span style={{fontSize:10,color:'#525252',fontFamily:"'JetBrains Mono',monospace"}}>{p.city}{p.state?', '+p.state:''}</span>
                  {rep2&&<span style={{fontSize:9,padding:'2px 6px',borderRadius:4,background:'#a78bfa15',color:'#a78bfa',fontFamily:"'JetBrains Mono',monospace"}}>{rep2.name}</span>}
                </div>
                <div style={{display:'flex',gap:4,marginTop:6,alignItems:'center'}}>
                  {p.linkedin&&<a href={p.linkedin.startsWith('http')?p.linkedin:'https://'+p.linkedin} target="_blank" rel="noopener noreferrer" onClick={e=>e.stopPropagation()} style={{padding:'3px 6px',borderRadius:4,background:'#0a66c215',border:'1px solid #0a66c225',color:'#0a66c2',fontSize:9,fontWeight:700,textDecoration:'none'}}>in</a>}
                  <button onClick={e=>{e.stopPropagation();setSearch(p.name||'');setStatusFilter('all');setStateFilter('all');setRepFilter('all');setPageNum(0);setViewMode('table');setExpandedId(p.id);setEditing(p.id);setEditForm({...p})}} title="Edit this prospect" style={{padding:'3px 8px',borderRadius:4,background:'rgba(45,212,191,0.08)',border:'1px solid rgba(45,212,191,0.25)',color:'#2dd4bf',fontSize:9,fontWeight:700,cursor:'pointer',fontFamily:'inherit',letterSpacing:0.5}}>EDIT</button>
                </div>
                <div style={{marginTop:8,paddingTop:8,borderTop:'1px solid rgba(255,255,255,0.05)',display:'flex',flexDirection:'column',gap:4}}>
                  {p.email&&<a href={'mailto:'+p.email} onClick={e=>e.stopPropagation()} style={{fontSize:10.5,color:'#a78bfa',fontFamily:"'JetBrains Mono',monospace",textDecoration:'none',overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap',display:'block'}} onMouseEnter={e=>{e.currentTarget.style.textDecoration='underline'}} onMouseLeave={e=>{e.currentTarget.style.textDecoration='none'}}>{p.email}</a>}
                  {p.phone&&<a href={'tel:'+String(p.phone).replace(/[^0-9+]/g,'')} onClick={e=>e.stopPropagation()} style={{fontSize:10.5,color:'#c4c4c4',fontFamily:"'JetBrains Mono',monospace",textDecoration:'none',display:'block'}}>{p.phone}</a>}
                  {(p.address||p.city||p.state)&&<div style={{fontSize:10,color:'#737373',fontFamily:"'Satoshi',sans-serif",overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}}>{p.address?p.address+(p.city?', ':''):''}{p.city||''}{p.state?(p.city||p.address?', ':'')+p.state:''}</div>}
                  {!p.email&&!p.phone&&!p.address&&!p.city&&!p.state&&<div style={{fontSize:10,color:'#3a3a3a',fontFamily:"'JetBrains Mono',monospace"}}>no contact info</div>}
                </div>
              </div>;
            })}
            {col.length>30&&<div style={{fontSize:10,color:'#525252',textAlign:'center',padding:8,fontFamily:"'JetBrains Mono',monospace"}}>+{col.length-30} more</div>}
            {col.length===0&&<div style={{fontSize:11,color:'#333',textAlign:'center',padding:20,fontFamily:"'JetBrains Mono',monospace"}}>Empty</div>}
          </div>
        </div>;
      })}
    </div>}
    {/* Table View */}
    {viewMode==='table'&&<>
    {/* Select All + count */}
    <div style={{marginBottom:8,display:'flex',gap:8,alignItems:'center',flexWrap:'wrap'}}>
      <div style={{display:'flex',alignItems:'center',gap:6,cursor:'pointer'}} onClick={selectAll}>{selected.size>0&&selected.size<paged.length?<CheckMinus checked={true} onChange={selectAll}/>:<Check checked={selected.size===paged.length&&paged.length>0} onChange={selectAll}/>}<span style={{fontSize:12,color:selected.size>0?'#2dd4bf':'#737373',fontWeight:selected.size>0?600:400}}>{selected.size>0?selected.size+' of '+filtered.length+' selected':'Select All'}</span></div>
    </div>
    <div style={{overflowX:'auto',borderRadius:12,border:'1px solid #1a1a1a',background:'#000'}}>
      <table style={{width:'100%',borderCollapse:'collapse',minWidth:900}}>
        <thead><tr style={{background:'#050505'}}>
          <th style={{padding:'10px 6px',width:32}}><Check checked={selected.size===paged.length&&paged.length>0} onChange={selectAll}/></th>
          {[['name','Name',180],['title','Title',130],['company','Company',150],['type','Type',110],['email','Email',180],['phone','Phone',120],['city','Location',120],['employees','Size',60],['status','Status',90],['assignedRep','Rep',80],['','',100]].map(([col,label,w])=>
            <th key={label||'actions'} onClick={col?()=>handleSort(col):undefined} style={{padding:'10px 6px',textAlign:'left',fontSize:12,fontWeight:700,color:'#737373',textTransform:'uppercase',letterSpacing:1.2,cursor:col?'pointer':'default',whiteSpace:'nowrap',fontFamily:"'JetBrains Mono',monospace",minWidth:w,borderBottom:'1px solid #111'}}>{label}{sortCol===col&&<span style={{color:'#2dd4bf',marginLeft:3}}>{sortDir==='asc'?'\u25B2':'\u25BC'}</span>}</th>
          )}
        </tr></thead>
        <tbody>{paged.map(p=>{
          const rep=reps.find(r=>r.id===p.assignedRep);
          const isExp=expandedId===p.id;
          return <React.Fragment key={p.id}>
          <tr style={{borderBottom:'1px solid #0a0a0a',transition:'background 0.1s',background:selected.has(p.id)?'rgba(45,212,191,0.03)':'transparent',cursor:'pointer'}} onClick={()=>setExpandedId(isExp?null:p.id)} onMouseEnter={e=>{if(!selected.has(p.id))e.currentTarget.style.background='#050505'}} onMouseLeave={e=>{e.currentTarget.style.background=selected.has(p.id)?'rgba(45,212,191,0.03)':'transparent'}}>
            <td style={{padding:'8px 6px'}} onClick={e=>e.stopPropagation()}><Check checked={selected.has(p.id)} onChange={()=>{const s=new Set(selected);if(s.has(p.id))s.delete(p.id);else s.add(p.id);setSelected(s)}}/></td>
            <td style={{padding:'8px 6px'}}><span style={{fontWeight:600,color:'#e5e5e5',fontSize:12}}>{p.name}</span></td>
            <td style={{padding:'8px 6px',fontSize:12,color:'#c4c4c4',maxWidth:140,overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}}>{p.title||'--'}</td>
            <td style={{padding:'8px 6px'}}>{p.website?<a href={p.website.startsWith('http')?p.website:'https://'+p.website} target="_blank" rel="noopener noreferrer" style={{color:'#2dd4bf',fontSize:12,textDecoration:'none',fontWeight:500}} onClick={e=>e.stopPropagation()}>{p.company||'--'}</a>:<span style={{fontSize:12,color:'#a3a3a3'}}>{p.company||'--'}</span>}</td>
            <td style={{padding:'8px 6px'}}>{p.type?<span style={{fontSize:10,color:'#2dd4bf',border:'1px solid #2dd4bf30',background:'#2dd4bf10',borderRadius:5,padding:'2px 7px',fontFamily:"'JetBrains Mono',monospace",whiteSpace:'nowrap'}}>{p.type}</span>:<span style={{color:'#333',fontSize:10}}>--</span>}</td>
            <td style={{padding:'8px 6px'}} onClick={e=>e.stopPropagation()}>{p.email?<a href={'mailto:'+p.email} style={{color:'#a78bfa',fontSize:12,textDecoration:'none',fontFamily:"'JetBrains Mono',monospace"}}>{p.email}</a>:<span style={{color:'#333',fontSize:10}}>--</span>}</td>
            <td style={{padding:'8px 6px',fontSize:12,color:'#c4c4c4',fontFamily:"'JetBrains Mono',monospace",whiteSpace:'nowrap'}}>{p.phone||'--'}</td>
            <td style={{padding:'8px 6px',fontSize:12,color:'#737373',whiteSpace:'nowrap'}}>{p.city?(p.city+(p.state?', '+p.state:'')):'--'}</td>
            <td style={{padding:'8px 6px',fontSize:12,color:'#c4c4c4',fontFamily:"'JetBrains Mono',monospace",textAlign:'right'}}>{fN(p.employees)}</td>
            <td style={{padding:'8px 6px'}} onClick={e=>e.stopPropagation()}><select value={p.status||'New'} onChange={e=>{save(p.id,{...p,status:e.target.value});notify(p.name+' >> '+e.target.value)}} style={{background:'transparent',border:'1px solid '+(sc[p.status]||'#333')+'30',color:sc[p.status]||'#525252',borderRadius:6,padding:'3px 6px',fontSize:12,fontFamily:"'JetBrains Mono',monospace",cursor:'pointer',outline:'none',fontWeight:500}}>{statuses.map(s=><option key={s} style={{background:'#111',color:'#e5e5e5'}}>{s}</option>)}</select></td>
            <td style={{padding:'8px 6px'}} onClick={e=>e.stopPropagation()}><select value={p.assignedRep||''} onChange={e=>{save(p.id,{...p,assignedRep:e.target.value});const r2=reps.find(r3=>r3.id===e.target.value);notify(p.name+' >> '+(r2?.name||'unassigned'))}} style={{...is,padding:'3px 6px',fontSize:11,width:'auto',minWidth:60}}><option value="">--</option>{reps.filter(r=>!r.id.includes('SEED')).map(r=><option key={r.id} value={r.id}>{r.name}</option>)}</select></td>
            <td style={{padding:'8px 6px',whiteSpace:'nowrap'}} onClick={e=>e.stopPropagation()}>
              {p.linkedin&&<a href={p.linkedin.startsWith('http')?p.linkedin:'https://'+p.linkedin} target="_blank" rel="noopener noreferrer" style={{display:'inline-flex',alignItems:'center',justifyContent:'center',width:28,height:28,borderRadius:6,background:'#0a66c215',border:'1px solid #0a66c230',color:'#0a66c2',fontSize:12,fontWeight:800,textDecoration:'none',marginRight:4,transition:'all 0.15s'}} onMouseEnter={e=>{e.currentTarget.style.background='#0a66c230'}} onMouseLeave={e=>{e.currentTarget.style.background='#0a66c215'}}>in</a>}
              <button onClick={()=>{setEditing(p.id);setEditForm({...p});setExpandedId(p.id)}} title="Edit this prospect" style={{background:'none',border:'none',color:'#737373',cursor:'pointer',fontSize:12,fontFamily:"'JetBrains Mono',monospace",padding:'4px 6px'}} onMouseEnter={e=>{e.currentTarget.style.color='#2dd4bf'}} onMouseLeave={e=>{e.currentTarget.style.color='#525252'}}>EDIT</button>
              <button onClick={()=>{if(confirm('Delete '+p.name+'?'))del(p.id)}} style={{background:'none',border:'none',color:'#525252',cursor:'pointer',fontSize:12,fontFamily:"'JetBrains Mono',monospace",padding:'4px 6px'}} onMouseEnter={e=>{e.currentTarget.style.color='#f87171'}} onMouseLeave={e=>{e.currentTarget.style.color='#333'}}>DEL</button>
            </td>
          </tr>
          {/* Expanded detail row */}
          {isExp&&<tr style={{background:'#050505'}}><td colSpan={12} style={{padding:'12px 16px 16px 42px',borderBottom:'1px solid #1a1a1a'}}>
            {editing===p.id?<div>
              <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(160px,1fr))',gap:8,marginBottom:10}}>
                {[['name','Name'],['title','Title'],['company','Company'],['email','Email'],['phone','Phone'],['city','City'],['state','State'],['address','Address'],['linkedin','LinkedIn'],['website','Website'],['twitter','Twitter'],['employees','Employees'],['revenue','Revenue'],['funding','Funding'],['notes','Notes']].map(([k,l])=>
                  <div key={k}><label style={{fontSize:12,color:'#737373',display:'block',marginBottom:2,fontFamily:"'JetBrains Mono',monospace",textTransform:'uppercase',letterSpacing:0.8}}>{l}</label><input value={editForm[k]||''} onChange={e=>setEditForm({...editForm,[k]:e.target.value})} style={{...is,fontSize:11,padding:'6px 10px'}}/></div>
                )}
                <div><label style={{fontSize:12,color:'#737373',display:'block',marginBottom:2,fontFamily:"'JetBrains Mono',monospace",textTransform:'uppercase',letterSpacing:0.8}}>Customer Type</label><select value={editForm.type||''} onChange={e=>setEditForm({...editForm,type:e.target.value})} style={{...is,fontSize:11,padding:'6px 10px'}}><option value="">--</option>{customerTypeOptions(editForm.type).map(t=><option key={t} value={t}>{t}</option>)}</select></div>
                <div><label style={{fontSize:12,color:'#737373',display:'block',marginBottom:2,fontFamily:"'JetBrains Mono',monospace",textTransform:'uppercase',letterSpacing:0.8}}>Rep</label><select value={editForm.assignedRep||''} onChange={e=>setEditForm({...editForm,assignedRep:e.target.value})} style={{...is,fontSize:11,padding:'6px 10px'}}><option value="">--</option>{reps.filter(r=>!r.id.includes('SEED')).map(r=><option key={r.id} value={r.id}>{r.name}</option>)}</select></div>
              </div>
              <div style={{display:'flex',gap:6}}><Btn onClick={()=>{save(p.id,editForm);setEditing(null);notify('Updated: '+editForm.name)}} style={{fontSize:11}}>Save</Btn><Btn v="secondary" onClick={()=>setEditing(null)} style={{fontSize:11}}>Cancel</Btn></div>
            </div>:
            <><div style={{display:'flex',alignItems:'center',gap:10,marginBottom:12,flexWrap:'wrap'}}>
              <Btn style={{fontSize:11,padding:'5px 14px'}} onClick={()=>{setEditing(p.id);setEditForm({...p})}}><I n="edit" s={12}/> Edit Prospect</Btn>
              <span style={{fontSize:10.5,color:'#525252'}}>Change the contact, company, status, rep or any other field, then Save.</span>
            </div>
            <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(200px,1fr))',gap:12}}>
              <div>
                <div style={{fontSize:12,color:'#525252',fontFamily:"'JetBrains Mono',monospace",textTransform:'uppercase',letterSpacing:1,marginBottom:6}}>CONTACT</div>
                <div style={{fontSize:13,fontWeight:700,color:'#f0f0f0',marginBottom:2}}>{p.name}</div>
                <div style={{fontSize:12,color:'#c4c4c4',marginBottom:2}}>{p.title||'--'}</div>
                <div style={{fontSize:12,color:'#a3a3a3',marginBottom:6}}>{p.company||'--'}</div>
                {p.type&&<div style={{display:'inline-block',fontSize:10,color:'#2dd4bf',border:'1px solid #2dd4bf30',background:'#2dd4bf10',borderRadius:5,padding:'2px 7px',marginBottom:6,fontFamily:"'JetBrains Mono',monospace",letterSpacing:0.5}}>{p.type}</div>}
                {p.email&&<div style={{fontSize:11,marginBottom:2}}><a href={'mailto:'+p.email} style={{color:'#a78bfa',textDecoration:'none',fontFamily:"'JetBrains Mono',monospace",fontSize:10}}>{p.email}</a></div>}
                {p.phone&&<div style={{fontSize:12,color:'#c4c4c4',fontFamily:"'JetBrains Mono',monospace",marginBottom:2}}>{p.phone}</div>}
              </div>
              <div>
                <div style={{fontSize:12,color:'#525252',fontFamily:"'JetBrains Mono',monospace",textTransform:'uppercase',letterSpacing:1,marginBottom:6}}>LOCATION</div>
                {p.address&&<div style={{fontSize:12,color:'#c4c4c4',marginBottom:2}}>{p.address}</div>}
                <div style={{fontSize:12,color:'#a3a3a3'}}>{p.city}{p.state?', '+p.state:''}</div>
                {p.employees&&<div style={{fontSize:12,color:'#737373',fontFamily:"'JetBrains Mono',monospace",marginTop:4}}>{fN(p.employees)} employees</div>}
              </div>
              <div>
                <div style={{fontSize:12,color:'#525252',fontFamily:"'JetBrains Mono',monospace",textTransform:'uppercase',letterSpacing:1,marginBottom:6}}>LINKS</div>
                <div style={{display:'flex',gap:6,flexWrap:'wrap'}}>
                  {p.linkedin&&<a href={p.linkedin.startsWith('http')?p.linkedin:'https://'+p.linkedin} target="_blank" rel="noopener noreferrer" style={{display:'inline-flex',alignItems:'center',gap:4,padding:'5px 10px',borderRadius:6,background:'#0a66c215',border:'1px solid #0a66c225',color:'#0a66c2',fontSize:12,fontWeight:600,textDecoration:'none',fontFamily:"'JetBrains Mono',monospace"}}>LinkedIn</a>}
                  {p.companyLinkedin&&<a href={p.companyLinkedin.startsWith('http')?p.companyLinkedin:'https://'+p.companyLinkedin} target="_blank" rel="noopener noreferrer" style={{display:'inline-flex',alignItems:'center',gap:4,padding:'5px 10px',borderRadius:6,background:'#0a66c210',border:'1px solid #0a66c218',color:'#0a66c280',fontSize:12,fontWeight:600,textDecoration:'none',fontFamily:"'JetBrains Mono',monospace"}}>Co. LinkedIn</a>}
                  {p.website&&<a href={p.website.startsWith('http')?p.website:'https://'+p.website} target="_blank" rel="noopener noreferrer" style={{display:'inline-flex',alignItems:'center',gap:4,padding:'5px 10px',borderRadius:6,background:'#2dd4bf10',border:'1px solid #2dd4bf20',color:'#2dd4bf',fontSize:12,fontWeight:600,textDecoration:'none',fontFamily:"'JetBrains Mono',monospace"}}>Website</a>}
                  {p.twitter&&<a href={p.twitter.startsWith('http')?p.twitter:'https://'+p.twitter} target="_blank" rel="noopener noreferrer" style={{display:'inline-flex',alignItems:'center',gap:4,padding:'5px 10px',borderRadius:6,background:'#1d9bf010',border:'1px solid #1d9bf020',color:'#1d9bf0',fontSize:12,fontWeight:600,textDecoration:'none',fontFamily:"'JetBrains Mono',monospace"}}>Twitter</a>}
                </div>
                {(p.revenue||p.funding)&&<div style={{marginTop:8,fontSize:12,color:'#737373',fontFamily:"'JetBrains Mono',monospace"}}>{p.revenue?'Revenue: '+p.revenue:''}{p.revenue&&p.funding?' | ':''}{p.funding?'Funding: '+p.funding:''}</div>}
                {p.notes&&<div style={{marginTop:6,fontSize:12,color:'#737373',fontStyle:'italic'}}>{p.notes}</div>}
              </div>
            </div>
            <PlannerFiles prospect={p} notify={notify}/></>}
            <LinkedItemsPanel kind="prospect" id={p.id} name={p.company||p.name||p.id} customSops={customSops} addSop={addSop} deleteSop={deleteSop} notify={notify} setPage={setPage} setFocusSopId={setFocusSopId} style={{marginTop:14,background:'#0a0a0a'}}/>
          </td></tr>}
          </React.Fragment>;
        })}</tbody>
      </table>
    </div>
    {/* Pagination */}
    {totalPages>1&&<div style={{display:'flex',justifyContent:'center',alignItems:'center',gap:8,padding:'14px 0'}}>
      <button onClick={()=>setPageNum(Math.max(0,pageNum-1))} disabled={pageNum===0} style={{padding:'5px 14px',borderRadius:8,border:'1px solid #1a1a1a',background:'transparent',color:pageNum===0?'#222':'#737373',fontSize:11,cursor:pageNum===0?'default':'pointer',fontFamily:"'JetBrains Mono',monospace",transition:'all 0.15s'}}>PREV</button>
      <span style={{fontSize:12,color:'#525252',fontFamily:"'JetBrains Mono',monospace",letterSpacing:1}}>{pageNum+1} / {totalPages}</span>
      <button onClick={()=>setPageNum(Math.min(totalPages-1,pageNum+1))} disabled={pageNum>=totalPages-1} style={{padding:'5px 14px',borderRadius:8,border:'1px solid #1a1a1a',background:'transparent',color:pageNum>=totalPages-1?'#222':'#737373',fontSize:11,cursor:pageNum>=totalPages-1?'default':'pointer',fontFamily:"'JetBrains Mono',monospace",transition:'all 0.15s'}}>NEXT</button>
    </div>}
    </>}
    <div style={{fontSize:12,color:'#525252',textAlign:'center',padding:'8px 0',fontFamily:"'JetBrains Mono',monospace"}}>{filtered.length} prospect{filtered.length!==1?'s':''}{search?' matching "'+search+'"':''}</div>
  </div>;
}
function FilesPage({customSops,addSop,deleteSop,notify,currentUser,setPage,setPendingBrainFile,db}){
  const [search,setSearch]=useState('');
  const [catFilter,setCatFilter]=useState('all');
  const [sortBy,setSortBy]=useState('date');
  const [sortDir,setSortDir]=useState('desc');
  const [uploading,setUploading]=useState(false);
  const [uploadProgress,setUploadProgress]=useState(null);
  const [showAdd,setShowAdd]=useState(false);
  const [pendingFiles,setPendingFiles]=useState([]);
  const [pendingCat,setPendingCat]=useState('Other');
  const [pendingTags,setPendingTags]=useState('');
  const [editTagsFor,setEditTagsFor]=useState(null);
  const [tagInput,setTagInput]=useState('');
  const [previewFile,setPreviewFile]=useState(null);
  const [showHistorySection,setShowHistorySection]=useState(false);
  const [loadingBrainFile,setLoadingBrainFile]=useState(null);
  const [showVersionsFor,setShowVersionsFor]=useState(null);
  const fileRef=React.useRef(null);
  const dropRef=React.useRef(null);
  const [dragOver,setDragOver]=useState(false);
  // Search inside the QuickBooks spreadsheets (admin only): the exports live here, this finds the rows in them.
  const [recOpen,setRecOpen]=useState(false);
  const [recQuery,setRecQuery]=useState('');
  const [recKind,setRecKind]=useState('');
  const [recIdx,setRecIdx]=useState(null);
  const [recState,setRecState]=useState('idle');
  const [recPick,setRecPick]=useState(null);
  const _isAdmin=(currentUser&&currentUser.role)==='admin';


  const PREDEFINED_CATEGORIES=['Quote','Purchase Order','Vendor Invoice','Customer Invoice','QB Export','Tax Document','Bank Statement','Contract','Insurance','Invoice','Receipt','Customer Payment','Vendor Payment','Check Expense','Other'];
  // Custom categories saved as a single SOP for persistence to Supabase
  const customCatSop=(customSops||[]).find(s=>s.id==='CUSTOM_FILE_CATEGORIES');
  const customCategories=(()=>{try{return JSON.parse(customCatSop?.content||'[]')}catch{return[]}})();
  const CATEGORIES=[...new Set([...PREDEFINED_CATEGORIES,...customCategories])];
  const CAT_COLORS={'Quote':'#2dd4bf','Purchase Order':'#a78bfa','Vendor Invoice':'#f97316','Customer Invoice':'#fbbf24','QB Export':'#a78bfa','Tax Document':'#f97316','Bank Statement':'#2dd4bf','Contract':'#fbbf24','Insurance':'#34d399','Invoice':'#f87171','Receipt':'#8b5cf6','Customer Payment':'#34d399','Vendor Payment':'#f97316','Check Expense':'#f87171','Other':'#737373'};
  const colorFor=(c)=>CAT_COLORS[c]||'#8b5cf6';
  const [showCatEditor,setShowCatEditor]=useState(false);
  const [newCatName,setNewCatName]=useState('');
  const addCustomCat=()=>{const n=newCatName.trim();if(!n)return;if(CATEGORIES.includes(n)){notify('Category already exists','error');return}const next=[...customCategories,n];addSop({id:'CUSTOM_FILE_CATEGORIES',title:'File Categories',cat:'Config',icon:'package',content:JSON.stringify(next),custom:true});setNewCatName('');notify('Added category: '+n)};
  const removeCustomCat=(c)=>{if(!confirm('Remove category "'+c+'"? Files using it will keep the label.'))return;const next=customCategories.filter(x=>x!==c);addSop({id:'CUSTOM_FILE_CATEGORIES',title:'File Categories',cat:'Config',icon:'package',content:JSON.stringify(next),custom:true});notify('Removed: '+c)};


  // FOLDERS -- flat (no nesting). Stored in a single SOP for persistence.
  const foldersSop=(customSops||[]).find(s=>s.id==='FILE_FOLDERS');
  const folders=(()=>{try{return JSON.parse(foldersSop?.content||'[]')}catch{return[]}})();
  const [currentFolder,setCurrentFolder]=useState(null); // null = All Files
  const [showFolderEditor,setShowFolderEditor]=useState(false);
  const [newFolderName,setNewFolderName]=useState('');
  const [renamingFolder,setRenamingFolder]=useState(null);
  const [renameFolderText,setRenameFolderText]=useState('');
  const [pendingFolder,setPendingFolder]=useState(null); // folder for new uploads
  const saveFolders=(next)=>{addSop({id:'FILE_FOLDERS',title:'File Folders',cat:'Config',icon:'package',content:JSON.stringify(next),custom:true})};
  const addFolder=()=>{const n=newFolderName.trim();if(!n)return;if(folders.some(f=>f.name.toLowerCase()===n.toLowerCase())){notify('Folder already exists','error');return}const next=[...folders,{id:'FOLDER-'+Date.now()+'-'+Math.random().toString(36).slice(2,7),name:n,createdAt:new Date().toISOString()}];saveFolders(next);setNewFolderName('');notify('Created folder: '+n)};
  const renameFolder=(id,newName)=>{const n=newName.trim();if(!n)return;const next=folders.map(f=>f.id===id?{...f,name:n}:f);saveFolders(next);setRenamingFolder(null);setRenameFolderText('');notify('Renamed folder')};
  const deleteFolder=(folder)=>{
    const filesInFolder=allFiles.filter(f=>f.folderId===folder.id);
    if(filesInFolder.length>0&&!confirm('Delete folder "'+folder.name+'"? '+filesInFolder.length+' file'+(filesInFolder.length!==1?'s':'')+' will be moved to All Files (no folder).'))return;
    if(filesInFolder.length===0&&!confirm('Delete empty folder "'+folder.name+'"?'))return;
    // Move all files out of this folder first
    filesInFolder.forEach(f=>{
      addSop({id:f.id,title:f.name,cat:'File',icon:'package',content:JSON.stringify({...f,folderId:null,_legacy:undefined}),custom:true});
    });
    saveFolders(folders.filter(f=>f.id!==folder.id));
    if(currentFolder===folder.id)setCurrentFolder(null);
    notify('Deleted folder: '+folder.name);
  };
  const moveFileToFolder=(f,folderId)=>{
    if(f._legacy){notify('Cannot move legacy historical docs','error');return}
    addSop({id:f.id,title:f.name,cat:'File',icon:'package',content:JSON.stringify({...f,folderId:folderId||null,_legacy:undefined}),custom:true});
    const folderName=folderId?(folders.find(x=>x.id===folderId)?.name||'folder'):'All Files';
    notify(f.name+' >> '+folderName);
  };


  // Load files from SOPs (cat: 'File') AND legacy historical docs (cat: 'HistoricalDoc')
  const allFiles=(customSops||[]).filter(s=>s.cat==='File').map(s=>{try{return{id:s.id,...JSON.parse(s.content),_legacy:false}}catch{return null}}).filter(Boolean);
  const legacyDocs=(customSops||[]).filter(s=>s.cat==='HistoricalDoc').map(s=>{try{const d=JSON.parse(s.content);const file0=(d.files&&d.files[0])||{};return{id:s.id,name:file0.name||(d.docNumber||'Historical Doc'),originalName:file0.name||(d.docNumber||'Historical Doc'),size:file0.size||0,type:file0.type||'application/octet-stream',url:file0.url||'',path:'',category:d.type==='vendor_po'?'Invoice':d.type==='customer_invoice'?'Invoice':'Other',uploadedBy:d.uploadedBy||'Legacy',uploadedAt:d.date||d.uploadedAt||new Date(0).toISOString(),version:1,parentId:null,_legacy:true,_legacyMeta:d}}catch{return null}}).filter(Boolean);


  // Group files by base name (originalName) to find versions; only show latest per group in main list
  const groupKey=(f)=>(f.parentId||f.id);
  const grouped={};
  [...allFiles,...legacyDocs].forEach(f=>{const k=f._legacy?'__legacy_'+f.id:groupKey(f);if(!grouped[k])grouped[k]=[];grouped[k].push(f)});
  const latestPerGroup=Object.values(grouped).map(g=>g.sort((a,b)=>(b.version||1)-(a.version||1))[0]);
  const versionsByGroup=Object.fromEntries(Object.entries(grouped).map(([k,g])=>[k,g.sort((a,b)=>(b.version||1)-(a.version||1))]));


  const _recSig=allFiles.filter(f=>isSpreadsheetFile(f)).map(f=>f.id+':'+f.size+':'+(f.version||1)).join(',');
  useEffect(()=>{
    if(!recOpen||!_isAdmin)return;
    let live=true;setRecState('loading');
    buildFileIndex(allFiles,{importXlsx:()=>import('xlsx'),fetchImpl:(u)=>fetchFile(u)}).then(ix=>{if(live){setRecIdx(ix);setRecState('ready')}}).catch(()=>{if(live)setRecState('error')});
    return()=>{live=false};
  },[recOpen,_recSig,_isAdmin]);
  const recResult=recIdx&&recQuery.trim()?quickSearch(recIdx,recQuery,recKind||undefined,50):null;
  const recFileUrl=(id)=>{const f=allFiles.find(x=>x.id===id);return f&&f.url?f.url:''};

  // Filter
  let filtered=latestPerGroup;
  if(currentFolder!==null)filtered=filtered.filter(f=>f.folderId===currentFolder);
  if(catFilter!=='all')filtered=filtered.filter(f=>(f.category||'Other')===catFilter);
  if(search){const q=search.toLowerCase();filtered=filtered.filter(f=>(f.name||'').toLowerCase().includes(q)||(f.originalName||'').toLowerCase().includes(q)||(f.category||'').toLowerCase().includes(q)||(f.uploadedBy||'').toLowerCase().includes(q)||(f.tags||[]).some(t=>(t||'').toLowerCase().includes(q)))}
  // Sort
  filtered.sort((a,b)=>{let va,vb;if(sortBy==='name'){va=(a.originalName||a.name||'').toLowerCase();vb=(b.originalName||b.name||'').toLowerCase()}else if(sortBy==='size'){va=a.size||0;vb=b.size||0}else if(sortBy==='category'){va=a.category||'';vb=b.category||''}else{va=a.uploadedAt||'';vb=b.uploadedAt||''}return sortDir==='asc'?(va<vb?-1:va>vb?1:0):(va>vb?-1:va<vb?1:0)});


  // Stats
  const totalFiles=latestPerGroup.length;
  const totalSize=latestPerGroup.reduce((s,f)=>s+(f.size||0),0);
  const catCounts={};CATEGORIES.forEach(c=>{catCounts[c]=latestPerGroup.filter(f=>(f.category||'Other')===c).length});


  const fmtSize=(b)=>{if(!b||b<=0)return'--';if(b<1024)return b+' B';if(b<1048576)return(b/1024).toFixed(1)+' KB';if(b<1073741824)return(b/1048576).toFixed(1)+' MB';return(b/1073741824).toFixed(2)+' GB'};
  const fmtDate=(d)=>{if(!d)return'--';try{const dt=new Date(d);return dt.toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'})+' '+dt.toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit'})}catch{return d}};
  const ext=(name)=>(name||'').split('.').pop().toLowerCase();
  const isImage=(t,n)=>(t||'').startsWith('image/')||['png','jpg','jpeg','gif','webp','svg'].includes(ext(n));
  const isPdf=(t,n)=>(t||'').includes('pdf')||ext(n)==='pdf';
  const isText=(t,n)=>(t||'').startsWith('text/')||['txt','csv','tsv','md','json','log'].includes(ext(n));


  const handleFileSelect=(files)=>{
    const arr=Array.from(files||[]);
    if(arr.length===0)return;
    const validated=[];
    for(const f of arr){
      if(f.size>50*1024*1024){notify(f.name+' is too large (max 50MB)','error');continue}
      validated.push(f);
    }
    if(validated.length>0){setPendingFiles(validated);setShowAdd(true)}
  };


  const doUpload=async()=>{
    if(pendingFiles.length===0)return;
    setUploading(true);
    let uploaded=0,failed=0;
    for(let i=0;i<pendingFiles.length;i++){
      const file=pendingFiles[i];
      setUploadProgress({current:i+1,total:pendingFiles.length,name:file.name});
      try{
        // Versioning: find existing files with same originalName
        const existing=allFiles.filter(f=>(f.originalName||f.name)===file.name);
        const isVersion=existing.length>0;
        const parentId=isVersion?(existing[0].parentId||existing[0].id):null;
        const version=isVersion?(Math.max(...existing.map(f=>f.version||1))+1):1;
        // Upload to storage with unique path
        const safeName=file.name.replace(/[^a-zA-Z0-9._-]/g,'_');
        const path='files/'+Date.now()+'-'+Math.random().toString(36).slice(2,7)+'-'+safeName;
        const url=await db.uploadFile('vendor-invoices',path,file);
        if(!url){failed++;continue}
        // Save metadata as SOP
        const id='FILE-'+Date.now()+'-'+Math.random().toString(36).slice(2,7);
        const tagArr=pendingTags.split(',').map(t=>t.trim()).filter(Boolean);
        addSop({id,title:file.name,cat:'File',icon:'package',content:JSON.stringify({
          name:file.name,originalName:file.name,size:file.size,type:file.type||'application/octet-stream',
          url,path,category:pendingCat,tags:tagArr,folderId:pendingFolder||currentFolder||null,uploadedBy:currentUser?.name||currentUser?.email||'Unknown',
          uploadedAt:new Date().toISOString(),version,parentId
        }),custom:true});
        uploaded++;
      }catch(err){console.error(err);failed++}
    }
    setUploading(false);setUploadProgress(null);setPendingFiles([]);setShowAdd(false);setPendingCat('Other');setPendingTags('');setPendingFolder(null);
    notify(uploaded+' file'+(uploaded!==1?'s':'')+' uploaded'+(failed>0?', '+failed+' failed':''));
  };


  const deleteFile=(f)=>{
    if(!confirm('Delete "'+f.name+'"? This cannot be undone.'))return;
    deleteSop(f.id);
    notify('Deleted: '+f.name);
  };


  const updateCat=(f,newCat)=>{
    if(f._legacy){notify('Cannot recategorize legacy historical docs','error');return}
    addSop({id:f.id,title:f.name,cat:'File',icon:'package',content:JSON.stringify({...f,category:newCat,_legacy:undefined}),custom:true});
    notify(f.name+' >> '+newCat);
  };


  const updateTags=(f,newTagsStr)=>{
    if(f._legacy){notify('Cannot tag legacy historical docs','error');return}
    const tagArr=newTagsStr.split(',').map(t=>t.trim()).filter(Boolean);
    addSop({id:f.id,title:f.name,cat:'File',icon:'package',content:JSON.stringify({...f,tags:tagArr,_legacy:undefined}),custom:true});
    notify('Tags updated for '+f.name);
  };


  const sendToBrain=async(f)=>{
    setLoadingBrainFile(f.id);
    try{
      // Fetch the file
      const r=await fetchFile(f.url);
      if(!r.ok)throw new Error('Could not fetch file from storage');
      const blob=await r.blob();
      const isDoc=isPdf(f.type,f.name)||isImage(f.type,f.name);
      let fileBlocks=[];let textContent='';let hasDoc=false;
      if(isDoc){
        const reader=new FileReader();
        const b64=await new Promise((resolve,reject)=>{
          reader.onload=()=>resolve(reader.result.split(',')[1]);
          reader.onerror=()=>reject(new Error('Read failed'));
          reader.readAsDataURL(blob);
        });
        if(isPdf(f.type,f.name)){
          fileBlocks=[{type:'document',source:{type:'base64',media_type:'application/pdf',data:b64}}];
        }else{
          const mt=f.type||'image/png';
          fileBlocks=[{type:'image',source:{type:'base64',media_type:mt,data:b64}}];
        }
        hasDoc=true;
      }else{
        textContent=await blob.text();
      }
      setPendingBrainFile({name:f.name,content:textContent,blocks:fileBlocks,hasDoc});
      setPage('brain');
    }catch(err){
      notify('Could not load file into Brain: '+err.message,'error');
    }
    setLoadingBrainFile(null);
  };


  const handleSort=(col)=>{if(sortBy===col)setSortDir(d=>d==='asc'?'desc':'asc');else{setSortBy(col);setSortDir('desc')}};


  // Drag and drop
  const onDrop=(e)=>{e.preventDefault();setDragOver(false);if(e.dataTransfer.files)handleFileSelect(e.dataTransfer.files)};
  const onDragOver=(e)=>{e.preventDefault();setDragOver(true)};
  const onDragLeave=(e)=>{e.preventDefault();setDragOver(false)};


  const isLegacyVisible=showHistorySection||legacyDocs.length===0;


  return <div style={{animation:'fadeUp 0.4s'}}>
    <Header title="Files" sub={"Document repository -- "+totalFiles+" file"+(totalFiles!==1?'s':'')+", "+fmtSize(totalSize)+" total"}/>


    {/* KPI Cards */}
    <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(140px,1fr))',gap:10,marginBottom:18}}>
      <Card style={{padding:14,textAlign:'center'}} hover>
        <div style={{fontSize:9,color:'#525252',fontWeight:700,letterSpacing:2,fontFamily:"'JetBrains Mono',monospace",marginBottom:6}}>TOTAL FILES</div>
        <div style={{fontSize:'clamp(20px,4vw,28px)',fontWeight:800,color:'#2dd4bf',fontFamily:"'JetBrains Mono',monospace",lineHeight:1}}><AnimNum value={String(totalFiles)}/></div>
      </Card>
      <Card style={{padding:14,textAlign:'center'}} hover>
        <div style={{fontSize:9,color:'#525252',fontWeight:700,letterSpacing:2,fontFamily:"'JetBrains Mono',monospace",marginBottom:6}}>STORAGE USED</div>
        <div style={{fontSize:'clamp(18px,3.5vw,24px)',fontWeight:800,color:'#a78bfa',fontFamily:"'JetBrains Mono',monospace",lineHeight:1}}>{fmtSize(totalSize)}</div>
      </Card>
      <Card style={{padding:14,textAlign:'center'}} hover>
        <div style={{fontSize:9,color:'#525252',fontWeight:700,letterSpacing:2,fontFamily:"'JetBrains Mono',monospace",marginBottom:6}}>QB EXPORTS</div>
        <div style={{fontSize:'clamp(20px,4vw,28px)',fontWeight:800,color:CAT_COLORS['QB Export'],fontFamily:"'JetBrains Mono',monospace",lineHeight:1}}><AnimNum value={String(catCounts['QB Export']||0)}/></div>
      </Card>
      <Card style={{padding:14,textAlign:'center'}} hover>
        <div style={{fontSize:9,color:'#525252',fontWeight:700,letterSpacing:2,fontFamily:"'JetBrains Mono',monospace",marginBottom:6}}>CONTRACTS</div>
        <div style={{fontSize:'clamp(20px,4vw,28px)',fontWeight:800,color:CAT_COLORS['Contract'],fontFamily:"'JetBrains Mono',monospace",lineHeight:1}}><AnimNum value={String(catCounts['Contract']||0)}/></div>
      </Card>
      <Card style={{padding:14,textAlign:'center'}} hover>
        <div style={{fontSize:9,color:'#525252',fontWeight:700,letterSpacing:2,fontFamily:"'JetBrains Mono',monospace",marginBottom:6}}>TAX DOCS</div>
        <div style={{fontSize:'clamp(20px,4vw,28px)',fontWeight:800,color:CAT_COLORS['Tax Document'],fontFamily:"'JetBrains Mono',monospace",lineHeight:1}}><AnimNum value={String(catCounts['Tax Document']||0)}/></div>
      </Card>
    </div>


    {/* Category filter chips */}
    <div style={{display:'flex',gap:4,flexWrap:'wrap',marginBottom:16,overflowX:'auto',WebkitOverflowScrolling:'touch',paddingBottom:4}}>
      <button onClick={()=>setCatFilter('all')} style={{padding:'5px 12px',borderRadius:20,border:catFilter==='all'?'1px solid #2dd4bf':'1px solid #1a1a1a',background:catFilter==='all'?'#2dd4bf12':'transparent',color:catFilter==='all'?'#2dd4bf':'#525252',fontSize:12,fontWeight:600,cursor:'pointer',fontFamily:"'JetBrains Mono',monospace",whiteSpace:'nowrap',transition:'all 0.15s'}}>ALL {totalFiles}</button>
      {CATEGORIES.map(c=><button key={c} onClick={()=>setCatFilter(catFilter===c?'all':c)} style={{padding:'5px 12px',borderRadius:20,border:'1px solid '+(catFilter===c?colorFor(c)+'60':'#1a1a1a'),background:catFilter===c?colorFor(c)+'12':'transparent',color:catFilter===c?colorFor(c):'#333',fontSize:12,fontWeight:600,cursor:'pointer',fontFamily:"'JetBrains Mono',monospace",whiteSpace:'nowrap',transition:'all 0.15s'}}>{c} {catCounts[c]||0}</button>)}
    </div>


    {/* Toolbar */}
    <div style={{display:'flex',gap:8,flexWrap:'wrap',alignItems:'center',marginBottom:12}}>
      <input value={search} onChange={e=>setSearch(e.target.value)} placeholder={"Search "+totalFiles+" files..."} style={{...inputStyle,maxWidth:300,background:'#111',border:'1px solid #222',padding:'10px 16px',fontSize:13,fontFamily:"'JetBrains Mono',monospace"}}/>
      <select value={sortBy+'-'+sortDir} onChange={e=>{const[s,d]=e.target.value.split('-');setSortBy(s);setSortDir(d)}} style={{...inputStyle,width:'auto',background:'#111',border:'1px solid #222',padding:'10px 16px',fontSize:13,fontFamily:"'JetBrains Mono',monospace"}}>
        <option value="date-desc">Newest first</option>
        <option value="date-asc">Oldest first</option>
        <option value="name-asc">Name A-Z</option>
        <option value="name-desc">Name Z-A</option>
        <option value="size-desc">Largest first</option>
        <option value="size-asc">Smallest first</option>
        <option value="category-asc">Category</option>
      </select>
      <button onClick={()=>setShowFolderEditor(!showFolderEditor)} style={{padding:'10px 14px',borderRadius:8,border:'1px solid '+(showFolderEditor?'#a78bfa60':'#222'),background:showFolderEditor?'rgba(167,139,250,0.08)':'#111',color:showFolderEditor?'#a78bfa':'#c4c4c4',cursor:'pointer',fontSize:12,fontFamily:"'JetBrains Mono',monospace",fontWeight:600,whiteSpace:'nowrap'}}>{showFolderEditor?'Done':'Manage Folders'}{folders.length>0?' ('+folders.length+')':''}</button>
      <button onClick={()=>setShowCatEditor(!showCatEditor)} style={{padding:'10px 14px',borderRadius:8,border:'1px solid '+(showCatEditor?'#a78bfa60':'#222'),background:showCatEditor?'rgba(167,139,250,0.08)':'#111',color:showCatEditor?'#a78bfa':'#c4c4c4',cursor:'pointer',fontSize:12,fontFamily:"'JetBrains Mono',monospace",fontWeight:600,whiteSpace:'nowrap'}}>{showCatEditor?'Done':'Manage Categories'}{customCategories.length>0?' ('+customCategories.length+')':''}</button>
      <div style={{marginLeft:'auto',display:'flex',gap:6}}>
        <input ref={fileRef} type="file" multiple onChange={e=>handleFileSelect(e.target.files)} style={{display:'none'}}/>
        <Btn onClick={()=>fileRef.current?.click()} style={{fontSize:12,padding:'8px 16px'}}><I n="upload" s={13}/> Upload Files</Btn>
      </div>
    </div>


    {/* Manage Folders panel */}
    {showFolderEditor&&<Card style={{padding:16,marginBottom:12,border:'1px solid rgba(167,139,250,0.2)'}}>
      <div style={{fontSize:13,fontWeight:700,color:'#f0f0f0',marginBottom:10,fontFamily:"'JetBrains Mono',monospace"}}>FOLDERS</div>
      <div style={{display:'flex',gap:6,marginBottom:12}}>
        <input value={newFolderName} onChange={e=>setNewFolderName(e.target.value)} onKeyDown={e=>{if(e.key==='Enter')addFolder()}} placeholder="New folder name (e.g. 2024 Tax Returns)" style={{...inputStyle,flex:1,background:'#0a0a0a',padding:'8px 12px',fontSize:12,fontFamily:"'JetBrains Mono',monospace"}}/>
        <Btn onClick={addFolder} style={{fontSize:12,padding:'6px 16px'}}>Create Folder</Btn>
      </div>
      {folders.length===0?<div style={{fontSize:12,color:'#a3a3a3',padding:'12px',textAlign:'center',fontFamily:"'JetBrains Mono',monospace"}}>No folders yet. Create your first folder to organize files.</div>:
      <div style={{display:'flex',flexDirection:'column',gap:6}}>{folders.map(folder=>{
        const fileCount=allFiles.filter(f=>f.folderId===folder.id).length;
        const isRenaming=renamingFolder===folder.id;
        return <div key={folder.id} style={{display:'flex',alignItems:'center',gap:10,padding:'10px 14px',background:'#0a0a0a',borderRadius:8,border:'1px solid #1a1a1a'}}>
          <I n="package" s={14} color="#a78bfa"/>
          {isRenaming?
            <input value={renameFolderText} onChange={e=>setRenameFolderText(e.target.value)} onKeyDown={e=>{if(e.key==='Enter')renameFolder(folder.id,renameFolderText);if(e.key==='Escape')setRenamingFolder(null)}} autoFocus style={{...inputStyle,flex:1,background:'#000',padding:'6px 10px',fontSize:12,fontFamily:"'JetBrains Mono',monospace"}}/>:
            <span style={{flex:1,fontSize:13,color:'#e5e5e5',fontWeight:600}}>{folder.name}</span>}
          <span style={{fontSize:11,color:'#a3a3a3',fontFamily:"'JetBrains Mono',monospace"}}>{fileCount} file{fileCount!==1?'s':''}</span>
          {isRenaming?<>
            <button onClick={()=>renameFolder(folder.id,renameFolderText)} style={{padding:'4px 10px',borderRadius:5,border:'1px solid #2dd4bf60',background:'rgba(45,212,191,0.08)',color:'#2dd4bf',fontSize:10,cursor:'pointer',fontFamily:"'JetBrains Mono',monospace"}}>SAVE</button>
            <button onClick={()=>setRenamingFolder(null)} style={{padding:'4px 10px',borderRadius:5,border:'1px solid #1a1a1a',background:'transparent',color:'#a3a3a3',fontSize:10,cursor:'pointer',fontFamily:"'JetBrains Mono',monospace"}}>CANCEL</button>
          </>:<>
            <button onClick={()=>{setCurrentFolder(folder.id);setShowFolderEditor(false)}} style={{padding:'4px 10px',borderRadius:5,border:'1px solid #1a1a1a',background:'transparent',color:'#c4c4c4',fontSize:10,cursor:'pointer',fontFamily:"'JetBrains Mono',monospace"}}>OPEN</button>
            <button onClick={()=>{setRenamingFolder(folder.id);setRenameFolderText(folder.name)}} style={{padding:'4px 10px',borderRadius:5,border:'1px solid #1a1a1a',background:'transparent',color:'#c4c4c4',fontSize:10,cursor:'pointer',fontFamily:"'JetBrains Mono',monospace"}}>RENAME</button>
            <button onClick={()=>deleteFolder(folder)} style={{padding:'4px 10px',borderRadius:5,border:'1px solid #1a1a1a',background:'transparent',color:'#c4c4c4',fontSize:10,cursor:'pointer',fontFamily:"'JetBrains Mono',monospace"}} onMouseEnter={e=>{e.currentTarget.style.color='#f87171';e.currentTarget.style.borderColor='#f8717130'}} onMouseLeave={e=>{e.currentTarget.style.color='#c4c4c4';e.currentTarget.style.borderColor='#1a1a1a'}}>DELETE</button>
          </>}
        </div>;
      })}</div>}
    </Card>}


    {/* Manage Categories panel */}
    {showCatEditor&&<Card style={{padding:16,marginBottom:12,border:'1px solid rgba(167,139,250,0.2)'}}>
      <div style={{fontSize:13,fontWeight:700,color:'#f0f0f0',marginBottom:10,fontFamily:"'JetBrains Mono',monospace"}}>CUSTOM CATEGORIES</div>
      <div style={{display:'flex',gap:6,marginBottom:12}}>
        <input value={newCatName} onChange={e=>setNewCatName(e.target.value)} onKeyDown={e=>{if(e.key==='Enter')addCustomCat()}} placeholder="New category name" style={{...inputStyle,flex:1,background:'#0a0a0a',padding:'8px 12px',fontSize:12,fontFamily:"'JetBrains Mono',monospace"}}/>
        <Btn onClick={addCustomCat} style={{fontSize:12,padding:'6px 16px'}}>Add Category</Btn>
      </div>
      {customCategories.length===0?<div style={{fontSize:12,color:'#a3a3a3',padding:'12px',textAlign:'center',fontFamily:"'JetBrains Mono',monospace"}}>No custom categories yet. The 12 built-in categories are always available.</div>:
      <div style={{display:'flex',gap:6,flexWrap:'wrap'}}>{customCategories.map(c=><span key={c} style={{display:'inline-flex',alignItems:'center',gap:6,padding:'6px 12px',borderRadius:14,background:'rgba(139,92,246,0.08)',border:'1px solid rgba(139,92,246,0.25)',fontSize:11,color:'#a78bfa',fontFamily:"'JetBrains Mono',monospace"}}>{c}<button onClick={()=>removeCustomCat(c)} style={{background:'none',border:'none',color:'#a78bfa',cursor:'pointer',fontSize:14,padding:0,lineHeight:1}}>x</button></span>)}</div>}
    </Card>}


    {/* Folder breadcrumb */}
    {currentFolder!==null&&<div style={{display:'flex',alignItems:'center',gap:10,padding:'10px 14px',marginBottom:12,background:'rgba(167,139,250,0.05)',border:'1px solid rgba(167,139,250,0.2)',borderRadius:10}}>
      <button onClick={()=>setCurrentFolder(null)} style={{background:'transparent',border:'none',color:'#a78bfa',cursor:'pointer',fontSize:11,fontFamily:"'JetBrains Mono',monospace",padding:0}}>&larr; All Files</button>
      <span style={{color:'#525252'}}>/</span>
      <span style={{fontSize:13,fontWeight:600,color:'#f0f0f0'}}><I n="package" s={13} color="#a78bfa"/> {folders.find(fo=>fo.id===currentFolder)?.name||'Unknown folder'}</span>
      <span style={{marginLeft:'auto',fontSize:11,color:'#c4c4c4',fontFamily:"'JetBrains Mono',monospace"}}>{filtered.length} file{filtered.length!==1?'s':''}</span>
    </div>}


    {/* Drop zone */}
    <div ref={dropRef} onDrop={onDrop} onDragOver={onDragOver} onDragLeave={onDragLeave} onClick={()=>fileRef.current?.click()} style={{border:'2px dashed '+(dragOver?'#2dd4bf':'#1a1a1a'),background:dragOver?'rgba(45,212,191,0.04)':'transparent',borderRadius:12,padding:'24px 16px',textAlign:'center',cursor:'pointer',marginBottom:14,transition:'all 0.15s'}}>
      <I n="upload" s={24} color={dragOver?'#2dd4bf':'#333'}/>
      <div style={{fontSize:13,color:dragOver?'#2dd4bf':'#737373',marginTop:8,fontWeight:600}}>{dragOver?'Drop files to upload':'Drop files here or click to browse'}</div>
      <div style={{fontSize:11,color:'#525252',marginTop:4,fontFamily:"'JetBrains Mono',monospace"}}>PDF, Excel, CSV, images, anything up to 50MB</div>
    </div>


    {/* Pending upload preview */}
    {showAdd&&pendingFiles.length>0&&<Card style={{padding:16,marginBottom:14,border:'1px solid rgba(45,212,191,0.2)'}}>
      <div style={{fontSize:13,fontWeight:700,color:'#f0f0f0',marginBottom:12}}>Ready to upload {pendingFiles.length} file{pendingFiles.length!==1?'s':''}</div>
      <div style={{display:'flex',gap:10,flexWrap:'wrap',alignItems:'center',marginBottom:10}}>
        <label style={{fontSize:11,color:'#c4c4c4'}}>Category:</label>
        <select value={pendingCat} onChange={e=>setPendingCat(e.target.value)} style={{...inputStyle,width:'auto',background:'#0a0a0a',padding:'6px 12px',fontSize:12,fontFamily:"'JetBrains Mono',monospace"}}>
          {CATEGORIES.map(c=><option key={c}>{c}</option>)}
        </select>
        <label style={{fontSize:11,color:'#c4c4c4',marginLeft:6}}>Folder:</label>
        <select value={pendingFolder||''} onChange={e=>setPendingFolder(e.target.value||null)} style={{...inputStyle,width:'auto',background:'#0a0a0a',padding:'6px 12px',fontSize:12,fontFamily:"'JetBrains Mono',monospace"}}>
          <option value="">-- No folder --</option>
          {folders.map(fo=><option key={fo.id} value={fo.id}>{fo.name}</option>)}
        </select>
      </div>
      <div style={{display:'flex',gap:10,flexWrap:'wrap',alignItems:'center',marginBottom:12}}>
        <label style={{fontSize:11,color:'#c4c4c4',whiteSpace:'nowrap'}}>Tags (comma-separated):</label>
        <input value={pendingTags} onChange={e=>setPendingTags(e.target.value)} placeholder="e.g. 2024, college of dupage, q3" style={{...inputStyle,flex:1,minWidth:200,background:'#0a0a0a',padding:'6px 12px',fontSize:12}}/>
      </div>
      <div style={{display:'flex',flexDirection:'column',gap:4,marginBottom:12,maxHeight:160,overflowY:'auto'}}>
        {pendingFiles.map((f,i)=>{
          const existing=allFiles.filter(af=>(af.originalName||af.name)===f.name);
          const willVersion=existing.length>0;
          return <div key={i} style={{display:'flex',alignItems:'center',gap:8,padding:'6px 10px',background:'#0a0a0a',borderRadius:6,fontSize:12}}>
            <I n="file" s={12} color="#737373"/>
            <span style={{color:'#e5e5e5',flex:1,overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}}>{f.name}</span>
            <span style={{color:'#525252',fontFamily:"'JetBrains Mono',monospace",fontSize:11}}>{fmtSize(f.size)}</span>
            {willVersion&&<span style={{padding:'2px 6px',borderRadius:4,background:'#fbbf2415',color:'#fbbf24',fontSize:10,fontWeight:600,fontFamily:"'JetBrains Mono',monospace"}}>v{Math.max(...existing.map(e=>e.version||1))+1}</span>}
            <button onClick={()=>setPendingFiles(pendingFiles.filter((_,j)=>j!==i))} style={{background:'none',border:'none',color:'#525252',cursor:'pointer',fontSize:14,padding:'0 4px'}} title="Remove">x</button>
          </div>;
        })}
      </div>
      {uploadProgress&&<div style={{marginBottom:10,padding:'8px 12px',background:'rgba(45,212,191,0.05)',borderRadius:6,fontSize:11,color:'#2dd4bf',fontFamily:"'JetBrains Mono',monospace"}}>Uploading {uploadProgress.current}/{uploadProgress.total}: {uploadProgress.name}</div>}
      <div style={{display:'flex',gap:6}}>
        <Btn onClick={doUpload} style={{fontSize:12}} disabled={uploading}>{uploading?'Uploading...':'Upload '+pendingFiles.length+' file'+(pendingFiles.length!==1?'s':'')}</Btn>
        <Btn v="secondary" onClick={()=>{setShowAdd(false);setPendingFiles([]);setPendingCat('Other');setPendingTags('');setPendingFolder(null)}} style={{fontSize:12}} disabled={uploading}>Cancel</Btn>
      </div>
    </Card>}


    {/* Legacy docs notice */}
    {legacyDocs.length>0&&<div style={{display:'flex',alignItems:'center',gap:8,padding:'10px 14px',marginBottom:12,background:'rgba(139,92,246,0.04)',border:'1px solid rgba(139,92,246,0.15)',borderRadius:10,flexWrap:'wrap'}}>
      <span style={{fontSize:11,color:'#a78bfa',fontFamily:"'JetBrains Mono',monospace"}}>{legacyDocs.length} legacy historical document{legacyDocs.length!==1?'s':''} from old History tab</span>
      <button onClick={()=>setShowHistorySection(!showHistorySection)} style={{padding:'4px 10px',borderRadius:6,border:'1px solid rgba(139,92,246,0.3)',background:'transparent',color:'#a78bfa',fontSize:11,cursor:'pointer',fontFamily:'inherit',marginLeft:'auto'}}>{showHistorySection?'Hide':'Show'} legacy</button>
    </div>}


    {/* Search inside QuickBooks spreadsheets */}
    {_isAdmin&&allFiles.some(f=>isSpreadsheetFile(f))&&<div style={{marginBottom:14}}>
      <button onClick={()=>setRecOpen(!recOpen)} style={{padding:'8px 14px',borderRadius:8,border:'1px solid '+(recOpen?'#2dd4bf60':'#222'),background:recOpen?'#2dd4bf12':'#111',color:recOpen?'#2dd4bf':'#c4c4c4',fontSize:12,fontWeight:600,cursor:'pointer',fontFamily:"'JetBrains Mono',monospace"}}>{recOpen?'Hide search':'Search inside QuickBooks files'} &gt;&gt; invoices, POs, payments, checks</button>
      {recOpen&&<Card style={{padding:14,marginTop:8}}>
        <div style={{display:'flex',gap:8,flexWrap:'wrap',marginBottom:10}}>
          <input value={recQuery} onChange={e=>{setRecQuery(e.target.value);setRecPick(null)}} placeholder="Invoice or check number, customer, vendor, amount..." style={{...inputStyle,flex:1,minWidth:220,maxWidth:420,background:'#0a0a0a',border:'1px solid #222',padding:'10px 16px',fontSize:13,fontFamily:"'JetBrains Mono',monospace"}}/>
          <select value={recKind} onChange={e=>{setRecKind(e.target.value);setRecPick(null)}} style={{...inputStyle,width:'auto',background:'#0a0a0a',border:'1px solid #222',padding:'10px 16px',fontSize:13,fontFamily:"'JetBrains Mono',monospace"}}>
            <option value="">All records</option><option value="invoice">Invoices</option><option value="purchase_order">Purchase orders</option><option value="vendor_payment">Vendor payments</option><option value="customer_payment">Customer payments</option><option value="check_expense">Checks &amp; expenses</option>
          </select>
        </div>
        {recState==='loading'&&<div style={{fontSize:12,color:'#2dd4bf',fontFamily:"'JetBrains Mono',monospace"}}>Reading the spreadsheets...</div>}
        {recState==='error'&&<div style={{fontSize:12,color:'#f87171'}}>Could not read the spreadsheets. Close and reopen this search to try again.</div>}
        {recState==='ready'&&recIdx&&<div style={{fontSize:11,color:'#737373',fontFamily:"'JetBrains Mono',monospace",marginBottom:8}}>{recIdx.records.length} records from {recIdx.fileCount} spreadsheet{recIdx.fileCount===1?'':'s'}{recIdx.errors.length>0&&<span style={{color:'#f87171'}}> &gt;&gt; could not read: {recIdx.errors.map(e=>e.fileName).join(', ')}</span>}</div>}
        {recResult&&(recResult.error?<div style={{fontSize:12,color:'#f87171'}}>{recResult.error}</div>:<div>
          <div style={{fontSize:12,color:'#c4c4c4',marginBottom:6}}>{recResult.total} match{recResult.total===1?'':'es'}{recResult.total>0&&<span> &gt;&gt; total <span style={{color:'#2dd4bf',fontFamily:"'JetBrains Mono',monospace"}}>{fiUsd(recResult.amount)}</span></span>}{recResult.truncated&&<span style={{color:'#737373'}}> (showing the first {recResult.rows.length}; narrow the search)</span>}</div>
          {recResult.rows.length>0&&<div style={{overflowX:'auto',borderRadius:8,border:'1px solid #1a1a1a'}}><table style={{width:'100%',borderCollapse:'collapse',minWidth:640,fontSize:12}}>
            <thead><tr style={{background:'#050505'}}>{['Date','Type','#','Name','Amount','Source'].map(h=><th key={h} style={{padding:'8px 10px',textAlign:h==='Amount'?'right':'left',fontSize:10,fontWeight:700,color:'#a3a3a3',textTransform:'uppercase',letterSpacing:1.2}}>{h}</th>)}</tr></thead>
            <tbody>{recResult.rows.map((r,i)=><tr key={r.fileId+r.sheet+r.row+'-'+i} onClick={()=>setRecPick(recPick===r?null:r)} style={{cursor:'pointer',borderTop:'1px solid #111',background:recPick===r?'#2dd4bf10':'transparent'}}>
              <td style={{padding:'7px 10px',color:'#c4c4c4',fontFamily:"'JetBrains Mono',monospace",whiteSpace:'nowrap'}}>{fiUs(r.date)}</td>
              <td style={{padding:'7px 10px',color:'#a3a3a3'}}>{r.type||FI_KIND[r.kind]}</td>
              <td style={{padding:'7px 10px',color:'#e5e5e5',fontFamily:"'JetBrains Mono',monospace"}}>{r.num||'--'}</td>
              <td style={{padding:'7px 10px',color:'#e5e5e5'}}>{r.name||'--'}</td>
              <td style={{padding:'7px 10px',textAlign:'right',color:'#2dd4bf',fontFamily:"'JetBrains Mono',monospace",whiteSpace:'nowrap'}}>{r.amount==null?'--':fiUsd(r.amount)}</td>
              <td style={{padding:'7px 10px',color:'#737373',fontSize:11}}>{r.fileName} &gt;&gt; {r.sheet}</td>
            </tr>)}</tbody>
          </table></div>}
          {recResult.total===0&&<div style={{fontSize:12,color:'#a3a3a3'}}>No matches in the uploaded spreadsheets.</div>}
        </div>)}
        {recPick&&recIdx&&<div style={{marginTop:12,padding:12,background:'#0a0a0a',borderRadius:8,border:'1px solid #1a1a1a'}}>
          <div style={{fontSize:13,fontWeight:700,color:'#f0f0f0',marginBottom:6}}>{recPick.type||FI_KIND[recPick.kind]} {recPick.num}{recPick.name?' >> '+recPick.name:''}</div>
          <div style={{fontSize:11,color:'#a3a3a3',fontFamily:"'JetBrains Mono',monospace",lineHeight:1.7,marginBottom:8}}>
            {fiUs(recPick.date)}{recPick.amount!=null?' >> '+fiUsd(recPick.amount):''}{recPick.paidFrom?' >> '+recPick.paidFrom:''}{recPick.method?' >> '+recPick.method:''}{recPick.memo?' >> '+recPick.memo:''}
            <br/>{recFileUrl(recPick.fileId)?<a href={recFileUrl(recPick.fileId)} target="_blank" rel="noopener noreferrer" style={{color:'#2dd4bf'}}>{recPick.fileName}</a>:recPick.fileName} &gt;&gt; {recPick.sheet} row {recPick.row}
          </div>
          {(()=>{const jl=journalFor(recIdx,recPick);return jl.length===0?<div style={{fontSize:11,color:'#737373'}}>No Journal Detail lines for this record in the uploaded files.</div>:<table style={{width:'100%',borderCollapse:'collapse',fontSize:11}}><thead><tr>{['Account','Memo','Debit','Credit'].map(h=><th key={h} style={{padding:'4px 8px',textAlign:h==='Debit'||h==='Credit'?'right':'left',fontSize:10,color:'#737373',textTransform:'uppercase'}}>{h}</th>)}</tr></thead><tbody>{jl.map((l,i)=><tr key={i} style={{borderTop:'1px solid #111'}}><td style={{padding:'4px 8px',color:'#e5e5e5'}}>{l.account||'--'}</td><td style={{padding:'4px 8px',color:'#a3a3a3'}}>{l.memo||'--'}</td><td style={{padding:'4px 8px',textAlign:'right',color:'#2dd4bf',fontFamily:"'JetBrains Mono',monospace"}}>{l.debit==null?'':fiUsd(l.debit)}</td><td style={{padding:'4px 8px',textAlign:'right',color:'#2dd4bf',fontFamily:"'JetBrains Mono',monospace"}}>{l.credit==null?'':fiUsd(l.credit)}</td></tr>)}</tbody></table>})()}
        </div>}
      </Card>}
    </div>}


    {/* Files table */}
    <div style={{overflowX:'auto',borderRadius:12,border:'1px solid #1a1a1a',background:'#000'}}>
      <table style={{width:'100%',borderCollapse:'collapse',minWidth:780}}>
        <thead><tr style={{background:'#050505'}}>
          {[['name','Name',220],['category','Category',110],['folder','Folder',130],['size','Size',80],['uploadedBy','Uploaded By',130],['date','Date',150],['','',180]].map(([col,label,w])=>
            <th key={label||'actions'} onClick={col?()=>handleSort(col):undefined} style={{padding:'10px 10px',textAlign:'left',fontSize:10,fontWeight:700,color:'#a3a3a3',textTransform:'uppercase',letterSpacing:1.2,cursor:col?'pointer':'default',whiteSpace:'nowrap',fontFamily:"'JetBrains Mono',monospace",minWidth:w,borderBottom:'1px solid #111'}}>{label}{sortBy===col&&<span style={{color:'#2dd4bf',marginLeft:3}}>{sortDir==='asc'?'\u25B2':'\u25BC'}</span>}</th>
          )}
        </tr></thead>
        <tbody>{filtered.length===0?<tr><td colSpan={7} style={{padding:'40px 16px',textAlign:'center',fontSize:12,color:'#a3a3a3',fontFamily:"'JetBrains Mono',monospace"}}>No files{search||catFilter!=='all'?' match these filters':' yet -- upload your first file above'}</td></tr>:filtered.filter(f=>!f._legacy||isLegacyVisible).map(f=>{
          const versions=versionsByGroup[f._legacy?'__legacy_'+f.id:groupKey(f)]||[];
          const hasVersions=versions.length>1;
          return <React.Fragment key={f.id}>
          <tr style={{borderBottom:'1px solid #0a0a0a',transition:'background 0.1s',background:f._legacy?'rgba(139,92,246,0.03)':'transparent'}} onMouseEnter={e=>{e.currentTarget.style.background=f._legacy?'rgba(139,92,246,0.06)':'#050505'}} onMouseLeave={e=>{e.currentTarget.style.background=f._legacy?'rgba(139,92,246,0.03)':'transparent'}}>
            <td style={{padding:'10px 10px'}}>
              <div style={{display:'flex',alignItems:'center',gap:8}}>
                <I n={isPdf(f.type,f.name)?'file':isImage(f.type,f.name)?'package':'file'} s={14} color={isPdf(f.type,f.name)?'#f87171':isImage(f.type,f.name)?'#a78bfa':'#737373'}/>
                <div style={{minWidth:0,flex:1}}>
                  <div style={{fontSize:12,fontWeight:600,color:'#e5e5e5',overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}}>{f.originalName||f.name}</div>
                  <div style={{fontSize:10,color:'#525252',fontFamily:"'JetBrains Mono',monospace"}}>
                    {f._legacy?'LEGACY':'v'+(f.version||1)}
                    {hasVersions&&!f._legacy&&<button onClick={()=>setShowVersionsFor(showVersionsFor===f.id?null:f.id)} style={{background:'none',border:'none',color:'#a78bfa',cursor:'pointer',fontSize:10,fontFamily:'inherit',marginLeft:6,padding:0}}>{showVersionsFor===f.id?'hide':versions.length+' versions'}</button>}
                  </div>
                  {(f.tags||[]).length>0&&<div style={{display:'flex',gap:3,flexWrap:'wrap',marginTop:4}}>{(f.tags||[]).slice(0,5).map(t=><span key={t} style={{padding:'1px 7px',borderRadius:10,background:'rgba(251,191,36,0.08)',border:'1px solid rgba(251,191,36,0.2)',fontSize:9,color:'#fbbf24',fontFamily:"'JetBrains Mono',monospace"}}>{t}</span>)}{(f.tags||[]).length>5&&<span style={{fontSize:9,color:'#525252',fontFamily:"'JetBrains Mono',monospace"}}>+{(f.tags||[]).length-5}</span>}</div>}
                </div>
              </div>
            </td>
            <td style={{padding:'10px 10px'}}>
              {f._legacy?<span style={{padding:'3px 8px',borderRadius:4,background:'#8b5cf615',color:'#8b5cf6',fontSize:10,fontWeight:600,fontFamily:"'JetBrains Mono',monospace"}}>Legacy</span>:
              <select value={f.category||'Other'} onChange={e=>updateCat(f,e.target.value)} style={{background:'transparent',border:'1px solid '+colorFor(f.category)+'30',color:colorFor(f.category),borderRadius:5,padding:'2px 6px',fontSize:9,fontFamily:"'JetBrains Mono',monospace",cursor:'pointer',outline:'none',fontWeight:600}}>{[...new Set([...CATEGORIES,f.category].filter(Boolean))].map(c=><option key={c} style={{background:'#111',color:'#e5e5e5'}}>{c}</option>)}</select>}
            </td>
            <td style={{padding:'10px 10px'}}>
              {f._legacy?<span style={{fontSize:11,color:'#737373',fontFamily:"'JetBrains Mono',monospace"}}>--</span>:
              <select value={f.folderId||''} onChange={e=>moveFileToFolder(f,e.target.value||null)} style={{background:'transparent',border:'1px solid '+(f.folderId?'#a78bfa30':'#1a1a1a'),color:f.folderId?'#a78bfa':'#a3a3a3',borderRadius:5,padding:'2px 6px',fontSize:9,fontFamily:"'JetBrains Mono',monospace",cursor:'pointer',outline:'none',fontWeight:600,maxWidth:110}}><option value="" style={{background:'#111',color:'#e5e5e5'}}>(none)</option>{folders.map(fo=><option key={fo.id} value={fo.id} style={{background:'#111',color:'#e5e5e5'}}>{fo.name}</option>)}</select>}
            </td>
            <td style={{padding:'10px 10px',fontSize:11,color:'#c4c4c4',fontFamily:"'JetBrains Mono',monospace",whiteSpace:'nowrap'}}>{fmtSize(f.size)}</td>
            <td style={{padding:'10px 10px',fontSize:11,color:'#c4c4c4',whiteSpace:'nowrap'}}>{f.uploadedBy||'--'}</td>
            <td style={{padding:'10px 10px',fontSize:11,color:'#c4c4c4',whiteSpace:'nowrap',fontFamily:"'JetBrains Mono',monospace"}}>{fmtDate(f.uploadedAt)}</td>
            <td style={{padding:'10px 10px',whiteSpace:'nowrap'}}>
              <button onClick={()=>setPreviewFile(f)} style={{background:'none',border:'1px solid #1a1a1a',color:'#a3a3a3',cursor:'pointer',fontSize:10,fontFamily:"'JetBrains Mono',monospace",padding:'4px 8px',borderRadius:5,marginRight:4,transition:'all 0.15s'}} onMouseEnter={e=>{e.currentTarget.style.color='#2dd4bf';e.currentTarget.style.borderColor='#2dd4bf30'}} onMouseLeave={e=>{e.currentTarget.style.color='#a3a3a3';e.currentTarget.style.borderColor='#1a1a1a'}}>VIEW</button>
              <button onClick={()=>sendToBrain(f)} disabled={loadingBrainFile===f.id} style={{background:'none',border:'1px solid '+(loadingBrainFile===f.id?'#525252':'rgba(167,139,250,0.3)'),color:loadingBrainFile===f.id?'#525252':'#a78bfa',cursor:loadingBrainFile===f.id?'wait':'pointer',fontSize:10,fontFamily:"'JetBrains Mono',monospace",padding:'4px 8px',borderRadius:5,marginRight:4,transition:'all 0.15s'}}>{loadingBrainFile===f.id?'LOADING':'BRAIN'}</button>
              {!f._legacy&&<button onClick={()=>{setEditTagsFor(editTagsFor===f.id?null:f.id);setTagInput((f.tags||[]).join(', '))}} style={{background:'none',border:'1px solid '+(editTagsFor===f.id?'#fbbf24':'#1a1a1a'),color:editTagsFor===f.id?'#fbbf24':'#a3a3a3',cursor:'pointer',fontSize:10,fontFamily:"'JetBrains Mono',monospace",padding:'4px 8px',borderRadius:5,marginRight:4,transition:'all 0.15s'}}>TAGS</button>}
              {f.url&&<a href={f.url} download={f.originalName||f.name} target="_blank" rel="noopener noreferrer" style={{display:'inline-block',background:'none',border:'1px solid #1a1a1a',color:'#a3a3a3',textDecoration:'none',fontSize:10,fontFamily:"'JetBrains Mono',monospace",padding:'4px 8px',borderRadius:5,marginRight:4,transition:'all 0.15s'}} onMouseEnter={e=>{e.currentTarget.style.color='#2dd4bf';e.currentTarget.style.borderColor='#2dd4bf30'}} onMouseLeave={e=>{e.currentTarget.style.color='#a3a3a3';e.currentTarget.style.borderColor='#1a1a1a'}}>DOWNLOAD</a>}
              <button onClick={()=>deleteFile(f)} style={{background:'none',border:'1px solid #1a1a1a',color:'#a3a3a3',cursor:'pointer',fontSize:10,fontFamily:"'JetBrains Mono',monospace",padding:'4px 8px',borderRadius:5,transition:'all 0.15s'}} onMouseEnter={e=>{e.currentTarget.style.color='#f87171';e.currentTarget.style.borderColor='#f8717130'}} onMouseLeave={e=>{e.currentTarget.style.color='#a3a3a3';e.currentTarget.style.borderColor='#1a1a1a'}}>DEL</button>
            </td>
          </tr>
          {/* Tag editor expansion */}
          {editTagsFor===f.id&&!f._legacy&&<tr style={{background:'#050505'}}><td colSpan={7} style={{padding:'12px 16px 16px 42px',borderBottom:'1px solid #1a1a1a'}}>
            <div style={{fontSize:10,color:'#525252',fontFamily:"'JetBrains Mono',monospace",letterSpacing:1,marginBottom:8,textTransform:'uppercase'}}>EDIT TAGS (comma-separated)</div>
            <div style={{display:'flex',gap:6}}>
              <input value={tagInput} onChange={e=>setTagInput(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'){updateTags(f,tagInput);setEditTagsFor(null)}}} placeholder="e.g. 2024, college of dupage, q3, urgent" style={{...inputStyle,flex:1,background:'#000',padding:'8px 12px',fontSize:12,fontFamily:"'JetBrains Mono',monospace"}} autoFocus/>
              <Btn onClick={()=>{updateTags(f,tagInput);setEditTagsFor(null)}} style={{fontSize:11,padding:'6px 14px'}}>Save</Btn>
              <Btn v="secondary" onClick={()=>setEditTagsFor(null)} style={{fontSize:11,padding:'6px 14px'}}>Cancel</Btn>
            </div>
          </td></tr>}
          {/* Version history expansion */}
          {showVersionsFor===f.id&&hasVersions&&!f._legacy&&<tr style={{background:'#050505'}}><td colSpan={7} style={{padding:'12px 16px 16px 42px',borderBottom:'1px solid #1a1a1a'}}>
            <div style={{fontSize:10,color:'#525252',fontFamily:"'JetBrains Mono',monospace",letterSpacing:1,marginBottom:8,textTransform:'uppercase'}}>VERSION HISTORY</div>
            <div style={{display:'flex',flexDirection:'column',gap:4}}>
              {versions.map(v=><div key={v.id} style={{display:'flex',alignItems:'center',gap:10,padding:'8px 12px',background:'#0a0a0a',borderRadius:6,fontSize:11}}>
                <span style={{padding:'2px 6px',borderRadius:4,background:v.id===f.id?'#2dd4bf15':'#52525215',color:v.id===f.id?'#2dd4bf':'#737373',fontSize:10,fontWeight:700,fontFamily:"'JetBrains Mono',monospace"}}>v{v.version||1}{v.id===f.id?' CURRENT':''}</span>
                <span style={{color:'#a3a3a3',fontFamily:"'JetBrains Mono',monospace"}}>{fmtDate(v.uploadedAt)}</span>
                <span style={{color:'#525252',marginLeft:'auto',fontFamily:"'JetBrains Mono',monospace"}}>{fmtSize(v.size)}</span>
                <span style={{color:'#737373'}}>{v.uploadedBy}</span>
                {v.url&&<a href={v.url} download={v.originalName||v.name} target="_blank" rel="noopener noreferrer" style={{color:'#2dd4bf',textDecoration:'none',fontSize:10,fontFamily:"'JetBrains Mono',monospace",padding:'2px 6px'}}>DL</a>}
                {v.id!==f.id&&<button onClick={()=>{if(confirm('Delete v'+(v.version||1)+'?'))deleteSop(v.id)}} style={{background:'none',border:'none',color:'#525252',cursor:'pointer',fontSize:10,fontFamily:"'JetBrains Mono',monospace",padding:'2px 6px'}}>DEL</button>}
              </div>)}
            </div>
          </td></tr>}
          </React.Fragment>;
        })}</tbody>
      </table>
    </div>
    <div style={{fontSize:11,color:'#525252',textAlign:'center',padding:'10px 0',fontFamily:"'JetBrains Mono',monospace"}}>{filtered.length} of {totalFiles} file{totalFiles!==1?'s':''}{search?' matching "'+search+'"':''}</div>


    {/* Preview modal */}
    {previewFile&&<div style={{position:'fixed',inset:0,zIndex:99998,display:'flex',alignItems:'center',justifyContent:'center',padding:20,animation:'fadeUp 0.15s'}}>
      <div onClick={()=>setPreviewFile(null)} style={{position:'absolute',inset:0,background:'rgba(0,0,0,0.85)',backdropFilter:'blur(20px)'}}/>
      <div style={{position:'relative',width:'100%',maxWidth:900,maxHeight:'90vh',background:'#0a0a0a',borderRadius:14,border:'1px solid #1a1a1a',display:'flex',flexDirection:'column',overflow:'hidden'}}>
        <div style={{padding:'14px 18px',borderBottom:'1px solid #1a1a1a',display:'flex',alignItems:'center',gap:10,flexWrap:'wrap'}}>
          <I n={isPdf(previewFile.type,previewFile.name)?'file':isImage(previewFile.type,previewFile.name)?'package':'file'} s={16} color="#737373"/>
          <div style={{flex:1,minWidth:0}}>
            <div style={{fontSize:13,fontWeight:700,color:'#e5e5e5',overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}}>{previewFile.originalName||previewFile.name}</div>
            <div style={{fontSize:10,color:'#525252',fontFamily:"'JetBrains Mono',monospace"}}>{fmtSize(previewFile.size)} -- {previewFile.category||'Other'} -- {fmtDate(previewFile.uploadedAt)}</div>
          </div>
          <Btn v="secondary" onClick={()=>{sendToBrain(previewFile);setPreviewFile(null)}} style={{fontSize:11,padding:'6px 12px'}}>Send to Brain</Btn>
          {previewFile.url&&<a href={previewFile.url} download={previewFile.originalName||previewFile.name} target="_blank" rel="noopener noreferrer" style={{textDecoration:'none'}}><Btn v="secondary" style={{fontSize:11,padding:'6px 12px'}}>Download</Btn></a>}
          <button onClick={()=>setPreviewFile(null)} style={{background:'none',border:'1px solid #1a1a1a',color:'#737373',cursor:'pointer',fontSize:11,fontFamily:'inherit',padding:'6px 12px',borderRadius:6}}>Close</button>
        </div>
        <div style={{flex:1,overflow:'auto',background:'#000'}}>
          {isImage(previewFile.type,previewFile.name)?<StaffFile as="img" url={previewFile.url} alt={previewFile.name} style={{display:'block',maxWidth:'100%',margin:'0 auto'}}/>:
           isPdf(previewFile.type,previewFile.name)?<StaffFile as="iframe" url={previewFile.url} style={{width:'100%',height:'70vh',border:'none',background:'#fff'}} title={previewFile.name}/>:
           <div style={{padding:40,textAlign:'center',color:'#737373'}}>
             <I n="file" s={32} color="#333"/>
             <div style={{fontSize:13,marginTop:12}}>Preview not available for this file type</div>
             <div style={{fontSize:11,color:'#525252',marginTop:6,fontFamily:"'JetBrains Mono',monospace"}}>{(previewFile.type||'unknown')} -- click Download to open</div>
           </div>}
        </div>
      </div>
    </div>}
  </div>;
}




function UserMgmtPage({notify,reps,vendors,customSops,addSop,deleteSop,savePlannerVendorPolicy,allJobs,jobs,lineItems,customers}){
  const [users,setUsers]=useState([]);
  const [loading,setLoading]=useState(true);
  const [showAdd,setShowAdd]=useState(false);
  const [changingPw,setChangingPw]=useState(null);
  const [editingUser,setEditingUser]=useState(null);
  const [newUser,setNewUser]=useState({name:"",username:"",password:"",role:"sales",rep_id:""});


  useEffect(()=>{(async()=>{const data=await db.fetchUsers();if(data)setUsers(data);setLoading(false)})()},[]);


  // Load Clerk user roles from SOPs settings
  const clerkRolesRaw=(customSops||[]).find(s=>s.id==="CLERK_USER_ROLES"&&s.cat==="Settings");
  const clerkRoles=clerkRolesRaw?JSON.parse(clerkRolesRaw.content||"{}"):{}; 
  // clerkRoles = { "clerk-id-xxx": { role: "admin", pages: [...], name: "...", email: "..." } }


  const saveClerkRole=(clerkId,roleData)=>{
    const updated={...clerkRoles,[clerkId]:roleData};
    addSop({id:"CLERK_USER_ROLES",title:"Clerk User Roles",cat:"Settings",icon:"shield",content:JSON.stringify(updated),custom:true});
    notify("Updated role for "+roleData.name);
  };


  // Get all Clerk users from the clerkRoles store
  const clerkUsers=Object.entries(clerkRoles).map(([id,data])=>({id,clerkId:id,...data}));


  const addUser=async()=>{if(!newUser.name||!newUser.username||!newUser.password){notify("All fields required");return}if(newUser.password.length<8){notify("Password must be at least 8 characters");return}const user={id:"USR-"+Math.random().toString(36).slice(2,8).toUpperCase(),username:newUser.username.trim().toLowerCase(),password:newUser.password,role:newUser.role,rep_id:newUser.role==="sales"?newUser.rep_id:"",name:newUser.name.trim()};const res=await db.saveUser(user);if(res?.ok){const{password:_pw,...shown}=user;setUsers(p=>[...p,shown]);setNewUser({name:"",username:"",password:"",role:"sales",rep_id:""});setShowAdd(false);notify("User created: "+user.name)}else{notify(res?.code==="signin"?"Sign out and sign in again, then try that once more":"Error creating user -- username may exist")}};


  const deleteUser=async(id)=>{if(!confirm("Delete this user?"))return;const res=await db.deleteUser(id);if(!res?.ok){notify(res?.code==="signin"?"Sign out and sign in again, then try that once more":"Error deleting user");return}setUsers(p=>p.filter(u=>u.id!==id));notify("User deleted")};


  const roleColor={admin:"#2dd4bf",office:"#a78bfa",sales:"#fbbf24"};
  const allPages=["dashboard","jobs","deliveries","documents","files","commissions","financials","salesportal","prospects","playbook","tasks","notes","brain","exitreadiness","usermgmt"];
  const pageLabels={dashboard:"Command Center",jobs:"Job Records",deliveries:"Delivery Tracker",documents:"Documents",files:"Files",commissions:"Commissions",financials:"Financials",salesportal:"Sales Portal",prospects:"Prospects",playbook:"Playbook & SOPs",tasks:"Tasks",notes:"Notes",brain:"Brain",exitreadiness:"Exit Readiness",usermgmt:"Users & Permissions"};
  const roleDefaults={admin:allPages,office:["dashboard","jobs","deliveries","documents","files","salesportal","prospects","playbook","tasks","notes","brain"],sales:["dashboard","jobs","deliveries","documents","files","tasks","notes","brain","salesportal","prospects"]};


  const allUsersList=[
    ...users.map(u=>{const dbPages=(()=>{try{return u.pages?JSON.parse(u.pages):null}catch{return null}})();return{...u,source:"password",pages:u.pages,_pages:dbPages||roleDefaults[u.role]||roleDefaults.sales}}),
    ...clerkUsers.map(u=>({...u,source:"clerk",username:u.email||"Google/Apple",pages:u.pages,_pages:u.pages||roleDefaults[u.role||"admin"]}))
  ];


  return <div style={{animation:"fadeUp 0.4s"}}>
    <Header title="Users & Permissions" sub="Manage team access"/>
    <PlannerBookingCard reps={reps} customSops={customSops} addSop={addSop} notify={notify}/>
    <PlannerVendorCard vendors={vendors} customSops={customSops} savePolicy={savePlannerVendorPolicy} notify={notify} jobs={allJobs||jobs} lineItems={lineItems} customers={customers}/>
    <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:16,flexWrap:"wrap",gap:8}}>
      <div style={{fontSize:13,color:"#a3a3a3"}}>{allUsersList.length} user{allUsersList.length!==1?"s":""} ({users.length} password, {clerkUsers.length} Google/Apple)</div>
      <Btn onClick={()=>setShowAdd(!showAdd)}>{showAdd?"Cancel":"+ Add User"}</Btn>
    </div>


    {showAdd&&<Card style={{padding:20,marginBottom:16,border:"1px solid rgba(45,212,191,0.15)"}}>
      <div style={{fontSize:15,fontWeight:700,color:"#2dd4bf",marginBottom:14}}>New User (Username/Password)</div>
      <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(180px,1fr))",gap:10,marginBottom:12}}>
        <div><label style={{fontSize:13,color:"#c4c4c4",display:"block",marginBottom:4}}>Full Name</label><input value={newUser.name} onChange={e=>setNewUser({...newUser,name:e.target.value})} style={{width:"100%",padding:"10px 14px",background:"#000",border:"1px solid rgba(255,255,255,0.08)",borderRadius:10,color:"#f0f0f0",fontSize:14,fontFamily:"inherit",outline:"none",boxSizing:"border-box"}} placeholder="Full name"/></div>
        <div><label style={{fontSize:13,color:"#c4c4c4",display:"block",marginBottom:4}}>Username</label><input value={newUser.username} onChange={e=>setNewUser({...newUser,username:e.target.value})} style={{width:"100%",padding:"10px 14px",background:"#000",border:"1px solid rgba(255,255,255,0.08)",borderRadius:10,color:"#f0f0f0",fontSize:14,fontFamily:"inherit",outline:"none",boxSizing:"border-box"}} placeholder="Username"/></div>
        <div><label style={{fontSize:13,color:"#c4c4c4",display:"block",marginBottom:4}}>Password</label><input value={newUser.password} onChange={e=>setNewUser({...newUser,password:e.target.value})} type="password" style={{width:"100%",padding:"10px 14px",background:"#000",border:"1px solid rgba(255,255,255,0.08)",borderRadius:10,color:"#f0f0f0",fontSize:14,fontFamily:"inherit",outline:"none",boxSizing:"border-box"}} placeholder="Password"/></div>
      </div>
      <div style={{marginBottom:12}}><label style={{fontSize:13,color:"#c4c4c4",display:"block",marginBottom:6}}>Role</label><div style={{display:"flex",gap:6}}>{[{v:"admin",l:"Admin",d:"Full access"},{v:"office",l:"Office",d:"Operations access"},{v:"sales",l:"Sales",d:"Own jobs only"}].map(r=><button key={r.v} onClick={()=>setNewUser({...newUser,role:r.v})} style={{flex:1,padding:"10px",borderRadius:10,border:"1px solid "+(newUser.role===r.v?roleColor[r.v]+"60":"#222"),background:newUser.role===r.v?roleColor[r.v]+"12":"transparent",color:newUser.role===r.v?roleColor[r.v]:"#737373",fontSize:13,cursor:"pointer",fontFamily:"inherit",transition:"all 0.15s",textAlign:"center"}}><div style={{fontWeight:600,marginBottom:2}}>{r.l}</div><div style={{fontSize:11,opacity:0.7}}>{r.d}</div></button>)}</div></div>
      {newUser.role==="sales"&&<div style={{marginBottom:12}}><label style={{fontSize:13,color:"#c4c4c4",display:"block",marginBottom:4}}>Link to Sales Rep</label><select value={newUser.rep_id} onChange={e=>setNewUser({...newUser,rep_id:e.target.value})} style={{width:"100%",padding:"10px 14px",background:"#000",border:"1px solid rgba(255,255,255,0.08)",borderRadius:10,color:"#f0f0f0",fontSize:14,fontFamily:"inherit",outline:"none",boxSizing:"border-box"}}><option value="">Select rep...</option>{reps.filter(r=>!r.id.includes("SEED_FLAG")).map(r=><option key={r.id} value={r.id}>{r.name} -- {r.territory}</option>)}</select></div>}
      <Btn onClick={addUser}>Create User</Btn>
    </Card>}


    {loading?<div style={{textAlign:"center",padding:40,color:"#737373"}}>Loading users...</div>:
    <div style={{display:"grid",gap:10}}>
      {allUsersList.map(u=><Card key={u.id} style={{padding:16,border:editingUser===u.id?"1px solid #a78bfa30":"1px solid rgba(255,255,255,0.04)"}} hover>
        <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",flexWrap:"wrap",gap:10}}>
          <div style={{display:"flex",alignItems:"center",gap:12}}>
            {u.avatar?<img src={u.avatar} style={{width:40,height:40,borderRadius:12,objectFit:"cover"}}/>:
            <div style={{width:40,height:40,borderRadius:12,background:(roleColor[u.role]||"#525252")+"15",display:"flex",alignItems:"center",justifyContent:"center",fontSize:16,fontWeight:800,color:roleColor[u.role]||"#525252",fontFamily:"'JetBrains Mono',monospace"}}>{(u.name||"?")[0]}</div>}
            <div>
              <div style={{fontSize:15,fontWeight:600,color:"#f0f0f0"}}>{u.name}</div>
              <div style={{display:"flex",alignItems:"center",gap:6}}><span style={{fontSize:12,color:"#a3a3a3",fontFamily:"'JetBrains Mono',monospace"}}>{u.username||u.email||""}</span>{u.source==="clerk"&&<span style={{fontSize:9,padding:"2px 6px",borderRadius:4,background:"#a78bfa15",color:"#a78bfa",fontWeight:600}}>{u.email?.includes("google")?"GOOGLE":"SSO"}</span>}</div>
            </div>
          </div>
          <div style={{display:"flex",alignItems:"center",gap:8}}>
            <Badge label={u.role||"admin"} color={roleColor[u.role||"admin"]||"#525252"}/>
            {u.rep_id&&<span style={{fontSize:12,color:"#737373"}}>{reps.find(r=>r.id===u.rep_id)?.name||""}</span>}
            <button onClick={()=>setEditingUser(editingUser===u.id?null:u.id)} style={{padding:"4px 10px",borderRadius:6,border:"1px solid #333",background:"transparent",color:"#a3a3a3",fontSize:11,cursor:"pointer",fontFamily:"inherit",transition:"all 0.15s"}} onMouseEnter={e=>{e.currentTarget.style.color="#a78bfa";e.currentTarget.style.borderColor="#a78bfa"}} onMouseLeave={e=>{e.currentTarget.style.color="#a3a3a3";e.currentTarget.style.borderColor="#333"}}>{editingUser===u.id?"Close":"Edit"}</button>
            {u.id!=="USR-000"&&u.source!=="clerk"&&<button onClick={()=>deleteUser(u.id)} style={{padding:"4px 10px",borderRadius:6,border:"1px solid #333",background:"transparent",color:"#737373",fontSize:12,cursor:"pointer",fontFamily:"inherit",transition:"all 0.15s"}} onMouseEnter={e=>{e.currentTarget.style.color="#f87171";e.currentTarget.style.borderColor="#f87171"}} onMouseLeave={e=>{e.currentTarget.style.color="#737373";e.currentTarget.style.borderColor="#333"}}>Remove</button>}
          </div>
        </div>


        {editingUser===u.id&&<div style={{marginTop:14,padding:16,background:"#0a0a0a",borderRadius:12,border:"1px solid #222"}}>
          <div style={{fontSize:13,fontWeight:700,color:"#a78bfa",marginBottom:12}}>Edit Permissions -- {u.name}</div>
          {/* Role selector */}
          <div style={{marginBottom:14}}><label style={{fontSize:12,color:"#737373",display:"block",marginBottom:6}}>Role</label>
          <div style={{display:"flex",gap:6}}>{[{v:"admin",l:"Admin"},{v:"office",l:"Office"},{v:"sales",l:"Sales"}].map(r=><button key={r.v} onClick={()=>{
            const newPages=JSON.stringify(roleDefaults[r.v]);
            if(u.source==="clerk"){saveClerkRole(u.clerkId,{...clerkRoles[u.clerkId],role:r.v,name:u.name,email:u.email||"",pages:roleDefaults[r.v]})}
            else{
              db.saveUser({...u,role:r.v,pages:newPages}).then((res)=>{if(!res?.ok){notify(res?.code==="signin"?"Sign out and sign in again, then try that once more":"Error updating role");return}setUsers(prev=>prev.map(x=>x.id===u.id?{...x,role:r.v,pages:newPages}:x));notify("Role updated to "+r.l+" -- pages reset to default")}).catch(()=>{})
            }
          }} style={{padding:"8px 16px",borderRadius:8,border:"1px solid "+((u.role||"admin")===r.v?(roleColor[r.v]||"#525252")+"60":"#222"),background:(u.role||"admin")===r.v?(roleColor[r.v]||"#525252")+"12":"transparent",color:(u.role||"admin")===r.v?roleColor[r.v]:"#737373",fontSize:12,fontWeight:600,cursor:"pointer",fontFamily:"inherit",transition:"all 0.15s"}}>{r.l}</button>)}</div></div>


          {/* Page-level permissions -- granular control regardless of role */}
          <div><label style={{fontSize:12,color:"#737373",display:"block",marginBottom:8}}>Visible Pages<span style={{color:"#525252",fontWeight:400,marginLeft:6}}>Click to show/hide</span></label>
          <div style={{display:"flex",flexWrap:"wrap",gap:6}}>
            {allPages.map(p=>{
              const storedPages=u.source==="clerk"?(clerkRoles[u.clerkId]?.pages||null):null;
              const dbPages=(()=>{try{return u.pages?JSON.parse(u.pages):null}catch{return null}})();
              const pages=storedPages||dbPages||roleDefaults[u.role||"admin"];
              const isOn=pages.includes(p);
              return <button key={p} onClick={()=>{
                const newPages=isOn?pages.filter(x=>x!==p):[...pages,p];
                const newPagesStr=JSON.stringify(newPages);
                if(u.source==="clerk"){saveClerkRole(u.clerkId,{...clerkRoles[u.clerkId],role:u.role||"admin",name:u.name,email:u.email||"",pages:newPages})}
                else{
                  db.saveUser({...u,pages:newPagesStr}).then((res)=>{
                    if(!res?.ok){notify(res?.code==="signin"?"Sign out and sign in again, then try that once more":"Error saving permissions");return}
                    setUsers(prev=>prev.map(x=>x.id===u.id?{...x,pages:newPagesStr}:x));
                    notify(pageLabels[p]+" "+(isOn?"hidden from":"shown to")+" "+u.name);
                  }).catch(()=>{notify("Error saving permissions")});
                }
              }} style={{padding:"5px 10px",borderRadius:6,border:"1px solid "+(isOn?"#2dd4bf30":"#222"),background:isOn?"#2dd4bf08":"transparent",color:isOn?"#2dd4bf":"#525252",fontSize:11,cursor:"pointer",fontFamily:"inherit",transition:"all 0.15s"}}>{pageLabels[p]||p}</button>
            })}
          </div></div>


          {/* Password change for password users */}
          {u.source!=="clerk"&&<div style={{marginTop:12}}><button onClick={()=>setChangingPw(changingPw===u.id?null:u.id)} style={{padding:"4px 10px",borderRadius:6,border:"1px solid #333",background:"transparent",color:"#a3a3a3",fontSize:11,cursor:"pointer",fontFamily:"inherit"}}>Change Password</button>
          {changingPw===u.id&&<div style={{marginTop:8,display:"flex",gap:8,alignItems:"center"}}><input id={"pw-"+u.id} type="password" placeholder="New password" style={{flex:1,padding:"8px 12px",background:"#000",border:"1px solid rgba(255,255,255,0.08)",borderRadius:8,color:"#f0f0f0",fontSize:13,fontFamily:"inherit",outline:"none"}}/><Btn onClick={async()=>{const pw=document.getElementById("pw-"+u.id)?.value;if(!pw||pw.length<8){notify("Password must be at least 8 characters");return}const res=await db.saveUser({...u,password:pw});if(res?.ok){notify("Password updated for "+u.name);setChangingPw(null)}else{notify(res?.code==="signin"?"Sign out and sign in again, then try that once more":"Error updating password")}}}>Save</Btn></div>}</div>}
          {u.source!=="clerk"&&u.id!=="USR-000"&&<ResetPasskey user={u} notify={notify}/>}


          {/* Clerk user info */}
          {u.source==="clerk"&&<div style={{marginTop:12,fontSize:11,color:"#525252"}}>Signed in via Google/Apple. Role and page access managed here.</div>}
        </div>}
      </Card>)}
    </div>}


    <Card style={{marginTop:20,padding:16,border:"1px solid rgba(167,139,250,0.1)"}}>
      <div style={{fontSize:14,fontWeight:700,color:"#a78bfa",marginBottom:8}}>Permission Levels</div>
      <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(250px,1fr))",gap:12}} className="resp-grid-3">
        <div style={{padding:12,background:"#000",borderRadius:10}}><div style={{fontSize:13,fontWeight:600,color:"#2dd4bf",marginBottom:6}}>Admin</div><div style={{fontSize:12,color:"#a3a3a3",lineHeight:1.6}}>Full access to all pages including Command Center, Job Records, Documents, Financials, Commissions, Exit Readiness, Brain, and Users & Permissions.</div></div>
        <div style={{padding:12,background:"#000",borderRadius:10}}><div style={{fontSize:13,fontWeight:600,color:"#a78bfa",marginBottom:6}}>Office Manager</div><div style={{fontSize:12,color:"#a3a3a3",lineHeight:1.6}}>Access to all operational pages: Jobs, Documents, Deliveries, Directory, Tasks, Notes, Sales Portal, Playbook, and Brain. Cannot see Financials, Commissions, or Exit Readiness.</div></div>
        <div style={{padding:12,background:"#000",borderRadius:10}}><div style={{fontSize:13,fontWeight:600,color:"#fbbf24",marginBottom:6}}>Sales Rep</div><div style={{fontSize:12,color:"#a3a3a3",lineHeight:1.6}}>Sees only their own assigned jobs. Access to Dashboard (own data), Job Records, Documents, Deliveries, Tasks, Notes, Brain, and Sales Portal. Cannot see other reps' data.</div></div>
      </div>
    </Card>
  </div>;
}


function DirectoryPage({customSops,addSop,vendors,customers,reps,updateVendor,addVendor,deleteVendor,forceDeleteVendor,forceDeleteCustomer,forceDeleteRep,updateCustomer,addCustomer,deleteCustomer,updateRep,addRep,deleteRep,notify,jobs,allJobs,userRole,jobNum,lineItems,getJobFinancials,getJobItems,setPage,confirm}){
  
  // Custom checkbox component




const [tab,setTab]=useState("vendors");
  const [editId,setEditId]=useState(null);
  const [form,setForm]=useState({});
  const [adding,setAdding]=useState(false);
  const [sort,setSort]=useState("name");
  const [dirSearch,setDirSearch]=useState("");
  const [selected,setSelected]=useState(new Set());
  const [bulkAction,setBulkAction]=useState(null);
  const [custDetail,setCustDetail]=useState(null);
  const [vendorDetail,setVendorDetail]=useState(null);
  const [catUp,setCatUp]=useState(null);


  const startEdit=(item)=>{if(editId===item.id){setEditId(null);setForm({});return}setEditId(item.id);setForm({...item,roles:Array.isArray(item.roles)&&item.roles.length>0?item.roles:getRoles(item)});setAdding(false);setSelected(new Set())};
  const startAdd=()=>{setAdding(true);setEditId(null);setSelected(new Set());
    if(tab==="vendors") setForm({name:"",contact:"",email:"",phone:"",category:"",address:""});
    if(tab==="customers") setForm({name:"",contact:"",email:"",phone:"",type:"K-12 District",address:""});
    if(tab==="reps") setForm({name:"",email:"",territory:"",commissionRate:0.05,tier:"Associate",roles:["Sales"]});
  };
  const save=()=>{
    if(!form.name){notify("Name is required","error");return}
    if(adding){
      if(tab==="vendors") addVendor(form);
      if(tab==="customers") addCustomer(form);
      if(tab==="reps") addRep({...form,commissionRate:parseFloat(form.commissionRate)||0.05});
      notify((tab==="vendors"?"Vendor":tab==="customers"?"Customer":"Team member")+" added");
    } else {
      if(tab==="vendors") updateVendor(editId,form);
      if(tab==="customers") updateCustomer(editId,form);
      if(tab==="reps") updateRep(editId,{...form,commissionRate:parseFloat(form.commissionRate)||0});
      notify("Updated -- changes propagated");
    }
    setEditId(null);setAdding(false);setForm({});
  };
  const del=(id)=>{
    if(tab==="vendors") deleteVendor(id);
    if(tab==="customers") deleteCustomer(id);
    if(tab==="reps") deleteRep(id);
    setEditId(null);notify("Deleted");
  };
  const cancel=()=>{setEditId(null);setAdding(false);setForm({})};
  const field = (k, l, type) => <div key={k}><label style={{fontSize:12,color:"#a3a3a3",display:"block",marginBottom:4}}>{l}</label>{type==="select-tier"?<select value={form[k]||""} onChange={e=>setForm(prev=>({...prev,[k]:e.target.value}))} style={inputStyle}>{["Associate","Mid-Level","Senior"].map(t=><option key={t}>{t}</option>)}</select>:type==="select-ctype"?<select value={form[k]||""} onChange={e=>setForm(prev=>({...prev,[k]:e.target.value}))} style={inputStyle}>{customerTypeOptions(form[k]).map(t=><option key={t}>{t}</option>)}</select>:<input type={type||"text"} value={form[k]==null?"":form[k]} onChange={e=>setForm(prev=>({...prev,[k]:e.target.value}))} style={inputStyle}/>}</div>;


  // Bulk operations
  const toggleSelect=(id)=>{const s=new Set(selected);if(s.has(id))s.delete(id);else s.add(id);setSelected(s)};
  const list=tab==="vendors"?vendors:tab==="customers"?customers:reps;
  const filteredList=tab==="vendors"?[...vendors].filter(v=>{const s=dirSearch.toLowerCase();return !s||v.name.toLowerCase().includes(s)||v.contact.toLowerCase().includes(s)||v.category.toLowerCase().includes(s)||v.email.toLowerCase().includes(s)}).sort((a,b)=>(a[sort]||"").toString().localeCompare((b[sort]||"").toString()))
    :tab==="customers"?[...customers].filter(c=>{const s=dirSearch.toLowerCase();return !s||c.name.toLowerCase().includes(s)||(c.contact||"").toLowerCase().includes(s)||(c.type||"").toLowerCase().includes(s)||(c.email||"").toLowerCase().includes(s)}).sort((a,b)=>(a[sort]||"").toString().localeCompare((b[sort]||"").toString()))
    :[...reps].filter(r=>{const s=dirSearch.toLowerCase();return !s||r.name.toLowerCase().includes(s)||(r.territory||"").toLowerCase().includes(s)||(r.tier||"").toLowerCase().includes(s)||(r.email||"").toLowerCase().includes(s)}).sort((a,b)=>(a[sort]||"").toString().localeCompare((b[sort]||"").toString()));
  const selectAll=()=>{if(selected.size===filteredList.length)setSelected(new Set());else setSelected(new Set(filteredList.map(i=>i.id)))};
  const handleBulkDelete=async()=>{
    if(selected.size===0)return;
    const ok=await confirm("Delete "+selected.size+" "+tab+"? This cannot be undone.");
    if(!ok)return;
    const ids=[...selected];
    if(tab==="vendors") ids.forEach(id=>forceDeleteVendor(id));
    else if(tab==="customers") ids.forEach(id=>forceDeleteCustomer(id));
    else ids.forEach(id=>forceDeleteRep(id));
    setSelected(new Set());
    notify(ids.length+" "+tab+" deleted");
  };
  const handleBulkEdit=(field,value)=>{
    for(const id of selected){
      if(tab==="vendors") updateVendor(id,{[field]:value});
      else if(tab==="customers") updateCustomer(id,{[field]:value});
      else updateRep(id,{[field]:value});
    }
    notify(selected.size+" "+tab+" updated");
    setBulkAction(null);
  };


  // Customer analytics mini-view
  const CustAnalytics=({cust})=>{
    const cJobs=jobs.filter(j=>j.customer===cust.id);
    const totalSpend=cJobs.reduce((s,j)=>s+getJobFinancials(j.id).totalRevenue,0);
    const totalCost=cJobs.reduce((s,j)=>s+getJobFinancials(j.id).totalCost,0);
    const avgMargin=totalSpend>0?(1-totalCost/totalSpend)*100:0;
    const totalItems=cJobs.reduce((s,j)=>s+getJobItems(j.id).length,0);
    const totalOrdered=cJobs.reduce((s,j)=>s+getJobItems(j.id).reduce((a,i)=>a+i.qtyOrdered,0),0);
    const totalReceived=cJobs.reduce((s,j)=>s+getJobItems(j.id).reduce((a,i)=>a+i.qtyReceived,0),0);
    const paidJobs=cJobs.filter(j=>j.paymentStatus==="paid").length;
    const activeJobs=cJobs.filter(j=>j.phase!=="Complete"&&j.phase!=="Quoting").length;
    // Vendor breakdown
    const vSpend={};
    cJobs.forEach(j=>{getJobItems(j.id).forEach(i=>{const v=vendors.find(v=>v.id===i.vendor);if(v)vSpend[v.name]=(vSpend[v.name]||0)+i.unitCost*i.qtyOrdered})});
    const topV=Object.entries(vSpend).sort((a,b)=>b[1]-a[1]).slice(0,4);
    return <Card style={{marginBottom:16,border:"1px solid rgba(45,212,191,0.12)",background:"linear-gradient(180deg,rgba(45,212,191,0.02),transparent)"}}>
      <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:16}}>
        <div><div style={{fontSize:18,fontWeight:800,color:"#f0f0f0"}}>{cust.name}</div><div style={{fontSize:12,color:"#737373"}}>{cust.contact} {cust.email?" | "+cust.email:""} {cust.phone?" | "+cust.phone:""}</div></div>
        <div style={{display:"flex",gap:8}}><Btn v="ghost" style={{fontSize:12}} onClick={()=>{window._viewCustId=cust.id;setPage("customer360")}}>Full Profile</Btn><Btn v="secondary" style={{fontSize:12}} onClick={()=>setCustDetail(null)}>Close</Btn></div>
      </div>
      <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(100px,1fr))",gap:12,marginBottom:16}}>
        <div style={{textAlign:"center",padding:12,background:"#0a0a0a",borderRadius:10}}><div style={{fontSize:20,fontWeight:700,color:"#2dd4bf",fontFamily:"'JetBrains Mono',monospace"}}>{fmt(totalSpend)}</div><div style={{fontSize:10,color:"#737373"}}>Lifetime Spend</div></div>
        <div style={{textAlign:"center",padding:12,background:"#0a0a0a",borderRadius:10}}><div style={{fontSize:20,fontWeight:700,color:"#a78bfa",fontFamily:"'JetBrains Mono',monospace"}}>{cJobs.length}</div><div style={{fontSize:10,color:"#737373"}}>Total Jobs</div></div>
        <div style={{textAlign:"center",padding:12,background:"#0a0a0a",borderRadius:10}}><div style={{fontSize:20,fontWeight:700,color:avgMargin>=30?"#34d399":avgMargin>=20?"#fbbf24":"#f87171",fontFamily:"'JetBrains Mono',monospace"}}>{avgMargin.toFixed(1)}%</div><div style={{fontSize:10,color:"#737373"}}>Avg Margin</div></div>
        <div style={{textAlign:"center",padding:12,background:"#0a0a0a",borderRadius:10}}><div style={{fontSize:20,fontWeight:700,color:"#fbbf24",fontFamily:"'JetBrains Mono',monospace"}}>{activeJobs}</div><div style={{fontSize:10,color:"#737373"}}>Active</div></div>
        <div style={{textAlign:"center",padding:12,background:"#0a0a0a",borderRadius:10}}><div style={{fontSize:20,fontWeight:700,color:"#34d399",fontFamily:"'JetBrains Mono',monospace"}}>{paidJobs}/{cJobs.filter(j=>j.phase!=="Quoting").length||1}</div><div style={{fontSize:10,color:"#737373"}}>Paid</div></div>
        <div style={{textAlign:"center",padding:12,background:"#0a0a0a",borderRadius:10}}><div style={{fontSize:20,fontWeight:700,color:"#e5e5e5",fontFamily:"'JetBrains Mono',monospace"}}>{totalItems}</div><div style={{fontSize:10,color:"#737373"}}>Line Items</div></div>
      </div>
      {cJobs.length>0&&<div style={{marginBottom:12}}><div style={{fontSize:12,fontWeight:600,color:"#a3a3a3",marginBottom:8}}>Jobs</div>{cJobs.sort((a,b)=>new Date(b.createdDate)-new Date(a.createdDate)).map(j=>{const f=getJobFinancials(j.id);return <div key={j.id} onClick={()=>{window._viewCustId=cust.id;setPage("jobs");}} style={{display:"flex",justifyContent:"space-between",alignItems:"center",padding:"8px 10px",background:"#0a0a0a",borderRadius:8,marginBottom:4,cursor:"pointer"}} onMouseEnter={e=>e.currentTarget.style.background="#111"} onMouseLeave={e=>e.currentTarget.style.background="#0a0a0a"}><div><span style={{fontSize:12,fontWeight:600,color:"#e5e5e5"}}>{j.name}</span><span style={{fontSize:11,color:"#525252",marginLeft:8}}>{j.createdDate}</span></div><div style={{display:"flex",gap:8,alignItems:"center"}}><Badge label={j.phase} color={statusColor(j.phase)}/><span style={{fontSize:12,fontWeight:600,color:"#2dd4bf",fontFamily:"'JetBrains Mono',monospace"}}>{fmt(f.totalRevenue)}</span></div></div>})}</div>}
      {topV.length>0&&<div><div style={{fontSize:12,fontWeight:600,color:"#a3a3a3",marginBottom:8}}>Top Vendors</div>{topV.map(([n,s])=><div key={n} style={{display:"flex",justifyContent:"space-between",padding:"4px 0",fontSize:12}}><span style={{color:"#c4c4c4"}}>{n}</span><span style={{color:"#a78bfa",fontFamily:"'JetBrains Mono',monospace",fontWeight:600}}>{fmt(s)}</span></div>)}</div>}
      {totalOrdered>0&&<div style={{marginTop:12}}><div style={{display:"flex",justifyContent:"space-between",fontSize:11,color:"#737373",marginBottom:3}}><span>Delivery Progress</span><span>{totalReceived}/{totalOrdered} units</span></div><div style={{height:6,background:"#111",borderRadius:3,overflow:"hidden"}}><div style={{height:"100%",width:(totalReceived/totalOrdered*100)+"%",background:"linear-gradient(90deg,#2dd4bf,#34d399)",borderRadius:3}}/></div></div>}
    </Card>
  };


  // Inline vendor analytics panel -- mirrors CustAnalytics structure but scoped
  // to line items where i.vendor === vend.id. "Spend" here is OUR cost (unitCost*qtyOrdered).
  const VendorAnalytics=({vend})=>{
    // The company's whole history with this vendor, for every login (Maureen, Nov 23 2026); sales logins see it without dollars.
    const _sales=userRole==="sales";const _cJobs=allJobs||jobs;const _mine=new Set(jobs.map(j=>j.id));
    const vItems=lineItems.filter(i=>i.vendor===vend.id);
    const jobIdSet=new Set(vItems.map(i=>i.jobId));
    const vJobs=_cJobs.filter(j=>jobIdSet.has(j.id));
    const vHist=vendorPurchaseHistory({vendorId:vend.id,jobs:_cJobs,lineItems,customers,jobNum});
    const totalSpend=vItems.reduce((s,i)=>s+(i.unitCost||0)*(i.qtyOrdered||0),0);
    const totalRevenue=vItems.reduce((s,i)=>s+(i.unitPrice||0)*(i.qtyOrdered||0),0);
    const avgMargin=totalRevenue>0?(1-totalSpend/totalRevenue)*100:0;
    const totalItems=vItems.length;
    const totalOrdered=vItems.reduce((s,i)=>s+(i.qtyOrdered||0),0);
    const totalReceived=vItems.reduce((s,i)=>s+(i.qtyReceived||0),0);
    const paidJobs=vJobs.filter(j=>j.paymentStatus==="paid").length;
    const activeJobs=vJobs.filter(j=>j.phase!=="Complete"&&j.phase!=="Quoting").length;
    // Customer breakdown -- top customers by our cost spend on this vendor's items
    const cSpend={};
    vItems.forEach(i=>{const j=_cJobs.find(jj=>jj.id===i.jobId);if(!j)return;const c=customers.find(cc=>cc.id===j.customer);if(c)cSpend[c.name]=(cSpend[c.name]||0)+(_sales?(i.qtyOrdered||0):(i.unitCost||0)*(i.qtyOrdered||0))});
    const topC=Object.entries(cSpend).sort((a,b)=>b[1]-a[1]).slice(0,4);
    return <Card style={{marginBottom:16,border:"1px solid rgba(45,212,191,0.12)",background:"linear-gradient(180deg,rgba(45,212,191,0.02),transparent)"}}>
      <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:16}}>
        <div><div style={{fontSize:18,fontWeight:800,color:"#f0f0f0"}}>{vend.name}</div><div style={{fontSize:12,color:"#737373"}}>{vend.contact} {vend.email?" | "+vend.email:""} {vend.phone?" | "+vend.phone:""}{vend.category?" | "+vend.category:""}</div></div>
        <div style={{display:"flex",gap:8}}>{!_sales&&<Btn v="ghost" style={{fontSize:12}} onClick={()=>{window._viewVendorId=vend.id;setPage("vendor360")}}>Full Profile</Btn>}<Btn v="secondary" style={{fontSize:12}} onClick={()=>setVendorDetail(null)}>Close</Btn></div>
      </div>
      <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(100px,1fr))",gap:12,marginBottom:16}}>
        {!_sales&&<div style={{textAlign:"center",padding:12,background:"#0a0a0a",borderRadius:10}}><div style={{fontSize:20,fontWeight:700,color:"#2dd4bf",fontFamily:"'JetBrains Mono',monospace"}}>{fmt(totalSpend)}</div><div style={{fontSize:10,color:"#737373"}}>Lifetime Spend</div></div>}
        <div style={{textAlign:"center",padding:12,background:"#0a0a0a",borderRadius:10}}><div style={{fontSize:20,fontWeight:700,color:"#a78bfa",fontFamily:"'JetBrains Mono',monospace"}}>{vJobs.length}</div><div style={{fontSize:10,color:"#737373"}}>Total Jobs</div></div>
        {!_sales&&<div style={{textAlign:"center",padding:12,background:"#0a0a0a",borderRadius:10}}><div style={{fontSize:20,fontWeight:700,color:avgMargin>=30?"#34d399":avgMargin>=20?"#fbbf24":"#f87171",fontFamily:"'JetBrains Mono',monospace"}}>{avgMargin.toFixed(1)}%</div><div style={{fontSize:10,color:"#737373"}}>Avg Margin</div></div>}
        <div style={{textAlign:"center",padding:12,background:"#0a0a0a",borderRadius:10}}><div style={{fontSize:20,fontWeight:700,color:"#fbbf24",fontFamily:"'JetBrains Mono',monospace"}}>{activeJobs}</div><div style={{fontSize:10,color:"#737373"}}>Active</div></div>
        {!_sales&&<div style={{textAlign:"center",padding:12,background:"#0a0a0a",borderRadius:10}}><div style={{fontSize:20,fontWeight:700,color:"#34d399",fontFamily:"'JetBrains Mono',monospace"}}>{paidJobs}/{vJobs.filter(j=>j.phase!=="Quoting").length||1}</div><div style={{fontSize:10,color:"#737373"}}>Paid</div></div>}
        <div style={{textAlign:"center",padding:12,background:"#0a0a0a",borderRadius:10}}><div style={{fontSize:20,fontWeight:700,color:"#e5e5e5",fontFamily:"'JetBrains Mono',monospace"}}>{totalItems}</div><div style={{fontSize:10,color:"#737373"}}>Line Items</div></div>
      </div>
      {vHist.products.length>0&&<div style={{marginBottom:12}} data-vendor-products><div style={{fontSize:12,fontWeight:600,color:"#a3a3a3",marginBottom:8}}>Most ordered products</div>{vHist.products.slice(0,8).map(p=><div key={p.label+p.model} style={{display:"flex",justifyContent:"space-between",gap:10,padding:"5px 0",fontSize:12,borderBottom:"1px solid rgba(255,255,255,0.04)"}}><span style={{color:"#c4c4c4",minWidth:0,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{p.label}{p.model?<span style={{color:"#737373",fontFamily:"'JetBrains Mono',monospace",marginLeft:6}}>{p.model}</span>:null}</span><span style={{color:"#9a9a9a",fontFamily:"'JetBrains Mono',monospace",whiteSpace:"nowrap"}}>{p.units.toLocaleString()} units &middot; {p.jobs} job{p.jobs===1?"":"s"}{p.last?" · "+p.last:""}</span></div>)}</div>}
      {vJobs.length>0&&<div style={{marginBottom:12}}><div style={{fontSize:12,fontWeight:600,color:"#a3a3a3",marginBottom:8}}>Jobs (whole company, {vHist.units.toLocaleString()} units{vHist.first?", "+vHist.first+" to "+vHist.last:""})</div>{vJobs.sort((a,b)=>new Date(b.createdDate)-new Date(a.createdDate)).map(j=>{const f=getJobFinancials(j.id);const jSpend=vItems.filter(i=>i.jobId===j.id).reduce((s,i)=>s+(i.unitCost||0)*(i.qtyOrdered||0),0);const jUnits=vItems.filter(i=>i.jobId===j.id).reduce((s,i)=>s+(i.qtyOrdered||0),0);const _open=_mine.has(j.id);return <div key={j.id} onClick={()=>{if(_open)setPage("jobs")}} style={{display:"flex",justifyContent:"space-between",alignItems:"center",padding:"8px 10px",background:"#0a0a0a",borderRadius:8,marginBottom:4,cursor:_open?"pointer":"default"}} onMouseEnter={e=>e.currentTarget.style.background="#111"} onMouseLeave={e=>e.currentTarget.style.background="#0a0a0a"}><div><span style={{fontSize:12,fontWeight:600,color:"#e5e5e5"}}>{j.name}</span><span style={{fontSize:11,color:"#525252",marginLeft:8}}>{j.createdDate}</span></div><div style={{display:"flex",gap:8,alignItems:"center"}}><Badge label={j.phase} color={statusColor(j.phase)}/><span style={{fontSize:12,fontWeight:600,color:"#2dd4bf",fontFamily:"'JetBrains Mono',monospace"}}>{_sales?jUnits.toLocaleString()+" units":fmt(jSpend)}</span></div></div>})}</div>}
      {topC.length>0&&<div><div style={{fontSize:12,fontWeight:600,color:"#a3a3a3",marginBottom:8}}>Top Customers</div>{topC.map(([n,s])=><div key={n} style={{display:"flex",justifyContent:"space-between",padding:"4px 0",fontSize:12}}><span style={{color:"#c4c4c4"}}>{n}</span><span style={{color:"#a78bfa",fontFamily:"'JetBrains Mono',monospace",fontWeight:600}}>{_sales?s.toLocaleString()+" units":fmt(s)}</span></div>)}</div>}
      {totalOrdered>0&&<div style={{marginTop:12}}><div style={{display:"flex",justifyContent:"space-between",fontSize:11,color:"#737373",marginBottom:3}}><span>Delivery Progress</span><span>{totalReceived}/{totalOrdered} units</span></div><div style={{height:6,background:"#111",borderRadius:3,overflow:"hidden"}}><div style={{height:"100%",width:(totalReceived/totalOrdered*100)+"%",background:"linear-gradient(90deg,#2dd4bf,#34d399)",borderRadius:3}}/></div></div>}
    </Card>
  };


  // CSV Upload for vendors/customers/reps
  const csvUploadRef=React.useRef(null);
  const enrichUploadRef=React.useRef(null);
  const [csvPreview,setCsvPreview]=useState(null); // {rows:[{...,_action,_existingId,_changes}], tab, dupeCount, newCount, enrichCount}
  const [enrichLoading,setEnrichLoading]=useState(false);


  // Heuristic field validator -- detects when CSV columns hold the wrong kind of
  // data (e.g. an email in the phone column, an address in the name column) and
  // moves the value to the right field. Run on every parsed row before dedupe.
  const looksLikeEmail=(v)=>typeof v==='string'&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim());
  const looksLikePhone=(v)=>{if(typeof v!=='string')return false;const digits=v.replace(/\D/g,'');return digits.length>=7&&digits.length<=15&&!looksLikeEmail(v)};
  const looksLikeAddress=(v)=>typeof v==='string'&&v.length>5&&(/\d+\s+\S+\s+(st|street|ave|avenue|rd|road|blvd|boulevard|dr|drive|ln|lane|way|ct|court|pkwy|parkway|pl|place|hwy|highway|cir|terrace|ter)/i.test(v)||/,\s*[A-Z]{2}\s*\d{5}/.test(v));
  const looksLikePersonName=(v)=>typeof v==='string'&&!looksLikeEmail(v)&&!looksLikePhone(v)&&!looksLikeAddress(v)&&v.trim().split(/\s+/).length>=1&&v.length<60;
  const validateAndFixRow=(row)=>{
    // Build a working copy and normalize string-y values
    const r={...row};
    Object.keys(r).forEach(k=>{if(typeof r[k]==='string')r[k]=r[k].trim()});
    // Pool of all string values for cross-field rescue
    const all=Object.entries(r).filter(([,v])=>typeof v==='string'&&v.length>0);
    // Email field correction
    if(r.email&&!looksLikeEmail(r.email)){
      // Look for an email anywhere else and swap
      const found=all.find(([k,v])=>k!=='email'&&looksLikeEmail(v));
      if(found){const [k,v]=found;const old=r.email;r.email=v;r[k]=old}else{r.email=''}
    }
    // If email blank, look for one in any unstructured field
    if(!r.email){
      const found=all.find(([k,v])=>looksLikeEmail(v)&&k!=='name');
      if(found){r.email=found[1];r[found[0]]=''}
    }
    // Phone field correction
    if(r.phone&&!looksLikePhone(r.phone)){
      const found=all.find(([k,v])=>k!=='phone'&&looksLikePhone(v)&&!looksLikeEmail(v));
      if(found){const [k,v]=found;const old=r.phone;r.phone=v;r[k]=old}else{r.phone=''}
    }
    if(!r.phone){
      const found=all.find(([k,v])=>looksLikePhone(v)&&!looksLikeEmail(v)&&k!=='name'&&k!=='address');
      if(found){r.phone=found[1];r[found[0]]=''}
    }
    // Address field correction -- be conservative, only swap if address slot looks
    // wrong AND another field clearly contains an address
    if(r.address&&!looksLikeAddress(r.address)&&r.address.length<10){
      const found=all.find(([k,v])=>k!=='address'&&looksLikeAddress(v));
      if(found){const [k,v]=found;const old=r.address;r.address=v;r[k]=old}
    }
    // Name field -- if it looks like an email or address, try to find a real name
    if(r.name&&(looksLikeEmail(r.name)||looksLikeAddress(r.name)||looksLikePhone(r.name))){
      const found=all.find(([k,v])=>k!=='name'&&looksLikePersonName(v)&&v!==r.contact);
      if(found){const [k,v]=found;const old=r.name;r.name=v;r[k]=old}
    }
    return r;
  };


  const handleCsvUpload=async(file)=>{
    if(!file)return;
    try{
      const text=await file.text();
      const sep=text.indexOf('\t')!==-1&&text.split('\t').length>text.split(',').length?'\t':',';
      const lines=text.split('\n').map(l=>l.trim()).filter(Boolean);
      if(lines.length<2){notify('CSV must have a header row and at least one data row','error');return}
      const splitRow=(line)=>{if(sep==='\t')return line.split('\t').map(v=>v.trim().replace(/^"|"$/g,''));const vals=[];let cur='';let inQ=false;for(let i=0;i<line.length;i++){const c=line[i];if(c==='"')inQ=!inQ;else if(c===sep&&!inQ){vals.push(cur.trim().replace(/^"|"$/g,''));cur=''}else cur+=c}vals.push(cur.trim().replace(/^"|"$/g,''));return vals};
      const headers=splitRow(lines[0]).map(h=>h.toLowerCase().replace(/['"]/g,''));
      const rows=lines.slice(1).map(line=>{const vals=splitRow(line);const obj={};headers.forEach((h,i)=>{obj[h]=vals[i]||''});return obj});
      ingestParsedRows(rows);
    }catch(e){notify('Error reading CSV: '+e.message,'error')}
    if(csvUploadRef.current)csvUploadRef.current.value='';
    if(enrichUploadRef.current)enrichUploadRef.current.value='';
  };


  // PDF / image directory ingestion via Claude Vision (/api/ai-scan).
  // Sends the file as base64 and asks Claude to extract a JSON array of vendor
  // or customer records with the field categorization we need.
  const handlePdfUpload=async(file)=>{
    if(!file)return;
    setEnrichLoading(true);
    try{
      const b64=await new Promise((res,rej)=>{const fr=new FileReader();fr.onload=()=>{const result=fr.result;const comma=result.indexOf(',');res(comma>=0?result.slice(comma+1):result)};fr.onerror=()=>rej(new Error('Failed to read file'));fr.readAsDataURL(file)});
      const mediaType=file.type||(file.name.toLowerCase().endsWith('.pdf')?'application/pdf':'image/jpeg');
      const tabLabel=tab==='vendors'?'vendors (suppliers, manufacturers, contractors)':tab==='customers'?'customers (schools, districts, organizations)':'sales reps (team members)';
      const fieldList=tab==='vendors'?'name (company), contact (person), email, phone, category (e.g. Furniture, Seating, AV), address':tab==='customers'?'name (organization), contact (person), email, phone, type (one of: '+CUSTOMER_TYPES.join(', ')+'), address':'name, email, territory, tier (Associate, Mid-Level, Senior), commissionRate (decimal, e.g. 0.05 for 5%)';
      const extra='You are extracting '+tabLabel+' records from this document for a furniture dealer business directory. Read carefully and return a JSON object with one key "records" containing an array. Each record must have these fields: '+fieldList+'. Be very strict about field categorization: emails contain @, phones are digit sequences, addresses contain a street number plus street type, names are organization or person names. Never put an email in the phone field, never put a phone in the address field, never put an address in the name field. If a field is not present, return an empty string for it. Skip rows that are headers, totals, or non-record rows. Return ONLY the JSON object, no markdown, no commentary.';
      const r=await authFetch('/api/ai-scan',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({image_data:b64,media_type:mediaType,scan_type:'directory_extract',extra_context:extra})});
      const resp=await r.json();
      if(!r.ok||resp.error){notify('AI extraction failed: '+(resp.error||'unknown error'),'error');setEnrichLoading(false);if(enrichUploadRef.current)enrichUploadRef.current.value='';return}
      const text=(resp.content||[])[0]?.text||'';
      const clean=text.replace(/```json\s*/g,'').replace(/```\s*/g,'').trim();
      let aiData;try{aiData=JSON.parse(clean)}catch{notify('AI returned unparseable response','error');setEnrichLoading(false);if(enrichUploadRef.current)enrichUploadRef.current.value='';return}
      const rec=aiData.records||aiData.rows||aiData.items||[];
      if(!Array.isArray(rec)||rec.length===0){notify('No records found in document','error');setEnrichLoading(false);if(enrichUploadRef.current)enrichUploadRef.current.value='';return}
      ingestParsedRows(rec);
    }catch(e){notify('Error processing file: '+e.message,'error')}
    setEnrichLoading(false);
    if(enrichUploadRef.current)enrichUploadRef.current.value='';
  };


  // Common ingestion path -- runs validation, dedupe, and enrichment-vs-new
  // classification on a parsed array of rows from either CSV or PDF.
  const ingestParsedRows=(rows)=>{
    let previewRows=[];let newCount=0;let enrichCount=0;
    if(tab==='vendors'){
      rows.forEach(r=>{
        const fixed=validateAndFixRow({name:r.name||r.company||r.vendor||r['company name']||r['vendor name']||'',contact:r.contact||r['contact person']||r['contact name']||'',email:r.email||'',phone:r.phone||r.telephone||'',category:r.category||r.type||'',address:r.address||[r.street,r.city,r.state,r.zip].filter(Boolean).join(', ')||'',discountRate:parseFloat(r['discount rate']||r.discount||'0')/100||0});
        if(!fixed.name)return;
        const existing=vendors.find(v=>v.name.toLowerCase()===fixed.name.toLowerCase());
        if(existing){
          // Compute which fields would be enriched (only fill in empty existing ones)
          const changes={};
          ['contact','email','phone','category','address'].forEach(f=>{if(!existing[f]&&fixed[f])changes[f]=fixed[f]});
          if(fixed.discountRate&&!existing.discountRate)changes.discountRate=fixed.discountRate;
          if(Object.keys(changes).length===0)return; // nothing to add
          previewRows.push({_include:true,_action:'enrich',_existingId:existing.id,_changes:changes,...fixed});
          enrichCount++;
        }else{
          previewRows.push({_include:true,_action:'new',...fixed});
          newCount++;
        }
      });
    }else if(tab==='customers'){
      rows.forEach(r=>{
        const fixed=validateAndFixRow({name:r.name||r.company||r.customer||r['organization']||r['company name']||r['customer name']||r['school']||r['school name']||r['district']||'',contact:r.contact||r['contact person']||r['contact name']||'',email:r.email||'',phone:r.phone||r.telephone||'',type:r.type||r.category||'K-12 District',address:r.address||[r.street,r.city,r.state,r.zip].filter(Boolean).join(', ')||''});
        if(!fixed.name)return;
        const existing=customers.find(c=>c.name.toLowerCase()===fixed.name.toLowerCase());
        if(existing){
          const changes={};
          ['contact','email','phone','type','address'].forEach(f=>{if(!existing[f]&&fixed[f])changes[f]=fixed[f]});
          if(Object.keys(changes).length===0)return;
          previewRows.push({_include:true,_action:'enrich',_existingId:existing.id,_changes:changes,...fixed});
          enrichCount++;
        }else{
          previewRows.push({_include:true,_action:'new',...fixed});
          newCount++;
        }
      });
    }else if(tab==='reps'){
      rows.forEach(r=>{
        const fixed=validateAndFixRow({name:r.name||r['rep name']||r['sales rep']||r['full name']||'',email:r.email||'',territory:r.territory||r.region||r.area||'',commissionRate:parseFloat(r['commission rate']||r.commission||r.rate||'5')/100||0.05,tier:r.tier||r.level||'Associate'});
        if(!fixed.name)return;
        const existing=reps.find(rep=>rep.name.toLowerCase()===fixed.name.toLowerCase());
        if(existing){
          const changes={};
          ['email','territory','tier'].forEach(f=>{if(!existing[f]&&fixed[f])changes[f]=fixed[f]});
          if(fixed.commissionRate&&!existing.commissionRate)changes.commissionRate=fixed.commissionRate;
          if(Object.keys(changes).length===0)return;
          previewRows.push({_include:true,_action:'enrich',_existingId:existing.id,_changes:changes,...fixed});
          enrichCount++;
        }else{
          previewRows.push({_include:true,_action:'new',...fixed});
          newCount++;
        }
      });
    }
    if(previewRows.length===0){notify('No new or enrichable records found','error');return}
    setCsvPreview({rows:previewRows,tab,newCount,enrichCount,dupeCount:0});
    notify(previewRows.length+' records ready: '+newCount+' new, '+enrichCount+' enrichments');
  };


  const csvPreviewUpdate=(idx,field,value)=>{setCsvPreview(prev=>{if(!prev)return prev;const rows=[...prev.rows];rows[idx]={...rows[idx],[field]:value};return{...prev,rows}})};
  const csvPreviewToggle=(idx)=>{setCsvPreview(prev=>{if(!prev)return prev;const rows=[...prev.rows];rows[idx]={...rows[idx],_include:!rows[idx]._include};return{...prev,rows}})};
  const csvPreviewConfirm=()=>{
    if(!csvPreview)return;
    const selected=csvPreview.rows.filter(r=>r._include);
    let newCount=0;let enrichCount=0;
    if(csvPreview.tab==='vendors'){selected.forEach(r=>{const {_include,_action,_existingId,_changes,...data}=r;if(_action==='enrich'&&_existingId){updateVendor(_existingId,_changes||{});enrichCount++}else{addVendor(data);newCount++}})}
    else if(csvPreview.tab==='customers'){selected.forEach(r=>{const {_include,_action,_existingId,_changes,...data}=r;if(_action==='enrich'&&_existingId){updateCustomer(_existingId,_changes||{});enrichCount++}else{addCustomer(data);newCount++}})}
    else if(csvPreview.tab==='reps'){selected.forEach(r=>{const {_include,_action,_existingId,_changes,...data}=r;if(_action==='enrich'&&_existingId){updateRep(_existingId,_changes||{});enrichCount++}else{addRep({...data,commissionRate:parseFloat(data.commissionRate)||0.05});newCount++}})}
    const label=csvPreview.tab==='vendors'?'vendors':csvPreview.tab==='customers'?'customers':'sales reps';
    const parts=[];if(newCount>0)parts.push(newCount+' new');if(enrichCount>0)parts.push(enrichCount+' enriched');
    notify(parts.join(', ')+' '+label+' saved');
    setCsvPreview(null);
  };


  // CSV Export -- download the current tab's list as a .csv file
  const exportCsv=()=>{
    const data=tab==='vendors'?vendors:tab==='customers'?customers:reps;
    if(!data||data.length===0){notify('Nothing to export','error');return}
    const cols=tab==='vendors'?['name','contact','email','phone','category','address','discountRate']:tab==='customers'?['name','contact','email','phone','type','address']:['name','email','territory','tier','commissionRate'];
    const escape=(v)=>{if(v===undefined||v===null)return '';const s=String(v);if(s.includes(',')||s.includes('"')||s.includes('\n'))return '"'+s.replace(/"/g,'""')+'"';return s};
    const lines=[cols.join(',')];
    data.forEach(r=>{lines.push(cols.map(c=>escape(r[c])).join(','))});
    const csv=lines.join('\n');
    const blob=new Blob([csv],{type:'text/csv;charset=utf-8'});
    const url=URL.createObjectURL(blob);
    const a=document.createElement('a');
    const stamp=new Date().toISOString().slice(0,10);
    a.href=url;a.download='midwest-'+tab+'-'+stamp+'.csv';
    document.body.appendChild(a);a.click();document.body.removeChild(a);
    URL.revokeObjectURL(url);
    notify('Exported '+data.length+' '+tab+' to CSV');
  };


  return <div style={{animation:"fadeUp 0.4s"}}><Header title="Directory" sub="Manage all vendors, customers, and team members -- edit, add, sort" action={<div style={{display:"flex",gap:8,flexWrap:"wrap"}}>
      <input ref={csvUploadRef} type="file" accept=".csv,.tsv" onChange={e=>{if(e.target.files[0])handleCsvUpload(e.target.files[0])}} style={{display:"none"}}/>
      <input ref={enrichUploadRef} type="file" accept=".csv,.tsv,.pdf,image/*" onChange={e=>{const f=e.target.files[0];if(!f)return;const ext=f.name.toLowerCase().split('.').pop();if(ext==='csv'||ext==='tsv')handleCsvUpload(f);else handlePdfUpload(f)}} style={{display:"none"}}/>
      <Btn v="secondary" onClick={()=>csvUploadRef.current?.click()}><I n="upload" s={14}/> Upload CSV</Btn>
      <Btn v="secondary" onClick={()=>enrichUploadRef.current?.click()} disabled={enrichLoading}><I n="brain" s={14}/> {enrichLoading?'Reading...':'Enrich (CSV/PDF)'}</Btn>
      <Btn v="secondary" onClick={exportCsv}><I n="download" s={14}/> Export CSV</Btn>
      <Btn onClick={startAdd}><I n="plus" s={14}/> Add {tab==="vendors"?"Vendor":tab==="customers"?"Customer":"Team Member"}</Btn>
    </div>}/>
    <div style={{display:"flex",gap:12,marginBottom:20,alignItems:"center",flexWrap:"wrap"}}>
      <div style={{display:"flex",gap:4,background:"#111111",padding:4,borderRadius:10}}>{[["vendors","Vendors ("+vendors.length+")"],["customers","Customers ("+customers.length+")"],["reps","Team ("+reps.length+")"]].map(([id,label])=><button key={id} onClick={()=>{setTab(id);setEditId(null);setAdding(false);setSort("name");setDirSearch("");setSelected(new Set());setCustDetail(null);setVendorDetail(null)}} style={{padding:"8px 16px",borderRadius:8,border:"none",cursor:"pointer",background:tab===id?"#2dd4bf":"transparent",color:tab===id?"#000000":"#525252",fontSize:13,fontWeight:tab===id?600:400,fontFamily:"inherit"}}>{label}</button>)}</div>
      <input value={dirSearch} onChange={e=>setDirSearch(e.target.value)} placeholder={"Search "+tab+"..."} style={{...inputStyle,maxWidth:260,background:"#111111",border:"1px solid #222222",padding:"8px 14px"}}/>
    </div>


    {/* Bulk action bar */}
    {selected.size>0&&<div style={{display:"flex",alignItems:"center",gap:12,padding:"10px 16px",background:"rgba(45,212,191,0.06)",border:"1px solid rgba(45,212,191,0.15)",borderRadius:10,marginBottom:16,flexWrap:"wrap"}}>
      <span style={{fontSize:13,fontWeight:600,color:"#2dd4bf"}}>{selected.size} selected</span>
      <Btn v="danger" style={{fontSize:12,padding:"5px 12px"}} onClick={handleBulkDelete}><I n="close" s={12}/> Delete Selected</Btn>
      {tab==="customers"&&<Btn v="ghost" style={{fontSize:12,padding:"5px 12px"}} onClick={()=>setBulkAction(bulkAction?"":("type"))}>Set Type</Btn>}
      {tab==="vendors"&&<Btn v="ghost" style={{fontSize:12,padding:"5px 12px"}} onClick={()=>setBulkAction(bulkAction?"":"category")}>Set Category</Btn>}
      <Btn v="secondary" style={{fontSize:12,padding:"5px 12px"}} onClick={()=>setSelected(new Set())}>Clear Selection</Btn>
      {bulkAction==="type"&&<div style={{display:"flex",gap:8,alignItems:"center"}}><select onChange={e=>{if(e.target.value)handleBulkEdit("type",e.target.value)}} style={{...inputStyle,width:160,padding:"5px 10px"}}><option value="">Choose type...</option>{CUSTOMER_TYPES.map(t=><option key={t}>{t}</option>)}</select></div>}
      {bulkAction==="category"&&<div style={{display:"flex",gap:8,alignItems:"center"}}><select onChange={e=>{if(e.target.value)handleBulkEdit("category",e.target.value)}} style={{...inputStyle,width:180,padding:"5px 10px"}}><option value="">Choose category...</option><option>Classroom Furniture</option><option>Collaborative Tables</option><option>Seating</option><option>Science Lab</option><option>Early Childhood</option><option>AV Equipment</option><option>Storage</option><option>Library</option><option>Cafeteria</option><option>Office</option></select></div>}
    </div>}


    {adding&&<Card style={{marginBottom:16,border:"1px solid #2dd4bf30"}}><div style={{fontSize:14,fontWeight:700,marginBottom:12,color:"#2dd4bf"}}>Add New {tab==="vendors"?"Vendor":tab==="customers"?"Customer":"Team Member"}</div>
      {tab==="vendors"&&<div style={{display:"grid",gridTemplateColumns:"2fr 1.5fr 2fr 1fr 1fr",gap:12,marginBottom:12}}>{field("name","Company Name")}{field("contact","Contact Person")}{field("email","Email")}{field("phone","Phone")}{field("category","Category")}</div>}{tab==="vendors"&&<div style={{display:"grid",gridTemplateColumns:"3fr 1fr 1fr",gap:12,marginBottom:12}}><div><label style={{fontSize:12,color:"#a3a3a3",display:"block",marginBottom:4}}>Address</label><input value={form.address||""} onChange={e=>setForm(prev=>({...prev,address:e.target.value}))} placeholder="Full address..." style={{...inputStyle,width:"100%"}}/></div><div><label style={{fontSize:12,color:"#a3a3a3",display:"block",marginBottom:4}}>Discount Rate (%)</label><input type="number" step="1" value={((form.discountRate||0)*100).toFixed(0)} onChange={e=>setForm(prev=>({...prev,discountRate:parseFloat(e.target.value)/100||0}))} style={inputStyle}/></div><div><label style={{fontSize:12,color:"#a3a3a3",display:"block",marginBottom:4}}>Discount Method</label><select value={form.discountType||"percentage"} onChange={e=>setForm(prev=>({...prev,discountType:e.target.value}))} style={inputStyle}><option value="percentage">Straight %</option><option value="reciprocal">Reciprocal (e.g. 50/10/5)</option></select></div></div>}{tab==="vendors"&&form.discountType==="reciprocal"&&<div style={{display:"grid",gridTemplateColumns:"2fr 1fr",gap:12,marginBottom:12}}><div><label style={{fontSize:12,color:"#a3a3a3",display:"block",marginBottom:4}}>Reciprocal Tiers (e.g. 50/10/5)</label><input value={form.reciprocalTiers||""} onChange={e=>{const tiers=e.target.value;const parts=tiers.split("/").map(s=>parseFloat(s.trim())/100).filter(n=>!isNaN(n)&&n>0);const compound=parts.length>0?1-parts.reduce((acc,p)=>acc*(1-p),1):0;setForm(prev=>({...prev,reciprocalTiers:tiers,discountRate:compound}))}} placeholder="50/10/5" style={inputStyle}/></div><div><label style={{fontSize:12,color:"#a3a3a3",display:"block",marginBottom:4}}>Effective Rate</label><div style={{padding:"8px 12px",background:"#0a0a0a",borderRadius:6,border:"1px solid #222",fontSize:14,fontWeight:700,color:"#2dd4bf",fontFamily:"'JetBrains Mono',monospace"}}>{((form.discountRate||0)*100).toFixed(2)}%</div></div></div>}{tab==="vendors"&&<div style={{marginBottom:12}}><label style={{fontSize:12,color:"#a3a3a3",display:"block",marginBottom:4}}>Discount Notes</label><textarea value={form.discountNotes||""} onChange={e=>setForm(prev=>({...prev,discountNotes:e.target.value}))} placeholder="Volume thresholds, freight terms..." rows={3} style={{...inputStyle,resize:"vertical",minHeight:60,width:"100%"}}/></div>}
      {tab==="customers"&&<div style={{display:"grid",gridTemplateColumns:"2fr 1.5fr 2fr 1fr 1fr",gap:12,marginBottom:12}}>{field("name","Organization Name")}{field("contact","Contact Person")}{field("email","Email")}{field("phone","Phone")}{field("type","Type","select-ctype")}</div>}{tab==="customers"&&<div style={{marginBottom:12}}><label style={{fontSize:12,color:"#a3a3a3",display:"block",marginBottom:4}}>Address</label><input value={form.address||""} onChange={e=>setForm(prev=>({...prev,address:e.target.value}))} placeholder="Full address..." style={{...inputStyle,width:"100%"}}/></div>}
      {tab==="reps"&&<div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(160px,1fr))",gap:12,marginBottom:12}}>{field("name","Name")}{field("email","Email")}{field("territory","Territory")}<div style={{gridColumn:"span 2"}}><label style={{fontSize:12,color:"#a3a3a3",display:"block",marginBottom:4}}>Role (select one or more)</label><div style={{display:"flex",gap:6,flexWrap:"wrap"}}>{["Owner","Sales","Office"].map(role=>{const on=Array.isArray(form.roles)&&form.roles.includes(role);return <button type="button" key={role} onClick={()=>{const current=Array.isArray(form.roles)?form.roles:[];const next=on?current.filter(r=>r!==role):[...current,role];setForm(prev=>({...prev,roles:next}))}} style={{padding:"6px 14px",borderRadius:8,border:"1px solid "+(on?"#2dd4bf":"rgba(255,255,255,0.08)"),background:on?"rgba(45,212,191,0.1)":"transparent",color:on?"#2dd4bf":"#737373",fontSize:12,fontWeight:on?600:400,cursor:"pointer",fontFamily:"inherit"}}>{role}</button>})}</div></div><div><label style={{fontSize:12,color:"#a3a3a3",display:"block",marginBottom:4}}>Commission Rate (%)</label><input type="number" step="0.5" value={((form.commissionRate||0)*100).toFixed(1)} onChange={e=>setForm(prev=>({...prev,commissionRate:parseFloat(e.target.value)/100||0}))} style={inputStyle}/></div></div>}
      <div style={{display:"flex",gap:8}}><Btn onClick={save}>Add</Btn><Btn v="secondary" onClick={cancel}>Cancel</Btn></div>
    </Card>}


    {/* Import & Enrichment Preview */}
    {csvPreview&&<Card style={{marginBottom:20,border:"1px solid rgba(45,212,191,0.2)"}}>
      <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:16}}>
        <div style={{fontSize:16,fontWeight:800,color:"#2dd4bf"}}>Import & Enrichment Preview</div>
        <div style={{display:"flex",gap:8,alignItems:"center"}}>
          <Btn v="secondary" style={{fontSize:12,padding:"4px 10px"}} onClick={()=>setCsvPreview(null)}>Cancel</Btn>
        </div>
      </div>
      <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(120px,1fr))",gap:12,marginBottom:16}}>
        <div style={{padding:12,background:"#0a0a0a",borderRadius:10,textAlign:"center"}}><div style={{fontSize:10,color:"#737373",textTransform:"uppercase",letterSpacing:1,marginBottom:4}}>New Records</div><div style={{fontSize:22,fontWeight:700,color:"#2dd4bf",fontFamily:"'JetBrains Mono',monospace"}}>{csvPreview.rows.filter(r=>r._include&&r._action!=='enrich').length}</div></div>
        <div style={{padding:12,background:"#0a0a0a",borderRadius:10,textAlign:"center"}}><div style={{fontSize:10,color:"#737373",textTransform:"uppercase",letterSpacing:1,marginBottom:4}}>Enrichments</div><div style={{fontSize:22,fontWeight:700,color:"#fbbf24",fontFamily:"'JetBrains Mono',monospace"}}>{csvPreview.rows.filter(r=>r._include&&r._action==='enrich').length}</div></div>
        <div style={{padding:12,background:"#0a0a0a",borderRadius:10,textAlign:"center"}}><div style={{fontSize:10,color:"#737373",textTransform:"uppercase",letterSpacing:1,marginBottom:4}}>Total Parsed</div><div style={{fontSize:22,fontWeight:700,color:"#a78bfa",fontFamily:"'JetBrains Mono',monospace"}}>{csvPreview.rows.length}</div></div>
        <div style={{padding:12,background:"#0a0a0a",borderRadius:10,textAlign:"center"}}><div style={{fontSize:10,color:"#737373",textTransform:"uppercase",letterSpacing:1,marginBottom:4}}>Type</div><div style={{fontSize:16,fontWeight:700,color:"#e5e5e5"}}>{csvPreview.tab==='vendors'?'Vendors':csvPreview.tab==='customers'?'Customers':'Sales Reps'}</div></div>
      </div>
      <div style={{overflowX:"auto",maxHeight:360,borderRadius:8,border:"1px solid rgba(255,255,255,0.04)",marginBottom:16}}>
        <table style={{width:"100%",borderCollapse:"collapse",fontSize:11,minWidth:csvPreview.tab==='reps'?500:700}}>
          <thead><tr style={{background:"#0a0a0a",position:"sticky",top:0}}>
            <th style={{padding:"5px 6px",width:32}}/>
            <th style={{padding:"5px 6px",width:80,textAlign:"left",fontWeight:600,color:"#525252",fontSize:10,textTransform:"uppercase",letterSpacing:0.5}}>Action</th>
            {csvPreview.tab==='vendors'&&["Name","Contact","Email","Phone","Category","Address","Discount %"].map(h=><th key={h} style={{padding:"5px 6px",textAlign:"left",fontWeight:600,color:"#525252",fontSize:10,textTransform:"uppercase",letterSpacing:0.5}}>{h}</th>)}
            {csvPreview.tab==='customers'&&["Name","Contact","Email","Phone","Type","Address"].map(h=><th key={h} style={{padding:"5px 6px",textAlign:"left",fontWeight:600,color:"#525252",fontSize:10,textTransform:"uppercase",letterSpacing:0.5}}>{h}</th>)}
            {csvPreview.tab==='reps'&&["Name","Email","Territory","Tier","Rate %"].map(h=><th key={h} style={{padding:"5px 6px",textAlign:"left",fontWeight:600,color:"#525252",fontSize:10,textTransform:"uppercase",letterSpacing:0.5}}>{h}</th>)}
          </tr></thead>
          <tbody>{csvPreview.rows.map((r,idx)=><tr key={idx} style={{borderBottom:"1px solid rgba(255,255,255,0.02)",opacity:r._include?1:0.35,transition:"opacity 0.15s",background:r._action==='enrich'?"rgba(251,191,36,0.04)":"transparent"}}>
            <td style={{padding:"4px 6px",textAlign:"center"}}><input type="checkbox" checked={r._include} onChange={()=>csvPreviewToggle(idx)} style={{accentColor:"#2dd4bf",cursor:"pointer"}}/></td>
            <td style={{padding:"4px 6px"}}><span style={{fontSize:10,fontWeight:700,padding:"2px 6px",borderRadius:4,background:r._action==='enrich'?"rgba(251,191,36,0.15)":"rgba(45,212,191,0.15)",color:r._action==='enrich'?"#fbbf24":"#2dd4bf",textTransform:"uppercase",letterSpacing:0.5,whiteSpace:"nowrap"}} title={r._action==='enrich'&&r._changes?'Will fill empty fields: '+Object.keys(r._changes).join(', '):'New record'}>{r._action==='enrich'?'enrich':'new'}</span></td>
            {csvPreview.tab==='vendors'&&<>
              <td style={{padding:"4px 6px"}}><input value={r.name} onChange={e=>csvPreviewUpdate(idx,'name',e.target.value)} style={{background:"transparent",border:"1px solid transparent",borderRadius:4,padding:"2px 4px",color:"#e5e5e5",fontSize:11,width:"100%",fontFamily:"inherit",outline:"none"}} onFocus={e=>e.target.style.borderColor='rgba(45,212,191,0.3)'} onBlur={e=>e.target.style.borderColor='transparent'}/></td>
              <td style={{padding:"4px 6px"}}><input value={r.contact} onChange={e=>csvPreviewUpdate(idx,'contact',e.target.value)} style={{background:"transparent",border:"1px solid transparent",borderRadius:4,padding:"2px 4px",color:"#9a9a9a",fontSize:11,width:"100%",fontFamily:"inherit",outline:"none"}} onFocus={e=>e.target.style.borderColor='rgba(45,212,191,0.3)'} onBlur={e=>e.target.style.borderColor='transparent'}/></td>
              <td style={{padding:"4px 6px"}}><input value={r.email} onChange={e=>csvPreviewUpdate(idx,'email',e.target.value)} style={{background:"transparent",border:"1px solid transparent",borderRadius:4,padding:"2px 4px",color:"#2dd4bf",fontSize:11,width:"100%",fontFamily:"inherit",outline:"none"}} onFocus={e=>e.target.style.borderColor='rgba(45,212,191,0.3)'} onBlur={e=>e.target.style.borderColor='transparent'}/></td>
              <td style={{padding:"4px 6px"}}><input value={r.phone} onChange={e=>csvPreviewUpdate(idx,'phone',e.target.value)} style={{background:"transparent",border:"1px solid transparent",borderRadius:4,padding:"2px 4px",color:"#9a9a9a",fontSize:11,width:"100%",fontFamily:"inherit",outline:"none"}} onFocus={e=>e.target.style.borderColor='rgba(45,212,191,0.3)'} onBlur={e=>e.target.style.borderColor='transparent'}/></td>
              <td style={{padding:"4px 6px"}}><input value={r.category} onChange={e=>csvPreviewUpdate(idx,'category',e.target.value)} style={{background:"transparent",border:"1px solid transparent",borderRadius:4,padding:"2px 4px",color:"#a78bfa",fontSize:11,width:"100%",fontFamily:"inherit",outline:"none"}} onFocus={e=>e.target.style.borderColor='rgba(45,212,191,0.3)'} onBlur={e=>e.target.style.borderColor='transparent'}/></td>
              <td style={{padding:"4px 6px"}}><input value={r.address} onChange={e=>csvPreviewUpdate(idx,'address',e.target.value)} style={{background:"transparent",border:"1px solid transparent",borderRadius:4,padding:"2px 4px",color:"#737373",fontSize:11,width:"100%",fontFamily:"inherit",outline:"none"}} onFocus={e=>e.target.style.borderColor='rgba(45,212,191,0.3)'} onBlur={e=>e.target.style.borderColor='transparent'}/></td>
              <td style={{padding:"4px 6px",fontFamily:"'JetBrains Mono',monospace"}}><input value={((r.discountRate||0)*100).toFixed(0)} onChange={e=>csvPreviewUpdate(idx,'discountRate',parseFloat(e.target.value)/100||0)} style={{background:"transparent",border:"1px solid transparent",borderRadius:4,padding:"2px 4px",color:"#34d399",fontSize:11,width:50,fontFamily:"'JetBrains Mono',monospace",textAlign:"right",outline:"none"}} onFocus={e=>e.target.style.borderColor='rgba(45,212,191,0.3)'} onBlur={e=>e.target.style.borderColor='transparent'}/></td>
            </>}
            {csvPreview.tab==='customers'&&<>
              <td style={{padding:"4px 6px"}}><input value={r.name} onChange={e=>csvPreviewUpdate(idx,'name',e.target.value)} style={{background:"transparent",border:"1px solid transparent",borderRadius:4,padding:"2px 4px",color:"#e5e5e5",fontSize:11,width:"100%",fontFamily:"inherit",outline:"none"}} onFocus={e=>e.target.style.borderColor='rgba(45,212,191,0.3)'} onBlur={e=>e.target.style.borderColor='transparent'}/></td>
              <td style={{padding:"4px 6px"}}><input value={r.contact} onChange={e=>csvPreviewUpdate(idx,'contact',e.target.value)} style={{background:"transparent",border:"1px solid transparent",borderRadius:4,padding:"2px 4px",color:"#9a9a9a",fontSize:11,width:"100%",fontFamily:"inherit",outline:"none"}} onFocus={e=>e.target.style.borderColor='rgba(45,212,191,0.3)'} onBlur={e=>e.target.style.borderColor='transparent'}/></td>
              <td style={{padding:"4px 6px"}}><input value={r.email} onChange={e=>csvPreviewUpdate(idx,'email',e.target.value)} style={{background:"transparent",border:"1px solid transparent",borderRadius:4,padding:"2px 4px",color:"#2dd4bf",fontSize:11,width:"100%",fontFamily:"inherit",outline:"none"}} onFocus={e=>e.target.style.borderColor='rgba(45,212,191,0.3)'} onBlur={e=>e.target.style.borderColor='transparent'}/></td>
              <td style={{padding:"4px 6px"}}><input value={r.phone} onChange={e=>csvPreviewUpdate(idx,'phone',e.target.value)} style={{background:"transparent",border:"1px solid transparent",borderRadius:4,padding:"2px 4px",color:"#9a9a9a",fontSize:11,width:"100%",fontFamily:"inherit",outline:"none"}} onFocus={e=>e.target.style.borderColor='rgba(45,212,191,0.3)'} onBlur={e=>e.target.style.borderColor='transparent'}/></td>
              <td style={{padding:"4px 6px"}}><select value={r.type||'K-12 District'} onChange={e=>csvPreviewUpdate(idx,'type',e.target.value)} style={{background:"transparent",border:"1px solid transparent",borderRadius:4,padding:"2px 4px",color:"#a78bfa",fontSize:11,fontFamily:"inherit",outline:"none",cursor:"pointer"}}>{customerTypeOptions(r.type).map(t=><option key={t} style={{background:"#111"}} value={t}>{t}</option>)}</select></td>
              <td style={{padding:"4px 6px"}}><input value={r.address} onChange={e=>csvPreviewUpdate(idx,'address',e.target.value)} style={{background:"transparent",border:"1px solid transparent",borderRadius:4,padding:"2px 4px",color:"#737373",fontSize:11,width:"100%",fontFamily:"inherit",outline:"none"}} onFocus={e=>e.target.style.borderColor='rgba(45,212,191,0.3)'} onBlur={e=>e.target.style.borderColor='transparent'}/></td>
            </>}
            {csvPreview.tab==='reps'&&<>
              <td style={{padding:"4px 6px"}}><input value={r.name} onChange={e=>csvPreviewUpdate(idx,'name',e.target.value)} style={{background:"transparent",border:"1px solid transparent",borderRadius:4,padding:"2px 4px",color:"#e5e5e5",fontSize:11,width:"100%",fontFamily:"inherit",outline:"none"}} onFocus={e=>e.target.style.borderColor='rgba(45,212,191,0.3)'} onBlur={e=>e.target.style.borderColor='transparent'}/></td>
              <td style={{padding:"4px 6px"}}><input value={r.email} onChange={e=>csvPreviewUpdate(idx,'email',e.target.value)} style={{background:"transparent",border:"1px solid transparent",borderRadius:4,padding:"2px 4px",color:"#2dd4bf",fontSize:11,width:"100%",fontFamily:"inherit",outline:"none"}} onFocus={e=>e.target.style.borderColor='rgba(45,212,191,0.3)'} onBlur={e=>e.target.style.borderColor='transparent'}/></td>
              <td style={{padding:"4px 6px"}}><input value={r.territory} onChange={e=>csvPreviewUpdate(idx,'territory',e.target.value)} style={{background:"transparent",border:"1px solid transparent",borderRadius:4,padding:"2px 4px",color:"#9a9a9a",fontSize:11,width:"100%",fontFamily:"inherit",outline:"none"}} onFocus={e=>e.target.style.borderColor='rgba(45,212,191,0.3)'} onBlur={e=>e.target.style.borderColor='transparent'}/></td>
              <td style={{padding:"4px 6px"}}><select value={r.tier||'Associate'} onChange={e=>csvPreviewUpdate(idx,'tier',e.target.value)} style={{background:"transparent",border:"1px solid transparent",borderRadius:4,padding:"2px 4px",color:"#a78bfa",fontSize:11,fontFamily:"inherit",outline:"none",cursor:"pointer"}}><option style={{background:"#111"}} value="Owner">Owner</option><option style={{background:"#111"}} value="Sales Development Manager">Sales Development Manager</option><option style={{background:"#111"}} value="Regional Sales Manager">Regional Sales Manager</option><option style={{background:"#111"}} value="Administrative Support">Administrative Support</option><option style={{background:"#111"}} value="Associate">Associate</option></select></td>
              <td style={{padding:"4px 6px",fontFamily:"'JetBrains Mono',monospace"}}><input value={((r.commissionRate||0)*100).toFixed(1)} onChange={e=>csvPreviewUpdate(idx,'commissionRate',parseFloat(e.target.value)/100||0)} style={{background:"transparent",border:"1px solid transparent",borderRadius:4,padding:"2px 4px",color:"#34d399",fontSize:11,width:50,fontFamily:"'JetBrains Mono',monospace",textAlign:"right",outline:"none"}} onFocus={e=>e.target.style.borderColor='rgba(45,212,191,0.3)'} onBlur={e=>e.target.style.borderColor='transparent'}/></td>
            </>}
          </tr>)}</tbody>
        </table>
      </div>
      <Btn onClick={csvPreviewConfirm} style={{width:"100%",justifyContent:"center",padding:"12px",fontSize:14}}>
        {(()=>{const sel=csvPreview.rows.filter(r=>r._include);const newC=sel.filter(r=>r._action!=='enrich').length;const enC=sel.filter(r=>r._action==='enrich').length;const lbl=csvPreview.tab==='vendors'?'Vendors':csvPreview.tab==='customers'?'Customers':'Sales Reps';if(newC>0&&enC>0)return 'Save '+newC+' new + '+enC+' enriched '+lbl;if(enC>0)return 'Enrich '+enC+' '+lbl;return 'Import '+newC+' '+lbl})()}
      </Btn>
    </Card>}


    {/* Customer analytics panel */}
    {custDetail&&tab==="customers"&&<CustAnalytics cust={custDetail}/>}


    {/* Vendor analytics panel */}
    {catUp&&<CatalogUploadDialog vendor={catUp} customSops={customSops} addSop={addSop} notify={notify} setPage={setPage} onClose={()=>setCatUp(null)}/>}
    {vendorDetail&&tab==="vendors"&&<VendorAnalytics vend={vendorDetail}/>}


    {/* Sort + Select All */}
    <div style={{marginBottom:8,display:"flex",gap:8,alignItems:"center",flexWrap:"wrap"}}>
      <div style={{display:"flex",alignItems:"center",gap:6,cursor:"pointer"}} onClick={selectAll}>{selected.size>0&&selected.size<filteredList.length?<CheckMinus checked={true} onChange={selectAll}/>:<Check checked={selected.size===filteredList.length&&filteredList.length>0} onChange={selectAll}/>}<span style={{fontSize:12,color:selected.size>0?"#2dd4bf":"#737373",fontWeight:selected.size>0?600:400}}>{selected.size>0?selected.size+" of "+filteredList.length+" selected":"Select All"}</span></div>
      <div style={{width:1,height:16,background:"rgba(255,255,255,0.06)"}}/>
      <span style={{fontSize:12,color:"#a3a3a3"}}>Sort by:</span>
      {(tab==="vendors"?["name","category","contact"]:tab==="customers"?["name","type","contact"]:["name","territory","tier"]).map(s=><button key={s} onClick={()=>setSort(s)} style={{fontSize:12,padding:"3px 10px",borderRadius:6,border:"none",cursor:"pointer",background:sort===s?"#2dd4bf22":"transparent",color:sort===s?"#2dd4bf":"#525252",fontFamily:"inherit"}}>{s}</button>)}
    </div>


    {/* Inline edit form renderer */}
    {(()=>{
      const inlineForm=<tr><td colSpan={99} style={{padding:0,border:"none"}}><div style={{padding:"16px 12px",background:"#0a0a0a",borderTop:"1px solid #2dd4bf30",borderBottom:"1px solid #2dd4bf30",animation:"fadeUp 0.25s ease-out"}}>
        <div style={{fontSize:13,fontWeight:700,color:"#2dd4bf",marginBottom:10}}>Edit {tab==="vendors"?"Vendor":tab==="customers"?"Customer":"Sales Rep"}</div>
        {tab==="vendors"&&<div style={{display:"grid",gridTemplateColumns:"2fr 1.5fr 2fr 1fr 1fr",gap:10,marginBottom:10}}>{field("name","Company Name")}{field("contact","Contact Person")}{field("email","Email")}{field("phone","Phone")}{field("category","Category")}</div>}{tab==="vendors"&&<div style={{display:"grid",gridTemplateColumns:"3fr 1fr 1fr",gap:10,marginBottom:10}}><div><label style={{fontSize:12,color:"#a3a3a3",display:"block",marginBottom:4}}>Address</label><input value={form.address||""} onChange={e=>setForm(prev=>({...prev,address:e.target.value}))} placeholder="Full address..." style={{...inputStyle,width:"100%"}}/></div><div><label style={{fontSize:12,color:"#a3a3a3",display:"block",marginBottom:4}}>Discount Rate (%)</label><input type="number" step="1" value={((form.discountRate||0)*100).toFixed(0)} onChange={e=>setForm(prev=>({...prev,discountRate:parseFloat(e.target.value)/100||0}))} style={inputStyle}/></div><div><label style={{fontSize:12,color:"#a3a3a3",display:"block",marginBottom:4}}>Discount Method</label><select value={form.discountType||"percentage"} onChange={e=>setForm(prev=>({...prev,discountType:e.target.value}))} style={inputStyle}><option value="percentage">Straight %</option><option value="reciprocal">Reciprocal (e.g. 50/10/5)</option></select></div></div>}{tab==="vendors"&&form.discountType==="reciprocal"&&<div style={{display:"grid",gridTemplateColumns:"2fr 1fr",gap:10,marginBottom:10}}><div><label style={{fontSize:12,color:"#a3a3a3",display:"block",marginBottom:4}}>Reciprocal Tiers (e.g. 50/10/5)</label><input value={form.reciprocalTiers||""} onChange={e=>{const tiers=e.target.value;const parts=tiers.split("/").map(s=>parseFloat(s.trim())/100).filter(n=>!isNaN(n)&&n>0);const compound=parts.length>0?1-parts.reduce((acc,p)=>acc*(1-p),1):0;setForm(prev=>({...prev,reciprocalTiers:tiers,discountRate:compound}))}} placeholder="50/10/5" style={inputStyle}/></div><div><label style={{fontSize:12,color:"#a3a3a3",display:"block",marginBottom:4}}>Effective Rate</label><div style={{padding:"6px 10px",background:"#0a0a0a",borderRadius:6,border:"1px solid #222",fontSize:13,fontWeight:700,color:"#2dd4bf",fontFamily:"'JetBrains Mono',monospace"}}>{((form.discountRate||0)*100).toFixed(2)}%</div></div></div>}{tab==="vendors"&&<div style={{display:"grid",gridTemplateColumns:"1fr",gap:10,marginBottom:10}}><div><label style={{fontSize:12,color:"#a3a3a3",display:"block",marginBottom:4}}>Discount Notes</label><textarea value={form.discountNotes||""} onChange={e=>setForm(prev=>({...prev,discountNotes:e.target.value}))} placeholder="Volume thresholds, freight terms..." rows={2} style={{...inputStyle,resize:"vertical",minHeight:40,width:"100%"}}/></div></div>}
        {tab==="customers"&&<div style={{display:"grid",gridTemplateColumns:"2fr 1.5fr 2fr 1fr 1fr",gap:10,marginBottom:10}}>{field("name","Organization Name")}{field("contact","Contact Person")}{field("email","Email")}{field("phone","Phone")}{field("type","Type","select-ctype")}</div>}{tab==="customers"&&<div style={{marginBottom:10}}><label style={{fontSize:12,color:"#a3a3a3",display:"block",marginBottom:4}}>Address</label><input value={form.address||""} onChange={e=>setForm(prev=>({...prev,address:e.target.value}))} placeholder="Full address..." style={{...inputStyle,width:"100%"}}/></div>}
        {tab==="reps"&&<div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(150px,1fr))",gap:10,marginBottom:10}}>{field("name","Name")}{field("email","Email")}{field("territory","Territory")}<div style={{gridColumn:"span 2"}}><label style={{fontSize:12,color:"#a3a3a3",display:"block",marginBottom:4}}>Role (select one or more)</label><div style={{display:"flex",gap:6,flexWrap:"wrap"}}>{["Owner","Sales","Office"].map(role=>{const on=Array.isArray(form.roles)&&form.roles.includes(role);return <button type="button" key={role} onClick={()=>{const current=Array.isArray(form.roles)?form.roles:[];const next=on?current.filter(r=>r!==role):[...current,role];setForm(prev=>({...prev,roles:next}))}} style={{padding:"6px 14px",borderRadius:8,border:"1px solid "+(on?"#2dd4bf":"rgba(255,255,255,0.08)"),background:on?"rgba(45,212,191,0.1)":"transparent",color:on?"#2dd4bf":"#737373",fontSize:12,fontWeight:on?600:400,cursor:"pointer",fontFamily:"inherit"}}>{role}</button>})}</div></div><div><label style={{fontSize:12,color:"#a3a3a3",display:"block",marginBottom:4}}>Commission Rate (%)</label><input type="number" step="0.5" value={((form.commissionRate||0)*100).toFixed(1)} onChange={e=>setForm(prev=>({...prev,commissionRate:parseFloat(e.target.value)/100||0}))} style={inputStyle}/></div></div>}
        <div style={{display:"flex",gap:8}}><Btn onClick={save}>Save Changes</Btn><Btn v="secondary" onClick={cancel}>Cancel</Btn><Btn v="danger" onClick={()=>del(editId)}>Delete</Btn></div>
      </div></td></tr>;


      const vCols=["","Name","Contact","Email","Phone","Category","Address","Discount",""];
      const cCols=["","Name","Contact","Email","Phone","Type","Address",""];
      const rCols=["","Name","Email","Territory","Role","Rate",""];
      const headers=tab==="vendors"?vCols:tab==="customers"?cCols:rCols;


      return <div style={{overflowX:"auto",WebkitOverflowScrolling:"touch"}}><table style={{width:"100%",borderCollapse:"collapse",fontSize:13}}><thead><tr>{headers.map((h,i)=><th key={i} style={{padding:"10px 8px",textAlign:"left",fontSize:11,fontWeight:600,color:"#737373",borderBottom:"1px solid #222",whiteSpace:"nowrap"}}>{h}</th>)}</tr></thead><tbody>
        {filteredList.map(r=><React.Fragment key={r.id}>
          <tr style={{transition:"background 0.15s",background:editId===r.id?"#0a0a0a":"transparent"}} onMouseEnter={e=>{if(editId!==r.id)e.currentTarget.style.background="#0a0a0a"}} onMouseLeave={e=>{if(editId!==r.id)e.currentTarget.style.background="transparent"}}>
            {tab==="vendors"&&<><td style={{padding:"10px 8px",borderBottom:"1px solid #111"}}><Check checked={selected.has(r.id)} onChange={()=>toggleSelect(r.id)}/></td><td style={{padding:"10px 8px",borderBottom:"1px solid #111"}}><span onClick={e=>{e.stopPropagation();setVendorDetail(vendorDetail?.id===r.id?null:r)}} style={{fontWeight:600,color:"#2dd4bf",cursor:"pointer"}}>{r.name}</span></td><td style={{padding:"10px 8px",borderBottom:"1px solid #111",color:"#c4c4c4"}}>{r.contact}</td><td style={{padding:"10px 8px",borderBottom:"1px solid #111",color:"#2dd4bf"}}>{r.email}</td><td style={{padding:"10px 8px",borderBottom:"1px solid #111",color:"#c4c4c4"}}>{r.phone}</td><td style={{padding:"10px 8px",borderBottom:"1px solid #111",color:"#c4c4c4"}}>{r.category}</td><td style={{padding:"10px 8px",borderBottom:"1px solid #111",fontSize:11,color:"#737373",maxWidth:200,overflow:"hidden",textOverflow:"ellipsis"}}>{r.address||"--"}</td><td style={{padding:"10px 8px",borderBottom:"1px solid #111",fontFamily:"'JetBrains Mono',monospace",color:"#34d399",fontWeight:600}}>{r.discountRate?((r.discountType==="reciprocal"&&r.reciprocalTiers)?r.reciprocalTiers:((r.discountRate*100).toFixed(0)+"%")):"--"}</td><td style={{padding:"10px 8px",borderBottom:"1px solid #111",whiteSpace:"nowrap"}}><Btn v="ghost" style={{fontSize:12,padding:"3px 8px"}} onClick={e=>{e.stopPropagation();startEdit(r)}}>{editId===r.id?"Close":"Edit"}</Btn>{addSop&&<Btn v="ghost" style={{fontSize:12,padding:"3px 8px",marginLeft:2}} onClick={e=>{e.stopPropagation();if(catalogsForVendor(customSops,r.id).length||archivedCatalogRecords(customSops,r.id).length){window._viewVendorId=r.id;setPage("vendor360")}else{setCatUp(r)}}}>{catalogsForVendor(customSops,r.id).length||archivedCatalogRecords(customSops,r.id).length?"Catalogue":"+ Catalogue"}</Btn>}</td></>}
            {tab==="customers"&&<><td style={{padding:"10px 8px",borderBottom:"1px solid #111"}}><Check checked={selected.has(r.id)} onChange={()=>toggleSelect(r.id)}/></td><td style={{padding:"10px 8px",borderBottom:"1px solid #111"}}><span onClick={e=>{e.stopPropagation();setCustDetail(custDetail?.id===r.id?null:r)}} style={{fontWeight:600,color:"#2dd4bf",cursor:"pointer"}}>{r.name}</span></td><td style={{padding:"10px 8px",borderBottom:"1px solid #111",color:"#c4c4c4"}}>{r.contact}</td><td style={{padding:"10px 8px",borderBottom:"1px solid #111",color:"#2dd4bf"}}>{r.email}</td><td style={{padding:"10px 8px",borderBottom:"1px solid #111",color:"#c4c4c4"}}>{r.phone}</td><td style={{padding:"10px 8px",borderBottom:"1px solid #111"}}><Badge label={r.type||"--"} color="#a78bfa"/></td><td style={{padding:"10px 8px",borderBottom:"1px solid #111",fontSize:12,color:"#c4c4c4"}}>{r.address||"--"}</td><td style={{padding:"10px 8px",borderBottom:"1px solid #111"}}><Btn v="ghost" style={{fontSize:12,padding:"3px 8px"}} onClick={e=>{e.stopPropagation();startEdit(r)}}>{editId===r.id?"Close":"Edit"}</Btn></td></>}
            {tab==="reps"&&<><td style={{padding:"10px 8px",borderBottom:"1px solid #111"}}><Check checked={selected.has(r.id)} onChange={()=>toggleSelect(r.id)}/></td><td style={{padding:"10px 8px",borderBottom:"1px solid #111",fontWeight:600,color:"#e5e5e5"}}>{r.name}</td><td style={{padding:"10px 8px",borderBottom:"1px solid #111",color:"#2dd4bf"}}>{r.email}</td><td style={{padding:"10px 8px",borderBottom:"1px solid #111",color:"#c4c4c4"}}>{r.territory}</td><td style={{padding:"10px 8px",borderBottom:"1px solid #111"}}><div style={{display:"flex",gap:4,flexWrap:"wrap"}}>{getRoles(r).map(role=><Badge key={role} label={role} color={role==="Owner"?"#fbbf24":role==="Sales"?"#2dd4bf":"#8b5cf6"}/>)}</div></td><td style={{padding:"10px 8px",borderBottom:"1px solid #111",fontFamily:"'JetBrains Mono',monospace",color:"#2dd4bf"}}>{(r.commissionRate*100).toFixed(1)}%</td><td style={{padding:"10px 8px",borderBottom:"1px solid #111"}}><Btn v="ghost" style={{fontSize:12,padding:"3px 8px"}} onClick={e=>{e.stopPropagation();startEdit(r)}}>{editId===r.id?"Close":"Edit"}</Btn></td></>}
          </tr>
          {editId===r.id&&inlineForm}
        </React.Fragment>)}
      </tbody></table></div>;
    })()}
  </div>;
}




// ===============================================================
// EXIT READINESS
// ===============================================================
function ExitReadinessPage({jobs,vendors,customers,lineItems}){
  const criteria=[{category:"Operational Documentation",items:[{name:"Job Record Hub",status:true,note:`${jobs.length} jobs in system`},{name:"Vendor database",status:true,note:`${vendors.length} vendors`},{name:"Customer database",status:true,note:`${customers.length} customers`},{name:"Pricing templates",status:true,note:"30-35% district margin"},{name:"Naming conventions",status:true,note:"JOB-YYYY-NNN format"}]},{category:"Automated Workflows",items:[{name:"Quote -> PO generation",status:true,note:"One-click"},{name:"Quote -> Invoice generation",status:true,note:"Partial support"},{name:"Partial shipment tracking",status:true,note:"Quantity-specific"},{name:"Commission auto-calculation",status:true,note:"Real-time"},{name:"Email integration",status:true,note:"Resend live - mwfurnishings.com"}]},{category:"Reporting & Visibility",items:[{name:"Real-time dashboard",status:true,note:"Command Center"},{name:"Financial reporting",status:true,note:"Per-job + aggregate"},{name:"Commission statements",status:true,note:"PDF export"},{name:"Sales portal",status:true,note:"Per-rep filtered"},{name:"Vendor performance",status:"partial",note:"Distribution tracked"}]},{category:"Knowledge Transfer",items:[{name:"Midwest Brain AI",status:true,note:"Queryable"},{name:"Operational playbooks",status:"partial",note:"In progress"},{name:"Workflow diagrams",status:true,note:"Before/after"},{name:"System architecture",status:true,note:"Full stack"},{name:"KPI reporting",status:true,note:"Margins, delivery, commission"}]}];
  const all=criteria.flatMap(c=>c.items);const done=all.filter(i=>i.status===true).length;const partial=all.filter(i=>i.status==="partial").length;const score=(done+partial*0.5)/all.length*100;


  return <div style={{animation:"fadeUp 0.4s"}}><Header title="Exit Readiness Score" sub="Buyer due diligence -- systemized, transferable, auditable"/>
    <Card style={{marginBottom:24,background:"linear-gradient(135deg,#0a0a0a,#111111)",border:"1px solid #2dd4bf30"}}><div style={{display:"flex",alignItems:"center",gap:32}}><div style={{width:120,height:120,borderRadius:"50%",border:"4px solid #2dd4bf",display:"flex",flexDirection:"column",alignItems:"center",justifyContent:"center"}}><div style={{fontSize:28,fontWeight:800,color:"#2dd4bf",fontFamily:"'JetBrains Mono',monospace"}}>{Math.round(score)}</div><div style={{fontSize:12,color:"#a3a3a3"}}>/ 100</div></div><div style={{flex:1}}><div style={{fontSize:20,fontWeight:800,color:"#e5e5e5",marginBottom:4}}>Exit Readiness Assessment</div><div style={{fontSize:13,color:"#a3a3a3",marginBottom:12}}>{done} complete - {partial} in progress</div><Bar value={score} max={100} color="#2dd4bf" height={8}/><div style={{marginTop:8,fontSize:12,color:"#2dd4bf"}}>{score>=90?"Excellent -- buyer-ready":score>=70?"Strong -- minor items remaining":"In Progress"}</div></div><div style={{textAlign:"center",padding:"0 24px"}}><div style={{fontSize:12,color:"#a3a3a3",marginBottom:4}}>Valuation Impact</div><div style={{fontSize:13,fontWeight:600,color:"#34d399"}}>+1.5-2x multiple uplift</div></div></div></Card>
    <div className="resp-grid-2" style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(200px,1fr))",gap:16}}>{criteria.map((s,si)=><Card key={si}><div style={{fontSize:14,fontWeight:700,color:"#e5e5e5",marginBottom:14}}>{s.category}</div>{s.items.map((item,ii)=><div key={ii} style={{display:"flex",alignItems:"center",gap:10,padding:"8px 0",borderBottom:ii<s.items.length-1?"1px solid #1e213044":"none"}}><div style={{width:20,height:20,borderRadius:6,flexShrink:0,background:item.status===true?"#34d399":item.status==="partial"?"#fbbf24":"#333333",display:"flex",alignItems:"center",justifyContent:"center"}}>{item.status===true&&<I n="check" s={12}/>}{item.status==="partial"&&<span style={{fontSize:12,fontWeight:700,color:"#fff"}}>~</span>}</div><div style={{flex:1}}><div style={{fontSize:13,color:item.status?"#d4d4d4":"#525252",fontWeight:500}}>{item.name}</div><div style={{fontSize:12,color:"#8a8a8a",marginTop:1}}>{item.note}</div></div></div>)}</Card>)}</div>
    <Card style={{marginTop:20,textAlign:"center",borderTop:"2px solid #2dd4bf"}}><div style={{fontSize:12,color:"#a3a3a3",textTransform:"uppercase",letterSpacing:2,marginBottom:4}}>Powered by</div><div style={{fontSize:20,fontWeight:800,color:"#2dd4bf",letterSpacing:1}}>DYFRENT</div></Card>
  </div>;
}


export { BrainPage, CommissionsPage, Customer360Page, DirectoryPage, ExitReadinessPage, FilesPage, FinancialsPage, NotesPage, PlaybookPage, ProspectsPage, SalesPortalPage, TasksPage, UserMgmtPage, Vendor360Page };
