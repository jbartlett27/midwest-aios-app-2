// Summarize the same open invoice rows used by Brain and Documents. No job
// dates, unbilled revenue, or reconstructed dates enter a receivables bucket.
import {isBusinessDate} from './businessDate.js';

export const AR_BUCKETS = ['current','t30','t60','t90','over90','unaged'];
export const AR_LABELS = ['Current','1-30','31-60','61-90','91+','Unaged'];

export function receivableReport(openRows, customers, asOf){
  const empty=()=>Object.fromEntries(AR_BUCKETS.map(k=>[k,0]));
  const aging=empty(), byCustomer=new Map(), rows=[];
  for(const r of openRows){
    const days=isBusinessDate(r.dueDate)?(Date.parse(asOf)-Date.parse(r.dueDate))/86400000:null;
    const bucket=days===null?'unaged':days<=0?'current':days<=30?'t30':days<=60?'t60':days<=90?'t90':'over90';
    const cents=Math.round(r.open*100);
    if(cents<=0)continue;
    const customer=customers.find(c=>c.id===r.job.customer)?.name||'Unknown';
    const key=r.job.customer||'';
    if(!byCustomer.has(key))byCustomer.set(key,{id:key,name:customer,...empty(),total:0,jobIds:new Set()});
    const c=byCustomer.get(key);c[bucket]+=cents;c.total+=cents;c.jobIds.add(r.job.id);
    aging[bucket]+=cents;
    rows.push({...r,customer,amount:cents/100,bucket,days,key:r.job.id+'_'+(r.record.sopId||r.record.id||r.invoiceNum)});
  }
  const total=Object.values(aging).reduce((a,b)=>a+b,0)/100;
  const dollars=o=>Object.fromEntries(AR_BUCKETS.map(k=>[k,o[k]/100]));
  return {rows,aging:dollars(aging),total,customers:[...byCustomer.values()].map(c=>({id:c.id,name:c.name,...dollars(c),total:c.total/100,jobs:c.jobIds.size})).sort((a,b)=>b.total-a.total),jobCount:new Set(rows.map(r=>r.job.id)).size};
}
