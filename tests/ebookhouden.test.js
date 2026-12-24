import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {maybeInvoicePaid,invoicingConfigured,invoiceAllowedForOrder,invoicePayload,invoiceSenderEmail,selectAccountingIds} from '../lib/ebookhouden.js';

const originalFetch=globalThis.fetch;
function fixture(){
 const db=new DatabaseSync(':memory:');
 for(const migration of ['0001_orders.sql','0002_invoice_outbox.sql','0003_invoice_test_billing.sql']) db.exec(readFileSync(new URL(`../migrations/${migration}`,import.meta.url),'utf8'));
 const binding={prepare(sql){let params=[];return{bind(...args){params=args;return this;},async first(){return db.prepare(sql).get(...params)||null;},async run(){return db.prepare(sql).run(...params);}};}};
 const env={ORDERS_DB:binding,EBOEKHOUDEN_INVOICING_ENABLED:'true',EBOEKHOUDEN_API_TOKEN:'never-log-me',MOLLIE_API_KEY:'live_dummy',MAIL_FROM:'Idea2Music <info@narrowvision.eu>'};
 const orderId=crypto.randomUUID();
 const row={id:orderId,payment_status:'paid',created_at:'2026-11-17T09:00:00.000Z',amount_cents:750,paid_at:'2026-11-17T10:00:00Z',payment_id:'tr_test',payload_json:JSON.stringify({name:'Test Klant',email:'test@example.test',billingStreet:'Teststraat',billingNumber:'5',billingPostalCode:'1234 AB',billingCity:'Rotterdam',billingCountry:'Nederland'})};
 env.EBOEKHOUDEN_TEST_ORDER_ID=orderId;
 db.prepare('INSERT INTO orders(id,token_hash,payload_hash,payload_json,amount_cents,created_at,consent_version,payment_status) VALUES(?,?,?,?,?,?,?,?)').run(row.id,'x','x',row.payload_json,750,row.paid_at,'v1','paid');
 return {db,env,row,close(){db.close();globalThis.fetch=originalFetch;}};
}
test('invoicing is explicitly disabled unless every setting and live payment is available',()=>{
 const x=fixture();try{
  assert.equal(Boolean(invoicingConfigured(x.env)),true);
  for(const key of ['EBOEKHOUDEN_INVOICING_ENABLED','EBOEKHOUDEN_API_TOKEN','EBOEKHOUDEN_TEST_ORDER_ID']){
   const original=x.env[key];delete x.env[key];assert.equal(Boolean(invoicingConfigured(x.env)),false);x.env[key]=original;
  }
  x.env.MOLLIE_API_KEY='test_dummy';assert.equal(Boolean(invoicingConfigured(x.env)),false);
 }finally{x.close();}
});
test('pilot order allowlist blocks every other paid order before any database or API write',async()=>{
 const x=fixture();let requests=0;
 globalThis.fetch=async()=>{requests++;throw Error('must not request');};
 try{
  await maybeInvoicePaid(x.env,{...x.row,id:crypto.randomUUID()});
  assert.equal(requests,0);
  assert.equal(x.db.prepare('SELECT count(*) AS n FROM invoice_outbox').get().n,0);
 }finally{x.close();}
});
test('new-orders mode is fail-closed without a valid explicit UTC cutoff',()=>{
 const x=fixture();try {
  x.env.EBOEKHOUDEN_INVOICING_MODE='new-orders';
  assert.equal(invoicingConfigured(x.env),false);
  for(const invalid of ['','2026-11-17','2026-11-17T08:00:00Z','2026-02-30T00:00:00.000Z','yesterday']) {
   x.env.EBOEKHOUDEN_NEW_ORDERS_FROM=invalid;
   assert.equal(invoicingConfigured(x.env),false);
   assert.equal(invoiceAllowedForOrder(x.env,x.row),false);
  }
  x.env.EBOEKHOUDEN_INVOICING_MODE='all';
  assert.equal(invoicingConfigured(x.env),false);
 }finally{x.close();}
});
test('new-orders mode only invoices genuinely new paid orders and never backfills old ones',async()=>{
 const x=fixture();let calls=0;
 globalThis.fetch=async()=>{calls++;throw Error('should not be called');};
 try {
  x.env.EBOEKHOUDEN_INVOICING_MODE='new-orders';
  x.env.EBOEKHOUDEN_NEW_ORDERS_FROM='2026-11-17T09:00:00.000Z';
  assert.equal(invoicingConfigured(x.env),true);
  assert.equal(invoiceAllowedForOrder(x.env,x.row),true);
  assert.equal(invoiceAllowedForOrder(x.env,{...x.row,payment_status:'open'}),false);
  const old={...x.row,created_at:'2026-11-16T09:00:00.000Z'};
  assert.equal(invoiceAllowedForOrder(x.env,old),false);
  await maybeInvoicePaid(x.env,old);
  assert.equal(calls,0);
  assert.equal(x.db.prepare('SELECT count(*) AS n FROM invoice_outbox').get().n,0);
 }finally{x.close();}
});
test('legacy paid order can use a separate private billing override without changing payload',async()=>{
 const x=fixture();let invoiceCalls=0;
 const original={name:'Test Klant',email:'test@example.test'};
 x.row.payload_json=JSON.stringify(original);
 x.db.prepare('INSERT INTO invoice_test_billing(order_id,street,number,postal_code,city,country) VALUES(?,?,?,?,?,?)')
  .run(x.row.id,'Teststraat','5','1234 AB','Rotterdam','Nederland');
 globalThis.fetch=async(url,options={})=>{
  if(String(url).endsWith('/v1/session'))return Response.json({token:'session'});
  if(String(url).includes('/v1/invoicetemplate?'))return Response.json({items:[{id:123,name:'Idea2Music',active:true}]});
  if(String(url).includes('/v1/ledger?'))return Response.json({items:[{id:456,code:'8050'}]});
  if(String(url).includes('/v1/relation?'))return Response.json({items:[]});
  if(String(url).endsWith('/v1/relation')){
   const data=JSON.parse(options.body);
   assert.equal(data.address,'Teststraat 5');
   return Response.json({id:10},{status:201});
  }
  if(String(url).endsWith('/v1/invoice')){invoiceCalls++;return Response.json({id:22,invoiceNumber:'I2M-001'},{status:201});}
  throw Error('Unexpected call');
 };
 try{
  await maybeInvoicePaid(x.env,x.row);
  assert.equal(invoiceCalls,1);
  assert.deepEqual(JSON.parse(x.row.payload_json),original);
  assert.equal(x.db.prepare('SELECT state FROM invoice_outbox').get().state,'sent');
 }finally{x.close();}
});
test('invoice amounts include 21% VAT and refer to the paid Mollie order',()=>{
 const x=fixture();try{
  const data=JSON.parse(x.row.payload_json);
  const invoice=invoicePayload(x.row,data,99,{templateId:123,ledgerId:456},invoiceSenderEmail(x.env));
  assert.equal(invoice.items[0].pricePerUnit,7.5);
  assert.equal(invoice.items[0].vatCode,'HOOG_VERK_21');
  assert.equal(invoice.inExVat,'IN');
  assert.equal(invoice.reference,`I2M-${x.row.id.replace(/-/g,'').slice(0,20)}`);
  assert.match(invoice.text,/Reeds betaald/);
  assert.equal(invoice.email.fromEmail,'info@narrowvision.eu');
 }finally{x.close();}
});
test('sender address is extracted safely and invalid settings stop before API calls',()=>{
 assert.equal(invoiceSenderEmail({MAIL_FROM:'Idea2Music <info@narrowvision.eu>'}),'info@narrowvision.eu');
 assert.equal(invoiceSenderEmail({MAIL_FROM:'info@narrowvision.eu'}),'info@narrowvision.eu');
 assert.throws(()=>invoiceSenderEmail({MAIL_FROM:'Idea2Music'}),/ebookhouden_sender_invalid/);
});
test('only exact Idea2Music template and ledger 8050 can be selected',()=>{
 const templates={items:[{id:1,name:'Factuur narrow',active:true},{id:123,name:'Idea2Music',active:true}]};
 const ledgers={items:[{id:3,code:'8000'},{id:456,code:'8050'}]};
 assert.deepEqual(selectAccountingIds(templates,ledgers),{templateId:123,ledgerId:456});
 assert.throws(()=>selectAccountingIds({items:[{id:1,name:'Idea2music'}]},ledgers),/template_not_unique/);
 assert.throws(()=>selectAccountingIds(templates,{items:[{id:3,code:'8000'}]}),/ledger_not_unique/);
 assert.throws(()=>selectAccountingIds({items:[...templates.items,{id:33,name:'Idea2Music'}]},ledgers),/template_not_unique/);
});
test('a duplicate webhook never sends a second e-Boekhouden invoice',async()=>{
 const x=fixture();let sent=0,relations=0;
 globalThis.fetch=async(url,options={})=>{
  if(String(url).endsWith('/v1/session')) return Response.json({token:'session'});
  if(String(url).includes('/v1/invoicetemplate?')) return Response.json({items:[{id:123,name:'Idea2Music',active:true}]});
  if(String(url).includes('/v1/ledger?')) return Response.json({items:[{id:456,code:'8050'}]});
  if(String(url).includes('/v1/relation?')) return Response.json({items:[]});
  if(String(url).endsWith('/v1/relation')) {relations++;const data=JSON.parse(options.body);assert.equal(data.country,'NL');return Response.json({id:10},{status:201});}
  if(String(url).endsWith('/v1/invoice')) {sent++;const payload=JSON.parse(options.body);assert.equal(payload.templateId,123);assert.equal(payload.email.fromEmail,'info@narrowvision.eu');return Response.json({id:22,invoiceNumber:'I2M-001'},{status:201});}
  throw Error('Unexpected call');
 };
 try {
  await Promise.all([maybeInvoicePaid(x.env,x.row),maybeInvoicePaid(x.env,x.row)]);
  await maybeInvoicePaid(x.env,x.row);
  assert.equal(sent,1);assert.equal(relations,1);
  assert.equal(x.db.prepare('SELECT state FROM invoice_outbox').get().state,'sent');
 }finally{x.close();}
});
test('uncertain invoice response stays in review and is never automatically retried',async()=>{
 const x=fixture();let attempts=0;
 globalThis.fetch=async(url)=>{
  if(String(url).endsWith('/v1/session')) return Response.json({token:'session'});
  if(String(url).includes('/v1/invoicetemplate?')) return Response.json({items:[{id:123,name:'Idea2Music',active:true}]});
  if(String(url).includes('/v1/ledger?')) return Response.json({items:[{id:456,code:'8050'}]});
  if(String(url).includes('/v1/relation?')) return Response.json({items:[{id:10,code:`I2M${x.row.id.replace(/-/g,'').slice(0,25)}`}]});
  if(String(url).endsWith('/v1/invoice')){attempts++;throw Error('connection dropped after remote commit');}
  throw Error('Unexpected call');
 };
 try{
  await maybeInvoicePaid(x.env,x.row);
  await maybeInvoicePaid(x.env,x.row);
  assert.equal(attempts,1);
  assert.equal(x.db.prepare('SELECT state FROM invoice_outbox').get().state,'review');
 }finally{x.close();}
});
test('invoice HTTP 400 preserves a safe API validation code and never retries',async()=>{
 const x=fixture();let attempts=0;
 globalThis.fetch=async(url)=>{
  if(String(url).endsWith('/v1/session')) return Response.json({token:'session'});
  if(String(url).includes('/v1/invoicetemplate?')) return Response.json({items:[{id:123,name:'Idea2Music',active:true}]});
  if(String(url).includes('/v1/ledger?')) return Response.json({items:[{id:456,code:'8050'}]});
  if(String(url).includes('/v1/relation?')) return Response.json({items:[{id:10,code:`I2M${x.row.id.replace(/-/g,'').slice(0,25)}`}]});
  if(String(url).endsWith('/v1/invoice')){
   attempts++;
   return Response.json({errors:[{code:'FACT_014',message:'Contains customer PII and should never be stored'}]},{status:400});
  }
  throw Error('Unexpected call');
 };
 try {
  await maybeInvoicePaid(x.env,x.row);
  await maybeInvoicePaid(x.env,x.row);
  assert.equal(attempts,1);
  const recorded=x.db.prepare('SELECT state,error_code FROM invoice_outbox').get();
  assert.equal(recorded.state,'review');
  assert.equal(recorded.error_code,'ebookhouden_invoice_fact_014');
 }finally{x.close();}
});
test('foreign orders stay paid but require manual VAT review before invoice creation',async()=>{
 const x=fixture();let requests=0;
 x.row.payload_json=JSON.stringify({...JSON.parse(x.row.payload_json),billingCountry:'België'});
 globalThis.fetch=async()=>{requests++;throw Error('No remote API should be called');};
 try{
  await maybeInvoicePaid(x.env,x.row);
  assert.equal(requests,0);
  const state=x.db.prepare('SELECT state,error_code FROM invoice_outbox').get();
  assert.equal(state.state,'review');
  assert.equal(state.error_code,'ebookhouden_foreign_invoice_review');
 }finally{x.close();}
});

for(const delivery of ['accepted','resend-error','untrusted-pdf-host']) {
 test(`dedicated invoice sender, ${delivery}: one invoice; no duplicate mail`,async()=>{
  const x=fixture();let creations=0,sends=0;
  x.env.EBOEKHOUDEN_RESEND_API_KEY='invoice-only';
  const pdfHost=delivery==='untrusted-pdf-host'?'e-boekhouden.nl.example.test':'secure.e-boekhouden.nl';
  globalThis.fetch=async(value,options={})=>{
   const url=String(value);
   if(url.endsWith('/v1/session')) return Response.json({token:'session'});
   if(url.includes('/v1/invoicetemplate?')) return Response.json({items:[{id:123,name:'Idea2Music',active:true}]});
   if(url.includes('/v1/ledger?')) return Response.json({items:[{id:456,code:'8050'}]});
   if(url.includes('/v1/relation?')) return Response.json({items:[{id:10,code:`I2M${x.row.id.replace(/-/g,'').slice(0,25)}`}]});
   if(url.endsWith('/v1/invoice')) {
    creations++;const p=JSON.parse(options.body);assert.equal(p.email,undefined);assert.equal(p.items[0].pricePerUnit,7.5);assert.equal(p.templateId,123);
    return Response.json({id:22,invoiceNumber:'F00003'},{status:201});
   }
   if(url.endsWith('/v1/invoice/22')) return Response.json({id:22,invoiceNumber:'F00003',urlPdfFile:`https://${pdfHost}/pdf/opaque`});
   if(url==='https://secure.e-boekhouden.nl/pdf/opaque'){
    assert.equal(options.headers,undefined);assert.equal(options.redirect,'manual');return new Response('%PDF-test');
   }
   if(url==='https://api.resend.com/emails'){
    sends++;const p=JSON.parse(options.body);
    assert.equal(options.headers.Authorization,'Bearer invoice-only');
    assert.equal(options.headers['Idempotency-Key'],`idea2music-invoice-${x.row.id}`);
    assert.equal(p.from,'Idea2Music <info@idea2music.nl>');assert.equal(p.reply_to,'info@idea2music.nl');
    assert.deepEqual(p.to,['test@example.test']);
    assert.deepEqual(p.attachments,[{filename:'Factuur-F00003.pdf',content:btoa('%PDF-test')}]);
    return delivery==='resend-error'?new Response('',{status:503}):Response.json({id:'mail-1'});
   }
   assert.fail(`unexpected request: ${url}`);
  };
  try{
   await Promise.all([maybeInvoicePaid(x.env,x.row),maybeInvoicePaid(x.env,x.row)]);
   await maybeInvoicePaid(x.env,x.row);
   assert.equal(creations,1);assert.equal(sends,delivery==='untrusted-pdf-host'?0:1);
   const item=x.db.prepare('SELECT state,invoice_number,error_code FROM invoice_outbox').get();
   assert.equal(item.invoice_number,'F00003');
   assert.equal(item.state,delivery==='accepted'?'sent':'review');
   if(delivery==='resend-error') assert.equal(item.error_code,'ebookhouden_invoice_email_unconfirmed');
   if(delivery==='untrusted-pdf-host') assert.equal(item.error_code,'ebookhouden_pdf_host');
  }finally{x.close();}
 });
}

test('domestic simplified invoice omits address without invented data or a duplicate invoice',async()=>{
 const x=fixture();let sent=0,relations=0;
 x.row.amount_cents=1500;
 x.row.payload_json=JSON.stringify({name:'Test Klant',email:'test@example.test',invoiceType:'private',billingCountry:'Nederland',billingStreet:'',billingNumber:'',billingPostalCode:'',billingCity:'',company:'',vatNumber:''});
 globalThis.fetch=async(url,options={})=>{
  if(String(url).endsWith('/v1/session'))return Response.json({token:'session'});
  if(String(url).includes('/v1/invoicetemplate?'))return Response.json({items:[{id:123,name:'Idea2Music',active:true}]});
  if(String(url).includes('/v1/ledger?'))return Response.json({items:[{id:456,code:'8050'}]});
  if(String(url).includes('/v1/relation?'))return Response.json({items:[]});
  if(String(url).endsWith('/v1/relation')){
   relations++;
   const relation=JSON.parse(options.body);assert.equal(relation.type,'P');assert.equal(relation.country,'NL');
   for(const key of ['address','postalCode','city'])assert.equal(Object.hasOwn(relation,key),false);
   return Response.json({id:10});
  }
  if(String(url).endsWith('/v1/invoice')){
   sent++;const invoice=JSON.parse(options.body);assert.equal(invoice.items[0].pricePerUnit,15);assert.equal(invoice.items[0].vatCode,'HOOG_VERK_21');
   return Response.json({id:22,invoiceNumber:'I2M-001'});
  }
  throw Error('Unexpected request');
 };
 try{
  await maybeInvoicePaid(x.env,x.row);await maybeInvoicePaid(x.env,x.row);
  assert.equal(relations,1);assert.equal(sent,1);
  assert.equal(x.db.prepare('SELECT state FROM invoice_outbox').get().state,'sent');
 }finally{x.close();}
});
test('missing full invoice or non-Dutch address still fails closed',async()=>{
 for(const data of [{invoiceType:'private_full',billingCountry:'Nederland'},{invoiceType:'business',company:'Test BV',billingCountry:'Nederland'},{invoiceType:'private',billingCountry:'België'}]){
  const x=fixture();try{
   x.row.payload_json=JSON.stringify({name:'Test Klant',email:'test@example.test',...data});
   globalThis.fetch=async()=>{throw Error('must not call accounting API without address');};
   await maybeInvoicePaid(x.env,x.row);
   assert.equal(x.db.prepare('SELECT error_code FROM invoice_outbox').get().error_code,'ebookhouden_billing_missing');
  }finally{x.close();}
 }
});
