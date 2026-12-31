// The AI check service (supabase/functions/mw-ai/core.js) against a pretend database. --mutant N breaks one rule and must fail.
import assert from 'node:assert/strict';import fs from 'node:fs';
const CORE=new URL('../../supabase/functions/mw-ai/core.js',import.meta.url);
const M=[['guessing at speed',"!== true) return no(429","=== 'x') return no(429"],['any text is a code',"&& HEX.test(b.code) ?","?"],['no code, still in',"return user ? {","return true ? {"],['closing does nothing',"await deps.rpc('mw_ai_close', { p_session: b.session });",";"]];
if(process.argv.includes('--count')){console.log(M.length);process.exit()}
const at=process.argv.indexOf('--mutant');let s=fs.readFileSync(CORE,'utf8');
if(at>0){const [n,a,b]=M[Number(process.argv[at+1])];if(s.split(a).length!==2)throw new Error('mutation anchor: '+n);s=s.replace(a,()=>b)}
const {handle}=await import('data:text/javascript;base64,'+Buffer.from(s).toString('base64'));
const world=()=>{let code='c'.repeat(64),hits=0;const w={asked:[],closed:[],tokens:0};w.deps={token:async()=>{w.tokens++;return{access_token:'ai-login'}},rpc:async(f,a)=>{w.asked.push(f);if(f==='mw_gate_hit')return ++hits<=a.p_limit;if(f==='mw_ai_open'){if(a.p_code!==code)return null;code='';return{id:'AI-CHECK',session:'a'.repeat(64)}}if(f==='mw_ai_close'){w.closed.push(a.p_session);return null}throw new Error(f)}};w.go=(b)=>handle(w.deps,b,'1.1.1.1');return w};
let w=world();const r=await w.go({op:'open',code:'c'.repeat(64)});assert.deepEqual([r.status,r.body.user.id,r.body.token.access_token],[200,'AI-CHECK','ai-login']);
assert.equal((await w.go({op:'open',code:'c'.repeat(64)})).status,401,'once only');assert.equal(w.tokens,1,'a refused code makes no login');
await w.go({op:'close',session:'a'.repeat(64)});assert.deepEqual(w.closed,['a'.repeat(64)]);
w=world();for(const code of ['x',null,{a:1},'C'.repeat(64),undefined])assert.equal((await w.go({op:'open',code})).status,401);assert.ok(!w.asked.includes('mw_ai_open'),'only a real looking code reaches the database');
for(const b of [null,'x',{},{op:'password'},{op:'session'}])assert.equal((await w.go(b)).status,400);
w=world();for(let i=0;i<10;i++)await w.go({op:'open',code:'b'.repeat(64)});assert.equal((await w.go({op:'open',code:'c'.repeat(64)})).status,429,'guessing is stopped, even when the last guess is right');
console.log('PASS AI check: one-time code, view-only visit, guessing stopped');
