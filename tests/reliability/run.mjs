import {spawnSync} from 'node:child_process';import {fileURLToPath} from 'node:url';import path from 'node:path';
process.chdir(path.dirname(fileURLToPath(import.meta.url)));
function run(args,{fail=false,env={}}={}){const result=spawnSync(process.execPath,args,{encoding:'utf8',env:{...process.env,...env},timeout:60000});if(result.error)throw result.error;if(fail&&/mutation anchor|mutant anchor|callback-wire mutation/.test((result.stdout||'')+(result.stderr||'')))throw new Error('Mutant setup failed rather than a behavioral assertion: '+args.join(' '));const ok=fail?result.status!==0:result.status===0;if(!ok){process.stdout.write(result.stdout||'');process.stderr.write(result.stderr||'');throw new Error((fail?'Mutant survived: ':'Check failed: ')+args.join(' '));}if(!fail)process.stdout.write(result.stdout||'');else console.log('KILLED '+args.join(' '));}
run(['invariants.mjs']);
for(const tz of ['UTC','America/Chicago','America/Los_Angeles']){console.log('Timezone '+tz);for(const file of ['date-test.mjs','invoice-dates-test.mjs','ledger-test.mjs'])run([file],{env:{TZ:tz}})}
run(['job-patch-test.mjs']);run(['build-harness.mjs']);run(['render-test.mjs']);run(['project-due-date-test.mjs']);run(['po-bill-amount-test.mjs']);for(let i=0;i<8;i++)run(['po-bill-amount-test.mjs','--mutant',String(i)],{fail:true});
run(['pnl-commission-test.mjs']);for(let i=0;i<5;i++)run(['pnl-commission-test.mjs','--mutant',String(i)],{fail:true});
run(['pnl-names-test.mjs']);for(let i=0;i<9;i++)run(['pnl-names-test.mjs','--mutant',String(i)],{fail:true});
run(['balance-sheet-test.mjs']);for(let i=0;i<14;i++)run(['balance-sheet-test.mjs','--mutant',String(i)],{fail:true});
run(['shared-sign-in-test.mjs']);for(let i=0;i<12;i++)run(['shared-sign-in-test.mjs','--mutant',String(i)],{fail:true});
run(['standalone-in-line-items-test.mjs']);for(let i=0;i<6;i++)run(['standalone-in-line-items-test.mjs','--mutant',String(i)],{fail:true});
for(const tz of ['UTC','America/Chicago'])run(['invoice-aging-test.mjs'],{env:{TZ:tz}});for(let i=0;i<18;i++)run(['invoice-aging-test.mjs','--mutant',String(i)],{fail:true});
run(['furnishings-cost-test.mjs']);for(let i=0;i<20;i++)run(['furnishings-cost-test.mjs','--mutant',String(i)],{fail:true});
for(const tz of ['UTC','America/Chicago'])run(['invoice-sales-test.mjs'],{env:{TZ:tz}});for(let i=0;i<23;i++)run(['invoice-sales-test.mjs','--mutant',String(i)],{fail:true});
run(['file-index-test.mjs']);run(['files-brain-test.mjs']);run(['vendor-catalog-test.mjs']);run(['catalog-ingest-test.mjs']);run(['catalog-api-test.mjs']);run(['vendor-catalog-brain-test.mjs']);
run(['brain-grounding-test.mjs']);for(let i=0;i<9;i++)run(['brain-grounding-test.mjs','--mutant',String(i)],{fail:true});
run(['staff-files-test.mjs']);for(let i=0;i<7;i++)run(['staff-files-test.mjs','--mutant',String(i)],{fail:true});
run(['braid-sign-test.mjs']);run(['ai-check-test.mjs']);for(let i=0;i<4;i++)run(['ai-check-test.mjs','--mutant',String(i)],{fail:true});run(['sign-in-service-test.mjs']);for(let i=0;i<9;i++)run(['sign-in-service-test.mjs','--mutant',String(i)],{fail:true});run(['sign-in-app-test.mjs']);for(let i=0;i<27;i++)run(['sign-in-app-test.mjs','--mutant',String(i)],{fail:true});
run(['enterprise-network-test.mjs']);for(let i=0;i<39;i++)run(['enterprise-network-test.mjs','--mutant',String(i)],{fail:true});
run(['view-as-test.mjs']);for(let i=0;i<9;i++)run(['view-as-test.mjs','--mutant',String(i)],{fail:true});
run(['enterprise-wake-test.mjs']);for(let i=0;i<9;i++)run(['enterprise-wake-test.mjs','--mutant',String(i)],{fail:true});
run(['vendor-history-test.mjs']);for(let i=0;i<6;i++)run(['vendor-history-test.mjs','--mutant',String(i)],{fail:true});
run(['planner-test.mjs']);for(let i=0;i<45;i++)run(['planner-test.mjs','--mutant',String(i)],{fail:true});
run(['planner-attachments-test.mjs']);for(let i=0;i<18;i++)run(['planner-attachments-test.mjs','--mutant',String(i)],{fail:true});
run(['planner-vendor-ui-test.mjs']);run(['planner-vendor-ui-test.mjs','--mutant'],{fail:true});
run(['planner-vendor-research-test.mjs']);for(let i=0;i<5;i++)run(['planner-vendor-research-test.mjs','--mutant',String(i)],{fail:true});
run(['catalog-lifecycle-test.mjs']);run(['catalog-controls-ui-test.mjs']);run(['catalog-brain-controls-test.mjs']);
for(let i=0;i<11;i++)run(['catalog-lifecycle-test.mjs','--mutant',String(i)],{fail:true});
for(let i=0;i<2;i++)run(['catalog-controls-ui-test.mjs','--mutant',String(i)],{fail:true});for(let i=0;i<8;i++)run(['catalog-brain-controls-test.mjs','--mutant',String(i)],{fail:true});
for(const file of ['date-test.mjs','invoice-dates-test.mjs','ledger-test.mjs','job-patch-test.mjs'])run([file,'--mutant'],{fail:true});
run(['file-index-test.mjs','--mutant'],{fail:true});for(let i=0;i<6;i++)run(['files-brain-test.mjs','--mutant',String(i)],{fail:true});
run(['vendor-catalog-test.mjs','--mutant'],{fail:true});run(['catalog-ingest-test.mjs','--mutant'],{fail:true});run(['catalog-api-test.mjs','--mutant'],{fail:true});for(let i=0;i<54;i++)run(['vendor-catalog-brain-test.mjs','--mutant',String(i)],{fail:true});
for(const mutation of ['stripe','dashboard','proforma']){run(['build-harness.mjs',mutation]);run(['render-test.mjs'],{fail:true})}
run(['build-harness.mjs']);run(['render-test.mjs']);
console.log('PASS complete reliability battery; all deliberate mutants rejected (7 invoice/date/dashboard, 8 file-index, 6 Files tab and Brain, 26 vendor catalogue module, 46 catalogue upload engine, 13 catalogue link and product-name server, 54 vendor catalogue page, upload dialog, Directory, Brain and grounding; 9 Brain grounding check; 21 catalogue lifecycle/controls/Brain; 8 PO bill vendor invoice amount; 5 P&L commission double count; 9 P&L QuickBooks account names; 14 Balance Sheet in the QuickBooks shape; 12 sign-in across tabs and burst saves; 6 standalone bill already in the line items; 18 Brain invoice aging and opening filed invoices; 20 furnishings cost from vendor bills and check matching; 23 P&L sales from invoices; 36 DYFRENT Network broker, tabs, tab switching, password-safe sign-in check, Wallet hand-off, ask to join, the bell, Ask Jarvis and her own Claude; 7 My Claude wake hook setup; 6 company vendor purchase history; 9 master view as another user; 5 Furniture Planner vendor research; 30 Furniture Planner allowlist, requests, bookings, rep choice and default rep, daily limit, plain dashes, product names, full prospect read, auto-built quotes, large projects by area and iteration)');
