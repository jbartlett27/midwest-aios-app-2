// A person signed in on this pretend browser: their session, and a one hour login that does not need renewing.
export const LOGIN='test.login.jwt';
export function signedIn(user={}){
  if(!globalThis.sessionStorage){const m=new Map();globalThis.sessionStorage={getItem:k=>m.has(k)?m.get(k):null,setItem:(k,v)=>{m.set(k,String(v))},removeItem:k=>{m.delete(k)}};}
  let box=sessionStorage;try{if(globalThis.localStorage)box=localStorage}catch{}   // where the app keeps the sign-in (src/session.js)
  box.setItem('mw_user',JSON.stringify({id:'TEST',name:'Test Admin',email:'admin@example.test',role:'admin',session:'s',...user}));
  box.setItem('mw_login',JSON.stringify({jwt:LOGIN,session:'s',until:Date.now()+3600000}));
}
