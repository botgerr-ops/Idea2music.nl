import test from 'node:test';
import assert from 'node:assert/strict';
import {estimatedDelivery,googleReviewDetails,reviewCountry} from '../lib/customer-reviews.js';

const env={PUBLIC_SITE_URL:'https://www.idea2music.nl',MOLLIE_API_KEY:'live_fake'};
const order={id:'11111111-2222-4333-8444-555555555555',payment_status:'paid',payment_id:'tr_example',paid_at:'2026-12-24T11:00:00Z',payload_json:JSON.stringify({name:'Test',email:'buyer@example.test',billingCountry:'Nederland',story:'Do not share this',billingStreet:'Private address'})};
test('next delivery day accounts for Amsterdam midnight, weekends and holiday closures',()=>{
 assert.equal(estimatedDelivery('2026-12-17T23:45:00Z'),'2026-12-21');
 assert.equal(estimatedDelivery('2026-12-24T11:00:00Z'),'2026-12-28');
 assert.equal(estimatedDelivery('2027-03-25T10:00:00Z'),'2027-03-30');
 assert.equal(estimatedDelivery('invalid'),undefined);
});
test('google payload contains only the programme fields',()=>{
 assert.deepEqual(googleReviewDetails(order,env,env.PUBLIC_SITE_URL),{
  merchant_id:5937761304,order_id:order.id,email:'buyer@example.test',delivery_country:'NL',estimated_delivery_date:'2026-12-28'
 });
 assert.equal(reviewCountry('België'),'BE');
 assert.equal(reviewCountry('Deutschland'),'DE');
 assert.equal(reviewCountry('ZZ'),undefined);
});
test('pending, cancelled, test, disabled and preview orders never expose review data',()=>{
 for(const patch of [{payment_status:'pending'},{payment_id:null},{cancellation_requested_at:'now'}]){
  assert.equal(googleReviewDetails({...order,...patch},env,env.PUBLIC_SITE_URL),null);
 }
 assert.equal(googleReviewDetails(order,{...env,MOLLIE_API_KEY:'test_fake'},env.PUBLIC_SITE_URL),null);
 assert.equal(googleReviewDetails(order,{...env,GOOGLE_CUSTOMER_REVIEWS_ENABLED:'false'},env.PUBLIC_SITE_URL),null);
 assert.equal(googleReviewDetails(order,env,'https://preview.pages.dev'),null);
});

test('the confirmation page does not load Google until the buyer explicitly continues',async()=>{
 const {offerGoogleReview}=await import('../google-review.js');
 const prev={window:globalThis.window,document:globalThis.document,fetch:globalThis.fetch};
 const section={hidden:true},status={},button={disabled:false},scripts=[],requests=[];
 let pressed,rendered;
 try{
  button.addEventListener=(name,cb)=>{assert.equal(name,'click');pressed=cb;};
  globalThis.document={
   getElementById(id){return {'google-review':section,'google-review-button':button,'google-review-status':status}[id];},
   createElement(){return {};},
   head:{appendChild(script){scripts.push(script.src);globalThis.window.idea2musicRenderGoogleReview();}}
  };
  globalThis.window={gapi:{load(name,cb){assert.equal(name,'surveyoptin');cb();},surveyoptin:{render(payload){rendered=payload;}}}};
  globalThis.fetch=async(url,request)=>{requests.push([url,request]);return Response.json(googleReviewDetails(order,env,env.PUBLIC_SITE_URL));};
  const identity={orderId:order.id,token:'private-token'};
  offerGoogleReview(false,identity);
  assert.equal(pressed,undefined);
  offerGoogleReview(true,identity);
  assert.equal(section.hidden,false);
  assert.deepEqual(requests,[]);
  assert.deepEqual(scripts,[]);
  await pressed();
  assert.equal(requests.length,1);
  assert.equal(requests[0][1].headers.Authorization,'Bearer private-token');
  assert.match(scripts[0],/^https:\/\/apis\.google\.com\//);
  assert.equal(rendered.email,'buyer@example.test');
  assert.doesNotMatch(JSON.stringify(rendered),/private-token|Private address|Do not share/);
  await pressed();
  assert.equal(requests.length,1);
 }finally{Object.assign(globalThis,prev);}
});
